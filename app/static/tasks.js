'use strict';
/* 帧喵 Frameow · 项目任务页（/tasks）
   只调用现有只读接口聚合当前项目任务：
   GET /api/production/projects/{p}/storyboards
   GET /api/production/projects/{p}/storyboard-runs
   GET /api/production/projects/{p}/storyboards/{b}/media-runs
   GET /api/production/projects/{p}/storyboards/{b}/video-runs
   GET /api/production/projects/{p}/storyboards/{b}/editing/exports
   GET /api/production/projects/{p}/storyboards/{b}/semantic-reviews
   不提交任务、不取消、不重试，也不展示任何虚构数据。 */
(function () {
  var API = '/api/production';
  var MAX_BOARDS = 6;

  var MODULES = {
    storyboard: { label: '分镜规划', icon: 'script' },
    media: { label: '静态帧生成', icon: 'board' },
    video: { label: '视频生成', icon: 'compare' },
    exports: { label: '成片导出', icon: 'edit' },
    semantic: { label: '语义审核', icon: 'cite' }
  };

  var STATUS_META = {
    queued: { label: '排队', tone: 'queued', glyph: '○' },
    running: { label: '运行', tone: 'running', glyph: '▶' },
    submitting: { label: '运行', tone: 'running', glyph: '▶' },
    submitted: { label: '运行', tone: 'running', glyph: '▶' },
    polling: { label: '运行', tone: 'running', glyph: '▶' },
    succeeded: { label: '完成', tone: 'done', glyph: '✓' },
    failed: { label: '失败', tone: 'failed', glyph: '!' },
    unknown: { label: '结果未知', tone: 'unknown', glyph: '?' },
    cancelled: { label: '已取消', tone: 'cancelled', glyph: '×' },
    abandoned: { label: '已取消', tone: 'cancelled', glyph: '×' }
  };

  var FRAME_ROLES = { first: '首帧', key: '关键帧', last: '尾帧' };

  var state = {
    project: '',
    tasks: [],
    sources: [],
    loading: false,
    filter: 'all',
    warnings: [],
    error: '',
    projectMissing: false,
    boardsRead: 0,
    totalBoards: 0,
    loadToken: 0
  };
  var chip = null;

  function $(id) { return document.getElementById(id); }
  function node(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }
  function clear(el) { if (el) el.replaceChildren(); }
  function enc(value) { return encodeURIComponent(String(value)); }
  function safeProjectId(value) {
    var id = String(value || '').trim();
    return /^[A-Za-z0-9_-]{1,80}$/.test(id) ? id : '';
  }
  function readProjectFromUrl() {
    try { return safeProjectId(new URLSearchParams(location.search).get('project')); } catch (e) { return ''; }
  }
  function projectLabel(id) {
    var fallback = '项目 ' + String(id).slice(0, 8);
    try {
      if (window.Frameow && Frameow.projects && Frameow.projects.label) {
        return Frameow.projects.label(id) || fallback;
      }
    } catch (e) { /* 使用编号 */ }
    return fallback;
  }
  function storyboardHref(project, boardId) {
    var url = '/storyboard?project=' + enc(project);
    if (boardId) url += '&board=' + enc(boardId);
    return url;
  }
  function editingHref(project, boardId) {
    return '/editing?project=' + enc(project) + '&board=' + enc(boardId);
  }
  function formatShort(value) {
    var date = new Date(value || '');
    if (isNaN(date.getTime())) return '—';
    try {
      return date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return String(value); }
  }
  function formatFull(value) {
    var date = new Date(value || '');
    if (isNaN(date.getTime())) return '';
    try {
      return date.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return String(value); }
  }
  function timeValue(task) {
    var parsed = Date.parse(task.updatedAt || '');
    return isNaN(parsed) ? 0 : parsed;
  }

  /* ---------- HTTP（只读 GET） ---------- */
  async function fetchJson(url) {
    var response;
    try {
      response = await fetch(url, { headers: { Accept: 'application/json' } });
    } catch (e) {
      var network = new Error('无法连接本机服务，请确认 FramePilot 正在运行。');
      network.status = 0;
      throw network;
    }
    var data = null;
    try { data = await response.json(); } catch (e) { data = null; }
    if (!response.ok) {
      var message = null;
      if (data && typeof data.detail === 'string') message = data.detail;
      else if (data && Array.isArray(data.detail)) message = data.detail.map(function (item) { return item.msg || '参数不合法'; }).join('；');
      var error = new Error(message || ('请求失败（HTTP ' + response.status + '）。'));
      error.status = response.status;
      throw error;
    }
    return data;
  }
  function settle(promise) {
    return promise.then(
      function (value) { return { ok: true, value: value }; },
      function (error) { return { ok: false, error: error }; }
    );
  }

  /* ---------- 状态与分类 ---------- */
  function statusMeta(status, errorCode) {
    if (errorCode === 'outcome_unknown' && status !== 'succeeded') return STATUS_META.unknown;
    return STATUS_META[status] || { label: '未知（' + (status || '无状态') + '）', tone: 'unknown', glyph: '?' };
  }
  function needsHandling(task) {
    var tone = task.status.tone;
    if (tone === 'failed' || tone === 'unknown' || tone === 'cancelled') return true;
    return !!task.pendingDecision;
  }
  function classify(task) {
    var tone = task.status.tone;
    if (tone === 'queued' || tone === 'running') return 'active';
    if (needsHandling(task)) return 'needs';
    return 'done';
  }
  function makeTask(fields) {
    var task = fields;
    task.needsHandling = needsHandling(task);
    return task;
  }
  function boardCaption(context, board, version) {
    var content = board && board.content ? board.content : null;
    var title = (content && content.title) || (board && board.title) || '分镜';
    var number = version || (board && board.version);
    return '《' + title + '》' + (number ? 'V' + number : '');
  }

  /* ---------- 任务归一化 ---------- */
  function storyboardTask(run, context) {
    var board = run.board && run.board.id ? run.board : null;
    var meta = statusMeta(run.status, run.error_code);
    var title = '分镜规划请求';
    var object = '项目级请求';
    var detail;
    if (board) {
      var boardTitle = (board.content && board.content.title) || '未命名分镜';
      var shotCount = board.content && Array.isArray(board.content.shots) ? board.content.shots.length : 0;
      title = '分镜草案 · 《' + boardTitle + '》';
      object = '分镜《' + boardTitle + '》V' + board.version;
      detail = shotCount + ' 镜 · 来源剧本 V' + board.source_version;
      if (run.status === 'running') detail = '模型正在规划分镜，尚未生成版本。';
    } else if (meta.tone === 'failed' || meta.tone === 'unknown' || meta.tone === 'cancelled') {
      detail = run.error || '本次请求未生成分镜，可回到创作板核对。';
    } else {
      var target = run.manifest && run.manifest.request && run.manifest.request.target_shots;
      detail = '目标 ' + (target || '—') + ' 镜 · 正在规划。';
    }
    return makeTask({
      id: 'storyboard:' + run.id,
      module: 'storyboard',
      title: title,
      detail: detail,
      object: object,
      status: meta,
      rawStatus: run.status,
      updatedAt: run.finished_at || run.created_at,
      pendingDecision: false,
      nextHref: board ? storyboardHref(context.project, board.id) : storyboardHref(context.project),
      nextLabel: board ? '打开分镜' : '回创作板'
    });
  }

  function mediaTask(run, context, board) {
    var meta = statusMeta(run.status, run.error_code);
    var role = FRAME_ROLES[run.frame_role] || run.frame_role || '帧';
    var applicable = run.applicable !== false;
    var pending = run.status === 'succeeded' && applicable && !run.selected;
    var detail;
    if (run.status === 'queued') detail = '等待图片服务处理，尚未调用模型。';
    else if (run.status === 'running') detail = '图片 worker 正在生成。';
    else if (run.status === 'succeeded') detail = run.selected ? '已选用当前图片。' : (applicable ? '已完成，尚未选用。' : '已完成，但来源分镜版本已变化。');
    else detail = run.error || '本次图片请求未完成，请回创作板核对。';
    return makeTask({
      id: 'media:' + run.id,
      module: 'media',
      title: '镜头 ' + (run.shot_key || '—') + ' · ' + role,
      detail: detail,
      object: boardCaption(context, board, run.version),
      status: meta,
      rawStatus: run.status,
      updatedAt: run.finished_at || run.started_at || run.created_at,
      pendingDecision: pending,
      nextHref: storyboardHref(context.project, board.id),
      nextLabel: pending ? '回创作板选片' : ((meta.tone === 'failed' || meta.tone === 'unknown') ? '回创作板核对' : '回创作板查看')
    });
  }

  function videoTask(run, context, board) {
    var meta = statusMeta(run.status, run.error_code);
    var applicable = run.applicable !== false;
    var pending = run.status === 'succeeded' && applicable && !run.selected;
    var detail;
    if (run.status === 'queued') detail = '等待视频服务处理，尚未提交生成。';
    else if (run.status === 'submitting') detail = '正在提交生成请求。';
    else if (run.status === 'submitted') detail = '已提交，等待供应商结果。';
    else if (run.status === 'polling') detail = '正在查询供应商生成结果。';
    else if (run.status === 'running') detail = '正在生成视频。';
    else if (run.status === 'succeeded') detail = run.selected ? '已选用当前视频。' : (applicable ? '已完成，尚未选用。' : '已完成，但来源分镜版本已变化。');
    else detail = run.error || '本次视频请求未完成，请回创作板核对。';
    return makeTask({
      id: 'video:' + run.id,
      module: 'video',
      title: '镜头 ' + (run.shot_key || '—') + ' · 视频候选',
      detail: detail,
      object: boardCaption(context, board, run.version),
      status: meta,
      rawStatus: run.status,
      updatedAt: run.finished_at || run.started_at || run.created_at,
      pendingDecision: pending,
      nextHref: storyboardHref(context.project, board.id),
      nextLabel: pending ? '回创作板选片' : ((meta.tone === 'failed' || meta.tone === 'unknown') ? '回创作板核对' : '回创作板查看')
    });
  }

  function exportTask(run, context, board) {
    var meta = statusMeta(run.status, run.error_code);
    var pending = run.status === 'succeeded' && !run.accepted;
    var detail;
    if (run.status === 'queued') detail = '已排队，等待独立渲染进程处理。';
    else if (run.status === 'running') detail = '独立渲染进程正在渲染。';
    else if (run.status === 'succeeded') detail = run.accepted ? '已完成，且已人工验收。' : '已完成，等待人工验收。';
    else detail = run.error || '导出未完成，请回剪辑页核对。';
    return makeTask({
      id: 'export:' + run.id,
      module: 'exports',
      title: '成片导出 · 时间线 V' + (run.version || '—'),
      detail: detail,
      object: boardCaption(context, board, run.version),
      status: meta,
      rawStatus: run.status,
      updatedAt: run.finished_at || run.started_at || run.created_at,
      pendingDecision: pending,
      nextHref: editingHref(context.project, board.id),
      nextLabel: pending ? '去剪辑验收' : ((meta.tone === 'failed' || meta.tone === 'unknown') ? '回剪辑核对' : '去剪辑查看')
    });
  }

  function semanticTask(run, context, board) {
    var meta = statusMeta(run.status, run.error_code);
    var keys = Array.isArray(run.shot_keys) ? run.shot_keys : [];
    var findings = Array.isArray(run.findings) ? run.findings.length : 0;
    var title = (run.kind === 'adjacent' ? '相邻镜头语义审核' : '单镜语义审核') + (keys.length ? ' · ' + keys.join(' + ') : '');
    var detail = boardCaption(context, board, run.version) + ' · 模型 ' + (run.model || '—') + (findings ? ' · ' + findings + ' 条提醒' : '');
    if (meta.tone === 'failed' || meta.tone === 'unknown') detail = run.error || detail;
    return makeTask({
      id: 'semantic:' + run.id,
      module: 'semantic',
      title: title,
      detail: detail,
      object: boardCaption(context, board, run.version),
      status: meta,
      rawStatus: run.status,
      updatedAt: run.created_at,
      pendingDecision: false,
      nextHref: storyboardHref(context.project, board.id),
      nextLabel: (meta.tone === 'failed' || meta.tone === 'unknown') ? '回创作板核对' : '回创作板查看'
    });
  }

  /* ---------- 数据来源状态 ---------- */
  function moduleSource(label, rows, stat) {
    if (stat.blocked) {
      return { label: label, status: 'unavailable', text: '该模块暂无可用记录', detail: '无法读取分镜列表，未查询该模块。' };
    }
    if (stat.ok === 0 && stat.fail > 0) {
      return { label: label, status: 'unavailable', text: '该模块暂无可用记录', detail: '读取失败：' + (stat.failDetail[0] || '接口不可用') };
    }
    if (stat.fail > 0) {
      return { label: label, status: 'partial', text: '部分记录读取失败', detail: stat.failDetail.slice(0, 2).join('；') };
    }
    return {
      label: label,
      status: rows.length ? 'ok' : 'empty',
      text: rows.length ? '已读取 ' + rows.length + ' 条' : '该模块暂无可用记录',
      detail: rows.length ? '' : '项目内暂无此类记录。'
    };
  }

  /* ---------- 读取聚合 ---------- */
  async function fetchBoardModules(board, base, collected, stats) {
    var boardBase = base + '/storyboards/' + enc(board.id);
    var specs = [
      ['media', boardBase + '/media-runs', 'runs'],
      ['video', boardBase + '/video-runs', 'runs'],
      ['exports', boardBase + '/editing/exports', 'array'],
      ['semantic', boardBase + '/semantic-reviews', 'reviews']
    ];
    var results = await Promise.all(specs.map(function (spec) { return settle(fetchJson(spec[1])); }));
    specs.forEach(function (spec, index) {
      var result = results[index];
      var stat = stats[spec[0]];
      if (result.ok) {
        stat.ok += 1;
        var rows = [];
        if (spec[2] === 'array') rows = Array.isArray(result.value) ? result.value : [];
        else if (spec[2] === 'runs') rows = result.value && Array.isArray(result.value.runs) ? result.value.runs : [];
        else rows = result.value && Array.isArray(result.value.reviews) ? result.value.reviews : [];
        rows.forEach(function (row) { collected[spec[0]].push({ row: row, board: board }); });
      } else if (result.error.status === 404) {
        stat.empty += 1;
      } else {
        stat.fail += 1;
        stat.failDetail.push(boardCaption(null, board, board.version) + '：' + result.error.message);
      }
    });
  }

  async function load(projectId) {
    var token = ++state.loadToken;
    state.project = projectId;
    state.loading = true;
    state.tasks = [];
    state.sources = [];
    state.warnings = [];
    state.error = '';
    state.projectMissing = false;
    state.boardsRead = 0;
    state.totalBoards = 0;
    renderAll();
    if (!projectId) {
      state.loading = false;
      renderAll();
      return;
    }
    var base = API + '/projects/' + enc(projectId);
    var boardsResult = await settle(fetchJson(base + '/storyboards'));
    if (token !== state.loadToken) return;
    var runsResult = await settle(fetchJson(base + '/storyboard-runs'));
    if (token !== state.loadToken) return;
    var boards = boardsResult.ok && Array.isArray(boardsResult.value) ? boardsResult.value : [];
    var runs = runsResult.ok && Array.isArray(runsResult.value) ? runsResult.value : [];
    var boards404 = !boardsResult.ok && boardsResult.error.status === 404;
    var runs404 = !runsResult.ok && runsResult.error.status === 404;
    if (boards404 && runs404) {
      state.loading = false;
      state.projectMissing = true;
      renderAll();
      return;
    }
    if (!boardsResult.ok) state.warnings.push('分镜列表读取失败（' + boardsResult.error.message + '），因此静态帧、视频、成片导出与语义审核未查询。');
    if (!runsResult.ok) state.warnings.push('分镜规划运行记录读取失败（' + runsResult.error.message + '）。');
    if (!boardsResult.ok && !runsResult.ok) state.error = '接口当前不可用，无法读取项目任务记录。';

    var context = { project: projectId, boardsById: {} };
    boards.forEach(function (board) {
      context.boardsById[board.id] = { id: board.id, title: (board.content && board.content.title) || '未命名', version: board.version, content: board.content };
    });

    var tasks = [];
    var sources = [];
    if (runsResult.ok) runs.forEach(function (run) { tasks.push(storyboardTask(run, context)); });
    sources.push({
      label: '分镜规划',
      status: runsResult.ok ? (runs.length ? 'ok' : 'empty') : 'unavailable',
      text: runsResult.ok ? (runs.length ? '已读取 ' + runs.length + ' 条' : '该模块暂无可用记录') : '该模块暂无可用记录',
      detail: runsResult.ok ? (runs.length ? '' : '项目内暂无分镜规划运行记录。') : ('读取失败：' + (runs404 ? '接口返回 404' : runsResult.error.message))
    });

    var latest = boards.slice(-MAX_BOARDS).reverse();
    state.totalBoards = boards.length;
    state.boardsRead = latest.length;
    var collected = { media: [], video: [], exports: [], semantic: [] };
    var stats = {
      media: { ok: 0, fail: 0, empty: 0, failDetail: [] },
      video: { ok: 0, fail: 0, empty: 0, failDetail: [] },
      exports: { ok: 0, fail: 0, empty: 0, failDetail: [] },
      semantic: { ok: 0, fail: 0, empty: 0, failDetail: [] }
    };
    if (!boardsResult.ok) {
      ['media', 'video', 'exports', 'semantic'].forEach(function (key) { stats[key].blocked = true; });
    } else if (latest.length) {
      for (var i = 0; i < latest.length; i += 3) {
        var batch = latest.slice(i, i + 3);
        await Promise.all(batch.map(function (board) { return fetchBoardModules(board, base, collected, stats); }));
        if (token !== state.loadToken) return;
      }
    }

    collected.media.forEach(function (item) { tasks.push(mediaTask(item.row, context, item.board)); });
    collected.video.forEach(function (item) { tasks.push(videoTask(item.row, context, item.board)); });
    collected.exports.forEach(function (item) { tasks.push(exportTask(item.row, context, item.board)); });
    collected.semantic.forEach(function (item) { tasks.push(semanticTask(item.row, context, item.board)); });

    sources.push(moduleSource('静态帧生成', collected.media, stats.media));
    sources.push(moduleSource('视频生成', collected.video, stats.video));
    sources.push(moduleSource('成片导出', collected.exports, stats.exports));
    sources.push(moduleSource('语义审核', collected.semantic, stats.semantic));

    tasks.sort(function (a, b) {
      var diff = timeValue(b) - timeValue(a);
      return diff !== 0 ? diff : String(a.id).localeCompare(String(b.id));
    });
    state.tasks = tasks;
    state.sources = sources;
    state.loading = false;
    renderAll();
  }

  /* ---------- 渲染 ---------- */
  function renderAll() {
    var hasProject = !!state.project;
    $('project-bar').hidden = !hasProject;
    $('no-project').hidden = hasProject;
    $('tasks-panel').hidden = !hasProject;
    if (hasProject) {
      renderProjectBar();
      renderTabs();
      renderSummary();
      renderError();
      renderModuleStatus();
      renderTaskList();
    } else {
      renderRecentProjects();
    }
    var refresh = $('refresh-tasks');
    refresh.disabled = state.loading;
    refresh.textContent = state.loading ? '刷新中…' : '刷新状态';
  }

  function renderProjectBar() {
    var label = projectLabel(state.project);
    $('project-label').textContent = label;
    $('project-id').textContent = state.project;
    $('open-storyboard').href = storyboardHref(state.project);
    var settingsLink = document.querySelector('.head-actions a[href^="/settings"]');
    if (settingsLink) settingsLink.href = '/settings?project=' + enc(state.project);
  }

  function renderRecentProjects() {
    var box = $('recent-projects');
    clear(box);
    var recent = [];
    try {
      if (window.Frameow && Frameow.projects && Frameow.projects.recent) recent = Frameow.projects.recent() || [];
    } catch (e) { recent = []; }
    if (!recent.length) { box.hidden = true; return; }
    box.hidden = false;
    box.append(node('p', 'fw-eyebrow', '本机最近打开（仅本机记录）'));
    var list = node('div', 'recent-list');
    recent.slice(0, 6).forEach(function (row) {
      if (!row || !row.id) return;
      var link = node('a', 'recent-link');
      link.href = '/tasks?project=' + enc(row.id);
      link.append(node('span', '', row.label || ('项目 ' + String(row.id).slice(0, 8))), node('span', 'recent-id mono', String(row.id).slice(0, 12)));
      list.append(link);
    });
    box.append(list);
  }

  function counts() {
    var result = { all: state.tasks.length, needs: 0, active: 0, done: 0 };
    state.tasks.forEach(function (task) { result[classify(task)] += 1; });
    return result;
  }
  function renderTabs() {
    var data = counts();
    Array.prototype.forEach.call(document.querySelectorAll('#status-tabs button'), function (button) {
      var filter = button.getAttribute('data-filter');
      button.setAttribute('aria-pressed', String(filter === state.filter));
      var count = button.querySelector('[data-count]');
      if (count) count.textContent = String(data[filter] || 0);
    });
  }
  function renderSummary() {
    var summary = $('task-summary');
    if (state.loading) { summary.textContent = '正在读取只读运行记录…'; return; }
    if (state.projectMissing) { summary.textContent = '项目不存在，未读取到任务。'; return; }
    if (state.error) { summary.textContent = state.error; return; }
    var text = '共 ' + state.tasks.length + ' 条任务 · 读取 ' + state.boardsRead + ' 个分镜方案';
    if (state.totalBoards > state.boardsRead) text += '（项目共 ' + state.totalBoards + ' 个，仅聚合最近 ' + state.boardsRead + ' 个）';
    summary.textContent = text + '。';
  }
  function renderError() {
    var box = $('tasks-error');
    clear(box);
    if (state.projectMissing) {
      box.hidden = false;
      box.append(node('p', '', '未找到项目「' + state.project + '」：分镜接口返回 404。页面没有展示任何任务。'));
      box.append(node('p', '', '请核对项目编号，或先在剧本页创建项目后再回来。'));
      var create = node('a', '', '从剧本页新建项目');
      create.href = '/';
      var tasksHome = node('a', '', '回到任务首页');
      tasksHome.href = '/tasks';
      var links = node('p');
      links.append(create, document.createTextNode(' · '), tasksHome);
      box.append(links);
      return;
    }
    var warnings = state.warnings.slice();
    if (!warnings.length) { box.hidden = true; return; }
    box.hidden = false;
    box.append(node('p', '', '部分读取失败，页面不会展示虚构任务：'));
    var list = node('ul', 'error-list');
    warnings.forEach(function (message) { list.append(node('li', '', message)); });
    box.append(list);
    var retry = node('button', 'btn secondary small', '重新读取');
    retry.type = 'button';
    retry.disabled = state.loading;
    retry.addEventListener('click', function () { load(state.project); });
    box.append(retry);
  }
  function renderModuleStatus() {
    var wrap = $('module-status');
    clear(wrap);
    if (state.loading || state.projectMissing || !state.sources.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    wrap.append(node('p', 'module-caption', '数据来源（逐项读取，失败时如实显示，不展示虚构记录）'));
    state.sources.forEach(function (source) {
      var item = node('div', 'module-item');
      item.dataset.state = source.status;
      var head = node('div', 'module-head');
      head.append(node('strong', '', source.label), node('span', 'module-chip', source.status === 'ok' ? '已读取' : (source.status === 'partial' ? '部分失败' : '无记录')));
      item.append(head, node('p', 'module-text', source.text));
      if (source.detail) item.append(node('p', 'module-detail', source.detail));
      wrap.append(item);
    });
  }
  function visibleTasks() {
    if (state.filter === 'all') return state.tasks;
    return state.tasks.filter(function (task) { return classify(task) === state.filter; });
  }
  function taskRow(task) {
    var module = MODULES[task.module] || { label: '任务', icon: 'tasks' };
    var row = node('article', 'task-row');
    row.setAttribute('role', 'listitem');
    row.dataset.needs = String(task.needsHandling);
    row.dataset.module = task.module;
    var main = node('div', 'task-main');
    var icon = node('span', 'task-icon');
    var image = document.createElement('img');
    image.src = '/static/brand/icons/' + module.icon + '.svg';
    image.alt = '';
    image.width = 20;
    image.height = 20;
    image.setAttribute('aria-hidden', 'true');
    icon.append(image);
    var copy = node('div', 'task-copy');
    copy.append(node('h3', 'task-title', task.title), node('p', 'task-detail', task.detail || ''));
    main.append(icon, copy);
    var rowStatus = node('span', 'status-chip tone-' + task.status.tone, '');
    rowStatus.append(node('span', 'status-glyph', task.status.glyph), document.createTextNode(task.status.label));
    rowStatus.title = task.status.label;
    var moduleCell = node('span', 'task-module');
    moduleCell.dataset.label = '职责';
    moduleCell.append(node('span', 'fw-sr-only', '职责：'), document.createTextNode(module.label));
    var objectCell = node('span', 'task-object');
    objectCell.dataset.label = '对象';
    objectCell.append(node('span', 'fw-sr-only', '对象：'), document.createTextNode(task.object || '—'));
    var time = node('time', 'task-time');
    time.dataset.label = '更新时间';
    if (task.updatedAt) time.dateTime = task.updatedAt;
    time.textContent = formatShort(task.updatedAt);
    time.title = formatFull(task.updatedAt);
    var action = node('a', 'task-action', task.nextLabel);
    action.href = task.nextHref;
    action.setAttribute('aria-label', task.nextLabel + '：' + task.title);
    row.append(main, rowStatus, moduleCell, objectCell, time, action);
    return row;
  }
  function renderTaskList() {
    var list = $('task-list');
    clear(list);
    var empty = $('tasks-empty');
    var visible = visibleTasks();
    visible.forEach(function (task) { list.append(taskRow(task)); });
    if (state.loading) { empty.hidden = true; return; }
    if (state.projectMissing) { empty.hidden = true; return; }
    if (state.error) { empty.hidden = true; return; }
    if (!visible.length) {
      empty.hidden = false;
      clear(empty);
      if (!state.tasks.length) {
        empty.append(document.createTextNode('该项目还没有任务记录。生成分镜、首帧、视频、成片导出或提交语义审核后，记录会出现在这里。'));
        var boardLink = node('a', '', '打开创作板');
        boardLink.href = storyboardHref(state.project);
        empty.append(document.createTextNode(' '), boardLink);
      } else {
        empty.append(document.createTextNode('当前筛选下没有任务。'));
        var all = node('button', 'btn secondary small', '查看全部');
        all.type = 'button';
        all.addEventListener('click', function () { state.filter = 'all'; renderAll(); });
        empty.append(document.createTextNode(' '), all);
      }
    } else {
      empty.hidden = true;
    }
  }

  /* ---------- 顶栏 ---------- */
  function mountChrome() {
    var projectId = readProjectFromUrl();
    var actions = [];
    try {
      if (window.Frameow && Frameow.projects && Frameow.projects.current) {
        projectId = Frameow.projects.current() || projectId;
      }
    } catch (e) { /* 回退到 URL */ }
    try {
      if (window.Frameow && Frameow.chrome && Frameow.chrome.mount) {
        var settingsLink = node('a', 'fw-icon-button');
        settingsLink.href = '/settings' + (projectId ? '?project=' + enc(projectId) : '');
        settingsLink.setAttribute('aria-label', '打开模型设置');
        settingsLink.title = '模型设置';
        var icon = document.createElement('img');
        icon.src = '/static/brand/icons/settings.svg';
        icon.alt = '';
        icon.width = 19;
        icon.height = 19;
        icon.setAttribute('aria-hidden', 'true');
        settingsLink.append(icon, document.createTextNode('设置'));
        actions.push(settingsLink);
        var built = Frameow.chrome.mount({
          homeHref: '/home',
          current: 'tasks',
          nav: true,
          projectId: projectId || undefined,
          actions: actions,
          onLoadProject: function (id) {
            var target = '/tasks' + (id ? '?project=' + enc(id) : '');
            location.assign(target);
          }
        });
        if (built && built.projectChip) chip = built.projectChip;
      }
    } catch (e) { /* 保持页面可用，下面补一个简单页头 */ }
    if (!document.querySelector('.fw-topbar') && !document.querySelector('#studio-nav')) fallbackChrome(projectId);
  }
  function fallbackChrome(projectId) {
    var bar = node('header', 'page-fallback-bar');
    var icon = document.createElement('img');
    icon.src = '/static/brand/frameow-app.svg';
    icon.alt = '';
    icon.width = 28;
    icon.height = 28;
    icon.setAttribute('aria-hidden', 'true');
    bar.append(icon, node('strong', '', '帧喵 Frameow'));
    var nav = node('nav');
    nav.setAttribute('aria-label', '页面导航');
    [['创作板', '/storyboard' + (projectId ? '?project=' + enc(projectId) : '')], ['设置', '/settings' + (projectId ? '?project=' + enc(projectId) : '')]].forEach(function (item) {
      var link = node('a', '', item[0]);
      link.href = item[1];
      nav.append(link);
    });
    var current = node('a', '', '任务');
    current.href = '/tasks' + (projectId ? '?project=' + enc(projectId) : '');
    current.setAttribute('aria-current', 'page');
    nav.append(current);
    bar.append(nav);
    document.body.insertBefore(bar, document.body.firstChild);
  }

  /* ---------- 交互 ---------- */
  function applyProject(projectId) {
    var id = safeProjectId(projectId);
    if (!id) return false;
    state.project = id;
    try { history.replaceState(null, '', '/tasks?project=' + enc(id)); } catch (e) { /* 仍可读取 */ }
    if (chip && typeof chip.update === 'function') chip.update({ id: id, label: projectLabel(id) });
    var settingsLink = document.querySelector('.head-actions a[href^="/settings"]');
    if (settingsLink) settingsLink.href = '/settings?project=' + enc(id);
    load(id);
    return true;
  }
  function showSwitchError(message) {
    var error = $('switch-error');
    if (!error) return;
    error.textContent = message;
    error.hidden = false;
  }
  function bind() {
    Array.prototype.forEach.call(document.querySelectorAll('#status-tabs button'), function (button) {
      button.addEventListener('click', function () {
        var filter = button.getAttribute('data-filter');
        if (!filter || filter === state.filter) return;
        state.filter = filter;
        renderTabs();
        renderTaskList();
      });
    });
    $('refresh-tasks').addEventListener('click', function () {
      if (state.loading) return;
      if (state.project) load(state.project);
      else renderAll();
    });
    var switchError = $('switch-error');
    if (switchError) switchError.hidden = true;
    $('switch-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var input = $('switch-input');
      var id = safeProjectId(input.value);
      if (!id) {
        showSwitchError('项目编号只能包含字母、数字、下划线和连字符（1–80 个字符）。');
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      input.removeAttribute('aria-invalid');
      if (switchError) switchError.hidden = true;
      input.value = '';
      applyProject(id);
    });
    $('open-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var input = $('open-input');
      var error = $('open-error');
      var id = safeProjectId(input.value);
      if (!id) {
        error.textContent = '项目编号只能包含字母、数字、下划线和连字符（1–80 个字符）。';
        error.hidden = false;
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      input.removeAttribute('aria-invalid');
      error.hidden = true;
      applyProject(id);
    });
    window.addEventListener('popstate', function () {
      var id = readProjectFromUrl();
      if (id !== state.project) {
        state.project = id;
        if (!id) { state.loading = false; state.tasks = []; state.sources = []; renderAll(); }
        else load(id);
      }
    });
  }

  function start() {
    state.project = readProjectFromUrl();
    mountChrome();
    bind();
    load(state.project);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
