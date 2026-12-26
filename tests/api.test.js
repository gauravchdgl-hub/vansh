// Needs an empty MySQL database. Set TEST_DB_NAME, TEST_DB_USER and TEST_DB_PASSWORD before running.
const test = require('node:test');
const assert = require('node:assert/strict');

if (!process.env.TEST_DB_NAME) throw new Error('Set TEST_DB_NAME to a separate test database.');
Object.assign(process.env, {
  NODE_ENV: 'test',
  APP_URL: 'http://127.0.0.1',
  DB_HOST: process.env.TEST_DB_HOST || '127.0.0.1',
  DB_PORT: process.env.TEST_DB_PORT || '3306',
  DB_NAME: process.env.TEST_DB_NAME,
  DB_USER: process.env.TEST_DB_USER,
  DB_PASSWORD: process.env.TEST_DB_PASSWORD || '',
  SMTP_HOST: '',
  SUPERADMIN_EMAIL: 'boss@example.com',
  SUPERADMIN_PASSWORD: 'first-boss-password',
  SETTINGS_KEY: 'a-test-key-that-is-longer-than-32-characters',
});

const app = require('../src/app');
const { pool, query, one } = require('../src/db');
const { migrate } = require('../src/migrate');
const { hash } = require('../src/lib/tokens');

let server;
let base;
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 1)]);

class Client {
  cookie = '';
  async call(method, path, body, headers = {}) {
    const raw = Buffer.isBuffer(body);
    const res = await fetch(base + path, {
      method,
      redirect: 'manual',
      headers: { origin: 'http://127.0.0.1', cookie: this.cookie, ...(body ? { 'content-type': raw ? 'image/jpeg' : 'application/json' } : {}), ...headers },
      body: raw ? body : body && JSON.stringify(body),
    });
    const set = res.headers.getSetCookie()[0];
    if (set) this.cookie = set.split(';')[0];
    const text = await res.text();
    let data = text;
    try {
      data = JSON.parse(text);
    } catch {}
    return { status: res.status, data, headers: res.headers };
  }
  async join(name) {
    const email = `${name.toLowerCase().replace(/\W/g, '')}@example.com`;
    assert.equal((await this.call('POST', '/api/register', { name, email, password: 'long-password' })).status, 201);
    assert.equal((await this.call('PUT', '/api/profile', { name, gender: 'm' })).status, 200);
    this.email = email;
    return this;
  }
  async tree() {
    return (await this.call('POST', '/api/trees', {})).data.id;
  }
  read = async (id) => (await this.call('GET', `/api/trees/${id}`)).data;
  save = (id, data) => this.call('PUT', `/api/trees/${id}`, { version: data.tree.version, handPlaced: false, people: data.people, rels: data.rels });
}

const person = (id, name, more = {}) => ({ id, name, g: 'm', photo: '', fb: '', ig: '', li: '', email: '', phone: '', addr: '', priv: 'family', x: 0, y: 0, ...more });
const grant = async (client, kind) => {
  const user = await one('SELECT id FROM users WHERE email = ?', [client.email]);
  await query("INSERT INTO entitlements (user_id, plan_id, source, starts_at) SELECT ?, id, 'test', UTC_TIMESTAMP() - INTERVAL 1 MINUTE FROM plans WHERE slug = ?", [user.id, kind]);
};

let amit;
let vikas;
let stranger;
let treeId;

test.before(async () => {
  const conn = await pool.getConnection();
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['admin_sessions', 'admins', 'admin_log', 'media', 'questions', 'pages', 'settings', 'payments', 'activity', 'photos', 'invites', 'tree_access', 'relationships', 'members', 'trees', 'entitlements', 'plans', 'password_resets', 'sessions', 'users', 'migrations']) await conn.query(`DROP TABLE IF EXISTS ${table}`);
  await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  conn.release();
  await migrate();
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  server.close();
  server.closeAllConnections();
  await pool.end();
});

