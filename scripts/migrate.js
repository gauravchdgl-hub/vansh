const { migrate } = require('../src/migrate');
const { pool } = require('../src/db');

migrate()
  .then(() => console.info('Database is up to date.'))
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
