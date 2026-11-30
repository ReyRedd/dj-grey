// ---- MAIN APP MODULE ----
window.djCatalog = [];
window.djCurrentTab = 'home';

async function loadMixes() {
  const grid = document.getElementById('mixes-grid');
  if (!grid) return;
  try {
    const res = await fetch(window.DJ_API_URL + '/mixes');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const mixes = await res.json();
    renderGrid(Array.isArray(mixes) ? mixes : []);
  } catch (_) {
    grid.innerHTML = '<p style="color:#ff4d4d;text-align:center;"><i class="fa-solid fa-triangle-exclamation"></i> Network Error.</p>';
  }
}

function renderGrid(mixes) {
  const grid = document.getElementById('mixes-grid');
  if (!grid) return;
  window.djCatalog = mixes || [];
  grid.innerHTML = '';
  if (!mixes || mixes.length === 0) { grid.innerHTML = '<p style="color:var(--text-muted);padding:20px;">No mixes found.</p>'; return; }
  mixes.forEach((mix, index) => {
    const art = escapeHtml(mix.artwork_url || window.DJ_DEFAULT_ARTWORK);
    const djName = mix.dj_username ? '<a href="/channel.html?u=' + encodeURIComponent(mix.dj_username) + '" style="color:inherit;">' + escapeHtml(mix.dj_username) + '</a>' : 'DJ Grey';
    grid.innerHTML += '<div class="card">'
      + '<a href="/watch.html?id=' + mix.id + '" class="card-media"><img src="' + art + '" class="card-img" alt="Artwork" onerror="this.src=\'' + window.DJ_DEFAULT_ARTWORK + '\'">'
      + '<span class="card-duration" id="dur-' + mix.id + '"' + (mix.duration_seconds > 0 ? '' : ' style="display:none;"') + '>' + window.formatDuration(mix.duration_seconds) + '</span></a>'
      + '<div class="card-content">'
      + '<h3 class="card-title"><a href="/watch.html?id=' + mix.id + '" style="color:inherit;text-decoration:none;">' + escapeHtml(mix.title) + '</a></h3>'
      + '<p style="font-size:0.8rem;color:var(--text-muted);margin:0 0 10px;"><i class="fa-solid fa-user"></i> ' + djName + '</p>'
      + '<div class="card-actions">'
      + '<div style="display:flex;gap:6px;"><button class="btn-play" onclick="window.playMix(' + index + ')"><i class="fa-solid fa-play"></i> PLAY</button>'
      + '<button class="btn-queue" title="Add to queue" onclick="window.addToQueue(' + mix.id + ')"><i class="fa-solid fa-list-ul"></i></button></div>'
      + '<div class="stats">'
      + '<span onclick="window.likeMix(' + mix.id + ',this)" title="Like"><i class="fa-solid fa-heart"></i> ' + (mix.likes_count || 0) + '</span>'
      + '<span onclick="window.downloadMix(' + mix.id + ',this)" title="Download"><i class="fa-solid fa-download"></i> ' + (mix.downloads_count || 0) + '</span>'
      + '<span style="cursor:default;color:var(--text-muted);" title="Plays"><i class="fa-solid fa-headphones"></i> ' + (mix.plays_count || 0) + '</span>'
      + '</div></div>'
      + '<div style="margin-top:15px;border-top:1px solid var(--border-color);padding-top:15px;">'
      + '<button class="comments-toggle-btn" onclick="openCommentsSidebar(' + mix.id + ',\'' + escapeHtml(mix.title).replace(/'/g, "\\'") + '\')"><i class="fa-solid fa-comments"></i> View Comments</button>'
      + '</div></div></div>';
  });
}

function switchTab(tab) {
  window.djCurrentTab = tab;
  const titleEl = document.getElementById('page-section-title');
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.remove('active');
    if (el.getAttribute('onclick') && el.getAttribute('onclick').includes(tab)) el.classList.add('active');
  });
  if (tab === 'home') { if (titleEl) titleEl.innerText = 'LATEST DROPS'; loadMixes(); }
  else if (tab === 'trending') { if (titleEl) titleEl.innerText = 'TRENDING DROPS'; const sorted = [...window.djCatalog].sort((a, b) => ((b.likes_count || 0) + (b.downloads_count || 0)) - ((a.likes_count || 0) + (a.downloads_count || 0))); renderGrid(sorted); }
  else if (tab === 'liked') { if (titleEl) titleEl.innerText = 'LIKED MIXES'; loadLikedMixes(); }
  else if (tab === 'history') { if (titleEl) titleEl.innerText = 'LISTEN HISTORY'; loadHistory(); }
  else if (tab === 'hearthis') { if (titleEl) titleEl.innerText = "DJ GREY'S HEARTHIS HUB"; fetchHearthisMixes(); }
  else if (tab === 'spotify') { if (titleEl) titleEl.innerText = "DJ GREY'S SPOTIFY HUB"; loadSpotifyHub(); }
  else if (tab === 'livestream') { if (titleEl) titleEl.innerText = 'LIVE STREAM & CHAT'; checkLiveStream(); }
  if (window.innerWidth <= 768) { const nav = document.getElementById('left-nav'); if (nav) nav.classList.remove('open'); }
}

