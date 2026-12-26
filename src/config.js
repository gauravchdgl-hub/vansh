require('dotenv').config({ quiet: true });

const env = process.env;
const required = ['APP_URL', 'DB_NAME', 'DB_USER'];
const missing = required.filter((key) => !env[key]);
if (missing.length) throw new Error(`Missing environment variables: ${missing.join(', ')}`);

const dbHost = env.DB_HOST || 'localhost';
const localDb = ['localhost', '127.0.0.1', '::1'].includes(dbHost);

module.exports = {
  production: env.NODE_ENV === 'production',
  port: Number(env.PORT) || 3000,
  appUrl: env.APP_URL.replace(/\/+$/, ''),
  db: {
    host: dbHost,
    port: Number(env.DB_PORT) || 3306,
    database: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD || '',
    // Safe on the same machine or a private network. Over the public internet, use DB_SSL=true instead.
    allowPublicKeyRetrieval: localDb || env.DB_PRIVATE_NETWORK === 'true',
    ...(env.DB_SSL === 'true' ? { ssl: {} } : {}),
  },
  mail: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT) || 465,
    user: env.SMTP_USER || '',
    password: env.SMTP_PASSWORD || '',
    from: env.MAIL_FROM || env.SMTP_USER || '',
  },
  // Encrypts the passwords and API secrets that are saved in the admin panel.
  settingsKey: env.SETTINGS_KEY || '',
  superAdmin: { email: (env.SUPERADMIN_EMAIL || '').trim().toLowerCase(), password: env.SUPERADMIN_PASSWORD || '' },
  sessionDays: 30,
  inviteDays: 14,
};
