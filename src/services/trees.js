const { one, query, transaction } = require('../db');
const { HttpError } = require('../lib/errors');
const { publicId } = require('../lib/tokens');
const { UID, TYPES, PRIVACY, text, longText } = require('../lib/validate');
const { checkRelations } = require('../lib/relations');
const { planOf } = require('./plans');
const { photoUrl, photoId } = require('./photos');

const canEdit = (role) => role === 'editor' || role === 'admin';
const PROFILE = { fb: ['facebook', 200], ig: ['instagram', 200], li: ['linkedin', 200] };
const CONTACT = { email: ['email', 200], phone: ['phone', 40], addr: ['address', 200] };
const MAX_MEMBERS = 5000;

const newUid = (prefix) => prefix + publicId().slice(0, 16);

function log(conn, treeId, userId, action, uid = null) {
  return query('INSERT INTO activity (tree_id, user_id, action, member_uid) VALUES (?, ?, ?, ?)', [treeId, userId, action, uid], conn);
}

/** Loads the tree only when this user has joined it. Unknown and forbidden trees look the same from outside. */
async function treeFor(publicTreeId, userId, conn, lock = false) {
  const tree = await one(
    `SELECT t.id, t.public_id AS publicId, t.owner_id AS ownerId, t.name, t.root_uid AS rootUid, t.hand_placed AS handPlaced, t.version, t.poster,
            a.role, a.member_id AS memberId
     FROM trees t JOIN tree_access a ON a.tree_id = t.id AND a.user_id = ?
     WHERE t.public_id = ?${lock ? ' FOR UPDATE' : ''}`,
    [userId, String(publicTreeId)],
    conn,
  );
  if (!tree) throw new HttpError(404, 'This family tree was not found.');
  return tree;
}

const memberRows = (treeId, conn, deleted = false) =>
  query(
    `SELECT m.*, a.role, a.user_id AS userId FROM members m
     LEFT JOIN tree_access a ON a.member_id = m.id
     WHERE m.tree_id = ?${deleted ? '' : ' AND m.deleted_at IS NULL'} ORDER BY m.id`,
    [treeId],
    conn,
  );

const readRels = (treeId) =>
  query(
    `SELECT r.uid AS id, r.type, a.uid AS a, b.uid AS b FROM relationships r
     JOIN members a ON a.id = r.member_a JOIN members b ON b.id = r.member_b
     WHERE r.tree_id = ? ORDER BY r.id`,
    [treeId],
  );

function seesContact(member, tree) {
  if (member.id === tree.memberId) return true;
  if (member.contact_privacy === 'family') return true;
  if (member.contact_privacy === 'editors') return canEdit(tree.role);
  return !member.userId && tree.role === 'admin';
}

async function readTree(publicTreeId, userId) {
  const tree = await treeFor(publicTreeId, userId);
  const [members, rels, invites, plan] = await Promise.all([
    memberRows(tree.id),
    readRels(tree.id),
    query(
      `SELECT member_id AS memberId, role, channel, sent_to AS sentTo FROM invites
       WHERE tree_id = ? AND accepted_at IS NULL AND cancelled_at IS NULL AND expires_at > UTC_TIMESTAMP()`,
      [tree.id],
    ),
    planOf(tree.ownerId),
  ]);
  const pending = new Map(invites.map((invite) => [invite.memberId, invite]));

  return {
    tree: {
      id: tree.publicId,
      name: tree.name,
      version: tree.version,
      handPlaced: Boolean(tree.handPlaced),
      root: tree.rootUid,
      you: members.find((m) => m.id === tree.memberId)?.uid,
      owner: tree.ownerId === userId,
      plan,
      poster: tree.poster ? JSON.parse(tree.poster) : null,
    },
    people: members.map((m) => {
      const open = seesContact(m, tree);
      const invite = pending.get(m.id);
      return {
        id: m.uid,
        name: m.name,
        g: m.gender,
        about: m.about,
        photo: photoUrl(m.photo_id),
        fb: m.facebook,
        ig: m.instagram,
        li: m.linkedin,
        email: open ? m.email : '',
        phone: open ? m.phone : '',
        addr: open ? m.address : '',
        hidden: !open,
        priv: m.contact_privacy,
        x: m.x,
        y: m.y,
        access: m.role || 'none',
        joined: Boolean(m.userId),
        owner: m.userId === tree.ownerId,
        invite: invite
          ? tree.role === 'admin'
            ? { access: invite.role, ch: invite.channel === 'email' ? 'em' : 'wa', to: invite.sentTo }
            : { access: invite.role }
          : null,
      };
    }),
    rels,
  };
}