// ---- LIKED / HISTORY ----
async function loadLikedMixes() {
  const grid = document.getElementById('mixes-grid');
  if (!grid) return;
  const t = localStorage.getItem('dj_grey_token');
  if (!t) { grid.innerHTML = '<p style="color:var(--text-muted);padding:20px;">Log in to see your liked mixes.</p>'; return; }
  grid.innerHTML = '<p style="color:var(--primary);"><i class="fa-solid fa-spinner fa-spin"></i> Loading...</p>';
  try {
    const res = await fetch(window.DJ_API_URL + '/me/liked', { headers: { Authorization: 'Bearer ' + t } });
    if (!res.ok) throw new Error();
    const mixes = await res.json();
    renderGrid(mixes);
  } catch (_) { grid.innerHTML = '<p style="color:var(--text-muted);padding:20px;">Could not load liked mixes.</p>'; }
}

async function loadHistory() {
  const grid = document.getElementById('mixes-grid');
  if (!grid) return;
  const t = localStorage.getItem('dj_grey_token');
  if (!t) { grid.innerHTML = '<p style="color:var(--text-muted);padding:20px;">Log in to see your listening history.</p>'; return; }
  grid.innerHTML = '<p style="color:var(--primary);"><i class="fa-solid fa-spinner fa-spin"></i> Loading...</p>';
  try {
    const res = await fetch(window.DJ_API_URL + '/me/history', { headers: { Authorization: 'Bearer ' + t } });
    if (!res.ok) throw new Error();
    const mixes = await res.json();
    renderGrid(mixes);
  } catch (_) { grid.innerHTML = '<p style="color:var(--text-muted);padding:20px;">Could not load history.</p>'; }
}

// ---- EXTERNAL HUBS ----
async function fetchHearthisMixes() {
  const grid = document.getElementById('mixes-grid');
  if (!grid) return;
  grid.innerHTML = '<p style="font-size:1.1rem;color:var(--primary);"><i class="fa-solid fa-spinner fa-spin"></i> Syncing with Hearthis.at...</p>';
  try {
    const res = await fetch(window.DJ_API_URL + '/hearthis/sync/george-grey');
    const data = await res.json();
    if (data.success && data.mixes.length > 0) renderGrid(data.mixes);
    else grid.innerHTML = '<p style="color:var(--text-muted);">No public mixes found.</p>';
  } catch (_) { grid.innerHTML = '<p style="color:#ff4d4d;">Hearthis connection failed.</p>'; }
}