test('accounts: register, sign in, sign out', async () => {
  amit = await new Client().join('Amit Sharma');
  assert.equal((await new Client().call('POST', '/api/register', { name: 'X', email: amit.email.toUpperCase(), password: 'long-password' })).status, 409);
  assert.equal((await new Client().call('POST', '/api/register', { name: 'X', email: 'x@example.com', password: 'short' })).status, 422);
  const other = new Client();
  assert.equal((await other.call('POST', '/api/login', { email: amit.email, password: 'wrong-password' })).status, 401);
  assert.equal((await other.call('POST', '/api/login', { email: { a: 1 }, password: ['x'] })).status, 401);
  assert.equal((await other.call('POST', '/api/login', { email: amit.email, password: 'long-password' })).status, 200);
  const old = other.cookie;
  await other.call('POST', '/api/logout');
  other.cookie = old;
  assert.equal((await other.call('POST', '/api/trees', {})).status, 401);
  const row = await one('SELECT password_hash AS h FROM users WHERE email = ?', [amit.email]);
  assert.match(row.h, /^\$2/);
});

test('changes from another website are blocked', async () => {
  assert.equal((await amit.call('POST', '/api/trees', {}, { origin: 'https://evil.example' })).status, 403);
});

test('password reset works once and closes old sessions', async () => {
  const c = await new Client().join('Reset Person');
  const { id } = await one('SELECT id FROM users WHERE email = ?', [c.email]);
  await query('INSERT INTO password_resets VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL 1 HOUR)', [hash('reset-token'), id]);
  const n = new Client();
  assert.equal((await n.call('POST', '/api/reset', { token: 'reset-token', password: 'another-password' })).status, 200);
  assert.equal((await new Client().call('POST', '/api/reset', { token: 'reset-token', password: 'another-password' })).status, 410);
  assert.equal((await c.call('POST', '/api/trees', {})).status, 401);
  assert.equal((await n.call('POST', '/api/login', { email: c.email, password: 'another-password' })).status, 200);
  assert.equal((await n.call('POST', '/api/forgot', { email: 'nobody@example.com' })).status, 200);
});

test('tree: create, save, load, soft delete and restore', async () => {
  treeId = await amit.tree();
  let data = await amit.read(treeId);
  assert.equal(data.tree.name, 'Sharma family');
  const me = data.tree.you;
  data.people.push(person('pdad', 'Ramesh Sharma', { phone: '+91 555 010 1144', priv: 'editors', x: -84.5, y: -236 }), person('pbro', 'Vikas Sharma'));
  data.rels.push({ id: 'r1', type: 'parent', a: 'pdad', b: me }, { id: 'r2', type: 'parent', a: 'pdad', b: 'pbro' });
  assert.equal((await amit.save(treeId, data)).status, 200);
  assert.equal((await amit.save(treeId, data)).status, 409, 'an old version must not overwrite');
  data = await amit.read(treeId);
  assert.equal(data.people.length, 3);
  assert.equal(data.rels.length, 2);
  assert.equal(data.people.find((p) => p.id === 'pdad').x, -84.5);
  const all = structuredClone(data);
  data.people = data.people.filter((p) => p.id !== 'pdad');
  data.rels = [];
  assert.equal((await amit.save(treeId, data)).status, 200);
  data = await amit.read(treeId);
  assert.equal(data.people.length, 2);
  all.tree.version = data.tree.version;
  assert.equal((await amit.save(treeId, all)).status, 200);
  assert.equal((await amit.read(treeId)).rels.length, 2);
});

test('tree: wrong relationships are refused', async () => {
  const good = await amit.read(treeId);
  const me = good.tree.you;
  const tryRels = async (rels) => (await amit.save(treeId, { ...good, rels })).status;
  assert.equal(await tryRels([{ id: 'r1', type: 'parent', a: 'pdad', b: me }, { id: 'r2', type: 'parent', a: me, b: 'pbro' }, { id: 'r3', type: 'parent', a: 'pbro', b: 'pdad' }]), 422);
  assert.equal(await tryRels([{ id: 'r1', type: 'partner', a: me, b: me }]), 422);
  assert.equal(await tryRels([{ id: 'r1', type: 'partner', a: me, b: 'pother' }]), 422);
  assert.equal(await tryRels([{ id: 'r1', type: 'partner', a: me, b: 'pbro' }, { id: 'r2', type: 'sibling', a: 'pbro', b: me }]), 422);
  assert.equal(await tryRels([{ id: 'r1', type: 'boss', a: me, b: 'pbro' }]), 400);
  assert.equal((await amit.save(treeId, { ...good, people: good.people.filter((p) => p.id !== me) })).status, 422);
  assert.equal((await amit.read(treeId)).rels.length, 2, 'nothing changes after a refused save');
});

