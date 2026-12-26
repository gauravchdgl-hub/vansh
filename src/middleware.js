const settings = require('./services/settings');
const pages = require('./services/pages');

const BASE = {
  'default-src': ["'self'"],
  'script-src': ["'self'"],
  'script-src-attr': ["'none'"],
  'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  'font-src': ['https://fonts.gstatic.com'],
  'img-src': ["'self'", 'data:', 'blob:'],
  'connect-src': ["'self'"],
  'frame-src': ["'none'"],
  'object-src': ["'none'"],
  'base-uri': ["'none'"],
  'form-action': ["'self'"],
  'frame-ancestors': ["'none'"],
};

/** Sets which other websites a page may load from. Pages that need Razorpay or Firebase add only those. */
function allow(res, extra = {}) {
  const rules = Object.entries(BASE).map(([name, sources]) => {
    const more = extra[name] || [];
    return `${name} ${[...(more.length ? sources.filter((s) => s !== "'none'") : sources), ...more].join(' ')}`;
  });
  res.set('Content-Security-Policy', rules.join(';'));
}

const RAZORPAY = {
  'script-src': ['https://*.razorpay.com'],
  'connect-src': ['https://*.razorpay.com'],
  'frame-src': ['https://*.razorpay.com'],
  'img-src': ['https://*.razorpay.com'],
  'style-src': ['https://*.razorpay.com'],
  'font-src': ['https://*.razorpay.com'],
};
const FIREBASE = {
  'script-src': ['https://www.gstatic.com', 'https://www.google.com', 'https://apis.google.com'],
  'connect-src': ['https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com', 'https://www.google.com'],
  'frame-src': ['https://www.google.com', 'https://*.firebaseapp.com'],
  'img-src': ['https://www.gstatic.com'],
};
/** Payment and SMS windows need to open pop-ups and to know which website they were opened from. */
function forService(res, extra) {
  allow(res, extra);
  res.set({ 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
}

async function siteData(req, res, next) {
  try {
    await settings.refresh();
    allow(res);
    res.locals.user = null;
    res.locals.t = pages.t;
    res.locals.site = {
      name: settings.get('site.name'),
      logo: settings.get('site.logo'),
      poster: settings.get('site.poster'),
      email: settings.get('site.email'),
      phone: settings.get('site.phone'),
      address: settings.get('site.address'),
      footer: settings.get('site.footer'),
    };
    res.locals.links = await pages.menu();
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { siteData, forService, RAZORPAY, FIREBASE };