async function loadSpotifyHub() {
  const grid = document.getElementById('mixes-grid');
  if (!grid) return;
  grid.textContent = 'Loading Spotify…';
  try {
    const res = await fetch(window.DJ_API_URL + '/spotify/sync');
    const data = await res.json();
    grid.replaceChildren();
    const panel = document.createElement('section');
    panel.style.cssText = 'grid-column:1/-1;width:100%;max-width:900px;margin:0 auto;color:var(--text-color,#fff)';
    const note = document.createElement('p');
    note.textContent = data.error || data.message || 'Spotify playback depends on Spotify availability, your browser and account. Use Open in Spotify if embedded playback is unavailable.';
    panel.append(note);
    if (data.configured && data.embed_url) {
      const frame = document.createElement('iframe');
      frame.src = data.embed_url; frame.title = 'DJ Grey Spotify player'; frame.width = '100%'; frame.height = '400';
      frame.style.cssText = 'border:0;border-radius:12px';
      frame.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
      panel.append(frame);
      const link = document.createElement('a'); link.href = data.url; link.textContent = 'Open in Spotify';
      link.target = '_blank'; link.rel = 'noopener noreferrer'; link.style.color = 'var(--primary)'; panel.append(link);
    }
    if (localStorage.getItem('dj_grey_role') === 'admin') {
      const form = document.createElement('form'); form.style.marginTop = '24px';
      const label = document.createElement('label'); label.textContent = 'DJ Grey public Spotify content link';
      const input = document.createElement('input'); input.type = 'url'; input.required = true; input.value = data.url || '';
      input.placeholder = 'Paste Spotify → Share → Copy link'; input.style.cssText = 'display:block;box-sizing:border-box;width:100%;padding:12px;margin:10px 0;background:#1a1a20;color:white;border:1px solid #777;border-radius:8px';
      label.append(input);
      const button = document.createElement('button'); button.type = 'submit'; button.className = 'auth-btn'; button.textContent = 'Save Spotify link';
      const status = document.createElement('p'); status.setAttribute('role', 'status');
      form.append(label, button, status); panel.append(form);
      form.addEventListener('submit', async e => {
        e.preventDefault(); button.disabled = true;
        try {
          const response = await fetch(window.DJ_API_URL + '/settings/spotify', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + localStorage.getItem('dj_grey_token') }, body: JSON.stringify({ url: input.value.trim() }) });
          const saved = await response.json();
          if (!response.ok) throw new Error(saved.error || 'Unable to save.');
          await loadSpotifyHub();
        } catch (error) { console.error('Spotify settings failed', error); status.textContent = error.message; }
        finally { button.disabled = false; }
      });
    }
    grid.append(panel);
  } catch (error) { console.error('Spotify hub failed', error); grid.textContent = 'Spotify settings could not be loaded. Please try again.'; }
}

// ---- LIVESTREAM WATCHER ----
const socket = (typeof io !== 'undefined') ? io(window.location.origin) : null;
let peerConnection;
let chatInterval = null;
let rtcConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

// Fetch RTC config
fetch(window.DJ_API_URL + '/rtc-config').then(r => r.json()).then(c => { rtcConfig = c; }).catch(() => {});