test('strangers cannot reach a tree or its photos', async () => {
  stranger = await new Client().join('Stranger Person');
  const data = await amit.read(treeId);
  const photo = await amit.call('POST', `/api/trees/${treeId}/photos`, jpeg);
  assert.equal(photo.status, 201);
  assert.equal((await amit.call('GET', photo.data.url)).status, 200);
  assert.equal((await stranger.call('GET', photo.data.url)).status, 404);
  assert.equal((await new Client().call('GET', photo.data.url)).status, 302);
  assert.equal((await stranger.call('GET', `/api/trees/${treeId}`)).status, 404);
  assert.equal((await stranger.save(treeId, data)).status, 404);
  assert.equal((await stranger.call('POST', `/api/trees/${treeId}/photos`, jpeg)).status, 404);
  assert.equal((await stranger.call('DELETE', `/api/trees/${treeId}`)).status, 404);
  assert.equal((await amit.call('POST', `/api/trees/${treeId}/photos`, Buffer.alloc(400, 60))).status, 422, 'only real images');
  const own = await stranger.tree();
  const theirs = await stranger.read(own);
  theirs.people[0].photo = photo.data.url;
  await stranger.save(own, theirs);
  assert.equal((await stranger.read(own)).people[0].photo, '', 'a photo of another tree cannot be attached');
});

test('free plan: ten members, one tree, no invites', async () => {
  const data = await amit.read(treeId);
  for (let i = data.people.length; i < 10; i++) data.people.push(person(`pn${i}`, `Person ${i}`));
  assert.equal((await amit.save(treeId, data)).status, 200);
  const full = await amit.read(treeId);
  assert.equal((await amit.save(treeId, { ...full, people: [...full.people, person('pmore', 'One more')] })).status, 402);
  assert.equal((await amit.call('POST', '/api/trees', {})).status, 402);
  assert.equal((await amit.call('POST', `/api/trees/${treeId}/members/pbro/invite`, { channel: 'whatsapp', to: '+91 5550107788', role: 'viewer' })).status, 402);
  await grant(amit, 'family');
  const now = await amit.read(treeId);
  assert.equal((await amit.save(treeId, { ...now, people: [...now.people, person('pmore', 'One more')] })).status, 200);
  assert.equal((await amit.call('POST', '/api/trees', { name: 'Maternal side' })).status, 201);
});

test('invite: claim once, with the chosen access', async () => {
  const url = `/api/trees/${treeId}/members/pbro/invite`;
  const first = await amit.call('POST', url, { channel: 'whatsapp', to: '+91 5550107788', role: 'viewer' });
  assert.equal(first.status, 201);
  const second = await amit.call('POST', url, { channel: 'whatsapp', to: '+91 5550107788', role: 'viewer' });
  const token = (r) => r.data.link.split('/').at(-1);
  vikas = await new Client().join('Vikas Sharma');
  assert.equal((await vikas.call('POST', '/api/invites/accept', { token: token(first) })).status, 410, 'a new link replaces the old one');
  assert.equal((await vikas.call('GET', `/join/${token(second)}`)).status, 200);
  assert.equal((await amit.call('POST', '/api/invites/accept', { token: token(second) })).status, 409);
  const both = await Promise.all([vikas.call('POST', '/api/invites/accept', { token: token(second) }), stranger.call('POST', '/api/invites/accept', { token: token(second) })]);
  assert.equal(both.filter((r) => r.status === 200).length, 1, 'only one person can claim');
  if (both[0].status !== 200) vikas = stranger;
  assert.equal((await vikas.read(treeId)).tree.you, 'pbro');
});

