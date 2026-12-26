// Usage: npm run plan -- person@example.com family
//        npm run plan -- person@example.com none
const { pool, one, transaction } = require('../src/db');
const { grant, endAll } = require('../src/services/plans');

async function run([email, slug, days]) {
  if (!email || !slug) throw new Error('Usage: npm run plan -- <email> <plan|none> [days]');
  const user = await one('SELECT id FROM users WHERE email = ?', [email.toLowerCase()]);
  if (!user) throw new Error('No account uses this email.');
  if (slug === 'none') await endAll(undefined, user.id);
  else {
    const plan = await one("SELECT id, days FROM plans WHERE slug = ? AND slug <> 'free'", [slug]);
    if (!plan) throw new Error('There is no paid plan with this name.');
    await transaction((conn) => grant(conn, user.id, plan.id, Number(days) || plan.days, 'manual'));
  }
  console.info(`Plan updated for ${email}: ${slug}`);
}

run(process.argv.slice(2))
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