async function checkLiveStream() {
  const container = document.getElementById('mixes-grid');
  if (!container) return;
  try {
    const res = await fetch(window.DJ_API_URL + '/livestream/active');
    const data = await res.json();
    if (data.active) {
      const liveAlert = document.getElementById('live-alert');
      if (liveAlert) liveAlert.style.display = 'flex';
      const badge = document.getElementById('live-badge-nav');
      if (badge) badge.style.display = 'inline';
      container.innerHTML = '<div class="live-panel" style="grid-column:1/-1;background:var(--panel-bg);border-radius:12px;padding:20px;width:100%;box-sizing:border-box;">'
        + '<h3 style="margin-top:0;color:#ff4d4d;"><i class="fa-solid fa-circle-dot"></i> LIVE NOW: ' + escapeHtml(data.stream ? data.stream.title : 'DJ GREY SESSION') + '</h3>'
        + '<div class="live-layout" style="display:grid;grid-template-columns:minmax(0,2fr) minmax(260px,1fr);gap:20px;margin-top:15px;">'
        + '<div style="position:relative;background:#000;border-radius:8px;overflow:hidden;height:400px;"><video id="remote-video" autoplay playsinline controls style="width:100%;height:100%;object-fit:cover;"></video><div id="floating-reactions" style="position:absolute;bottom:0;right:0;width:100%;height:100%;pointer-events:none;overflow:hidden;"></div><div style="position:absolute;top:15px;left:15px;display:flex;gap:10px;"><span style="background:rgba(0,0,0,0.6);padding:4px 10px;border-radius:12px;font-size:0.85rem;"><i class="fa-solid fa-eye"></i> <span id="viewer-count">0</span></span><span style="background:rgba(0,0,0,0.6);padding:4px 10px;border-radius:12px;font-size:0.85rem;color:#ff4d4d;"><i class="fa-solid fa-heart"></i> <span id="stream-likes">' + (data.stream?.like_count || 0) + '</span></span></div></div>'
        + '<div style="display:flex;flex-direction:column;height:400px;background:rgba(0,0,0,0.3);padding:15px;border-radius:8px;"><h4 style="margin-top:0;border-bottom:1px solid rgba(255,255,255,0.1);padding-bottom:10px;"><i class="fa-solid fa-comments"></i> Live Chat</h4><div id="chat-messages" style="flex:1;overflow-y:auto;margin-bottom:10px;font-size:0.9rem;display:flex;flex-direction:column;gap:8px;"></div>'
        + '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px;">'
        + '<button onclick="sendLiveLike()" style="background:rgba(255,77,77,0.2);border:1px solid rgba(255,77,77,0.4);border-radius:12px;padding:4px 12px;cursor:pointer;font-size:1rem;color:#ff4d4d;"><i class="fa-solid fa-heart"></i> Like</button>'
        + '<button onclick="sendReaction(\'\ud83d\udd25\')" style="background:transparent;border:1px solid var(--border-color);border-radius:12px;padding:4px 10px;cursor:pointer;font-size:1.1rem;">\ud83d\udd25</button>'
        + '<button onclick="sendReaction(\'\u2764\ufe0f\')" style="background:transparent;border:1px solid var(--border-color);border-radius:12px;padding:4px 10px;cursor:pointer;font-size:1.1rem;">\u2764\ufe0f</button>'
        + '<button onclick="sendReaction(\'\ud83d\udc4f\')" style="background:transparent;border:1px solid var(--border-color);border-radius:12px;padding:4px 10px;cursor:pointer;font-size:1.1rem;">\ud83d\udc4f</button>'
        + '<button onclick="sendReaction(\'\ud83d\ude0d\')" style="background:transparent;border:1px solid var(--border-color);border-radius:12px;padding:4px 10px;cursor:pointer;font-size:1.1rem;">\ud83d\ude0d</button>'
        + '<button onclick="sendReaction(\'\ud83d\udcaf\')" style="background:transparent;border:1px solid var(--border-color);border-radius:12px;padding:4px 10px;cursor:pointer;font-size:1.1rem;">\ud83d\udcaf</button>'
        + '</div>'
        + '<div style="display:flex;gap:8px;"><input type="text" id="chat-input" placeholder="Say something..." style="flex:1;padding:10px;border-radius:6px;border:1px solid rgba(255,255,255,0.1);background:rgba(0,0,0,0.5);color:#fff;outline:none;box-sizing:border-box;"><button onclick="window.sendChatMessage()" style="padding:0 15px;background:var(--primary);border:none;border-radius:6px;color:#fff;cursor:pointer;font-weight:bold;"><i class="fa-solid fa-paper-plane"></i></button></div></div></div></div>';
      initWebRTCWatcher();
      loadLiveChat();
      if (chatInterval) clearInterval(chatInterval);
      chatInterval = setInterval(loadLiveChat, 3000);
    } else {
      container.innerHTML = '<div style="text-align:center;padding:60px 20px;width:100%;"><i class="fa-solid fa-tower-broadcast" style="font-size:3rem;color:var(--text-muted);margin-bottom:15px;"></i><h3>No Active Livestream</h3><p style="color:var(--text-muted);">DJ Grey is offline. Check back later!</p></div>';
      if (chatInterval) clearInterval(chatInterval);
    }
  } catch (e) { console.error(e); }
}

