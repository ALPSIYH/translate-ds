/**
 * 设置读写。只跑在扩展上下文（background / popup / options），content script 通过消息拿。
 */

export const DEFAULTS = Object.freeze({
  apiKey: '',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-flash',
  targetLang: 'zh-CN',
  temperature: 1.3,
  batchSegments: 8,
  batchChars: 1800,
  concurrency: 3,
  accent: '#3f5efb',
  fontSize: 0.95,
  autoTranslate: false,
  translateChrome: false,
});

export const LANGUAGES = Object.freeze([
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'en', label: 'English' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
]);

const STORAGE_KEY = 'settings';

// deepseek-chat / deepseek-reasoner 是旧别名（已标记废弃），读到就升级。
const LEGACY_MODELS = {
  'deepseek-chat': 'deepseek-flash',
  'deepseek-reasoner': 'deepseek-v4-pro',
};

export function languageLabel(value) {
  return (LANGUAGES.find((item) => item.value === value) || LANGUAGES[0]).label;
}

function clampNumber(value, min, max, fallback) {
  if (value === '' || value === null || value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** 把任意来源的设置收敛成合法值，防止界面写入脏数据。 */
export function normalizeSettings(raw) {
  const merged = { ...DEFAULTS, ...(raw || {}) };
  const model = String(merged.model || DEFAULTS.model).trim() || DEFAULTS.model;
  return {
    apiKey: String(merged.apiKey || '').trim(),
    baseUrl: String(merged.baseUrl || DEFAULTS.baseUrl).trim() || DEFAULTS.baseUrl,
    model: Object.hasOwn(LEGACY_MODELS, model) ? LEGACY_MODELS[model] : model,
    targetLang: LANGUAGES.some((l) => l.value === merged.targetLang)
      ? merged.targetLang
      : DEFAULTS.targetLang,
    temperature: clampNumber(merged.temperature, 0, 2, DEFAULTS.temperature),
    batchSegments: Math.round(clampNumber(merged.batchSegments, 1, 20, DEFAULTS.batchSegments)),
    batchChars: Math.round(clampNumber(merged.batchChars, 200, 6000, DEFAULTS.batchChars)),
    concurrency: Math.round(clampNumber(merged.concurrency, 1, 8, DEFAULTS.concurrency)),
    accent: /^#[0-9a-f]{6}$/i.test(merged.accent) ? merged.accent : DEFAULTS.accent,
    fontSize: clampNumber(merged.fontSize, 0.8, 1.3, DEFAULTS.fontSize),
    autoTranslate: merged.autoTranslate === true || merged.autoTranslate === 'true',
    translateChrome: merged.translateChrome === true || merged.translateChrome === 'true',
  };
}

export async function getSettings() {
  const store = await chrome.storage.local.get(STORAGE_KEY);
  return normalizeSettings(store[STORAGE_KEY]);
}

export async function saveSettings(patch) {
  const next = normalizeSettings({ ...(await getSettings()), ...(patch || {}) });
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

/** content script 只需要这几个字段。 */
export function settingsForContent(settings) {
  return {
    targetLang: settings.targetLang,
    accent: settings.accent,
    fontSize: settings.fontSize,
    batchSegments: settings.batchSegments,
    batchChars: settings.batchChars,
    concurrency: settings.concurrency,
    autoTranslate: settings.autoTranslate,
    translateChrome: settings.translateChrome,
  };
}
