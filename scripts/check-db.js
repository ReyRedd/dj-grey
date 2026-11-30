'use strict';
require('dotenv').config();
const { Pool } = require('pg');
if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is not set.'); process.exit(1); }
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : false, connectionTimeoutMillis: 5000 });
(async () => {
  try {
    const identity = await pool.query('SELECT current_database() AS database, current_user AS username, current_schema() AS schema');
    console.table(identity.rows);
    const tables = await pool.query("SELECT tablename FROM pg_tables WHERE schemaname = current_schema() ORDER BY tablename");
    console.table(tables.rows);
    const exists = await pool.query("SELECT to_regclass('mixes') AS mixes");
    if (exists.rows[0].mixes) console.log('Mix records:', (await pool.query('SELECT COUNT(*) AS count FROM mixes')).rows[0].count);
  } catch (e) { console.error('Database check failed (' + (e.code || 'connection error') + '). Check host, port, network and credentials privately.'); process.exitCode = 1; }
  finally { await pool.end(); }
})();
