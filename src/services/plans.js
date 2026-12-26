const { one, query } = require('../db');
const { HttpError } = require('../lib/errors');
const { text } = require('../lib/validate');

const money = (paise) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0 })}`;

function period(days) {
  if (days === null) return { per: ' once', every: 'One time' };
  if (days === 365) return { per: ' a year', every: 'Every year' };
  if (days === 30) return { per: ' a month', every: 'Every month' };
  return { per: ` for ${days} days`, every: `Every ${days} days` };
}

const view = (row) => {
  const free = row.price_paise === 0;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    about: row.about,
    pricePaise: row.price_paise,
    price: money(row.price_paise),
    per: free ? '' : period(row.days).per,
    every: free ? 'None' : period(row.days).every,
    days: row.days,
    points: row.points.split('\n').filter(Boolean),
    button: row.button || `Choose ${row.name}`,
    memberLimit: row.member_limit,
    treeLimit: row.tree_limit,
    invites: Boolean(row.invites),
    noWatermark: Boolean(row.no_watermark),
    allThemes: Boolean(row.all_themes),
    highlight: Boolean(row.highlight),
    active: Boolean(row.active),
    position: row.position,
  };
};

const listPlans = async (all = false) => (await query(`SELECT * FROM plans ${all ? '' : 'WHERE active = 1'} ORDER BY position, id`)).map(view);

async function planBySlug(slug) {
  const row = await one('SELECT * FROM plans WHERE slug = ? AND active = 1', [String(slug)]);
  return row && view(row);
}

/** What an account may do: the Free plan plus every paid plan that is running now. */
async function planOf(userId, conn) {
  const rows = await query(
    `SELECT p.*, 0 AS paid FROM plans p WHERE p.slug = 'free'
     UNION
     SELECT p.*, 1 AS paid FROM plans p JOIN entitlements e ON e.plan_id = p.id
     WHERE e.user_id = ? AND e.starts_at <= UTC_TIMESTAMP() AND (e.ends_at IS NULL OR e.ends_at > UTC_TIMESTAMP())`,
    [userId],
    conn,
  );
  const most = (column) => (rows.some((row) => row[column] === null) ? null : Math.max(...rows.map((row) => row[column])));
  const paid = rows.filter((row) => row.paid).sort((a, b) => a.position - b.position);
  return {
    name: paid.map((row) => row.name).join(' + ') || rows[0].name,
    slugs: paid.map((row) => row.slug),
    memberLimit: most('member_limit'),
    treeLimit: most('tree_limit'),
    invites: rows.some((row) => row.invites),
    watermark: !rows.some((row) => row.no_watermark),
    allThemes: rows.some((row) => row.all_themes),
  };
}

/** Starts a plan, or adds the new time after the time that is still left. */
async function grant(conn, userId, planId, days, source) {
  if (days === null) {
    const lifetime = await one('SELECT id FROM entitlements WHERE user_id = ? AND plan_id = ? AND ends_at IS NULL', [userId, planId], conn);
    if (lifetime) return lifetime.id;
  }
  const last = await one(
    'SELECT MAX(ends_at) AS ends FROM entitlements WHERE user_id = ? AND plan_id = ? AND ends_at > UTC_TIMESTAMP()',
    [userId, planId],
    conn,
  );
  const start = days !== null && last.ends ? last.ends : new Date(Math.floor(Date.now() / 1000) * 1000); // MySQL rounds half seconds up
  const end = days === null ? null : new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
  const result = await query(
    'INSERT INTO entitlements (user_id, plan_id, source, starts_at, ends_at) VALUES (?, ?, ?, ?, ?)',
    [userId, planId, source, start, end],
    conn,
  );
  return result.insertId;
}

const endAll = (conn, userId) =>
  query('UPDATE entitlements SET ends_at = UTC_TIMESTAMP() WHERE user_id = ? AND (ends_at IS NULL OR ends_at > UTC_TIMESTAMP())', [userId], conn);

const whole = (value, label, max) => {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new HttpError(422, `${label} must be a whole number, or empty.`);
  return n;
};

async function savePlan(id, body) {
  const old = id ? await one('SELECT * FROM plans WHERE id = ?', [id]) : null;
  if (id && !old) throw new HttpError(404, 'This plan was not found.');
  const isFree = old?.slug === 'free';
  const name = text(body?.name, 60);
  if (!name) throw new HttpError(422, 'Enter a name for the plan.');
  const price = isFree ? 0 : Math.round(Number(body.price) * 100);
  if (!isFree && !(price >= 100 && price <= 50000000)) throw new HttpError(422, 'Enter a price of at least ₹1.');
  const points = String(body.points ?? '')
    .split('\n')
    .map((line) => text(line, 80))
    .filter(Boolean)
    .slice(0, 12)
    .join('\n');
  const row = {
    name,
    about: text(body.about, 160),
    price_paise: price,
    days: isFree ? null : whole(body.days, 'Number of days', 3650),
    points,
    button: text(body.button, 60),
    member_limit: whole(body.memberLimit, 'Member limit', 5000),
    tree_limit: whole(body.treeLimit, 'Tree limit', 1000),
    invites: body.invites ? 1 : 0,
    no_watermark: body.noWatermark ? 1 : 0,
    all_themes: body.allThemes ? 1 : 0,
    highlight: body.highlight ? 1 : 0,
    active: isFree || body.active ? 1 : 0,
    position: Number.isInteger(Number(body.position)) ? Number(body.position) : 0,
  };
  if (old) {
    await query('UPDATE plans SET ? WHERE id = ?', [row, id]);
    return id;
  }
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || 'plan';
  let slug = base;
  for (let n = 2; await one('SELECT id FROM plans WHERE slug = ?', [slug]); n++) slug = `${base}-${n}`;
  return (await query('INSERT INTO plans SET ?', [{ ...row, slug }])).insertId;
}

async function deletePlan(id) {
  const plan = await one('SELECT slug FROM plans WHERE id = ?', [id]);
  if (!plan) throw new HttpError(404, 'This plan was not found.');
  if (plan.slug === 'free') throw new HttpError(422, 'The free plan cannot be deleted. You can change its limits.');
  const used = await one(
    'SELECT (SELECT COUNT(*) FROM entitlements WHERE plan_id = ?) + (SELECT COUNT(*) FROM payments WHERE plan_id = ?) AS total',
    [id, id],
  );
  if (used.total) throw new HttpError(422, 'People have already used this plan. Switch off “Show on the website” instead.');
  await query('DELETE FROM plans WHERE id = ?', [id]);
}

module.exports = { money, listPlans, planBySlug, planOf, grant, endAll, savePlan, deletePlan };