function profileChanges(input, member, tree) {
  const self = member?.id === tree.memberId;
  const open = !member || seesContact(member, tree);
  const change = {
    name: text(input.name, 60),
    gender: input.g === 'f' ? 'f' : 'm',
    about: longText(input.about, 600),
    photo_id: photoId(input.photo),
  };
  for (const [key, [column, max]] of Object.entries(PROFILE)) change[column] = text(input[key], max);
  if (open) {
    for (const [key, [column, max]] of Object.entries(CONTACT)) change[column] = text(input[key], max);
    if ((!member?.userId || self) && PRIVACY.includes(input.priv)) change.contact_privacy = input.priv;
  }
  if (member?.userId && !change.name) change.name = member.name;
  return change;
}

const differs = (change, row) => Object.keys(change).some((key) => (change[key] ?? null) !== (row[key] ?? null));

async function checkPhotos(changes, treeId, userId, conn) {
  const ids = [...new Set(changes.map((c) => c.photo_id).filter(Boolean))];
  if (!ids.length) return;
  const rows = await query(
    'SELECT id FROM photos WHERE id IN (?) AND (tree_id = ? OR (tree_id IS NULL AND user_id = ?))',
    [ids, treeId, userId],
    conn,
  );
  const known = new Set(rows.map((row) => row.id));
  for (const change of changes) if (change.photo_id && !known.has(change.photo_id)) change.photo_id = null;
}

