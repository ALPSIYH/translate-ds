import assert from 'node:assert/strict';
import { DEFAULTS, normalizeSettings } from '../lib/settings.js';

console.log('settings.js');

assert.equal(DEFAULTS.apiKey, '');
assert.equal(DEFAULTS.autoTranslate, false);
assert.equal(DEFAULTS.baseUrl, 'https://api.deepseek.com');

assert.equal(DEFAULTS.model, 'deepseek-flash', '默认模型应为 deepseek-flash');

// 旧别名自动迁移
assert.equal(normalizeSettings({ model: 'deepseek-chat' }).model, 'deepseek-flash');
assert.equal(normalizeSettings({ model: 'deepseek-reasoner' }).model, 'deepseek-v4-pro');
assert.equal(normalizeSettings({ model: 'gpt-4o-mini' }).model, 'gpt-4o-mini');

// 归一化与夹取
assert.equal(normalizeSettings({ temperature: 9 }).temperature, 2);
assert.equal(normalizeSettings({ temperature: -1 }).temperature, 0);
assert.equal(normalizeSettings({ batchSegments: 0 }).batchSegments, 1);
assert.equal(normalizeSettings({ concurrency: 99 }).concurrency, 8);
assert.equal(normalizeSettings({ accent: 'red' }).accent, DEFAULTS.accent);
assert.equal(normalizeSettings({ accent: '#AABBCC' }).accent, '#AABBCC');
assert.equal(normalizeSettings({ baseUrl: '  ' }).baseUrl, DEFAULTS.baseUrl);
assert.equal(normalizeSettings({ apiKey: '  example-1  ' }).apiKey, 'example-1');
assert.equal(normalizeSettings({ targetLang: 'xx' }).targetLang, 'zh-CN');
assert.equal(normalizeSettings({ fontSize: 9 }).fontSize, 1.3);

// 空字符串不能被当成 0
assert.equal(normalizeSettings({ temperature: '' }).temperature, DEFAULTS.temperature);
assert.equal(normalizeSettings({ batchSegments: '' }).batchSegments, DEFAULTS.batchSegments);
assert.equal(normalizeSettings({ batchChars: '' }).batchChars, DEFAULTS.batchChars);
assert.equal(normalizeSettings({ concurrency: '' }).concurrency, DEFAULTS.concurrency);

// 布尔只认真正的 true
assert.equal(normalizeSettings({ autoTranslate: 'false' }).autoTranslate, false);
assert.equal(normalizeSettings({ autoTranslate: 'true' }).autoTranslate, true);
assert.equal(normalizeSettings({ autoTranslate: true }).autoTranslate, true);

// 页面外壳翻译默认关闭，也接受字符串 true
assert.equal(normalizeSettings({}).translateChrome, false);
assert.equal(normalizeSettings({ translateChrome: 'true' }).translateChrome, true);
assert.equal(normalizeSettings({ translateChrome: true }).translateChrome, true);

// 原型链上的名字不能被当成模型映射
assert.equal(normalizeSettings({ model: 'constructor' }).model, 'constructor');

console.log(`  ok   默认模型 / 旧别名迁移 / 字段夹取`);
console.log('\nsettings.js: all passed');
