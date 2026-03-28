/* ═══════════════════════════════════════════════════════
   Threads Keyword Crawler — Frontend Logic
   ═══════════════════════════════════════════════════════ */

const API = '';

// ─── State ───────────────────────────────────────────
let config = {
  keywords: [],
  lineChannelToken: '',
  lineUserId: '',
  cronInterval: '*/30 * * * *',
  fuzzyThreshold: 0.4,
};

let currentMode = 'fuzzy';

// ─── DOM References ──────────────────────────────────
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const els = {
  keywordInput: $('#keywordInput'),
  addKeywordBtn: $('#addKeywordBtn'),
  keywordList: $('#keywordList'),
  keywordCount: $('#keywordCount'),
  matchToggle: $('#matchToggle'),
  lineTokenInput: $('#lineTokenInput'),
  lineUserIdInput: $('#lineUserIdInput'),
  toggleTokenVisibility: $('#toggleTokenVisibility'),
  testLineBtn: $('#testLineBtn'),
  lineTestResult: $('#lineTestResult'),
  cronSelect: $('#cronSelect'),
  fuzzyThreshold: $('#fuzzyThreshold'),
  thresholdValue: $('#thresholdValue'),
  saveConfigBtn: $('#saveConfigBtn'),
  searchNowBtn: $('#searchNowBtn'),
  refreshResultsBtn: $('#refreshResultsBtn'),
  resultsContainer: $('#resultsContainer'),
  leaderboardContainer: $('#leaderboardContainer'),
  updateFreqDisplay: $('#updateFreqDisplay'),
  lastUpdateDisplay: $('#lastUpdateDisplay'),
  statusDot: $('#statusDot'),
  statusText: $('#statusText'),
  toastContainer: $('#toastContainer'),
};

// ─── Init ────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  await loadConfig();
  await loadResults();
  bindEvents();
});

// ─── API Calls ───────────────────────────────────────
async function apiFetch(url, options = {}) {
  try {
    const res = await fetch(API + url, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    return await res.json();
  } catch (err) {
    console.error('API Error:', err);
    showToast('連線失敗，請確認伺服器已啟動', 'error');
    throw err;
  }
}

async function loadConfig() {
  try {
    const data = await apiFetch('/api/config');
    config = { ...config, ...data };
    renderKeywords();
    els.lineTokenInput.value = config.lineChannelToken || '';
    els.lineUserIdInput.value = config.lineUserId || '';
    els.cronSelect.value = config.cronInterval || '*/30 * * * *';
    els.fuzzyThreshold.value = config.fuzzyThreshold ?? 0.4;
    els.thresholdValue.textContent = config.fuzzyThreshold ?? 0.4;
    updateFreqText();
  } catch {}
}

async function saveConfig() {
  config.lineChannelToken = els.lineTokenInput.value.trim();
  config.lineUserId = els.lineUserIdInput.value.trim();
  config.cronInterval = els.cronSelect.value;
  config.fuzzyThreshold = parseFloat(els.fuzzyThreshold.value);

  try {
    await apiFetch('/api/config', {
      method: 'POST',
      body: JSON.stringify(config),
    });
    updateFreqText();
    showToast('設定已儲存 ✓', 'success');
  } catch {
    showToast('儲存失敗', 'error');
  }
}

function updateFreqText() {
  const select = els.cronSelect;
  if(select && select.options[select.selectedIndex]) {
    els.updateFreqDisplay.textContent = `🔄 更新頻率：${select.options[select.selectedIndex].text}`;
  } else {
    els.updateFreqDisplay.textContent = '🔄 更新頻率：每 30 分鐘';
  }
}

async function loadResults() {
  try {
    const results = await apiFetch('/api/results');
    renderResults(results);
  } catch {}
}

// ─── Event Binding ───────────────────────────────────
function bindEvents() {
  // Add keyword
  els.addKeywordBtn.addEventListener('click', addKeyword);
  els.keywordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addKeyword();
  });

  // Match toggle
  els.matchToggle.querySelectorAll('.toggle-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      els.matchToggle.querySelectorAll('.toggle-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentMode = btn.dataset.value;
    });
  });

  // Token visibility
  els.toggleTokenVisibility.addEventListener('click', () => {
    const input = els.lineTokenInput;
    input.type = input.type === 'password' ? 'text' : 'password';
  });

  // Test LINE
  els.testLineBtn.addEventListener('click', testLine);

  // Threshold slider
  els.fuzzyThreshold.addEventListener('input', () => {
    els.thresholdValue.textContent = els.fuzzyThreshold.value;
  });

  // Save config
  els.saveConfigBtn.addEventListener('click', saveConfig);

  // Search now
  els.searchNowBtn.addEventListener('click', runSearch);

  // Refresh results
  els.refreshResultsBtn.addEventListener('click', loadResults);
}

