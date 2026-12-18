import { DEFAULTS, getSettings, saveSettings, normalizeSettings, LANGUAGES } from './lib/settings.js';
import { originPattern } from './lib/api.js';

const hasChrome = typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
const IS_SAFARI = /^((?!chrome|chromium|crios|edg|opr|android).)*safari/i.test(
  navigator.userAgent,
);

const MODEL_PRESETS = new Set(['deepseek-flash', 'deepseek-v4-pro']);

const fields = {
  form: document.getElementById('settings-form'),
  apiKey: document.getElementById('api-key'),
  toggleKey: document.getElementById('toggle-key'),
  model: document.getElementById('model'),
  modelCustom: document.getElementById('model-custom'),
  baseUrl: document.getElementById('base-url'),
  targetLang: document.getElementById('target-lang'),
  temperature: document.getElementById('temperature'),
  autoTranslate: document.getElementById('auto-translate'),
  translateChrome: document.getElementById('translate-chrome'),
  accent: document.getElementById('accent'),
  accentValue: document.getElementById('accent-value'),
  fontSize: document.getElementById('font-size'),
  fontSizeValue: document.getElementById('font-size-value'),
  batchSegments: document.getElementById('batch-segments'),
  batchChars: document.getElementById('batch-chars'),
  concurrency: document.getElementById('concurrency'),
  clearCache: document.getElementById('clear-cache'),
  test: document.getElementById('test-connection'),
  testResult: document.getElementById('test-result'),
  save: document.getElementById('save'),
  saveStatus: document.getElementById('save-status'),
  shortcutKey: document.getElementById('shortcut-key'),
};

const DEFAULT_ORIGIN = 'https://api.deepseek.com/*';

function fillLanguages() {
  fields.targetLang.replaceChildren();
  for (const language of LANGUAGES) {
    const option = document.createElement('option');
    option.value = language.value;
    option.textContent = language.label;
    fields.targetLang.appendChild(option);
  }
}

function render(settings) {
  fields.apiKey.value = settings.apiKey || '';
  if (MODEL_PRESETS.has(settings.model)) {
    fields.model.value = settings.model;
    fields.modelCustom.value = '';
    fields.modelCustom.hidden = true;
  } else {
    fields.model.value = '__custom';
    fields.modelCustom.value = settings.model;
    fields.modelCustom.hidden = false;
  }
  fields.baseUrl.value = settings.baseUrl;
  fields.targetLang.value = settings.targetLang;
  fields.temperature.value = String(settings.temperature);
  fields.autoTranslate.checked = Boolean(settings.autoTranslate);
  fields.translateChrome.checked = Boolean(settings.translateChrome);
  fields.accent.value = settings.accent;
  fields.accentValue.textContent = settings.accent;
  fields.fontSize.value = String(settings.fontSize);
  fields.fontSizeValue.textContent = `${Number(settings.fontSize).toFixed(2)}×`;
  fields.batchSegments.value = String(settings.batchSegments);
  fields.batchChars.value = String(settings.batchChars);
  fields.concurrency.value = String(settings.concurrency);
}

function numberOrUndefined(field) {
  const raw = field.value.trim();
  return raw === '' ? undefined : Number(raw);
}

function readForm() {
  const customModel = fields.model.value === '__custom';
  return normalizeSettings({
    apiKey: fields.apiKey.value,
    model: customModel ? fields.modelCustom.value : fields.model.value,
    baseUrl: fields.baseUrl.value,
    targetLang: fields.targetLang.value,
    temperature: numberOrUndefined(fields.temperature),
    autoTranslate: fields.autoTranslate.checked,
    translateChrome: fields.translateChrome.checked,
    accent: fields.accent.value,
    fontSize: Number(fields.fontSize.value),
    batchSegments: numberOrUndefined(fields.batchSegments),
    batchChars: numberOrUndefined(fields.batchChars),
    concurrency: numberOrUndefined(fields.concurrency),
  });
}

function setStatus(node, text, kind) {
  node.textContent = text;
  node.classList.toggle('is-ok', kind === 'ok');
  node.classList.toggle('is-error', kind === 'error');
}

let saveTimer = 0;

function flashSaveStatus(text, kind) {
  setStatus(fields.saveStatus, text, kind);
  clearTimeout(saveTimer);
  if (kind === 'ok') {
    saveTimer = setTimeout(() => setStatus(fields.saveStatus, '', ''), 2600);
  }
}

function setBusy(button, busy, label) {
  button.disabled = busy;
  if (label) button.textContent = label;
}

function validateBaseUrl(settings) {
  try {
    return { pattern: originPattern(settings.baseUrl) };
  } catch (error) {
    return { error: error.message || 'Base URL 格式不对' };
  }
}

async function onSave() {
  if (fields.model.value === '__custom' && !fields.modelCustom.value.trim()) {
    flashSaveStatus('请先填写自定义模型 ID', 'error');
    fields.modelCustom.focus();
    return;
  }

  const settings = readForm();
  const checked = validateBaseUrl(settings);
  if (checked.error) {
    flashSaveStatus(checked.error, 'error');
    fields.baseUrl.focus();
    return;
  }

  setBusy(fields.save, true, '保存中…');
  try {
    if (checked.pattern !== DEFAULT_ORIGIN && chrome.permissions?.request) {
      const granted = await chrome.permissions
        .request({ origins: [checked.pattern] })
        .catch(() => false);
      if (!granted) {
        flashSaveStatus('没有授权访问这个 API 域名，设置未保存', 'error');
        return;
      }
    }
    const saved = await saveSettings(settings);
    render(saved);
    flashSaveStatus('已保存', 'ok');
  } catch (error) {
    flashSaveStatus(error.message || '保存失败', 'error');
  } finally {
    setBusy(fields.save, false, '保存设置');
  }
}

