const crypto = require('crypto');
const config = require('../config');
const { HttpError } = require('../lib/errors');
const { secret } = require('../lib/tokens');
const settings = require('./settings');

const COOKIE = 'vansh_google';
const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/auth/google' };
const redirectUri = () => `${config.appUrl}/auth/google/callback`;

function begin(res, next) {
  const flow = { state: secret(), nonce: secret(), verifier: secret(), next };
  res.cookie(COOKIE, Buffer.from(JSON.stringify(flow)).toString('base64url'), { ...cookieOptions, maxAge: 10 * 60 * 1000 });
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: settings.get('google.client_id'),
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: crypto.createHash('sha256').update(flow.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  })}`;
}

async function finish(req, res) {
  const stopped = new HttpError(400, 'Google sign-in was not completed. Please try again.');
  const saved = /(?:^|;\s*)vansh_google=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
  res.clearCookie(COOKIE, cookieOptions);
  let flow;
  try {
    flow = JSON.parse(Buffer.from(saved, 'base64url').toString());
  } catch {
    throw stopped;
  }
  if (!flow.state || flow.state !== req.query.state || !req.query.code) throw stopped;

  let person;
  try {
    const answer = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({
        code: String(req.query.code),
        client_id: settings.get('google.client_id'),
        client_secret: settings.get('google.client_secret'),
        redirect_uri: redirectUri(),
        grant_type: 'authorization_code',
        code_verifier: flow.verifier,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await answer.json();
    if (!answer.ok) throw new Error(data.error_description || data.error);
    // This token comes straight from Google over HTTPS, so its contents can be read without a separate signature check.
    person = JSON.parse(Buffer.from(data.id_token.split('.')[1], 'base64url').toString());
  } catch (err) {
    console.error('Google sign-in failed:', err.message);
    throw stopped;
  }
  const right =
    person.aud === settings.get('google.client_id') &&
    ['https://accounts.google.com', 'accounts.google.com'].includes(person.iss) &&
    person.exp * 1000 > Date.now() &&
    person.nonce === flow.nonce &&
    person.sub;
  if (!right) throw stopped;
  if (person.email_verified !== true) throw new HttpError(400, 'Google has not confirmed this email address yet.');
  return { person, next: flow.next };
}

module.exports = { begin, finish };
