const crypto = require('crypto');
const { HttpError } = require('../lib/errors');
const settings = require('./settings');

const CERTS = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let certs = {};
let certsUntil = 0;

async function certFor(kid) {
  if (Date.now() > certsUntil) {
    const res = await fetch(CERTS, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`Certificates: ${res.status}`);
    certs = await res.json();
    certsUntil = Date.now() + (Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1]) || 3600) * 1000;
  }
  return Object.hasOwn(certs, kid) ? certs[kid] : null;
}

/** Checks a Firebase ID token from a finished SMS sign-in and returns the confirmed phone number. */
async function phoneFrom(idToken) {
  const wrong = new HttpError(401, 'The mobile number could not be confirmed. Please try again.');
  const parts = String(idToken ?? '').split('.');
  if (parts.length !== 3) throw wrong;
  let head;
  let body;
  try {
    [head, body] = parts.slice(0, 2).map((part) => JSON.parse(Buffer.from(part, 'base64url').toString()));
  } catch {
    throw wrong;
  }
  let cert;
  try {
    cert = head.alg === 'RS256' && (await certFor(String(head.kid)));
  } catch (err) {
    console.error('Firebase certificates could not be loaded:', err.message);
    throw new HttpError(502, 'Mobile sign-in is not reachable right now. Please try again.');
  }
  if (!cert || !crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), cert, Buffer.from(parts[2], 'base64url'))) throw wrong;
  const project = settings.get('firebase.project_id');
  const now = Date.now() / 1000;
  const right =
    body.aud === project &&
    body.iss === `https://securetoken.google.com/${project}` &&
    body.exp > now &&
    body.iat < now + 60 &&
    body.auth_time > now - 600 &&
    body.sub &&
    body.firebase?.sign_in_provider === 'phone' &&
    /^\+\d{8,15}$/.test(body.phone_number);
  if (!right) throw wrong;
  return body.phone_number;
}

module.exports = { phoneFrom };
