import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, RecaptchaVerifier, signInWithPhoneNumber, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';

const $ = (id) => document.getElementById(id);
const form = $('phone-form');
const button = form.querySelector('button');
const error = form.querySelector('.err');
const auth = getAuth(initializeApp(JSON.parse($('firebase').textContent)));
auth.useDeviceLanguage();

let check = null;
let waiting = null;

const REASONS = {
  'auth/invalid-phone-number': 'Enter the number with its country code, for example +91 98765 43210.',
  'auth/too-many-requests': 'Too many tries. Wait a while and try again.',
  'auth/quota-exceeded': 'No more codes can be sent today. Sign in with email instead.',
  'auth/invalid-verification-code': 'This code is not right. Check the SMS.',
  'auth/code-expired': 'This code has expired. Ask for a new one.',
  'auth/network-request-failed': 'No connection. Check your internet and try again.',
};

$('phone-open').addEventListener('click', () => {
  $('phone-open').hidden = true;
  form.hidden = false;
  $('phone-number').focus();
});

async function sendCode() {
  const number = $('phone-number').value.replace(/[^\d+]/g, '');
  if (!/^\+\d{8,15}$/.test(number)) throw { code: 'auth/invalid-phone-number' };
  check ??= new RecaptchaVerifier(auth, 'phone-check', { size: 'invisible' });
  waiting = await signInWithPhoneNumber(auth, number, check);
  $('phone-number').readOnly = true;
  $('phone-code-row').hidden = false;
  $('phone-code').focus();
  button.textContent = 'Sign in';
}

async function signIn() {
  const { user } = await waiting.confirm($('phone-code').value.trim());
  const idToken = await user.getIdToken();
  await signOut(auth);
  const res = await fetch('/api/login/phone', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error);
  location.href = form.dataset.next;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  error.textContent = '';
  button.disabled = true;
  try {
    await (waiting ? signIn() : sendCode());
  } catch (err) {
    error.textContent = REASONS[err.code] || (err.code ? '' : err.message) || 'Mobile sign-in did not work. Please try again.';
    if (!waiting) {
      check?.clear();
      check = null;
    }
  }
  button.disabled = false;
});
