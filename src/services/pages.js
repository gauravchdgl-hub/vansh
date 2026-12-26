const { one, query } = require('../db');
const { HttpError } = require('../lib/errors');
const { publicId } = require('../lib/tokens');
const { text } = require('../lib/validate');
const { PAGES } = require('../content');
const settings = require('./settings');

const TAKEN = new Set([
  'admin',
  'superadmin',
  'api',
  'auth',
  'css',
  'js',
  'img',
  'media',
  'photos',
  'trees',
  'sample',
  'join',
  'reset',
  'forgot',
  'login',
  'register',
  'start',
  'families',
  'welcome',
  'pricing',
  'help',
  'how-it-works',
  'robots',
  'sitemap',
]);
const DEFAULTS = new Map(Object.values(PAGES).flatMap((page) => page.fields.map((f) => [f.key, f.text])));
const FRESH_MS = 15000;
let links = [];
let loadedAt = 0;

/** Text of a website page: the version from the admin panel, or the original. */
const t = (key) => settings.textOf(`text.${key}`) ?? DEFAULTS.get(key) ?? '';

async function menu() {
  if (Date.now() - loadedAt > FRESH_MS) {
    links = await query("SELECT slug, title, place FROM pages WHERE published = 1 AND place <> 'none' ORDER BY position, id");
    loadedAt = Date.now();
  }
  return links;
}

async function saveTexts(pageKey, body) {
  const page = Object.hasOwn(PAGES, pageKey) ? PAGES[pageKey] : null;
  if (!page) throw new HttpError(404, 'This page was not found.');
  const changes = [];
  for (const f of page.fields) {
    if (!(f.key in (body || {}))) continue;
    const value = text(body[f.key], 600);
    // An empty field, or the original text, goes back to the original.
    changes.push([`text.${f.key}`, value && value !== f.text ? value : null]);
  }
  await settings.store(changes);
}

const listPages = () => query('SELECT id, slug, title, place, published FROM pages ORDER BY position, id');
const pageById = (id) => one('SELECT * FROM pages WHERE id = ?', [id]);
const pageBySlug = (slug) => one('SELECT * FROM pages WHERE slug = ? AND published = 1', [slug]);

async function savePage(id, body) {
  const title = text(body?.title, 120);
  if (!title) throw new HttpError(422, 'Enter a title.');
  const slug = text(body.slug || title, 60)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (!slug) throw new HttpError(422, 'Enter a web address with English letters or numbers.');
  if (TAKEN.has(slug)) throw new HttpError(422, 'The website already uses this address. Choose another one.');
  const row = {
    slug,
    title,
    description: text(body.description, 200),
    body: String(body.body ?? '').slice(0, 100000),
    place: ['none', 'menu', 'footer'].includes(body.place) ? body.place : 'footer',
    published: body.published ? 1 : 0,
    position: Number.isInteger(Number(body.position)) ? Number(body.position) : 0,
  };
  try {
    let pageId = id;
    if (id) {
      const result = await query('UPDATE pages SET ? WHERE id = ?', [row, id]);
      if (!result.affectedRows) throw new HttpError(404, 'This page was not found.');
    } else pageId = (await query('INSERT INTO pages SET ?', [row])).insertId;
    loadedAt = 0;
    return pageId;
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'Another page already uses this address.');
    throw err;
  }
}

async function deletePage(id) {
  await query('DELETE FROM pages WHERE id = ?', [id]);
  loadedAt = 0;
}

const listQuestions = () => query('SELECT id, question, answer, position FROM questions ORDER BY position, id');

async function saveQuestion(id, body) {
  const row = {
    question: text(body?.question, 200),
    answer: text(body?.answer, 2000),
    position: Number.isInteger(Number(body?.position)) ? Number(body.position) : 0,
  };
  if (!row.question || !row.answer) throw new HttpError(422, 'Fill in the question and the answer.');
  if (id) await query('UPDATE questions SET ? WHERE id = ?', [row, id]);
  else await query('INSERT INTO questions SET ?', [row]);
}
const deleteQuestion = (id) => query('DELETE FROM questions WHERE id = ?', [id]);

async function saveMedia(data) {
  if (!Buffer.isBuffer(data) || data.length < 100) throw new HttpError(422, 'Choose a picture first.');
  const png = data.subarray(0, 4).toString('hex') === '89504e47';
  const jpg = data.subarray(0, 3).toString('hex') === 'ffd8ff';
  const webp = data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP';
  if (!png && !jpg && !webp) throw new HttpError(422, 'Use a JPG, PNG or WebP picture.');
  const id = publicId();
  await query('INSERT INTO media (id, mime, data) VALUES (?, ?, ?)', [id, png ? 'image/png' : jpg ? 'image/jpeg' : 'image/webp', data]);
  return `/media/${id}`;
}
const readMedia = (id) => one('SELECT mime, data FROM media WHERE id = ?', [id]);

module.exports = {
  t,
  menu,
  saveTexts,
  listPages,
  pageById,
  pageBySlug,
  savePage,
  deletePage,
  listQuestions,
  saveQuestion,
  deleteQuestion,
  saveMedia,
  readMedia,
};