test('viewer: sees allowed contacts, edits only the own profile', async () => {
  let data = await vikas.read(treeId);
  const dad = data.people.find((p) => p.id === 'pdad');
  assert.equal(dad.phone, '');
  assert.equal(dad.hidden, true);
  assert.equal((await vikas.save(treeId, data)).status, 403);
  assert.equal((await vikas.call('POST', `/api/trees/${treeId}/members/pdad/invite`, { channel: 'whatsapp', to: '+91 5550107788', role: 'admin' })).status, 403);
  assert.equal((await vikas.call('PATCH', `/api/trees/${treeId}/members/pbro/access`, { role: 'admin' })).status, 403);
  const me = data.people.find((p) => p.id === 'pbro');
  assert.equal((await vikas.call('PUT', `/api/trees/${treeId}/me`, { ...me, phone: '+91 5550999999', priv: 'me', x: 9999 })).status, 200);
  data = await amit.read(treeId);
  const seen = data.people.find((p) => p.id === 'pbro');
  assert.equal(seen.phone, '', 'a private number stays hidden from the admin too');
  assert.notEqual(seen.x, 9999);
  seen.priv = 'family';
  seen.name = 'Vikas S.';
  assert.equal((await amit.save(treeId, data)).status, 200);
  const own = (await vikas.read(treeId)).people.find((p) => p.id === 'pbro');
  assert.equal(own.phone, '+91 5550999999', 'saving the tree must not erase hidden contacts');
  assert.equal(own.priv, 'me', 'nobody else can change the privacy choice');
  assert.equal(own.name, 'Vikas S.');
});

test('access: change role, protect joined members, remove access', async () => {
  const path = `/api/trees/${treeId}/members/pbro/access`;
  assert.equal((await amit.call('PATCH', path, { role: 'editor' })).status, 200);
  let data = await vikas.read(treeId);
  assert.equal(data.people.find((p) => p.id === 'pdad').phone, '+91 555 010 1144');
  assert.equal((await vikas.save(treeId, data)).status, 200);
  data = await amit.read(treeId);
  const without = { ...data, people: data.people.filter((p) => p.id !== 'pbro'), rels: data.rels.filter((r) => ![r.a, r.b].includes('pbro')) };
  assert.equal((await amit.save(treeId, without)).status, 422);
  assert.equal((await amit.call('DELETE', `/api/trees/${treeId}/members/${data.tree.you}/access`)).status, 422);
  assert.equal((await amit.call('DELETE', path)).status, 200);
  assert.equal((await vikas.call('GET', `/api/trees/${treeId}`)).status, 404);
  assert.equal((await amit.save(treeId, without)).status, 200);
});

