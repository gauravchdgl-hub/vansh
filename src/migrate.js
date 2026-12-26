const fs = require('fs');
const path = require('path');
const { pool } = require('./db');

const folder = path.join(__dirname, '..', 'migrations');

async function migrate() {
  const conn = await pool.getConnection();
  try {
    const [[lock]] = await conn.query("SELECT GET_LOCK('vansh_migrate', 30) AS ok");
    if (!lock.ok) throw new Error('Another migration is still running.');
    await conn.query('CREATE TABLE IF NOT EXISTS migrations (name VARCHAR(100) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)');
    const [done] = await conn.query('SELECT name FROM migrations');
    const names = new Set(done.map((row) => row.name));
    for (const file of fs
      .readdirSync(folder)
      .filter((f) => f.endsWith('.sql'))
      .sort()) {
      if (names.has(file)) continue;
      const statements = fs
        .readFileSync(path.join(folder, file), 'utf8')
        .split(/;\s*(?:\n|$)/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const statement of statements) await conn.query(statement);
      await conn.query('INSERT INTO migrations (name) VALUES (?)', [file]);
      console.info(`Database updated: ${file}`);
    }
  } finally {
    await conn.query("SELECT RELEASE_LOCK('vansh_migrate')").catch(() => {});
    conn.release();
  }
}

module.exports = { migrate };
