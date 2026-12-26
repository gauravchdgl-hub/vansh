const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { HttpError, wrap } = require('../lib/errors');
const { PAGES } = require('../content');
const { render } = require('../lib/markup');
const admin = require('../services/admin');
const admins = require('../services/admins');
const mail = require('../services/mail');
const pages = require('../services/pages');
const plans = require('../services/plans');
const settings = require('../services/settings');

const json = express.json({ limit: '500kb' });
const picture = express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '4mb' });
const id = (req) => {
  const n = Number(req.params.id);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(404, 'Not found.');
  return n;
};
const pageOf = (req) => Math.max(1, Math.min(10000, Number.parseInt(req.query.page, 10) || 1));

/* ---------- pages ---------- */
const views = express.Router();
views.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.path === '/login') return req.admin ? res.redirect('/superadmin') : res.render('admin/login');
  if (!req.admin) return res.redirect('/superadmin/login');
  res.locals.groups = settings.GROUPS;
  res.locals.money = plans.money;
  res.locals.date = (value) =>
    new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  next();
});
const show = (res, view, tab, title, data = {}) => res.render(`admin/${view}`, { tab, title, ...data });

views.get(
  '/',
  wrap(async (req, res) =>
    show(res, 'home', 'home', 'Dashboard', {
      ...(await admin.overview()),
      ready: { payment: settings.ready('razorpay'), google: settings.ready('google'), firebase: settings.ready('firebase'), email: mail.enabled() },
    }),
  ),
);
views.get(
  '/users',
  wrap(async (req, res) => {
    const page = pageOf(req);
    const q = String(req.query.q || '');
    show(res, 'users', 'users', 'Users', {
      ...(await admin.listUsers(q, page)),
      q,
      page,
      plans: (await plans.listPlans(true)).filter((p) => p.pricePaise),
    });
  }),
);
views.get(
  '/payments',
  wrap(async (req, res) => {
    const page = pageOf(req);
    show(res, 'payments', 'payments', 'Payments', { ...(await admin.listPayments(page)), page });
  }),
);
views.get(
  '/logins',
  wrap(async (req, res) => show(res, 'logins', 'logins', 'Super admin logins', { list: await admins.list() })),
);
views.get(
  '/plans',
  wrap(async (req, res) => show(res, 'plans', 'plans', 'Plans', { plans: await plans.listPlans(true) })),
);
views.get(
  '/pages',
  wrap(async (req, res) => show(res, 'pages', 'pages', 'Pages', { fixed: PAGES, list: await pages.listPages() })),
);
views.get('/pages/new', (req, res) => show(res, 'page', 'pages', 'New page', { item: null }));
views.get('/pages/text/:key', (req, res, next) => {
  const page = Object.hasOwn(PAGES, req.params.key) ? PAGES[req.params.key] : null;
  if (!page) return next();
  show(res, 'text', 'pages', page.name, { key: req.params.key, fixed: page });
});
views.get(
  '/pages/:id',
  wrap(async (req, res) => {
    const item = await pages.pageById(id(req));
    if (!item) throw new HttpError(404, 'This page was not found.');
    show(res, 'page', 'pages', item.title, { item });
  }),
);
views.get(
  '/questions',
  wrap(async (req, res) => show(res, 'questions', 'questions', 'Questions on the Help page', { list: await pages.listQuestions() })),
);
views.get('/settings/:group', (req, res, next) => {
  const form = settings.formOf(req.params.group);
  if (!form) return next();
  show(res, 'settings', `settings-${form.key}`, form.title, { form });
});

/* ---------- actions ---------- */
const api = express.Router();
const tries = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ error: 'Too many tries. Wait 15 minutes and try again.' }),
});
api.post(
  '/login',
  tries,
  json,
  wrap(async (req, res) => {
    await admins.signIn(res, req.body);
    res.json({ go: '/superadmin' });
  }),
);
api.use((req, res, next) => next(req.admin ? undefined : new HttpError(401, 'Your super admin login has ended. Sign in again.')));
api.post(
  '/logout',
  wrap(async (req, res) => {
    await admins.signOut(req, res);
    res.json({ go: '/superadmin/login' });
  }),
);
const act = (work) => wrap(async (req, res) => res.json((await work(req)) || { ok: true }));

