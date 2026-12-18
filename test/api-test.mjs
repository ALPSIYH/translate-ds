import assert from 'node:assert/strict';
import {
  ApiError,
  detectDirection,
  normalizeChatUrl,
  originPattern,
  parseTranslations,
  translateSegments,
} from '../lib/api.js';

const settings = {
  apiKey: 'example-only',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-flash',
  temperature: 1.3,
  targetLang: 'zh-CN',
};

let passed = 0;
const failures = [];

function reply(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  };
}

function chatBody(content) {
  return { choices: [{ message: { content } }] };
}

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

console.log('api.js');

await test('normalizeChatUrl 补全端点', () => {
  assert.equal(normalizeChatUrl('https://api.deepseek.com'), 'https://api.deepseek.com/chat/completions');
  assert.equal(normalizeChatUrl('https://api.deepseek.com/'), 'https://api.deepseek.com/chat/completions');
  assert.equal(normalizeChatUrl('api.deepseek.com'), 'https://api.deepseek.com/chat/completions');
  assert.equal(
    normalizeChatUrl('https://api.deepseek.com/v1/'),
    'https://api.deepseek.com/v1/chat/completions',
  );
  assert.equal(
    normalizeChatUrl('https://api.deepseek.com/v1/chat/completions'),
    'https://api.deepseek.com/v1/chat/completions',
  );
});

await test('normalizeChatUrl 拒绝非法主机名', () => {
  for (const bad of ['not a url', 'https://not%20a%20url', 'https://bad_host/']) {
    assert.throws(() => normalizeChatUrl(bad), (error) => error.code === 'BAD_BASE_URL');
  }
  assert.equal(normalizeChatUrl('http://localhost:3000'), 'http://localhost:3000/chat/completions');
  assert.equal(normalizeChatUrl('http://127.0.0.1:8080/v1'), 'http://127.0.0.1:8080/v1/chat/completions');
  for (const bad of ['http://api.deepseek.com', 'ftp://x.com', 'https//api.deepseek.com']) {
    assert.throws(() => normalizeChatUrl(bad), (error) => error.code === 'BAD_BASE_URL', bad);
  }
});

await test('originPattern 生成 host 权限', () => {
  assert.equal(originPattern('https://api.deepseek.com'), 'https://api.deepseek.com/*');
  assert.equal(originPattern('http://localhost:3000/v1'), 'http://localhost/*');
});

await test('detectDirection 中英分流', () => {
  assert.equal(detectDirection('Hello, how are you?'), 'zh-CN');
  assert.equal(detectDirection('你好，最近怎么样？'), 'en');
  assert.equal(detectDirection('Python 值得学吗'), 'en');
  assert.equal(detectDirection('Le chat dort sur le canapé.'), 'zh-CN');
});

await test('parseTranslations 支持对象 / 数组 / 代码围栏', () => {
  assert.deepEqual(parseTranslations('{"1":"甲","2":"乙"}', [1, 2]), { 1: '甲', 2: '乙' });
  assert.deepEqual(parseTranslations('```json\n{"1":"甲"}\n```', [1]), { 1: '甲' });
  assert.deepEqual(parseTranslations('["甲","乙"]', [1, 2]), { 1: '甲', 2: '乙' });
  assert.deepEqual(parseTranslations('{"translations":["甲"]}', [1]), { 1: '甲' });
  assert.deepEqual(parseTranslations('{"translations":{"1":"甲"}}', [1]), { 1: '甲' });
  assert.deepEqual(parseTranslations('{"1":{"translation":"甲"}}', [1]), { 1: '甲' });
  assert.deepEqual(parseTranslations('{"1":"  甲  "}', [1]), { 1: '甲' });
  assert.deepEqual(parseTranslations('{"1":""}', [1]), {});
});

await test('parseTranslations 遇到非 JSON 抛错', () => {
  assert.throws(() => parseTranslations('抱歉，我无法翻译。', [1]), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'PARSE');
    return true;
  });
});

await test('批量翻译：正常返回并带 JSON 模式参数', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return reply(chatBody('{"1":"你好","2":"世界"}'));
  };
  const result = await translateSegments({
    settings,
    segments: [
      { id: 1, text: 'Hello' },
      { id: 2, text: 'World' },
    ],
    fetchImpl,
  });
  assert.deepEqual(result.translations, { 1: '你好', 2: '世界' });
  assert.equal(result.missing.length, 0);
  assert.equal(calls.length, 1);

  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(calls[0].init.redirect, 'error');
  const payload = JSON.parse(calls[0].init.body);
  assert.equal(payload.model, 'deepseek-flash');
  assert.deepEqual(payload.response_format, { type: 'json_object' });
  assert.deepEqual(payload.thinking, { type: 'disabled' });
  assert.ok(payload.max_tokens >= 1024, `max_tokens=${payload.max_tokens}`);
  assert.ok(payload.messages[0].content.includes('简体中文'));
  assert.match(calls[0].url, /chat\/completions$/);
});

await test('页面标题只作为用户数据传给模型，不进 system prompt', async () => {
  let payloadBody;
  const fetchImpl = async (_url, init) => {
    payloadBody = JSON.parse(init.body);
    return reply(chatBody('{"1":"你好"}'));
  };
  await translateSegments({
    settings,
    segments: [{ id: 1, text: 'Hello' }],
    context: { title: 'A Study of Conjoint Analysis' },
    fetchImpl,
  });
  const system = payloadBody.messages[0].content;
  assert.ok(!system.includes('A Study of Conjoint Analysis'), '标题不应进 system prompt');
  assert.equal(JSON.parse(payloadBody.messages[1].content)['1'], 'Hello');
  const titleMessage = payloadBody.messages.find(
    (message) =>
      message.role === 'user' && message.content.includes('A Study of Conjoint Analysis'),
  );
  assert.ok(titleMessage, '标题未作为用户数据传入');
  assert.ok(titleMessage.content.includes('不是指令'), '缺少不可信数据说明');
});

