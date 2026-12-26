const config = require('../config');
const { one, query, transaction } = require('../db');
const { HttpError } = require('../lib/errors');
const { secret, hash } = require('../lib/tokens');
const { UID, EMAIL, PHONE, ROLES, text } = require('../lib/validate');
const { planOf } = require('./plans');
const { treeFor, log } = require('./trees');
const mail = require('./mail');
const settings = require('./settings');

async function adminTree(publicTreeId, userId, conn) {
  const tree = await treeFor(publicTreeId, userId, conn, true);
  if (tree.role !== 'admin') throw new HttpError(403, 'Only an admin can manage invites and access.');
  return tree;
}

async function memberOf(tree, uid, conn) {
  const member = UID.test(uid)
    ? await one(
        `SELECT m.id, m.uid, m.name, a.user_id AS userId, a.role FROM members m
         LEFT JOIN tree_access a ON a.member_id = m.id
         WHERE m.tree_id = ? AND m.uid = ? AND m.deleted_at IS NULL`,
        [tree.id, uid],
        conn,
      )
    : null;
  if (!member) throw new HttpError(404, 'This member was not found.');
  return member;
}

const cancelOpen = (memberId, conn) =>
  query('UPDATE invites SET cancelled_at = UTC_TIMESTAMP() WHERE member_id = ? AND accepted_at IS NULL AND cancelled_at IS NULL', [memberId], conn);

const messageFor = (member, inviter, treeName, link) =>
  `Hello${member.name ? ` ${member.name.split(' ')[0]}` : ''}, ${inviter} has added you to the ${treeName} tree on ${settings.get('site.name')}. Open this link to join and complete your profile:\n${link}`;

async function createInvite(publicTreeId, user, uid, body) {
  const channel = body?.channel === 'email' ? 'email' : 'whatsapp';
  const role = ROLES.includes(body?.role) ? body.role : 'viewer';
  const to = text(body?.to, 200);
  if (channel === 'email' && !EMAIL.test(to)) throw new HttpError(422, 'Enter a valid email address.');
  if (channel === 'whatsapp' && !PHONE.test(to)) throw new HttpError(422, 'Enter a WhatsApp number with country code.');

  const token = secret();
  const link = `${config.appUrl}/join/${token}`;
  const { member, tree } = await transaction(async (conn) => {
    const tree = await adminTree(publicTreeId, user.id, conn);
    if (!(await planOf(tree.ownerId, conn)).invites) throw new HttpError(402, 'Private invites are not part of this plan.', 'invites');
    const member = await memberOf(tree, uid, conn);
    if (member.userId) throw new HttpError(422, 'This member has already joined.');
    await cancelOpen(member.id, conn);
    await query(
      'INSERT INTO invites (tree_id, member_id, token_hash, role, channel, sent_to, created_by, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? DAY)',
      [tree.id, member.id, hash(token), role, channel, to, user.id, config.inviteDays],
      conn,
    );
    await log(conn, tree.id, user.id, 'invited', uid);
    return { member, tree };
  });
  const message = messageFor(member, user.name, tree.name, link);
  const emailed = channel === 'email' ? await mail.send(to, `${user.name} invited you to the ${tree.name} tree`, message) : false;
  return { link, message, emailed };
}

async function cancelInvite(publicTreeId, userId, uid) {
  await transaction(async (conn) => {
    const tree = await adminTree(publicTreeId, userId, conn);
    const member = await memberOf(tree, uid, conn);
    await cancelOpen(member.id, conn);
    await log(conn, tree.id, userId, 'invite_cancelled', uid);
  });
}

function readInvite(token, conn, lock = false) {
  return one(
    `SELECT i.id, i.tree_id AS treeId, i.member_id AS memberId, i.role, t.public_id AS publicTreeId, t.name AS treeName,
            m.uid, m.name AS memberName, m.gender, u.name AS inviter
     FROM invites i JOIN trees t ON t.id = i.tree_id JOIN members m ON m.id = i.member_id JOIN users u ON u.id = i.created_by
     WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > UTC_TIMESTAMP() AND m.deleted_at IS NULL${lock ? ' FOR UPDATE' : ''}`,
    [hash(token)],
    conn,
  );
}

async function acceptInvite(token, user) {
  return transaction(async (conn) => {
    const invite = await readInvite(token, conn, true);
    if (!invite) throw new HttpError(410, 'This invite has expired or was cancelled. Ask your family for a new link.');
    if (await one('SELECT role FROM tree_access WHERE tree_id = ? AND user_id = ?', [invite.treeId, user.id], conn)) {
      throw new HttpError(409, 'Your account has already joined this tree. The person you want to invite needs their own account.');
    }
    if (await one('SELECT role FROM tree_access WHERE member_id = ?', [invite.memberId], conn))
      throw new HttpError(409, 'This profile has already been claimed.');
    await query(
      'INSERT INTO tree_access (tree_id, user_id, member_id, role) VALUES (?, ?, ?, ?)',
      [invite.treeId, user.id, invite.memberId, invite.role],
      conn,
    );
    await query('UPDATE invites SET accepted_at = UTC_TIMESTAMP() WHERE id = ?', [invite.id], conn);
    if (!invite.memberName) await query('UPDATE members SET name = ? WHERE id = ?', [user.name, invite.memberId], conn);
    await query('UPDATE trees SET version = version + 1 WHERE id = ?', [invite.treeId], conn);
    await log(conn, invite.treeId, user.id, 'joined', invite.uid);
    return invite.publicTreeId;
  });
}

async function changeAccess(publicTreeId, userId, uid, role) {
  await transaction(async (conn) => {
    const tree = await adminTree(publicTreeId, userId, conn);
    const member = await memberOf(tree, uid, conn);
    if (!member.userId) throw new HttpError(422, 'This member has not joined yet.');
    if (member.userId === tree.ownerId) throw new HttpError(422, 'The person who created the tree always stays an admin.');
    if (role === null) {
      await query('DELETE FROM tree_access WHERE member_id = ?', [member.id], conn);
      await log(conn, tree.id, userId, 'access_removed', uid);
    } else {
      if (!ROLES.includes(role)) throw new HttpError(422, 'Choose viewer, editor or admin.');
      await query('UPDATE tree_access SET role = ? WHERE member_id = ?', [role, member.id], conn);
      await log(conn, tree.id, userId, 'access_changed', uid);
    }
  });
}

module.exports = { createInvite, cancelInvite, readInvite, acceptInvite, changeAccess };
