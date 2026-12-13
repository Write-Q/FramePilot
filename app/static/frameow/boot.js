/* 帧喵 Frameow · 首帧引导
   1) 在任何样式绘制前恢复主题，避免错误配色闪烁；
   2) 首次冷启动注入可跳过的品牌开屏；失败、减少动态效果、深链接与自动化环境直接进入。
   本脚本必须放在 <head> 中且不使用 defer，保证 <body> 解析前完成。 */
'use strict';
(function () {
  if (window.FrameowBoot) return;
  var THEMES = { sky: 'light', dusk: 'light', bamboo: 'light', sunset: 'light', night: 'dark', gold: 'dark' };
  var THEME_BG = { sky: '#edf3fe', dusk: '#f4eefe', bamboo: '#e5f5ef', sunset: '#fff0e8', night: '#10172a', gold: '#19191d' };
  var KEY = 'framepilot:frameow:theme';
  var SEEN = 'framepilot:frameow:seen';
  var SESSION = 'framepilot:frameow:splash';
  var root = document.documentElement;

  function read(key, area) {
    try { return (area || localStorage).getItem(key); } catch (e) { return null; }
  }
  function write(key, value, area) {
    try { (area || localStorage).setItem(key, value); } catch (e) {}
  }
  function systemTheme() {
    try { return matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'sky'; } catch (e) { return 'sky'; }
  }
  function validTheme(value) { return Object.prototype.hasOwnProperty.call(THEMES, value) ? value : null; }
  function currentTheme() {
    var stored = validTheme(read(KEY));
    return stored || systemTheme();
  }
  function applyTheme(id) {
    var theme = validTheme(id) || systemTheme();
    root.dataset.fwTheme = theme;
    root.dataset.fwScheme = THEMES[theme] || 'light';
    return theme;
  }
  function reduced() {
    try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }
  function automated() {
    if (navigator.webdriver) return true;
    try { return /[?&](?:splash|fw-splash)=0(?:&|$)/.test(location.search); } catch (e) { return false; }
  }
  function forced() {
    try { return /[?&](?:splash|fw-splash)=1(?:&|$)/.test(location.search); } catch (e) { return false; }
  }
  function deeplink() {
    try {
      var params = new URLSearchParams(location.search);
      if (params.has('project') || params.has('board') || params.has('thread')) return true;
      if (location.hash && location.hash.length > 1) return true;
      var allowed = ['/', '/storyboard', '/editing', '/play'];
      return allowed.indexOf(location.pathname) === -1;
    } catch (e) { return false; }
  }
  function hardReload() {
    try {
      var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
      if (nav && (nav.type === 'reload' || nav.type === 'back_forward')) return true;
    } catch (e) {}
    return false;
  }

  var bootTheme = applyTheme(currentTheme());
  var bootOverlay = null;
  // 首绘前的底色：避免跨页导航时出现白屏闪烁（CSS 尚未加载时也有主题底色）。
  try {
    document.documentElement.classList.add('fw-page-boot');
    var early = document.createElement('style');
    early.id = 'fw-early-bg';
    var bg = THEME_BG[bootTheme] || '#edf3fe';
    early.textContent = ':root[data-fw-theme]{background:' + bg + '}html.fw-page-boot body{opacity:0}' +
      '#fw-boot{position:fixed;inset:0;z-index:100;display:grid;place-items:center;background:' + bg + ';pointer-events:none;transition:opacity 180ms ease-out}' +
      '#fw-boot[data-done=true]{opacity:0}' +
      '#fw-boot img{width:46px;height:46px;border-radius:13px;animation:fw-boot-pulse 1.15s ease-in-out infinite}' +
      '@keyframes fw-boot-pulse{0%,100%{transform:scale(1);opacity:.72}50%{transform:scale(1.06);opacity:1}}' +
      '@media(prefers-reduced-motion:reduce){#fw-boot img{animation:none;opacity:.9}}';
    document.documentElement.appendChild(early);
    if (!reduced()) {
      bootOverlay = document.createElement('div');
      bootOverlay.id = 'fw-boot';
      bootOverlay.setAttribute('aria-hidden', 'true');
      var bootIcon = document.createElement('img');
      bootIcon.src = '/static/brand/frameow-app.svg';
      bootIcon.alt = '';
      bootOverlay.appendChild(bootIcon);
      document.documentElement.appendChild(bootOverlay);
    }
  } catch (error) {}
  var state = { theme: bootTheme, scheme: THEMES[bootTheme] || 'light', done: false, fallback: false, mode: null };
  var overlay = null, video = null, timers = [], onDone = [];

  function later(fn, ms) { var id = setTimeout(fn, ms); timers.push(id); return id; }
  function clearTimers() { while (timers.length) clearTimeout(timers.pop()); }

  function criticalStyle() {
    return '#fw-splash{position:fixed;inset:0;z-index:120;display:grid;place-items:center;background:#fff9f1;overflow:hidden;cursor:pointer;transition:opacity 340ms ease-out}' +
      '[data-fw-scheme=dark] #fw-splash{background:#101226}' +
      '#fw-splash[data-state=done]{opacity:0;pointer-events:none}' +
      '#fw-splash .fw-splash-stage{position:relative;width:min(100vw,calc(100dvh * 16 / 9));aspect-ratio:16/9;max-height:100dvh;display:grid;place-items:center}' +
      '#fw-splash video{width:100%;height:100%;object-fit:contain;display:block;background:transparent}' +
      '#fw-splash[data-fallback=true] video{display:none}' +
      '#fw-splash .fw-splash-logo{display:none;flex-direction:column;align-items:center;gap:16px;padding:24px;width:min(420px,72vw);color:#191b3b}' +
      '[data-fw-scheme=dark] #fw-splash .fw-splash-logo{color:#f6f6ff}' +
      '#fw-splash[data-fallback=true] .fw-splash-logo{display:flex}' +
      '#fw-splash .fw-splash-logo img{width:100%;height:auto;max-height:42vh;object-fit:contain}' +
      '[data-fw-scheme=dark] #fw-splash .fw-splash-logo img[data-logo=light]{display:none}' +
      '[data-fw-scheme=light] #fw-splash .fw-splash-logo img[data-logo=dark]{display:none}' +
      '#fw-splash .fw-splash-logo p{margin:0;font-size:12.5px;letter-spacing:.18em;opacity:.55}' +
      '#fw-splash-skip{position:fixed;right:max(20px,env(safe-area-inset-right));bottom:max(20px,env(safe-area-inset-bottom));z-index:121;min-height:40px;padding:8px 16px;border-radius:999px;font:600 12.5px/1.4 "Microsoft YaHei",sans-serif;letter-spacing:.06em;cursor:pointer;border:1px solid rgba(120,120,120,.28);background:rgba(255,255,255,.62);color:#555}' +
      '[data-fw-scheme=dark] #fw-splash-skip{background:rgba(16,18,38,.6);color:#cfd3e8;border-color:rgba(255,255,255,.24)}' +
      '#fw-splash-hint{position:fixed;left:0;right:0;bottom:max(28px,calc(env(safe-area-inset-bottom) + 28px));z-index:121;text-align:center;font:11px/1.5 "Microsoft YaHei",sans-serif;letter-spacing:.14em;opacity:.4;pointer-events:none}' +
      'html[data-fw-splash=on] body{overflow:hidden!important}' +
      '@media(prefers-reduced-motion:reduce){#fw-splash{display:none}}';
  }

  function build() {
    var style = document.createElement('style');
    style.id = 'fw-splash-critical';
    style.textContent = criticalStyle();
    root.appendChild(style);

    overlay = document.createElement('div');
    overlay.id = 'fw-splash';
    overlay.className = 'fw-splash';
    overlay.dataset.state = 'playing';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', '帧喵开场动画');
    overlay.innerHTML =
      '<div class="fw-splash-stage">' +
      '<video muted playsinline preload="auto" aria-hidden="true" tabindex="-1"></video>' +
      '<div class="fw-splash-logo">' +
      '<img data-logo="light" src="/static/brand/frameow-full.svg" alt="帧知喵见 Frameow">' +
      '<img data-logo="dark" src="/static/brand/frameow-dark.svg" alt="帧喵 Frameow">' +
      '<p>帧知喵见 · FRAMEOW</p></div></div>' +
      '<button type="button" id="fw-splash-skip" class="fw-splash-skip">跳过</button>' +
      '<p id="fw-splash-hint" class="fw-splash-hint">点击任意处继续 · ESC 跳过</p>';
    video = overlay.querySelector('video');
    root.appendChild(overlay);
    document.getElementById('fw-splash-skip').addEventListener('click', function (event) {
      event.stopPropagation();
      dismiss('skip');
    });
    overlay.addEventListener('click', function () { dismiss('skip'); });
    document.addEventListener('keydown', function onKey(event) {
      if (event.key === 'Escape') { event.preventDefault(); dismiss('skip'); }
    });
    var skip = document.getElementById('fw-splash-skip');
    setTimeout(function () { try { skip.focus({ preventScroll: true }); } catch (e) {} }, 60);
  }

  function useFallback() {
    if (!overlay || state.done) return;
    state.fallback = true;
    overlay.dataset.fallback = 'true';
    overlay.dataset.hint = 'false';
    try { video.pause(); } catch (e) {}
    // 静态标志停留 1.6 秒，让用户看清品牌后自动进入；点击或 Esc 仍可提前跳过。
    later(function () { dismiss('fallback'); }, 1600);
  }

  function media(theme, scheme, quick) {
    if (quick && scheme === 'dark') return '';
    if (theme === 'bamboo' || theme === 'sunset') return '/static/brand/splash/frameow-light.mp4';
    if (scheme === 'dark') return '/static/brand/splash/frameow-dark.mp4';
    if (quick) return '/static/brand/splash/frameow-quick.mp4';
    return '/static/brand/splash/frameow-light.mp4';
  }

  function play(theme, scheme, quick) {
    var src = media(theme, scheme, quick);
    if (!src) { useFallback(); return; }
    var started = false;
    video.addEventListener('playing', function () { started = true; }, { once: true });
    video.addEventListener('ended', function () { dismiss('end'); }, { once: true });
    video.addEventListener('error', useFallback, { once: true });
    video.src = src;
    var attempt = video.play();
    if (attempt && typeof attempt.catch === 'function') attempt.catch(function () { useFallback(); });
    later(function () { if (!started) useFallback(); }, 2400);
    later(function () { dismiss('timeout'); }, Math.min(quick ? 3200 : 6800, 6800));
  }

  function dismiss(reason) {
    if (!overlay || state.done) return;
    state.done = true;
    state.reason = reason || 'skip';
    write(SESSION, '1', sessionStorage);
    write(SEEN, '1');
    clearTimers();
    try { video.pause(); } catch (e) {}
    root.removeAttribute('data-fw-splash');
    overlay.dataset.state = 'done';
    var node = overlay, skip = document.getElementById('fw-splash-skip');
    if (skip) skip.disabled = true;
    setTimeout(function () {
      try { node.remove(); } catch (e) {}
      var critical = document.getElementById('fw-splash-critical');
      if (critical) critical.remove();
    }, 380);
    document.dispatchEvent(new CustomEvent('frameow:splash-done', { detail: { reason: state.reason } }));
    onDone.splice(0).forEach(function (fn) { try { fn(); } catch (e) {} });
  }

  function shouldShow() {
    if (reduced()) return { show: false, reason: 'reduced-motion' };
    if (automated() && !forced()) return { show: false, reason: 'automated' };
    if (!forced()) {
      if (deeplink()) return { show: false, reason: 'deeplink' };
      if (hardReload()) return { show: false, reason: 'reload' };
      if (read(SESSION, sessionStorage)) return { show: false, reason: 'session' };
    }
    return { show: true, reason: 'first' };
  }

  function start() {
    var decision = shouldShow();
    if (!decision.show) {
      root.dataset.fwSplash = 'off';
      // 深链接、刷新、页内切换等跳过原因也标记本会话，避免同一会话内回首页再次弹开屏。
      write(SESSION, '1', sessionStorage);
      write(SEEN, '1');
      return;
    }
    var firstEver = !read(SEEN);
    state.mode = firstEver || forced() ? 'full' : 'quick';
    root.dataset.fwSplash = 'on';
    build();
    play(bootTheme, state.scheme, state.mode === 'quick');
  }

  window.FrameowBoot = {
    theme: bootTheme,
    scheme: state.scheme,
    themes: THEMES,
    dismiss: dismiss,
    onDone: function (fn) { if (state.done) { try { fn(); } catch (e) {} } else onDone.push(fn); },
    getState: function () { return { theme: state.theme, scheme: state.scheme, mode: state.mode, done: state.done, fallback: state.fallback }; }
  };

  try {
    start();
  } catch (error) {
    root.dataset.fwSplash = 'off';
  }

  // 页面级过渡：DOM 就绪（外壳与首屏脚本已执行）后淡入；最长 2.5s 兜底，避免脚本异常导致白屏。
  function revealPage() {
    try {
      if (!root.classList.contains('fw-page-boot')) return;
      root.classList.remove('fw-page-boot');
      if (reduced()) return;
      root.classList.add('fw-page-in');
      setTimeout(function () { root.classList.remove('fw-page-in'); }, 320);
      if (bootOverlay) {
        var overlay = bootOverlay;
        bootOverlay = null;
        overlay.dataset.done = 'true';
        setTimeout(function () { try { overlay.remove(); } catch (e) {} }, 220);
      }
    } catch (error) {
      root.classList.remove('fw-page-boot');
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', revealPage, { once: true });
  else revealPage();
  setTimeout(revealPage, 2500);
  // 从往返缓存恢复时，清掉离开时的淡出状态。
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return;
    try {
      root.classList.remove('fw-page-boot', 'fw-page-out');
      if (!reduced()) {
        root.classList.add('fw-page-in');
        setTimeout(function () { root.classList.remove('fw-page-in'); }, 320);
      }
    } catch (error) {}
  });
})();
