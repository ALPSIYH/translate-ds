/**
 * background service worker：DeepSeek 调用、翻译缓存、快捷键与右键菜单。
 */
import { getSettings, settingsForContent } from './lib/settings.js';
import {
  ApiError,
  originPattern,
  translateSegments,
  translateText,
  detectDirection,
} from './lib/api.js';

const IS_SAFARI = /^((?!chrome|chromium|crios|edg|opr|android).)*safari/i.test(
  navigator.userAgent,
);
const MENU_ID = 'itds-temp-translate';
const PAGE_MENU_ID = 'itds-toggle-page';
const CACHE_KEY = 'itds_cache_v1';
const CACHE_LIMIT = 4000;
const CACHE_MAX_CHARS = 1_500_000;

/** Map<"lang\0原文", 译文>；落到 storage.local，重启浏览器后仍可命中。 */
const cache = new Map();
let cacheReady = null;
let cacheTimer = 0;
let cacheChars = 0;

function ensureCache() {
  if (!cacheReady) cacheReady = loadCache();
  return cacheReady;
}

async function loadCache() {
  try {
    if (!chrome.storage.local) return;
    const stored = await chrome.storage.local.get(CACHE_KEY);
    const entries = stored?.[CACHE_KEY];
    if (entries && typeof entries === 'object') {
      for (const [key, value] of Object.entries(entries)) {
        if (typeof value === 'string' && value) {
          cache.set(key, value);
          cacheChars += key.length + value.length;
        }
      }
    }
  } catch {
    /* local storage 不可用时退化为纯内存缓存 */
  }
}

const cacheKey = (targetLang, text, settings) =>
  `${settings.baseUrl}\u0000${settings.model}\u0000${targetLang}\u0000${text}`;

function dropOldestCacheEntry() {
  const oldest = cache.keys().next().value;
  if (oldest === undefined) return false;
  const value = cache.get(oldest);
  cache.delete(oldest);
  cacheChars -= oldest.length + (value ? value.length : 0);
  return true;
}

function remember(targetLang, text, translation, settings) {
  const key = cacheKey(targetLang, text, settings);
  const previous = cache.get(key);
  if (previous) cacheChars -= key.length + previous.length;

  cache.set(key, translation);
  cacheChars += key.length + translation.length;
  while ((cache.size > CACHE_LIMIT || cacheChars > CACHE_MAX_CHARS) && cache.size > 1) {
    dropOldestCacheEntry();
  }

  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(persistCache, 1200);
}

async function persistCache() {
  cacheTimer = 0;
  if (!chrome.storage.local) return;
  try {
    await chrome.storage.local.set({ [CACHE_KEY]: Object.fromEntries(cache) });
  } catch (error) {
    // 配额不足时保留内存缓存，至少本次浏览器会话内还能命中。
    console.warn('[itds] 翻译缓存写入失败', error);
  }
}

async function clearTranslationCache() {
  await ensureCache();
  clearTimeout(cacheTimer);
  cacheTimer = 0;
  cache.clear();
  cacheChars = 0;
  try {
    if (chrome.storage.local?.remove) await chrome.storage.local.remove(CACHE_KEY);
    else if (chrome.storage.local) await chrome.storage.local.set({ [CACHE_KEY]: {} });
  } catch {
    throw new ApiError('本机翻译缓存未清除，请重试', { code: 'CACHE_CLEAR' });
  }
}

function noKeyError() {
  return new ApiError('还没有填写 API Key：点扩展图标 → 右上角设置', { code: 'NO_KEY' });
}

async function assertPermission(baseUrl) {
  let pattern;
  try {
    pattern = originPattern(baseUrl);
  } catch (error) {
    throw new ApiError(error.message || 'Base URL 无效', { code: 'BAD_BASE_URL' });
  }
  if (IS_SAFARI || !chrome.permissions?.contains) return;
  const granted = await chrome.permissions.contains({ origins: [pattern] }).catch(() => false);
  if (!granted) {
    const error = new ApiError('没有访问这个 API 域名的权限，请在设置页保存一次并授权', {
      code: 'NO_PERMISSION',
    });
    error.pattern = pattern;
    throw error;
  }
}

async function translateBatch(message) {
  const settings = await getSettings();
  if (!settings.apiKey) throw noKeyError();

  const targetLang = message.targetLang || settings.targetLang;
  const pageTitle = typeof message.pageTitle === 'string' ? message.pageTitle.slice(0, 200) : '';
  const segments = (message.segments || []).filter(
    (segment) => segment && typeof segment.text === 'string' && segment.text.trim(),
  );
  if (segments.length === 0) return { translations: {} };

  await ensureCache();
  const translations = {};
  const pending = [];

  for (const segment of segments) {
    const hit = cache.get(cacheKey(targetLang, segment.text, settings));
    if (typeof hit === 'string' && hit) translations[segment.id] = hit;
    else pending.push(segment);
  }

  if (pending.length > 0) {
    // 同一批里重复的句子只请求一次（导航、列表里很常见）。
    const groups = new Map();
    for (const segment of pending) {
      const list = groups.get(segment.text);
      if (list) list.push(segment);
      else groups.set(segment.text, [segment]);
    }
    const unique = [...groups.keys()].map((text, index) => ({ id: index, text }));

    await assertPermission(settings.baseUrl);
    const result = await translateSegments({
      settings: { ...settings, targetLang },
      segments: unique,
      context: { title: pageTitle },
    });

    unique.forEach((item, index) => {
      const value = result.translations[index];
      if (typeof value !== 'string' || !value) return;
      for (const segment of groups.get(item.text)) translations[segment.id] = value;
      remember(targetLang, item.text, value, settings);
    });
  }

  return { translations };
}

