// ===== API Helpers =====
const API = {
  async get(url) {
    const r = await fetch(url);
    return r.json();
  },
  async post(url, data) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    return r.json();
  },
  async put(url, data) {
    const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    return r.json();
  },
  async del(url) {
    const r = await fetch(url, { method: 'DELETE' });
    return r.json();
  },
  async upload(url, formData) {
    const r = await fetch(url, { method: 'POST', body: formData });
    return r.json();
  }
};

function toast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

function timeAgo(dateStr) {
  const d = new Date(dateStr + 'Z');
  const s = Math.floor((Date.now() - d) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
}

// ===== Navigation =====
let currentPage = 'dashboard';

document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => {
    const page = btn.dataset.page;
    navigateTo(page);
  });
});

function navigateTo(page) {
  currentPage = page;
  document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.page === page));
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === `page-${page}`));
  if (page === 'dashboard') loadDashboard();
  if (page === 'memories') loadMemories();
  if (page === 'chat') loadConversations();
  if (page === 'schedules') loadSchedules();
  if (page === 'settings') loadSettings();
}

// ===== Dashboard =====
async function loadDashboard() {
  try {
    const { data: stats } = await API.get('/api/memories/stats');
    const grid = document.getElementById('stats-grid');
    grid.innerHTML = `
      <div class="stat-card"><div class="stat-icon">🧠</div><div class="stat-value">${stats.totalMemories}</div><div class="stat-label">Total Memories</div></div>
      <div class="stat-card"><div class="stat-icon">💬</div><div class="stat-value">${stats.totalConversations}</div><div class="stat-label">Conversations</div></div>
      <div class="stat-card"><div class="stat-icon">📨</div><div class="stat-value">${stats.totalMessages}</div><div class="stat-label">Messages</div></div>
      <div class="stat-card"><div class="stat-icon">⚡</div><div class="stat-value">${stats.recentMemories}</div><div class="stat-label">New This Week</div></div>
    `;

    // Category chart
    const catEl = document.getElementById('category-chart');
    const maxCount = Math.max(...stats.categories.map(c => c.count), 1);
    if (stats.categories.length === 0) {
      catEl.innerHTML = '<p style="color:var(--text-muted);font-size:13px">No memories yet. Start adding some!</p>';
    } else {
      catEl.innerHTML = stats.categories.map(c => `
        <div class="category-item">
          <span class="cat-name">${c.category}</span>
          <div class="cat-bar"><div class="cat-bar-fill" style="width:${(c.count / maxCount) * 100}%"></div></div>
          <span class="cat-count">${c.count}</span>
        </div>
      `).join('');
    }

    // Recent memories
    const recentEl = document.getElementById('recent-memories');
    const { data: memories } = await API.get('/api/memories?limit=5');
    if (memories.length === 0) {
      recentEl.innerHTML = '<p style="color:var(--text-muted);font-size:13px">No memories yet.</p>';
    } else {
      recentEl.innerHTML = memories.map(m => `
        <div class="activity-item">
          <span class="act-icon">🧩</span>
          <span class="act-text">${escapeHtml(m.title)}</span>
          <span class="act-time">${timeAgo(m.created_at)}</span>
        </div>
      `).join('');
    }
  } catch (e) {
    console.error('Dashboard load error:', e);
  }
}

// ===== Memories =====
let allMemories = [];

async function loadMemories() {
  const category = document.getElementById('memory-filter').value;
  const search = document.getElementById('memory-search').value;
  try {
    const params = new URLSearchParams();
    if (category !== 'all') params.set('category', category);
    if (search) params.set('search', search);
    const { data } = await API.get(`/api/memories?${params}`);
    allMemories = data;
    renderMemories(data);
  } catch (e) {
    console.error('Load memories error:', e);
  }
}

