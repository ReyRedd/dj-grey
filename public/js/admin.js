// ---- ADMIN DASHBOARD MODULE ----
const API_URL = window.location.origin + '/api';
const token = localStorage.getItem('dj_grey_token');
const role = localStorage.getItem('dj_grey_role');

if (!token || (role !== 'admin' && role !== 'dj')) window.location.href = '/';

const getAuthHeaders = () => ({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + token });
function logout() { localStorage.clear(); window.location.href = '/login.html'; }

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.appendChild(document.createTextNode(str));
  return div.innerHTML;
}

function switchAdminTab(tabId) {
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.tab-link').forEach(l => l.classList.remove('active'));
  const target = document.getElementById(tabId); if (target) target.classList.add('active');
  const link = document.querySelector('.tab-link[onclick*="' + tabId + '"]'); if (link) link.classList.add('active');
  const title = document.getElementById('page-title');
  if (tabId === 'dashboard-tab') { if (title) title.innerText = 'Platform Intelligence'; if (role === 'admin') loadAdminData(); }
  if (tabId === 'subscriptions-tab') { if (title) title.innerText = 'Subscription Hub'; if (role === 'admin') loadSubscriptions(); }
  if (tabId === 'users-tab') { if (title) title.innerText = 'User Management'; if (role === 'admin') loadUsersTable(); }
  if (tabId === 'submissions') { if (title) title.innerText = 'Mix Queue'; loadSubmissionsQueue(); }
  if (tabId === 'livestream-control') { if (title) title.innerText = 'Live Studio'; setTimeout(initBroadcastStudio, 500); }
  if (tabId === 'pending-tab') { if (title) title.innerText = 'Pending Approvals'; if (role === 'admin') loadPendingUsers(); }
  if (tabId === 'dj-requests-tab') { if (title) title.innerText = 'DJ Role Requests'; if (role === 'admin') loadDJRequests(); }
  if (tabId === 'settings-tab') { if (title) title.innerText = 'Platform Settings'; if (role === 'admin') loadSettings(); }
}

let analyticsChart;

