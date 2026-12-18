import { getSettings, saveSettings, languageLabel } from './lib/settings.js';
import { detectDirection } from './lib/api.js';

const hasChrome = typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);

const ui = {
  shortcut: document.getElementById('shortcut-hint'),
  targetChip: document.getElementById('target-chip'),
  toggle: document.getElementById('toggle-page'),
  toggleLabel: document.getElementById('toggle-label'),
  retry: document.getElementById('retry-page'),
  progress: document.getElementById('progress'),
  progressBar: document.getElementById('progress-bar'),
  pageStatus: document.getElementById('page-status'),
  quickInput: document.getElementById('quick-input'),
  quickDir: document.getElementById('quick-dir'),
  quickRun: document.getElementById('quick-run'),
  quickClear: document.getElementById('quick-clear'),
  quickCopy: document.getElementById('quick-copy'),
  quickResult: document.getElementById('quick-result'),
  quickStatus: document.getElementById('quick-status'),
  autoToggle: document.getElementById('auto-toggle'),
  notice: document.getElementById('notice'),
  noticeText: document.getElementById('notice-text'),
  noticeAction: document.getElementById('notice-action'),
  modelLabel: document.getElementById('model-label'),
  openOptions: document.getElementById('open-options'),
};

const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
const IS_SAFARI = /^((?!chrome|chromium|crios|edg|opr|android).)*safari/i.test(
  navigator.userAgent,
);
const shortcutLabel = isMac ? '⌥A' : 'Alt+A';

let activeTab = null;
let pageState = { supported: false };
let pollTimer = 0;
let refreshSeq = 0;
let quickBusy = false;
let quickRequestId = 0;
let quickTranslation = '';
let autoSaving = false;
const COPY_LABEL = '复制';

// ---------- 页面状态 ----------

async function sendToTab(tabId, message) {
  return chrome.tabs.sendMessage(tabId, message);
}

async function getState() {
  if (!activeTab?.id) return null;
  try {
    const response = await sendToTab(activeTab.id, { type: 'itds:get-state' });
    // content 的 snapshot 永远带 error 字段（翻译失败信息），不能用它判断失联；
    // 只有 supported === true 才是真的可用页面。
    return response && typeof response === 'object' && response.supported === true ? response : null;
  } catch {
    return null;
  }
}

async function ensureContent(tabId) {
  try {
    const pong = await sendToTab(tabId, { type: 'itds:ping' });
    if (pong?.ok) return true;
  } catch {
    /* 让 background 补注入 */
  }
  try {
    const response = await chrome.runtime.sendMessage({ type: 'itds:ensure-content', tabId });
    return response?.ok === true;
  } catch {
    return false;
  }
}

function setStatus(text) {
  if (ui.pageStatus.textContent !== text) ui.pageStatus.textContent = text;
}

function setPageState(next) {
  pageState = next || { supported: false };

  if (!pageState.supported) {
    ui.toggle.disabled = true;
    ui.toggleLabel.textContent = '此页面不可翻译';
    setStatus('只支持普通网页（http / https）');
    ui.progress.hidden = true;
    ui.retry.hidden = true;
    return;
  }

  ui.toggle.disabled = false;
  if (pageState.running) {
    ui.toggleLabel.textContent = '停止并还原';
    const done = Math.min(pageState.done || 0, pageState.total || 0);
    setStatus(pageState.error || `正在翻译 ${done}/${pageState.total || 0} 段…`);
    ui.progress.hidden = false;
    ui.retry.hidden = true;
    const percent = pageState.total ? (done / pageState.total) * 100 : 0;
    ui.progressBar.style.width = `${Math.max(4, percent)}%`;
  } else if (pageState.active) {
    ui.toggleLabel.textContent = '还原原文';
    const failed = pageState.failed || 0;
    if (pageState.error) {
      setStatus(pageState.error);
    } else if (failed > 0) {
      setStatus(`已翻译 ${Math.max(0, (pageState.total || 0) - failed)} 段，${failed} 段失败`);
    } else if ((pageState.total || 0) === 0) {
      setStatus('没有找到可翻译的正文，页面有新内容会自动补翻');
    } else {
      setStatus(`已翻译全部 ${pageState.total || 0} 段`);
    }
    const canRetry = failed > 0 && !pageState.error;
    ui.retry.hidden = !canRetry;
    ui.retry.textContent = canRetry ? `重试 ${failed} 段失败译文` : '重试失败段落';
    ui.progress.hidden = true;
  } else {
    ui.toggleLabel.textContent = '翻译此页';
    setStatus(
      pageState.error || `未翻译${activeTab?.url ? ` · ${safeHost(activeTab.url)}` : ''}`,
    );
    ui.progress.hidden = true;
    ui.retry.hidden = true;
  }
}

function safeHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

async function refresh() {
  const seq = ++refreshSeq;
  const state = await getState();
  if (seq !== refreshSeq) return;
  if (!state) {
    setPageState({ supported: false });
    stopPolling();
    return;
  }
  setPageState(state);
  if (!state.running) stopPolling();
}

function startPolling() {
  stopPolling();
  pollTimer = setInterval(() => {
    refresh().catch(() => {});
  }, 600);
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = 0;
}

// ---------- 整页按钮 ----------

async function onAutoToggle() {
  if (autoSaving) return;
  const enabled = ui.autoToggle.checked;
  autoSaving = true;
  try {
    await saveSettings({ autoTranslate: enabled });
  } catch (error) {
    ui.autoToggle.checked = !enabled;
    showNotice(error.message || '保存自动翻译设置失败', false);
    autoSaving = false;
    return;
  }
  autoSaving = false;

  if (!enabled) {
    ui.quickStatus.textContent = '';
    return;
  }

  // 当前页立即开始翻；新页面由 content script 读取设置后自动翻。
  if (activeTab?.id && pageState.supported && !pageState.active && !pageState.running) {
    sendToTab(activeTab.id, { type: 'itds:translate' }).catch(() => {});
    setPageState({ ...pageState, active: true, running: true, done: 0, total: 0, error: null });
    startPolling();
  }
}

async function onToggle() {
  if (!activeTab?.id || !pageState.supported) return;

  ui.toggle.disabled = true;
  try {
    if (pageState.active || pageState.running) {
      await sendToTab(activeTab.id, { type: 'itds:restore' }).catch(() => {});
      await refresh();
    } else {
      const ready = await ensureContent(activeTab.id);
      if (!ready) throw new Error('无法在这个页面注入脚本');
      sendToTab(activeTab.id, { type: 'itds:translate' }).catch(() => {});
      setPageState({ ...pageState, active: true, running: true, done: 0, total: 0, error: null });
      startPolling();
    }
  } catch (error) {
    ui.pageStatus.textContent = error.message || '翻译启动失败';
    ui.toggle.disabled = false;
  } finally {
    if (pageState.active) ui.toggle.disabled = false;
  }
}

async function onRetry() {
  if (!activeTab?.id || !pageState.supported) return;
  ui.retry.disabled = true;
  try {
    sendToTab(activeTab.id, { type: 'itds:retry' }).catch(() => {});
    setPageState({
      ...pageState,
      active: true,
      running: true,
      done: 0,
      total: 0,
      failed: 0,
      error: null,
    });
    startPolling();
  } finally {
    ui.retry.disabled = false;
  }
}

// ---------- 临时翻译 ----------

function setQuickBusy(busy) {
  quickBusy = busy;
  ui.quickRun.disabled = busy;
  ui.quickRun.textContent = busy ? '翻译中…' : '翻译';
  if (busy) ui.quickStatus.textContent = '正在请求翻译服务…';
  else if (ui.quickStatus.textContent === '正在请求翻译服务…') ui.quickStatus.textContent = '';
}

function renderQuickLoading() {
  ui.quickResult.replaceChildren();
  const node = document.createElement('p');
  node.className = 'result-placeholder';
  node.textContent = '翻译中…';
  ui.quickResult.appendChild(node);
  ui.quickCopy.disabled = true;
}

function renderQuickResult(text) {
  quickTranslation = text;
  ui.quickResult.replaceChildren();
  const node = document.createElement('p');
  node.className = 'result-text';
  node.textContent = text;
  ui.quickResult.appendChild(node);
  ui.quickCopy.disabled = false;
}

function renderQuickError(message) {
  quickTranslation = '';
  ui.quickResult.replaceChildren();
  const node = document.createElement('p');
  node.className = 'result-error';
  node.textContent = message;
  ui.quickResult.appendChild(node);
  ui.quickCopy.disabled = true;
  ui.quickDir.textContent = '失败';
}

