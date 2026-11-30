"use strict";
require("dotenv").config();
const { Pool } = require("pg");
const fs = require("fs");
const path = require("path");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: false } : false,
});

async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, "..", "migrations", "init.sql"), "utf8");
  try {
    await pool.query(sql);
    console.log("\u2705 Migrations applied successfully.");
  } catch (err) {
    console.error("\u274c Migration error:", err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

migrate();
