const path = require('path');
const PDFDocument = require('pdfkit');
const Poster = require('../../public/js/poster');
const { query } = require('../db');
const { HttpError } = require('../lib/errors');
const { text } = require('../lib/validate');
const settings = require('./settings');
const { planOf } = require('./plans');
const { canEdit, treeFor, memberRows, readRels } = require('./trees');

const ASSETS = path.join(__dirname, '..', '..', 'assets');
const MOST = 300;

/** One font for each script, so that names print correctly in Indian languages too. */
const SCRIPTS = [
  ['NotoSansDevanagari', 0x0900, 0x097f],
  ['NotoSansBengali', 0x0980, 0x09ff],
  ['NotoSansGurmukhi', 0x0a00, 0x0a7f],
  ['NotoSansGujarati', 0x0a80, 0x0aff],
  ['NotoSansTamil', 0x0b80, 0x0bff],
  ['NotoSansTelugu', 0x0c00, 0x0c7f],
  ['NotoSansKannada', 0x0c80, 0x0cff],
  ['NotoSansMalayalam', 0x0d00, 0x0d7f],
];
const fontFile = (name) => path.join(ASSETS, 'fonts', `${name}_700Bold.ttf`);

function runsOf(value) {
  const runs = [];
  for (const char of value) {
    const code = char.codePointAt(0);
    const joins = code === 0x200c || code === 0x200d || code === 0x0964 || code === 0x0965;
    const font = joins && runs.length ? runs.at(-1).font : SCRIPTS.find(([, from, to]) => code >= from && code <= to)?.[0] || 'Gelasio';
    if (runs.length && (runs.at(-1).font === font || (char === ' ' && runs.at(-1).font !== 'Gelasio'))) runs.at(-1).text += char;
    else runs.push({ font, text: char });
  }
  return runs;
}

function draw(doc, shapes) {
  const paint = (value) => {
    if (typeof value === 'string') return value;
    const gradient = doc.linearGradient(...value.from, ...value.to);
    for (const [offset, color] of value.stops) gradient.stop(offset, color);
    return gradient;
  };
  const show = (s) => {
    if (s.stroke) {
      doc.lineWidth(s.w).lineCap('round').lineJoin('round');
      if (s.dash) doc.dash(s.dash[0], { space: s.dash[1] });
    }
    if (s.fill && s.stroke) doc.fillAndStroke(paint(s.fill), paint(s.stroke));
    else if (s.fill) doc.fill(paint(s.fill));
    else doc.stroke(paint(s.stroke));
  };
  for (const s of shapes) {
    if (s.t === 'group') {
      draw(doc, s.shapes);
      continue;
    }
    doc.save();
    if (s.op) doc.opacity(s.op);
    if (s.t === 'path') show((doc.path(s.d), s));
    else if (s.t === 'circle') show((doc.circle(s.x, s.y, s.r), s));
    else if (s.t === 'art') doc.image(path.join(ASSETS, 'poster', `${s.name}.jpg`), s.x, s.y, { width: s.w, height: s.h });
    else if (s.t === 'photo') {
      doc.circle(s.x, s.y, s.r).clip();
      doc.image(s.src, s.x - s.r, s.y - s.r, { cover: [s.r * 2, s.r * 2], align: 'center', valign: 'center' });
    } else {
      if (s.turn) doc.rotate(s.turn, { origin: [s.x, s.y] });
      const runs = runsOf(s.text);
      const widths = runs.map((run) => doc.font(run.font).fontSize(s.size).widthOfString(run.text));
      let x = s.x - widths.reduce((a, b) => a + b, 0) / 2;
      doc.fillColor(s.fill);
      runs.forEach((run, i) => {
        doc.font(run.font).fontSize(s.size).text(run.text, x, s.y, { lineBreak: false, baseline: 'alphabetic' });
        x += widths[i];
      });
    }
    doc.restore();
  }
}

/** Letters that no bundled font can print are left out. */
function printable(value) {
  return [...value]
    .filter((char) => {
      const code = char.codePointAt(0);
      return (
        code < 0x0250 ||
        (code >= 0x1e00 && code <= 0x1eff) ||
        (code >= 0x2010 && code <= 0x2026) ||
        code === 0x200c ||
        code === 0x200d ||
        code === 0x20b9 ||
        SCRIPTS.some(([, from, to]) => code >= from && code <= to)
      );
    })
    .join('')
    .trim();
}

async function makePdf(publicTreeId, userId, body) {
  const tree = await treeFor(publicTreeId, userId);
  const [members, rels, plan] = await Promise.all([memberRows(tree.id), readRels(tree.id), planOf(tree.ownerId)]);
  const set = Poster.clean(body?.set);
  const chosen = Poster.family(
    members.map((m) => ({ id: m.uid, row: m })),
    rels,
    set.branch,
  ).people.map((p) => p.row);
  if (chosen.length > MOST) throw new HttpError(422, `A poster holds up to ${MOST} people. Choose one branch of the family.`);
  if (Poster.THEMES[set.theme].extra && !plan.allThemes) throw new HttpError(402, 'This poster theme comes with a bigger plan.', 'themes');
  set.title = printable(set.title);
  set.sub = printable(set.sub);
  const ids = chosen.map((m) => m.photo_id).filter(Boolean);
  const photos = new Map((ids.length ? await query('SELECT id, data FROM photos WHERE id IN (?)', [ids]) : []).map((p) => [p.id, p.data]));
  const labels = body?.labels && typeof body.labels === 'object' ? body.labels : {};
  const people = chosen.map((m) => ({
    id: m.uid,
    name: printable(m.name),
    g: m.gender,
    x: m.x,
    y: m.y,
    photo: photos.get(m.photo_id) || null,
    label: Object.hasOwn(labels, m.uid) ? printable(text(labels[m.uid], 40)) : '',
  }));

  const doc = new PDFDocument({
    size: set.size,
    layout: set.lay === 'p' ? 'portrait' : 'landscape',
    margin: 0,
    info: { Title: tree.name, Creator: settings.get('site.name') },
  });
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  for (const [name] of [...SCRIPTS, ['Gelasio']]) doc.registerFont(name, fontFile(name));
  const measure = (value, size) => runsOf(value).reduce((sum, run) => sum + doc.font(run.font).fontSize(size).widthOfString(run.text), 0);
  const poster = Poster.build({
    people,
    rels,
    set,
    title: posterTitle(tree.name),
    site: settings.get('site.name'),
    watermark: plan.watermark,
    measure,
  });
  doc.scale(doc.page.width / poster.W, doc.page.height / poster.H);
  draw(doc, poster.shapes);
  doc.end();
  return { name: tree.name, data: await done };
}

const posterTitle = (name) => (/family$/i.test(name) && !/^the /i.test(name) ? `The ${printable(name)}` : printable(name) || 'Our family');

async function saveDesign(publicTreeId, userId, body) {
  const tree = await treeFor(publicTreeId, userId);
  if (!canEdit(tree.role)) throw new HttpError(403, 'You can view this tree but not change it.');
  await query('UPDATE trees SET poster = ? WHERE id = ?', [JSON.stringify(Poster.clean(body)), tree.id]);
}

module.exports = { makePdf, saveDesign };
