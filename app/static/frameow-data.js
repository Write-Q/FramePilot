/* 帧喵 Frameow · 资料库页（/static/data.html）表现层增强
   仅负责：共享顶栏挂载、「导入资料」定位、左栏搜索框聚焦检索框、
   文档/依据计数与失效标记、状态条语气、原文定位面板。
   导入、检索、问答、固定依据与错误文案仍由 data.html 内既有脚本与 API 负责，这里不改业务数据。 */
'use strict';
(function () {
  function byId(id) { return document.getElementById(id); }

  function node(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function reducedMotion() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }
  function scrollBehavior() { return reducedMotion() ? 'auto' : 'smooth'; }
  function warn(message) {
    if (window.console && console.warn) console.warn('[frameow-data] ' + message);
  }
  function safe(fn) {
    try { fn(); } catch (e) { warn(String(e && e.message ? e.message : e)); }
  }
  function focusWithScroll(target, block) {
    if (!target) return;
    try { target.scrollIntoView({ behavior: scrollBehavior(), block: block || 'center' }); } catch (e) { try { target.scrollIntoView(); } catch (ignore) {} }
    try { target.focus({ preventScroll: true }); } catch (e) { try { target.focus(); } catch (ignore) {} }
  }

  /* ---------- 1. 共享顶栏 + 导入资料 ---------- */
  function revealImporter() {
    var form = byId('importer');
    var details = form && form.querySelector('details');
    if (details) details.open = true;
    focusWithScroll(byId('title'), 'center');
  }

  function mountChrome() {
    var F = window.Frameow;
    if (!F || !F.chrome || typeof F.chrome.mount !== 'function') return;
    if (byId('fw-page-topbar') || document.querySelector('.fw-topbar') || byId('studio-nav')) return;
    var projectId = null;
    try { projectId = new URLSearchParams(location.search).get('project'); } catch (e) {}
    var label = '项目资料';
    if (projectId && F.projects && typeof F.projects.label === 'function') {
      try { label = F.projects.label(projectId, '项目资料') || '项目资料'; } catch (e) {}
    }
    var importButton = node('button', 'fw-primary-action fd-topbar-import');
    importButton.type = 'button';
    importButton.setAttribute('aria-label', '导入资料');
    importButton.title = '导入资料';
    importButton.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg><span>导入资料</span>';
    importButton.addEventListener('click', revealImporter);
    try {
      F.chrome.mount({
        current: 'data',
        stage: 'data',
        projectId: projectId || null,
        projectLabel: label,
        nav: true,
        actions: [importButton]
      });
    } catch (e) {
      // 共享外壳异常不影响页面原有功能
      warn('顶栏挂载失败：' + String(e && e.message ? e.message : e));
    }
  }

  /* ---------- 2. 左栏搜索框：把焦点交给中栏真正的检索框 ---------- */
  function jumpToQuery(event) {
    if (event && event.cancelable) event.preventDefault();
    focusWithScroll(byId('query'), 'center');
  }

  function initSearchProxy() {
    var proxy = byId('source-search');
    if (!proxy) return;
    proxy.addEventListener('pointerdown', jumpToQuery);
    proxy.addEventListener('focus', jumpToQuery);
    proxy.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') jumpToQuery(event);
    });
  }

  /* ---------- 3. 文档数与依据数：只数真实渲染出来的节点 ---------- */
  function observeSources() {
    var list = byId('sources');
    var count = byId('doc-count');
    if (!list || !count) return;
    function sync() {
      var total = list.querySelectorAll('li').length;
      count.textContent = String(total);
      count.hidden = total === 0;
    }
    sync();
    new MutationObserver(sync).observe(list, { childList: true });
  }

  function observePins() {
    var box = byId('pins');
    var count = byId('pins-count');
    if (!box) return;
    function sync() {
      var rows = box.querySelectorAll('details');
      for (var i = 0; i < rows.length; i++) {
        var summary = rows[i].querySelector('summary');
        var stale = !!summary && summary.textContent.indexOf('（已有新版）') !== -1;
        rows[i].dataset.stale = stale ? 'true' : 'false';
      }
      if (count) {
        count.textContent = String(rows.length);
        count.hidden = rows.length === 0;
      }
    }
    sync();
    new MutationObserver(sync).observe(box, { childList: true });
  }

  /* ---------- 4. 状态条语气与结果空态（文字仍由既有业务脚本写入） ---------- */
  function syncHitsState() {
    var hits = byId('hits');
    if (!hits) return;
    var first = hits.firstElementChild;
    var status = byId('status');
    var statusText = status ? String(status.textContent || '').trim() : '';
    if (first && first.tagName === 'H2') {
      var answer = String(first.textContent || '');
      if (answer.indexOf('依据不足') !== -1) hits.dataset.answer = 'insufficient';
      else if (answer.indexOf('资料回答') !== -1) hits.dataset.answer = 'answered';
      else if (answer.indexOf('自由创作') !== -1) hits.dataset.answer = 'creative';
      else delete hits.dataset.answer;
    } else {
      delete hits.dataset.answer;
    }
    if (!first && statusText === '未找到匹配片段') hits.dataset.state = 'empty';
    else delete hits.dataset.state;
  }

  function observeStatus() {
    var status = byId('status');
    if (!status) return;
    function sync() {
      var text = String(status.textContent || '').trim();
      if (text.indexOf('处理中') === 0) status.dataset.tone = 'busy';
      else if (status.dataset.tone) delete status.dataset.tone;
      syncHitsState();
    }
    sync();
    new MutationObserver(sync).observe(status, { childList: true, characterData: true, subtree: true });
  }

  function observeHits() {
    var hits = byId('hits');
    if (!hits) return;
    new MutationObserver(syncHitsState).observe(hits, { childList: true });
  }

  /* ---------- 5. 原文定位面板：镜像 #reader 对话框里的真实引用 ---------- */
  function initLocate() {
    var reader = byId('reader');
    var caption = byId('caption');
    var original = byId('original');
    var empty = byId('locate-empty');
    var body = byId('locate-body');
    var captionMirror = byId('locate-caption');
    var quoteMirror = byId('locate-quote');
    var reopen = byId('locate-reopen');
    if (!reader || !caption || !original) return;

    function sync() {
      var mark = original.querySelector('mark');
      var quote = mark ? String(mark.textContent || '').trim() : '';
      if (!quote || !empty || !body || !captionMirror || !quoteMirror) return;
      captionMirror.textContent = String(caption.textContent || '');
      quoteMirror.textContent = quote;
      empty.hidden = true;
      body.hidden = false;
    }

    reader.addEventListener('toggle', function () {
      if (reader.open) sync();
    });
    if (reopen) {
      reopen.addEventListener('click', function () {
        if (reader.open) return;
        try { reader.showModal(); } catch (e) {}
      });
    }
  }

  /* ---------- 启动：先请共享层 ready，再挂顶栏；Frameow 缺失时页面照常可用 ---------- */
  function boot() {
    safe(mountChrome);
    safe(initSearchProxy);
    safe(observeSources);
    safe(observePins);
    safe(observeStatus);
    safe(observeHits);
    safe(initLocate);
  }

  var frameow = window.Frameow;
  if (frameow && typeof frameow.ready === 'function') frameow.ready(boot);
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
