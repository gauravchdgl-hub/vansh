const path = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const config = require('./config');
const { HttpError, wrap } = require('./lib/errors');
const { siteData } = require('./middleware');
const payments = require('./services/payments');
const { loadAdmin } = require('./services/admins');
const { loadUser } = require('./services/sessions');

const app = express();
const publicFolder = path.join(__dirname, '..', 'public');

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));
app.set('trust proxy', 1);

app.use(helmet({ contentSecurityPolicy: false, strictTransportSecurity: config.production, referrerPolicy: { policy: 'same-origin' } }));
app.use(compression());
app.use(express.static(publicFolder, { maxAge: config.production ? '1h' : 0 }));

app.use(siteData);

// Razorpay calls this address from its own servers. The signature proves where the message comes from.
app.post(
  '/api/payments/webhook',
  express.raw({ type: '*/*', limit: '200kb' }),
  wrap(async (req, res) => {
    await payments.webhook(req.body, req.get('x-razorpay-signature'));
    res.json({ ok: true });
  }),
);

// Changes are accepted only from pages of this website.
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('origin') === new URL(config.appUrl).origin) return next();
  res.status(403).json({ error: 'This request was blocked. Reload the page and try again.' });
});

app.use(loadUser);
const admin = require('./routes/admin');
app.use('/api/admin', loadAdmin, admin.api);
app.use('/superadmin', loadAdmin, admin.views);
app.get('/admin', (req, res) => res.redirect('/superadmin'));
app.use('/api', require('./routes/api'));
app.use('/', require('./routes/pages'));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found.' });
  res.status(404).render('message', { page: '', title: 'Page not found', text: 'The link may be old or typed wrongly.' });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 500;
  const known = err instanceof HttpError;
  if (status >= 500 && !known) console.error(`${req.method} ${req.path}`, err);
  let text = 'Something went wrong. Please try again.';
  if (known) text = err.message;
  else if (err.type === 'entity.too.large') text = 'This file is too large.';
  else if (status < 500) text = 'The request could not be read.';
  if (req.path.startsWith('/api/')) return res.status(status).json({ error: text, code: err.code && status < 500 ? err.code : undefined });
  if (!res.locals.site) return res.status(status).type('text').send(text);
  res.status(status).render('message', { page: '', title: status === 404 ? 'Not found' : 'Something went wrong', text });
});

module.exports = app;