async function loadAdminData() {
  try {
    const analyticsRes = await fetch(API_URL + '/admin/analytics', { headers: getAuthHeaders() });
    const analytics = await analyticsRes.json();
    document.getElementById('total-mixes').innerText = analytics.totalMixes;
    document.getElementById('total-plays').innerText = analytics.totalPlays;
    document.getElementById('total-likes').innerText = analytics.totalLikes;
    document.getElementById('total-downloads').innerText = analytics.totalDownloads;

    const canvas = document.getElementById('analyticsChart');
    if (canvas && analytics.daily && analytics.daily.length > 0) {
      const ctx = canvas.getContext('2d');
      if (analyticsChart) analyticsChart.destroy();
      const labels = analytics.daily.map(d => {
        const dt = new Date(d.date);
        return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
      });
      analyticsChart = new Chart(ctx, {
        type: 'line',
        data: {
          labels: labels,
          datasets: [
            { label: 'Plays', data: analytics.daily.map(d => d.plays), borderColor: '#00a8ff', backgroundColor: 'rgba(0,168,255,0.1)', tension: 0.4, fill: true },
            { label: 'Likes', data: analytics.daily.map(d => d.likes), borderColor: '#ff4d4d', backgroundColor: 'rgba(255,77,77,0.1)', tension: 0.4, fill: true },
            { label: 'Downloads', data: analytics.daily.map(d => d.downloads), borderColor: '#00ff88', backgroundColor: 'rgba(0,255,136,0.1)', tension: 0.4, fill: true },
            { label: 'Comments', data: analytics.daily.map(d => d.comments), borderColor: '#bd00ff', backgroundColor: 'rgba(189,0,255,0.1)', tension: 0.4, fill: true },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { labels: { color: '#a0a0a0' } } },
          scales: { y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#a0a0a0' } }, x: { grid: { display: false }, ticks: { color: '#a0a0a0', maxRotation: 45 } } },
        },
      });
    }

    const res = await fetch(API_URL + '/mixes');
    const mixes = await res.json();
    const tbody = document.getElementById('admin-table-body');
    if (tbody) {
      tbody.innerHTML = mixes.map(mix => '<tr><td style="font-weight:bold;">' + escapeHtml(mix.title) + '</td><td><span style="color:#ff4d4d;"><i class="fa-solid fa-heart"></i> ' + (mix.likes_count || 0) + '</span></td><td><span style="color:var(--primary);"><i class="fa-solid fa-download"></i> ' + (mix.downloads_count || 0) + '</span></td><td><span class="sub-status-active">Live</span></td><td><button class="btn-action" style="background:var(--danger);padding:5px 10px;" onclick="deleteMix(' + mix.id + ')"><i class="fa-solid fa-trash"></i> Delete</button></td></tr>').join('');
      if (mixes.length === 0) tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">No mixes in catalogue.</td></tr>';
    }

    // Load pending counts
    loadBadgeCounts();
  } catch (e) { console.error(e); }
}

async function loadBadgeCounts() {
  try {
    const res = await fetch(API_URL + '/admin/users', { headers: getAuthHeaders() });
    const users = await res.json();
    const pendingCount = users.filter(u => u.status === 'verified' || u.status === 'pending').length;
    const djReqCount = users.filter(u => u.dj_request).length;
    const pb = document.getElementById('pending-badge');
    if (pb) { pb.innerText = pendingCount; pb.style.display = pendingCount > 0 ? 'inline' : 'none'; }
    const db = document.getElementById('dj-requests-badge');
    if (db) { db.innerText = djReqCount; db.style.display = djReqCount > 0 ? 'inline' : 'none'; }
  } catch (_) {}
}

async function deleteMix(id) {
  const r = await Swal.fire({ title: 'Erase Mix?', text: 'Permanently delete this mix?', icon: 'warning', showCancelButton: true, confirmButtonColor: 'var(--danger)', confirmButtonText: '<i class="fa-solid fa-trash"></i> Delete', background: 'var(--panel-bg)', color: 'var(--text-main)' });
  if (!r.isConfirmed) return;
  await fetch(API_URL + '/mixes/' + id, { method: 'DELETE', headers: getAuthHeaders() });
  loadAdminData();
}

// ---- USERS TABLE ----
async function loadUsersTable() {
  const tbody = document.getElementById('users-table-body'); if (!tbody) return;
  try {
    const res = await fetch(API_URL + '/admin/users', { headers: getAuthHeaders() });
    const users = await res.json();
    document.getElementById('user-count-badge').innerText = users.length + ' Members';
    tbody.innerHTML = users.map(u => {
      let statusBadge = u.status === 'approved' ? 'active' : (u.status === 'verified' ? 'expiring' : 'expired');
      let roleSelect = '<select onchange="changeUserRole(' + u.id + ', this.value)" style="background:rgba(0,0,0,0.3);color:#fff;border:1px solid var(--border-color);border-radius:4px;padding:4px;">' +
        ['user','dj','admin'].map(r => '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + r.toUpperCase() + '</option>').join('') + '</select>';
      return '<tr><td><strong>' + escapeHtml(u.username) + '</strong></td>' +
        '<td>' + escapeHtml(u.email) + '</td>' +
        '<td>' + (u.email_verified ? '<span style="color:var(--success);">✓</span>' : '<span style="color:var(--danger);">✗</span>') + '</td>' +
        '<td><span class="sub-status-' + statusBadge + '">' + (u.status === 'verified' ? 'Awaiting' : u.status) + '</span></td>' +
        '<td>' + roleSelect + '</td>' +
        '<td>' + (u.dj_request ? '<span style="color:var(--warning);">Pending</span>' : '—') + '</td>' +
        '<td><button class="btn-action" style="background:var(--danger);padding:4px 8px;font-size:0.8rem;" onclick="deleteUser(' + u.id + ',\'' + escapeHtml(u.username) + '\')"><i class="fa-solid fa-trash"></i></button></td></tr>';
    }).join('');
  } catch (e) { console.error(e); }
}

async function changeUserRole(id, newRole) {
  await fetch(API_URL + '/admin/users/' + id + '/role', { method: 'PUT', headers: getAuthHeaders(), body: JSON.stringify({ role: newRole }) });
  Swal.fire({ icon: 'success', title: 'Role Updated!', background: 'var(--panel-bg)', color: 'var(--text-main)', timer: 1500 });
}

async function deleteUser(id, username) {
  const r = await Swal.fire({ title: 'Remove ' + username + '?', icon: 'warning', showCancelButton: true, confirmButtonColor: 'var(--danger)', confirmButtonText: 'Remove', background: 'var(--panel-bg)', color: 'var(--text-main)' });
  if (!r.isConfirmed) return;
  await fetch(API_URL + '/admin/users/' + id, { method: 'DELETE', headers: getAuthHeaders() });
  loadUsersTable();
}

// ---- PENDING USERS ----
async function loadPendingUsers() {
  const tbody = document.getElementById('pending-table-body'); if (!tbody) return;
  try {
    const res = await fetch(API_URL + '/admin/users', { headers: getAuthHeaders() });
    const users = await res.json();
    const pending = users.filter(u => u.status === 'verified' || u.status === 'pending');
    if (pending.length === 0) { tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">No pending users.</td></tr>'; return; }
    tbody.innerHTML = pending.map(u => {
      const dateStr = new Date(u.created_at).toLocaleDateString('en-GB');
      return '<tr><td><strong>' + escapeHtml(u.username) + '</strong></td>' +
        '<td>' + escapeHtml(u.email) + '</td>' +
        '<td>' + (u.dj_request ? '<span style="color:var(--warning);"><i class="fa-solid fa-headphones"></i> Yes</span>' : '—') + '</td>' +
        '<td>' + dateStr + '</td>' +
        '<td><button class="btn-action" style="background:var(--success);color:#000;padding:5px 10px;margin-right:5px;" onclick="approveUser(' + u.id + ')"><i class="fa-solid fa-check"></i> Approve</button>' +
        '<button class="btn-action" style="background:var(--danger);padding:5px 10px;" onclick="rejectUser(' + u.id + ')"><i class="fa-solid fa-ban"></i> Reject</button></td></tr>';
    }).join('');
  } catch (e) { console.error(e); }
}

async function approveUser(id) {
  await fetch(API_URL + '/admin/users/' + id + '/approve', { method: 'PUT', headers: getAuthHeaders() });
  Swal.fire({ icon: 'success', title: 'User Approved!', background: 'var(--panel-bg)', color: 'var(--text-main)', timer: 1500 });
  loadPendingUsers(); loadBadgeCounts();
}

async function rejectUser(id) {
  await fetch(API_URL + '/admin/users/' + id + '/reject', { method: 'PUT', headers: getAuthHeaders() });
  loadPendingUsers(); loadBadgeCounts();
}

async function bulkApproveAll() {
  const res = await fetch(API_URL + '/admin/users/bulk-approve', { method: 'POST', headers: getAuthHeaders() });
  const data = await res.json();
  Swal.fire({ icon: 'success', title: data.count + ' users approved!', background: 'var(--panel-bg)', color: 'var(--text-main)', timer: 2000 });
  loadPendingUsers(); loadBadgeCounts();
}

// ---- DJ REQUESTS ----
async function loadDJRequests() {
  const tbody = document.getElementById('dj-requests-table-body'); if (!tbody) return;
  try {
    const res = await fetch(API_URL + '/admin/users', { headers: getAuthHeaders() });
    const users = await res.json();
    const djReqs = users.filter(u => u.dj_request);
    if (djReqs.length === 0) { tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">No pending DJ requests.</td></tr>'; return; }
    tbody.innerHTML = djReqs.map(u => {
      const dateStr = new Date(u.created_at).toLocaleDateString('en-GB');
      return '<tr><td><strong>' + escapeHtml(u.username) + '</strong></td>' +
        '<td>' + escapeHtml(u.email) + '</td>' +
        '<td>' + u.role.toUpperCase() + '</td>' +
        '<td>' + dateStr + '</td>' +
        '<td><button class="btn-action" style="background:var(--success);color:#000;padding:5px 10px;margin-right:5px;" onclick="approveDJRequest(' + u.id + ')"><i class="fa-solid fa-check"></i> Approve DJ</button>' +
        '<button class="btn-action" style="background:var(--danger);padding:5px 10px;" onclick="declineDJRequest(' + u.id + ')"><i class="fa-solid fa-ban"></i> Decline</button></td></tr>';
    }).join('');
  } catch (e) { console.error(e); }
}

async function approveDJRequest(id) {
  await fetch(API_URL + '/admin/users/' + id + '/approve-dj', { method: 'PUT', headers: getAuthHeaders() });
  Swal.fire({ icon: 'success', title: 'DJ Role Approved!', background: 'var(--panel-bg)', color: 'var(--text-main)', timer: 1500 });
  loadDJRequests(); loadBadgeCounts();
}

async function declineDJRequest(id) {
  await fetch(API_URL + '/admin/users/' + id + '/decline-dj', { method: 'PUT', headers: getAuthHeaders() });
  loadDJRequests(); loadBadgeCounts();
}

// ---- SUBSCRIPTIONS ----
async function loadSubscriptions() {
  const tbody = document.getElementById('subs-table-body'); if (!tbody) return;
  try {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--primary);"><i class="fa-solid fa-spinner fa-spin"></i> Syncing...</td></tr>';
    await fetch(API_URL + '/admin/subscriptions/engine', { method: 'POST', headers: getAuthHeaders() });
    const res = await fetch(API_URL + '/admin/subscriptions', { headers: getAuthHeaders() });
    const subs = await res.json();
    let active = 0, expiring = 0, expired = 0;
    if (!subs || subs.length === 0) { tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">No VIP subscriptions found.</td></tr>'; }
    else {
      tbody.innerHTML = subs.map(sub => {
        if (sub.sub_status === 'active') active++;
        if (sub.sub_status === 'expiring') expiring++;
        if (sub.sub_status === 'expired') expired++;
        const dateStr = sub.sub_end_date ? new Date(sub.sub_end_date).toLocaleDateString('en-GB') : 'N/A';
        return '<tr><td><strong>' + escapeHtml(sub.username) + '</strong></td><td>' + escapeHtml(sub.email) + '</td><td><span class="sub-status-' + sub.sub_status + '">' + sub.sub_status.toUpperCase() + '</span></td><td>' + dateStr + '</td><td><button class="btn-action" style="padding:5px 10px;" onclick="manageSubscription(' + sub.id + ',\'' + escapeHtml(sub.username) + '\')"><i class="fa-solid fa-gear"></i> Manage</button></td></tr>';
      }).join('');
    }
    const sa = document.getElementById('sub-active'); if (sa) sa.innerText = active;
    const se = document.getElementById('sub-expiring'); if (se) se.innerText = expiring;
    const sx = document.getElementById('sub-expired'); if (sx) sx.innerText = expired;
  } catch (_) { tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--danger);">Failed to load.</td></tr>'; }
}

async function manageSubscription(userId, username) {
  const r = await Swal.fire({ title: 'Manage VIP: ' + username, showCancelButton: true, showDenyButton: true, confirmButtonText: '<i class="fa-solid fa-plus"></i> Extend +30 Days', denyButtonText: '<i class="fa-solid fa-ban"></i> Revoke', background: 'var(--panel-bg)', color: 'var(--text-main)' });
  if (r.isConfirmed) { await fetch(API_URL + '/admin/users/' + userId + '/extend-sub', { method: 'POST', headers: getAuthHeaders() }); Swal.fire({ icon: 'success', title: 'Extended!', background: 'var(--panel-bg)', color: 'var(--text-main)' }); loadSubscriptions(); }
  else if (r.isDenied) { await fetch(API_URL + '/admin/users/' + userId + '/revoke-sub', { method: 'POST', headers: getAuthHeaders() }); loadSubscriptions(); }
}

// ---- MIX QUEUE ----
async function loadSubmissionsQueue() {
  const tbody = document.getElementById('submissions-table-body'); if (!tbody) return;
  try {
    // Load fee info
    const feeRes = await fetch(API_URL + '/settings/fee');
    const feeData = await feeRes.json();
    const feeDisp = document.getElementById('queue-fee-display'); if (feeDisp) feeDisp.innerText = parseFloat(feeData.posting_fee_usd || 0.50).toFixed(2);
    const testBadge = document.getElementById('queue-test-badge'); if (testBadge) testBadge.style.display = feeData.test_mode ? 'inline' : 'none';

    const res = await fetch(API_URL + '/admin/submissions', { headers: getAuthHeaders() });
    const data = await res.json();
    if (!data || data.length === 0) { tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">No submissions.</td></tr>'; return; }
    tbody.innerHTML = data.map(s => {
      let feeBadge = '', actionHtml = '';
      if (s.status === 'awaiting_payment') { feeBadge = '<span class="sub-status-expired">Unpaid</span>'; actionHtml = '<button class="btn-action" style="background:var(--danger);padding:5px 10px;" onclick="deleteSubmission(' + s.id + ')"><i class="fa-solid fa-trash"></i></button>'; }
      else if (s.status === 'paid') { feeBadge = '<span class="sub-status-active">Paid ✓</span>'; actionHtml = '<button class="btn-action" style="padding:5px 10px;margin-right:5px;" onclick="approveSubmission(' + s.id + ')"><i class="fa-solid fa-check"></i> Approve</button><button class="btn-action" style="background:var(--warning);color:#000;padding:5px 10px;margin-right:5px;" onclick="rejectSubmission(' + s.id + ')"><i class="fa-solid fa-ban"></i></button><button class="btn-action" style="background:var(--danger);padding:5px 10px;" onclick="deleteSubmission(' + s.id + ')"><i class="fa-solid fa-trash"></i></button>'; }
      else if (s.status === 'approved') { feeBadge = '<span class="sub-status-active">Published</span>'; actionHtml = '<button class="btn-action" style="background:var(--danger);padding:5px 10px;" onclick="deleteSubmission(' + s.id + ')"><i class="fa-solid fa-trash"></i></button>'; }
      else if (s.status === 'rejected') { feeBadge = '<span class="sub-status-expired">Rejected</span>'; actionHtml = '<button class="btn-action" style="background:var(--danger);padding:5px 10px;" onclick="deleteSubmission(' + s.id + ')"><i class="fa-solid fa-trash"></i></button>'; }
      else { feeBadge = '<span class="sub-status-expired">' + escapeHtml(s.status) + '</span>'; actionHtml = ''; }
      return '<tr><td><strong>' + escapeHtml(s.dj_name || 'Unknown') + '</strong></td><td>' + escapeHtml(s.title) + '</td><td>' + feeBadge + '</td><td>' + (s.audio_url ? '<a href="' + escapeHtml(s.audio_url) + '" target="_blank" style="color:var(--primary);">Listen</a>' : '—') + '</td><td>' + actionHtml + '</td></tr>';
    }).join('');
  } catch (_) { tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--danger);">Error loading.</td></tr>'; }
}

async function approveSubmission(id) {
  try {
    const res = await fetch(API_URL + '/admin/submissions/' + id + '/approve', { method: 'POST', headers: getAuthHeaders() });
    if (res.ok) { Swal.fire({ icon: 'success', title: 'Published!', background: 'var(--panel-bg)', color: 'var(--text-main)' }); loadSubmissionsQueue(); }
    else { const d = await res.json(); Swal.fire({ icon: 'error', title: d.error || 'Failed', background: 'var(--panel-bg)', color: 'var(--text-main)' }); }
  } catch (_) {}
}

async function rejectSubmission(id) {
  await fetch(API_URL + '/admin/submissions/' + id + '/reject', { method: 'POST', headers: getAuthHeaders() });
  loadSubmissionsQueue();
}

async function deleteSubmission(id) {
  const r = await Swal.fire({ title: 'Delete Record?', icon: 'warning', showCancelButton: true, confirmButtonColor: 'var(--danger)', background: 'var(--panel-bg)', color: 'var(--text-main)' });
  if (!r.isConfirmed) return;
  await fetch(API_URL + '/admin/submissions/' + id, { method: 'DELETE', headers: getAuthHeaders() });
  loadSubmissionsQueue();
}

// ---- SETTINGS ----
async function loadSettings() {
  try {
    const res = await fetch(API_URL + '/admin/settings', { headers: getAuthHeaders() });
    const settings = await res.json();
    const feeInput = document.getElementById('settings-posting-fee');
    if (feeInput) feeInput.value = settings.posting_fee_usd || '0.50';
    const testDisplay = document.getElementById('settings-test-mode-display');
    if (testDisplay) {
      const isTest = settings.flw_test_mode === 'true';
      testDisplay.innerHTML = '<i class="fa-solid fa-' + (isTest ? 'flask' : 'credit-card') + '" style="color:var(--' + (isTest ? 'warning' : 'success') + ');font-size:1.2rem;"></i><span style="color:var(--' + (isTest ? 'warning' : 'success') + ');">' + (isTest ? 'Test Mode — no real charges' : 'Live Mode — real payments active') + '</span>';
      testDisplay.style.borderColor = isTest ? 'rgba(245,166,35,0.3)' : 'rgba(0,255,136,0.3)';
      testDisplay.style.background = isTest ? 'rgba(245,166,35,0.1)' : 'rgba(0,255,136,0.1)';
    }
  } catch (_) {}
}

async function savePostingFee() {
  const val = document.getElementById('settings-posting-fee')?.value;
  if (val === undefined || val === '') return;
  await fetch(API_URL + '/admin/settings', { method: 'PUT', headers: getAuthHeaders(), body: JSON.stringify({ posting_fee_usd: val }) });
  Swal.fire({ icon: 'success', title: 'Fee Updated!', background: 'var(--panel-bg)', color: 'var(--text-main)', timer: 1500 });
}

// ---- LIVESTREAM STUDIO ----
const socket = (typeof io !== 'undefined') ? io(window.location.origin) : null;
let localStream = null;
let screenStream = null;
let adminChatInterval = null;
const peerConnections = {};
let rtcConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

// Fetch RTC config
fetch(API_URL + '/rtc-config').then(r => r.json()).then(c => { rtcConfig = c; }).catch(() => {});

async function initBroadcastStudio() {
  const videoEl = document.getElementById('dj-broadcast-video');
  if (!videoEl) return false;
  try {
    if (!localStream) localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    videoEl.srcObject = localStream;
    return true;
  } catch (err) {
    Swal.fire({ icon: 'error', title: 'Camera/Mic Blocked', text: 'Allow camera and microphone access in your browser.', background: 'var(--panel-bg)', color: '#fff' });
    return false;
  }
}

async function startNativeBroadcast() {
  const title = document.getElementById('stream-title-input')?.value || 'DJ GREY LIVE SESSION';
  if (!localStream) { const ok = await initBroadcastStudio(); if (!ok) return; }
  const res = await fetch(API_URL + '/admin/livestream', { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ title, is_active: true }) });
  const data = await res.json();
  if (data.success) {
    if (socket) socket.emit('broadcaster', { token });
    const chatSidebar = document.getElementById('admin-chat-sidebar');
    if (chatSidebar) chatSidebar.style.display = 'flex';
    fetchAdminChat();
    if (adminChatInterval) clearInterval(adminChatInterval);
    adminChatInterval = setInterval(fetchAdminChat, 3000);
    Swal.fire({ icon: 'success', title: 'You Are LIVE!', background: 'var(--panel-bg)', color: '#fff', timer: 2000 });
  }
}

async function toggleScreenShare() {
  if (screenStream) {
    // Switch back to camera
    screenStream.getTracks().forEach(t => t.stop());
    screenStream = null;
    if (localStream) {
      const videoTrack = localStream.getVideoTracks()[0];
      Object.values(peerConnections).forEach(pc => {
        const sender = pc.getSenders().find(s => s.track?.kind === 'video');
        if (sender && videoTrack) sender.replaceTrack(videoTrack);
      });
      const videoEl = document.getElementById('dj-broadcast-video');
      if (videoEl) videoEl.srcObject = localStream;
    }
    document.getElementById('screen-share-btn').innerHTML = '<i class="fa-solid fa-display"></i> Share Screen';
    return;
  }
  try {
    screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
    const screenTrack = screenStream.getVideoTracks()[0];
    Object.values(peerConnections).forEach(pc => {
      const sender = pc.getSenders().find(s => s.track?.kind === 'video');
      if (sender) sender.replaceTrack(screenTrack);
    });
    const videoEl = document.getElementById('dj-broadcast-video');
    if (videoEl) videoEl.srcObject = new MediaStream([screenTrack, ...(localStream ? localStream.getAudioTracks() : [])]);
    screenTrack.onended = () => toggleScreenShare();
    document.getElementById('screen-share-btn').innerHTML = '<i class="fa-solid fa-camera"></i> Camera';
  } catch (_) {}
}

async function stopNativeBroadcast() {
  if (localStream) { localStream.getTracks().forEach(t => t.stop()); localStream = null; }
  if (screenStream) { screenStream.getTracks().forEach(t => t.stop()); screenStream = null; }
  const videoEl = document.getElementById('dj-broadcast-video');
  if (videoEl) videoEl.srcObject = null;
  await fetch(API_URL + '/admin/livestream', { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ is_active: false }) });
  const chatSidebar = document.getElementById('admin-chat-sidebar');
  if (chatSidebar) chatSidebar.style.display = 'none';
  if (adminChatInterval) clearInterval(adminChatInterval);
  Swal.fire({ icon: 'info', title: 'Broadcast Ended', background: 'var(--panel-bg)', color: '#fff' });
}

async function fetchAdminChat() {
  const box = document.getElementById('admin-chat-messages'); if (!box) return;
  try {
    const res = await fetch(API_URL + '/livestream/chat');
    const messages = await res.json();
    if (messages.length > 0) {
      box.innerHTML = messages.map(m => '<div style="font-size:0.85rem;line-height:1.3;background:rgba(0,0,0,0.2);padding:8px;border-radius:6px;"><span style="font-weight:bold;color:var(--primary);">' + escapeHtml(m.username) + ':</span> <span style="color:var(--text-main);">' + escapeHtml(m.message) + '</span></div>').join('');
      box.scrollTop = box.scrollHeight;
    }
  } catch (_) {}
}

async function sendAdminChatMessage() {
  const input = document.getElementById('admin-chat-input');
  const msg = input?.value?.trim(); if (!msg) return;
  await fetch(API_URL + '/livestream/chat', { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ message: msg }) });
  input.value = ''; fetchAdminChat();
}