test('two saves at the same moment: one wins, one is told to reload', async () => {
  const data = await amit.read(treeId);
  const results = await Promise.all([amit.save(treeId, data), amit.save(treeId, data)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
});

/* ---------- admin panel, payments and other sign-ins ---------- */
const crypto = require('node:crypto');
const settings = require('../src/services/settings');
const realFetch = globalThis.fetch;
const outside = {};
globalThis.fetch = (url, options) => {
  const { host } = new URL(url);
  if (host.startsWith('127.0.0.1')) return realFetch(url, options);
  assert.ok(outside[host], `unexpected call to ${host}`);
  return outside[host](String(url), options);
};
const answer = (body, headers) => new Response(JSON.stringify(body), { status: 200, headers });

let boss;

test('admin: closed for everyone else, secrets never come back', async () => {
  const { prepareSuperAdmin } = require('../src/services/admins');
  await prepareSuperAdmin();
  const family = await new Client().join('Family Admin');
  for (const c of [family, new Client()]) {
    assert.equal((await c.call('PUT', '/api/admin/settings/general', { 'site.name': 'Hacked' })).status, 401);
    assert.equal((await c.call('GET', '/superadmin')).headers.get('location'), '/superadmin/login');
  }
  boss = new Client();
  assert.equal((await boss.call('POST', '/api/admin/login', { email: 'boss@example.com', password: 'long-password' })).status, 401);
  assert.equal((await boss.call('POST', '/api/admin/login', { email: family.email, password: 'long-password' })).status, 401, 'a family account does not open the dashboard');
  assert.equal((await boss.call('POST', '/api/admin/login', { email: 'boss@example.com', password: 'first-boss-password' })).status, 200);
  assert.equal((await boss.call('POST', '/api/trees', {})).status, 401, 'the dashboard login does not open trees');

  assert.equal((await boss.call('PUT', '/api/admin/password', { current: 'wrong', password: 'second-boss-password' })).status, 422);
  assert.equal((await boss.call('PUT', '/api/admin/password', { current: 'first-boss-password', password: 'second-boss-password' })).status, 200);
  await prepareSuperAdmin();
  assert.equal((await new Client().call('POST', '/api/admin/login', { email: 'boss@example.com', password: 'first-boss-password' })).status, 401, 'a restart does not bring the old password back');
  assert.equal((await boss.call('POST', '/api/admin/admins', { email: 'two@example.com', password: 'short' })).status, 422);
  assert.equal((await boss.call('POST', '/api/admin/admins', { email: 'two@example.com', password: 'another-long-one' })).status, 200);
  const rows = await query('SELECT id, email FROM admins ORDER BY id');
  const second = new Client();
  assert.equal((await second.call('POST', '/api/admin/login', { email: 'two@example.com', password: 'another-long-one' })).status, 200);
  assert.equal((await boss.call('DELETE', `/api/admin/admins/${rows[0].id}`)).status, 422);
  assert.equal((await boss.call('DELETE', `/api/admin/admins/${rows[1].id}`)).status, 200);
  assert.equal((await second.call('GET', '/superadmin')).status, 302, 'a removed super admin is out at once');
  const config = require('../src/config');
  config.superAdmin.password = 'third-boss-password';
  await prepareSuperAdmin();
  assert.equal((await boss.call('GET', '/superadmin')).status, 302);
  assert.equal((await boss.call('POST', '/api/admin/login', { email: 'boss@example.com', password: 'third-boss-password' })).status, 200, 'a new password in the environment resets it');
  for (const page of ['', '/users', '/payments', '/plans', '/pages', '/pages/new', '/pages/text/home', '/questions', '/logins', '/settings/general', '/settings/google', '/settings/firebase', '/settings/email', '/settings/payment']) {
    assert.equal((await boss.call('GET', `/superadmin${page}`)).status, 200, page);
  }
  assert.equal((await boss.call('PUT', '/api/admin/settings/payment', { 'razorpay.on': true })).status, 422, 'cannot switch on without keys');
  const keys = { 'razorpay.on': true, 'razorpay.key_id': 'rzp_test_abc', 'razorpay.key_secret': 'top-secret-value', 'razorpay.webhook_secret': 'hook-secret-value' };
  assert.equal((await boss.call('PUT', '/api/admin/settings/payment', keys)).status, 200);
  const row = await one("SELECT value FROM settings WHERE name = 'razorpay.key_secret'");
  assert.ok(row.value.startsWith('v1.') && !row.value.includes('top-secret'));
  assert.ok(!(await boss.call('GET', '/superadmin/settings/payment')).data.includes('top-secret-value'));
  await boss.call('PUT', '/api/admin/settings/payment', { 'razorpay.key_secret': '' });
  assert.equal(settings.get('razorpay.key_secret'), 'top-secret-value', 'an empty field keeps the saved secret');
  assert.equal((await boss.call('PUT', '/api/admin/settings/constructor', {})).status, 404);
});

test('admin: website name, texts, own pages and questions', async () => {
  await boss.call('PUT', '/api/admin/settings/general', { 'site.name': 'Parivar <b>', 'site.email': 'hello@example.com' });
  let home = (await new Client().call('GET', '/')).data;
  assert.ok(home.includes('Parivar &lt;b&gt;') && home.includes('hello@example.com'));
  await boss.call('PUT', '/api/admin/settings/general', { 'site.name': 'Vansh' });
  await boss.call('PUT', '/api/admin/texts/home', { 'home.01': 'New <i>heading' });
  home = (await new Client().call('GET', '/')).data;
  assert.ok(home.includes('New &lt;i&gt;heading'));
  await boss.call('PUT', '/api/admin/texts/home', { 'home.01': '' });
  assert.ok((await new Client().call('GET', '/')).data.includes('Your family’s story, on one tree'));
  const page = { title: 'Privacy policy', slug: '', body: '## What we keep\n\n<script>alert(1)</script> **bold** [ok](https://example.com) [bad](javascript:alert(1)) [q](https://x.com/"onclick=1)\n\n- one\n- two', published: true, place: 'menu' };
  assert.equal((await boss.call('POST', '/api/admin/pages', page)).status, 200);
  const open = (await new Client().call('GET', '/privacy-policy')).data;
  assert.ok(open.includes('<h2>What we keep</h2>') && open.includes('<b>bold</b>') && open.includes('<li>two</li>') && open.includes('href="https://example.com"'));
  assert.ok(!open.includes('<script>alert') && !open.includes('javascript:') && !open.includes('"onclick'));
  assert.ok((await new Client().call('GET', '/pricing')).data.includes('href="/privacy-policy"'));
  assert.equal((await boss.call('POST', '/api/admin/pages', { ...page, slug: 'admin' })).status, 422);
  assert.equal((await boss.call('POST', '/api/admin/pages', page)).status, 409);
  assert.equal((await boss.call('POST', '/api/admin/questions', { question: 'Is it new?', answer: 'Yes.' })).status, 200);
  assert.ok((await new Client().call('GET', '/help')).data.includes('Is it new?'));
});

test('admin: a new plan works at once, used plans stay', async () => {
  const plan = { name: 'Small family', price: '199', days: '30', memberLimit: '25', treeLimit: '2', invites: true, noWatermark: false, points: '25 members', active: true, position: '2' };
  assert.equal((await boss.call('POST', '/api/admin/plans', { ...plan, price: '0' })).status, 422);
  assert.equal((await boss.call('POST', '/api/admin/plans', plan)).status, 200);
  const shown = (await new Client().call('GET', '/pricing')).data;
  assert.ok(shown.includes('Small family') && shown.includes('₹199'));
  const { id } = await one("SELECT id FROM plans WHERE slug = 'small-family'");
  const buyer = await new Client().join('Plan Person');
  const user = await one('SELECT id FROM users WHERE email = ?', [buyer.email]);
  assert.equal((await boss.call('POST', `/api/admin/users/${user.id}`, { action: 'plan', plan: id })).status, 200);
  const tree = await buyer.tree();
  assert.deepEqual((await buyer.read(tree)).tree.plan, { name: 'Small family', slugs: ['small-family'], memberLimit: 25, treeLimit: 2, invites: true, watermark: true, allThemes: false });
  assert.equal((await boss.call('DELETE', `/api/admin/plans/${id}`)).status, 422);
  const free = await one("SELECT id FROM plans WHERE slug = 'free'");
  assert.equal((await boss.call('DELETE', `/api/admin/plans/${free.id}`)).status, 422);
  await boss.call('POST', `/api/admin/users/${user.id}`, { action: 'end' });
  assert.equal((await buyer.read(tree)).tree.plan.name, 'Free');
  await boss.call('POST', `/api/admin/users/${user.id}`, { action: 'block' });
  assert.equal((await buyer.call('GET', `/api/trees/${tree}`)).status, 401);
  assert.equal((await buyer.call('POST', '/api/login', { email: buyer.email, password: 'long-password' })).status, 403);
});

test('payments: only a real, complete payment starts the plan, and only once', async () => {
  const buyer = await new Client().join('Paying Person');
  const user = await one('SELECT id FROM users WHERE email = ?', [buyer.email]);
  let made = 0;
  let payment = {};
  outside['api.razorpay.com'] = async (url, options) => {
    if (url.endsWith('/orders')) {
      assert.equal(JSON.parse(options.body).amount, 99900, 'the price comes from the server');
      return answer({ id: `order_${++made}` });
    }
    return answer(payment);
  };
  const sign = (data, key = 'top-secret-value') => crypto.createHmac('sha256', key).update(data).digest('hex');
  const order = (await buyer.call('POST', '/api/payments/order', { plan: 'family', amount: 1 })).data.order;
  const plans = async () => (await one('SELECT COUNT(*) AS n FROM entitlements WHERE user_id = ?', [user.id])).n;
  assert.equal((await buyer.call('POST', '/api/payments/confirm', { order, payment: 'pay_1', signature: 'x'.repeat(64) })).status, 422);
  const good = { order, payment: 'pay_1', signature: sign(`${order}|pay_1`) };
  payment = { status: 'captured', order_id: order, amount: 100 };
  assert.equal((await buyer.call('POST', '/api/payments/confirm', good)).status, 422, 'a wrong amount is refused');
  payment = { status: 'captured', order_id: order, amount: 99900 };
  assert.equal((await amit.call('POST', '/api/payments/confirm', good)).status, 422, 'someone else cannot use the order');
  assert.equal(await plans(), 0);

  const hook = (event, entity, key = 'hook-secret-value') => {
    const body = JSON.stringify({ event, payload: { payment: { entity } } });
    return realFetch(`${base}/api/payments/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': sign(body, key) }, body });
  };
  const paid = { id: 'pay_1', order_id: order, amount: 99900, status: 'captured' };
  assert.equal((await hook('payment.captured', paid, 'wrong')).status, 400);
  const all = await Promise.all([buyer.call('POST', '/api/payments/confirm', good), hook('payment.captured', paid), hook('order.paid', paid)]);
  assert.deepEqual(all.map((r) => r.status), [200, 200, 200]);
  assert.equal(await plans(), 1, 'three messages, one plan');

  const again = (await buyer.call('POST', '/api/payments/order', { plan: 'family' })).data.order;
  await hook('payment.captured', { ...paid, id: 'pay_2', order_id: again });
  const { days } = await one('SELECT DATEDIFF(MAX(ends_at), UTC_TIMESTAMP()) AS days FROM entitlements WHERE user_id = ?', [user.id]);
  assert.ok(days >= 729, 'an early renewal is added after the running year');
  await hook('refund.processed', { ...paid, id: 'pay_2', order_id: again, amount_refunded: 99900 });
  await hook('refund.processed', { ...paid, amount_refunded: 99900 });
  const tree = await buyer.tree();
  assert.equal((await buyer.read(tree)).tree.plan.name, 'Free', 'a refund ends the plan');
});

test('Google login: creates, links safely and checks the state', async () => {
  await boss.call('PUT', '/api/admin/settings/google', { 'google.on': true, 'google.client_id': 'client-1', 'google.client_secret': 'google-secret' });
  const run = async (claims, change = (s) => s) => {
    const c = new Client();
    const start = await c.call('GET', '/auth/google?next=/families');
    const url = new URL(start.headers.get('location'));
    outside['oauth2.googleapis.com'] = async () => {
      const body = { aud: 'client-1', iss: 'https://accounts.google.com', exp: Date.now() / 1000 + 600, nonce: url.searchParams.get('nonce'), email_verified: true, ...claims };
      return answer({ id_token: `x.${Buffer.from(JSON.stringify(body)).toString('base64url')}.x` });
    };
    const res = await realFetch(`${base}/auth/google/callback?code=abc&state=${change(url.searchParams.get('state'))}`, { redirect: 'manual', headers: { cookie: c.cookie } });
    c.cookie = res.headers.getSetCookie().find((s) => s.startsWith('vansh='))?.split(';')[0] || '';
    c.status = res.status;
    return c;
  };
  const fresh = await run({ sub: 'g1', email: 'google@example.com', name: 'Google Person' });
  assert.equal(fresh.status, 302);
  assert.equal((await fresh.call('PUT', '/api/profile', { name: 'Google Person', gender: 'f' })).status, 200);
  assert.equal((await run({ sub: 'g2', email: 'a@example.com' }, () => 'other')).status, 400);
  assert.equal((await run({ sub: 'g2', email: 'a@example.com', aud: 'other' })).status, 400);
  assert.equal((await run({ sub: 'g2', email: 'a@example.com', email_verified: false })).status, 400);
  const early = await new Client().join('Early Bird');
  const owner = await run({ sub: 'g3', email: early.email, name: 'Early Bird' });
  assert.equal(owner.status, 302);
  assert.equal((await early.call('POST', '/api/trees', {})).status, 401, 'an unproven password session is closed');
  assert.equal((await early.call('POST', '/api/login', { email: early.email, password: 'long-password' })).status, 401);
});

test('mobile login: only a token signed by Firebase for this project counts', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  outside['www.googleapis.com'] = async () => answer({ k1: publicKey.export({ type: 'spki', format: 'pem' }) }, { 'cache-control': 'max-age=60' });
  await boss.call('PUT', '/api/admin/settings/firebase', { 'firebase.on': true, 'firebase.api_key': 'k', 'firebase.auth_domain': 'demo.firebaseapp.com', 'firebase.project_id': 'demo', 'firebase.app_id': 'a' });
  const now = Math.floor(Date.now() / 1000);
  const token = (more = {}, signer = privateKey) => {
    const claims = { aud: 'demo', iss: 'https://securetoken.google.com/demo', exp: now + 600, iat: now, auth_time: now, sub: 'u1', phone_number: '+915550101234', firebase: { sign_in_provider: 'phone' }, ...more };
    const data = [{ alg: 'RS256', kid: 'k1' }, claims].map((part) => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.');
    return `${data}.${crypto.sign('RSA-SHA256', Buffer.from(data), signer).toString('base64url')}`;
  };
  const enter = async (idToken) => {
    const c = new Client();
    c.status = (await c.call('POST', '/api/login/phone', { idToken })).status;
    return c;
  };
  const person = await enter(token());
  assert.equal(person.status, 200);
  assert.equal((await enter(token())).status, 200);
  assert.equal((await one("SELECT COUNT(*) AS n FROM users WHERE phone = '+915550101234'")).n, 1);
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  for (const bad of [token({ aud: 'other' }), token({ exp: now - 5 }), token({ auth_time: now - 5000 }), token({ firebase: { sign_in_provider: 'password' } }), token({}, other), 'nonsense', null]) {
    assert.equal((await enter(bad)).status, 401);
  }
  assert.equal((await person.call('PUT', '/api/profile', { name: 'Mobile Person', gender: 'm' })).status, 200);
  assert.ok(await person.tree());
  assert.match((await new Client().call('GET', '/login')).headers.get('content-security-policy'), /gstatic/);
  assert.doesNotMatch((await new Client().call('GET', '/')).headers.get('content-security-policy'), /gstatic\.com 'self'|razorpay/);
});

test('poster: real PDF, right paper, themes by plan, only for the family', async () => {
  const c = await new Client().join('Poster Person');
  const id = await c.tree();
  const data = await c.read(id);
  data.people[0].about = 'First line\n\n\n\nSecond line';
  data.people[0].photo = '';
  data.people.push(person('pdadi', 'श्रीमती कमला शर्मा', { g: 'f', y: -236 }), person('pguru', 'ਗੁਰਪ੍ਰੀਤ 😀 Singh', { x: 168 }));
  data.rels.push({ id: 'r1', type: 'parent', a: 'pdadi', b: data.tree.you });
  assert.equal((await c.save(id, data)).status, 200);
  assert.equal((await c.read(id)).people[0].about, 'First line\n\nSecond line');
  const make = async (who, set, labels = {}) => {
    const res = await realFetch(`${base}/api/trees/${id}/poster`, { method: 'POST', headers: { origin: 'http://127.0.0.1', cookie: who.cookie, 'content-type': 'application/json' }, body: JSON.stringify({ set, labels }) });
    return { status: res.status, type: res.headers.get('content-type'), body: Buffer.from(await res.arrayBuffer()) };
  };
  for (const [size, lay, box] of [['A4', 'l', /MediaBox \[0 0 841\.89 595\.28\]/], ['A3', 'p', /MediaBox \[0 0 841\.89 1190\.55\]/]]) {
    const pdf = await make(c, { size, lay, title: 'शर्मा family' }, { pdadi: 'Grandmother', __proto__: 'x' });
    assert.equal(pdf.status, 200);
    assert.equal(pdf.type, 'application/pdf');
    assert.match(pdf.body.toString('latin1'), box);
  }
  const { family } = require('../public/js/poster');
  const links = [
    { type: 'parent', a: 'p1', b: 'p2' },
    { type: 'partner', a: 'p2', b: 'p3' },
    { type: 'parent', a: 'p4', b: 'p3' },
    { type: 'parent', a: 'p2', b: 'p5' },
  ];
  const ids = ['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => ({ id }));
  assert.deepEqual(
    family(ids, links, 'p2').people.map((p) => p.id),
    ['p2', 'p3', 'p5'],
  );
  assert.equal((await make(c, { branch: 'pdadi' })).status, 200);
  assert.equal((await make(c, { theme: 'royal' })).status, 402);
  await grant(c, 'family');
  assert.equal((await make(c, { theme: 'royal', spots: { l: { pdadi: [0.5, 0.5], bad: [9, 9] } } })).status, 200);
  assert.equal((await make(stranger, {})).status, 404);
  assert.equal((await c.call('PUT', `/api/trees/${id}/poster`, { theme: 'autumn', scale: 99, spots: { l: { pdadi: [0.2, 0.3], x: 1 } }, evil: 1 })).status, 200);
  const saved = (await c.read(id)).tree.poster;
  assert.deepEqual([saved.theme, saved.scale, saved.spots.l, saved.evil], ['autumn', 1.4, { pdadi: [0.2, 0.3] }, undefined]);
  assert.equal((await stranger.call('PUT', `/api/trees/${id}/poster`, {})).status, 404);
});