api.post(
  '/admins',
  json,
  act(async (req) => {
    const email = await admins.add(req.body);
    await admin.log(req.admin, `Added the super admin ${email}`);
  }),
);
api.delete(
  '/admins/:id',
  act(async (req) => {
    const email = await admins.remove(req.admin, id(req));
    await admin.log(req.admin, `Removed the super admin ${email}`);
  }),
);
api.put(
  '/password',
  tries,
  json,
  act(async (req) => {
    await admins.changePassword(req.admin, req.body, req);
    await admin.log(req.admin, 'Changed the own password');
    return { message: 'Your password is changed.' };
  }),
);

api.post(
  '/users/:id',
  json,
  act(async (req) => admin.changeUser(req.admin, id(req), req.body).then(() => null)),
);

api.post(
  '/plans',
  json,
  act(async (req) => {
    await plans.savePlan(null, req.body);
    await admin.log(req.admin, `Added the plan ${req.body.name}`);
  }),
);
api.put(
  '/plans/:id',
  json,
  act(async (req) => {
    await plans.savePlan(id(req), req.body);
    await admin.log(req.admin, `Changed the plan ${req.body.name}`);
  }),
);
api.delete(
  '/plans/:id',
  act(async (req) => {
    await plans.deletePlan(id(req));
    await admin.log(req.admin, 'Deleted a plan');
  }),
);

api.put(
  '/texts/:key',
  json,
  act(async (req) => {
    await pages.saveTexts(req.params.key, req.body);
    await admin.log(req.admin, `Changed the texts of ${PAGES[req.params.key].name}`);
  }),
);
api.post(
  '/pages',
  json,
  act(async (req) => {
    const page = await pages.savePage(null, req.body);
    await admin.log(req.admin, `Added the page ${req.body.title}`);
    return { ok: true, go: `/superadmin/pages/${page}` };
  }),
);
api.post(
  '/preview',
  json,
  act(async (req) => ({ html: render(String(req.body?.body ?? '').slice(0, 100000)) })),
);
api.put(
  '/pages/:id',
  json,
  act(async (req) => {
    await pages.savePage(id(req), req.body);
    await admin.log(req.admin, `Changed the page ${req.body.title}`);
  }),
);
api.delete(
  '/pages/:id',
  act(async (req) => {
    await pages.deletePage(id(req));
    await admin.log(req.admin, 'Deleted a page');
  }),
);

api.post(
  '/questions',
  json,
  act(async (req) => pages.saveQuestion(null, req.body)),
);
api.put(
  '/questions/:id',
  json,
  act(async (req) => pages.saveQuestion(id(req), req.body)),
);
api.delete(
  '/questions/:id',
  act(async (req) => pages.deleteQuestion(id(req)).then(() => null)),
);

api.post(
  '/media',
  picture,
  act(async (req) => ({ url: await pages.saveMedia(req.body) })),
);

api.put(
  '/settings/:group',
  json,
  act(async (req) => {
    await settings.saveGroup(req.params.group, req.body);
    await admin.log(req.admin, `Changed the settings: ${settings.GROUPS[req.params.group].title}`);
  }),
);
api.delete(
  '/settings/field/:name',
  act(async (req) => {
    await settings.clearField(req.params.name);
    await admin.log(req.admin, `Removed the setting ${req.params.name}`);
  }),
);
api.post(
  '/mail-test',
  act(async (req) => {
    if (!mail.enabled()) throw new HttpError(422, 'Save the SMTP server first.');
    try {
      await mail.deliver(
        req.admin.email,
        `Test email from ${settings.get('site.name')}`,
        'Email works. You can now send invites and password links.',
      );
    } catch (err) {
      throw new HttpError(422, `The mail server answered: ${String(err.message).slice(0, 200)}`);
    }
    return { message: `Sent to ${req.admin.email}. Check the inbox and the spam folder.` };
  }),
);

module.exports = { views, api };
