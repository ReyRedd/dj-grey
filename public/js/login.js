// ---- LOGIN / REGISTER MODULE ----
const API_URL = window.location.origin + '/api/auth';
let isRegisterMode = false;

// Check for verification toast
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get('verified') === '1' || urlParams.get('verified') === 'true') {
  setTimeout(() => {
    if (typeof Swal !== 'undefined') {
      Swal.fire({
        icon: 'success',
        title: 'Email Verified!',
        text: 'Your email has been verified. Your account is now awaiting admin approval. You will be notified once approved.',
        background: 'rgba(30, 41, 59, 0.95)',
        color: '#fff',
        confirmButtonColor: '#00a8ff',
      });
    }
  }, 300);
}

function toggleRegisterMode() {
  isRegisterMode = !isRegisterMode;
  document.getElementById('submit-btn').innerHTML = isRegisterMode ? '<i class="fa-solid fa-user-plus"></i> Create Account' : '<i class="fa-solid fa-right-to-bracket"></i> Initialise';
  document.getElementById('form-subtitle').innerText = isRegisterMode ? 'Register Account' : 'Welcome to Madness';
  document.getElementById('mode-text').innerHTML = isRegisterMode ? 'Already a fan? <span>Login here</span>' : 'No access? <span>Register</span>';
  const err = document.getElementById('error-msg'); if (err) err.style.display = 'none';
  const emailGroup = document.getElementById('email-group');
  const emailInput = document.getElementById('email');
  const confirmGroup = document.getElementById('confirm-password-group');
  const confirmInput = document.getElementById('confirm-password');
  const djGroup = document.getElementById('dj-request-group');
  if (isRegisterMode) {
    emailGroup.style.display = 'flex'; confirmGroup.style.display = 'flex';
    if (djGroup) djGroup.style.display = 'block';
    setTimeout(() => { emailGroup.style.opacity = '1'; confirmGroup.style.opacity = '1'; if (djGroup) djGroup.style.opacity = '1'; }, 10);
    emailInput.required = true; confirmInput.required = true;
  } else {
    emailGroup.style.opacity = '0'; confirmGroup.style.opacity = '0';
    if (djGroup) djGroup.style.opacity = '0';
    setTimeout(() => { emailGroup.style.display = 'none'; confirmGroup.style.display = 'none'; if (djGroup) djGroup.style.display = 'none'; }, 300);
    emailInput.required = false; confirmInput.required = false;
  }
}

function closeModalAndLogin() {
  const modal = document.getElementById('success-modal');
  modal.classList.remove('show');
  setTimeout(() => {
    modal.style.display = 'none';
    if (isRegisterMode) toggleRegisterMode();
    document.getElementById('password').value = '';
    const cp = document.getElementById('confirm-password'); if (cp) cp.value = '';
  }, 400);
}

document.getElementById('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('username').value;
  const password = document.getElementById('password').value;
  const email = document.getElementById('email').value;
  const confirmPass = document.getElementById('confirm-password').value;
  const djRequest = document.getElementById('dj-request');
  const errorMsg = document.getElementById('error-msg');
  if (isRegisterMode && password !== confirmPass) {
    errorMsg.innerText = 'Passwords do not match!';
    errorMsg.style.display = 'block'; return;
  }
  const endpoint = isRegisterMode ? '/register' : '/login';
  const payload = { username, password };
  if (isRegisterMode) {
    payload.email = email;
    payload.dj_request = djRequest ? djRequest.checked : false;
  }
  try {
    document.getElementById('submit-btn').innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Processing...';
    const res = await fetch(API_URL + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const data = await res.json();
    if (!res.ok) {
      errorMsg.innerText = data.error || 'Authentication failed.';
      errorMsg.style.display = 'block';
      document.getElementById('submit-btn').innerHTML = isRegisterMode ? '<i class="fa-solid fa-user-plus"></i> Create Account' : '<i class="fa-solid fa-right-to-bracket"></i> Initialise';
      return;
    }
    if (isRegisterMode) {
      const modal = document.getElementById('success-modal');
      modal.style.display = 'flex';
      setTimeout(() => modal.classList.add('show'), 10);
    } else {
      localStorage.setItem('dj_grey_token', data.token);
      localStorage.setItem('dj_grey_user', data.username);
      localStorage.setItem('dj_grey_role', data.role);
      localStorage.setItem('dj_grey_id', data.id);
      if (data.role === 'admin' || data.role === 'dj') window.location.href = '/admin.html';
      else window.location.href = '/';
    }
  } catch (_) {
    errorMsg.innerText = 'Server communication error.';
    errorMsg.style.display = 'block';
    document.getElementById('submit-btn').innerHTML = isRegisterMode ? '<i class="fa-solid fa-user-plus"></i> Create Account' : '<i class="fa-solid fa-right-to-bracket"></i> Initialise';
  }
});