async function runQuick() {
  const text = ui.quickInput.value.trim();
  if (!text || quickBusy) return;

  const requestId = ++quickRequestId;
  setQuickBusy(true);
  hideNotice();
  renderQuickLoading();
  try {
    const response = await chrome.runtime.sendMessage({ type: 'itds:quick', text });
    if (requestId !== quickRequestId) return;
    if (response?.error) {
      const error = Object.assign(new Error(response.error.message), response.error);
      throw error;
    }
    ui.quickDir.textContent = response.target === 'en' ? '中 → 英' : '→ 中文';
    renderQuickResult(response.translation);
    ui.quickStatus.textContent = response.cached ? '命中本地缓存' : '';
  } catch (error) {
    if (requestId !== quickRequestId) return;
    renderQuickError(error.message || '翻译失败');
    if (error.code === 'NO_KEY' || error.code === 'NO_PERMISSION') {
      showNotice(
        error.code === 'NO_KEY'
          ? '还没填写 API Key'
          : '需要授权自定义 API 域名',
        true,
      );
    }
  } finally {
    if (requestId === quickRequestId) setQuickBusy(false);
  }
}

function updateDirectionHint() {
  const text = ui.quickInput.value.trim();
  if (!text) {
    ui.quickDir.textContent = '自动识别';
    return;
  }
  const target = detectDirection(text);
  ui.quickDir.textContent = target === 'en' ? '中 → 英' : '→ 中文';
}

function clearQuick() {
  quickRequestId += 1;
  setQuickBusy(false);
  ui.quickInput.value = '';
  ui.quickInput.focus();
  quickTranslation = '';
  ui.quickCopy.disabled = true;
  ui.quickDir.textContent = '自动识别';
  ui.quickResult.replaceChildren();
  const placeholder = document.createElement('p');
  placeholder.className = 'result-placeholder';
  placeholder.textContent = '译文会显示在这里';
  ui.quickResult.appendChild(placeholder);
  ui.quickStatus.textContent = '';
}

async function copyQuick() {
  if (!quickTranslation) return;
  try {
    await navigator.clipboard.writeText(quickTranslation);
    ui.quickCopy.textContent = '已复制';
    setTimeout(() => {
      ui.quickCopy.textContent = COPY_LABEL;
    }, 1400);
  } catch {
    ui.quickStatus.textContent = '复制失败，请手动选中复制';
  }
}

function showNotice(message, withAction) {
  ui.notice.hidden = false;
  ui.noticeText.textContent = message;
  ui.noticeAction.hidden = !withAction;
}

function hideNotice() {
  ui.notice.hidden = true;
}

function openOptions() {
  chrome.runtime.openOptionsPage();
  window.close();
}

// ---------- 启动 ----------

async function loadShortcutLabel() {
  if (IS_SAFARI) return shortcutLabel;
  try {
    const commands = await chrome.commands.getAll();
    const command = commands.find((item) => item.name === 'toggle-page');
    if (!command || !command.shortcut) return shortcutLabel;
    let label = command.shortcut
      .replace(/Command/g, '⌘')
      .replace(/MacCtrl/g, '⌃')
      .replace(/Alt/g, isMac ? '⌥' : 'Alt')
      .replace(/Shift/g, '⇧');
    if (isMac) label = label.replace(/\+/g, '');
    return label;
  } catch {
    return shortcutLabel;
  }
}

function bindEvents() {
  ui.toggle.addEventListener('click', onToggle);
  ui.retry.addEventListener('click', onRetry);
  ui.autoToggle.addEventListener('change', onAutoToggle);
  ui.openOptions.addEventListener('click', openOptions);
  ui.noticeAction.addEventListener('click', openOptions);

  ui.quickInput.addEventListener('input', updateDirectionHint);
  ui.quickInput.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      runQuick();
    }
  });
  ui.quickRun.addEventListener('click', runQuick);
  ui.quickClear.addEventListener('click', clearQuick);
  ui.quickCopy.addEventListener('click', copyQuick);
}

async function init() {
  ui.shortcut.textContent = shortcutLabel;
  if (!hasChrome) return;

  bindEvents();

  ui.shortcut.textContent = await loadShortcutLabel();
  try {
    const settings = await getSettings();
    ui.targetChip.textContent = languageLabel(settings.targetLang);
    ui.modelLabel.textContent = settings.model;
    ui.autoToggle.checked = Boolean(settings.autoTranslate);
    if (!settings.apiKey) {
      showNotice('还没填写 API Key', true);
    }
  } catch {
    /* 设置读取失败时保留默认文案 */
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tab || null;

  if (!activeTab?.id || !/^https?:/i.test(activeTab.url || '')) {
    setPageState({ supported: false });
    return;
  }

  const ready = await ensureContent(activeTab.id);
  if (!ready) {
    setPageState({ supported: false });
    return;
  }

  await refresh();
  startPolling();
}

init().catch((error) => {
  setPageState({ supported: false });
  ui.pageStatus.textContent = error.message || '初始化失败';
});
