/* 帧喵 Frameow · 共享交互层
   主题、品牌元素、项目切换、指令面板、探头猫与独立页面顶栏。
   不接管页面业务状态；页面通过 DOM 事件与既有 API 保持自己的流程。 */
'use strict';
window.Frameow = (function () {
  var THEMES = [
    { id: 'sky', name: '晴空蓝', scheme: 'light' },
    { id: 'dusk', name: '暮霞紫', scheme: 'light' },
    { id: 'bamboo', name: '竹影绿', scheme: 'light' },
    { id: 'sunset', name: '落日橙', scheme: 'light' },
    { id: 'night', name: '夜幕蓝', scheme: 'dark' },
    { id: 'gold', name: '黑金', scheme: 'dark' }
  ];
  var THEME_KEY = 'framepilot:frameow:theme';
  var RECENT_KEY = 'framepilot:frameow:recent';
  var SCHEMES = {};
  THEMES.forEach(function (theme) { SCHEMES[theme.id] = theme.scheme; });
  var reduced = matchMedia('(prefers-reduced-motion: reduce)');
  var darkQuery = matchMedia('(prefers-color-scheme: dark)');

  function node(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function icon(name, alt) {
    var img = document.createElement('img');
    img.src = '/static/brand/icons/' + name + '.svg';
    img.alt = alt || '';
    img.width = 20; img.height = 20;
    img.loading = 'lazy'; img.decoding = 'async';
    if (!alt) img.setAttribute('aria-hidden', 'true');
    return img;
  }
  function iconSrc(name) { return '/static/brand/icons/' + name + '.svg'; }
  function iconGlyph(name) {
    return '<img class="fw-icon" src="' + iconSrc(name) + '" alt="" width="20" height="20" aria-hidden="true">';
  }
  function readJSON(key, fallback, area) {
    try { var raw = (area || localStorage).getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
  }
  function writeJSON(key, value, area) {
    try { (area || localStorage).setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  /* ---------- 主题 ---------- */
  function validTheme(id) { return Object.prototype.hasOwnProperty.call(SCHEMES, id) ? id : null; }
  function storedTheme() { try { return validTheme(localStorage.getItem(THEME_KEY)); } catch (e) { return null; } }
  function systemTheme() { return darkQuery.matches ? 'night' : 'sky'; }
  function currentTheme() { return storedTheme() || (document.documentElement.dataset.fwTheme || systemTheme()); }
  function themeMeta(id) { for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i]; return THEMES[0]; }
  function applyTheme(id) {
    var theme = validTheme(id) || systemTheme();
    document.documentElement.dataset.fwTheme = theme;
    document.documentElement.dataset.fwScheme = SCHEMES[theme];
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      try { meta.content = getComputedStyle(document.documentElement).getPropertyValue('--fw-paper').trim() || '#ffffff'; } catch (e) {}
    }
    document.dispatchEvent(new CustomEvent('frameow:theme', { detail: { theme: theme, scheme: SCHEMES[theme] } }));
    return theme;
  }
  function setTheme(id) {
    if (!validTheme(id)) return currentTheme();
    try { localStorage.setItem(THEME_KEY, id); } catch (e) {}
    themeTransition();
    return applyTheme(id);
  }
  function followSystem() {
    try { localStorage.removeItem(THEME_KEY); } catch (e) {}
    themeTransition();
    return applyTheme(systemTheme());
  }
  var themeTimer = null;
  function themeTransition() {
    try {
      if (reduced.matches) return;
      var root = document.documentElement;
      root.classList.add('fw-theme-anim');
      clearTimeout(themeTimer);
      themeTimer = setTimeout(function () { root.classList.remove('fw-theme-anim'); }, 300);
    } catch (e) {}
  }
  darkQuery.addEventListener('change', function () {
    if (!storedTheme()) applyTheme(systemTheme());
  });

  function swatchGrid() {
    var wrap = node('div', 'fw-swatch-grid');
    THEMES.forEach(function (theme) {
      var button = node('button', 'fw-swatch');
      button.type = 'button';
      button.dataset.theme = theme.id;
      button.setAttribute('aria-pressed', String(theme.id === currentTheme()));
      var dot = node('span', 'fw-swatch-dot');
      var preset = {
        sky: ['#3055e9', '#ffffff'], dusk: ['#7741d3', '#ffffff'], bamboo: ['#007568', '#fefffd'],
        sunset: ['#b8351c', '#fffefc'], night: ['#8daaff', '#10172a'], gold: ['#f4bd62', '#19191d']
      }[theme.id];
      dot.style.setProperty('--swatch-pri', preset[0]);
      dot.style.setProperty('--swatch-bg', preset[1]);
      button.append(dot, node('span', '', theme.name), node('span', 'fw-swatch-mode', theme.scheme === 'dark' ? '深色' : '浅色'));
      button.addEventListener('click', function () {
        setTheme(theme.id);
        wrap.querySelectorAll('.fw-swatch').forEach(function (item) {
          item.setAttribute('aria-pressed', String(item.dataset.theme === theme.id));
        });
      });
      wrap.append(button);
    });
    var follow = node('button', 'fw-menu-item');
    follow.type = 'button';
    follow.append(node('span', '', '跟随系统'));
    follow.append(node('span', 'fw-menu-meta', storedTheme() ? '当前已手动选择' : '当前生效'));
    follow.addEventListener('click', function () {
      followSystem();
      wrap.querySelectorAll('.fw-swatch').forEach(function (item) { item.setAttribute('aria-pressed', 'false'); });
      follow.querySelector('.fw-menu-meta').textContent = '当前生效';
    });
    var box = node('div');
    box.append(wrap, follow, node('p', 'fw-theme-note', '主题只改变界面配色；猫、视频和封面保持原色。'));
    return box;
  }

  function themeButton(extraClass) {
    var button = node('button', 'fw-icon-button' + (extraClass ? ' ' + extraClass : ''));
    button.type = 'button';
    button.title = '切换外观主题';
    button.setAttribute('aria-label', '切换外观主题');
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');
    button.innerHTML = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/><circle cx="9" cy="9" r="1.4" fill="currentColor"/><circle cx="15" cy="9" r="1.4" fill="currentColor"/><circle cx="9" cy="15" r="1.4" fill="currentColor"/><circle cx="15" cy="15" r="1.4" fill="currentColor"/></svg>';
    var popover = node('div', 'fw-popover');
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', '外观主题');
    var head = node('div', 'fw-popover-head');
    head.append(node('strong', '', '外观主题'), node('span', '', '六套配色'));
    popover.append(head, swatchGrid());
    document.body.append(popover);
    attachPopover(button, popover, { open: 'false' });
    return button;
  }

  function attachPopover(trigger, popover, options) {
    options = options || {};
    var resizeObserver = null;
    function place() {
      // 独立页面顶栏是 sticky，滚动后 absolute 弹层会跑到视口外；统一改用 fixed 按触发器定位。
      var rect = trigger.getBoundingClientRect();
      popover.style.position = 'fixed';
      popover.style.top = Math.round(rect.bottom + 6) + 'px';
      popover.style.right = Math.max(8, Math.round(innerWidth - rect.right)) + 'px';
      popover.style.left = 'auto';
      popover.style.maxHeight = Math.max(180, innerHeight - rect.bottom - 24) + 'px';
      popover.style.overflow = 'auto';
      popover.style.overscrollBehavior = 'contain';
      // 下方空间不足时翻到触发器上方，避免菜单被视口裁掉。
      window.requestAnimationFrame(function () {
        if (popover.dataset.open !== 'true') return;
        var height = popover.offsetHeight;
        if (rect.bottom + 6 + height > innerHeight - 8 && rect.top > height + 12) {
          popover.style.top = Math.max(8, Math.round(rect.top - height - 6)) + 'px';
        }
      });
    }
    function close() {
      trigger.setAttribute('aria-expanded', 'false');
      popover.dataset.open = 'false';
      document.removeEventListener('pointerdown', onOutside, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', place);
      if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
      if (options.onClose) options.onClose();
    }
    function open() {
      document.querySelectorAll('.fw-popover[data-open=true]').forEach(function (other) {
        if (other !== popover) other.dataset.open = 'false';
      });
      trigger.setAttribute('aria-expanded', 'true');
      place();
      popover.dataset.open = 'true';
      var first = popover.querySelector('button,a,input');
      if (first) setTimeout(function () { try { first.focus({ preventScroll: true }); } catch (e) {} }, 30);
      document.addEventListener('pointerdown', onOutside, true);
      document.addEventListener('keydown', onKey, true);
      window.addEventListener('scroll', onScroll, true);
      window.addEventListener('resize', place);
      if (typeof ResizeObserver === 'function') {
        resizeObserver = new ResizeObserver(function () { if (popover.dataset.open === 'true') place(); });
        resizeObserver.observe(trigger);
      }
      if (options.onOpen) options.onOpen();
    }
    function onOutside(event) {
      if (!popover.contains(event.target) && !trigger.contains(event.target)) close();
    }
    function onKey(event) { if (event.key === 'Escape') { event.preventDefault(); close(); trigger.focus(); } }
    function onScroll(event) {
      // 内部滚动或页面滚动都只跟随触发器重新定位，不打断用户正在展开的菜单。
      if (popover.contains(event.target)) return;
      place();
    }
    trigger.addEventListener('click', function (event) {
      event.preventDefault();
      if (popover.dataset.open === 'true') close(); else open();
    });
    popover.addEventListener('keydown', function (event) {
      if (event.key !== 'Tab') return;
      var items = Array.prototype.filter.call(popover.querySelectorAll('button,a,input'), function (el) { return !el.disabled && el.offsetParent !== null; });
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    return { trigger: trigger, popover: popover, open: open, close: close };
  }

  /* ---------- 品牌 ---------- */
  function brandElement(options) {
    options = options || {};
    var link = node('a', 'studio-brand fw-brand');
    link.href = options.href || '/home';
    link.setAttribute('aria-label', '帧知喵见 Frameow · 项目首页');
    var img = document.createElement('img');
    img.src = '/static/brand/frameow-app.svg';
    img.alt = ''; img.width = 34; img.height = 34; img.decoding = 'async';
    img.setAttribute('aria-hidden', 'true');
    var text = node('span');
    text.append(node('span', 'fw-brand-name', '帧喵'), node('span', 'fw-brand-en', 'Frameow'));
    link.append(img, text);
    return link;
  }
  function fullLogo(alt) {
    var img = document.createElement('img');
    img.src = '/static/brand/frameow-full.svg';
    img.alt = alt || '帧知喵见 Frameow';
    img.decoding = 'async';
    return img;
  }

  /* ---------- 最近项目（仅本机记录，不推断服务端列表） ---------- */
  function recentProjects() {
    var raw = readJSON(RECENT_KEY, []);
    if (!Array.isArray(raw)) return [];
    var seen = {};
    var list = [];
    raw.forEach(function (row) {
      if (!row || typeof row.id !== 'string') return;
      var id = row.id.trim();
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || seen[id]) return;
      seen[id] = true;
      var stage = normalizeStage(row.stage) || '';
      var board = stage && stage !== 'writer' ? String(row.board || '').trim() : '';
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(board)) board = '';
      var at = Number(row.at);
      list.push({ id: id, label: String(row.label || '').trim().slice(0, 60), stage: stage, board: board, at: Number.isFinite(at) ? at : 0 });
    });
    list.sort(function (a, b) { return b.at - a.at; });
    return list.slice(0, 8);
  }
  var PROJECT_STAGES = ['writer', 'board', 'data', 'editing'];
  function normalizeStage(stage) {
    stage = String(stage || '');
    if (stage === 'storyboard') return 'board';
    return PROJECT_STAGES.indexOf(stage) >= 0 ? stage : '';
  }
  function rememberProject(info) {
    if (!info || !info.id) return;
    var id = String(info.id);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return;
    var existing = recentProjects().filter(function (row) { return row.id === id; })[0] || null;
    var label = String(info.label || info.project_label || '').trim().slice(0, 60) || (existing && existing.label) || '';
    var stage = normalizeStage(info.stage) || (existing && normalizeStage(existing.stage)) || 'writer';
    var board = '';
    if (stage !== 'writer') {
      board = String(info.board || info.storyboard_id || '').trim();
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(board)) board = '';
    }
    var list = recentProjects().filter(function (row) { return row.id !== id; });
    list.unshift({ id: id, label: label, stage: stage, board: board, at: Date.now() });
    writeJSON(RECENT_KEY, list.slice(0, 8));
  }
  function projectLabel(projectId, fallback) {
    if (!projectId) return fallback || '';
    var found = recentProjects().filter(function (row) { return row.id === projectId; })[0];
    return (found && found.label) || fallback || '项目 ' + String(projectId).slice(0, 8);
  }
  function forgetProject(id) {
    id = String(id || '');
    writeJSON(RECENT_KEY, recentProjects().filter(function (row) { return row.id !== id; }));
  }
  function storageAvailable() {
    try {
      var key = 'framepilot:frameow:probe';
      localStorage.setItem(key, '1');
      localStorage.removeItem(key);
      return true;
    } catch (e) { return false; }
  }
  // 只记录真实加载成功的项目状态：由各工作区在成功读取后派发 project-loaded，
  // 不使用 URL、表单输入或每次重绘来推进最近记录。
  window.addEventListener('framepilot:project-loaded', function (event) {
    try {
      var detail = event && event.detail;
      if (!detail || !detail.project_id || detail.failed || detail.forbidden) return;
      rememberProject({ id: detail.project_id, label: detail.project_label, stage: detail.stage, board: detail.storyboard_id });
    } catch (e) {}
  });

  function currentProjectId() {
    try { return new URLSearchParams(location.search).get('project'); } catch (e) { return null; }
  }
  function currentBoardId() {
    try { return new URLSearchParams(location.search).get('board'); } catch (e) { return null; }
  }
  function safeProjectId(value) {
    var id = String(value || '').trim();
    return /^[A-Za-z0-9_-]{1,80}$/.test(id) ? id : '';
  }
  function stageHref(stage, projectId, boardId) {
    stage = normalizeStage(stage) || 'writer';
    var path = { writer: '/', board: '/storyboard', data: '/static/data.html', editing: '/editing' }[stage] || '/';
    var url = new URL(path, location.origin);
    if (projectId) url.searchParams.set('project', projectId);
    // 创作板/资料库/剪辑共享同一个分镜上下文，切换阶段时不能丢 board。
    if (boardId && stage !== 'writer') url.searchParams.set('board', boardId);
    return url.pathname + url.search;
  }

  function projectChip(options) {
    options = options || {};
    var chip = node('button', 'fw-project-chip');
    chip.type = 'button';
    chip.setAttribute('aria-haspopup', 'dialog');
    chip.setAttribute('aria-expanded', 'false');
    chip.setAttribute('aria-label', '切换项目');
    var label = node('span', 'fw-project-label', '选择项目');
    var chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chevron.setAttribute('viewBox', '0 0 16 16'); chevron.setAttribute('aria-hidden', 'true');
    chevron.innerHTML = '<path d="M4 6.5 8 10.5 12 6.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>';
    chip.append(label, chevron);
    var popover = node('div', 'fw-popover');
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', '项目切换');
    document.body.append(popover);
    var controller = attachPopover(chip, popover, { onOpen: render, onClose: function () { chip.focus(); } });
    var context = { project_id: null, label: '', board: '' };

    function render() {
      popover.replaceChildren();
      var head = node('div', 'fw-popover-head');
      head.append(node('strong', '', context.project_id ? '当前项目' : '选择项目'), node('span', '', context.project_id ? '切换后重新读取' : '按编号继续'));
      popover.append(head);
      if (context.project_id) {
        var copy = node('button', 'fw-menu-item');
        copy.type = 'button';
        copy.append(icon('project'), node('span', '', '复制项目编号'), node('span', 'fw-menu-meta', String(context.project_id).slice(0, 12) + (String(context.project_id).length > 12 ? '…' : '')));
        copy.addEventListener('click', function () {
          var done = function () { toast('已复制项目编号'); };
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(context.project_id).then(done, done);
          else done();
          controller.close();
        });
        popover.append(copy);
        var dataLink = node('a', 'fw-menu-item');
        dataLink.href = stageHref('data', context.project_id, context.board);
        dataLink.append(icon('library'), node('span', '', '打开项目资料库'));
        popover.append(dataLink);
        popover.append(node('div', 'fw-menu-sep'));
      }
      var recent = recentProjects().filter(function (row) { return row.id !== context.project_id; });
      if (recent.length) {
        popover.append(node('p', 'fw-palette-group-label', '最近打开（本机）'));
        var list = node('div', 'fw-recent');
        recent.slice(0, 6).forEach(function (row) {
          var link = node('a', 'fw-menu-item');
          link.href = stageHref(normalizeStage(row.stage) || options.stage || 'writer', row.id, row.board);
          link.append(icon('script'), node('span', '', row.label || '项目 ' + row.id.slice(0, 8)));
          var when = '';
          try { when = new Date(row.at).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }); } catch (e) {}
          link.append(node('span', 'fw-menu-meta', when));
          list.append(link);
        });
        popover.append(list);
      } else if (!context.project_id) {
        popover.append(node('p', 'fw-recent-empty', '本机还没有打开记录。可在下方输入项目编号，或从「剧本」页新建项目。'));
      }
      popover.append(node('div', 'fw-menu-sep'));
      var form = node('form', 'fw-project-form');
      var input = node('input');
      input.type = 'text'; input.placeholder = '输入项目编号'; input.setAttribute('aria-label', '项目编号'); input.autocomplete = 'off';
      var submit = node('button', 'fw-primary-action', '载入');
      submit.type = 'submit';
      form.append(input, submit);
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        var id = safeProjectId(input.value);
        if (!id) { input.value = ''; input.placeholder = '项目编号格式不正确'; input.focus(); return; }
        var target = stageHref(options.stage || 'writer', id);
        if (options.onLoadProject) { controller.close(); options.onLoadProject(id); return; }
        location.assign(target);
      });
      popover.append(form);
      var newProject = node('a', 'fw-menu-item');
      newProject.href = '/';
      newProject.append(icon('compose'), node('span', '', '新建故事项目'), node('span', 'fw-menu-meta', '从剧本开始'));
      popover.append(newProject);
      var homeLink = node('a', 'fw-menu-item');
      homeLink.href = '/home';
      homeLink.append(icon('project'), node('span', '', '项目首页'), node('span', 'fw-menu-meta', '本机最近打开'));
      popover.append(homeLink);
      var about = node('button', 'fw-menu-item');
      about.type = 'button';
      about.append(icon('story'), node('span', '', '关于帧喵与开屏'), node('span', 'fw-menu-meta', '品牌'));
      about.addEventListener('click', function () { controller.close(); aboutDialog(); });
      popover.append(about);
      setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (e) {} }, 40);
    }
    function update(info) {
      context = { project_id: info && info.id ? String(info.id) : null, label: (info && info.label) || '', board: (info && info.board) || '' };
      chip.dataset.empty = String(!context.project_id);
      label.textContent = context.project_id ? (context.label || '项目 ' + context.project_id.slice(0, 8)) : '选择项目';
      chip.title = context.project_id ? context.project_id : '按编号打开项目';
    }
    update({ id: currentProjectId(), label: projectLabel(currentProjectId()), board: currentBoardId() });
    return { el: chip, update: update, controller: controller };
  }

  /* ---------- 关于 / 帮助 ---------- */
  function dialog(title, bodyNode, options) {
    options = options || {};
    var backdrop = node('div', 'fw-palette-backdrop');
    var panel = node('div', 'fw-palette fw-about');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', title);
    var head = node('div', 'fw-palette-head');
    head.append(node('strong', '', title));
    var close = node('button', 'fw-icon-button', '关闭');
    close.type = 'button';
    close.addEventListener('click', function () { backdrop.remove(); document.removeEventListener('keydown', onKey, true); });
    head.append(close);
    panel.append(head, bodyNode);
    backdrop.append(panel);
    backdrop.addEventListener('pointerdown', function (event) { if (event.target === backdrop) close.click(); });
    function onKey(event) { if (event.key === 'Escape') close.click(); }
    document.addEventListener('keydown', onKey, true);
    document.body.append(backdrop);
    setTimeout(function () { try { close.focus({ preventScroll: true }); } catch (e) {} }, 30);
    return backdrop;
  }
  function aboutDialog() {
    var body = node('div', 'fw-about-body');
    body.style.padding = '4px 20px 20px';
    var logo = fullLogo();
    logo.style.maxWidth = '260px'; logo.style.margin = '8px 0 14px';
    var text = node('p', '', '帧知喵见（简称帧喵，Frameow）是 FramePilot 的界面形象。傲娇猫负责在项目里探头看内容，不参与模型调用，也不进入素材、预览画面或导出文件。');
    text.style.margin = '0 0 12px';
    var list = node('ul');
    list.style.margin = '0'; list.style.paddingLeft = '18px'; list.style.lineHeight = '1.9';
    ['六套外观主题，选择会保存在本机。', '首次进入播放品牌开屏；点击、Esc 或「跳过」立即进入。', '减少动态效果、深链接和刷新不会重复播放。', '按 Ctrl / ⌘ + K 打开指令面板，快速前往各阶段。'].forEach(function (line) {
      list.append(node('li', '', line));
    });
    var link = node('a', '', '查看当前项目资料库');
    link.href = stageHref('data', currentProjectId(), currentBoardId());
    link.style.display = 'inline-block'; link.style.marginTop = '14px';
    body.append(logo, text, list, link);
    dialog('关于帧喵', body);
  }

  /* ---------- 指令面板 ---------- */
  var paletteState = { commands: [], open: false, index: 0, backdrop: null };
  function paletteCommands(defaults) {
    var projectId = currentProjectId();
    var boardId = currentBoardId();
    var list = defaults && defaults.length ? defaults.slice() : [];
    if (!list.length) {
      list = [
        { group: '前往', label: '剧本', meta: '编剧与审核', icon: 'script', href: stageHref('writer', projectId) },
        { group: '前往', label: '创作板', meta: '镜头与素材', icon: 'board', href: stageHref('board', projectId, boardId) },
        { group: '前往', label: '资料库', meta: '检索与引用', icon: 'library', href: stageHref('data', projectId, boardId) },
        { group: '前往', label: '剪辑', meta: '时间线成片', icon: 'edit', href: stageHref('editing', projectId, boardId) },
        { group: '前往', label: '互动故事', meta: '独立沉浸模式', icon: 'story', href: '/play' },
        { group: '前往', label: '项目首页', meta: '本机最近打开', icon: 'project', href: '/home' },
        { group: '前往', label: '模型设置', meta: '按职责配置', icon: 'settings', href: '/settings' + (projectId ? '?project=' + encodeURIComponent(projectId) : '') },
        { group: '前往', label: '项目任务', meta: '队列与状态', icon: 'tasks', href: '/tasks' + (projectId ? '?project=' + encodeURIComponent(projectId) : '') }
      ];
      THEMES.forEach(function (theme) {
        list.push({ group: '外观', label: '切换为' + theme.name, meta: theme.scheme === 'dark' ? '深色' : '浅色', run: function () { setTheme(theme.id); toast('已切换为' + theme.name); } });
      });
      list.push({ group: '外观', label: '跟随系统外观', meta: '自动', run: function () { followSystem(); toast('已跟随系统'); } });
      list.push({ group: '帮助', label: '关于帧喵与开屏', meta: '品牌', icon: 'assistant', run: aboutDialog });
      list.push({ group: '帮助', label: '接口文档', meta: '离线 Swagger', icon: 'settings', href: '/docs' });
    }
    return list;
  }
  function openPalette(commands) {
    if (paletteState.open) return;
    var previousFocus = document.activeElement;
    paletteState.commands = commands && commands.length ? commands : paletteCommands();
    paletteState.index = 0;
    var backdrop = node('div', 'fw-palette-backdrop');
    var panel = node('div', 'fw-palette');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', '指令面板');
    var head = node('div', 'fw-palette-head');
    head.append(icon('assistant'), node('input') , node('kbd', '', 'ESC'));
    var input = head.querySelector('input');
    input.type = 'search'; input.placeholder = '搜索页面、外观与帮助…'; input.setAttribute('aria-label', '搜索指令');
    input.autocomplete = 'off';
    var list = node('div', 'fw-palette-list');
    function close() {
      paletteState.open = false;
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') {
        try { previousFocus.focus({ preventScroll: true }); } catch (e) {}
      }
    }
    function render() {
      var query = input.value.trim().toLowerCase();
      var filtered = paletteState.commands.filter(function (cmd) {
        return !query || (cmd.group + ' ' + cmd.label + ' ' + (cmd.meta || '')).toLowerCase().indexOf(query) !== -1;
      });
      if (!filtered.length) {
        list.replaceChildren(node('p', 'fw-palette-empty', '没有匹配的指令。试试「主题」「资料库」或「剪辑」。'));
        return;
      }
      paletteState.filtered = filtered;
      if (paletteState.index >= filtered.length) paletteState.index = 0;
      var fragment = document.createDocumentFragment();
      var group = '';
      filtered.forEach(function (cmd, index) {
        if (cmd.group !== group) {
          group = cmd.group;
          fragment.append(node('p', 'fw-palette-group-label', group));
        }
        var isLink = !!cmd.href;
        var item = node(isLink ? 'a' : 'button', 'fw-palette-item');
        item.dataset.index = String(index);
        item.dataset.active = String(index === paletteState.index);
        if (isLink) item.href = cmd.href; else item.type = 'button';
        if (cmd.icon) item.append(icon(cmd.icon)); else item.append(node('span', 'fw-palette-dot', '·'));
        item.append(node('span', '', cmd.label), node('span', 'fw-palette-meta', cmd.meta || ''));
        item.addEventListener('click', function () { close(); runCommand(cmd); });
        item.addEventListener('pointermove', function () {
          paletteState.index = index;
          list.querySelectorAll('.fw-palette-item').forEach(function (other) { other.dataset.active = String(Number(other.dataset.index) === index); });
        });
        fragment.append(item);
      });
      list.replaceChildren(fragment);
    }
    function runCommand(cmd) {
      if (cmd.run) { try { cmd.run(); } catch (e) {} return; }
      if (cmd.href) location.assign(cmd.href);
    }
    function onKey(event) {
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      var filtered = paletteState.filtered || [];
      if (!filtered.length) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        paletteState.index = (paletteState.index + (event.key === 'ArrowDown' ? 1 : -1) + filtered.length) % filtered.length;
        list.querySelectorAll('.fw-palette-item').forEach(function (item) { item.dataset.active = String(Number(item.dataset.index) === paletteState.index); });
        var current = list.querySelector('[data-active=true]');
        if (current && current.scrollIntoView) current.scrollIntoView({ block: 'nearest' });
      } else if (event.key === 'Enter') {
        var cmd = filtered[paletteState.index];
        if (cmd) { event.preventDefault(); close(); runCommand(cmd); }
      }
    }
    input.addEventListener('input', function () { paletteState.index = 0; render(); });
    document.addEventListener('keydown', onKey, true);
    panel.append(head, list);
    backdrop.append(panel);
    backdrop.addEventListener('pointerdown', function (event) { if (event.target === backdrop) close(); });
    document.body.append(backdrop);
    paletteState.open = true;
    paletteState.backdrop = backdrop;
    render();
    setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (e) {} }, 30);
  }
  window.addEventListener('keydown', function (event) {
    var key = event.key && event.key.toLowerCase();
    if ((event.metaKey || event.ctrlKey) && key === 'k') {
      var tag = (document.activeElement && document.activeElement.tagName) || '';
      var inPalette = document.activeElement && document.activeElement.closest && document.activeElement.closest('.fw-palette');
      if (inPalette) return;
      if (/INPUT|TEXTAREA|SELECT/.test(tag) && !event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      openPalette();
    }
  });

  /* ---------- 页面级导航过渡 ---------- */
  // 同源普通链接：先让当前页淡出，再交给浏览器加载；目标页由 boot.js 在外壳就绪后淡入。
  // 表单提交、脚本跳转和浏览器前进后退仍按原生行为，不做拦截。
  (function interceptPageLinks() {
    document.addEventListener('click', function (event) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      var link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
      var href = link.getAttribute('href');
      if (!href || href.charAt(0) === '#' || /^(mailto:|tel:|javascript:)/i.test(href)) return;
      var url;
      try { url = new URL(link.href, location.href); } catch (e) { return; }
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      if (reduced.matches) return;
      var root = document.documentElement;
      event.preventDefault();
      if (root.classList.contains('fw-page-out')) return;
      root.classList.add('fw-page-out');
      window.setTimeout(function () { location.assign(link.href); }, 170);
    });
  })();

  /* ---------- 探头猫 ---------- */
  function peek(host, options) {
    if (!host) return null;
    options = options || {};
    if (innerWidth < 768) return null;
    if (host.clientWidth && host.clientWidth < 240) return null;
    var existing = document.querySelector('.fw-peek');
    if (existing) {
      existing.parentElement && existing.parentElement.classList.remove('fw-peek-host');
      existing.remove();
    }
    var size = Math.max(56, Math.min(120, options.size || 84));
    var wrap = node('span', 'fw-peek');
    wrap.setAttribute('aria-hidden', 'true');
    wrap.setAttribute('role', 'presentation');
    wrap.style.setProperty('--fw-peek-size', size + 'px');
    if (options.side === 'left') wrap.dataset.side = 'left';
    if (options.side === 'right') wrap.dataset.side = 'right';
    if (options.left) wrap.style.setProperty('--fw-peek-left', options.left);
    if (options.right) wrap.style.setProperty('--fw-peek-right', options.right);
    var img = document.createElement('img');
    img.src = '/static/brand/look-down.svg';
    img.alt = ''; img.decoding = 'async'; img.draggable = false;
    wrap.append(img);
    host.classList.add('fw-peek-host');
    host.append(wrap);
    if (reduced.matches) {
      wrap.dataset.peek = 'static';
    } else {
      setTimeout(function () { if (wrap.isConnected) wrap.dataset.peek = 'enter'; }, options.delay === undefined ? 240 : options.delay);
    }
    return wrap;
  }
  function clearPeek() {
    document.querySelectorAll('.fw-peek').forEach(function (node) { var host = node.parentElement; node.remove(); if (host) host.classList.remove('fw-peek-host'); });
  }
  window.addEventListener('resize', function () {
    if (innerWidth < 768) clearPeek();
  });

  /* ---------- 轻提示 ---------- */
  var toastNode = null, toastTimer = null;
  function toast(message) {
    if (!message) return;
    if (!toastNode) {
      toastNode = node('div', 'fw-toast');
      toastNode.setAttribute('role', 'status');
      toastNode.setAttribute('aria-live', 'polite');
      document.body.append(toastNode);
    }
    toastNode.textContent = message;
    toastNode.dataset.show = 'true';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { if (toastNode) toastNode.dataset.show = 'false'; }, 2400);
  }

  /* ---------- 独立页面顶栏（资料库、互动故事） ---------- */
  function mountPageChrome(options) {
    options = options || {};
    if (document.querySelector('.fw-topbar') || document.querySelector('#studio-nav')) return null;
    var header = node('header', 'fw-topbar');
    header.id = 'fw-page-topbar';
    header.append(brandElement({ href: options.homeHref || '/home' }));
    var projectId = options.projectId !== undefined ? options.projectId : currentProjectId();
    var boardId = options.boardId !== undefined ? options.boardId : currentBoardId();
    var chip = null;
    if (options.project !== false) {
      var built = projectChip({ stage: options.stage, onLoadProject: options.onLoadProject });
      chip = built;
      if (projectId) built.update({ id: projectId, label: options.projectLabel || projectLabel(projectId), board: boardId });
      header.append(built.el);
    }
    if (options.nav !== false) {
      var nav = node('nav', 'fw-nav studio-stages');
      nav.setAttribute('aria-label', '制作阶段');
      [['board', '创作板', 'board', '/storyboard'], ['writer', '剧本', 'script', '/'], ['data', '资料库', 'library', '/static/data.html'], ['editing', '剪辑', 'edit', '/editing']].forEach(function (item) {
        var link = node('a', 'studio-stage');
        link.dataset.stage = item[0];
        link.href = stageHref(item[0], projectId, boardId);
        link.append(icon(item[2]));
        link.append(node('span', '', item[1]));
        if (options.current === item[0]) link.setAttribute('aria-current', 'page');
        nav.append(link);
      });
      header.append(nav);
    }
    var actions = node('div', 'fw-actions');
    if (options.actions) options.actions.forEach(function (action) { if (action) actions.append(action); });
    actions.append(themeButton());
    var search = node('button', 'fw-icon-button');
    search.type = 'button';
    search.title = '指令面板（Ctrl / ⌘ K）';
    search.setAttribute('aria-label', '打开指令面板');
    search.innerHTML = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.8"/><path d="m16 16 4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    search.addEventListener('click', function () { openPalette(options.commands ? options.commands() : undefined); });
    actions.append(search);
    header.append(actions);
    document.body.insertBefore(header, document.body.firstChild);
    document.body.classList.add('fw-has-chrome');
    return { header: header, projectChip: chip, actions: actions };
  }

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true });
    else fn();
  }

  return {
    themes: THEMES,
    theme: {
      list: function () { return THEMES.slice(); },
      current: currentTheme,
      stored: storedTheme,
      scheme: function () { return SCHEMES[currentTheme()]; },
      set: setTheme,
      follow: followSystem,
      apply: applyTheme,
      button: themeButton,
      grid: swatchGrid
    },
    brand: { el: brandElement, full: fullLogo, icon: icon, iconSrc: iconSrc, glyph: iconGlyph },
    projects: { recent: recentProjects, remember: rememberProject, forget: forgetProject, label: projectLabel, chip: projectChip, current: currentProjectId, safe: safeProjectId, href: stageHref, storageAvailable: storageAvailable },
    palette: { open: openPalette, commands: paletteCommands },
    peek: peek,
    clearPeek: clearPeek,
    toast: toast,
    dialog: dialog,
    about: aboutDialog,
    popover: attachPopover,
    chrome: { mount: mountPageChrome },
    ready: ready,
    reducedMotion: function () { return reduced.matches; }
  };
})();
