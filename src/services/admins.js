const bcrypt = require('bcryptjs');
const config = require('../config');
const { one, query } = require('../db');
const { HttpError } = require('../lib/errors');
const { secret, hash } = require('../lib/tokens');
const check = require('../lib/validate');
const { readCookie } = require('./sessions');

/** Super admins sign in on their own page. They are separate from the accounts that build family trees. */
const ROUNDS = 12;
const HOURS = 12;
const COOKIE = config.production ? '__Host-vansh-super' : 'vansh-super';
const options = { httpOnly: true, sameSite: 'strict', secure: config.production, path: '/' };
const unusedHash = bcrypt.hashSync(secret(), ROUNDS);

function strong(value) {
  const password = check.password(value);
  if (password.length < 10) throw new HttpError(422, 'Use at least 10 characters for this password.');
  return password;
}

/** Creates the first super admin from the environment variables. A new password there also resets a forgotten one. */
async function prepareSuperAdmin() {
  const { email, password } = config.superAdmin;
  if (!email || !password) {
    const { total } = await one('SELECT COUNT(*) AS total FROM admins');
    if (!total) console.info('No super admin yet. Set SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD, then restart the website.');
    return;
  }
  try {
    check.email(email);
    strong(password);
  } catch (err) {
    console.error(`Super admin was not created. SUPERADMIN_EMAIL or SUPERADMIN_PASSWORD: ${err.message}`);
    return;
  }
  const known = await one('SELECT id, env_hash AS envHash FROM admins WHERE email = ?', [email]);
  if (known?.envHash && (await bcrypt.compare(password, known.envHash))) return;
  const passwordHash = await bcrypt.hash(password, ROUNDS);
  await query(
    'INSERT INTO admins (email, password_hash, env_hash) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), env_hash = VALUES(env_hash)',
    [email, passwordHash, passwordHash],
  );
  if (known) await query('DELETE FROM admin_sessions WHERE admin_id = ?', [known.id]);
  console.info('The super admin login is ready at /superadmin');
}

async function signIn(res, body) {
  const email = check.text(body?.email, 190).toLowerCase();
  const admin = await one('SELECT id, password_hash AS passwordHash FROM admins WHERE email = ?', [email]);
  const ok = await bcrypt.compare(String(body?.password ?? '').slice(0, 200), admin?.passwordHash || unusedHash);
  if (!admin || !ok) throw new HttpError(401, 'The email or password is not right.');
  const token = secret();
  await query('INSERT INTO admin_sessions (token_hash, admin_id, expires_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ? HOUR)', [
    hash(token),
    admin.id,
    HOURS,
  ]);
  await query('UPDATE admins SET last_login_at = UTC_TIMESTAMP() WHERE id = ?', [admin.id]);
  res.cookie(COOKIE, token, { ...options, maxAge: HOURS * 60 * 60 * 1000 });
}

async function signOut(req, res) {
  await query('DELETE FROM admin_sessions WHERE token_hash = ?', [hash(readCookie(req, COOKIE))]);
  res.clearCookie(COOKIE, options);
}

async function loadAdmin(req, res, next) {
  try {
    const token = readCookie(req, COOKIE);
    req.admin = token
      ? await one(
          'SELECT a.id, a.email FROM admin_sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP()',
          [hash(token)],
        )
      : null;
    res.locals.admin = req.admin;
    next();
  } catch (err) {
    next(err);
  }
}

const list = () => query('SELECT id, email, created_at AS createdAt, last_login_at AS lastLogin FROM admins ORDER BY id');

async function add(body) {
  const email = check.email(body?.email);
  const passwordHash = await bcrypt.hash(strong(body?.password), ROUNDS);
  try {
    await query('INSERT INTO admins (email, password_hash) VALUES (?, ?)', [email, passwordHash]);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'This email is already a super admin.');
    throw err;
  }
  return email;
}

async function remove(admin, id) {
  if (admin.id === id) throw new HttpError(422, 'You cannot remove your own login.');
  const other = await one('SELECT email FROM admins WHERE id = ?', [id]);
  if (!other) throw new HttpError(404, 'This super admin was not found.');
  await query('DELETE FROM admins WHERE id = ?', [id]);
  return other.email;
}

async function changePassword(admin, body, req) {
  const row = await one('SELECT password_hash AS passwordHash FROM admins WHERE id = ?', [admin.id]);
  if (!(await bcrypt.compare(String(body?.current ?? '').slice(0, 200), row.passwordHash)))
    throw new HttpError(422, 'Your current password is not right.');
  await query('UPDATE admins SET password_hash = ? WHERE id = ?', [await bcrypt.hash(strong(body?.password), ROUNDS), admin.id]);
  await query('DELETE FROM admin_sessions WHERE admin_id = ? AND token_hash <> ?', [admin.id, hash(readCookie(req, COOKIE))]);
}

module.exports = { prepareSuperAdmin, signIn, signOut, loadAdmin, list, add, remove, changePassword };