async function saveTree(publicTreeId, userId, body) {
  if (!Array.isArray(body?.people) || !Array.isArray(body?.rels)) throw new HttpError(400, 'The tree data is incomplete.');
  return transaction(async (conn) => {
    const tree = await treeFor(publicTreeId, userId, conn, true);
    if (!canEdit(tree.role)) throw new HttpError(403, 'You can view this tree but not change it.');
    if (Number(body.version) !== tree.version) throw new HttpError(409, 'Someone else has just changed this tree.', 'version');

    const input = new Map();
    for (const person of body.people) {
      if (!UID.test(person?.id) || person.id[0] !== 'p' || input.has(person.id)) throw new HttpError(400, 'A member could not be read.');
      if (!Number.isFinite(person.x) || !Number.isFinite(person.y) || Math.abs(person.x) > 1e7 || Math.abs(person.y) > 1e7)
        throw new HttpError(400, 'A member has no valid place on the tree.');
      input.set(person.id, person);
    }
    if (!input.has(tree.rootUid)) throw new HttpError(422, 'The first member of the tree cannot be deleted.');

    const rows = await memberRows(tree.id, conn, true);
    const stored = new Map(rows.map((row) => [row.uid, row]));
    const active = rows.filter((row) => !row.deleted_at);

    const plan = await planOf(tree.ownerId, conn);
    if (input.size > active.length && ((plan.memberLimit && input.size > plan.memberLimit) || input.size > MAX_MEMBERS)) {
      throw new HttpError(402, `This plan holds ${plan.memberLimit || MAX_MEMBERS} members.`, 'members');
    }

    const rels = body.rels.map((rel) => {
      if (!UID.test(rel?.id) || rel.id[0] !== 'r' || !TYPES.includes(rel.type)) throw new HttpError(400, 'A relationship could not be read.');
      return { id: rel.id, type: rel.type, a: String(rel.a), b: String(rel.b) };
    });
    if (new Set(rels.map((rel) => rel.id)).size !== rels.length) throw new HttpError(400, 'A relationship was sent twice.');
    checkRelations([...input.keys()], rels);

    const changes = new Map([...input].map(([uid, person]) => [uid, profileChanges(person, stored.get(uid), tree)]));
    await checkPhotos([...changes.values()], tree.id, userId, conn);

    for (const row of active) {
      if (input.has(row.uid)) continue;
      if (row.userId) throw new HttpError(422, `${row.name || 'This member'} has joined the tree. Remove their access first.`, 'joined');
      await query('UPDATE members SET deleted_at = UTC_TIMESTAMP() WHERE id = ?', [row.id], conn);
      await query(
        'UPDATE invites SET cancelled_at = UTC_TIMESTAMP() WHERE member_id = ? AND accepted_at IS NULL AND cancelled_at IS NULL',
        [row.id],
        conn,
      );
      await log(conn, tree.id, userId, 'member_deleted', row.uid);
    }
    for (const [uid, person] of input) {
      const change = { ...changes.get(uid), x: person.x, y: person.y };
      const row = stored.get(uid);
      if (!row) {
        const result = await query('INSERT INTO members SET ?', [{ ...change, tree_id: tree.id, uid }], conn);
        stored.set(uid, { id: result.insertId });
        await log(conn, tree.id, userId, 'member_added', uid);
      } else if (row.deleted_at) {
        await query('UPDATE members SET ?, deleted_at = NULL WHERE id = ?', [change, row.id], conn);
        await log(conn, tree.id, userId, 'member_restored', uid);
      } else if (differs(change, row)) {
        await query('UPDATE members SET ? WHERE id = ?', [change, row.id], conn);
        if (differs(changes.get(uid), row)) await log(conn, tree.id, userId, 'member_changed', uid);
      }
    }

    const memberId = (uid) => stored.get(uid).id;
    const current = new Map(
      (await query('SELECT id, uid, type, member_a AS a, member_b AS b FROM relationships WHERE tree_id = ?', [tree.id], conn)).map((r) => [
        r.uid,
        r,
      ]),
    );
    const wanted = new Map(rels.map((rel) => [rel.id, rel]));
    const same = (rel, row) => row && row.type === rel.type && row.a === memberId(rel.a) && row.b === memberId(rel.b);
    const gone = [...current.values()].filter((row) => !wanted.has(row.uid) || !same(wanted.get(row.uid), row)).map((row) => row.id);
    if (gone.length) await query('DELETE FROM relationships WHERE id IN (?)', [gone], conn);
    const fresh = rels.filter((rel) => !same(rel, current.get(rel.id))).map((rel) => [tree.id, rel.id, rel.type, memberId(rel.a), memberId(rel.b)]);
    if (fresh.length) await query('INSERT INTO relationships (tree_id, uid, type, member_a, member_b) VALUES ?', [fresh], conn);

    await query('UPDATE trees SET version = version + 1, hand_placed = ? WHERE id = ?', [body.handPlaced ? 1 : 0, tree.id], conn);
    return { version: tree.version + 1 };
  });
}

/** Lets a member with view-only access change their own profile and nothing else. */
async function saveOwnProfile(publicTreeId, userId, input) {
  return transaction(async (conn) => {
    const tree = await treeFor(publicTreeId, userId, conn, true);
    const member = (await memberRows(tree.id, conn)).find((row) => row.id === tree.memberId);
    const change = profileChanges(input || {}, member, tree);
    await checkPhotos([change], tree.id, userId, conn);
    if (differs(change, member)) {
      await query('UPDATE members SET ? WHERE id = ?', [change, member.id], conn);
      await query('UPDATE trees SET version = version + 1 WHERE id = ?', [tree.id], conn);
      await log(conn, tree.id, userId, 'member_changed', member.uid);
      return { version: tree.version + 1 };
    }
    return { version: tree.version };
  });
}

