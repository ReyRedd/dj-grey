'use strict';
(() => {
  const params = new URLSearchParams(location.search);
  const resetToken = new URLSearchParams(location.hash.slice(1)).get('token');
  const mode = resetToken ? 'reset' : params.get('mode') === 'change' ? 'change' : 'forgot';
  if (resetToken) history.replaceState(null, '', location.pathname);
  const form = document.getElementById('password-form');
  const message = document.getElementById('password-message');
  const button = document.getElementById('password-submit');
  const show = (field, input, visible) => { document.getElementById(field).style.display = visible ? 'block' : 'none'; document.getElementById(input).required = visible; };
  show('email-field', 'reset-email', mode === 'forgot');
  show('current-field', 'current-password', mode === 'change');
  show('new-field', 'new-password', mode !== 'forgot');
  show('confirm-field', 'confirm-new-password', mode !== 'forgot');
  document.getElementById('password-title').textContent = mode === 'change' ? 'Change password' : mode === 'reset' ? 'Reset password' : 'Forgot password?';
  button.textContent = mode === 'forgot' ? 'Send reset link' : 'Save new password';
  if (mode !== 'forgot') document.getElementById('password-help').textContent = 'Use at least 12 characters (maximum 72 UTF-8 bytes). You will need to log in again afterwards.';
  if (mode === 'change' && !localStorage.getItem('dj_grey_token')) { form.hidden = true; message.textContent = 'Please log in before changing your password.'; }
  form.addEventListener('submit', async e => {
    e.preventDefault(); message.textContent = '';
    const password = document.getElementById('new-password').value;
    if (mode !== 'forgot' && password !== document.getElementById('confirm-new-password').value) { message.textContent = 'Passwords do not match.'; return; }
    if (mode !== 'forgot' && new TextEncoder().encode(password).length > 72) { message.textContent = 'Password exceeds 72 UTF-8 bytes.'; return; }
    const payload = mode === 'forgot' ? { email: document.getElementById('reset-email').value.trim() } : mode === 'reset' ? { token: resetToken, password } : { currentPassword: document.getElementById('current-password').value, password };
    button.disabled = true;
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (mode === 'change') headers.Authorization = 'Bearer ' + localStorage.getItem('dj_grey_token');
      const response = await fetch('/api/auth/' + mode + '-password', { method: 'POST', headers, body: JSON.stringify(payload) });
      const data = await response.json();
      message.textContent = data.message || data.error || 'Unable to complete request.';
      if (response.ok) { form.reset(); if (mode !== 'forgot') { ['token', 'user', 'role', 'id'].forEach(k => localStorage.removeItem('dj_grey_' + k)); form.hidden = true; } }
    } catch (error) { console.error('Password request failed', error); message.textContent = 'Connection failed. Please try again.'; }
    finally { button.disabled = false; }
  });
})();