async function quickTranslate(message) {
  const settings = await getSettings();
  if (!settings.apiKey) throw noKeyError();

  const text = String(message.text || '').trim();
  if (!text) throw new ApiError('没有要翻译的文字', { code: 'EMPTY_INPUT' });
  if (text.length > 6000) throw new ApiError('一次最多翻译 6000 个字符', { code: 'TOO_LONG' });

  const target = message.target || detectDirection(text);
  await ensureCache();
  const hit = cache.get(cacheKey(target, text, settings));
  if (typeof hit === 'string' && hit) return { translation: hit, target, cached: true };

  await assertPermission(settings.baseUrl);
  const translation = await translateText({ settings, text, targetLang: target });
  remember(target, text, translation, settings);
  return { translation, target, cached: false };
}

async function testConnection(message) {
  const settings = { ...(await getSettings()), ...(message.settings || {}) };
  if (!settings.apiKey) throw noKeyError();
  await assertPermission(settings.baseUrl);

  const started = Date.now();
  const translation = await translateText({
    settings: { ...settings, targetLang: 'zh-CN' },
    text: 'Hello, world. This is a connection test.',
    targetLang: 'zh-CN',
  });
  return { translation, ms: Date.now() - started, model: settings.model };
}

async function setBadge(tabId, active) {
  if (!chrome.action?.setBadgeText) return;
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#3f5efb' });
    await chrome.action.setBadgeText({ tabId, text: active ? '译' : '' });
  } catch {
    /* 页面已关闭之类，忽略 */
  }
}

function serializeError(error) {
  return {
    message: error?.message || '翻译失败',
    code: error?.code || 'UNKNOWN',
    status: error?.status || 0,
    detail: error?.detail || '',
    pattern: error?.pattern || '',
  };
}

async function handleMessage(message, sender) {
  switch (message?.type) {
    case 'itds:clear-cache':
      await clearTranslationCache();
      return { ok: true };
    case 'itds:content-settings': {
      const settings = await getSettings();
      return settingsForContent(settings);
    }
    case 'itds:translate-batch':
      return translateBatch(message);
    case 'itds:quick':
      return quickTranslate(message);
    case 'itds:test-connection':
      return testConnection(message);
    case 'itds:page-state': {
      const tabId = sender?.tab?.id;
      if (typeof tabId === 'number') await setBadge(tabId, Boolean(message.active));
      return { ok: true };
    }
    case 'itds:ensure-content': {
      const tabId = Number(message.tabId);
      if (!Number.isInteger(tabId)) return { ok: false };
      return { ok: await ensureContent(tabId) };
    }
    default:
      return undefined;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const result = handleMessage(message, sender);
  if (!result || typeof result.then !== 'function') {
    if (result !== undefined) sendResponse(result);
    return false;
  }
  result
    .then((value) => sendResponse(value))
    .catch((error) => sendResponse({ error: serializeError(error) }));
  return true;
});

async function pingContent(tabId) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, { type: 'itds:ping' });
    return response?.ok === true;
  } catch {
    return false;
  }
}

async function injectContent(tabId) {
  await chrome.scripting.insertCSS({ target: { tabId }, files: ['content.css'] });
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['lib/segment.js', 'content.js'],
  });
}

async function ensureContent(tabId) {
  if (await pingContent(tabId)) return true;
  if (!chrome.scripting?.executeScript || !chrome.scripting?.insertCSS) return false;

  try {
    await injectContent(tabId);
  } catch {
    return false;
  }
  if (await pingContent(tabId)) return true;

  // 扩展更新/重载后，旧标签页里的 __ITDS_CONTENT__ 守卫可能挡掉补注入。
  // 先把这个守卫复位，再注入一次；旧上下文失效时这样能恢复。
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        try {
          window.__ITDS_CONTENT__ = false;
        } catch {
          /* 忽略 */
        }
      },
    });
    await injectContent(tabId);
  } catch {
    return false;
  }
  return pingContent(tabId);
}

function setupMenus() {
  if (!chrome.contextMenus?.removeAll) return;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      {
        id: PAGE_MENU_ID,
        title: '翻译 / 还原本页',
        contexts: ['page'],
      },
      () => void chrome.runtime.lastError,
    );
    chrome.contextMenus.create(
      {
        id: MENU_ID,
        title: '临时翻译「%s」',
        contexts: ['selection'],
      },
      () => void chrome.runtime.lastError,
    );
  });
}

chrome.runtime.onInstalled?.addListener(setupMenus);
chrome.runtime.onStartup?.addListener(setupMenus);

chrome.contextMenus?.onClicked?.addListener(async (info, tab) => {
  if (!tab?.id) return;

  if (info.menuItemId === PAGE_MENU_ID) {
    if (!(await ensureContent(tab.id))) return;
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'itds:toggle' });
    } catch {
      /* 页面不可用，忽略 */
    }
    return;
  }

  if (info.menuItemId !== MENU_ID) return;
  if (!(await ensureContent(tab.id))) return;
  try {
    await chrome.tabs.sendMessage(tab.id, {
      type: 'itds:selection',
      text: info.selectionText || '',
    });
  } catch {
    /* 页面不可用，忽略 */
  }
});

chrome.commands?.onCommand?.addListener(async (command) => {
  if (command !== 'toggle-page') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  if (!(await ensureContent(tab.id))) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'itds:toggle' });
  } catch {
    /* 忽略 */
  }
});
