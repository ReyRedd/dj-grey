'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

module.exports = function passwordRoutes(app, { pool, authenticateUser, authLimiter, resend, sender, publicUrl, revokeSessions }) {
  const message = 'If that email is registered, a password reset link will be sent. Check your inbox and spam folder.';
  const validPassword = p => typeof p === 'string' && p.length >= 12 && Buffer.byteLength(p, 'utf8') <= 72;
  const hashToken = t => crypto.createHash('sha256').update(t).digest('hex');

  app.post('/api/auth/forgot-password', authLimiter, async (req, res) => {
    const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
    if (!email || email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (!resend) return res.status(503).json({ error: 'Password reset email is not configured. Please contact the administrator.' });
    try {
      const result = await pool.query('SELECT id, email FROM users WHERE email = $1', [email]);
      if (result.rows[0]) {
        const user = result.rows[0];
        const token = crypto.randomBytes(32).toString('hex');
        const digest = hashToken(token);
        await pool.query("UPDATE users SET password_reset_hash = $1, password_reset_expires = NOW() + INTERVAL '30 minutes' WHERE id = $2", [digest, user.id]);
        // Fragment keeps the bearer token out of server access logs and referrers.
        const link = new URL('/password.html', publicUrl);
        link.hash = 'token=' + token;
        const { error } = await resend.emails.send({ from: sender, to: user.email, subject: 'Reset your DJ Grey password', text: `Open this single-use link to reset your password: ${link.toString()}\nIt expires in 30 minutes. If you did not request this, ignore this email.` });
        if (error) {
          await pool.query('UPDATE users SET password_reset_hash = NULL, password_reset_expires = NULL WHERE id = $1 AND password_reset_hash = $2', [user.id, digest]);
          console.error('Password reset email delivery failed. Check email provider configuration.');
        }
      }
      res.json({ message });
    } catch (_) { console.error('Password reset request failed.'); res.status(500).json({ error: 'Unable to request a reset. Please try again later.' }); }
  });

  app.post('/api/auth/reset-password', authLimiter, async (req, res) => {
    const { token, password } = req.body;
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return res.status(400).json({ error: 'Invalid or expired reset link. Request a new link.' });
    if (!validPassword(password)) return res.status(400).json({ error: 'Use at least 12 characters and no more than 72 UTF-8 bytes.' });
    try {
      const hash = await bcrypt.hash(password, 12);
      // One atomic update: expired and already-consumed links cannot reset a password.
      const result = await pool.query('UPDATE users SET password_hash = $1, token_version = token_version + 1, password_reset_hash = NULL, password_reset_expires = NULL WHERE password_reset_hash = $2 AND password_reset_expires > NOW() RETURNING id', [hash, hashToken(token)]);
      if (!result.rows[0]) return res.status(400).json({ error: 'Invalid or expired reset link. Request a new link.' });
      revokeSessions(result.rows[0].id);
      res.json({ message: 'Password reset. Please log in with your new password. Account approval requirements still apply.' });
    } catch (_) { console.error('Password reset failed.'); res.status(500).json({ error: 'Unable to reset your password.' }); }
  });

  app.post('/api/auth/change-password', authLimiter, authenticateUser, async (req, res) => {
    const { currentPassword, password } = req.body;
    if (typeof currentPassword !== 'string' || !validPassword(password)) return res.status(400).json({ error: 'Enter your current password and a new password of at least 12 characters (maximum 72 UTF-8 bytes).' });
    if (currentPassword === password) return res.status(400).json({ error: 'Choose a different new password.' });
    try {
      const result = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
      const oldHash = result.rows[0]?.password_hash;
      if (!oldHash || !(await bcrypt.compare(currentPassword, oldHash))) return res.status(400).json({ error: 'Current password is incorrect.' });
      const hash = await bcrypt.hash(password, 12);
      const changed = await pool.query('UPDATE users SET password_hash = $1, token_version = token_version + 1, password_reset_hash = NULL, password_reset_expires = NULL WHERE id = $2 AND password_hash = $3 RETURNING id', [hash, req.user.id, oldHash]);
      if (!changed.rowCount) return res.status(409).json({ error: 'Your password changed in another session. Please log in again.' });
      revokeSessions(req.user.id);
      res.json({ message: 'Password changed. Please log in again on all devices.' });
    } catch (_) { console.error('Password change failed.'); res.status(500).json({ error: 'Unable to change your password.' }); }
  });
};