function renderMemories(memories) {
  const grid = document.getElementById('memories-grid');
  if (memories.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><div class="empty-icon">🧩</div><h4>No memories found</h4><p>Add your first memory to get started!</p></div>`;
    return;
  }
  grid.innerHTML = memories.map(m => `
    <div class="memory-card" onclick="openEditMemory('${m.id}')">
      <div class="memory-card-header">
        <h4>${escapeHtml(m.title)}</h4>
        <span class="category-badge">${m.category}</span>
      </div>
      <div class="memory-card-body">${escapeHtml(m.content)}</div>
      <div class="memory-card-footer">
        <div class="memory-tags">${(m.tags || []).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>
        <span class="memory-date">${timeAgo(m.created_at)}</span>
      </div>
    </div>
  `).join('');
}

document.getElementById('memory-filter').addEventListener('change', loadMemories);
let searchTimeout;
document.getElementById('memory-search').addEventListener('input', () => {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(loadMemories, 300);
});

// Memory Modal
let editingMemoryId = null;

document.getElementById('add-memory-btn').addEventListener('click', () => openMemoryModal());
document.getElementById('modal-cancel').addEventListener('click', closeMemoryModal);
document.getElementById('modal-save').addEventListener('click', saveMemory);
document.getElementById('modal-delete').addEventListener('click', deleteMemory);
document.getElementById('memory-modal').addEventListener('click', e => { if (e.target === e.currentTarget) closeMemoryModal(); });

function openMemoryModal(memory = null) {
  editingMemoryId = memory ? memory.id : null;
  document.getElementById('modal-title').textContent = memory ? 'Edit Memory' : 'Add Memory';
  document.getElementById('modal-mem-title').value = memory ? memory.title : '';
  document.getElementById('modal-mem-content').value = memory ? memory.content : '';
  document.getElementById('modal-mem-category').value = memory ? memory.category : 'general';
  document.getElementById('modal-mem-tags').value = memory ? (memory.tags || []).join(', ') : '';
  document.getElementById('modal-delete').style.display = memory ? 'inline-flex' : 'none';
  document.getElementById('memory-modal').classList.add('active');
}

function closeMemoryModal() {
  document.getElementById('memory-modal').classList.remove('active');
  editingMemoryId = null;
}

async function openEditMemory(id) {
  try {
    const { data } = await API.get(`/api/memories/${id}`);
    openMemoryModal(data);
  } catch (e) { toast('Failed to load memory', 'error'); }
}

async function saveMemory() {
  const title = document.getElementById('modal-mem-title').value.trim();
  const content = document.getElementById('modal-mem-content').value.trim();
  const category = document.getElementById('modal-mem-category').value;
  const tags = document.getElementById('modal-mem-tags').value.split(',').map(t => t.trim()).filter(Boolean);

  if (!title || !content) { toast('Title and content are required', 'error'); return; }

  try {
    if (editingMemoryId) {
      await API.put(`/api/memories/${editingMemoryId}`, { title, content, category, tags });
      toast('Memory updated!', 'success');
    } else {
      await API.post('/api/memories', { title, content, category, tags });
      toast('Memory created!', 'success');
    }
    closeMemoryModal();
    loadMemories();
    if (currentPage === 'dashboard') loadDashboard();
  } catch (e) { toast('Failed to save memory', 'error'); }
}

async function deleteMemory() {
  if (!editingMemoryId || !confirm('Delete this memory?')) return;
  try {
    await API.del(`/api/memories/${editingMemoryId}`);
    toast('Memory deleted', 'success');
    closeMemoryModal();
    loadMemories();
  } catch (e) { toast('Failed to delete memory', 'error'); }
}

// ===== Chat =====
let currentConversationId = null;
let isTyping = false;

// Chat history sidebar toggle
const chatSidebar = document.getElementById('chat-sidebar');
const chatHistoryToggle = document.getElementById('chat-history-toggle');
const toggleIcon = document.getElementById('toggle-icon');
const toggleLabel = document.getElementById('toggle-label');

// Start collapsed
chatSidebar.classList.add('collapsed');

chatHistoryToggle.addEventListener('click', () => {
  const isCollapsed = chatSidebar.classList.toggle('collapsed');
  chatHistoryToggle.classList.toggle('active', !isCollapsed);
  toggleIcon.textContent = isCollapsed ? '☰' : '✕';
  toggleLabel.textContent = isCollapsed ? 'History' : 'Close';
});

async function loadConversations() {
  try {
    const { data } = await API.get('/api/chat/conversations');
    const list = document.getElementById('chat-list');
    if (data.length === 0) {
      list.innerHTML = '<p style="padding:16px;color:var(--text-muted);font-size:13px;text-align:center">No conversations yet</p>';
    } else {
      list.innerHTML = data.map(c => `
        <button class="chat-list-item ${c.id === currentConversationId ? 'active' : ''}" onclick="loadConversation('${c.id}')">
          <div class="chat-title">${escapeHtml(c.title || 'Untitled')}</div>
          <div class="chat-date">${timeAgo(c.updated_at)} · ${c.message_count} msgs</div>
        </button>
      `).join('');
    }
  } catch (e) { console.error('Load conversations error:', e); }
}

function startNewChat() {
  currentConversationId = null;
  document.getElementById('chat-topbar-title').textContent = 'New Conversation';
  const msgs = document.getElementById('chat-messages');
  msgs.innerHTML = `<div class="chat-welcome"><div class="welcome-icon">🧠</div><h3>Hello! I'm your AI Brain</h3><p>I remember everything you tell me. Ask me anything — I'll use your stored memories to give personalized answers.</p></div>`;
  loadConversations();
  // Auto-close sidebar
  chatSidebar.classList.add('collapsed');
  chatHistoryToggle.classList.remove('active');
  toggleIcon.textContent = '☰';
  toggleLabel.textContent = 'History';
}

document.getElementById('new-chat-btn').addEventListener('click', startNewChat);
document.getElementById('topbar-new-chat-btn').addEventListener('click', startNewChat);

async function loadConversation(id) {
  currentConversationId = id;
  try {
    const { data } = await API.get(`/api/chat/conversations/${id}`);
    document.getElementById('chat-topbar-title').textContent = data.title || 'Untitled';
    const msgs = document.getElementById('chat-messages');
    msgs.innerHTML = data.messages.map(m => renderMessage(m)).join('');
    msgs.scrollTop = msgs.scrollHeight;
    loadConversations();
    // Auto-close sidebar after selecting a conversation
    chatSidebar.classList.add('collapsed');
    chatHistoryToggle.classList.remove('active');
    toggleIcon.textContent = '☰';
    toggleLabel.textContent = 'History';
  } catch (e) { toast('Failed to load conversation', 'error'); }
}

function renderMessage(msg) {
  return `
    <div class="message ${msg.role}">
      <div class="message-avatar">${msg.role === 'assistant' ? '🧠' : '👤'}</div>
      <div>
        <div class="message-bubble">${formatMessageContent(msg.content)}</div>
      </div>
    </div>`;
}

function formatMessageContent(content) {
  return escapeHtml(content).replace(/\n/g, '<br>');
}

// Send message
document.getElementById('send-btn').addEventListener('click', sendMessage);
document.getElementById('chat-input').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
});

// Auto-resize textarea
document.getElementById('chat-input').addEventListener('input', function () {
  this.style.height = 'auto';
  this.style.height = Math.min(this.scrollHeight, 120) + 'px';
});

async function sendMessage() {
  const input = document.getElementById('chat-input');
  const message = input.value.trim();
  if (!message || isTyping) return;

  const msgs = document.getElementById('chat-messages');
  // Clear welcome screen
  const welcome = msgs.querySelector('.chat-welcome');
  if (welcome) welcome.remove();

  // Add user message
  msgs.innerHTML += renderMessage({ role: 'user', content: message, memory_ids: [] });
  input.value = '';
  input.style.height = 'auto';
  msgs.scrollTop = msgs.scrollHeight;

  // Show typing indicator
  isTyping = true;
  document.getElementById('send-btn').disabled = true;
  const typingEl = document.createElement('div');
  typingEl.className = 'message assistant';
  typingEl.id = 'typing-msg';
  typingEl.innerHTML = `<div class="message-avatar">🧠</div><div class="typing-indicator"><span></span><span></span><span></span></div>`;
  msgs.appendChild(typingEl);
  msgs.scrollTop = msgs.scrollHeight;

  try {
    const { data } = await API.post('/api/chat', { message, conversationId: currentConversationId });
    currentConversationId = data.conversationId;

    // Remove typing, add response
    document.getElementById('typing-msg')?.remove();
    msgs.innerHTML += renderMessage(data.message);
    msgs.scrollTop = msgs.scrollHeight;
    speakText(data.message.content); // Voice output
    loadConversations();
  } catch (e) {
    document.getElementById('typing-msg')?.remove();
    msgs.innerHTML += renderMessage({ role: 'assistant', content: 'Sorry, something went wrong. Please check your API key and try again.', memory_ids: [] });
    toast('Chat error: ' + e.message, 'error');
  } finally {
    isTyping = false;
    document.getElementById('send-btn').disabled = false;
  }
}

// ===== Upload =====
const uploadArea = document.getElementById('upload-area');
const fileInput = document.getElementById('file-input');

uploadArea.addEventListener('click', () => fileInput.click());
uploadArea.addEventListener('dragover', e => { e.preventDefault(); uploadArea.classList.add('dragover'); });
uploadArea.addEventListener('dragleave', () => uploadArea.classList.remove('dragover'));
uploadArea.addEventListener('drop', e => {
  e.preventDefault();
  uploadArea.classList.remove('dragover');
  if (e.dataTransfer.files.length) handleFileUpload(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', () => { if (fileInput.files.length) handleFileUpload(fileInput.files[0]); });

async function handleFileUpload(file) {
  const status = document.getElementById('upload-status');
  status.innerHTML = `<div class="dashboard-card"><p>⏳ Uploading and processing <strong>${escapeHtml(file.name)}</strong>...</p></div>`;

  const formData = new FormData();
  formData.append('file', file);
  formData.append('tags', JSON.stringify(['uploaded', file.name.split('.').pop()]));

  try {
    const result = await API.upload('/api/upload', formData);
    if (result.success) {
      status.innerHTML = `<div class="dashboard-card"><p>✅ Created <strong>${result.data.chunks}</strong> memory entries from <strong>${escapeHtml(result.data.filename)}</strong></p></div>`;
      toast(`File uploaded! ${result.data.chunks} memories created.`, 'success');
    } else {
      status.innerHTML = `<div class="dashboard-card"><p>❌ ${escapeHtml(result.error)}</p></div>`;
      toast('Upload failed: ' + result.error, 'error');
    }
  } catch (e) {
    status.innerHTML = `<div class="dashboard-card"><p>❌ Upload failed</p></div>`;
    toast('Upload error', 'error');
  }
  fileInput.value = '';
}

// Quick add
document.getElementById('quick-save-btn').addEventListener('click', async () => {
  const title = document.getElementById('quick-title').value.trim();
  const content = document.getElementById('quick-content').value.trim();
  const category = document.getElementById('quick-category').value;
  if (!title || !content) { toast('Title and content required', 'error'); return; }
  try {
    await API.post('/api/memories', { title, content, category, tags: ['quick-add'] });
    toast('Saved to memory!', 'success');
    document.getElementById('quick-title').value = '';
    document.getElementById('quick-content').value = '';
  } catch (e) { toast('Failed to save', 'error'); }
});

// ===== Utils =====
function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ===== Voice Input (Speech-to-Text) =====
let voiceEnabled = false;
let recognition = null;

if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  recognition = new SpeechRecognition();
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.lang = 'en-US';

  recognition.onresult = (e) => {
    let transcript = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      transcript += e.results[i][0].transcript;
    }
    document.getElementById('chat-input').value = transcript;
    if (e.results[e.results.length - 1].isFinal) {
      document.getElementById('voice-status').textContent = '';
      document.getElementById('voice-btn').style.color = 'var(--text-secondary)';
    }
  };
  recognition.onend = () => {
    document.getElementById('voice-btn').style.color = 'var(--text-secondary)';
    document.getElementById('voice-status').textContent = '';
  };
  recognition.onerror = (e) => {
    document.getElementById('voice-status').textContent = 'Voice error: ' + e.error;
    document.getElementById('voice-btn').style.color = 'var(--text-secondary)';
  };
}

document.getElementById('voice-btn').addEventListener('click', () => {
  if (!recognition) { toast('Voice not supported in this browser', 'error'); return; }
  try {
    recognition.start();
    document.getElementById('voice-btn').style.color = 'var(--danger)';
    document.getElementById('voice-status').textContent = 'Listening...';
  } catch (e) {
    recognition.stop();
    document.getElementById('voice-btn').style.color = 'var(--text-secondary)';
  }
});

// ===== Voice Output (Text-to-Speech) =====
let ttsEnabled = false;

document.getElementById('tts-toggle').addEventListener('click', () => {
  ttsEnabled = !ttsEnabled;
  document.getElementById('tts-toggle').textContent = ttsEnabled ? '\uD83D\uDD0A' : '\uD83D\uDD07';
  document.getElementById('tts-toggle').style.color = ttsEnabled ? 'var(--accent-light)' : 'var(--text-muted)';
  if (!ttsEnabled && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel(); // Stop any currently playing speech immediately
  }
  toast(ttsEnabled ? 'Voice output ON' : 'Voice output OFF', 'info');
});

function speakText(text) {
  if (!ttsEnabled || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 1;
  utterance.pitch = 1;
  utterance.volume = 1;
  window.speechSynthesis.speak(utterance);
}

// ===== Schedules =====
async function loadSchedules() {
  try {
    const { data } = await API.get('/api/schedules');
    const el = document.getElementById('schedules-list');
    if (data.length === 0) {
      el.innerHTML = '<div class="empty-state"><div class="empty-icon">\uD83D\uDD14</div><h4>No schedules yet</h4><p>Add a reminder to get started!</p></div>';
      return;
    }
    el.innerHTML = data.map(s => {
      const dt = new Date(s.schedule_time);
      const isPast = dt <= new Date();
      const timeStr = dt.toLocaleString();
      return `
        <div class="dashboard-card" style="margin-bottom:12px;border-left:3px solid ${isPast ? 'var(--danger)' : 'var(--accent)'}">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div>
              <h4 style="font-size:15px;font-weight:600">${escapeHtml(s.title)}</h4>
              ${s.description ? '<p style="font-size:13px;color:var(--text-secondary);margin-top:4px">' + escapeHtml(s.description) + '</p>' : ''}
              <p style="font-size:12px;color:${isPast ? 'var(--danger)' : 'var(--accent-light)'};margin-top:6px">${isPast ? 'OVERDUE - ' : ''}${timeStr} ${s.repeat_type !== 'none' ? '(' + s.repeat_type + ')' : ''}</p>
            </div>
            <button class="btn btn-danger btn-sm" onclick="deleteSchedule('${s.id}')">Delete</button>
          </div>
        </div>`;
    }).join('');
  } catch (e) { console.error('Load schedules error:', e); }
}

document.getElementById('add-schedule-btn').addEventListener('click', () => {
  const title = prompt('Schedule title:');
  if (!title) return;
  const desc = prompt('Description (optional):') || '';
  const time = prompt('Date & Time (YYYY-MM-DDTHH:MM):', new Date(Date.now() + 3600000).toISOString().slice(0, 16));
  if (!time) return;
  const repeat = prompt('Repeat (none/daily/weekly):', 'none') || 'none';
  API.post('/api/schedules', { title, description: desc, schedule_time: time, repeat_type: repeat })
    .then(() => { toast('Schedule created!', 'success'); loadSchedules(); })
    .catch(() => toast('Failed to create schedule', 'error'));
});

async function deleteSchedule(id) {
  if (!confirm('Delete this schedule?')) return;
  await API.del('/api/schedules/' + id);
  toast('Schedule deleted', 'success');
  loadSchedules();
}

// ===== Schedule Alert Checker =====
async function checkDueSchedules() {
  try {
    const { data } = await API.get('/api/schedules/due');
    for (const s of data) {
      toast('REMINDER: ' + s.title, 'info');
      speakText('Reminder: ' + s.title);
      // Show browser notification if permitted
      if (Notification.permission === 'granted') {
        new Notification('AI Brain Reminder', { body: s.title, icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">\uD83D\uDD14</text></svg>' });
      }
      // Deactivate so it doesn't re-alert
      if (s.repeat_type === 'none') {
        await API.put('/api/schedules/' + s.id, { ...s, is_active: 0 });
      } else {
        // Reschedule for next occurrence
        const dt = new Date(s.schedule_time);
        if (s.repeat_type === 'daily') dt.setDate(dt.getDate() + 1);
        else if (s.repeat_type === 'weekly') dt.setDate(dt.getDate() + 7);
        await API.put('/api/schedules/' + s.id, { ...s, schedule_time: dt.toISOString().slice(0, 16) });
      }
    }
  } catch (e) { /* silent */ }
}

// Request notification permission
if ('Notification' in window && Notification.permission === 'default') {
  Notification.requestPermission();
}

// ===== Settings =====
async function loadSettings() {
  try {
    const { data } = await API.get('/api/settings');
    document.getElementById('settings-provider').value = data.provider || 'google';
    document.getElementById('settings-ollama-model').value = data.ollama_model || 'llama3:8b';
    document.getElementById('settings-google-model').value = data.google_model || 'gemini-2.0-flash';
    document.getElementById('settings-google-key').placeholder = data.google_api_key && data.google_api_key.includes('...') ? data.google_api_key : 'AIza...';
  } catch (e) { console.error('Load settings error:', e); }
}

document.getElementById('save-settings-btn').addEventListener('click', async () => {
  const payload = {
    provider: document.getElementById('settings-provider').value,
    ollama_model: document.getElementById('settings-ollama-model').value,
    google_model: document.getElementById('settings-google-model').value,
  };
  const googleKey = document.getElementById('settings-google-key').value.trim();
  if (googleKey) payload.google_api_key = googleKey;

  try {
    await API.put('/api/settings', payload);
    toast('Settings saved!', 'success');
    document.getElementById('settings-status').textContent = 'Saved!';
    setTimeout(() => document.getElementById('settings-status').textContent = '', 2000);
    checkApiHealth();
  } catch (e) { toast('Failed to save settings', 'error'); }
});

// ===== API Health Check =====
async function checkApiHealth() {
  try {
    const r = await fetch('/api/health');
    const data = await r.json();
    const ok = data.status === 'ok';
    document.getElementById('api-status-dot').classList.toggle('connected', ok);
    const providerName = { ollama: 'Ollama', google: 'Gemini' }[data.provider] || data.provider;
    document.getElementById('api-status-text').textContent = ok ? `${providerName} Active` : 'System Error';
  } catch {
    document.getElementById('api-status-dot').classList.remove('connected');
    document.getElementById('api-status-text').textContent = 'Offline';
  }
}

// ===== Init =====
loadDashboard();
checkApiHealth();
setInterval(checkApiHealth, 30000);
setInterval(checkDueSchedules, 30000); // Check for due schedules every 30s
checkDueSchedules(); // Check immediately on load
