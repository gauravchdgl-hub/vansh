const mysql = require('mysql2/promise');
const config = require('./config');

const pool = mysql.createPool({
  ...config.db,
  charset: 'utf8mb4_unicode_ci',
  timezone: 'Z',
  connectionLimit: 10,
  supportBigNumbers: true,
});

// Dates are stored and compared in UTC on every connection.
pool.pool.on('connection', (connection) => connection.query("SET time_zone = '+00:00'"));

async function query(sql, params = [], conn = pool) {
  const [rows] = await conn.query(sql, params);
  return rows;
}

async function one(sql, params = [], conn = pool) {
  return (await query(sql, params, conn))[0] || null;
}

async function transaction(work) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { pool, query, one, transaction };
