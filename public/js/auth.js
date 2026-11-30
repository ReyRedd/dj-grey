// ---- AUTH UI MODULE ----
window.DJ_API_URL = window.location.origin + '/api';
window.DJ_DEFAULT_ARTWORK = 'https://placehold.co/300x300/1a1a20/00a8ff?text=DJ+Grey';

const token = localStorage.getItem('dj_grey_token');
const username = localStorage.getItem('dj_grey_user');
const role = localStorage.getItem('dj_grey_role');
const authSection = document.getElementById('auth-section');

const getAuthHeaders = () => ({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + token });

if (authSection) {
  if (token && username) {
    const adminButton = (role === 'admin' || role === 'dj')
      ? '<a href="/admin.html" class="auth-btn" style="background:var(--primary);color:#fff;border-color:var(--primary);"><i class="fa-solid fa-chart-pie"></i> Dashboard</a>'
      : '';
    // DJ request button for regular users
    const djRequestBtn = (role === 'user')
      ? '<button class="auth-btn" onclick="requestDJRole()" title="Request DJ privileges"><i class="fa-solid fa-headphones"></i> Request DJ</button>'
      : '';
    authSection.innerHTML = '<span class="user-greeting">Welcome, ' + username + '</span>' + adminButton + djRequestBtn + '<a href="/password.html?mode=change" class="auth-btn">Change password</a><button class="auth-btn" onclick="logout()">Logout</button>';
  } else {
    authSection.innerHTML = '<a href="/login.html" class="auth-btn">Login / Register</a>';
  }
}

function logout() { localStorage.clear(); window.location.reload(); }

async function requestDJRole() {
  if (!token) return;
  try {
    const res = await fetch(window.DJ_API_URL + '/auth/request-dj', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }
    });
    const data = await res.json();
    if (typeof Swal !== 'undefined') {
      Swal.fire({ icon: res.ok ? 'success' : 'info', title: res.ok ? 'Request Submitted!' : 'Note', text: data.message || data.error, background: 'var(--panel-bg)', color: '#fff' });
    } else { alert(data.message || data.error); }
  } catch (_) { alert('Failed to submit request.'); }
}

// Theme
const themeToggleBtn = document.getElementById('theme-toggle');
const currentTheme = localStorage.getItem('theme') || 'dark';
document.documentElement.setAttribute('data-theme', currentTheme);
updateThemeIcon(currentTheme);

if (themeToggleBtn) {
  themeToggleBtn.addEventListener('click', () => {
    const theme = document.documentElement.getAttribute('data-theme');
    const newTheme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', newTheme);
    localStorage.setItem('theme', newTheme);
    updateThemeIcon(newTheme);
  });
}

function updateThemeIcon(theme) {
  if (themeToggleBtn) themeToggleBtn.innerHTML = theme === 'dark' ? '<i class="fa-solid fa-sun"></i>' : '<i class="fa-solid fa-moon"></i>';
}

window.requestDJRole = requestDJRole;
