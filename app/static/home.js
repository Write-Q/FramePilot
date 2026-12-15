'use strict';
/* 帧喵 Frameow · 本机最近打开（/home）
   只复用 Frameow.projects 的本机记录与本机最近项目 API：
   - 展示前向 GET /api/projects/{id} 逐项确认（不枚举服务端项目，不写记录、不更新时间）；
   - 失效 / 无权限 / 身份不一致 / 暂时无法确认分别标注并可重试或移除；
   - 本机存储不可用时给提示，仍可按编号打开或新建；
   - 打开链接只由 阶段 + 最近有效方案 计算，不携带 thread，不伪造封面或全局目录。 */
(function () {
  if (!window.Frameow) return;
  const F = window.Frameow;
  const $ = id => document.getElementById(id);
  const STAGES = {
    writer: { label: '剧本', icon: 'script' },
    board: { label: '创作板', icon: 'board' },
    data: { label: '资料库', icon: 'library' },
    editing: { label: '剪辑', icon: 'edit' }
  };
  const state = { rows: [], storage: true, verified: {}, tokens: {} };
  let loading = false;

  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n; };
  const icon = name => { const img = document.createElement('img'); img.src = '/static/brand/icons/' + name + '.svg'; img.alt = ''; img.width = 16; img.height = 16; img.decoding = 'async'; img.setAttribute('aria-hidden', 'true'); return img; };
  function confirmTitle(value) {
    const st = value?.state || {};
    const raw = String(st.card?.plot?.text || '').replace(/\s+/g, ' ').trim();
    const fallback = String(st.draft || st.original_story || '').replace(/\s+/g, ' ').trim();
    return (/^(未说明|尚未确定|未知|暂无)?$/.test(raw) ? fallback : raw).slice(0, 26);
  }
  function stageMeta(stage) { return STAGES[stage] || { label: '位置未记录', icon: 'project' }; }
  function stamp(at) { return Number.isFinite(at) && at > 0 ? new Date(at) : null; }
  function timeText(at) {
    const date = stamp(at);
    if (!date) return '时间未知';
    const diff = Date.now() - date.getTime();
    if (diff >= 0 && diff < 60000) return '刚刚';
    if (diff >= 0 && diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    const now = new Date();
    const pad = n => (n < 10 ? '0' : '') + n;
    const hm = pad(date.getHours()) + ':' + pad(date.getMinutes());
    const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    if (dayStart(date) === dayStart(now)) return '今天 ' + hm;
    if (dayStart(now) - dayStart(date) === 86400000) return '昨天 ' + hm;
    return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${hm}`;
  }
  function fullTime(at) { const date = stamp(at); return date ? date.toLocaleString('zh-CN') : '时间未知'; }
  function rowLabel(row) { return state.verified[row.id]?.label || row.label || F.projects.label(row.id) || '项目 ' + row.id.slice(0, 8); }
  function rowBoard(row) { const info = state.verified[row.id]; return info && info.status === 'valid' ? (info.board || '') : (row.board || ''); }
  function rowHref(row) {
    const stage = row.stage || 'writer';
    return F.projects.href(stage, row.id, stage !== 'writer' ? rowBoard(row) : '');
  }
  function infoOf(row) { return state.verified[row.id] || { status: 'checking' }; }
  function stateDescription(row) {
    const info = infoOf(row);
    if (info.status === 'checking') return { text: '正在确认项目状态…', tone: 'checking' };
    if (info.status === 'valid') {
      if (info.boardForbidden) return { text: '项目可读；分镜方案无权读取，已去掉旧方案链接，请重新选择方案。', tone: 'warn' };
      if (info.boardCleared) return { text: '项目可读；原分镜方案已失效，已去掉旧方案链接，请重新选择方案。', tone: 'warn' };
      if (info.boardUnverified) return { text: '项目可打开，暂时无法确认上次方案；已先去掉旧方案链接，可重新确认或仅打开项目。', tone: 'warn' };
      return { text: '', tone: 'ok' };
    }
    if (info.status === 'missing') return { text: info.note || '项目不存在或已被删除，无法继续。', tone: 'bad' };
    if (info.status === 'forbidden') return { text: info.note || '没有权限访问这个项目，无法继续。', tone: 'bad' };
    if (info.status === 'mismatch') return { text: info.note || '项目身份已变更，未采用返回的其他项目信息。', tone: 'bad' };
    return { text: info.note || '暂时无法确认项目状态；可以重试，或仍要打开交由目标页校验。', tone: 'warn' };
  }

  function stageChip(row, extraClass) {
    const meta = stageMeta(row.stage);
    const chip = el('span', undefined, 'home-stage' + (extraClass ? ' ' + extraClass : ''));
    chip.append(icon(meta.icon), el('span', meta.label));
    return chip;
  }
  function stateLine(row) {
    const desc = stateDescription(row);
    if (!desc.text) return null;
    return el('p', desc.text, 'home-state home-state-' + desc.tone);
  }
  function actionsFor(row, primaryLabel) {
    const info = infoOf(row);
    const box = el('div', undefined, 'home-card-actions');
    const boardIssue = info.status === 'valid' && (info.boardCleared || info.boardForbidden || info.boardUnverified);
    if (info.status === 'checking') {
      const wait = el('span', '确认中…', 'home-action-disabled');
      wait.setAttribute('aria-disabled', 'true');
      box.append(wait);
    } else if (info.status === 'valid' || info.status === 'unknown') {
      const label = info.status === 'unknown' ? '仍要打开' : boardIssue ? ((row.stage === 'board' || row.stage === 'editing') ? '重新选择方案' : '仅打开项目') : primaryLabel;
      const link = el('a', label, 'home-open-button');
      link.href = rowHref(row);
      link.dataset.open = row.id;
      box.append(link);
    } else {
      const off = el('span', '无法继续', 'home-action-disabled');
      off.setAttribute('aria-disabled', 'true');
      box.append(off);
    }
    if (['missing', 'forbidden', 'mismatch', 'unknown'].includes(info.status) || boardIssue) {
      const retry = el('button', '重新确认', 'home-secondary');
      retry.type = 'button'; retry.dataset.retry = row.id;
      box.append(retry);
    }
    const remove = el('button', '移除记录', 'home-remove');
    remove.type = 'button'; remove.dataset.remove = row.id;
    remove.setAttribute('aria-label', '从本机移除记录：' + rowLabel(row));
    box.append(remove);
    return box;
  }

  function renderContinue(row) {
    const host = $('home-continue');
    if (!row) { host.hidden = true; host.replaceChildren(); return; }
    const info = infoOf(row);
    const desc = stateDescription(row);
    const card = el('article', undefined, 'home-continue-card');
    card.dataset.state = info.status;
    card.setAttribute('aria-labelledby', 'home-continue-title');
    const head = el('div', undefined, 'home-continue-head');
    head.append(el('span', '继续上次', 'home-continue-eyebrow'));
    const badge = el('span', info.status === 'valid' ? '已确认' : desc.tone === 'checking' ? '确认中' : desc.tone === 'bad' ? '无法继续' : '待核对', 'home-state-badge');
    badge.dataset.tone = info.status === 'valid' ? 'ok' : desc.tone;
    head.append(badge);
    const title = el('h2', rowLabel(row), 'home-continue-title');
    title.id = 'home-continue-title';
    const meta = el('div', undefined, 'home-continue-meta');
    meta.append(stageChip(row, 'home-stage-on-primary'));
    const time = el('span', timeText(row.at), 'home-continue-time');
    time.title = fullTime(row.at);
    meta.append(time);
    if (info.boardTitle) meta.append(el('span', '·', 'home-meta-sep'), el('span', '方案 ' + info.boardTitle + (info.boardVersion ? ' · V' + info.boardVersion : ''), 'home-board-name'));
    const code = el('code', row.id, 'home-continue-id');
    code.title = '项目编号';
    meta.append(code);
    const footer = el('div', undefined, 'home-continue-foot');
    footer.append(actionsFor(row, '继续打开'));
    card.append(head, title, meta);
    if (desc.text) card.append(el('p', desc.text, 'home-continue-state'));
    card.append(footer);
    host.replaceChildren(card);
    host.hidden = false;
  }

  function cardFor(row) {
    const info = infoOf(row);
    const desc = stateDescription(row);
    const card = el('article', undefined, 'home-card');
    card.dataset.projectId = row.id;
    card.dataset.state = info.status;
    const head = el('div', undefined, 'home-card-head');
    const title = el('h3', rowLabel(row), 'home-card-title');
    title.title = rowLabel(row);
    head.append(title, stageChip(row));
    const meta = el('p', undefined, 'home-card-meta');
    const time = el('span', timeText(row.at));
    time.title = fullTime(row.at);
    meta.append(time);
    if (info.boardTitle) meta.append(el('span', '·', 'home-meta-sep'), el('span', '方案 ' + info.boardTitle + (info.boardVersion ? ' · V' + info.boardVersion : ''), 'home-board-name'));
    meta.append(el('span', '·', 'home-meta-sep'), el('code', row.id.slice(0, 12) + (row.id.length > 12 ? '…' : ''), 'home-card-id'));
    if (row.stage && !STAGES[row.stage]) meta.append(el('span', '· 位置未记录', 'home-meta-sep'));
    const line = stateLine(row);
    card.append(head, meta);
    if (line) card.append(line);
    card.append(actionsFor(row, '继续打开'));
    return card;
  }

  function renderList(rows) {
    const host = $('home-list');
    host.replaceChildren(...rows.map(cardFor));
    host.hidden = rows.length === 0;
    $('home-list-empty').hidden = !(state.rows.length === 1 && rows.length === 0);
  }

  function render() {
    const rows = state.storage ? state.rows : [];
    $('home-notice').hidden = state.storage;
    if (!state.storage) $('home-notice').textContent = '本机记录不可用：浏览器禁用了本地存储或已满。本次打开不会保存最近记录；仍可按编号打开或新建项目。';
    $('home-empty').hidden = rows.length > 0;
    $('home-continue').hidden = rows.length === 0;
    $('home-recent-section').hidden = rows.length === 0;
    $('home-count').textContent = rows.length ? `本机记录 ${rows.length} / 8 条` : '';
    renderContinue(rows[0]);
    renderList(rows.slice(1));
    if (state.storage && rows.length) $('home-list-empty').hidden = rows.length !== 1;
  }

  async function checkRow(row) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const response = await fetch('/api/projects/' + encodeURIComponent(row.id), { headers: { Accept: 'application/json' }, signal: controller.signal });
      if (response.status === 404) return { status: 'missing', note: '项目不存在或已被删除，无法继续。' };
      if (response.status === 403 || response.status === 401) return { status: 'forbidden', note: '没有权限访问这个项目，无法继续。' };
      if (!response.ok) return { status: 'unknown', note: `服务暂时不可用（${response.status}），可以重试或稍后再看。` };
      let value;
      try { value = await response.json(); } catch (e) { return { status: 'unknown', note: '服务器返回了无法识别的项目数据，可以重试。' }; }
      if (!value || value.id !== row.id) return { status: 'mismatch', note: '项目身份已变更：返回的编号与本机记录不一致，未采用该名称或位置。' };
      let label = confirmTitle(value) || row.label || '';
      let board = row.board || '';
      let boardCleared = false;
      let boardForbidden = false;
      let boardUnverified = false;
      let boardTitle = '';
      let boardVersion = null;
      if (row.stage && row.stage !== 'writer' && board) {
        try {
          const br = await fetch('/api/production/projects/' + encodeURIComponent(row.id) + '/storyboards', { headers: { Accept: 'application/json' }, signal: controller.signal });
          if (br.ok) {
            let boards = null;
            try { boards = await br.json(); } catch (e) { boards = null; }
            if (Array.isArray(boards)) {
              const found = boards.find(item => item && item.id === board);
              if (found) {
                boardTitle = String(found.content?.title || '').trim();
                boardVersion = Number.isFinite(found.version) ? found.version : null;
              } else { board = ''; boardCleared = true; }
            } else { board = ''; boardUnverified = true; }
          } else if (br.status === 403 || br.status === 401) {
            board = ''; boardForbidden = true;
          } else {
            board = ''; boardUnverified = true;
          }
        } catch (e) { board = ''; boardUnverified = true; }
      }
      return { status: 'valid', label, board, boardCleared, boardForbidden, boardUnverified, boardTitle, boardVersion };
    } catch (error) {
      return { status: 'unknown', note: error.name === 'AbortError' ? '确认超时（7 秒）；可以重试，或仍要打开交由目标页校验。' : '无法连接服务确认项目；可以重试，或仍要打开交由目标页校验。' };
    } finally { clearTimeout(timer); }
  }

  function verifyRow(row, renderChecking) {
    const token = (state.tokens[row.id] || 0) + 1;
    state.tokens[row.id] = token;
    if (renderChecking) { state.verified[row.id] = { status: 'checking' }; render(); }
    checkRow(row).then(info => {
      if (state.tokens[row.id] !== token) return;
      state.verified[row.id] = info;
      render();
    });
  }

  function load() {
    if (loading) { loading = false; }
    state.storage = F.projects.storageAvailable();
    state.rows = state.storage ? F.projects.recent() : [];
    state.verified = {};
    state.tokens = {};
    state.rows.forEach(row => { state.verified[row.id] = { status: 'checking' }; });
    render();
    if (state.storage) state.rows.forEach(row => verifyRow(row, false));
  }

  function removeRecord(id) {
    F.projects.forget(id);
    delete state.verified[id];
    state.rows = F.projects.recent();
    render();
    try { F.toast('已移除本机记录'); } catch (e) {}
    const next = state.rows[0] ? document.querySelector('#home-continue [data-open], #home-continue [data-remove]') : document.querySelector('#home-empty .fw-primary-action');
    try { next?.focus?.({ preventScroll: true }); } catch (e) {}
  }

  function openError(message) {
    const box = $('home-open-error');
    box.hidden = !message;
    box.textContent = message || '';
    $('home-open-id').setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  function bind() {
    document.addEventListener('click', event => {
      const remove = event.target.closest('[data-remove]');
      if (remove) { removeRecord(remove.dataset.remove); return; }
      const retry = event.target.closest('[data-retry]');
      if (retry) {
        const row = state.rows.find(item => item.id === retry.dataset.retry);
        if (row) verifyRow(row, true);
      }
    });
    $('home-empty-open').addEventListener('click', () => {
      const input = $('home-open-id');
      input.scrollIntoView({ block: 'center' });
      input.focus({ preventScroll: true });
    });
    $('home-open-form').addEventListener('submit', event => {
      event.preventDefault();
      const raw = $('home-open-id').value.trim();
      const id = F.projects.safe(raw);
      if (!id) {
        openError('项目编号格式不正确：只能包含字母、数字、下划线和连字符，最长 80 位。');
        $('home-open-id').focus();
        return;
      }
      openError('');
      const known = F.projects.recent().find(row => row.id === id);
      if (known) {
        const info = state.verified[id];
        const stage = known.stage || 'writer';
        const board = stage !== 'writer' ? (info && info.status === 'valid' ? (info.board || '') : (known.board || '')) : '';
        location.assign(F.projects.href(stage, id, board));
      } else {
        location.assign(F.projects.href('writer', id));
      }
    });
    $('home-open-id').addEventListener('input', () => { if (!$('home-open-error').hidden) openError(''); });
    window.addEventListener('storage', event => {
      if (!event.key || event.key === 'framepilot:frameow:recent') load();
    });
  }

  function start() {
    const newLink = el('a', '＋ 新建项目', 'fw-primary-action home-top-new');
    newLink.href = '/';
    newLink.setAttribute('aria-label', '新建故事项目');
    try { F.chrome.mount({ homeHref: '/home', project: false, nav: false, actions: [newLink] }); } catch (e) {}
    bind();
    load();
  }
  F.ready(start);
})();