// ─── Keywords ────────────────────────────────────────
function addKeyword() {
  const text = els.keywordInput.value.trim();
  if (!text) {
    showToast('請輸入關鍵字', 'error');
    els.keywordInput.focus();
    return;
  }

  // Check duplicate
  if (config.keywords.some((k) => k.text === text && k.mode === currentMode)) {
    showToast('此關鍵字已存在', 'error');
    return;
  }

  config.keywords.push({ text, mode: currentMode });
  els.keywordInput.value = '';
  els.keywordInput.focus();
  renderKeywords();
  showToast(`已新增關鍵字「${text}」`, 'success');
}

function removeKeyword(index) {
  const removed = config.keywords.splice(index, 1);
  renderKeywords();
  showToast(`已移除「${removed[0]?.text}」`, 'info');
}

function renderKeywords() {
  if (config.keywords.length === 0) {
    els.keywordList.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon">📋</span>
        <p>尚無關鍵字，請添加您想監控的字詞</p>
      </div>`;
    els.keywordCount.textContent = '0';
    return;
  }

  els.keywordCount.textContent = config.keywords.length;
  els.keywordList.innerHTML = config.keywords
    .map(
      (kw, idx) => `
      <div class="keyword-item">
        <span class="keyword-text">${escapeHtml(kw.text)}</span>
        <span class="keyword-mode ${kw.text.startsWith('@') ? 'account' : kw.mode}">${kw.text.startsWith('@') ? '鎖定' : (kw.mode === 'fuzzy' ? '模糊' : '精準')}</span>
        <button class="keyword-delete" onclick="removeKeyword(${idx})" title="刪除">✕</button>
      </div>`
    )
    .join('');
}

// ─── LINE Test ───────────────────────────────────────
async function testLine() {
  const channelToken = els.lineTokenInput.value.trim();
  const userId = els.lineUserIdInput.value.trim();
  if (!channelToken || !userId) {
    showToast('請填入 Channel Access Token 和 User ID', 'error');
    return;
  }

  els.testLineBtn.disabled = true;
  els.testLineBtn.innerHTML = '<span class="spinner"></span> 發送中...';

  try {
    const res = await apiFetch('/api/test-line', {
      method: 'POST',
      body: JSON.stringify({ channelToken, userId }),
    });

    if (res.success) {
      els.lineTestResult.className = 'test-result success';
      els.lineTestResult.textContent = '✅ 測試通知已成功發送！請檢查 LINE 訊息。';
    } else {
      els.lineTestResult.className = 'test-result error';
      els.lineTestResult.textContent = '❌ 發送失敗，請確認 Token 是否正確。';
    }
  } catch {
    els.lineTestResult.className = 'test-result error';
    els.lineTestResult.textContent = '❌ 連線失敗';
  }

  els.testLineBtn.disabled = false;
  els.testLineBtn.innerHTML = '📨 測試發送';
}

// ─── Search ──────────────────────────────────────────
async function runSearch() {
  if (config.keywords.length === 0) {
    showToast('請先新增關鍵字', 'error');
    return;
  }

  // Save config first
  await saveConfig();

  setStatus('searching', '搜尋中...');
  els.searchNowBtn.disabled = true;
  els.searchNowBtn.innerHTML = '<span class="spinner"></span> 搜尋中...';

  try {
    const res = await apiFetch('/api/search', { method: 'POST' });

    if (res.success) {
      showToast(
        `搜尋完成！找到 ${res.matchedResults?.length || 0} 筆匹配結果`,
        res.matchedResults?.length > 0 ? 'success' : 'info'
      );
      await loadResults();
    } else {
      showToast('搜尋失敗: ' + (res.error || '未知錯誤'), 'error');
    }
  } catch {
    showToast('搜尋請求失敗', 'error');
  }

  setStatus('ready', '就緒');
  els.searchNowBtn.disabled = false;
  els.searchNowBtn.innerHTML = '🔍 立即搜尋';
}

// ─── Render Results (Cyber Dual-Column) ──────────────────
function renderResults(results) {
  if (!results || results.length === 0) {
    els.resultsContainer.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon">📡</span>
        <p>正等待攔截最新情報...</p>
      </div>`;
    els.leaderboardContainer.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon">📊</span>
        <p>目前無熱度數據</p>
      </div>`;
    els.lastUpdateDisplay.textContent = '🕒 尚未更新';
    return;
  }

  // Find latest search timestamp
  const latestRecord = [...results].sort((a,b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())[0];
  if(latestRecord) {
    els.lastUpdateDisplay.textContent = `🕒 最後更新：${formatTime(latestRecord.timestamp)}`;
  }

  // 1. Flatten all matches from all search history records
  let allMatches = [];
  results.forEach(record => {
    if (record.matches && record.matches.length > 0) {
      allMatches.push(...record.matches);
    }
  });

  // Deduplicate by post URL
  const uniquePostsMap = new Map();
  allMatches.forEach(m => {
    if (m.post && m.post.url && !uniquePostsMap.has(m.post.url)) {
      uniquePostsMap.set(m.post.url, m);
    }
  });
  
  const uniqueMatches = Array.from(uniquePostsMap.values());

  if (uniqueMatches.length === 0) {
    els.resultsContainer.innerHTML = `<div class="empty-state"><p>無匹配結果</p></div>`;
    return;
  }

  // 2. Generate Live Feed (Sorted by recent time)
  const feedMatches = [...uniqueMatches].sort((a, b) => {
    return new Date(b.post.timestamp).getTime() - new Date(a.post.timestamp).getTime();
  }).slice(0, 50); // Limit live feed to top 50 recent

  els.resultsContainer.innerHTML = feedMatches
    .map((m) => `
      <div class="result-card">
        <div class="result-card-header">
          <span class="result-keyword">🎯 ${escapeHtml(m.keyword)}</span>
          <span class="result-mode ${m.matchMode === '模糊比對' ? 'fuzzy' : (m.matchMode === '鎖定帳號' ? 'account' : 'exact')}">${m.matchMode}</span>
          ${m.post?.engagement > 0 ? `<span class="result-engagement">🔥 ${m.post?.engagement}</span>` : ''}
        </div>
        <div class="result-author">👤 ${escapeHtml(m.post?.author || 'Unknown Analyst')}</div>
        <div class="result-time">🕒 ${formatTime(m.post?.timestamp)}</div>
        <div class="result-text">${escapeHtml(summarize(m.post?.text, 250))}</div>
        <div class="result-actions" style="margin-top: 12px;">
          <a class="btn btn-secondary btn-sm result-link" href="${escapeHtml(m.post?.url || '#')}" target="_blank" rel="noopener">
            [ VIEW COMMLINK ] →
          </a>
        </div>
      </div>
    `).join('');

  // 3. Generate Leaderboard (Sorted by Engagement)
  const topMatches = [...uniqueMatches]
    .filter(m => m.post && m.post.engagement)
    .sort((a, b) => (b.post.engagement || 0) - (a.post.engagement || 0))
    .slice(0, 10);

  if (topMatches.length > 0) {
    els.leaderboardContainer.innerHTML = topMatches
      .map((m, idx) => `
        <div class="leader-item">
          <div class="leader-rank">${idx + 1}</div>
          <div class="leader-meta">
            <span class="leader-author">@${escapeHtml(m.post?.author || 'Unknown')}</span>
            <span class="leader-score">🔥 ${m.post?.engagement}</span>
          </div>
          <div class="leader-text">
            ${escapeHtml(summarize(m.post?.text, 60))}
          </div>
        </div>
      `).join('');
  } else {
    els.leaderboardContainer.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon">🧊</span>
        <p>目前無熱榜數據可分析</p>
      </div>`;
  }
}

// ─── Utilities ───────────────────────────────────────
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function summarize(text, maxLen = 200) {
  if (!text) return '（無內容）';
  const cleaned = text.replace(/\s+/g, ' ').trim();
  return cleaned.length > maxLen ? cleaned.substring(0, maxLen) + '...' : cleaned;
}

function formatTime(isoString) {
  try {
    return new Date(isoString).toLocaleString('zh-TW', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoString;
  }
}

function setStatus(state, text) {
  els.statusDot.className = 'status-dot' + (state === 'searching' ? ' searching' : state === 'error' ? ' error' : '');
  els.statusText.textContent = text;
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 3500);
}
