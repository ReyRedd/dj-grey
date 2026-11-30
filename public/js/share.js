// ---- SHARE MODULE ----
function openShareModal(mixTitle, mixUrl) {
  const modal = document.getElementById('shareModal');
  const shareInput = document.getElementById('shareInput');
  const fullUrl = mixUrl || window.location.href;
  if (shareInput) shareInput.value = fullUrl;
  const text = encodeURIComponent('Check out this mix by DJ Grey: ' + mixTitle);
  const url = encodeURIComponent(fullUrl);
  const wa = document.getElementById('shareWhatsApp'); if (wa) wa.href = 'https://api.whatsapp.com/send?text=' + text + '%20' + url;
  const tw = document.getElementById('shareTwitter'); if (tw) tw.href = 'https://twitter.com/intent/tweet?text=' + text + '&url=' + url;
  const tg = document.getElementById('shareTelegram'); if (tg) tg.href = 'https://t.me/share/url?url=' + url + '&text=' + text;
  const em = document.getElementById('shareEmail'); if (em) em.href = 'mailto:?subject=' + encodeURIComponent(mixTitle) + '&body=' + text + '%20' + url;
  const ig = document.getElementById('shareInstagram');
  if (ig) ig.onclick = (e) => { e.preventDefault(); copyShareLink(); alert('Link copied! Paste it into Instagram messages or bio.'); };
  if (modal) modal.classList.add('open');
}

function closeShareModal() { const m = document.getElementById('shareModal'); if (m) m.classList.remove('open'); }

function copyShareLink() {
  const shareInput = document.getElementById('shareInput');
  if (!shareInput) return;
  shareInput.select();
  navigator.clipboard.writeText(shareInput.value);
  const btn = document.getElementById('copyShareBtn');
  if (btn) { btn.innerText = 'Copied!'; setTimeout(() => { btn.innerText = 'Copy'; }, 2000); }
}

window.openShareModal = openShareModal;
window.closeShareModal = closeShareModal;
window.copyShareLink = copyShareLink;
