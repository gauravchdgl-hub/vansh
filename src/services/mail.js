const nodemailer = require('nodemailer');
const config = require('../config');
const settings = require('./settings');

let transport = null;
let builtFrom = '';

/** Values from the admin panel come first, then the SMTP_ environment variables. */
function current() {
  if (!settings.get('mail.host')) return config.mail;
  return {
    host: settings.get('mail.host'),
    port: Number(settings.get('mail.port')) || 465,
    user: settings.get('mail.user'),
    password: settings.get('mail.password'),
    from: settings.get('mail.from') || settings.get('mail.user'),
  };
}

const enabled = () => Boolean(current().host);

function connect(mail) {
  const id = JSON.stringify(mail);
  if (id !== builtFrom) {
    transport = nodemailer.createTransport({
      host: mail.host,
      port: mail.port,
      secure: mail.port === 465,
      requireTLS: config.production && mail.port !== 465,
      auth: mail.user ? { user: mail.user, pass: mail.password } : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
    });
    builtFrom = id;
  }
  return transport;
}

/** Sends and reports the reason when it fails. Used by the test button. */
async function deliver(to, subject, text) {
  const mail = current();
  await connect(mail).sendMail({ from: mail.from, to, subject, text });
}

/** Returns true when the mail server accepted the message. */
async function send(to, subject, text) {
  if (!enabled()) return false;
  try {
    await deliver(to, subject, text);
    return true;
  } catch (err) {
    console.error('Email was not sent:', err.message);
    return false;
  }
}

module.exports = { enabled, deliver, send };