async function onTest() {
  if (fields.model.value === '__custom' && !fields.modelCustom.value.trim()) {
    setStatus(fields.testResult, '先填写自定义模型 ID', 'error');
    fields.modelCustom.focus();
    return;
  }

  const settings = readForm();
  if (!settings.apiKey) {
    setStatus(fields.testResult, '先填写 API Key 再测试', 'error');
    fields.apiKey.focus();
    return;
  }

  const checked = validateBaseUrl(settings);
  if (checked.error) {
    setStatus(fields.testResult, checked.error, 'error');
    return;
  }

  const granted = chrome.permissions?.contains
    ? await chrome.permissions.contains({ origins: [checked.pattern] }).catch(() => false)
    : true;
  if (!granted) {
    setStatus(fields.testResult, '先点「保存设置」授权这个域名，再测试', 'error');
    return;
  }

  setBusy(fields.test, true, '测试中…');
  setStatus(fields.testResult, '正在请求翻译服务…', '');
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'itds:test-connection',
      settings,
    });
    if (response?.error) {
      throw Object.assign(new Error(response.error.message), response.error);
    }
    setStatus(
      fields.testResult,
      `连接正常 · ${response.ms}ms · ${response.model} · 示例：${response.translation}`,
      'ok',
    );
  } catch (error) {
    setStatus(fields.testResult, error.message || '连接失败', 'error');
  } finally {
    setBusy(fields.test, false, '测试连接');
  }
}

function bindNav() {
  const links = [...document.querySelectorAll('.side-link')];
  const sections = links
    .map((link) => document.querySelector(link.getAttribute('href')))
    .filter(Boolean);
  if (!links.length || !sections.length) return;

  let ticking = false;

  const update = () => {
    ticking = false;
    const threshold = 140;
    let current = sections[0];

    for (const section of sections) {
      if (section.getBoundingClientRect().top <= threshold) current = section;
    }
    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4) {
      current = sections[sections.length - 1];
    }

    const hash = `#${current.id}`;
    for (const link of links) {
      const active = link.getAttribute('href') === hash;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  };

  const schedule = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  };

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  update();
}

function invalidateTest() {
  setStatus(fields.testResult, '还没测试', '');
}

function bind() {
  fields.form.addEventListener('submit', (event) => {
    event.preventDefault();
    onSave();
  });
  fields.test.addEventListener('click', onTest);

  fields.model.addEventListener('change', () => {
    const custom = fields.model.value === '__custom';
    fields.modelCustom.hidden = !custom;
    if (custom) fields.modelCustom.focus();
  });

  fields.toggleKey.addEventListener('click', () => {
    const showing = fields.apiKey.type === 'text';
    fields.apiKey.type = showing ? 'password' : 'text';
    fields.toggleKey.textContent = showing ? '显示' : '隐藏';
  });

  fields.accent.addEventListener('input', () => {
    fields.accentValue.textContent = fields.accent.value;
  });

  fields.fontSize.addEventListener('input', () => {
    fields.fontSizeValue.textContent = `${Number(fields.fontSize.value).toFixed(2)}×`;
  });

  fields.apiKey.addEventListener('input', invalidateTest);
  fields.baseUrl.addEventListener('input', invalidateTest);
  fields.model.addEventListener('change', invalidateTest);
  fields.modelCustom.addEventListener('input', invalidateTest);
}

async function init() {
  fillLanguages();
  fields.shortcutKey.textContent = isMac ? '⌥A' : 'Alt+A';

  if (IS_SAFARI) {
    const shortcutName = document.getElementById('shortcut-name');
    const shortcutHelp = document.getElementById('shortcut-help');
    if (shortcutName) shortcutName.textContent = '网页内按 ⌥A 翻译 / 还原';
    if (shortcutHelp) {
      shortcutHelp.textContent =
        'Safari 不支持系统级扩展快捷键；在网页内（输入框除外）按 ⌥A 仍然有效。划词翻译：右键「临时翻译」。';
    }
  }

  if (!hasChrome) {
    render({ ...DEFAULTS });
    bindNav();
    return;
  }

  fields.clearCache?.addEventListener('click', async () => {
    const button = fields.clearCache;
    if (button.disabled) return;
    button.disabled = true;
    const label = button.querySelector('#clear-cache-label') || button;
    const original = label.textContent;
    try {
      const response = await chrome.runtime.sendMessage({ type: 'itds:clear-cache' });
      label.textContent = response?.ok ? '已清除' : '清除失败';
    } catch {
      label.textContent = '清除失败';
    }
    setTimeout(() => {
      button.disabled = false;
      label.textContent = original;
    }, 1400);
  });

  bind();
  bindNav();
  if (!IS_SAFARI) {
    try {
      const commands = await chrome.commands.getAll();
      const toggle = commands.find((command) => command.name === 'toggle-page');
      if (!toggle?.shortcut) fields.shortcutKey.textContent = '未绑定';
      else {
        let label = toggle.shortcut
          .replace(/Command/g, '⌘')
          .replace(/MacCtrl/g, '⌃')
          .replace(/Alt/g, isMac ? '⌥' : 'Alt')
          .replace(/Shift/g, '⇧');
        if (isMac) label = label.replace(/\+/g, '');
        fields.shortcutKey.textContent = label;
      }
    } catch {
      /* 预览模式或 API 不可用时保留默认显示 */
    }
  }
  try {
    render(await getSettings());
  } catch (error) {
    render({ ...DEFAULTS });
    flashSaveStatus(error.message || '读取设置失败', 'error');
  }
}

init();
