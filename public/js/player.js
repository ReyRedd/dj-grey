// ---- AUDIO PLAYER MODULE ----
const audioPlayer = document.getElementById('audio-player');
const customPlayBtn = document.getElementById('custom-play-btn');
let currentTrackIndex = -1;
let isShuffle = false;
let repeatState = 0;

// ---- QUEUE (persisted per browser) ----
let playQueue = [];
try { playQueue = JSON.parse(localStorage.getItem('dj_grey_queue') || '[]').filter(Number.isInteger); } catch (e) { playQueue = []; }
function saveQueue() { localStorage.setItem('dj_grey_queue', JSON.stringify(playQueue)); renderQueue(); }

function formatDuration(sec) {
  sec = Math.floor(Number(sec) || 0);
  if (sec <= 0) return '';
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}

function findMixIndex(id) { return (window.djCatalog || []).findIndex(m => m.id === id); }

function addToQueue(id) {
  if (findMixIndex(id) < 0) return;
  playQueue.push(id);
  saveQueue();
  const btn = document.getElementById('queue-toggle-btn');
  if (btn) { btn.classList.add('pulse'); setTimeout(() => btn.classList.remove('pulse'), 600); }
}
function removeFromQueue(pos) { playQueue.splice(pos, 1); saveQueue(); }
function clearQueue() { playQueue = []; saveQueue(); }
function playFromQueue(pos) {
  const id = playQueue[pos];
  playQueue.splice(pos, 1); saveQueue();
  const idx = findMixIndex(id);
  if (idx >= 0) playMix(idx);
}
function toggleQueuePanel() {
  const panel = document.getElementById('queue-panel');
  if (!panel) return;
  panel.classList.toggle('open');
  renderQueue();
}
function renderQueue() {
  const list = document.getElementById('queue-list');
  const count = document.getElementById('queue-count');
  if (count) { count.innerText = playQueue.length; count.style.display = playQueue.length ? 'inline-block' : 'none'; }
  if (!list) return;
  const catalog = window.djCatalog || [];
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nowPlaying = catalog[currentTrackIndex];
  let html = nowPlaying ? '<div class="queue-section">Now playing</div><div class="queue-item current"><span>' + esc(nowPlaying.title) + '</span></div>' : '';
  html += '<div class="queue-section">Up next</div>';
  if (!playQueue.length) {
    html += '<p class="queue-empty">Your queue is empty. Use the <i class="fa-solid fa-list-ul"></i> button on any mix to add it.</p>';
  } else {
    playQueue.forEach((id, pos) => {
      const m = catalog.find(x => x.id === id);
      if (!m) return;
      html += '<div class="queue-item"><span onclick="playFromQueue(' + pos + ')" title="Play now">' + esc(m.title) + '</span>'
        + '<button onclick="removeFromQueue(' + pos + ')" title="Remove"><i class="fa-solid fa-xmark"></i></button></div>';
    });
  }
  list.innerHTML = html;
}

function playMix(index) {
  const playlist = window.djCatalog || [];
  if (index < 0 || index >= playlist.length) return;
  currentTrackIndex = index;
  const mix = playlist[currentTrackIndex];
  const npTitle = document.getElementById('np-title');
  const npArt = document.getElementById('np-art');
  if (npTitle) npTitle.innerText = mix.title;
  const artwork = mix.artwork_url || window.DJ_DEFAULT_ARTWORK;
  if (npArt) npArt.src = artwork;
  const playerUI = document.getElementById('player-ui');
  if (playerUI) playerUI.classList.add('active');
  const backdrop = document.getElementById('fullscreen-backdrop');
  if (backdrop) backdrop.style.backgroundImage = "url('" + artwork + "')";
  if (audioPlayer) { audioPlayer.src = mix.audio_url; audioPlayer.play().catch(() => {}); }
  renderQueue();
  fetch(window.DJ_API_URL + '/mixes/' + mix.id + '/play', { method: 'POST' }).catch(() => {});
}

function playNext() {
  const playlist = window.djCatalog || [];
  if (playlist.length === 0) return;
  if (playQueue.length) return playFromQueue(0);
  const nextIndex = isShuffle ? Math.floor(Math.random() * playlist.length) : (currentTrackIndex + 1) % playlist.length;
  playMix(nextIndex);
}

function playPrev() {
  const playlist = window.djCatalog || [];
  if (playlist.length === 0) return;
  playMix(currentTrackIndex - 1 < 0 ? playlist.length - 1 : currentTrackIndex - 1);
}

