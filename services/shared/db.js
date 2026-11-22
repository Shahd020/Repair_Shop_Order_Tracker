// =====================================================================
// Neon Postgres connection — shared by every service (Team 02)
//
// Uses Neon's HTTP driver: every query is one HTTPS request, so there is no
// connection to keep open. That suits Lambda, which can freeze between requests.
//
// ALWAYS pass values as parameters ($1, $2...) — never build SQL by joining strings.
// The driver sends values separately from the SQL, which prevents SQL injection.
//   const db = require('../../shared/db');
//   const orders = await db.query('SELECT * FROM repair_orders WHERE status = $1', [status]);
//   const order  = await db.queryOne('SELECT * FROM repair_orders WHERE id = $1', [id]);   // row or null
//   const [updated] = await db.transaction([
//     { text: 'UPDATE repair_orders SET status = $1 WHERE id = $2 RETURNING *', params: [to, id] },
//     { text: 'INSERT INTO status_history (order_id, changed_by, from_status, to_status) VALUES ($1,$2,$3,$4)',
//       params: [id, userId, from, to] },
//   ]);   // all succeed together or none are saved
// =====================================================================
const { neon } = require('@neondatabase/serverless');

let sql = null; // created on first use, then reused (kept in memory between Lambda requests)

/**
 * The URL is read on FIRST USE, not when this file loads — so the Secrets Manager
 * loader can put DATABASE_URL into process.env at Lambda start-up before any query runs.
 */
function getSql() {
  if (!sql) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      // Plain Error → errorHandler logs it and the client only sees a generic 500.
      throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in (ask the team privately).');
    }
    sql = neon(url);
  }
  return sql;
}

/** Run one statement. Returns an array of row objects (empty array if none). */
async function query(text, params = []) {
  return getSql().query(text, params);
}

/** Run one statement and return the first row, or null if there is none. */
async function queryOne(text, params = []) {
  const rows = await query(text, params);
  return rows[0] || null;
}

/**
 * Run several statements as ONE transaction: if any fails, none are saved.
 * statements = [{ text, params }, ...]. Returns one rows-array per statement.
 * (Neon HTTP transactions are "send all at once": a statement can't use the JS
 *  result of an earlier one — use RETURNING or a sub-select inside the SQL instead.)
 */
async function transaction(statements) {
  const db = getSql();
  return db.transaction(statements.map(({ text, params = [] }) => db.query(text, params)));
}

/** Quick health check: returns the database time. Used by `npm run db:check`. */
async function checkConnection() {
  const row = await queryOne('SELECT now() AS server_time');
  return row.server_time;
}

/** For tests only: forget the cached connection. */
function _reset() {
  sql = null;
}

module.exports = { query, queryOne, transaction, checkConnection, _reset };
