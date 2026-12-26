const bcrypt = require('bcryptjs');
const config = require('../config');
const { one, query, transaction } = require('../db');
const { HttpError } = require('../lib/errors');
const { secret, hash } = require('../lib/tokens');
const check = require('../lib/validate');
const mail = require('./mail');
const settings = require('./settings');

const ROUNDS = 12;
const unusedHash = bcrypt.hashSync(secret(), ROUNDS);

const BLOCKED = 'This account has been closed. Please contact us.';

function signupOpen() {
  if (!settings.isOn('site.signup')) throw new HttpError(403, 'New accounts are closed right now.');
}

async function register(body) {
  signupOpen();
  const name = check.personName(body?.name);
  const email = check.email(body?.email);
  const passwordHash = await bcrypt.hash(check.password(body?.password), ROUNDS);
  try {
    const result = await query('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)', [name, email, passwordHash]);
    return result.insertId;
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'An account with this email already exists. Sign in instead.');
    throw err;
  }
}

async function signIn(body) {
  const email = check.text(body?.email, 190).toLowerCase();
  const user = await one('SELECT id, password_hash AS passwordHash, blocked_at AS blockedAt FROM users WHERE email = ?', [email]);
  // The comparison also runs for unknown emails, so both cases take the same time.
  const ok = await bcrypt.compare(String(body?.password ?? '').slice(0, 200), user?.passwordHash || unusedHash);
  if (!user || !user.passwordHash || !ok) throw new HttpError(401, 'The email or password is not right.');
  if (user.blockedAt) throw new HttpError(403, BLOCKED);
  return user.id;
}

/** Signs in with a confirmed Google account, or creates the account on the first visit. */
async function fromGoogle(person) {
  const email = check.email(person.email);
  return transaction(async (conn) => {
    const known = await one('SELECT id, blocked_at AS blockedAt FROM users WHERE google_sub = ?', [person.sub], conn);
    if (known) {
      if (known.blockedAt) throw new HttpError(403, BLOCKED);
      return known.id;
    }
    const same = await one(
      'SELECT id, blocked_at AS blockedAt, email_verified_at AS verifiedAt FROM users WHERE email = ? FOR UPDATE',
      [email],
      conn,
    );
    if (same) {
      if (same.blockedAt) throw new HttpError(403, BLOCKED);
      if (!same.verifiedAt) {
        // Nobody has proved this email before, so a password set earlier could belong to someone else.
        await query('UPDATE users SET password_hash = NULL WHERE id = ?', [same.id], conn);
        await query('DELETE FROM sessions WHERE user_id = ?', [same.id], conn);
      }
      await query(
        'UPDATE users SET google_sub = ?, email_verified_at = COALESCE(email_verified_at, UTC_TIMESTAMP()) WHERE id = ?',
        [person.sub, same.id],
        conn,
      );
      return same.id;
    }
    signupOpen();
    const result = await query(
      'INSERT INTO users (name, email, google_sub, email_verified_at) VALUES (?, ?, ?, UTC_TIMESTAMP())',
      [check.text(person.name, 60) || email.split('@')[0], email, person.sub],
      conn,
    );
    return result.insertId;
  });
}

/** Signs in with a mobile number that Firebase has confirmed by SMS. */
async function fromPhone(phone) {
  const known = await one('SELECT id, blocked_at AS blockedAt FROM users WHERE phone = ?', [phone]);
  if (known?.blockedAt) throw new HttpError(403, BLOCKED);
  if (known) return known.id;
  signupOpen();
  const result = await query("INSERT INTO users (name, phone) VALUES ('', ?) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)", [phone]);
  return result.insertId;
}

async function startReset(body) {
  const email = check.email(body?.email);
  const user = await one('SELECT id, name FROM users WHERE email = ? AND blocked_at IS NULL', [email]);
  if (!user) return;
  const token = secret();
  await query('DELETE FROM password_resets WHERE user_id = ?', [user.id]);
  await query('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL 1 HOUR)', [
    hash(token),
    user.id,
  ]);
  await mail.send(
    email,
    `Set a new ${settings.get('site.name')} password`,
    `Hello ${user.name.split(' ')[0]},\n\nOpen this link within one hour to set a new password:\n${config.appUrl}/reset/${token}\n\nIf you did not ask for this, you can ignore this email.`,
  );
}

const resetIsOpen = (token) =>
  one('SELECT user_id AS userId FROM password_resets WHERE token_hash = ? AND expires_at > UTC_TIMESTAMP()', [hash(token)]);

async function finishReset(body) {
  const passwordHash = await bcrypt.hash(check.password(body?.password), ROUNDS);
  return transaction(async (conn) => {
    const reset = await one(
      'SELECT user_id AS userId FROM password_resets WHERE token_hash = ? AND expires_at > UTC_TIMESTAMP() FOR UPDATE',
      [hash(body?.token)],
      conn,
    );
    if (!reset) throw new HttpError(410, 'This link has expired. Ask for a new one.');
    await query(
      'UPDATE users SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, UTC_TIMESTAMP()) WHERE id = ?',
      [passwordHash, reset.userId],
      conn,
    );
    await query('DELETE FROM password_resets WHERE user_id = ?', [reset.userId], conn);
    await query('DELETE FROM sessions WHERE user_id = ?', [reset.userId], conn);
    return reset.userId;
  });
}

async function saveProfile(user, body, photoId) {
  const name = check.personName(body?.name);
  const gender = check.gender(body?.gender);
  if (photoId && !(await one('SELECT id FROM photos WHERE id = ? AND user_id = ?', [photoId, user.id])))
    throw new HttpError(422, 'Choose the photo again.');
  await query('UPDATE users SET name = ?, gender = ?, photo_id = COALESCE(?, photo_id) WHERE id = ?', [name, gender, photoId, user.id]);
  return { ...user, name, gender, photoId: photoId || user.photoId };
}

module.exports = { register, signIn, fromGoogle, fromPhone, startReset, resetIsOpen, finishReset, saveProfile };