function initWebRTCWatcher() {
  if (!socket) return;
  socket.emit('watcher');
  socket.on('offer', (id, description) => {
    peerConnection = new RTCPeerConnection(rtcConfig);
    peerConnection.setRemoteDescription(description).then(() => peerConnection.createAnswer()).then(sdp => peerConnection.setLocalDescription(sdp)).then(() => socket.emit('answer', id, peerConnection.localDescription));
    peerConnection.ontrack = event => { const v = document.getElementById('remote-video'); if (v) v.srcObject = event.streams[0]; };
    peerConnection.onicecandidate = event => { if (event.candidate) socket.emit('candidate', id, event.candidate); };
  });
  socket.on('candidate', (id, candidate) => { if (peerConnection) peerConnection.addIceCandidate(new RTCIceCandidate(candidate)); });
  socket.on('broadcaster', () => { if (window.djCurrentTab === 'livestream') checkLiveStream(); });
  socket.on('broadcast-ended', () => { if (window.djCurrentTab === 'livestream') checkLiveStream(); });
  socket.on('disconnectPeer', () => { if (peerConnection) peerConnection.close(); });
  socket.on('viewer-count', (count) => { const el = document.getElementById('viewer-count'); if (el) el.innerText = count; });
  socket.on('live-reaction', (data) => { showFloatingReaction(data.emoji); });
  socket.on('live-like-count', (count) => { const el = document.getElementById('stream-likes'); if (el) el.innerText = count; });
}

function showFloatingReaction(emoji) {
  const container = document.getElementById('floating-reactions');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'floating-reaction';
  el.innerText = emoji;
  el.style.left = (Math.random() * 60 + 20) + '%';
  container.appendChild(el);
  setTimeout(() => el.remove(), 2500);
}

async function sendReaction(emoji) {
  const t = localStorage.getItem('dj_grey_token');
  if (!t) return Swal.fire({ icon: 'warning', title: 'Login Required', background: 'var(--panel-bg)', color: '#fff' });
  showFloatingReaction(emoji);
  try {
    await fetch(window.DJ_API_URL + '/livestream/reaction', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t },
      body: JSON.stringify({ emoji })
    });
  } catch (_) {}
}

async function sendLiveLike() {
  const t = localStorage.getItem('dj_grey_token');
  if (!t) return Swal.fire({ icon: 'warning', title: 'Login Required', background: 'var(--panel-bg)', color: '#fff' });
  try {
    const res = await fetch(window.DJ_API_URL + '/livestream/like', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }
    });
    const data = await res.json();
    if (data.success) {
      const el = document.getElementById('stream-likes'); if (el) el.innerText = data.like_count;
      showFloatingReaction('\u2764\ufe0f');
    }
  } catch (_) {}
}

async function loadLiveChat() {
  try {
    const res = await fetch(window.DJ_API_URL + '/livestream/chat');
    const messages = await res.json();
    const box = document.getElementById('chat-messages');
    if (box && messages.length > 0) {
      box.innerHTML = messages.map(m => '<div style="background:rgba(0,0,0,0.2);padding:8px;border-radius:6px;line-height:1.3;"><strong style="color:var(--primary);">' + escapeHtml(m.username) + ':</strong> <span style="color:var(--text-main);">' + escapeHtml(m.message) + '</span></div>').join('');
      box.scrollTop = box.scrollHeight;
    }
  } catch (_) {}
}

async function sendChatMessage() {
  const input = document.getElementById('chat-input');
  if (!input || !input.value.trim()) return;
  const t = localStorage.getItem('dj_grey_token');
  if (!t) return Swal.fire({ icon: 'warning', title: 'Login Required', text: 'Log in to chat live!', background: 'var(--panel-bg)', color: '#fff' });
  try {
    await fetch(window.DJ_API_URL + '/livestream/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t },
      body: JSON.stringify({ message: input.value.trim() })
    });
    input.value = '';
    loadLiveChat();
  } catch (_) {}
}

// ---- UPLOAD & PAYMENTS ----
function openSubmissionModal() {
  if (!localStorage.getItem('dj_grey_token')) return Swal.fire({ icon: 'warning', title: 'Login required', text: 'Log in with an approved DJ account to upload mixes.', background: 'var(--panel-bg)', color: '#fff' });
  const role = localStorage.getItem('dj_grey_role');
  if (role !== 'dj' && role !== 'admin') {
    return Swal.fire({ icon: 'info', title: 'DJ accounts only', text: 'Uploading is for approved DJs. Request the DJ role and an admin will review it.', showCancelButton: true, confirmButtonText: 'Request DJ role', background: 'var(--panel-bg)', color: '#fff' })
      .then(r => { if (r.isConfirmed && window.requestDJRole) window.requestDJRole(); });
  }
  const modal = document.getElementById('upload-modal');
  if (modal) { modal.style.display = 'flex'; }
  loadFeeDisplay();
}

