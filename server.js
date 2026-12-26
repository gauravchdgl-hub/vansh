const app = require('./src/app');
const config = require('./src/config');
const { pool } = require('./src/db');
const { migrate } = require('./src/migrate');
const { startCleanup } = require('./src/services/cleanup');
const { prepareSuperAdmin } = require('./src/services/admins');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const NOT_READY = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'PROTOCOL_CONNECTION_LOST'];

// The database can start a little later than the website, so the first connection is tried for one minute.
async function prepareDatabase() {
  for (let attempt = 1; ; attempt++) {
    try {
      return await migrate();
    } catch (err) {
      if (!NOT_READY.includes(err.code) || attempt === 12) throw err;
      console.info(`Waiting for the database (${err.code})`);
      await wait(5000);
    }
  }
}

async function start() {
  await prepareDatabase();
  await prepareSuperAdmin();
  startCleanup();
  const server = app.listen(config.port, () => console.info(`Vansh is running on port ${config.port}`));
  const stop = () => server.close(() => pool.end().then(() => process.exit(0)));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

start().catch((err) => {
  console.error('Vansh could not start:', err.message);
  process.exit(1);
});
