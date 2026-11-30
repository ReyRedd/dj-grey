// ---- COMMENTS MODULE WITH EMOJI SUPPORT ----
let currentMixIdForComments = null;
let currentSortOrder = 'newest';

// Emoji palette for the picker
const EMOJI_LIST = ['😀','😂','🤣','😍','🥰','😎','🤩','🔥','❤️','💯','👏','🙌','💪','🎵','🎶','🎧','🎤','🎸','🥁','🎹','💃','🕺','👑','⭐','✨','💎','🌟','🏆','👀','💀','🤯','😱','🥶','🤑','😈','👽','🦁','🐐','💥','⚡','🌊','🍾','🥂','🎉','🎊','✅','👍','👎','❌','💔'];

// Reaction emoji whitelist (must match server)
const REACTION_EMOJIS = ['👍', '🔥', '❤️', '😂', '😮', '👏', '🎧'];

function buildEmojiTray(targetId) {
  const tray = document.getElementById('emoji-tray-' + targetId);
  if (!tray || tray.children.length > 0) return;
  tray.innerHTML = EMOJI_LIST.map(e => '<span onclick="insertEmoji(\'' + targetId + '\',\'' + e + '\')">' + e + '</span>').join('');
}

function toggleEmojiPicker(targetId) {
  const tray = document.getElementById('emoji-tray-' + targetId);
  if (!tray) return;
  buildEmojiTray(targetId);
  tray.style.display = tray.style.display === 'none' ? 'flex' : 'none';
}

function insertEmoji(targetId, emoji) {
  let inputId;
  if (targetId === 'global') inputId = 'global-comment-input';
  else if (targetId === 'watch') inputId = 'watch-comment-input';
  else inputId = 'reply-input-' + targetId;
  const input = document.getElementById(inputId);
  if (input) { input.value += emoji; input.focus(); }
}

function toggleSortMenu() {
  const dd = document.getElementById('custom-sort-dropdown');
  if (dd) dd.classList.toggle('open');
}

function selectSort(order, labelText) {
  currentSortOrder = order;
  const lbl = document.getElementById('current-sort-label');
  if (lbl) lbl.innerText = labelText;
  document.querySelectorAll('.dropdown-item').forEach(el => el.classList.remove('active'));
  const opt = document.getElementById('sort-opt-' + order);
  if (opt) opt.classList.add('active');
  const dd = document.getElementById('custom-sort-dropdown');
  if (dd) dd.classList.remove('open');
  if (currentMixIdForComments) fetchComments(currentMixIdForComments);
}

document.addEventListener('click', (e) => {
  const dd = document.getElementById('custom-sort-dropdown');
  if (dd && dd.classList.contains('open') && !dd.contains(e.target)) dd.classList.remove('open');
});

function openCommentsSidebar(mixId, mixTitle) {
  currentMixIdForComments = mixId;
  const title = document.getElementById('sidebar-mix-title');
  if (title) title.innerHTML = '<i class="fa-solid fa-comments"></i> ' + escapeHtml(mixTitle);
  const sidebar = document.getElementById('comments-sidebar');
  if (sidebar) sidebar.classList.add('open');
  fetchComments(mixId);
}

function closeCommentsSidebar() {
  const sidebar = document.getElementById('comments-sidebar');
  if (sidebar) sidebar.classList.remove('open');
  currentMixIdForComments = null;
}