function closeUploadModal() {
  const modal = document.getElementById('upload-modal');
  if (modal) modal.style.display = 'none';
}

async function loadFeeDisplay() {
  try {
    const res = await fetch(window.DJ_API_URL + '/settings/fee');
    const data = await res.json();
    const btn = document.getElementById('pay-flw-btn');
    if (btn) btn.innerHTML = '<i class="fa-solid fa-mobile-screen-button"></i> Pay $' + parseFloat(data.posting_fee_usd || 0.50).toFixed(2) + ' USD' + (data.test_mode ? ' (Test)' : '');
  } catch (_) {}
}

async function uploadStudioFile(endpoint, field, file, t) {
  const fd = new FormData();
  fd.append(field, file);
  const res = await fetch(window.DJ_API_URL + endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + t }, body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Upload failed (' + res.status + ').');
  return data;
}

async function submitMixToGateway(e) {
  if (e) e.preventDefault();
  const t = localStorage.getItem('dj_grey_token');
  const title = (document.getElementById('up-title')?.value || '').trim();
  const audioFile = document.getElementById('up-audio-file')?.files?.[0];
  const coverFile = document.getElementById('up-cover-file')?.files?.[0];
  let audio_url = (document.getElementById('up-audio')?.value || '').trim();
  if (!title || (!audioFile && !audio_url)) return Swal.fire({ icon: 'error', title: 'Missing information', text: 'Add a title and either an audio file or an audio link.', background: 'var(--panel-bg)', color: '#fff' });
  if (audioFile && audioFile.size > 200 * 1024 * 1024) return Swal.fire({ icon: 'error', title: 'File too large', text: 'Audio files must be 200 MB or smaller.', background: 'var(--panel-bg)', color: '#fff' });
  if (coverFile && coverFile.size > 5 * 1024 * 1024) return Swal.fire({ icon: 'error', title: 'Image too large', text: 'Cover images must be 5 MB or smaller.', background: 'var(--panel-bg)', color: '#fff' });
  const btn = document.getElementById('pay-flw-btn');
  const prog = document.getElementById('up-progress');
  const setProg = (m) => { if (prog) { prog.style.display = m ? 'block' : 'none'; prog.textContent = m || ''; } };
  if (btn) { btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Working…'; btn.disabled = true; }
  try {
    let spotify_url = '';
    if (audioFile) { setProg('Uploading audio…'); audio_url = (await uploadStudioFile('/submissions/upload', 'audio', audioFile, t)).audio_url; }
    else if (/open\.spotify\.com/.test(audio_url)) { spotify_url = audio_url; }
    let artwork_url = '';
    if (coverFile) { setProg('Uploading cover…'); artwork_url = (await uploadStudioFile('/submissions/upload-cover', 'cover', coverFile, t)).artwork_url; }
    setProg('Opening checkout…');
    const res = await fetch(window.DJ_API_URL + '/submissions/flutterwave/create', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t },
      body: JSON.stringify({ title, audio_url, spotify_url, artwork_url, description: document.getElementById('up-desc')?.value || '', tags: document.getElementById('up-tags')?.value || '' })
    });
    const data = await res.json();
    if (data.url) { window.location.href = data.url; return; }
    if (data.success) { closeUploadModal(); setProg(''); Swal.fire({ icon: 'success', title: 'Submitted', text: data.message, background: 'var(--panel-bg)', color: '#fff' }); }
    else throw new Error(data.error || 'Checkout could not be started.');
  } catch (err) {
    setProg('');
    Swal.fire({ icon: 'error', title: 'Submission failed', text: err.message || '', background: 'var(--panel-bg)', color: '#fff' });
  }
  if (btn) { btn.disabled = false; loadFeeDisplay(); }
}

// ---- LIKES & DOWNLOADS ----
async function likeMix(id, element) {
  const t = localStorage.getItem('dj_grey_token');
  if (!t) return Swal.fire({ icon: 'warning', title: 'Login Required', background: 'var(--panel-bg)', color: '#fff' });
  try {
    const res = await fetch(window.DJ_API_URL + '/mixes/' + id + '/like', { method: 'POST', headers: { Authorization: 'Bearer ' + t } });
    const data = await res.json();
    if (data.success && element) {
      const icon = element.querySelector('i');
      if (icon) icon.style.color = data.liked ? 'var(--danger)' : '';
      element.lastChild.textContent = ' ' + data.newLikes;
    }
  } catch (_) {}
}

