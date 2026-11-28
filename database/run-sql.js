// Run a .sql file against Neon (no psql needed). From the repo root:
//   node database/run-sql.js database/schema.sql
//   node database/run-sql.js database/seed.sql
//   node database/run-sql.js database/reset.sql --yes     (DEV ONLY - deletes all data)
//
// Reads DATABASE_URL from the repo's .env. Uses Neon's Pool (WebSocket), which can run a
// whole file of statements in one go - the HTTP driver in db.js runs one statement at a time.
// Needs Node 22+ (built-in WebSocket) and `npm install` in services/shared.
const fs = require('fs');
const path = require('path');
const { Pool } = require('../services/shared/node_modules/@neondatabase/serverless');

const file = process.argv[2];
const confirmed = process.argv.includes('--yes');
if (!file) {
  console.error('Usage: node database/run-sql.js <file.sql> [--yes]');
  process.exit(1);
}
if (path.basename(file) === 'reset.sql' && !confirmed) {
  console.error('reset.sql DELETES ALL DATA. Run again with --yes if you are sure.');
  process.exit(1);
}
if (typeof WebSocket === 'undefined') {
  console.error('This script needs Node 22 or newer (built-in WebSocket).');
  process.exit(1);
}

const envFile = path.join(__dirname, '..', '.env');
if (!process.env.DATABASE_URL && fs.existsSync(envFile)) process.loadEnvFile(envFile);
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set (copy .env.example to .env).');
  process.exit(1);
}

(async () => {
  const sql = fs.readFileSync(file, 'utf8');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const host = new URL(process.env.DATABASE_URL).hostname; // printed without user/password
  try {
    await pool.query(sql); // no parameters -> Postgres accepts several statements
    console.log(`OK: ${file} ran on ${host}`);
  } catch (err) {
    console.error(`FAILED: ${file} - ${err.message}`);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
