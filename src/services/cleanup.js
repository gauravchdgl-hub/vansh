const { query } = require('../db');

const DAY = 24 * 60 * 60 * 1000;

async function cleanup() {
  await query('DELETE FROM sessions WHERE expires_at < UTC_TIMESTAMP()');
  await query('DELETE FROM admin_sessions WHERE expires_at < UTC_TIMESTAMP()');
  await query('DELETE FROM password_resets WHERE expires_at < UTC_TIMESTAMP()');
  await query('DELETE FROM members WHERE deleted_at < UTC_TIMESTAMP() - INTERVAL 30 DAY');
  await query(
    `DELETE p FROM photos p
     LEFT JOIN members m ON m.photo_id = p.id
     LEFT JOIN users u ON u.photo_id = p.id
     WHERE m.id IS NULL AND u.id IS NULL AND p.created_at < UTC_TIMESTAMP() - INTERVAL 30 DAY`,
  );
}

function startCleanup() {
  const run = () => cleanup().catch((err) => console.error('Cleanup failed:', err.message));
  run();
  setInterval(run, DAY).unref();
}

module.exports = { cleanup, startCleanup };