async function downloadMix(id, element) {
  const t = localStorage.getItem('dj_grey_token');
  if (!t) return Swal.fire({ icon: 'warning', title: 'Login Required', background: 'var(--panel-bg)', color: '#fff' });
  try {
    const res = await fetch(window.DJ_API_URL + '/mixes/' + id + '/download', { method: 'POST', headers: { Authorization: 'Bearer ' + t } });
    const data = await res.json();
    if (data.success && element) {
      const icon = element.querySelector('i');
      if (icon) icon.style.color = 'var(--success)';
      element.lastChild.textContent = ' ' + data.newDownloads;
      Swal.fire({ icon: 'success', title: 'Added to Playlist!', background: 'var(--panel-bg)', color: '#fff', timer: 1500 });
    }
  } catch (_) {}
}

// ---- SEARCH ----
let searchTimeout;
const searchInput = document.getElementById('search-input');
const searchResults = document.getElementById('search-results');
if (searchInput) {
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimeout);
    const q = searchInput.value.trim();
    if (!q) { if (searchResults) searchResults.classList.remove('open'); return; }
    searchTimeout = setTimeout(async () => {
      try {
        const res = await fetch(window.DJ_API_URL + '/search?q=' + encodeURIComponent(q));
        const results = await res.json();
        if (results.length === 0) { searchResults.innerHTML = '<div style="padding:15px;color:var(--text-muted);text-align:center;">No results found.</div>'; }
        else {
          searchResults.innerHTML = results.map(m => '<a href="/watch.html?id=' + m.id + '" class="search-result-item"><img src="' + (m.artwork_url || window.DJ_DEFAULT_ARTWORK) + '" alt="" onerror="this.src=\'' + window.DJ_DEFAULT_ARTWORK + '\'"><div class="sr-info"><h4>' + escapeHtml(m.title) + '</h4><p><i class="fa-solid fa-headphones"></i> ' + (m.plays_count || 0) + ' plays</p></div></a>').join('');
        }
        searchResults.classList.add('open');
      } catch (_) {}
    }, 300);
  });
  document.addEventListener('click', (e) => {
    if (searchResults && !searchInput.contains(e.target) && !searchResults.contains(e.target)) searchResults.classList.remove('open');
  });
}

// ---- CHECK LIVE ON LOAD ----
async function checkLiveBanner() {
  try {
    const res = await fetch(window.DJ_API_URL + '/livestream/active');
    const data = await res.json();
    if (data.active) {
      const alert = document.getElementById('live-alert');
      if (alert) alert.style.display = 'flex';
      const badge = document.getElementById('live-badge-nav');
      if (badge) badge.style.display = 'inline';
    }
  } catch (_) {}
}

// ---- GLOBAL BINDINGS ----
window.switchTab = switchTab;
window.loadMixes = loadMixes;
window.openSubmissionModal = openSubmissionModal;
window.closeUploadModal = closeUploadModal;
window.submitMixToGateway = submitMixToGateway;
window.likeMix = likeMix;
window.downloadMix = downloadMix;
window.sendChatMessage = sendChatMessage;
window.sendReaction = sendReaction;
window.sendLiveLike = sendLiveLike;

document.addEventListener('DOMContentLoaded', () => {
  loadMixes();
  checkLiveBanner();
  const menuBtn = document.querySelector('.menu-toggle-btn');
  const leftNav = document.getElementById('left-nav');
  if (menuBtn && leftNav) {
    menuBtn.onclick = (e) => { e.stopPropagation(); if (window.innerWidth <= 768) leftNav.classList.toggle('open'); else leftNav.classList.toggle('collapsed'); };
  }
  document.addEventListener('click', (e) => {
    if (window.innerWidth <= 768 && leftNav && leftNav.classList.contains('open')) {
      if (!leftNav.contains(e.target) && menuBtn && !menuBtn.contains(e.target)) leftNav.classList.remove('open');
    }
  });
});