async function fetchComments(mixId) {
  if (!mixId) return;
  const listEl = document.getElementById('sidebar-comments-list') || document.getElementById('watch-comments-list');
  if (!listEl) return;
  try {
    const sortParam = currentSortOrder === 'top' ? '?sort=top' : '?sort=newest';
    const res = await fetch(window.DJ_API_URL + '/mixes/' + mixId + '/comments' + sortParam);
    const comments = await res.json();
    if (comments.length === 0) { listEl.innerHTML = '<p style="font-size:0.85rem;color:var(--text-muted);">No comments yet. Be the first!</p>'; return; }
    const topLevel = comments.filter(c => !c.parent_id);
    const replies = comments.filter(c => c.parent_id);
    let html = '';
    topLevel.forEach(c => {
      html += renderCommentHtml(c, false);
      const childReplies = replies.filter(r => r.parent_id === c.id);
      if (childReplies.length > 0) {
        html += '<div style="margin-left:40px;margin-top:-5px;margin-bottom:15px;"><button class="reply-accordion-btn" onclick="toggleRepliesAccordion(' + c.id + ')"><i class="fa-solid fa-caret-down" id="reply-caret-' + c.id + '"></i> View ' + childReplies.length + ' ' + (childReplies.length === 1 ? 'reply' : 'replies') + '</button><div id="replies-container-' + c.id + '" style="display:none;margin-top:12px;">';
        childReplies.forEach(r => { html += renderCommentHtml(r, true); });
        html += '</div></div>';
      }
    });
    listEl.innerHTML = html;
  } catch (_) {
    listEl.innerHTML = '<p style="font-size:0.85rem;color:#ff4d4d;">Failed to load comments.</p>';
  }
}

function toggleRepliesAccordion(commentId) {
  const container = document.getElementById('replies-container-' + commentId);
  const caret = document.getElementById('reply-caret-' + commentId);
  if (!container) return;
  if (container.style.display === 'none') { container.style.display = 'block'; if (caret) caret.className = 'fa-solid fa-caret-up'; }
  else { container.style.display = 'none'; if (caret) caret.className = 'fa-solid fa-caret-down'; }
}

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.appendChild(document.createTextNode(str));
  return div.innerHTML;
}

function renderReactionChips(reactions, targetType, targetId) {
  if (!reactions || Object.keys(reactions).length === 0) return '';
  let html = '<div class="reaction-chips" style="display:flex;gap:4px;flex-wrap:wrap;margin-top:6px;">';
  for (const [emoji, count] of Object.entries(reactions)) {
    html += '<span class="reaction-chip" onclick="toggleReaction(\'' + targetType + '\',' + targetId + ',\'' + emoji + '\')" style="background:rgba(255,255,255,0.05);border:1px solid var(--border-color);border-radius:12px;padding:2px 8px;cursor:pointer;font-size:0.8rem;">' + emoji + ' ' + count + '</span>';
  }
  html += '</div>';
  return html;
}

function renderCommentHtml(c, isReply) {
  const timeFormatted = new Date(c.created_at).toLocaleDateString('en-GB');
  const canDelete = username === c.username || role === 'admin';
  const safeContent = escapeHtml(c.content);
  return '<div class="comment-card ' + (isReply ? 'reply' : '') + '" id="comment-' + c.id + '">'
    + '<div class="comment-header"><span class="comment-author">' + escapeHtml(c.username) + '</span><span>' + timeFormatted + '</span></div>'
    + '<div class="comment-body">' + safeContent + '</div>'
    + renderReactionChips(c.reactions || {}, 'comment', c.id)
    + '<div class="comment-actions">'
    + '<span class="comment-action-btn" onclick="likeComment(' + c.id + ',' + c.mix_id + ')"><i class="fa-solid fa-thumbs-up"></i> <span id="comment-likes-' + c.id + '">' + (c.likes_count || 0) + '</span></span>'
    + REACTION_EMOJIS.map(e => '<span class="comment-action-btn reaction-btn" onclick="toggleReaction(\'comment\',' + c.id + ',\'' + e + '\')" style="font-size:0.9rem;padding:2px 4px;">' + e + '</span>').join('')
    + (!isReply ? '<span class="comment-action-btn" onclick="toggleReplyBox(' + c.id + ',\'' + escapeHtml(c.username) + '\')"><i class="fa-solid fa-reply"></i> Reply</span>' : '')
    + (canDelete ? '<span class="comment-action-btn" onclick="deleteComment(' + c.id + ')" style="color:#ff4d4d;margin-left:auto;"><i class="fa-solid fa-trash"></i></span>' : '')
    + '</div>'
    + '<div class="comment-input-box reply-form-wrapper" id="reply-box-' + c.id + '" style="display:none;">'
    + '<input type="text" id="reply-input-' + c.id + '" placeholder="Reply to ' + escapeHtml(c.username) + '...">'
    + '<button onclick="postSidebarComment(' + c.id + ')">Post</button>'
    + '</div></div>';
}

