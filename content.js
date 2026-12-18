/**
 * content script：整页双语、进度胶囊、划词临时翻译。
 *
 * 只跑在顶层页面（manifest 未开 all_frames），所有网络请求都交给 background。
 */
(function () {
  'use strict';

  if (window.__ITDS_CONTENT__) return;
  window.__ITDS_CONTENT__ = true;

  const SEG = window.ITDS;
  if (!SEG) return;

  const DEFAULT_DISPLAY = {
    targetLang: 'zh-CN',
    accent: '#3f5efb',
    fontSize: 0.95,
    batchSegments: 8,
    batchChars: 1800,
    concurrency: 3,
    autoTranslate: false,
    translateChrome: false,
  };

  const state = {
    runId: 0,
    active: false,
    running: false,
    total: 0,
    done: 0,
    failed: 0,
    cancelled: false,
    error: null,
  };

  let settings = { ...DEFAULT_DISPLAY };
  let settingsLoaded = false;
  let pill = null;
  let flashText = '';
  let flashTimer = 0;
  let badgeTimer = 0;
  let card = null;
  let cardRequest = 0;
  let lastPointer = { x: 0, y: 0 };
  let observer = null;
  let observerTimer = 0;
  const pendingRoots = new Set();
  let lastToggleAt = 0;
  let pendingSince = 0;
  const PENDING_ROOTS_LIMIT = 300;

  // ---------- 工具 ----------

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function truncate(text, max) {
    const value = String(text || '').trim();
    return value.length > max ? `${value.slice(0, max)}…` : value;
  }

  async function bg(message) {
    let response;
    try {
      response = await chrome.runtime.sendMessage(message);
    } catch (error) {
      throw Object.assign(new Error('和扩展后台失联了，刷新页面再试'), { code: 'NO_BACKGROUND' });
    }
    if (!response) {
      throw Object.assign(new Error('扩展后台没有响应，请重新加载扩展'), { code: 'NO_RESPONSE' });
    }
    if (response.error) {
      throw Object.assign(new Error(response.error.message || '翻译失败'), response.error);
    }
    return response;
  }

  function pageIsDark() {
    const parse = (color) => {
      const match = String(color || '').match(/rgba?\(([^)]+)\)/);
      if (!match) return null;
      const parts = match[1].split(',').map((value) => Number.parseFloat(value));
      const [r, g, b, a = 1] = parts;
      return { r, g, b, a: Number.isFinite(a) ? a : 1 };
    };
    const body = document.body ? parse(getComputedStyle(document.body).backgroundColor) : null;
    const html = parse(getComputedStyle(document.documentElement).backgroundColor);
    const background = body && body.a > 0 ? body : html && html.a > 0 ? html : null;
    if (background) {
      return 0.2126 * background.r + 0.7152 * background.g + 0.0722 * background.b < 128;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function applyStyle() {
    const root = document.documentElement;
    if (!root) return;
    root.style.setProperty('--itds-accent', settings.accent || '#3f5efb');
    root.style.setProperty('--itds-scale', String(settings.fontSize || 0.95));
  }

  async function loadSettings(force) {
    if (settingsLoaded && !force) return settings;
    try {
      settings = { ...DEFAULT_DISPLAY, ...(await bg({ type: 'itds:content-settings' })) };
    } catch {
      settings = { ...DEFAULT_DISPLAY };
    }
    settingsLoaded = true;
    applyStyle();
    return settings;
  }

  function snapshot() {
    return {
      supported: true,
      active: state.active,
      running: state.running,
      total: state.total,
      done: state.done,
      failed: state.failed,
      error: state.error,
    };
  }

  function notifyBadge() {
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => {
      chrome.runtime
        .sendMessage({ type: 'itds:page-state', active: state.active })
        .catch(() => {});
    }, 150);
  }

  // ---------- 进度胶囊 ----------

  function ensurePill() {
    if (pill && pill.isConnected) return pill;
    pill = document.createElement('button');
    pill.id = 'itds-pill';
    pill.type = 'button';
    pill.appendChild(element('span', 'itds-mark', '译'));
    pill.appendChild(element('span', 'itds-text'));
    const action = element('span', 'itds-action', '还原');
    action.addEventListener('click', (event) => {
      if (state.active && !state.running && !state.error && state.failed > 0) {
        event.preventDefault();
        event.stopPropagation();
        retryPage();
      }
    });
    pill.appendChild(action);
    pill.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      restoreAll();
    });
    document.documentElement.appendChild(pill);
    return pill;
  }

  function renderPill() {
    const visible = Boolean(flashText) || state.active || state.running;
    if (!visible) {
      if (pill) pill.hidden = true;
      return;
    }
    const node = ensurePill();
    node.hidden = false;
    node.classList.toggle('itds-dark', pageIsDark());
    node.classList.toggle('itds-busy', state.running);
    const text = node.querySelector('.itds-text');
    const action = node.querySelector('.itds-action');
    if (!text) return;

    if (flashText) {
      text.textContent = flashText;
    } else if (state.error && !state.running) {
      text.textContent = state.error;
    } else if (state.running) {
      text.textContent = `翻译中 ${Math.min(state.done, state.total)} / ${state.total}`;
    } else if (state.failed > 0) {
      text.textContent = `已翻译 ${Math.max(0, state.total - state.failed)} 段 · ${state.failed} 段失败`;
    } else if (state.total === 0) {
      text.textContent = '等待页面新内容…';
    } else {
      text.textContent = `已翻译 ${state.total} 段`;
    }
    const retryable = state.active && !state.running && !state.error && state.failed > 0;
    if (action) {
      action.hidden = Boolean(flashText) || state.running || Boolean(state.error);
      if (!action.hidden) action.textContent = retryable ? '重试' : '还原';
    }
    node.title = state.running
      ? '点击停止并还原'
      : retryable
        ? '点击还原原文；点右侧「重试」再翻译失败段落'
        : '点击还原原文';
  }

  function flash(message, ms = 2800) {
    flashText = message;
    renderPill();
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      flashText = '';
      renderPill();
    }, ms);
  }

  // ---------- 整页翻译 ----------

  function restoreAll() {
    state.runId += 1;
    state.cancelled = true;
    state.active = false;
    state.running = false;
    state.error = null;
    state.failed = 0;
    state.done = 0;
    state.total = 0;
    SEG.removeTranslations(document);
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    clearTimeout(observerTimer);
    pendingRoots.clear();
    if (pill) pill.hidden = true;
    notifyBadge();
  }

  function retryPage() {
    if (state.running) return;
    translatePage().catch(() => {});
  }

  async function translatePage(options = {}) {
    if (state.running) return;

    const runId = ++state.runId;

    // 先把状态置位，消息可以立刻返回，不必等整页翻完。
    state.active = true;
    state.running = true;
    state.cancelled = false;
    state.error = null;
    state.failed = 0;
    state.done = 0;
    state.total = 0;
    renderPill();

    try {
      await loadSettings(true);
      document.documentElement.dataset.itdsTheme = pageIsDark() ? 'dark' : 'light';
      const blocks = SEG.collectBlocks(document.body, {
        targetLang: settings.targetLang,
        maxChars: 6000,
        translateChrome: settings.translateChrome,
      });

      if (runId !== state.runId) return;
      state.total = blocks.length;
      if (blocks.length === 0) {
        state.running = false;
        // 仍保持 active：没有正文的页面（或还没渲染完的 SPA）要等动态补翻。
        state.active = true;
        renderPill();
        if (!options.silent) flash('没有找到需要翻译的正文', 3000);
        notifyBadge();
        watchDynamicContent();
        return;
      }

      await runBatches(blocks, runId);
      if (runId !== state.runId) return;
      state.running = false;

      if (state.cancelled) {
        renderPill();
        notifyBadge();
        return;
      }
      renderPill();
      notifyBadge();
      watchDynamicContent();
    } catch (error) {
      if (runId !== state.runId) return;
      state.running = false;
      state.error = error.message || '翻译失败';
      renderPill();
      notifyBadge();
    }
  }

  async function runBatches(blocks, runId) {
    const items = blocks.map((block, index) => ({
      id: index,
      el: block.el,
      text: block.text,
    }));
    const batches = SEG.makeBatches(items, {
      maxSegments: Math.max(1, settings.batchSegments || 8),
      maxChars: Math.max(200, settings.batchChars || 1800),
    });
    const queue = batches.slice();
    const workerCount = Math.min(queue.length, Math.max(1, settings.concurrency || 3));
    const workers = Array.from({ length: workerCount }, () => runWorker(queue, runId));
    await Promise.all(workers);
  }

  function shouldStopRun(error) {
    const code = error?.code || '';
    return (
      ['NO_KEY', 'NO_PERMISSION', 'HTTP_401', 'HTTP_402', 'BAD_BASE_URL'].includes(code) ||
      code === 'TIMEOUT' ||
      code === 'NETWORK' ||
      code === 'HTTP_429' ||
      /^HTTP_5/.test(code)
    );
  }

  async function runWorker(queue, runId) {
    while (state.runId === runId && !state.cancelled && queue.length > 0) {
      const batch = queue.shift();
      if (!batch) return;
      try {
        const response = await bg({
          type: 'itds:translate-batch',
          targetLang: settings.targetLang,
          pageTitle: document.title,
          segments: batch.map(({ id, text }) => ({ id, text })),
        });
        if (state.runId !== runId || state.cancelled) return;
        for (const item of batch) {
          const translated = response.translations?.[item.id];
          if (typeof translated === 'string' && translated.trim()) {
            if (item.el.isConnected && !item.el.hasAttribute('data-itds-done')) {
              SEG.mountTranslation(item.el, translated, {
                lang: settings.targetLang,
                sourceText: item.text,
              });
            }
          } else {
            state.failed += 1;
          }
        }
      } catch (error) {
        if (state.runId !== runId || state.cancelled) return;

        if (shouldStopRun(error)) {
          state.failed += batch.length;
          if (!state.error) state.error = error.message || '翻译失败';
          state.cancelled = true;
          queue.length = 0;
          return;
        }

        // 整批失败（常见：长摘要导致 JSON 解析失败/截断）时逐段重试，
        // 避免一个坏段把整批（包括能翻的段落）一起拖下水。
        const before = state.failed;
        if (batch.length > 1) {
          for (const item of batch) {
            try {
              const response = await bg({
                type: 'itds:translate-batch',
                targetLang: settings.targetLang,
                pageTitle: document.title,
                segments: [{ id: item.id, text: item.text }],
              });
              const translated = response.translations?.[item.id];
              if (typeof translated !== 'string' || !translated.trim()) {
                state.failed += 1;
                continue;
              }
              if (item.el.isConnected && !item.el.hasAttribute('data-itds-done')) {
                SEG.mountTranslation(item.el, translated, {
                  lang: settings.targetLang,
                  sourceText: item.text,
                });
              }
            } catch (singleError) {
              if (state.runId !== runId || state.cancelled) return;
              state.failed += 1;
              if (shouldStopRun(singleError)) {
                if (!state.error) state.error = singleError.message || '翻译失败';
                state.cancelled = true;
                queue.length = 0;
                return;
              }
            }
          }
        } else {
          state.failed += 1;
        }

        if (state.failed > before && !state.error) {
          state.error = error.message || '翻译失败';
        }
      } finally {
        if (state.runId === runId) {
          state.done += batch.length;
          renderPill();
        }
      }
    }
  }

  async function translateNewContent(roots) {
    if (!state.active || state.running || state.cancelled) return;
    if (!Array.isArray(roots) || roots.length === 0) return;

    document.documentElement.dataset.itdsTheme = pageIsDark() ? 'dark' : 'light';

    // 只扫新加进来的子树，避免信息流/聊天页每 1.2 秒全文档重扫。
    const blocks = [];
    const seen = new Set();
    for (const root of roots) {
      if (!root?.isConnected) continue;
      if (root.closest?.('.itds-translation, #itds-pill, #itds-card')) continue;
      for (const block of SEG.collectBlocks(root, {
        targetLang: settings.targetLang,
        maxChars: 6000,
        translateChrome: settings.translateChrome,
      })) {
        if (seen.has(block.el)) continue;
        seen.add(block.el);
        blocks.push(block);
      }
    }
    if (blocks.length === 0) return;

    const runId = state.runId;
    state.running = true;
    state.error = null;
    state.total += blocks.length;
    renderPill();
    await runBatches(blocks, runId);
    if (runId !== state.runId) return;
    state.running = false;
    if (!state.cancelled) renderPill();
  }

  function flushPendingRoots() {
    observerTimer = 0;
    pendingSince = 0;
    if (!state.active || state.cancelled) {
      pendingRoots.clear();
      return;
    }
    if (state.running) {
      // 正在补翻时不要丢掉新到的节点，等这一轮跑完再处理。
      pendingSince = Date.now();
      observerTimer = setTimeout(flushPendingRoots, 1200);
      return;
    }
    const roots = [...pendingRoots];
    pendingRoots.clear();
    if (roots.length > 0) translateNewContent(roots).catch(() => {});
  }

  /**
   * 新节点 / 变化的文本 → 需要重扫的块。
   * 文本节点（含 textContent 替换产生的）也要处理；已翻译块文本变了要清掉完成标记.
   */
  function enqueueChangedNode(node) {
    if (!node) return false;
    const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    if (!el || el.nodeType !== Node.ELEMENT_NODE || !el.isConnected) return false;
    if (el.closest('.itds-translation, #itds-pill, #itds-card')) return false;

    const done = el.closest('[data-itds-done]');
    const block = el.closest(SEG.BLOCK_SELECTOR);
    const root = done || block || el;
    if (!root || root === document.body) return false;
    if (done) done.removeAttribute('data-itds-done');

    if (pendingRoots.size >= PENDING_ROOTS_LIMIT) {
      // 极端长页/信息流：合并成全页扫一次，避免待处理集合无限增长。
      pendingRoots.clear();
      pendingRoots.add(document.body);
    } else {
      pendingRoots.add(root);
    }
    return true;
  }

  function scheduleFlush() {
    if (!pendingSince) pendingSince = Date.now();
    clearTimeout(observerTimer);
    // 常规 debounce 1.2s；持续流式更新时最多等 3s 也要翻一次，避免饿死。
    const wait = Math.min(1200, Math.max(0, 3000 - (Date.now() - pendingSince)));
    observerTimer = setTimeout(flushPendingRoots, wait);
  }

  function watchDynamicContent() {
    if (observer || !state.active) return;
    observer = new MutationObserver((records) => {
      let relevant = false;
      for (const record of records) {
        if (record.type === 'characterData') {
          if (enqueueChangedNode(record.target)) relevant = true;
          continue;
        }
        for (const node of record.addedNodes) {
          if (enqueueChangedNode(node)) relevant = true;
        }
      }
      if (relevant) scheduleFlush();
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  // ---------- 划词临时翻译 ----------

  function closeCard() {
    cardRequest += 1;
    if (card && card.isConnected) card.remove();
    card = null;
  }

  function buildCard(sourceText) {
    const dark = pageIsDark();
    const root = element('div', dark ? 'itds-dark' : '');
    root.id = 'itds-card';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', '临时翻译');

    const head = element('div', 'itds-card-head');
    const title = element('div', 'itds-card-title');
    title.appendChild(element('span', '', '临时翻译'));
    const dir = element('span', 'itds-card-dir', '识别中…');
    title.appendChild(dir);
    head.appendChild(title);

    const close = element('button', 'itds-card-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', '关闭');
    close.addEventListener('click', closeCard);
    head.appendChild(close);

    const source = element('p', 'itds-card-source');
    source.appendChild(element('span', 'itds-card-source-text', truncate(sourceText, 240)));
    const body = element('div', 'itds-card-body');
    const skeleton = element('div', 'itds-skeleton');
    skeleton.appendChild(element('span'));
    skeleton.appendChild(element('span'));
    skeleton.appendChild(element('span'));
    body.appendChild(skeleton);

    const foot = element('div', 'itds-card-foot');
    const copy = element('button', 'itds-btn itds-btn-primary', '复制译文');
    copy.type = 'button';
    copy.disabled = true;
    const dismiss = element('button', 'itds-btn', '关闭');
    dismiss.type = 'button';
    dismiss.addEventListener('click', closeCard);
    foot.appendChild(copy);
    foot.appendChild(dismiss);

    root.appendChild(head);
    root.appendChild(source);
    root.appendChild(body);
    root.appendChild(foot);
    root._itds = { dir, body, copy, source };

    copy.addEventListener('click', async () => {
      const text = root._itds.translation;
      if (!text) return;
      const ok = await copyText(text);
      copy.textContent = ok ? '已复制' : '复制失败';
      setTimeout(() => {
        if (root.isConnected) copy.textContent = '复制译文';
      }, 1600);
    });

    return root;
  }

  function setCardResult(text, target) {
    if (!card || !card.isConnected) return;
    const { dir, body, copy } = card._itds;
    dir.textContent = target === 'en' ? '译为 English' : '译为中文';
    body.textContent = '';
    body.appendChild(element('p', 'itds-card-text', text));
    card._itds.translation = text;
    copy.disabled = false;
  }

  function setCardError(message) {
    if (!card || !card.isConnected) return;
    const { body, copy, dir } = card._itds;
    dir.textContent = '失败';
    body.textContent = '';
    body.appendChild(element('p', 'itds-card-error', message));
    copy.disabled = true;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand('copy');
        area.remove();
        return ok;
      } catch {
        return false;
      }
    }
  }

  function placeCard(node, anchor) {
    const padding = 12;
    const rect = node.getBoundingClientRect();
    let left = anchor.x - 24;
    let top = anchor.y + 16;
    if (left + rect.width > window.innerWidth - padding) left = window.innerWidth - rect.width - padding;
    if (left < padding) left = padding;
    if (top + rect.height > window.innerHeight - padding) top = anchor.y - rect.height - 16;
    if (top < padding) top = padding;
    node.style.left = `${Math.round(left)}px`;
    node.style.top = `${Math.round(top)}px`;
  }

  async function showSelectionCard(text) {
    const source = String(text || '').trim();
    if (!source) {
      flash('没有选中文字');
      return;
    }
    closeCard();

    const selection = window.getSelection();
    let anchor = { ...lastPointer };
    if (selection && selection.rangeCount > 0) {
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      if (rect && (rect.width || rect.height)) anchor = { x: rect.right, y: rect.bottom };
    }

    card = buildCard(source);
    document.documentElement.appendChild(card);
    placeCard(card, anchor);

    const requestId = cardRequest;
    try {
      const response = await bg({ type: 'itds:quick', text: source });
      if (requestId !== cardRequest) return;
      setCardResult(response.translation, response.target);
    } catch (error) {
      if (requestId !== cardRequest) return;
      setCardError(error.message || '翻译失败');
    }
  }

  // ---------- 消息 ----------

  function isEditableTarget(target) {
    if (!(target instanceof Element)) return false;
    return Boolean(
      target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'),
    );
  }

  function togglePage() {
    const now = Date.now();
    if (now - lastToggleAt < 250) return;
    lastToggleAt = now;
    if (state.active || state.running) restoreAll();
    else translatePage().catch(() => {});
  }

  async function handleMessage(message) {
    switch (message?.type) {
      case 'itds:ping':
        return { ok: true };
      case 'itds:get-state':
        await loadSettings();
        return snapshot();
      case 'itds:toggle':
        togglePage();
        return snapshot();
      case 'itds:translate':
        if (!state.running) translatePage().catch(() => {});
        return snapshot();
      case 'itds:retry':
        if (!state.running) retryPage();
        return snapshot();
      case 'itds:restore':
        restoreAll();
        return snapshot();
      case 'itds:selection':
        showSelectionCard(message.text);
        return { ok: true };
      default:
        return undefined;
    }
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const result = handleMessage(message);
    if (!result || typeof result.then !== 'function') {
      if (result !== undefined) sendResponse(result);
      return false;
    }
    result.then(sendResponse).catch((error) => {
      sendResponse({ error: { message: error.message || '翻译失败', code: error.code } });
    });
    return true;
  });

  document.addEventListener('pointerdown', (event) => {
    lastPointer = { x: event.clientX, y: event.clientY };
  }, true);

  document.addEventListener('pointerdown', (event) => {
    if (!card) return;
    if (card.contains(event.target)) return;
    if (pill && pill.contains(event.target)) return;
    closeCard();
  }, true);

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && card) closeCard();
  }, true);

  // 页面内兜底快捷键：Safari 不支持系统级扩展快捷键，Chrome 的 commands 也可能被占用。
  // Alt/Option + A 切换整页；输入框里不拦截，避免影响打字。
  document.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.code !== 'KeyA') return;
    if (isEditableTarget(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    togglePage();
  }, true);

  loadSettings().then(() => {
    notifyBadge();
    if (settings.autoTranslate) {
      setTimeout(() => {
        if (!state.active && !state.running) translatePage({ silent: true }).catch(() => {});
      }, 900);
    }
  });
})();
