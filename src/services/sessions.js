const config = require('../config');
const { one, query } = require('../db');
const { secret, hash } = require('../lib/tokens');

const COOKIE = config.production ? '__Host-vansh' : 'vansh';
const options = { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/' };

function readCookie(req, name = COOKIE) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return '';
}

async function openSession(res, userId) {
  const token = secret();
  await query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ? DAY)', [
    hash(token),
    userId,
    config.sessionDays,
  ]);
  res.cookie(COOKIE, token, { ...options, maxAge: config.sessionDays * 24 * 60 * 60 * 1000 });
}

async function closeSession(req, res) {
  const token = readCookie(req);
  if (token) await query('DELETE FROM sessions WHERE token_hash = ?', [hash(token)]);
  res.clearCookie(COOKIE, options);
}

async function loadUser(req, res, next) {
  try {
    const token = readCookie(req);
    req.user = token
      ? await one(
          `SELECT u.id, u.email, u.phone, u.name, u.gender, u.photo_id AS photoId
           FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND u.blocked_at IS NULL`,
          [hash(token)],
        )
      : null;
    res.locals.user = req.user;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { readCookie, openSession, closeSession, loadUser };