function toggleReplyBox(commentId, replyToUsername) {
  const box = document.getElementById('reply-box-' + commentId);
  if (!box) return;
  if (box.style.display === 'none' || box.style.display === '') {
    box.style.display = 'flex';
    const input = document.getElementById('reply-input-' + commentId);
    if (input) { input.value = '@' + replyToUsername + ' '; input.focus(); }
  } else { box.style.display = 'none'; }
}

async function postSidebarComment(parentId) {
  if (!token) return alert('Please log in to post a comment.');
  if (!currentMixIdForComments) return;
  const inputEl = parentId
    ? document.getElementById('reply-input-' + parentId)
    : document.getElementById('global-comment-input');
  if (!inputEl) return;
  const content = inputEl.value.trim();
  if (!content) return;
  if (content.length > 2000) return alert('Comment is too long (max 2000 characters).');
  try {
    const res = await fetch(window.DJ_API_URL + '/mixes/' + currentMixIdForComments + '/comments', {
      method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ content: content, parent_id: parentId || null })
    });
    if (res.ok) { inputEl.value = ''; await fetchComments(currentMixIdForComments); }
    else { const data = await res.json(); alert(data.error || 'Failed to post comment.'); }
  } catch (err) { console.error('Error posting comment:', err); }
}

async function deleteComment(commentId) {
  if (!confirm('Are you sure you want to delete this comment?')) return;
  try {
    const res = await fetch(window.DJ_API_URL + '/comments/' + commentId, { method: 'DELETE', headers: getAuthHeaders() });
    if (res.ok) fetchComments(currentMixIdForComments);
  } catch (err) { console.error(err); }
}

async function likeComment(commentId, mixId) {
  if (!token) return alert('Please log in to like comments.');
  try {
    const res = await fetch(window.DJ_API_URL + '/comments/' + commentId + '/like', { method: 'POST', headers: getAuthHeaders() });
    const data = await res.json();
    if (data.success) {
      const el = document.getElementById('comment-likes-' + commentId);
      if (el) el.innerText = data.likes_count;
    }
  } catch (err) { console.error(err); }
}

async function toggleReaction(targetType, targetId, emoji) {
  if (!token) return alert('Please log in to react.');
  try {
    const res = await fetch(window.DJ_API_URL + '/reactions/toggle', {
      method: 'POST', headers: getAuthHeaders(),
      body: JSON.stringify({ target_type: targetType, target_id: targetId, emoji: emoji })
    });
    const data = await res.json();
    if (data.success && currentMixIdForComments) fetchComments(currentMixIdForComments);
  } catch (err) { console.error(err); }
}

window.escapeHtml = escapeHtml;
window.toggleEmojiPicker = toggleEmojiPicker;
window.insertEmoji = insertEmoji;
window.openCommentsSidebar = openCommentsSidebar;
window.closeCommentsSidebar = closeCommentsSidebar;
window.toggleSortMenu = toggleSortMenu;
window.selectSort = selectSort;
window.postSidebarComment = postSidebarComment;
window.deleteComment = deleteComment;
window.likeComment = likeComment;
window.toggleReplyBox = toggleReplyBox;
window.toggleRepliesAccordion = toggleRepliesAccordion;
window.renderCommentHtml = renderCommentHtml;
window.fetchComments = fetchComments;
window.toggleReaction = toggleReaction;
