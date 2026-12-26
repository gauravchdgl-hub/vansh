const { one, query } = require('../db');
const { HttpError } = require('../lib/errors');
const { publicId } = require('../lib/tokens');

const PHOTO_URL = /^\/photos\/([a-f0-9]{24})$/;
const LIMIT = '1mb';

function detect(data) {
  if (data.length > 100 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length > 100 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  throw new HttpError(422, 'This photo could not be read. Try a JPG or PNG.');
}

async function savePhoto(userId, treeId, data) {
  if (!Buffer.isBuffer(data)) throw new HttpError(422, 'Choose a photo first.');
  const mime = detect(data);
  const id = publicId();
  await query('INSERT INTO photos (id, user_id, tree_id, mime, data) VALUES (?, ?, ?, ?, ?)', [id, userId, treeId, mime, data]);
  return `/photos/${id}`;
}

/** A photo opens for its uploader and for everyone who has joined the tree it belongs to. */
function readPhoto(id, userId) {
  return one(
    `SELECT p.mime, p.data FROM photos p
     WHERE p.id = ? AND (p.user_id = ? OR EXISTS (SELECT 1 FROM tree_access a WHERE a.tree_id = p.tree_id AND a.user_id = ?))`,
    [id, userId, userId],
  );
}

const photoUrl = (id) => (id ? `/photos/${id}` : '');
const photoId = (url) => PHOTO_URL.exec(String(url || ''))?.[1] || null;

module.exports = { LIMIT, savePhoto, readPhoto, photoUrl, photoId };
