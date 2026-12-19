'use strict';
/* 帧喵 Frameow · 创作板「关系视图 / 参数编辑」切换
   只读呈现：左列依据（剧本原句、生成时参考资料、已有视觉参考）、中间当前镜头、右列前后镜头。
   不改业务状态：切镜复用 FramePilotWorkspace.selectShot（原选镜逻辑），不提交生成/保存/确认；
   切镜与切换视图不发起写请求；数据按 项目+方案+版本 懒加载，身份变化或从其他页签返回时重新读取。 */
(function () {
  if (window.__frameowRelationsReady) return;
  window.__frameowRelationsReady = true;
  const board = document.getElementById('board');
  const workspace = document.querySelector('.shot-workspace');
  if (!board || !workspace || !window.FramePilotWorkspace) return;

  const $ = id => document.getElementById(id);
  const node = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n; };
  const pad = n => (n < 10 ? '0' : '') + n;
  const ROLE_TEXT = { first: '首帧', key: '关键帧', last: '尾帧' };
  const STAGE_TEXT = { writer: '剧本', board: '创作板', data: '资料库', editing: '剪辑' };
  const state = {
    mode: 'edit', cache: null, pendingKey: '', loading: false, ticket: 0, stale: true,
    drawerTab: 'evidence', drawerOpen: false, lastProject: null, sig: '', video: null, notice: '', versionsFor: ''
  };

  function identity() {
    if (!project || !current) return '';
    return [project.id, current.id, current.version_id || current.version, current.version, current.current_version, current.confirmed, current.source_current, current.source_confirmed].join(':');
  }
  function relationVisible() {
    return state.mode === 'relations' && !relationView.hidden && relationView.getClientRects().length > 0;
  }
  function mediaUrl(value) {
    try {
      const url = new URL(value, location.origin);
      if (!value || !/^https?:$/.test(url.protocol) || url.origin !== location.origin || url.username || url.password) return null;
      return url.href;
    } catch (e) { return null; }
  }
  function sceneOf(shot) {
    if (!shot) return null;
    return (draft?.scenes || []).find(item => item.key === shot.scene_key) || null;
  }
  function selectedVideoFor(key) {
    const list = state.cache?.video || [];
    return list.find(run => run.shot_key === key && Number(run.version) === Number(current.version) && run.selected && run.status === 'succeeded' && mediaUrl(run.media_url)) || null;
  }
  function selectedFirstFrameFor(key) {
    const list = state.cache?.media || [];
    return list.find(run => run.shot_key === key && Number(run.version) === Number(current.version) && run.selected && run.frame_role === 'first' && mediaUrl(run.media_url)) || null;
  }
  function selectedMediaFor(key) {
    const list = state.cache?.media || [];
    return list.filter(run => run.shot_key === key && Number(run.version) === Number(current.version) && run.selected && mediaUrl(run.media_url));
  }
  function stateText() {
    if (!current) return '尚未载入分镜';
    if (current.version !== current.current_version) return '历史版本 V' + current.version + ' · 只读';
    if (!current.source_current) return '来源剧本已变化 · 只读，需重新交接';
    if (!current.source_confirmed) return '来源剧本尚未确认 · 只读';
    return current.confirmed ? '已确认 · 当前版本' : '待确认 · 请逐镜审阅';
  }
  function reviewSummary(shot) {
    if (!state.cache) {
      if (state.loading) return { text: '正在读取程序提醒…', own: [], error: false };
      return { text: '尚未读取程序提醒', own: [], error: false };
    }
    if (state.cache.errors.review) return { text: '程序提醒读取失败：' + state.cache.errors.review, own: [], error: true };
    const issues = Array.isArray(state.cache.review) ? state.cache.review : [];
    const own = issues.filter(item => item.shot_key === shot.key);
    const scene = issues.filter(item => !item.shot_key && item.scene_key === shot.scene_key);
    const global = issues.filter(item => !item.shot_key && !item.scene_key);
    return { text: `本镜 ${own.length} 项 · 同场 ${scene.length} 项 · 全文 ${global.length} 项（程序提醒不代表审核通过）`, own, error: false };
  }
  function scriptBody() {
    if (!current) return { text: '', label: '', note: '' };
    if (current.source_current) {
      return {
        text: String(project?.state?.draft || ''),
        label: `当前剧本正文 · V${current.source_version || project?.state?.version || ''}`,
        note: current.source_confirmed ? '' : '来源剧本尚未确认；这里仅展示已保存的正文。'
      };
    }
    const versions = state.cache?.versions || [];
    const found = versions.find(item => Number(item.version) === Number(current.source_version));
    if (found) return {
      text: String(found.draft || ''),
      label: `依据版本剧本正文 · V${current.source_version}（历史）`,
      note: `当前项目剧本已更新到 V${project?.state?.version ?? '?'}；本分镜来源是 V${current.source_version}，没有用当前正文冒充。`
    };
    return {
      text: '',
      label: '依据版本剧本正文',
      note: `无法读取依据版本 V${current.source_version} 的正文；下方只显示分镜保存的原句。`
    };
  }
  function excerpt(text, needle, radius) {
    if (!text || !needle) return null;
    const at = text.indexOf(needle);
    if (at < 0) return null;
    const start = Math.max(0, at - radius), end = Math.min(text.length, at + needle.length + radius);
    return { before: (start > 0 ? '…' : '') + text.slice(start, at), match: needle, after: text.slice(at + needle.length, end) + (end < text.length ? '…' : '') };
  }
  function excerptNode(value) {
    const p = node('p', undefined, 'relation-quote');
    if (!value) return p;
    p.append(document.createTextNode(value.before), node('mark', value.match), document.createTextNode(value.after));
    return p;
  }
  function chip(text, tone) { const n = node('span', text, 'relation-chip'); if (tone) n.dataset.tone = tone; return n; }

  /* ---------- 静态骨架（动态插入，避免影响旧页面/测试夹具） ---------- */
  const switchBar = node('div', undefined, 'relation-switch');
  switchBar.id = 'board-view-switch';
  switchBar.setAttribute('role', 'group');
  switchBar.setAttribute('aria-label', '创作板视图');
  [['relations', '关系视图'], ['edit', '参数编辑']].forEach(([view, label]) => {
    const b = node('button', label, 'relation-switch-btn');
    b.type = 'button'; b.dataset.view = view; b.setAttribute('aria-pressed', 'false');
    switchBar.append(b);
  });

  const relationView = node('section', undefined, 'relation-view');
  relationView.id = 'relation-view';
  relationView.hidden = true;
  relationView.setAttribute('aria-labelledby', 'relation-title');

  const head = node('header', undefined, 'relation-head');
  const heading = node('div', undefined, 'relation-heading');
  const eyebrow = node('span', 'RELATION VIEW / 关系视图', 'eyebrow');
  const title = node('h2', '关系视图');
  title.id = 'relation-title';
  const stateLine = node('p', undefined, 'relation-state');
  stateLine.id = 'relation-state';
  const noticeLine = node('p', undefined, 'relation-notice');
  noticeLine.id = 'relation-notice';
  noticeLine.setAttribute('role', 'alert');
  noticeLine.hidden = true;
  heading.append(eyebrow, title, stateLine, noticeLine);
  const actions = node('div', undefined, 'relation-actions');
  actions.setAttribute('role', 'group');
  actions.setAttribute('aria-label', '关系视图操作');
  [['edit', '返回参数编辑'], ['review', '去审查'], ['collapse-assistant', '收起助手，扩大主区']].forEach(([action, label]) => {
    const b = node('button', label, 'relation-action-btn' + (action === 'edit' ? ' relation-primary' : ''));
    b.type = 'button'; b.dataset.relationAction = action;
    actions.append(b);
  });
  head.append(heading, actions);
  const announce = node('p', undefined, 'relation-sr-only');
  announce.id = 'relation-announce';
  announce.setAttribute('role', 'status');
  announce.setAttribute('aria-live', 'polite');

  const layout = node('div', undefined, 'relation-layout');
  layout.id = 'relation-layout';
  const stage = node('section', undefined, 'relation-stage');
  stage.id = 'relation-stage';
  stage.tabIndex = -1;
  stage.setAttribute('aria-label', '当前镜头');
  const stageBody = node('div', undefined, 'relation-stage-body');
  stageBody.id = 'relation-stage-body';
  stage.append(stageBody);
  const evidence = node('aside', undefined, 'relation-evidence');
  evidence.id = 'relation-evidence';
  evidence.setAttribute('aria-label', '依据');
  const neighbors = node('aside', undefined, 'relation-neighbors');
  neighbors.id = 'relation-neighbors';
  neighbors.setAttribute('aria-label', '前后镜头');
  layout.append(stage, evidence, neighbors);

  const drawer = node('div', undefined, 'relation-drawer');
  drawer.id = 'relation-drawer';
  const drawerBar = node('div', undefined, 'relation-drawer-bar');
  drawerBar.setAttribute('role', 'tablist');
  drawerBar.setAttribute('aria-label', '依据与邻镜');
  const tabEvidence = node('button', '依据', 'relation-drawer-tab');
  tabEvidence.type = 'button'; tabEvidence.setAttribute('role', 'tab'); tabEvidence.dataset.relationTab = 'evidence';
  const tabNeighbors = node('button', '邻镜', 'relation-drawer-tab');
  tabNeighbors.type = 'button'; tabNeighbors.setAttribute('role', 'tab'); tabNeighbors.dataset.relationTab = 'neighbors';
  const drawerToggle = node('button', '展开', 'relation-drawer-toggle');
  drawerToggle.type = 'button'; drawerToggle.dataset.relationAction = 'drawer-toggle'; drawerToggle.setAttribute('aria-expanded', 'false');
  drawerBar.append(tabEvidence, tabNeighbors, drawerToggle);
  const drawerEvidence = node('div', undefined, 'relation-drawer-panel');
  drawerEvidence.id = 'relation-drawer-evidence';
  drawerEvidence.setAttribute('role', 'tabpanel');
  const drawerNeighbors = node('div', undefined, 'relation-drawer-panel');
  drawerNeighbors.id = 'relation-drawer-neighbors';
  drawerNeighbors.setAttribute('role', 'tabpanel');
  drawer.append(drawerBar, drawerEvidence, drawerNeighbors);

  relationView.append(head, announce, layout, drawer);
  workspace.insertBefore(switchBar, workspace.firstChild);
  workspace.insertBefore(relationView, switchBar.nextSibling);
  board.dataset.boardView = 'edit';
  const deck = workspace.querySelector('.shot-deck');
  const editor = workspace.querySelector('.shot-editor');
  if (!deck || !editor) return;

  /* ---------- 视图切换 ---------- */
  function updateSwitch() {
    for (const b of switchBar.children) b.setAttribute('aria-pressed', String(b.dataset.view === state.mode));
  }
  function updateAssistantAction() {
    const btn = relationView.querySelector('[data-relation-action="collapse-assistant"]');
    if (!btn) return;
    const root = $('studio-root'), assistant = $('assistant-panel');
    const collapsed = root?.classList.contains('studio-assistant-collapsed');
    const mobile = window.matchMedia('(max-width:1023px)').matches;
    btn.hidden = mobile || collapsed || !assistant || getComputedStyle(assistant).display === 'none';
  }
  function pauseVideo() {
    if (state.video) { try { state.video.pause(); } catch (e) {} }
    for (const v of relationView.querySelectorAll('video')) { try { v.pause(); } catch (e) {} }
  }
  function setMode(mode, options = {}) {
    mode = mode === 'relations' ? 'relations' : 'edit';
    const previous = state.mode;
    state.mode = mode;
    board.dataset.boardView = mode;
    document.body.classList.toggle('fw-relations-mode', mode === 'relations');
    relationView.hidden = mode !== 'relations';
    updateSwitch();
    if (mode === 'relations') {
      state.notice = '';
      if (previous !== 'relations') { state.sig = ''; ensureData(); render(true); }
      else render(true);
      updateAssistantAction();
      try { stage.focus({ preventScroll: true }); } catch (e) {}
      requestAnimationFrame(revealStage);
    } else {
      pauseVideo();
      state.video = null;
      if (previous === 'relations' && !options.silent) {
        const card = document.querySelector('#shots .shot-card[aria-pressed="true"]');
        try { (card || $('editor-heading'))?.focus?.({ preventScroll: true }); } catch (e) {}
      }
    }
  }
  switchBar.addEventListener('click', event => {
    const btn = event.target.closest('[data-view]');
    if (btn) setMode(btn.dataset.view);
  });
  relationView.addEventListener('click', event => {
    const action = event.target.closest('[data-relation-action]');
    if (action) { runAction(action.dataset.relationAction, action); return; }
    const tab = event.target.closest('[data-relation-tab]');
    if (tab) { state.drawerTab = tab.dataset.relationTab === 'neighbors' ? 'neighbors' : 'evidence'; state.drawerOpen = true; render(true); return; }
    const neighbor = event.target.closest('[data-relation-neighbor]');
    if (neighbor) { attemptSelect(Number(neighbor.dataset.relationIndex)); return; }
    const empty = event.target.closest('[data-relation-goto]');
    if (empty) { runAction(empty.dataset.relationGoto, empty); }
  });
  function runAction(name, trigger) {
    if (name === 'edit') setMode('edit');
    else if (name === 'review') {
      pauseVideo();
      if (isCompact()) setMode('edit', { silent: true });
      if (clickStageTab('文字审核')) {
        setTimeout(() => {
          const panel = $('model-review-panel') || document.querySelector('.review');
          if (panel) { panel.scrollIntoView({ block: 'start' }); const focusable = panel.querySelector('h2, h3, button'); if (focusable) { try { focusable.focus({ preventScroll: true }); } catch (e) {} } }
        }, 80);
      }
    } else if (name === 'collapse-assistant') {
      const btn = [...document.querySelectorAll('#assistant-panel button')].find(b => b.textContent.trim() === '收起助手');
      if (btn) btn.click(); else updateAssistantAction();
    } else if (name === 'drawer-toggle') {
      state.drawerOpen = !state.drawerOpen;
      render(true);
      if (!state.drawerOpen) requestAnimationFrame(revealStage);
    } else if (name === 'goto-media') {
      if (isCompact()) setMode('edit', { silent: true });
      if (clickStageTab('图片素材')) setTimeout(() => $('media-panel')?.scrollIntoView({ block: 'start' }), 60);
    } else if (name === 'goto-video') {
      if (isCompact()) setMode('edit', { silent: true });
      if (clickStageTab('视频与检查')) setTimeout(() => $('video-runtime-panel')?.scrollIntoView({ block: 'start' }), 60);
    }
  }
  function isCompact() { return relationView.clientWidth > 0 && relationView.clientWidth < 820; }
  function revealStage() {
    if (state.mode !== 'relations' || !relationView || relationView.clientWidth >= 820) return;
    try {
      const rect = relationView.getBoundingClientRect();
      if (rect.top < 0 || rect.top > 130) relationView.scrollIntoView({ block: 'start' });
    } catch (e) {}
  }
  function clickStageTab(label) {
    const tabs = [...document.querySelectorAll('.studio-stage-tabs button')];
    const btn = tabs.find(b => b.textContent.trim() === label);
    if (!btn) return false;
    btn.click();
    return true;
  }
  function say(text) { announce.textContent = ''; requestAnimationFrame(() => { announce.textContent = text; }); }

  /* ---------- 数据（只读懒加载，按身份缓存） ---------- */
  function ensureData(force) {
    if (!project || !current) return;
    const key = identity();
    if (!key) return;
    if (!force && state.cache && state.cache.key === key && !state.stale) { render(); return; }
    if (state.loading && state.pendingKey === key) return;
    state.pendingKey = key; state.loading = true; state.stale = false;
    const ticket = ++state.ticket;
    const tasks = [
      ['review', () => api(boardUrl() + '/review?version=' + current.version)],
      ['media', () => api(boardUrl() + '/media-runs?version=' + current.version)],
      ['video', () => api(boardUrl() + '/video-runs?version=' + current.version)]
    ];
    if (current.creation_method === 'ai' || current.provenance?.run_id) tasks.push(['runs', () => api(base() + '/storyboard-runs')]);
    if (!current.source_current) tasks.push(['versions', () => api('/api/projects/' + encodeURIComponent(project.id) + '/versions')]);
    Promise.allSettled(tasks.map(([, run]) => run())).then(results => {
      if (ticket !== state.ticket || key !== identity()) return;
      const next = { key, review: [], media: [], video: [], runs: [], versions: [], errors: {} };
      results.forEach((result, index) => {
        const name = tasks[index][0];
        if (result.status !== 'fulfilled') { next.errors[name] = result.reason?.message || '读取失败'; return; }
        const value = result.value;
        if (name === 'review') next.review = Array.isArray(value?.issues) ? value.issues : [];
        else if (name === 'media') next.media = Array.isArray(value?.runs) ? value.runs : [];
        else if (name === 'video') next.video = Array.isArray(value?.runs) ? value.runs : [];
        else if (name === 'runs') next.runs = Array.isArray(value) ? value : [];
        else if (name === 'versions') next.versions = Array.isArray(value) ? value : [];
      });
      state.loading = false;
      state.cache = next;
      render(true);
    });
  }

  /* ---------- 渲染：依据 ---------- */
  function evidenceScript(shot) {
    const block = node('section', undefined, 'relation-block');
    block.dataset.relationBlock = 'script';
    block.append(node('h3', '剧本原句', 'relation-block-title'));
    const quote = String(shot.source_quote || '').trim();
    const scene = sceneOf(shot);
    const sceneMeta = scene ? `场次 · ${scene.title || scene.key}` : '未找到所属场次';
    block.append(node('p', sceneMeta, 'relation-meta'));
    if (quote) {
      const sceneText = String(scene?.source_quote || '');
      const hit = excerpt(sceneText, quote, 70);
      if (hit) { block.append(excerptNode(hit)); block.append(node('p', '高亮为镜头原句在草稿场次引用中的位置。', 'relation-hint')); }
      else {
        block.append(node('blockquote', quote, 'relation-quote-plain'));
        block.append(node('p', sceneText ? '草稿的场次引用中未找到这句原句（可能刚修改、尚未保存）。' : '所属场次没有引用文本，无法定位上下文。', 'relation-hint'));
      }
    } else {
      block.append(node('p', '这一镜还没有填写剧本原文依据（source_quote）。', 'relation-hint'));
    }
    const body = scriptBody();
    if (body.text) {
      block.append(node('p', body.label, 'relation-meta'));
      const hit = quote ? excerpt(body.text, quote, 90) : null;
      if (hit) block.append(excerptNode(hit));
      else block.append(node('p', quote ? '在正文中未定位到原句；请核对版本与保存状态。' : '未填写原句，未在正文中定位。', 'relation-hint'));
      if (body.note) block.append(node('p', body.note, 'relation-hint'));
    } else if (body.note) {
      block.append(node('p', body.note, 'relation-hint'));
    }
    return block;
  }

  function evidenceReference() {
    const block = node('section', undefined, 'relation-block');
    block.dataset.relationBlock = 'reference';
    const titleNode = node('h3', '生成时参考资料', 'relation-block-title');
    block.append(titleNode);
    const status = node('p', undefined, 'relation-ref-state');
    block.append(status);
    block.append(node('p', '生成时带入的资料快照，对全部镜头通用；不表示某句资料支撑某个镜头，也不代表当前固定资料仍然有效。', 'relation-hint'));
    const quoteList = node('div', undefined, 'relation-ref-list');
    block.append(quoteList);
    const setState = (value, text) => { status.dataset.relationEvidenceState = value; status.textContent = text; };
    if (!state.cache) {
      setState(state.loading ? 'loading' : 'idle', state.loading ? '正在核对分镜生成记录…' : '尚未读取生成记录。');
      return block;
    }
    if (state.cache.errors.runs) { setState('error', '无法读取运行记录，暂时不能确认生成时参考资料：' + state.cache.errors.runs); return block; }
    if (current.creation_method === 'manual' || !current.provenance) {
      setState('manual', '手工创建 · 无生成时参考资料快照。');
      return block;
    }
    const runId = current.provenance.run_id;
    if (!runId) { setState('missing', '分镜记录里没有生成运行编号，无法核对生成时参考资料。'); return block; }
    const run = (state.cache.runs || []).find(item => item.id === runId && item.project_id === project.id && (!item.board || item.board.id === current.id));
    const snapshotFromBoard = Array.isArray(current.provenance.project_evidence) ? current.provenance.project_evidence : [];
    if (!run) {
      if (snapshotFromBoard.length) {
        setState('unverified', `未能核对运行记录（${String(runId).slice(0, 8)}…）；以下是分镜保存的生成时资料快照，未与运行记录核对。`);
        appendEvidenceItems(quoteList, snapshotFromBoard);
      } else {
        setState('missing', `未找到对应生成运行（${String(runId).slice(0, 8)}…），无法显示生成时参考资料；不会用其他运行的资料替代。`);
      }
      return block;
    }
    const snapshot = Array.isArray(run.manifest?.project_evidence) ? run.manifest.project_evidence : [];
    const generatedVersion = run.board?.version ?? current.version;
    const suffix = Number(current.version) > Number(generatedVersion) ? ` 当前 V${current.version} 是生成时 V${generatedVersion} 之后的修订；快照仍是生成时内容。` : '';
    if (!snapshot.length) {
      setState('empty', `已核对生成运行 ${String(runId).slice(0, 8)}… · 该次生成没有选择项目资料（project_evidence 为空）。${suffix}`);
      return block;
    }
    setState('snapshot', `已核对生成运行 ${String(runId).slice(0, 8)}… · 生成时带入 ${snapshot.length} 段资料。${suffix}`);
    if (snapshotFromBoard.length && JSON.stringify(snapshotFromBoard) !== JSON.stringify(snapshot)) block.append(node('p', '注意：分镜保存记录与运行记录中的资料快照不一致，以运行记录为准，请核对。', 'relation-warning'));
    appendEvidenceItems(quoteList, snapshot);
    return block;
  }
  function appendEvidenceItems(container, items) {
    for (const item of items) {
      const row = node('article', undefined, 'relation-ref-item');
      const label=item.origin==='automatic'?'自动 · '+item.source+' / ':item.origin==='manual'?'手选 · ':'';
      row.append(node('p', label+`${item.title || '资料'} · v${item.version ?? '?'} · 片段 ${item.ordinal ?? '?'}`, 'relation-ref-title'));
      if (item.quote) row.append(node('blockquote', item.quote, 'relation-ref-quote'));
      container.append(row);
    }
  }

  function evidenceVisual(shot) {
    const block = node('section', undefined, 'relation-block');
    block.dataset.relationBlock = 'visual';
    block.append(node('h3', '已有视觉参考', 'relation-block-title'));
    if (!state.cache) { block.append(node('p', state.loading ? '正在读取图片与视频记录…' : '尚未读取图片与视频记录。', 'relation-hint')); return block; }
    if (state.cache.errors.media && state.cache.errors.video) { block.append(node('p', '图片与视频记录读取失败，无法确认已有视觉参考。', 'relation-hint')); return block; }
    const media = selectedMediaFor(shot.key);
    const video = selectedVideoFor(shot.key);
    if (!media.length && !video) {
      block.append(node('p', '当前镜头在本版本尚未选用首帧、关键帧或尾帧。', 'relation-hint'));
      return block;
    }
    if (media.length) {
      const grid = node('div', undefined, 'relation-ref-grid');
      for (const run of media) {
        const fig = node('figure', undefined, 'relation-ref-figure');
        const img = document.createElement('img');
        img.src = mediaUrl(run.media_url); img.alt = `${ROLE_TEXT[run.frame_role] || '参考'} · 镜头 ${shot.key || ''}`; img.loading = 'lazy'; img.decoding = 'async';
        img.addEventListener('error', () => { img.replaceWith(node('span', '图片加载失败', 'relation-thumb-missing')); });
        fig.append(img, node('figcaption', (ROLE_TEXT[run.frame_role] || '参考') + (run.applicable === false ? ' · 当前不可选用' : '')));
        grid.append(fig);
      }
      block.append(grid);
    }
    if (video) block.append(node('p', `已有选用视频（实际 ${video.output?.metadata?.duration_ms ? (video.output.metadata.duration_ms / 1000).toFixed(2) + ' 秒' : '时长读取中'}），显示在中间主视觉。`, 'relation-hint'));
    if (state.cache.errors.media) block.append(node('p', '图片记录读取失败：' + state.cache.errors.media, 'relation-hint'));
    return block;
  }

  /* ---------- 渲染：中间当前镜头 ---------- */
  function buildStage(shot, index, total) {
    const fragment = document.createDocumentFragment();
    const scene = sceneOf(shot);
    const shotHead = node('div', undefined, 'relation-shot-head');
    shotHead.append(node('span', `镜 ${pad(index + 1)} / ${pad(total)}`, 'relation-index'), node('span', shot.key || '未命名镜头', 'relation-shot-key'), chip(stateText(), readonly() ? 'readonly' : current.confirmed ? 'ok' : 'pending'));
    if (dirty) shotHead.append(chip('草稿 · 未保存', 'dirty'));
    fragment.append(shotHead);
    if (dirty) fragment.append(node('p', `当前有未保存修改：以下画面文字按草稿显示；参考资料、程序提醒与素材对应已保存的 V${current.version}。`, 'relation-hint'));

    const mediaBox = node('div', undefined, 'relation-media');
    mediaBox.id = 'relation-media';
    mediaBox.dataset.relationMediaKind = 'none';
    mediaBox.dataset.ratio = draft.aspect_ratio || current.content?.aspect_ratio || '16:9';
    const hint = node('p', undefined, 'relation-media-hint');
    hint.hidden = true;
    const video = selectedVideoFor(shot.key);
    const firstFrame = selectedFirstFrameFor(shot.key);
    if (video) {
      mediaBox.dataset.relationMediaKind = 'video';
      const player = document.createElement('video');
      player.controls = true; player.preload = 'metadata'; player.playsInline = true; player.src = mediaUrl(video.media_url);
      player.setAttribute('aria-label', `当前选用视频 · 镜 ${index + 1}${shot.key ? ' ' + shot.key : ''}`);
      player.addEventListener('error', () => { hint.textContent = '当前选用视频无法加载；请到「视频与检查」核对素材状态，这里不会自动换片。'; hint.hidden = false; });
      player.addEventListener('loadedmetadata', () => {
        if (!isFinite(player.duration)) return;
        const fact = document.getElementById('relation-video-duration');
        if (fact) fact.textContent = player.duration.toFixed(2) + ' 秒（实测）';
      });
      player.addEventListener('play', () => { for (const other of relationView.querySelectorAll('video')) if (other !== player) other.pause(); });
      state.video = player;
      mediaBox.append(player);
      const note = node('p', `当前选用视频${video.applicable === false ? ' · 当前不可采用（历史版本或确认状态变化）' : ''}`, 'relation-media-caption');
      mediaBox.append(note);
    } else if (firstFrame) {
      mediaBox.dataset.relationMediaKind = 'image';
      const img = document.createElement('img');
      img.src = mediaUrl(firstFrame.media_url); img.alt = `当前选用首帧 · 镜头 ${shot.key || ''}`; img.decoding = 'async';
      img.addEventListener('error', () => { hint.textContent = '当前选用首帧无法加载；请到「图片素材」核对，这里不会自动换图。'; hint.hidden = false; });
      mediaBox.append(img, node('p', `当前选用首帧${firstFrame.applicable === false ? ' · 当前不可采用（历史版本或确认状态变化）' : ''}`, 'relation-media-caption'));
    } else {
      mediaBox.dataset.relationMediaKind = 'none';
      const empty = node('div', undefined, 'relation-media-empty');
      empty.append(node('p', '当前版本这个镜头还没有选用首帧或视频。'), node('p', '只读展示，不会在这里自动生成或选用素材。', 'relation-hint'));
      const buttons = node('div', undefined, 'relation-media-actions');
      const toMedia = node('button', '去图片素材页', 'relation-media-btn'); toMedia.type = 'button'; toMedia.dataset.relationGoto = 'goto-media';
      const toVideo = node('button', '去视频与检查页', 'relation-media-btn'); toVideo.type = 'button'; toVideo.dataset.relationGoto = 'goto-video';
      buttons.append(toMedia, toVideo);
      empty.append(buttons);
      mediaBox.append(empty);
    }
    mediaBox.append(hint);
    fragment.append(mediaBox);

    const review = reviewSummary(shot);
    const facts = node('dl', undefined, 'relation-facts');
    const fact = (label, value, id) => { const row = node('div', undefined, 'relation-fact'); row.append(node('dt', label), node('dd', value)); if (id) row.querySelector('dd').id = id; facts.append(row); return row; };
    fact('镜号', `${pad(index + 1)} / ${pad(total)} · ${shot.key || '未命名'}`);
    fact('计划时长', `${(Number(shot.duration_ms || 0) / 1000).toFixed(1)} 秒`);
    fact('实测视频时长', video ? (video.output?.metadata?.duration_ms ? (video.output.metadata.duration_ms / 1000).toFixed(2) + ' 秒' : '加载后显示') : '未选用视频', 'relation-video-duration');
    fact('景别 / 机位', [shot.shot_size, shot.camera_angle].filter(Boolean).join(' · ') || '未填写');
    fact('场次', scene ? (scene.title || scene.key) : '未关联场次');
    fact('分镜状态', stateText());
    const reviewRow = fact('程序提醒', review.text);
    reviewRow.querySelector('dd').dataset.relationReview = review.error ? 'error' : state.cache ? 'loaded' : 'loading';
    fragment.append(facts);
    if (review.own.length) {
      const list = node('ul', undefined, 'relation-issues');
      for (const item of review.own.slice(0, 4)) list.append(node('li', item.message || '提醒'));
      fragment.append(list);
      if (review.own.length > 4) fragment.append(node('p', `另有 ${review.own.length - 4} 条本镜提醒，请到「去审查」查看全部。`, 'relation-hint'));
    }
    const texts = node('div', undefined, 'relation-shot-text');
    if (shot.purpose) { const p = node('p'); p.append(node('strong', '叙事任务 '), document.createTextNode(shot.purpose)); texts.append(p); }
    if (shot.action) { const p = node('p'); p.append(node('strong', '可见动作 '), document.createTextNode(shot.action)); texts.append(p); }
    if (shot.dialogue) { const p = node('p'); p.append(node('strong', '对白 '), document.createTextNode(shot.dialogue)); texts.append(p); }
    if (texts.children.length) fragment.append(texts);
    return fragment;
  }

  /* ---------- 渲染：前后镜头 ---------- */
  function neighborCard(shot, index, direction) {
    const button = node('button', undefined, 'relation-neighbor');
    button.type = 'button';
    button.dataset.relationNeighbor = direction;
    button.dataset.relationIndex = String(index);
    button.dataset.shotKey = shot.key || '';
    button.setAttribute('aria-label', `${direction === 'prev' ? '上一镜' : '下一镜'}：第 ${index + 1} 镜 ${shot.purpose || shot.key || ''}`);
    const thumbWrap = node('span', undefined, 'relation-neighbor-thumb');
    const frame = firstFrameUrl(shot.key);
    if (frame) { const img = document.createElement('img'); img.src = frame; img.alt = `镜 ${index + 1} 已选首帧`; img.decoding = 'async'; img.loading = 'lazy'; img.addEventListener('error', () => { img.replaceWith(node('span', '首帧加载失败', 'relation-thumb-missing')); }); thumbWrap.append(img); }
    else thumbWrap.append(node('span', '未选用首帧', 'relation-thumb-missing'));
    const meta = node('span', undefined, 'relation-neighbor-meta');
    meta.append(
      node('span', `${pad(index + 1)} · ${shot.shot_size || '景别待定'} · ${(Number(shot.duration_ms || 0) / 1000).toFixed(1)}s`, 'relation-neighbor-index'),
      node('strong', shot.purpose || shot.key || '未填写叙事任务', 'relation-neighbor-title')
    );
    button.append(thumbWrap, meta);
    return button;
  }
  function firstFrameUrl(key) {
    const run = selectedFirstFrameFor(key);
    return run ? mediaUrl(run.media_url) : null;
  }
  function connector(from, to) {
    const a = sceneOf(from), b = sceneOf(to);
    const same = a && b && a.key === b.key;
    const label = same ? '同场衔接' : '换场' + (b?.title ? ' · ' + b.title : '');
    const c = node('div', label, 'relation-connector');
    c.dataset.relationConnector = same ? 'same-scene' : 'scene-change';
    return c;
  }
  function buildNeighbors(shot, index) {
    const fragment = document.createDocumentFragment();
    fragment.append(node('h3', '前后镜头', 'relation-block-title'));
    const orderNote = dirty ? '按当前编辑顺序（含未保存修改）' : '按已保存的镜头顺序';
    fragment.append(node('p', `${orderNote} · 共 ${draft.shots.length} 镜`, 'relation-meta'));
    const chain = node('div', undefined, 'relation-chain');
    const prev = draft.shots[index - 1], next = draft.shots[index + 1];
    if (prev) { chain.append(neighborCard(prev, index - 1, 'prev'), connector(prev, shot)); }
    else chain.append(node('p', '已是首镜 · 无前镜', 'relation-endpoint'));
    const currentMark = node('div', undefined, 'relation-current');
    currentMark.append(node('span', '当前镜头', 'relation-current-label'), node('span', `镜 ${pad(index + 1)} · ${shot.key || '未命名'}`, 'relation-current-key'));
    chain.append(currentMark);
    if (next) { chain.append(connector(shot, next), neighborCard(next, index + 1, 'next')); }
    else chain.append(node('p', '已是尾镜 · 无后镜', 'relation-endpoint'));
    fragment.append(chain);
    fragment.append(node('p', '← → 方向键可切换镜头；切镜只读，不会提交生成或改动镜头参数。', 'relation-hint'));
    return fragment;
  }

  /* ---------- 渲染总入口 ---------- */
  function render(force) {
    if (state.mode !== 'relations') return;
    if (!current || !draft || !draft.shots?.length) return;
    const shot = draft.shots[selected] || draft.shots[0];
    const index = Math.max(0, Math.min(selected, draft.shots.length - 1));
    const sig = [identity(), selected, dirty, state.drawerOpen, state.drawerTab, state.pendingKey, state.loading, state.cache?.key || '', Object.keys(state.cache?.errors || {}).join(','), state.notice].join('|');
    if (!force && sig === state.sig) return;
    state.sig = sig;
    title.textContent = '关系视图 · ' + (draft.title || '未命名分镜');
    stateLine.textContent = [stateText(), dirty ? '有未保存修改（显示草稿）' : '已保存', `第 ${index + 1} / ${draft.shots.length} 镜`].join(' · ');
    noticeLine.hidden = !state.notice;
    noticeLine.textContent = state.notice || '';
    stageBody.replaceChildren(buildStage(shot, index, draft.shots.length));
    const evidenceFragment = document.createDocumentFragment();
    evidenceFragment.append(evidenceScript(shot), evidenceReference(), evidenceVisual(shot));
    evidence.replaceChildren(evidenceFragment.cloneNode(true));
    const neighborFragment = buildNeighbors(shot, index);
    neighbors.replaceChildren(neighborFragment.cloneNode(true));
    drawerEvidence.replaceChildren(evidenceFragment.cloneNode(true));
    drawerNeighbors.replaceChildren(neighborFragment.cloneNode(true));
    drawerEvidence.hidden = !(state.drawerOpen && state.drawerTab === 'evidence');
    drawerNeighbors.hidden = !(state.drawerOpen && state.drawerTab === 'neighbors');
    tabEvidence.setAttribute('aria-selected', String(state.drawerTab === 'evidence'));
    tabNeighbors.setAttribute('aria-selected', String(state.drawerTab === 'neighbors'));
    tabEvidence.setAttribute('aria-controls', 'relation-drawer-evidence');
    tabNeighbors.setAttribute('aria-controls', 'relation-drawer-neighbors');
    drawerToggle.textContent = state.drawerOpen ? '收起' : '展开';
    drawerToggle.setAttribute('aria-expanded', String(state.drawerOpen));
    updateAssistantAction();
  }

  /* ---------- 切镜 / 键盘 ---------- */
  function attemptSelect(index) {
    if (!draft || index < 0 || index >= draft.shots.length) return false;
    pauseVideo();
    const ok = window.FramePilotWorkspace?.selectShot?.(index);
    if (!ok) {
      state.notice = '当前镜头有未通过校验的参数，请先返回参数编辑修正，再切换镜头。';
      state.sig = '';
      render(true);
      say(state.notice);
      return false;
    }
    state.notice = '';
    state.stale = false;
    requestAnimationFrame(() => { try { stage.focus({ preventScroll: true }); } catch (e) {} revealStage(); });
    return true;
  }
  function onKeyDown(event) {
    if (state.mode !== 'relations' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    if (!relationVisible()) return;
    if (document.querySelector('dialog[open], .fw-palette-backdrop')) return;
    const target = event.target;
    if (target?.closest?.('input,textarea,select,video,audio,[contenteditable="true"],dialog,.fw-palette-backdrop,.fw-popover,#assistant-panel')) return;
    if (target?.closest?.('button,a') && !target.closest('#relation-view')) return;
    const next = selected + (event.key === 'ArrowRight' ? 1 : -1);
    if (next < 0 || next >= draft.shots.length) {
      say(event.key === 'ArrowRight' ? '已是最后一镜，无法继续向后。' : '已是第一镜，无法继续向前。');
      return;
    }
    event.preventDefault();
    if (attemptSelect(next)) say(`第 ${next + 1} 镜，共 ${draft.shots.length} 镜，${((draft.shots[next].duration_ms || 0) / 1000).toFixed(1)} 秒。`);
  }
  document.addEventListener('keydown', onKeyDown);

  /* ---------- 上下文 / 页签 / 助手联动 ---------- */
  window.addEventListener('framepilot:studio-context', event => {
    const ctx = event?.detail || window.FramePilotWorkspace?.getContext?.() || {};
    const pid = ctx.project_id || null;
    if (state.lastProject && pid && pid !== state.lastProject && state.mode === 'relations') setMode('edit', { silent: true });
    if (pid) state.lastProject = pid;
    const key = identity();
    if (!key) { state.cache = null; state.sig = ''; if (state.mode === 'relations') render(true); return; }
    if (state.cache && state.cache.key !== key) { state.cache = null; state.stale = true; }
    if (state.mode === 'relations' && relationVisible()) { ensureData(); render(); }
    else state.stale = true;
  });
  workspace.addEventListener('framepilot:show-shot', () => {
    pauseVideo(); state.stale = true;
    if (state.mode === 'relations' && relationVisible()) { ensureData(); render(true); }
  });
  document.addEventListener('click', event => {
    const tab = event.target.closest?.('.studio-stage-tabs button');
    if (!tab) return;
    pauseVideo();
    state.stale = true;
    if (tab.textContent.trim() === '镜头') setTimeout(() => { if (state.mode === 'relations' && relationVisible()) { ensureData(); render(true); } }, 0);
  }, true);
  function watchAssistant() {
    const root = $('studio-root');
    if (root && typeof MutationObserver === 'function') new MutationObserver(updateAssistantAction).observe(root, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('resize', updateAssistantAction);
  }
  watchAssistant();
  window.addEventListener('pagehide', pauseVideo);

  /* 供验收与调试使用（只读入口，不提供写操作） */
  window.StoryboardRelations = {
    mode: () => state.mode,
    open: () => setMode('relations'),
    close: () => setMode('edit'),
    refresh: () => ensureData(true),
    getContext: () => ({ mode: state.mode, identity: identity(), selected, loading: state.loading, cache: state.cache })
  };
})();
