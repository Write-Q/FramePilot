'use strict';
/* 帧喵 Frameow · 创作板（/storyboard）页面装饰层
   只做表现层增强：
   1) 给既有节点补充 data-* 标记，供 frameow-storyboard.css 渲染画布、卡带与状态色；
   2) 浮动快捷工具条映射到既有真实按钮（.click()），不新增任何业务动作；
   3) 在选中镜头卡上放一只探头猫（Frameow.peek），切镜 260ms 后出现，每个视口最多一只；
   4) 监听既有 DOM 变化与 framepilot:studio-context 事件，不读取/改写业务状态、不发起请求。
   所有回调都做了保护：业务节点缺失或共享 API 不在时安静跳过。 */
(function () {
  if (window.__frameowStoryboardReady) return;
  window.__frameowStoryboardReady = true;

  var doc = document;
  var win = window;
  var FW = win.Frameow || null;
  var board = doc.getElementById('board');
  if (!board) return;

  function $(id) { return doc.getElementById(id); }
  function $all(selector, scope) { return Array.prototype.slice.call((scope || doc).querySelectorAll(selector)); }
  function safe(fn) { try { return fn(); } catch (error) { /* 装饰失败不打断页面 */ } }
  function pad(number) { return number < 10 ? '0' + number : String(number); }

  /* ---------- 标记映射 ---------- */
  function statusOf(text) {
    text = String(text || '');
    if (/失败/.test(text)) return 'failed';
    if (/结果未知|未知/.test(text)) return 'unknown';
    if (/已取消/.test(text)) return 'cancelled';
    if (/正在|提交中|已提交|执行中|查询/.test(text)) return 'running';
    if (/已生成/.test(text)) return 'succeeded';
    if (/等待|排队/.test(text)) return 'queued';
    return '';
  }

  function markShots() {
    var strip = $('shots');
    if (!strip) return;
    var cards = strip.querySelectorAll('.shot-card');
    for (var index = 0; index < cards.length; index++) {
      var card = cards[index];
      card.dataset.fwIndex = pad(index + 1);
      card.classList.add('fw-shot-card');
    }
  }

  function markMedia() {
    var host = $('media-candidates');
    if (!host) return;
    var cards = host.querySelectorAll('.media-candidate');
    host.dataset.fwCount = String(cards.length);
    for (var index = 0; index < cards.length; index++) {
      var card = cards[index];
      card.classList.add('fw-compare-card');
      card.dataset.fwLabel = String.fromCharCode(65 + (index % 26));
      var title = card.querySelector('strong');
      var text = title ? title.textContent : '';
      card.dataset.fwStatus = statusOf(text);
      card.dataset.fwSelected = /已选用/.test(text) ? 'true' : 'false';
    }
  }

  function markVideoRuns() {
    var host = $('video-runs');
    if (!host) return;
    var items = [];
    for (var node = host.firstElementChild; node; node = node.nextElementSibling) {
      if (node.tagName === 'ARTICLE') items.push(node);
    }
    host.dataset.fwCount = String(items.length);
    for (var index = 0; index < items.length; index++) {
      var item = items[index];
      item.classList.add('fw-run-card');
      item.dataset.fwCard = item.querySelector('video') ? 'video' : 'task';
      var title = item.querySelector('strong');
      item.dataset.fwStatus = statusOf(title ? title.textContent : '');
    }
  }

  function markMonitor() {
    var monitor = doc.querySelector('.shot-monitor');
    var visual = $('monitor-visual');
    if (!monitor || !visual) return;
    monitor.dataset.fwMedia = visual.firstElementChild ? 'image' : 'empty';
  }

  function markBoardState() {
    var top = doc.querySelector('.board-top');
    if (!top) return;
    var state = $('board-state');
    var text = state ? state.textContent : '';
    top.dataset.fwState = /已确认/.test(text) ? 'confirmed'
      : /待确认/.test(text) ? 'pending'
        : /只读|重新交接|尚未确认/.test(text) ? 'readonly' : 'idle';
    var dirty = $('dirty-state');
    top.dataset.fwDirty = dirty && /未保存/.test(dirty.textContent) ? 'true' : 'false';
  }

  /* ---------- 浮动快捷工具条（映射真实按钮） ---------- */
  var toolbar = null;
  var syncing = false;

  function toolbarIcon(name) {
    if (!FW || !FW.brand || typeof FW.brand.icon !== 'function') return null;
    try { return FW.brand.icon(name); } catch (error) { return null; }
  }
  function toolbarButton(label, iconName, handler, sourceId, tone) {
    var button = doc.createElement('button');
    button.type = 'button';
    button.textContent = label;
    if (tone) button.dataset.tone = tone;
    if (sourceId) button.dataset.source = sourceId;
    var icon = toolbarIcon(iconName);
    if (icon) button.insertBefore(icon, button.firstChild);
    button.addEventListener('click', function () { safe(handler); });
    return button;
  }
  function viewTab(index) {
    var tabs = doc.querySelector('.studio-stage-tabs');
    if (!tabs) return null;
    return tabs.children[index] || null;
  }
  function buildToolbar() {
    if (toolbar || !doc.querySelector('.studio-stage-tabs')) return;
    toolbar = doc.createElement('div');
    toolbar.className = 'fw-board-toolbar';
    toolbar.setAttribute('role', 'group');
    toolbar.setAttribute('aria-label', '创作板快捷操作');
    function add(label, glyph, handler, source, tone) {
      toolbar.append(toolbarButton(label, glyph, handler, source, tone));
    }
    add('加镜头', 'compose', function () { var el = $('add-shot'); if (el && !el.disabled) el.click(); }, 'add-shot');
    add('保存版本', 'project', function () { var el = $('save-board'); if (el && !el.disabled) el.click(); }, 'save-board');
    add('导出 JSON', 'script', function () { var el = $('download-board'); if (el && !el.disabled) el.click(); }, 'download-board');
    var sep = doc.createElement('span');
    sep.className = 'fw-board-tool-sep';
    sep.setAttribute('aria-hidden', 'true');
    toolbar.append(sep);
    add('图片候选', 'compare', function () { var tab = viewTab(2); if (tab) tab.click(); }, null, 'view');
    add('审核报告', 'cite', function () { var tab = viewTab(1); if (tab) tab.click(); }, null, 'view');
    add('视频任务', 'edit', function () { var tab = viewTab(3); if (tab) tab.click(); }, null, 'view');
    board.append(toolbar);
  }

  function syncToolbar() {
    if (!toolbar || syncing) return;
    syncing = true;
    try {
      var deck = doc.querySelector('.shot-workspace');
      var hidden = !deck || deck.hidden || board.hidden;
      if (toolbar.hidden !== hidden) toolbar.hidden = hidden;
      $all('button[data-source]', toolbar).forEach(function (button) {
        var source = $(button.dataset.source);
        var disabled = !source || source.disabled;
        if (button.disabled !== disabled) button.disabled = disabled;
      });
      $all('button[data-tone="view"]', toolbar).forEach(function (button) {
        button.disabled = !doc.querySelector('.studio-stage-tabs');
      });
    } finally {
      syncing = false;
    }
  }

  function refreshAll() {
    safe(markShots);
    safe(markMedia);
    safe(markVideoRuns);
    safe(markMonitor);
    safe(markBoardState);
    safe(syncToolbar);
  }

  /* ---------- 探头猫 ---------- */
  var peekTimer = 0;
  var settleTimer = 0;
  var peekHost = null;
  var PEEK_SIZE = 72;
  var PEEK_DELAY = 260;

  function selectedCard() {
    var strip = $('shots');
    if (!strip) return null;
    return strip.querySelector('.shot-card[aria-pressed="true"]');
  }
  function peekAllowed() {
    if (win.innerWidth < 768) return null;
    var deck = doc.querySelector('.shot-workspace');
    if (!deck || deck.hidden) return null;
    var workspace = $('studio-workspace');
    if (workspace && !workspace.getClientRects().length) return null;
    if (doc.getElementById('studio-root') && doc.getElementById('studio-root').dataset.mobile === 'assistant') return null;
    var card = selectedCard();
    if (!card || !card.getClientRects().length) return null;
    return card;
  }
  function clearPeek() {
    win.clearTimeout(peekTimer);
    peekTimer = 0;
    peekHost = null;
    if (FW && typeof FW.clearPeek === 'function') safe(FW.clearPeek);
  }
  function placePeek() {
    peekTimer = 0;
    if (!FW || typeof FW.peek !== 'function') return;
    var card = peekAllowed();
    if (!card) { if (peekHost) clearPeek(); return; }
    if (card === peekHost) return;
    clearPeek();
    var wrap = FW.peek(card, { size: PEEK_SIZE });
    peekHost = wrap ? card : null;
  }
  function schedulePeek() {
    win.clearTimeout(peekTimer);
    peekTimer = 0;
    if (!FW || typeof FW.peek !== 'function') return;
    if (win.innerWidth < 768) { if (peekHost) clearPeek(); return; }
    peekTimer = win.setTimeout(function () { safe(placePeek); }, PEEK_DELAY);
  }

  /* ---------- 监听既有 DOM 与事件 ---------- */
  function observe(id, options, handler) {
    var target = $(id);
    if (!target || typeof MutationObserver !== 'function') return;
    var observer = new MutationObserver(function () { safe(handler); });
    observer.observe(target, options);
  }
  observe('shots', { childList: true }, function () {
    markShots();
    syncToolbar();
    schedulePeek();
  });
  observe('media-candidates', { childList: true }, markMedia);
  observe('video-runs', { childList: true }, markVideoRuns);
  observe('monitor-visual', { childList: true }, markMonitor);

  var stateTargets = ['board-state', 'dirty-state'];
  stateTargets.forEach(function (id) {
    var node = $(id);
    if (!node || typeof MutationObserver !== 'function') return;
    new MutationObserver(function () { safe(markBoardState); safe(syncToolbar); }).observe(node, { childList: true, characterData: true, subtree: true });
  });

  doc.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('.studio-stage-tabs')) {
      win.setTimeout(function () { safe(schedulePeek); safe(syncToolbar); }, 0);
    }
    if (target.closest('.studio-mobile-tabs')) {
      win.setTimeout(function () { safe(schedulePeek); safe(syncToolbar); }, 0);
    }
  }, true);

  var strip = $('shots');
  if (strip) strip.addEventListener('scroll', function () {
    if (peekHost) clearPeek();
    win.clearTimeout(settleTimer);
    settleTimer = win.setTimeout(function () { safe(schedulePeek); }, 220);
  }, { passive: true });

  win.addEventListener('resize', function () {
    win.clearTimeout(settleTimer);
    settleTimer = win.setTimeout(function () {
      safe(clearPeek);
      safe(refreshAll);
      safe(schedulePeek);
    }, 180);
  });
  win.addEventListener('framepilot:studio-context', function () {
    safe(markBoardState);
    safe(syncToolbar);
    safe(schedulePeek);
  });
  doc.addEventListener('frameow:theme', function () { safe(refreshAll); });
  doc.addEventListener('visibilitychange', function () {
    if (doc.hidden) safe(clearPeek);
    else safe(schedulePeek);
  });

  /* ---------- 初始化 ---------- */
  buildToolbar();
  refreshAll();
  schedulePeek();
})();