if (audioPlayer) {
  audioPlayer.addEventListener('ended', () => {
    if (audioPlayer.loop) return;
    const playlist = window.djCatalog || [];
    if (playQueue.length || repeatState === 1 || currentTrackIndex < playlist.length - 1) playNext();
  });
  audioPlayer.addEventListener('loadedmetadata', () => {
    const mix = (window.djCatalog || [])[currentTrackIndex];
    if (!mix || !isFinite(audioPlayer.duration)) return;
    const badge = document.getElementById('dur-' + mix.id);
    if (badge && !(mix.duration_seconds > 0)) { badge.innerText = formatDuration(audioPlayer.duration); badge.style.display = ''; }
  });
  audioPlayer.addEventListener('play', () => { if (customPlayBtn) customPlayBtn.innerHTML = '<i class="fa-solid fa-circle-pause"></i>'; });
  audioPlayer.addEventListener('pause', () => { if (customPlayBtn) customPlayBtn.innerHTML = '<i class="fa-solid fa-circle-play"></i>'; });
}

function togglePlay() { if (audioPlayer.paused && audioPlayer.src) audioPlayer.play(); else if (!audioPlayer.paused) audioPlayer.pause(); }
function stopAudio() { audioPlayer.pause(); audioPlayer.currentTime = 0; }

function toggleLoop() {
  repeatState = (repeatState + 1) % 3;
  const loopBtn = document.getElementById('loop-btn');
  if (repeatState === 0) { loopBtn.innerHTML = '<i class="fa-solid fa-repeat"></i>'; loopBtn.style.color = 'var(--text-main)'; audioPlayer.loop = false; }
  else if (repeatState === 1) { loopBtn.innerHTML = '<i class="fa-solid fa-repeat"></i>'; loopBtn.style.color = 'var(--primary)'; audioPlayer.loop = false; }
  else { loopBtn.innerHTML = '<i class="fa-solid fa-repeat"></i><sup style="font-size:0.6em;">1</sup>'; loopBtn.style.color = 'var(--primary)'; audioPlayer.loop = true; }
}

function toggleShuffle() { isShuffle = !isShuffle; document.getElementById('shuffle-btn').style.color = isShuffle ? 'var(--primary)' : 'var(--text-main)'; }

function toggleFullScreen() {
  const playerUI = document.getElementById('player-ui');
  if (!document.fullscreenElement) playerUI.requestFullscreen().catch(() => {});
  else if (document.exitFullscreen) document.exitFullscreen();
}

document.addEventListener('fullscreenchange', () => {
  const playerUI = document.getElementById('player-ui');
  if (document.fullscreenElement) playerUI.classList.add('is-fullscreen');
  else playerUI.classList.remove('is-fullscreen');
});

function scrollToPlaylist() {
  if (document.fullscreenElement) document.exitFullscreen();
  const grid = document.getElementById('mixes-grid');
  if (grid) grid.scrollIntoView({ behavior: 'smooth' });
}

function showEQMessage() { alert('Advanced Equaliser controls coming in the next update!'); }

const volumeSlider = document.getElementById('volume-slider');
const muteIcon = document.getElementById('mute-icon');
if (volumeSlider) volumeSlider.addEventListener('input', (e) => { audioPlayer.volume = e.target.value; updateMuteIcon(audioPlayer.volume); });

function toggleMute() { audioPlayer.muted = !audioPlayer.muted; updateMuteIcon(audioPlayer.muted ? 0 : audioPlayer.volume); }
function updateMuteIcon(vol) {
  if (!muteIcon) return;
  if (vol == 0 || audioPlayer.muted) muteIcon.className = 'fa-solid fa-volume-xmark';
  else if (vol < 0.5) muteIcon.className = 'fa-solid fa-volume-low';
  else muteIcon.className = 'fa-solid fa-volume-high';
}

window.playMix = playMix;
window.playNext = playNext;
window.playPrev = playPrev;
window.togglePlay = togglePlay;
window.stopAudio = stopAudio;
window.toggleLoop = toggleLoop;
window.toggleShuffle = toggleShuffle;
window.toggleFullScreen = toggleFullScreen;
window.scrollToPlaylist = scrollToPlaylist;
window.showEQMessage = showEQMessage;
window.toggleMute = toggleMute;
window.formatDuration = formatDuration;
window.addToQueue = addToQueue;
window.removeFromQueue = removeFromQueue;
window.clearQueue = clearQueue;
window.playFromQueue = playFromQueue;
window.toggleQueuePanel = toggleQueuePanel;
document.addEventListener('DOMContentLoaded', renderQueue);
