const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { HttpError, wrap } = require('../lib/errors');
const accounts = require('../services/accounts');
const sessions = require('../services/sessions');
const photos = require('../services/photos');
const trees = require('../services/trees');
const invites = require('../services/invites');
const firebase = require('../services/firebase');
const payments = require('../services/payments');
const poster = require('../services/poster');
const settings = require('../services/settings');

const router = express.Router();
const json = express.json({ limit: '3mb' });
const image = express.raw({ type: ['image/jpeg', 'image/png'], limit: photos.LIMIT });
const limit = (max, minutes) =>
  rateLimit({
    windowMs: minutes * 60 * 1000,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ error: 'Too many tries. Wait a few minutes and try again.' }),
  });
const signedIn = (req, res, next) => next(req.user ? undefined : new HttpError(401, 'Sign in to continue.'));

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.post(
  '/register',
  limit(20, 60),
  json,
  wrap(async (req, res) => {
    await sessions.openSession(res, await accounts.register(req.body));
    res.status(201).json({ ok: true });
  }),
);

router.post(
  '/login',
  limit(20, 15),
  json,
  wrap(async (req, res) => {
    await sessions.openSession(res, await accounts.signIn(req.body));
    res.json({ ok: true });
  }),
);

router.post(
  '/login/phone',
  limit(20, 15),
  json,
  wrap(async (req, res) => {
    if (!settings.ready('firebase')) throw new HttpError(404, 'Mobile sign-in is not open.');
    await sessions.openSession(res, await accounts.fromPhone(await firebase.phoneFrom(req.body?.idToken)));
    res.json({ ok: true });
  }),
);

router.post(
  '/logout',
  wrap(async (req, res) => {
    await sessions.closeSession(req, res);
    res.json({ ok: true });
  }),
);

router.post(
  '/forgot',
  limit(6, 60),
  json,
  wrap(async (req, res) => {
    await accounts.startReset(req.body);
    res.json({ ok: true });
  }),
);

router.post(
  '/reset',
  limit(20, 60),
  json,
  wrap(async (req, res) => {
    await sessions.openSession(res, await accounts.finishReset(req.body));
    res.json({ ok: true });
  }),
);

router.use(signedIn);

router.post(
  '/payments/order',
  limit(30, 60),
  json,
  wrap(async (req, res) => res.status(201).json(await payments.createOrder(req.user, req.body?.plan))),
);

router.post(
  '/payments/confirm',
  limit(60, 60),
  json,
  wrap(async (req, res) => {
    await payments.confirm(req.user, req.body);
    res.json({ ok: true });
  }),
);

router.post(
  '/profile/photo',
  limit(60, 60),
  image,
  wrap(async (req, res) => {
    res.status(201).json({ url: await photos.savePhoto(req.user.id, null, req.body) });
  }),
);

router.put(
  '/profile',
  json,
  wrap(async (req, res) => {
    await accounts.saveProfile(req.user, req.body, photos.photoId(req.body?.photo));
    res.json({ ok: true });
  }),
);

router.post(
  '/trees',
  limit(30, 60),
  json,
  wrap(async (req, res) => {
    if (!req.user.gender) throw new HttpError(422, 'Complete your profile first.');
    res.status(201).json({ id: await trees.createTree(req.user, req.body?.name) });
  }),
);

router.get(
  '/trees/:tree',
  wrap(async (req, res) => res.json(await trees.readTree(req.params.tree, req.user.id))),
);
router.put(
  '/trees/:tree',
  json,
  wrap(async (req, res) => res.json(await trees.saveTree(req.params.tree, req.user.id, req.body))),
);
router.patch(
  '/trees/:tree',
  json,
  wrap(async (req, res) => res.json({ name: await trees.renameTree(req.params.tree, req.user.id, req.body?.name) })),
);
router.delete(
  '/trees/:tree',
  wrap(async (req, res) => {
    await trees.deleteTree(req.params.tree, req.user.id);
    res.json({ ok: true });
  }),
);
router.put(
  '/trees/:tree/me',
  json,
  wrap(async (req, res) => res.json(await trees.saveOwnProfile(req.params.tree, req.user.id, req.body))),
);

router.put(
  '/trees/:tree/poster',
  json,
  wrap(async (req, res) => {
    await poster.saveDesign(req.params.tree, req.user.id, req.body);
    res.json({ ok: true });
  }),
);
router.post(
  '/trees/:tree/poster',
  limit(40, 60),
  json,
  wrap(async (req, res) => {
    const { name, data } = await poster.makePdf(req.params.tree, req.user.id, req.body);
    res
      .set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="family-poster.pdf"; filename*=UTF-8''${encodeURIComponent(`${name}.pdf`)}`,
      })
      .send(data);
  }),
);

router.post(
  '/trees/:tree/photos',
  limit(300, 60),
  image,
  wrap(async (req, res) => {
    const tree = await trees.treeFor(req.params.tree, req.user.id);
    res.status(201).json({ url: await photos.savePhoto(req.user.id, tree.id, req.body) });
  }),
);

router.post(
  '/trees/:tree/members/:uid/invite',
  limit(60, 60),
  json,
  wrap(async (req, res) => {
    res.status(201).json(await invites.createInvite(req.params.tree, req.user, req.params.uid, req.body));
  }),
);
router.delete(
  '/trees/:tree/members/:uid/invite',
  wrap(async (req, res) => {
    await invites.cancelInvite(req.params.tree, req.user.id, req.params.uid);
    res.json({ ok: true });
  }),
);
router.patch(
  '/trees/:tree/members/:uid/access',
  json,
  wrap(async (req, res) => {
    await invites.changeAccess(req.params.tree, req.user.id, req.params.uid, String(req.body?.role));
    res.json({ ok: true });
  }),
);
router.delete(
  '/trees/:tree/members/:uid/access',
  wrap(async (req, res) => {
    await invites.changeAccess(req.params.tree, req.user.id, req.params.uid, null);
    res.json({ ok: true });
  }),
);

router.post(
  '/invites/accept',
  limit(30, 60),
  json,
  wrap(async (req, res) => {
    res.json({ id: await invites.acceptInvite(req.body?.token, req.user) });
  }),
);

module.exports = router;
