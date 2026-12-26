const { HttpError } = require('./errors');

const UID = /^[pr][a-z0-9]{1,23}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d\s-]{8,20}$/;
const PRIVACY = ['family', 'editors', 'me'];
const ROLES = ['viewer', 'editor', 'admin'];
const TYPES = ['parent', 'partner', 'sibling'];

const text = (value, max) =>
  String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);

/** Text with several lines, such as a description. */
const longText = (value, max) =>
  String(value ?? '')
    .replace(/\r/g, '')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);

function email(value) {
  const clean = text(value, 190).toLowerCase();
  if (!EMAIL.test(clean)) throw new HttpError(422, 'Enter a valid email address.');
  return clean;
}

function password(value) {
  const raw = String(value ?? '');
  if (raw.length < 8) throw new HttpError(422, 'Use at least 8 characters for the password.');
  if (Buffer.byteLength(raw) > 72) throw new HttpError(422, 'Use a shorter password.');
  return raw;
}

function personName(value) {
  const clean = text(value, 60);
  if (!clean) throw new HttpError(422, 'Enter your name.');
  return clean;
}

function gender(value) {
  if (value !== 'm' && value !== 'f') throw new HttpError(422, 'Choose male or female.');
  return value;
}

module.exports = { UID, EMAIL, PHONE, PRIVACY, ROLES, TYPES, text, longText, email, password, personName, gender };
