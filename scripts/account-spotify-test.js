'use strict';
require('dotenv').config();
const { Pool } = require('pg');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const express = require('express');
const root = path.resolve(__dirname, '..');
const schema = 'test_password_' + crypto.randomBytes(6).toString('hex');
const base = new Pool({ connectionString: process.env.DATABASE_URL });
const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=' + schema });
let child, mailServer, tests = 0;
let mail = null;
const pass = 'A-' + crypto.randomBytes(18).toString('hex');
const newPass = 'B-' + crypto.randomBytes(18).toString('hex');
const finalPass = 'C-' + crypto.randomBytes(18).toString('hex');
async function request(route, body, token, method = 'POST', port = 4010) {
  const res = await fetch('http://localhost:' + port + route, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, ...(method === 'GET' ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, data: await res.json() };
}
function check(value, name) { assert.ok(value, name); tests++; console.log('PASS: ' + name); }
async function main() {
  await base.query('CREATE SCHEMA ' + schema);
  await pool.query(fs.readFileSync(path.join(root, 'migrations/init.sql'), 'utf8'));
  await pool.query('INSERT INTO users(username,email,password_hash,role,status,email_verified) VALUES ($1,$2,$3,$4,$5,true)', ['test_admin', 'test@example.invalid', await bcrypt.hash(pass, 10), 'admin', 'approved']);
  await pool.query('INSERT INTO users(username,email,password_hash,role,status,email_verified) VALUES ($1,$2,$3,$4,$5,true)', ['test_fan', 'fan@example.invalid', await bcrypt.hash(pass, 10), 'user', 'approved']);
  child = spawn(process.execPath, ['server.js'], { cwd: root, env: { ...process.env, PORT: '4010', PGOPTIONS: '-c search_path=' + schema, JWT_SECRET: crypto.randomBytes(32).toString('hex'), RESEND_API_KEY: '', SPOTIFY_PLAYLIST_URL: '', PUBLIC_URL: 'http://localhost:4010' }, stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((resolve, reject) => { const timeout = setTimeout(() => reject(new Error('Server startup timed out')), 12000); child.stdout.on('data', b => { if (b.toString().includes('running on port')) { clearTimeout(timeout); resolve(); } }); child.on('exit', () => { clearTimeout(timeout); reject(new Error('Server exited')); }); });
  let r = await request('/api/auth/login', { username: 'test_admin', password: pass });
  check(r.status === 200, 'existing account login'); const oldToken = r.data.token;
  r = await request('/api/auth/change-password', { currentPassword: pass, password: newPass }); check(r.status === 401, 'change requires authentication');
  r = await request('/api/auth/change-password', { currentPassword: 'wrong', password: newPass }, oldToken); check(r.status === 400, 'wrong current password rejected');
  r = await request('/api/auth/change-password', { currentPassword: pass, password: 'short' }, oldToken); check(r.status === 400, 'weak new password rejected');
  r = await request('/api/auth/change-password', { currentPassword: pass, password: newPass }, oldToken); check(r.status === 200, 'password change succeeds');
  r = await request('/api/auth/request-dj', {}, oldToken); check(r.status === 401, 'old session revoked');
  r = await request('/api/auth/login', { username: 'test_admin', password: pass }); check(r.status === 401, 'old password rejected');
  r = await request('/api/auth/login', { username: 'test_admin', password: newPass }); check(r.status === 200, 'new password login'); const token = r.data.token;
  r = await request('/api/auth/forgot-password', { email: 'test@example.invalid' }); check(r.status === 503, 'missing email configuration reported honestly');
  const mailApp = express(); mailApp.use(express.json());
  require('../password-routes')(mailApp, { pool, authenticateUser: (_q, s) => s.sendStatus(401), authLimiter: (_q, _s, next) => next(), resend: { emails: { send: async payload => { mail = payload; return { data: { id: 'mock' }, error: null }; } } }, sender: 'test@example.invalid', publicUrl: 'http://localhost:4010', revokeSessions: () => {} });
  mailServer = mailApp.listen(4011);
  r = await request('/api/auth/forgot-password', { email: 'test@example.invalid' }, null, 'POST', 4011); const knownMessage = r.data.message;
  check(r.status === 200 && mail?.text.includes('#token='), 'email adapter receives reset link (mock delivery only)');
  const resetToken = mail.text.match(/#token=([a-f0-9]{64})/)[1];
  const row = (await pool.query('SELECT password_reset_hash FROM users WHERE username=$1', ['test_admin'])).rows[0];
  check(row.password_reset_hash !== resetToken && row.password_reset_hash === crypto.createHash('sha256').update(resetToken).digest('hex'), 'only token digest stored');
  r = await request('/api/auth/forgot-password', { email: 'missing@example.invalid' }, null, 'POST', 4011); check(r.data.message === knownMessage, 'unknown email gets same response');
  await pool.query("UPDATE users SET password_reset_expires=NOW()-INTERVAL '1 minute' WHERE username='test_admin'");
  r = await request('/api/auth/reset-password', { token: resetToken, password: finalPass }); check(r.status === 400, 'expired reset rejected');
  await request('/api/auth/forgot-password', { email: 'test@example.invalid' }, null, 'POST', 4011); const fresh = mail.text.match(/#token=([a-f0-9]{64})/)[1];
  r = await request('/api/auth/reset-password', { token: resetToken, password: finalPass }); check(r.status === 400, 'replaced reset rejected');
  r = await request('/api/auth/reset-password', { token: fresh, password: finalPass }); check(r.status === 200, 'reset succeeds');
  r = await request('/api/auth/reset-password', { token: fresh, password: finalPass }); check(r.status === 400, 'reset replay rejected');
  r = await request('/api/settings/spotify', { url: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M' }, token, 'PUT'); check(r.status === 401, 'reset revokes administrator session');
  r = await request('/api/auth/login', { username: 'test_admin', password: finalPass }); check(r.status === 200, 'reset password login'); const admin = r.data.token;
  r = await request('/api/spotify/sync', null, null, 'GET'); check(r.data.configured === false, 'no hardcoded Spotify playlist');
  r = await request('/api/settings/spotify', { url: 'https://evil.example/playlist/37i9dQZF1DXcBWIGoYBM5M' }, admin, 'PUT'); check(r.status === 400, 'foreign Spotify host rejected');
  r = await request('/api/settings/spotify', { url: 'https://open.spotify.com/user/djgrey' }, admin, 'PUT'); check(r.status === 400, 'profile link rejected with guidance');
  r = await request('/api/settings/spotify', { url: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=test' }, admin, 'PUT'); check(r.status === 200, 'admin can configure public content');
  r = await request('/api/spotify/sync', null, null, 'GET'); check(r.data.configured && r.data.embed_url.includes('/embed/playlist/37i9dQZF1DXcBWIGoYBM5M'), 'hub uses saved content');
  check((await pool.query('SELECT count(*)::int AS n FROM mixes')).rows[0].n === 0, 'viewing hub inserts no mixes');
  r = await request('/api/auth/login', { username: 'test_fan', password: pass });
  r = await request('/api/settings/spotify', { url: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M' }, r.data.token, 'PUT'); check(r.status === 403, 'fan cannot configure hub');
  console.log('RESULT: ' + tests + ' checks passed; isolated data only; no real email or Spotify playback tested.');
}
main().catch(e => { console.error('FAIL:', e.message); process.exitCode = 1; }).finally(async () => {
  if (child && child.exitCode === null) { child.kill(); await new Promise(resolve => child.once('exit', resolve)); }
  if (mailServer) await new Promise(resolve => mailServer.close(resolve));
  await pool.end();
  console.log('Isolated test schema retained for inspection: ' + schema);
  await base.end();
});
