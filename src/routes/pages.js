const express = require('express');
const { wrap, HttpError } = require('../lib/errors');
const { forService, RAZORPAY, FIREBASE } = require('../middleware');
const { render } = require('../lib/markup');
const accounts = require('../services/accounts');
const photos = require('../services/photos');
const trees = require('../services/trees');
const invites = require('../services/invites');
const plans = require('../services/plans');
const pages = require('../services/pages');
const google = require('../services/google');
const sessions = require('../services/sessions');
const settings = require('../services/settings');
const mail = require('../services/mail');

const router = express.Router();
const LOCAL = /^\/(?![/\\])[\w/-]*$/;
const nextPath = (value) => (LOCAL.test(String(value || '')) ? String(value) : '/families');
const signedIn = (req, res, next) => (req.user ? next() : res.redirect(`/login?next=${encodeURIComponent(req.originalUrl.split('?')[0])}`));

const fixed = (page) => ({ page, title: pages.t(`${page}.title`), description: pages.t(`${page}.description`) });

router.get('/', (req, res) => res.render('home', fixed('home')));
router.get('/how-it-works', (req, res) => res.render('how', fixed('how')));
router.get(
  '/pricing',
  wrap(async (req, res) => {
    const [list, mine] = await Promise.all([plans.listPlans(), req.user ? plans.planOf(req.user.id) : null]);
    const yes = (value) => (value ? 'Yes' : 'No');
    const comparison = [
      ['Trees', (p) => p.treeLimit ?? 'Multiple'],
      ['Members', (p) => p.memberLimit ?? 'Unlimited'],
      ['Private invites', (p) => yes(p.invites)],
      ['Poster watermark', (p) => yes(!p.noWatermark)],
      ['Poster themes', (p) => (p.allThemes ? 'All' : 'Oak and Classic')],
      ['Payment', (p) => p.every],
    ].map(([label, cell]) => [label, ...list.map(cell)]);
    res.render('pricing', { ...fixed('pricing'), plans: list, comparison, mine });
  }),
);
router.get(
  '/help',
  wrap(async (req, res) => res.render('help', { ...fixed('help'), questions: await pages.listQuestions() })),
);

router.get(
  '/start/:plan',
  wrap(async (req, res, next) => {
    const plan = await plans.planBySlug(req.params.plan);
    if (!plan) return next();
    if (!plan.pricePaise) return res.redirect(req.user ? '/families' : '/register');
    const open = settings.ready('razorpay');
    if (open && !req.user) return res.redirect(`/register?next=/start/${plan.slug}`);
    if (open) forService(res, RAZORPAY);
    res.set('Cache-Control', 'no-store').render('plan', { page: '', title: 'Confirm your plan', plan, open });
  }),
);

const loginOptions = (res) => {
  const mobile = settings.ready('firebase');
  if (mobile) forService(res, FIREBASE);
  return {
    google: settings.ready('google'),
    firebase: mobile && {
      apiKey: settings.get('firebase.api_key'),
      authDomain: settings.get('firebase.auth_domain'),
      projectId: settings.get('firebase.project_id'),
      appId: settings.get('firebase.app_id'),
    },
    signup: settings.isOn('site.signup'),
  };
};

for (const [path, view, title] of [
  ['/register', 'register', 'Create your account'],
  ['/login', 'login', 'Sign in'],
]) {
  router.get(path, (req, res) => {
    const next = nextPath(req.query.next);
    if (req.user) return res.redirect(next);
    res.render(view, { page: view, title, next, ...loginOptions(res) });
  });
}
router.get('/forgot', (req, res) => res.render('forgot', { page: '', title: 'Forgot password', mailOn: mail.enabled() }));
router.get(
  '/reset/:token',
  wrap(async (req, res) => {
    const open = await accounts.resetIsOpen(req.params.token);
    res.render('reset', { page: '', title: 'Set a new password', token: open ? req.params.token : '' });
  }),
);

router.get(
  '/families',
  signedIn,
  wrap(async (req, res) => {
    const [list, plan] = await Promise.all([trees.listTrees(req.user.id), plans.planOf(req.user.id)]);
    if (!list.length) return res.redirect('/welcome');
    const canAdd = !plan.treeLimit || list.filter((tree) => tree.owned).length < plan.treeLimit;
    res.render('families', { page: 'families', title: 'My families', list, canAdd });
  }),
);
router.get('/welcome', signedIn, (req, res) => res.render('welcome', { title: 'Create your profile', photo: photos.photoUrl(req.user.photoId) }));

router.get(
  '/trees/:tree',
  signedIn,
  wrap(async (req, res) => {
    const tree = await trees.treeFor(req.params.tree, req.user.id);
    res
      .set('Cache-Control', 'no-store')
      .render('builder', { title: tree.name, boot: { mode: 'tree', tree: tree.publicId, joined: req.query.joined === '1' } });
  }),
);
router.get('/sample', (req, res) => res.render('builder', { title: 'Sample family', boot: { mode: 'sample', signedIn: Boolean(req.user) } }));

router.get(
  '/join/:token',
  wrap(async (req, res) => {
    const invite = await invites.readInvite(req.params.token);
    res
      .set('Cache-Control', 'no-store')
      .status(invite ? 200 : 410)
      .render('join', { title: 'Join your family', invite, token: req.params.token });
  }),
);

router.get(
  '/photos/:id',
  signedIn,
  wrap(async (req, res) => {
    const photo = await photos.readPhoto(req.params.id, req.user.id);
    if (!photo) throw new HttpError(404, 'This photo was not found.');
    res.set({ 'Content-Type': photo.mime, 'Cache-Control': 'private, max-age=86400' }).send(photo.data);
  }),
);

const useGoogle = (req, res, next) => (settings.ready('google') ? next() : next(new HttpError(404, 'This page was not found.')));
router.get('/auth/google', useGoogle, (req, res) => res.set('Cache-Control', 'no-store').redirect(google.begin(res, nextPath(req.query.next))));
router.get(
  '/auth/google/callback',
  useGoogle,
  wrap(async (req, res) => {
    const { person, next } = await google.finish(req, res);
    await sessions.openSession(res, await accounts.fromGoogle(person));
    res.set('Cache-Control', 'no-store').redirect(nextPath(next));
  }),
);

router.get(
  '/media/:id',
  wrap(async (req, res, next) => {
    const file = /^[a-f0-9]{24}$/.test(req.params.id) && (await pages.readMedia(req.params.id));
    if (!file) return next();
    res.set({ 'Content-Type': file.mime, 'Cache-Control': 'public, max-age=31536000, immutable' }).send(file.data);
  }),
);

router.get(
  '/:slug',
  wrap(async (req, res, next) => {
    const item = await pages.pageBySlug(req.params.slug);
    if (!item) return next();
    res.render('custom', { page: item.slug, title: item.title, description: item.description, html: render(item.body) });
  }),
);

module.exports = router;