function defaultName(personName) {
  const words = personName.trim().split(/\s+/);
  return `${words.length > 1 ? words.at(-1) : words[0]} family`;
}

async function createTree(user, name) {
  return transaction(async (conn) => {
    await one('SELECT id FROM users WHERE id = ? FOR UPDATE', [user.id], conn);
    const plan = await planOf(user.id, conn);
    const { total } = await one('SELECT COUNT(*) AS total FROM trees WHERE owner_id = ?', [user.id], conn);
    if (plan.treeLimit && total >= plan.treeLimit)
      throw new HttpError(402, `The ${plan.name} plan holds ${plan.treeLimit} family tree${plan.treeLimit === 1 ? '' : 's'}.`, 'trees');
    const id = publicId();
    const uid = newUid('p');
    const tree = await query(
      'INSERT INTO trees (public_id, owner_id, name, root_uid) VALUES (?, ?, ?, ?)',
      [id, user.id, text(name, 80) || defaultName(user.name), uid],
      conn,
    );
    const member = await query(
      'INSERT INTO members SET ?',
      [{ tree_id: tree.insertId, uid, name: user.name, gender: user.gender, email: user.email || '', phone: user.phone || '' }],
      conn,
    );
    if (user.photoId) {
      const copy = publicId();
      await query(
        'INSERT INTO photos (id, user_id, tree_id, mime, data) SELECT ?, user_id, ?, mime, data FROM photos WHERE id = ? AND user_id = ?',
        [copy, tree.insertId, user.photoId, user.id],
        conn,
      );
      await query('UPDATE members SET photo_id = ? WHERE id = ?', [copy, member.insertId], conn);
    }
    await query(
      "INSERT INTO tree_access (tree_id, user_id, member_id, role) VALUES (?, ?, ?, 'admin')",
      [tree.insertId, user.id, member.insertId],
      conn,
    );
    await log(conn, tree.insertId, user.id, 'tree_created', uid);
    return id;
  });
}

const listTrees = (userId) =>
  query(
    `SELECT t.public_id AS id, t.name, t.owner_id = ? AS owned, a.role,
            (SELECT COUNT(*) FROM members m WHERE m.tree_id = t.id AND m.deleted_at IS NULL) AS members,
            (SELECT GROUP_CONCAT(LEFT(first.name, 1) ORDER BY first.id SEPARATOR '') FROM (SELECT id, tree_id, name, ROW_NUMBER() OVER (PARTITION BY tree_id ORDER BY id) AS place FROM members WHERE deleted_at IS NULL AND name <> '') first WHERE first.tree_id = t.id AND first.place <= 4) AS letters
     FROM trees t JOIN tree_access a ON a.tree_id = t.id AND a.user_id = ? ORDER BY t.id`,
    [userId, userId],
  );

async function renameTree(publicTreeId, userId, name) {
  const tree = await treeFor(publicTreeId, userId);
  if (tree.role !== 'admin') throw new HttpError(403, 'Only an admin can rename the tree.');
  const clean = text(name, 80);
  if (!clean) throw new HttpError(422, 'Enter a name for the tree.');
  await query('UPDATE trees SET name = ? WHERE id = ?', [clean, tree.id]);
  return clean;
}

async function deleteTree(publicTreeId, userId) {
  const tree = await treeFor(publicTreeId, userId);
  if (tree.ownerId !== userId) throw new HttpError(403, 'Only the person who created the tree can delete it.');
  await query('DELETE FROM trees WHERE id = ?', [tree.id]);
}

module.exports = { canEdit, treeFor, memberRows, readRels, readTree, saveTree, saveOwnProfile, createTree, listTrees, renameTree, deleteTree, log };
