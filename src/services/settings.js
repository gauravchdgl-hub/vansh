const crypto = require('crypto');
const config = require('../config');
const { query, transaction } = require('../db');
const { HttpError } = require('../lib/errors');
const { text } = require('../lib/validate');

const field = (name, label, more = {}) => ({ name, label, type: 'text', ...more });

/** Everything the admin panel can set. Fields marked secret are encrypted and never sent back to the browser. */
const GROUPS = {
  general: {
    title: 'Website',
    about: 'The name, logo and contact details shown on the website.',
    fields: [
      field('site.name', 'Website name', { fallback: 'Vansh', required: true, max: 40 }),
      field('site.logo', 'Logo', { type: 'image', fallback: '/img/logo.jpg' }),
      field('site.poster', 'Picture on the home page', { type: 'image', fallback: '/img/oak.jpg' }),
      field('site.email', 'Contact email', { type: 'email' }),
      field('site.phone', 'Contact phone', { type: 'tel', max: 30 }),
      field('site.address', 'Address', { type: 'area', max: 300 }),
      field('site.footer', 'Line at the bottom of every page', { max: 160 }),
      field('site.signup', 'New people can create an account', { type: 'switch', fallback: '1' }),
    ],
  },
  google: {
    title: 'Google login',
    about: 'Adds a “Continue with Google” button. Create an OAuth client of the type Web application in the Google Cloud Console.',
    copy: { label: 'Authorised redirect URI, to paste in Google', path: '/auth/google/callback' },
    fields: [
      field('google.on', 'Show Google login', { type: 'switch' }),
      field('google.client_id', 'Client ID', { max: 200 }),
      field('google.client_secret', 'Client secret', { type: 'password', secret: true }),
    ],
    needs: ['google.client_id', 'google.client_secret'],
  },
  firebase: {
    title: 'Mobile login (Firebase)',
    about:
      'Adds sign-in with a code by SMS. In the Firebase console, switch on the Phone provider and add this website to the authorised domains. Copy the values from the web app settings.',
    fields: [
      field('firebase.on', 'Show mobile login', { type: 'switch' }),
      field('firebase.api_key', 'apiKey', { max: 100 }),
      field('firebase.auth_domain', 'authDomain', { max: 120, pattern: /^[a-z0-9.-]+$/i }),
      field('firebase.project_id', 'projectId', { max: 80, pattern: /^[a-z0-9-]+$/i }),
      field('firebase.app_id', 'appId', { max: 120 }),
    ],
    needs: ['firebase.api_key', 'firebase.auth_domain', 'firebase.project_id', 'firebase.app_id'],
  },
  email: {
    title: 'Email',
    about: 'Used for invites and password links. Your hosting shows these values next to the mailbox.',
    test: true,
    fields: [
      field('mail.host', 'SMTP server', { max: 120 }),
      field('mail.port', 'Port', { type: 'number', fallback: '465' }),
      field('mail.user', 'Username', { max: 190 }),
      field('mail.password', 'Password', { type: 'password', secret: true }),
      field('mail.from', 'Sender, for example Vansh <hello@your-domain.com>', { max: 190 }),
    ],
  },
  payment: {
    title: 'Payments (Razorpay)',
    about:
      'Use the test keys first. In the Razorpay dashboard, switch on automatic capture and add the webhook with the events payment.captured, order.paid, payment.failed and refund.processed.',
    copy: { label: 'Webhook URL, to paste in Razorpay', path: '/api/payments/webhook' },
    fields: [
      field('razorpay.on', 'Take online payments', { type: 'switch' }),
      field('razorpay.key_id', 'Key ID', { max: 60 }),
      field('razorpay.key_secret', 'Key secret', { type: 'password', secret: true }),
      field('razorpay.webhook_secret', 'Webhook secret', { type: 'password', secret: true }),
    ],
    needs: ['razorpay.key_id', 'razorpay.key_secret'],
  },
};

const FIELDS = new Map(Object.values(GROUPS).flatMap((group) => group.fields.map((f) => [f.name, f])));
const FRESH_MS = 15000;
let values = new Map();
let loadedAt = 0;
let loading = null;

const key = () => crypto.createHash('sha256').update(config.settingsKey).digest();