if (socket) {
  socket.on('watcher', (id) => {
    const pc = new RTCPeerConnection(rtcConfig);
    peerConnections[id] = pc;
    const stream = screenStream || localStream;
    if (stream) stream.getTracks().forEach(t => pc.addTrack(t, stream));
    pc.onicecandidate = (e) => { if (e.candidate) socket.emit('candidate', id, e.candidate); };
    pc.createOffer().then(sdp => pc.setLocalDescription(sdp)).then(() => socket.emit('offer', id, pc.localDescription));
  });
  socket.on('answer', (id, desc) => { if (peerConnections[id]) peerConnections[id].setRemoteDescription(desc); });
  socket.on('candidate', (id, c) => { if (peerConnections[id]) peerConnections[id].addIceCandidate(new RTCIceCandidate(c)); });
  socket.on('disconnectPeer', (id) => { if (peerConnections[id]) { peerConnections[id].close(); delete peerConnections[id]; } });
  socket.on('viewer-count', (count) => { const el = document.getElementById('admin-viewer-count'); if (el) el.innerText = count; });
}

function toggleTheme() {
  const html = document.documentElement;
  const icon = document.querySelector('#theme-toggle i');
  if (html.getAttribute('data-theme') === 'light') { html.setAttribute('data-theme', 'dark'); if (icon) { icon.classList.remove('fa-moon'); icon.classList.add('fa-sun'); } }
  else { html.setAttribute('data-theme', 'light'); if (icon) { icon.classList.remove('fa-sun'); icon.classList.add('fa-moon'); } }
}

