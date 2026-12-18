/**
 * background.js 的集成测试：用假的 chrome API + 假 fetch 跑真实的消息处理链路。
 */
import assert from 'node:assert/strict';

const store = { local: {}, session: {} };
const calls = { fetch: [], badge: [] };
let permissionGranted = true;
let handler = null;

const baseSettings = {
  apiKey: 'example-only',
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
};

function okResponse(content) {
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({ choices: [{ message: { content } }] }),
  };
}

globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  calls.fetch.push({ url, body });
  const payload = JSON.parse(body.messages[1].content);
  const translations = {};
  for (const [id, text] of Object.entries(payload)) {
    translations[id] = `译:${text}`;
  }
  return okResponse(JSON.stringify(translations));
};

globalThis.chrome = {
  storage: {
    local: {
      async get(key) {
        return { [key]: store.local[key] };
      },
      async set(values) {
        Object.assign(store.local, values);
      },
    },
    session: {
      async get(key) {
        return { [key]: store.session[key] };
      },
      async set(values) {
        Object.assign(store.session, values);
      },
    },
  },
  permissions: {
    async contains() {
      return permissionGranted;
    },
    async request() {
      return true;
    },
  },
  runtime: {
    lastError: null,
    onMessage: {
      addListener(fn) {
        handler = fn;
      },
    },
    onInstalled: { addListener() {} },
    onStartup: { addListener() {} },
  },
  contextMenus: {
    removeAll(callback) {
      if (callback) callback();
    },
    create(_options, callback) {
      if (callback) callback();
    },
    onClicked: { addListener() {} },
  },
  commands: { onCommand: { addListener() {} } },
  tabs: {
    async query() {
      return [{ id: 1, url: 'https://example.com' }];
    },
    async sendMessage() {
      return { ok: true };
    },
  },
  scripting: {
    async insertCSS() {},
    async executeScript() {},
  },
  action: {
    async setBadgeText(options) {
      calls.badge.push(options);
    },
    async setBadgeBackgroundColor() {},
  },
};

function send(message, sender = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('后台没有响应')), 2000);
    const kept = handler(message, sender, (value) => {
      clearTimeout(timer);
      resolve(value);
    });
    if (kept !== true) {
      clearTimeout(timer);
      resolve(undefined);
    }
  });
}

let passed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures.push({ name, error });
    console.log(`  FAIL ${name}`);
    console.log(`       ${error.message}`);
  }
}

await import('../background.js');
console.log('background.js');

await test('没有 API Key 时返回 NO_KEY', async () => {
  store.local.settings = { ...baseSettings, apiKey: '' };
  const result = await send({
    type: 'itds:translate-batch',
    segments: [{ id: 0, text: 'Hello there' }],
  });
  assert.equal(result.error.code, 'NO_KEY');
  assert.equal(calls.fetch.length, 0);
});

await test('批量翻译：重复句去重、返回 id 映射', async () => {
  store.local.settings = { ...baseSettings };
  calls.fetch.length = 0;
  const result = await send({
    type: 'itds:translate-batch',
    segments: [
      { id: 0, text: 'Good morning' },
      { id: 1, text: 'Good morning' },
      { id: 2, text: 'Good night' },
    ],
  });
  assert.deepEqual(result.translations, {
    0: '译:Good morning',
    1: '译:Good morning',
    2: '译:Good night',
  });
  assert.equal(calls.fetch.length, 1, '重复句应合并成一次请求');
  const payload = JSON.parse(calls.fetch[0].body.messages[1].content);
  assert.equal(Object.keys(payload).length, 2, '只发送两个唯一句子');
});

await test('缓存命中：同样的句子不再请求', async () => {
  calls.fetch.length = 0;
  const result = await send({
    type: 'itds:translate-batch',
    segments: [{ id: 9, text: 'Good morning' }],
  });
  assert.equal(result.translations[9], '译:Good morning');
  assert.equal(calls.fetch.length, 0);
});

await test('翻译缓存持久化到 local，清除后重新请求', async () => {
  await new Promise((resolve) => setTimeout(resolve, 1400));
  assert.ok(store.local.itds_cache_v1, '缓存没有写入 local');
  assert.ok(Object.keys(store.local.itds_cache_v1).length > 0, 'local 缓存为空');

  const cleared = await send({ type: 'itds:clear-cache' });
  assert.equal(cleared.ok, true);
  assert.ok(
    !store.local.itds_cache_v1 || Object.keys(store.local.itds_cache_v1).length === 0,
    'local 缓存没有清空',
  );

  calls.fetch.length = 0;
  const result = await send({
    type: 'itds:translate-batch',
    segments: [{ id: 5, text: 'Good morning' }],
  });
  assert.equal(calls.fetch.length, 1, '清除缓存后应重新请求');
  assert.equal(result.translations[5], '译:Good morning');
});

await test('本机缓存清除失败时不得提示成功', async () => {
  chrome.storage.local.remove = async () => { throw new Error('storage unavailable'); };
  try {
    const result = await send({ type: 'itds:clear-cache' });
    assert.equal(result.error.code, 'CACHE_CLEAR');
    assert.notEqual(result.ok, true);
  } finally {
    delete chrome.storage.local.remove;
  }
});

await test('缺少域名权限时返回 NO_PERMISSION', async () => {
  permissionGranted = false;
  const result = await send({
    type: 'itds:translate-batch',
    segments: [{ id: 0, text: 'Permission check text' }],
  });
  permissionGranted = true;
  assert.equal(result.error.code, 'NO_PERMISSION');
  assert.equal(result.error.pattern, 'https://api.deepseek.com/*');
});

await test('临时翻译拒绝超长输入', async () => {
  const result = await send({ type: 'itds:quick', text: 'x'.repeat(6001) });
  assert.equal(result.error.code, 'TOO_LONG');
});

await test('临时翻译自动判断方向', async () => {
  calls.fetch.length = 0;
  const chinese = await send({ type: 'itds:quick', text: '你好，今天怎么样？' });
  assert.equal(chinese.target, 'en');
  assert.ok(calls.fetch[0].body.messages[0].content.includes('English'));

  const english = await send({ type: 'itds:quick', text: 'How are you today?' });
  assert.equal(english.target, 'zh-CN');
  assert.ok(calls.fetch[1].body.messages[0].content.includes('简体中文'));
});

await test('ensure-content 在内容脚本已就绪时返回 ok', async () => {
  const result = await send({ type: 'itds:ensure-content', tabId: 7 });
  assert.equal(result.ok, true);
});

await test('页面状态更新角标', async () => {
  calls.badge.length = 0;
  await send({ type: 'itds:page-state', active: true }, { tab: { id: 7 } });
  assert.equal(calls.badge.at(-1).tabId, 7);
  assert.equal(calls.badge.at(-1).text, '译');

  await send({ type: 'itds:page-state', active: false }, { tab: { id: 7 } });
  assert.equal(calls.badge.at(-1).text, '');
});

await test('测试连接返回示例译文', async () => {
  const result = await send({
    type: 'itds:test-connection',
    settings: { ...baseSettings },
  });
  assert.ok(result.translation.startsWith('译:'), result.translation);
  assert.ok(result.ms >= 0);
  assert.equal(result.model, 'deepseek-flash');
});

await test('content 设置只暴露展示字段', async () => {
  const settings = await send({ type: 'itds:content-settings' });
  assert.equal(settings.targetLang, 'zh-CN');
  assert.equal(settings.apiKey, undefined);
  assert.equal(settings.concurrency, 3);
});

console.log(`\nbackground.js: ${passed} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