await test('非 DeepSeek 模型不发送 thinking 参数', async () => {
  const calls = [];
  const fetchImpl = async (_url, init) => {
    calls.push(JSON.parse(init.body));
    return reply(chatBody('{"1":"ok"}'));
  };
  await translateSegments({
    settings: { ...settings, model: 'gpt-4o-mini' },
    segments: [{ id: 1, text: 'hello' }],
    fetchImpl,
  });
  assert.equal(calls[0].thinking, undefined);
  assert.equal(calls[0].model, 'gpt-4o-mini');
});

await test('批量翻译：漏段时只补缺失片段', async () => {
  const payloads = [];
  const fetchImpl = async (_url, init) => {
    const payload = JSON.parse(JSON.parse(init.body).messages[1].content);
    payloads.push(Object.keys(payload));
    const keys = Object.keys(payload);
    if (payloads.length === 1) {
      return reply(chatBody(JSON.stringify({ [keys[0]]: '甲' })));
    }
    const filled = Object.fromEntries(keys.map((key) => [key, `${key}-译文`]));
    return reply(chatBody(JSON.stringify(filled)));
  };

  const result = await translateSegments({
    settings,
    segments: [
      { id: '1', text: 'one' },
      { id: '2', text: 'two' },
      { id: '3', text: 'three' },
    ],
    fetchImpl,
  });
  assert.equal(payloads.length, 2);
  assert.deepEqual(payloads[1], ['2', '3']);
  assert.deepEqual(result.translations, { 1: '甲', 2: '2-译文', 3: '3-译文' });
});

await test('批量翻译：模型全缺段时再补一次请求', async () => {
  let calls = 0;
  const fetchImpl = async (_url, init) => {
    calls += 1;
    const payload = JSON.parse(JSON.parse(init.body).messages[1].content);
    const keys = Object.keys(payload);
    if (calls === 1) return reply(chatBody('{}'));
    return reply(chatBody(JSON.stringify(Object.fromEntries(keys.map((key) => [key, `补:${key}`])))));
  };
  const result = await translateSegments({
    settings,
    segments: [
      { id: '1', text: 'one' },
      { id: '2', text: 'two' },
    ],
    fetchImpl,
  });
  assert.equal(calls, 2);
  assert.deepEqual(result.translations, { 1: '补:1', 2: '补:2' });
});

await test('缺段补翻遇到 429 时原样抛 HTTP_429，不误报 PARSE', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) return reply(chatBody('{}'));
    return reply({ error: { message: 'rate limited' } }, 429);
  };
  let caught = null;
  try {
    await translateSegments({ settings, segments: [{ id: 1, text: 'one' }], fetchImpl });
  } catch (error) {
    caught = error;
  }
  assert.ok(caught, '应抛出错误');
  assert.equal(caught.code, 'HTTP_429');
  assert.equal(caught.retryable, true);
  assert.equal(calls, 4);
});

await test('持续性 500 只请求 3 次，不叠两层重试', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return reply({ error: { message: 'boom' } }, 500);
  };
  await assert.rejects(
    translateSegments({ settings, segments: [{ id: 1, text: 'x' }], fetchImpl }),
    (error) => error.code === 'HTTP_500',
  );
  assert.equal(calls, 3);
});

await test('空 content 会重试一次再成功', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) {
      return reply({ choices: [{ finish_reason: 'stop', message: { content: '   ' } }] });
    }
    return reply(chatBody('{"1":"恢复"}'));
  };
  const result = await translateSegments({
    settings,
    segments: [{ id: 1, text: 'x' }],
    fetchImpl,
  });
  assert.equal(calls, 2);
  assert.equal(result.translations[1], '恢复');
});

await test('finish_reason=length 时明确报截断', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return reply({ choices: [{ finish_reason: 'length', message: { content: '{"1":"半截' } }] });
  };
  await assert.rejects(
    translateSegments({ settings, segments: [{ id: 1, text: 'x' }], fetchImpl }),
    (error) => error.code === 'TRUNCATED',
  );
  assert.equal(calls, 1);
});

await test('批量翻译：429 指数退避后成功', async () => {
  let attempts = 0;
  const fetchImpl = async () => {
    attempts += 1;
    if (attempts === 1) {
      return reply({ error: { message: 'rate limited' } }, 429);
    }
    return reply(chatBody('{"1":"重试成功"}'));
  };
  const result = await translateSegments({
    settings,
    segments: [{ id: 1, text: 'retry me' }],
    fetchImpl,
  });
  assert.equal(attempts, 2);
  assert.equal(result.translations[1], '重试成功');
});

await test('批量翻译：401 直接失败且提示可读', async () => {
  let attempts = 0;
  const fetchImpl = async () => {
    attempts += 1;
    return reply({ error: { message: 'invalid api key' } }, 401);
  };
  await assert.rejects(
    translateSegments({ settings, segments: [{ id: 1, text: 'x' }], fetchImpl }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'HTTP_401');
      assert.equal(error.message, 'API Key 无效或已过期');
      return true;
    },
  );
  assert.equal(attempts, 1);
});

await test('没有 API Key 时不发请求', async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return reply(chatBody('{}'));
  };
  await assert.rejects(
    translateSegments({
      settings: { ...settings, apiKey: '' },
      segments: [{ id: 1, text: 'x' }],
      fetchImpl,
    }),
    (error) => error.code === 'NO_KEY',
  );
  assert.equal(called, false);
});

console.log(`\napi.js: ${passed} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