// Global bindings
window.switchAdminTab = switchAdminTab;
window.startNativeBroadcast = startNativeBroadcast;
window.stopNativeBroadcast = stopNativeBroadcast;
window.toggleScreenShare = toggleScreenShare;
window.sendAdminChatMessage = sendAdminChatMessage;
window.approveSubmission = approveSubmission;
window.rejectSubmission = rejectSubmission;
window.deleteSubmission = deleteSubmission;
window.deleteMix = deleteMix;
window.manageSubscription = manageSubscription;
window.approveUser = approveUser;
window.rejectUser = rejectUser;
window.changeUserRole = changeUserRole;
window.deleteUser = deleteUser;
window.bulkApproveAll = bulkApproveAll;
window.approveDJRequest = approveDJRequest;
window.declineDJRequest = declineDJRequest;
window.savePostingFee = savePostingFee;
window.toggleTheme = toggleTheme;
window.logout = logout;

document.addEventListener('DOMContentLoaded', () => {
  const dateDisplay = document.getElementById('date-display');
  if (dateDisplay) dateDisplay.innerText = new Date().toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const adminMenuBtn = document.getElementById('admin-menu-toggle');
  const sidebar = document.getElementById('sidebar');
  if (adminMenuBtn && sidebar) {
    adminMenuBtn.addEventListener('click', (e) => { e.stopPropagation(); if (window.innerWidth <= 768) sidebar.classList.toggle('open'); else sidebar.classList.toggle('collapsed'); });
  }
  document.addEventListener('click', (e) => {
    if (window.innerWidth <= 768 && sidebar && sidebar.classList.contains('open')) {
      if (!sidebar.contains(e.target) && adminMenuBtn && !adminMenuBtn.contains(e.target)) sidebar.classList.remove('open');
    }
  });

  // Check upload result
  const params = new URLSearchParams(window.location.search);
  if (params.get('upload') === 'success') Swal.fire({ icon: 'success', title: 'Payment Received!', text: 'Your mix is in the review queue.', background: 'var(--panel-bg)', color: '#fff' });
  if (params.get('upload') === 'failed') Swal.fire({ icon: 'error', title: 'Payment Failed', text: 'Please try again.', background: 'var(--panel-bg)', color: '#fff' });

  // Role-based tab
  if (role === 'dj') switchAdminTab('livestream-control');
  else switchAdminTab('dashboard-tab');
});
