const { one, query, transaction } = require('../db');
const { HttpError } = require('../lib/errors');
const { text } = require('../lib/validate');
const { grant, endAll } = require('./plans');

const PAGE = 30;
const log = (admin, action) => query('INSERT INTO admin_log (admin_email, action) VALUES (?, ?)', [admin.email, text(action, 160)]);

const RUNNING = 'e.starts_at <= UTC_TIMESTAMP() AND (e.ends_at IS NULL OR e.ends_at > UTC_TIMESTAMP())';

async function overview() {
  const [totals, recent, log] = await Promise.all([
    one(`SELECT (SELECT COUNT(*) FROM users) AS users,
                (SELECT COUNT(*) FROM users WHERE created_at > UTC_TIMESTAMP() - INTERVAL 7 DAY) AS newUsers,
                (SELECT COUNT(*) FROM trees) AS trees,
                (SELECT COUNT(*) FROM members WHERE deleted_at IS NULL) AS members,
                (SELECT COUNT(DISTINCT e.user_id) FROM entitlements e WHERE ${RUNNING}) AS paying,
                (SELECT COALESCE(SUM(amount_paise), 0) FROM payments WHERE status = 'paid' AND paid_at > UTC_TIMESTAMP() - INTERVAL 30 DAY) AS income`),
    listPayments(1, 6),
    query('SELECT action, created_at AS at, admin_email AS email FROM admin_log ORDER BY id DESC LIMIT 6'),
  ]);
  return { totals, recent: recent.rows, log };
}

async function listPayments(page = 1, size = PAGE) {
  const rows = await query(
    `SELECT p.id, p.order_id AS orderId, p.payment_id AS paymentId, p.amount_paise AS amount, p.status, COALESCE(p.paid_at, p.created_at) AS at,
            pl.name AS plan, u.name, COALESCE(u.email, u.phone) AS contact
     FROM payments p JOIN plans pl ON pl.id = p.plan_id JOIN users u ON u.id = p.user_id ORDER BY p.id DESC LIMIT ? OFFSET ?`,
    [size + 1, (page - 1) * size],
  );
  return { rows: rows.slice(0, size), more: rows.length > size };
}

/** Accounts only. What families write in their trees is never shown to the admin of the website. */
async function listUsers(search, page = 1) {
  const like = `%${text(search, 100).replace(/[\\%_]/g, '\\$&')}%`;
  const rows = await query(
    `SELECT u.id, u.name, u.email, u.phone, u.blocked_at AS blockedAt, u.created_at AS createdAt,
            (SELECT COUNT(*) FROM trees t WHERE t.owner_id = u.id) AS trees,
            (SELECT GROUP_CONCAT(DISTINCT pl.name ORDER BY pl.position SEPARATOR ' + ') FROM entitlements e JOIN plans pl ON pl.id = e.plan_id WHERE e.user_id = u.id AND ${RUNNING}) AS plan,
            (SELECT MAX(e.ends_at) FROM entitlements e WHERE e.user_id = u.id AND e.ends_at > UTC_TIMESTAMP()) AS planEnds
     FROM users u WHERE u.name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? ORDER BY u.id DESC LIMIT ? OFFSET ?`,
    [like, like, like, PAGE + 1, (page - 1) * PAGE],
  );
  return { rows: rows.slice(0, PAGE), more: rows.length > PAGE };
}

async function changeUser(admin, id, body) {
  const user = await one('SELECT id, name, email, phone FROM users WHERE id = ?', [id]);
  if (!user) throw new HttpError(404, 'This account was not found.');
  const who = user.email || user.phone;
  switch (body?.action) {
    case 'plan': {
      const plan = await one("SELECT id, name, days FROM plans WHERE id = ? AND slug <> 'free'", [Number(body.plan)]);
      if (!plan) throw new HttpError(422, 'Choose a plan.');
      await transaction(async (conn) => {
        await one('SELECT id FROM users WHERE id = ? FOR UPDATE', [id], conn);
        await grant(conn, id, plan.id, plan.days, 'admin');
      });
      return log(admin, `Gave ${plan.name} to ${who}`);
    }
    case 'end':
      await endAll(undefined, id);
      return log(admin, `Ended the plans of ${who}`);
    case 'block':
      await query('UPDATE users SET blocked_at = UTC_TIMESTAMP() WHERE id = ?', [id]);
      await query('DELETE FROM sessions WHERE user_id = ?', [id]);
      return log(admin, `Blocked ${who}`);
    case 'unblock':
      await query('UPDATE users SET blocked_at = NULL WHERE id = ?', [id]);
      return log(admin, `Unblocked ${who}`);
    default:
      throw new HttpError(400, 'Unknown action.');
  }
}

module.exports = { log, overview, listPayments, listUsers, changeUser };