function lock(plain) {
  if (config.settingsKey.length < 32) {
    throw new HttpError(
      422,
      'Add SETTINGS_KEY with at least 32 characters to the environment variables first. It keeps passwords and API secrets encrypted.',
    );
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `v1.${Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url')}`;
}

function unlock(stored) {
  try {
    const raw = Buffer.from(stored.slice(3), 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

async function load() {
  const rows = await query('SELECT name, value FROM settings');
  values = new Map(rows.map((row) => [row.name, FIELDS.get(row.name)?.secret ? unlock(row.value) : row.value]));
  loadedAt = Date.now();
}

/** Keeps the values fresh when several copies of the website run at once. */
async function refresh(force = false) {
  if (!force && Date.now() - loadedAt < FRESH_MS) return;
  loading ??= load().finally(() => {
    loading = null;
  });
  await loading;
}

const get = (name) => values.get(name) || FIELDS.get(name)?.fallback || '';
const isOn = (name) => (values.has(name) ? values.get(name) === '1' : FIELDS.get(name)?.fallback === '1');
const ready = (group) =>
  isOn(`${group}.on`) &&
  Object.values(GROUPS)
    .find((g) => g.fields[0].name === `${group}.on`)
    .needs.every((name) => get(name));

function clean(f, input) {
  if (f.type === 'switch') return input === true || input === '1' ? '1' : '0';
  const value =
    f.type === 'area'
      ? String(input ?? '')
          .replace(/\r/g, '')
          .trim()
          .slice(0, f.max || 500)
      : text(input, f.max || 200);
  if (f.required && !value) throw new HttpError(422, `Fill in: ${f.label}.`);
  if (value && f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new HttpError(422, 'Enter a valid email address.');
  if (value && f.type === 'number' && !(Number(value) > 0 && Number(value) < 65536)) throw new HttpError(422, `${f.label} must be a number.`);
  if (value && f.type === 'image' && !/^\/media\/[a-f0-9]{24}$/.test(value)) throw new HttpError(422, 'Upload the picture again.');
  if (value && f.pattern && !f.pattern.test(value)) throw new HttpError(422, `Check the value of ${f.label}.`);
  return value;
}

async function store(changes) {
  await transaction(async (conn) => {
    for (const [name, value] of changes) {
      if (value === null) await query('DELETE FROM settings WHERE name = ?', [name], conn);
      else await query('INSERT INTO settings (name, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [name, value], conn);
    }
  });
  await load();
}

async function saveGroup(groupKey, body) {
  const group = Object.hasOwn(GROUPS, groupKey) ? GROUPS[groupKey] : null;
  if (!group) throw new HttpError(404, 'This settings page was not found.');
  const changes = new Map();
  const after = new Map(values);
  for (const f of group.fields) {
    if (!(f.name in (body || {}))) continue;
    const value = clean(f, body[f.name]);
    // An empty secret or picture field means: keep what is already saved.
    if ((f.secret || f.type === 'image') && !value) continue;
    after.set(f.name, value);
    changes.set(f.name, f.secret ? lock(value) : value || null);
  }
  const first = group.fields[0];
  if (group.needs && after.get(first.name) === '1') {
    const empty = group.needs.filter((name) => !after.get(name));
    if (empty.length) throw new HttpError(422, `Before switching this on, fill in: ${empty.map((name) => FIELDS.get(name).label).join(', ')}.`);
  }
  await store(changes);
}

async function clearField(name) {
  const f = FIELDS.get(name);
  if (!f || !(f.secret || f.type === 'image')) throw new HttpError(404, 'This setting was not found.');
  await store([[name, null]]);
}

/** Values for the admin form. Secrets only say whether they are saved. */
function formOf(groupKey) {
  const group = Object.hasOwn(GROUPS, groupKey) ? GROUPS[groupKey] : null;
  if (!group) return null;
  return {
    ...group,
    key: groupKey,
    copy: group.copy ? { label: group.copy.label, value: config.appUrl + group.copy.path } : null,
    fields: group.fields.map((f) => ({
      ...f,
      value: f.secret ? '' : f.type === 'switch' ? isOn(f.name) : get(f.name),
      saved: Boolean(values.get(f.name)),
    })),
  };
}

const textOf = (name) => values.get(name);

module.exports = { GROUPS, refresh, get, isOn, ready, store, saveGroup, clearField, formOf, textOf };
