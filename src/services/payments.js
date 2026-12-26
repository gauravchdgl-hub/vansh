const crypto = require('crypto');
const { one, query, transaction } = require('../db');
const { HttpError } = require('../lib/errors');
const settings = require('./settings');
const { planBySlug, planOf, grant } = require('./plans');

const API = 'https://api.razorpay.com/v1';

async function razorpay(method, path, body) {
  const auth = Buffer.from(`${settings.get('razorpay.key_id')}:${settings.get('razorpay.key_secret')}`).toString('base64');
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    console.error('Razorpay could not be reached:', err.message);
    throw new HttpError(502, 'The payment service did not answer. Please try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`Razorpay refused ${method} ${path.split('/')[1]}:`, res.status, data.error?.description || '');
    throw new HttpError(502, 'The payment service refused the request. Please contact us.');
  }
  return data;
}

const sign = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');
function sameText(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

async function createOrder(user, slug) {
  if (!settings.ready('razorpay')) throw new HttpError(503, 'Online payment is not open yet.');
  const plan = await planBySlug(slug);
  if (!plan || !plan.pricePaise) throw new HttpError(404, 'This plan was not found.');
  if (plan.days === null && (await planOf(user.id)).slugs.includes(plan.slug)) throw new HttpError(409, 'You already have this plan.');
  const order = await razorpay('POST', '/orders', {
    amount: plan.pricePaise,
    currency: 'INR',
    receipt: `u${user.id}-${Date.now()}`,
    notes: { plan: plan.slug, user: String(user.id) },
  });
  await query('INSERT INTO payments (user_id, plan_id, order_id, amount_paise, days) VALUES (?, ?, ?, ?, ?)', [
    user.id,
    plan.id,
    order.id,
    plan.pricePaise,
    plan.days,
  ]);
  return {
    key: settings.get('razorpay.key_id'),
    order: order.id,
    amount: plan.pricePaise,
    currency: 'INR',
    name: settings.get('site.name'),
    description: plan.name,
    prefill: { name: user.name, email: user.email || '', contact: user.phone || '' },
  };
}

/** Marks the order as paid and starts the plan. Safe to call more than once for the same order. */
async function settle(orderId, paymentId) {
  return transaction(async (conn) => {
    const row = await one('SELECT * FROM payments WHERE order_id = ? FOR UPDATE', [orderId], conn);
    if (!row || row.status === 'paid' || row.status === 'refunded') return;
    await one('SELECT id FROM users WHERE id = ? FOR UPDATE', [row.user_id], conn);
    const entitlement = await grant(conn, row.user_id, row.plan_id, row.days, 'razorpay');
    await query(
      "UPDATE payments SET status = 'paid', payment_id = ?, paid_at = UTC_TIMESTAMP(), entitlement_id = ? WHERE id = ?",
      [paymentId, entitlement, row.id],
      conn,
    );
  });
}

async function confirm(user, body) {
  const row = await one('SELECT order_id AS orderId, amount_paise AS amount FROM payments WHERE order_id = ? AND user_id = ?', [
    String(body?.order),
    user.id,
  ]);
  const paymentId = String(body?.payment ?? '');
  if (!row || !/^pay_\w+$/.test(paymentId) || !sameText(sign(settings.get('razorpay.key_secret'), `${row.orderId}|${paymentId}`), body.signature)) {
    throw new HttpError(422, 'This payment could not be confirmed. If money was taken, it will show here within a few minutes.');
  }
  let payment = await razorpay('GET', `/payments/${paymentId}`);
  if (payment.status === 'authorized') payment = await razorpay('POST', `/payments/${paymentId}/capture`, { amount: row.amount, currency: 'INR' });
  if (payment.status !== 'captured' || payment.order_id !== row.orderId || payment.amount !== row.amount) {
    throw new HttpError(422, 'This payment is not complete yet. Please check again in a few minutes.');
  }
  await settle(row.orderId, paymentId);
}

async function webhook(raw, signature) {
  const secret = settings.get('razorpay.webhook_secret');
  if (!secret || !Buffer.isBuffer(raw) || !sameText(sign(secret, raw), signature)) throw new HttpError(400, 'Wrong signature.');
  const { event, payload } = JSON.parse(raw.toString('utf8'));
  const payment = payload?.payment?.entity;
  if ((event === 'payment.captured' || event === 'order.paid') && payment?.status === 'captured' && payment.order_id) {
    const row = await one('SELECT amount_paise AS amount FROM payments WHERE order_id = ?', [payment.order_id]);
    if (row?.amount === payment.amount) await settle(payment.order_id, payment.id);
  } else if (event === 'payment.failed' && payment?.order_id) {
    await query("UPDATE payments SET status = 'failed' WHERE order_id = ? AND status = 'created'", [payment.order_id]);
  } else if (event === 'refund.processed' && payment?.id && payment.amount_refunded >= payment.amount) {
    await transaction(async (conn) => {
      const row = await one(
        "SELECT id, entitlement_id AS entitlement FROM payments WHERE payment_id = ? AND status = 'paid' FOR UPDATE",
        [payment.id],
        conn,
      );
      if (!row) return;
      await query("UPDATE payments SET status = 'refunded' WHERE id = ?", [row.id], conn);
      await query(
        'UPDATE entitlements SET ends_at = LEAST(COALESCE(ends_at, UTC_TIMESTAMP()), UTC_TIMESTAMP()) WHERE id = ?',
        [row.entitlement],
        conn,
      );
    });
  }
}

module.exports = { createOrder, confirm, webhook };
