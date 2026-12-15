'use strict';
/* 帧喵 Frameow · 模型设置页（/settings）
   只读写现有接口：GET /api/production/model-profiles、GET /api/production/adapters、
   POST /api/production/model-profiles、PUT /api/production/model-profiles/{id}。
   页面不调用模型、不发起生成或测试，也不显示任何密钥内容。 */
(function () {
  var API = '/api/production';
  var PROFILE_CACHE = [];

  var PURPOSES = {
    data_route: {
      label: '检索决策', group: '资料', texty: true, adapters: ['openai_chat'],
      desc: '判断是否需要检索项目资料，只发送问题；不生成答案，也不改写原文。',
      note: '此处只修改检索决策配置；检索仍由本机检索服务执行，资料问答与编剧继续使用各自的配置。'
    },
    data_answer: {
      label: '资料问答', group: '资料', texty: true, adapters: ['openai_chat'],
      desc: '根据已选原文组织答案，保留文档、版本与段落引用。',
      note: '此处只修改资料问答配置；检索决策、编剧与审核继续使用各自的配置。'
    },
    text: {
      label: '编剧 / 分镜文本', group: '文本', texty: true, adapters: ['openai_chat'],
      desc: '用于剧本创作、修订与分镜草案规划；具体模型能力仍需实际调用验证。',
      note: '编剧与分镜文本共用此职责；分镜审核请使用「文字审核」配置。'
    },
    review: {
      label: '文字审核', group: '文本', texty: true, adapters: ['openai_chat'],
      desc: '对文字分镜做一次显式审核，只返回建议，不改稿、不确认，也不代表影像质量通过。',
      note: '此处只修改文字审核配置；审核结果需要人工核对，不会自动改稿。'
    },
    image: {
      label: '静态帧生成', group: '画面', texty: false, adapters: ['openai_images', 'ark_seedream'],
      desc: '为镜头生成首帧、关键帧或尾帧；需要独立图片 worker 执行，网页请求不会直接调用图片服务。',
      note: '图片执行器不接受文本采样或思考参数；保存的配置会固定到排队任务。'
    },
    video: {
      label: '视频生成', group: '画面', texty: false, adapters: ['ark_seedance'],
      desc: '为单镜生成视频；当前仅接入火山 Seedance 首帧视频执行器，需要本机密钥与独立视频 worker。',
      note: '视频执行器不接受文本采样或思考参数；「首帧输入」是当前视频执行器要求的声明，真实能力未验证。'
    },
    asr: {
      label: '语音识别', group: '语音', texty: false, adapters: [],
      desc: '语音转写职责。当前没有已接入执行器，只能查看已保存的配置声明。',
      note: '接口只保留配置声明；在实现执行器前，保存的配置不会产生可执行任务。'
    },
    tts: {
      label: '语音合成', group: '语音', texty: false, adapters: [],
      desc: '文本转语音职责。当前没有已接入执行器，只能查看已保存的配置声明。',
      note: '接口只保留配置声明；在实现执行器前，保存的配置不会产生可执行任务。'
    }
  };

  var PROTOCOLS = {
    none: { label: '通用兼容 · 使用服务默认', levels: [] },
    effort: { label: '兼容思考参数 · 需模型支持', levels: ['low', 'medium', 'high'] },
    deepseek: { label: 'DeepSeek · 思考接口', levels: ['none', 'low', 'high', 'max'] }
  };

  var LEVEL_LABELS = {
    none: 'none · 不思考', minimal: 'minimal · 最少', low: 'low · 低', medium: 'medium · 中',
    high: 'high · 高', xhigh: 'xhigh · 很高', max: 'max · 最高'
  };

  var ADAPTER_LABELS = {
    openai_chat: 'OpenAI 兼容 · 文本 Chat Completions',
    openai_images: 'OpenAI 兼容 · 图像生成',
    ark_seedream: '火山方舟 · Seedream 图像',
    ark_seedance: '火山方舟 · Seedance 视频',
    vendor_native: '供应商原生协议（预留，无执行器）'
  };

  var FALLBACK_ADAPTERS = {
    openai_chat: { id: 'openai_chat', purposes: ['text', 'review', 'data_route', 'data_answer'], executable: true, status: 'implemented_unverified', description: '兼容 Chat Completions 的文本接口' },
    openai_images: { id: 'openai_images', purposes: ['image'], executable: true, status: 'implemented_unverified', description: '单图文生图接口，需独立图片 worker' },
    ark_seedream: { id: 'ark_seedream', purposes: ['image'], executable: true, status: 'implemented_unverified', description: '火山 Seedream 单图文生图，需本机密钥与图片 worker' },
    ark_seedance: { id: 'ark_seedance', purposes: ['video'], executable: true, status: 'implemented_unverified', description: '火山 Seedance 单首帧视频，需本机密钥与视频 worker' }
  };

  var FIELD_LABELS = {
    name: '配置名称', purpose: '用途', adapter: '适配器', base_url: 'API 基础地址', model: '模型名称',
    api_key_env: '密钥环境变量名', reasoning_protocol: '思考接口规则', reasoning_levels: '思考档位',
    timeout_seconds: '超时', capabilities: '能力声明', parameters: '生成参数', video_options: '视频输出选项',
    expected_version: '期望版本', config: '配置'
  };

  var state = {
    role: 'data_answer',
    profiles: [],
    profilesError: '',
    adapters: null,
    adaptersError: '',
    mode: 'create',
    editing: null,
    busy: false,
    loadToken: 0,
    formDirty: false,
    history: {}
  };

  function $(id) { return document.getElementById(id); }
  function node(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }
  function clear(el) { if (el) el.replaceChildren(); }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function readProjectFromUrl() {
    try { return new URLSearchParams(location.search).get('project') || ''; } catch (e) { return ''; }
  }
  function safeProjectId(value) {
    var id = String(value || '').trim();
    return /^[A-Za-z0-9_-]{1,80}$/.test(id) ? id : '';
  }
  function formatTime(value) {
    if (!value) return '—';
    var date = new Date(value);
    if (isNaN(date.getTime())) return String(value);
    try {
      return date.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return String(value); }
  }

  /* ---------- HTTP ---------- */
  async function request(url, options) {
    var init = options || {};
    var headers = { Accept: 'application/json' };
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (init.headers) headers = Object.assign(headers, init.headers);
    var response;
    try {
      response = await fetch(url, { method: init.method || 'GET', headers: headers, body: init.body });
    } catch (e) {
      var networkError = new Error('无法连接本机服务，请确认 FramePilot 正在运行。');
      networkError.network = true;
      throw networkError;
    }
    var data = null;
    try { data = await response.json(); } catch (e) { data = null; }
    if (!response.ok) {
      var message = typeof (data && data.detail) === 'string' ? data.detail : validationMessage(data);
      if (!message) message = '请求失败（HTTP ' + response.status + '）。';
      var error = new Error(message);
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return data;
  }
  function validationMessage(data) {
    if (!data || !Array.isArray(data.detail)) return '';
    return data.detail.map(function (item) {
      var loc = Array.isArray(item.loc) ? item.loc.filter(function (part) { return part !== 'body'; }).join('.') : '';
      var label = FIELD_LABELS[loc] || loc || '';
      var msg = item.msg || '参数不合法';
      return (label ? label + '：' : '') + msg;
    }).join('；');
  }

  /* ---------- 职责元信息 ---------- */
  function purposeMeta(purpose) { return PURPOSES[purpose] || PURPOSES.text; }
  function purposeLabel(purpose) { return purposeMeta(purpose).label; }
  function profilesForRole(role) {
    return PROFILE_CACHE.filter(function (profile) {
      return profile && profile.config && profile.config.purpose === role;
    });
  }
  function adapterInfo(id) {
    if (state.adapters) {
      for (var i = 0; i < state.adapters.length; i++) {
        if (state.adapters[i] && state.adapters[i].id === id) return state.adapters[i];
      }
    }
    return FALLBACK_ADAPTERS[id] || null;
  }
  function adapterLabel(id) {
    var info = adapterInfo(id);
    var label = ADAPTER_LABELS[id] || (info && info.description) || '';
    return label ? id + ' · ' + label : id;
  }
  function adapterChoices(meta, currentAdapter) {
    var choices = meta.adapters.slice();
    if (currentAdapter && choices.indexOf(currentAdapter) === -1) choices.push(currentAdapter);
    return choices;
  }
  function protocolLabel(protocol) {
    return (PROTOCOLS[protocol] && PROTOCOLS[protocol].label) || protocol || 'none';
  }
  function reasonSummary(config) {
    if (!config) return '—';
    var protocol = config.reasoning_protocol || 'none';
    if (protocol === 'none') return '通用兼容（不使用思考参数）';
    var levels = Array.isArray(config.reasoning_levels) ? config.reasoning_levels : PROTOCOLS[protocol].levels;
    return protocolLabel(protocol) + ' · ' + (levels.length ? levels.join(' / ') : '协议默认');
  }
  function executableState(profile) {
    var config = profile.config || {};
    if (profile.executable) return { ok: true, text: '已接入执行器' };
    if (config.adapter === 'vendor_native') return { ok: false, text: '仅预留，无执行器' };
    return { ok: false, text: '无匹配执行器' };
  }

  /* ---------- 顶栏 ---------- */
  function mountChrome() {
    var projectId = readProjectFromUrl();
    var actions = [];
    try {
      if (window.Frameow && Frameow.projects && Frameow.projects.current) {
        projectId = Frameow.projects.current() || projectId;
      }
    } catch (e) { /* 回退到 URL 参数 */ }
    try {
      if (window.Frameow && Frameow.chrome && Frameow.chrome.mount) {
        var tasksLink = node('a', 'fw-icon-button');
        tasksLink.href = '/tasks' + (projectId ? '?project=' + encodeURIComponent(projectId) : '');
        tasksLink.setAttribute('aria-label', '打开项目任务');
        tasksLink.title = '项目任务';
        var icon = document.createElement('img');
        icon.src = '/static/brand/icons/tasks.svg';
        icon.alt = '';
        icon.width = 19;
        icon.height = 19;
        icon.setAttribute('aria-hidden', 'true');
        tasksLink.append(icon, document.createTextNode('任务'));
        actions.push(tasksLink);
        Frameow.chrome.mount({
          homeHref: '/home',
          current: 'settings',
          nav: true,
          projectId: projectId || undefined,
          actions: actions,
          onLoadProject: function (id) {
            var target = '/settings' + (id ? '?project=' + encodeURIComponent(id) : '');
            location.assign(target);
          }
        });
      }
    } catch (e) { /* 保持页面可用，下面补一个简单页头 */ }
    if (!document.querySelector('.fw-topbar') && !document.querySelector('#studio-nav')) fallbackChrome(projectId);
    renderScope(projectId);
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
    var links = [
      ['创作板', '/storyboard' + (projectId ? '?project=' + encodeURIComponent(projectId) : '')],
      ['任务', '/tasks' + (projectId ? '?project=' + encodeURIComponent(projectId) : '')]
    ];
    links.forEach(function (item) {
      var link = node('a', '', item[0]);
      link.href = item[1];
      nav.append(link);
    });
    var current = node('a', '', '设置');
    current.href = '/settings' + (projectId ? '?project=' + encodeURIComponent(projectId) : '');
    current.setAttribute('aria-current', 'page');
    nav.append(current);
    bar.append(nav);
    document.body.insertBefore(bar, document.body.firstChild);
  }
  function renderScope(projectId) {
    var box = $('scope-project');
    if (!box) return;
    if (!projectId) { box.hidden = true; return; }
    var label = '项目 ' + projectId.slice(0, 8);
    try {
      if (window.Frameow && Frameow.projects && Frameow.projects.label) label = Frameow.projects.label(projectId) || label;
    } catch (e) { /* 使用编号 */ }
    var link = node('a', '', label);
    link.href = '/storyboard?project=' + encodeURIComponent(projectId);
    box.replaceChildren(document.createTextNode('当前项目：'), link, document.createTextNode('（仅用于返回上下文，配置不区分项目）'));
    box.hidden = false;
  }

  /* ---------- 数据读取 ---------- */
  function setBusy(flag) {
    state.busy = flag;
    document.body.classList.toggle('is-busy', flag);
    ['save-config', 'reset-form', 'cancel-edit', 'refresh-profiles'].forEach(function (id) {
      var el = $(id);
      if (el) el.disabled = flag;
    });
    var list = $('profiles-list');
    if (list) {
      Array.prototype.forEach.call(list.querySelectorAll('button'), function (button) { button.disabled = flag; });
    }
    var form = $('config-form');
    if (form) form.setAttribute('aria-busy', String(flag));
    var save = $('save-config');
    if (save) save.textContent = flag ? '读取中…' : (state.mode === 'update' ? '保存新版本' : '保存配置');
  }

  async function loadData(options) {
    var opts = options || {};
    var token = ++state.loadToken;
    setBusy(true);
    var profilesResult = null;
    var adaptersResult = null;
    try { profilesResult = await request(API + '/model-profiles'); } catch (e) { profilesResult = e; }
    try { adaptersResult = await request(API + '/adapters'); } catch (e) { adaptersResult = e; }
    if (token !== state.loadToken) return;
    if (profilesResult instanceof Error) {
      PROFILE_CACHE = [];
      state.profiles = [];
      state.profilesError = profilesResult.message;
    } else {
      PROFILE_CACHE = Array.isArray(profilesResult) ? profilesResult : [];
      state.profiles = PROFILE_CACHE;
      state.profilesError = '';
    }
    if (adaptersResult instanceof Error) {
      state.adapters = null;
      state.adaptersError = adaptersResult.message;
    } else {
      state.adapters = (adaptersResult && Array.isArray(adaptersResult.adapters)) ? adaptersResult.adapters : null;
      state.adaptersError = '';
    }
    setBusy(false);
    renderRoleCounts();
    if (opts.onlyList) {
      renderProfiles();
      renderRoleMeta();
      return;
    }
    renderRole();
  }

  /* ---------- 左栏职责 ---------- */
  function renderRoleCounts() {
    Array.prototype.forEach.call(document.querySelectorAll('.role-link'), function (link) {
      var purpose = link.getAttribute('data-purpose');
      var count = profilesForRole(purpose).length;
      var counter = link.querySelector('[data-count]');
      if (counter) {
        counter.textContent = String(count);
        counter.hidden = count === 0;
      }
      link.href = '?role=' + encodeURIComponent(purpose);
      if (purpose === state.role) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  function renderRoleMeta() {
    var meta = purposeMeta(state.role);
    $('role-eyebrow').textContent = 'ROLE / ' + meta.group;
    $('role-title').textContent = meta.label;
    $('role-desc').textContent = meta.desc;
    var kind = $('role-kind');
    var choices = adapterChoices(meta, state.mode === 'update' && state.editing ? state.editing.config.adapter : '');
    kind.textContent = choices.length ? '远程接口' : '暂无执行器';
    kind.className = 'fw-chip' + (choices.length ? '' : ' fw-chip--warn');
    kind.hidden = false;
    var count = profilesForRole(state.role).length;
    var badge = $('role-count-badge');
    badge.textContent = count ? count + ' 份配置' : '暂无配置';
    badge.hidden = false;
    var notes = [meta.note];
    if (state.adaptersError) notes.push('适配器状态接口暂不可用（' + state.adaptersError + '），下拉使用内置白名单。');
    $('role-note').textContent = notes.join(' ');
  }

  function renderRole() {
    renderRoleMeta();
    renderProfiles();
    renderEditor();
  }

  /* ---------- 已保存配置 ---------- */
  function renderProfiles() {
    var listEl = $('profiles-list');
    var stateEl = $('profiles-state');
    clear(listEl);
    var items = state.profilesError ? [] : profilesForRole(state.role);
    stateEl.dataset.kind = '';
    if (state.profilesError) {
      stateEl.hidden = false;
      stateEl.dataset.kind = 'error';
      stateEl.textContent = '无法读取模型配置：' + state.profilesError + '。页面不会展示虚构配置，保存已暂时禁用。';
      var retry = node('button', 'text-button', '重新读取');
      retry.type = 'button';
      retry.onclick = function () { loadData(); };
      stateEl.append(' ', retry);
      return;
    }
    stateEl.hidden = false;
    if (!items.length) {
      stateEl.textContent = '该职责还没有配置。用下方表单创建第一份，保存不会调用模型。';
      return;
    }
    stateEl.textContent = '已读取 ' + items.length + ' 份配置（按接口返回顺序）。需要修改时请保存为它的新版本。';
    items.forEach(function (profile) {
      listEl.append(profileCard(profile));
    });
  }

  function profileCard(profile) {
    var config = profile.config || {};
    var card = node('article', 'profile-card');
    var head = node('div', 'profile-head');
    var title = node('div', 'profile-title');
    var name = node('h3', 'profile-name', config.name || '未命名配置');
    var sub = node('p', 'profile-sub', 'V' + profile.version + (profile.current_version && profile.current_version !== profile.version ? ' · 当前 V' + profile.current_version : ' · 当前版本') + ' · ' + purposeLabel(config.purpose));
    title.append(name, sub);
    var chips = node('div', 'profile-chips');
    var executable = executableState(profile);
    var execChip = node('span', 'profile-chip ' + (executable.ok ? 'profile-chip--ok' : 'profile-chip--off'), (executable.ok ? '✓ ' : '× ') + executable.text);
    chips.append(execChip);
    if (profile.capabilities_verified === false) chips.append(node('span', 'profile-chip profile-chip--warn', '能力未验证'));
    head.append(title, chips);
    card.append(head);

    var facts = node('dl', 'profile-facts');
    function fact(label, content) {
      var wrap = node('div', 'profile-fact');
      wrap.append(node('dt', '', label));
      var dd = node('dd');
      if (content instanceof Node) dd.append(content);
      else dd.textContent = content === undefined || content === null || content === '' ? '—' : String(content);
      wrap.append(dd);
      facts.append(wrap);
      return dd;
    }
    fact('适配器', adapterLabel(config.adapter || '—'));
    fact('模型', config.model || '—');
    var url = node('code', '', config.base_url || '—');
    fact('API 基础地址', url);
    var env = config.api_key_env || '';
    if (env) {
      var envWrap = node('span');
      envWrap.append(node('code', '', env), node('span', 'env-hint', '需在 .env 配置'));
      fact('密钥环境变量', envWrap);
    } else {
      fact('密钥环境变量', '未填写（视为无需密钥）');
    }
    fact('思考规则', reasonSummary(config));
    fact('超时', (config.timeout_seconds || 90) + ' 秒');
    fact('创建时间', formatTime(profile.created_at));
    card.append(facts);
    card.append(node('p', 'profile-hint', '可执行表示该用途与适配器组合已接入执行器；接口标记 capabilities_verified=false，真实供应商能力尚未验证。'));

    var actions = node('div', 'profile-actions');
    var edit = node('button', 'btn secondary small', '保存为新版本');
    edit.type = 'button';
    edit.disabled = state.busy;
    edit.addEventListener('click', function () { startEdit(profile); });
    var history = node('button', 'text-button', '历史版本');
    history.type = 'button';
    history.disabled = state.busy;
    history.setAttribute('aria-expanded', 'false');
    var historyBox = node('div', 'profile-history');
    historyBox.hidden = true;
    history.addEventListener('click', function () { toggleHistory(profile, historyBox, history); });
    actions.append(edit, history);
    card.append(actions, historyBox);
    return card;
  }

  async function toggleHistory(profile, box, button) {
    if (!box.hidden) {
      box.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      return;
    }
    box.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    var latest = profile.current_version || profile.version;
    var cache = state.history[profile.id];
    if (cache && cache.latest === latest) return;
    clear(box);
    box.append(node('p', 'profile-hint', '正在读取版本历史…'));
    var versions = [];
    var started = Math.max(1, latest - 9);
    try {
      var jobs = [];
      for (var v = latest; v >= started; v--) {
        if (v === profile.version) jobs.push(Promise.resolve(profile));
        else jobs.push(request(API + '/model-profiles/' + encodeURIComponent(profile.id) + '/versions/' + v));
      }
      versions = await Promise.all(jobs);
    } catch (e) {
      clear(box);
      box.append(node('p', 'profile-hint', '无法读取版本历史：' + e.message));
      return;
    }
    state.history[profile.id] = { latest: latest, items: versions };
    clear(box);
    box.append(node('h4', '', '版本历史（最多显示最近 10 个版本）'));
    var ul = node('ul', 'history-list');
    versions.forEach(function (item) {
      var li = node('li', 'history-item');
      var config = item.config || {};
      var left = node('span');
      left.append(node('strong', '', 'V' + item.version));
      left.append(document.createTextNode(' · ' + (config.model || '—') + ' · ' + (config.adapter || '—')));
      li.append(left, node('span', '', '密钥 ' + (config.api_key_env || '无') + ' · ' + formatTime(item.created_at)));
      ul.append(li);
    });
    box.append(ul);
    if (latest > 10) box.append(node('p', 'profile-hint', '共 ' + latest + ' 个版本，仅显示最近 10 个；旧版本仍保存在接口中。'));
  }

  /* ---------- 表单 ---------- */
  function renderEditor() {
    var meta = purposeMeta(state.role);
    $('config-purpose').value = meta.label + '（' + state.role + '）';
    if (state.mode === 'update' && state.editing) fillForm(state.editing);
    else resetFormValues();
    syncEditorUI();
  }

  function resetFormValues() {
    var form = $('config-form');
    if (form) form.reset();
    $('config-name').value = '';
    $('config-url').value = '';
    $('config-model').value = '';
    $('config-env').value = '';
    $('config-protocol').value = 'none';
    $('config-timeout').value = '90';
    $('config-first-frame').checked = state.role === 'video';
    state.formDirty = false;
    renderAdapterOptions('');
    renderReasoningOptions();
    clearMessages();
  }

  function fillForm(profile) {
    var config = profile.config || {};
    $('config-name').value = config.name || '';
    $('config-url').value = config.base_url || '';
    $('config-model').value = config.model || '';
    $('config-env').value = config.api_key_env || '';
    $('config-timeout').value = String(config.timeout_seconds || 90);
    renderAdapterOptions(config.adapter || '');
    var protocol = PROTOCOLS[config.reasoning_protocol] ? config.reasoning_protocol : 'none';
    $('config-protocol').value = protocol;
    renderReasoningOptions();
    var levels = Array.isArray(config.reasoning_levels) ? config.reasoning_levels : [];
    Array.prototype.forEach.call($('reasoning-options').querySelectorAll('input[type="checkbox"]'), function (input) {
      input.checked = levels.indexOf(input.value) !== -1;
    });
    var firstFrame = !!(config.capabilities && config.capabilities.first_frame);
    $('config-first-frame').checked = state.role === 'video' ? firstFrame : false;
    state.formDirty = false;
    clearMessages();
  }

  function renderAdapterOptions(currentAdapter) {
    var meta = purposeMeta(state.role);
    var select = $('config-adapter');
    var choices = adapterChoices(meta, currentAdapter);
    select.replaceChildren();
    if (!choices.length) {
      var empty = node('option', '', '暂无已接入执行器');
      empty.value = '';
      select.append(empty);
      select.disabled = true;
      $('adapter-desc').textContent = '该职责目前没有已实现适配器（vendor_native 仅预留），无法保存可执行配置。';
      $('adapter-desc').dataset.kind = 'error';
      return;
    }
    select.disabled = false;
    choices.forEach(function (id) {
      var info = adapterInfo(id);
      var option = node('option', '', id + ' · ' + (info && info.executable === false ? '仅预留' : (ADAPTER_LABELS[id] || id)));
      option.value = id;
      select.append(option);
    });
    if (currentAdapter && choices.indexOf(currentAdapter) !== -1) select.value = currentAdapter;
    updateAdapterDescription();
  }

  function updateAdapterDescription() {
    var id = $('config-adapter').value;
    var info = adapterInfo(id);
    var hint = $('adapter-desc');
    hint.dataset.kind = '';
    if (!id) { hint.textContent = '该职责目前没有可用适配器。'; return; }
    var parts = [];
    parts.push(adapterLabel(id));
    if (info && info.status) {
      parts.push(info.status === 'implemented_unverified' ? '已实现、未验证供应商能力'
        : info.status === 'reserved' ? '仅预留执行器，当前不可执行'
        : info.status);
    }
    hint.textContent = parts.join(' · ') + '。能力声明不等同于真实连通性验证。';
  }

  function renderReasoningOptions() {
    var meta = purposeMeta(state.role);
    var protocolField = $('protocol-field');
    var protocol = $('config-protocol');
    var field = $('reasoning-field');
    var box = $('reasoning-options');
    if (!meta.texty) {
      protocolField.hidden = true;
      protocol.value = 'none';
      field.hidden = true;
      clear(box);
      return;
    }
    protocolField.hidden = false;
    var selected = PROTOCOLS[protocol.value] || PROTOCOLS.none;
    field.hidden = selected.levels.length === 0;
    clear(box);
    selected.levels.forEach(function (level) {
      var label = node('label');
      var input = document.createElement('input');
      input.type = 'checkbox';
      input.value = level;
      input.name = 'reasoning_levels';
      input.addEventListener('change', function () { state.formDirty = true; });
      label.append(input, node('span', '', LEVEL_LABELS[level] || level));
      box.append(label);
    });
    var hint = $('protocol-hint');
    hint.textContent = protocol.value === 'none'
      ? '通用兼容：不发送思考参数。'
      : '规则只是配置声明，不代表模型能力已验证；不勾选档位时使用协议默认支持的档位。';
  }

  function checkedReasoningLevels() {
    var levels = [];
    Array.prototype.forEach.call($('reasoning-options').querySelectorAll('input[type="checkbox"]'), function (input) {
      if (input.checked) levels.push(input.value);
    });
    return levels;
  }

  function syncEditorUI() {
    var meta = purposeMeta(state.role);
    var canCreate = meta.adapters.length > 0;
    var updateMode = state.mode === 'update' && !!state.editing;
    $('editor-heading').textContent = updateMode ? '保存新版本' : '新建配置版本';
    $('cancel-edit').hidden = !updateMode;
    var mode = $('editor-mode');
    clear(mode);
    if (updateMode) {
      var profile = state.editing;
      var next = (profile.version || 1) + 1;
      mode.append(
        document.createTextNode('正在编辑「' + ((profile.config && profile.config.name) || '未命名配置') + '」：保存会创建 V' + next + ' 版本，'),
        node('strong', '', '期望版本 V' + profile.version),
        document.createTextNode('；旧版本不会被覆盖。')
      );
    } else {
      mode.textContent = canCreate
        ? '为当前职责创建一份新的命名配置；保存后为 V1。'
        : '该职责目前没有已接入执行器，不能新建可执行配置。';
    }
    var save = $('save-config');
    save.textContent = state.busy ? '读取中…' : (updateMode ? '保存新版本' : '保存配置');
    var blockedNoAdapter = !updateMode && !canCreate;
    var blockedByList = !!state.profilesError;
    save.disabled = state.busy || blockedNoAdapter || blockedByList;
    if (blockedByList) save.title = '配置列表读取失败，无法确认同名配置，暂不能保存';
    else if (blockedNoAdapter) save.title = '该职责没有可用适配器';
    else save.removeAttribute('title');
    $('capability-line').hidden = state.role !== 'video';
    var protocol = $('config-protocol').value;
    if (meta.texty && protocol !== 'none') {
      var hint = $('form-notice');
      if (!hint.textContent) hint.textContent = '切换为非 none 协议时，保存会移除原配置中的 temperature / seed（思考接口不接受这些参数）。';
    }
  }

  function clearMessages() {
    var message = $('form-message');
    message.hidden = true;
    message.dataset.kind = '';
    message.replaceChildren();
    $('form-notice').textContent = '';
    ['config-name', 'config-url', 'config-model', 'config-env', 'config-timeout'].forEach(function (id) {
      var input = $(id);
      if (input) input.classList.remove('input-error');
    });
  }
  function showFormMessage(text, kind, action) {
    var message = $('form-message');
    message.hidden = false;
    message.dataset.kind = kind || 'error';
    message.replaceChildren(document.createTextNode(text));
    if (action) {
      var button = node('button', 'text-button', action.label);
      button.type = 'button';
      button.addEventListener('click', action.onClick);
      message.append(' ', button);
    }
  }
  function setFieldHint(id, text, kind) {
    var hint = $(id);
    if (!hint) return;
    hint.textContent = text;
    hint.dataset.kind = kind || '';
  }

  function validateForm() {
    clearMessages();
    var form = $('config-form');
    $('config-name').value = $('config-name').value.trim();
    $('config-url').value = $('config-url').value.trim();
    $('config-model').value = $('config-model').value.trim();
    $('config-env').value = $('config-env').value.trim();
    var invalid = form.querySelector(':invalid');
    if (invalid) {
      invalid.classList.add('input-error');
      if (typeof invalid.reportValidity === 'function') invalid.reportValidity();
      if (typeof invalid.focus === 'function') invalid.focus();
      showFormMessage('请先补全或修正标出的字段。', 'error');
      return false;
    }
    var problems = [];
    var rawUrl = $('config-url').value;
    try {
      var parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') problems.push('API 基础地址须为 http(s)。');
      if (parsed.username || parsed.password) problems.push('API 基础地址不能包含账号或密码。');
      if (parsed.search || parsed.hash) problems.push('API 基础地址不能包含查询参数或片段。');
      if (/\\|\s/.test(rawUrl)) problems.push('API 基础地址不能包含空格或反斜杠。');
    } catch (e) {
      problems.push('API 基础地址不是有效 URL。');
    }
    var env = $('config-env').value;
    if (env && !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(env)) {
      problems.push('密钥环境变量名须以字母或下划线开头，只能包含字母、数字和下划线。');
    }
    var timeout = Number($('config-timeout').value);
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600) problems.push('超时须为 1–600 的整数秒。');
    var adapter = $('config-adapter').value;
    if (!adapter) problems.push('当前职责没有可用适配器，无法保存配置。');
    if (problems.length) {
      showFormMessage(problems.join(' '), 'error');
      return false;
    }
    return true;
  }

  function buildConfig() {
    var base;
    if (state.mode === 'update' && state.editing && state.editing.config) {
      base = clone(state.editing.config);
    } else {
      base = { schema_version: 1 };
    }
    var purpose = state.role;
    var meta = purposeMeta(purpose);
    base.schema_version = 1;
    base.name = $('config-name').value.trim();
    base.purpose = purpose;
    base.adapter = $('config-adapter').value;
    base.base_url = $('config-url').value.trim();
    base.model = $('config-model').value.trim();
    base.api_key_env = $('config-env').value.trim();
    base.timeout_seconds = Number($('config-timeout').value);
    var protocol = meta.texty ? ($('config-protocol').value || 'none') : 'none';
    base.reasoning_protocol = protocol;
    var levels = protocol === 'none' ? [] : checkedReasoningLevels();
    if (levels.length) base.reasoning_levels = levels;
    else delete base.reasoning_levels;
    if (protocol !== 'none' && base.parameters) {
      if (base.parameters.temperature !== undefined && base.parameters.temperature !== null) delete base.parameters.temperature;
      if (base.parameters.seed !== undefined && base.parameters.seed !== null) delete base.parameters.seed;
    }
    if (purpose === 'video') {
      base.capabilities = Object.assign({}, base.capabilities || {}, { first_frame: !!$('config-first-frame').checked });
    } else if (state.mode === 'create') {
      delete base.capabilities;
    }
    if (state.mode === 'create') {
      delete base.parameters;
      delete base.video_options;
    }
    return base;
  }

  async function submitForm(event) {
    event.preventDefault();
    if (state.busy) return;
    if (!validateForm()) return;
    var config = buildConfig();
    if (state.mode === 'create') {
      var duplicate = profilesForRole(state.role).filter(function (profile) {
        var name = String((profile.config && profile.config.name) || '').trim().toLowerCase();
        return name && name === config.name.toLowerCase();
      })[0];
      if (duplicate) {
        showFormMessage(
          '该用途下已有同名配置「' + (duplicate.config.name || config.name) + '」（当前 V' + duplicate.version + '）。请使用它的「保存为新版本」（期望版本 V' + duplicate.version + '）更新，而不是新建同名配置。',
          'warn',
          {
            label: '载入同名配置以保存新版本',
            onClick: function () { startEdit(duplicate); }
          }
        );
        return;
      }
    }
    var updateMode = state.mode === 'update' && !!state.editing;
    var url = updateMode
      ? API + '/model-profiles/' + encodeURIComponent(state.editing.id)
      : API + '/model-profiles';
    var body = updateMode
      ? { expected_version: state.editing.version, config: config }
      : config;
    setBusy(true);
    try {
      var saved = await request(url, {
        method: updateMode ? 'PUT' : 'POST',
        body: JSON.stringify(body)
      });
      state.history = {};
      await loadData({ onlyList: true });
      var fresh = null;
      for (var i = 0; i < PROFILE_CACHE.length; i++) {
        if (PROFILE_CACHE[i].id === saved.id) { fresh = PROFILE_CACHE[i]; break; }
      }
      startEdit(fresh || saved);
      showFormMessage('已保存「' + ((saved.config && saved.config.name) || config.name) + '」V' + saved.version + '。本次保存没有调用模型，真实连通性未验证。', 'ok');
      $('global-notice').hidden = true;
    } catch (e) {
      if (e.status === 409) {
        try { await loadData({ onlyList: true }); } catch (ignore) { /* 保持当前提示 */ }
        var latestProfile = null;
        for (var j = 0; j < PROFILE_CACHE.length; j++) {
          if (PROFILE_CACHE[j].id === (state.editing && state.editing.id)) { latestProfile = PROFILE_CACHE[j]; break; }
        }
        if (latestProfile) startEdit(latestProfile);
        showFormMessage(e.message + ' 已重新读取最新版本（V' + (latestProfile ? latestProfile.version : '—') + '），请核对后重新修改再保存。', 'warn');
      } else if (e.status === 422) {
        showFormMessage('配置未通过接口校验：' + e.message, 'error');
      } else if (e.status === 404) {
        showFormMessage('配置或接口不存在：' + e.message + '。配置没有保存成功。', 'error');
      } else {
        showFormMessage('保存失败：' + e.message + ' 配置没有保存成功，请检查服务与数据库后重试。', 'error');
      }
    } finally {
      setBusy(false);
      syncEditorUI();
    }
  }

  function startEdit(profile) {
    state.mode = 'update';
    state.editing = profile;
    state.formDirty = false;
    fillForm(profile);
    syncEditorUI();
    var editor = $('config-form');
    if (editor && editor.scrollIntoView) {
      try { editor.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { editor.scrollIntoView(); }
    }
  }

  function cancelEdit() {
    state.mode = 'create';
    state.editing = null;
    state.formDirty = false;
    resetFormValues();
    syncEditorUI();
  }

  function switchRole(purpose) {
    if (!PURPOSES[purpose] || purpose === state.role) return;
    if (state.formDirty && !window.confirm('当前表单有未保存内容，切换职责会清空表单。继续吗？')) return;
    state.role = purpose;
    state.mode = 'create';
    state.editing = null;
    try {
      var url = new URL(location.href);
      url.searchParams.set('role', purpose);
      history.replaceState(null, '', url.pathname + url.search);
    } catch (e) { /* 页面仍可切换 */ }
    renderRoleCounts();
    renderRole();
    var panel = $('role-title');
    if (panel && panel.scrollIntoView) {
      try { panel.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e2) { /* 保持位置 */ }
    }
  }

  function initialRole() {
    try {
      var role = new URLSearchParams(location.search).get('role');
      return role && PURPOSES[role] ? role : 'data_answer';
    } catch (e) { return 'data_answer'; }
  }

  /* ---------- 事件绑定 ---------- */
  function bind() {
    Array.prototype.forEach.call(document.querySelectorAll('.role-link'), function (link) {
      link.addEventListener('click', function (event) {
        event.preventDefault();
        switchRole(link.getAttribute('data-purpose'));
      });
    });
    $('config-form').addEventListener('submit', submitForm);
    $('reset-form').addEventListener('click', function () {
      if (state.formDirty && !window.confirm('重置会清空当前填写内容。继续吗？')) return;
      state.mode = 'create';
      state.editing = null;
      resetFormValues();
      syncEditorUI();
    });
    $('cancel-edit').addEventListener('click', function () {
      if (state.formDirty && !window.confirm('取消编辑会清空当前填写内容。继续吗？')) return;
      cancelEdit();
    });
    $('refresh-profiles').addEventListener('click', function () { loadData({ onlyList: true }); });
    $('config-adapter').addEventListener('change', function () {
      state.formDirty = true;
      updateAdapterDescription();
    });
    $('config-protocol').addEventListener('change', function () {
      state.formDirty = true;
      renderReasoningOptions();
      syncEditorUI();
    });
    ['config-name', 'config-url', 'config-model', 'config-env', 'config-timeout', 'config-first-frame'].forEach(function (id) {
      var input = $(id);
      if (!input) return;
      input.addEventListener('input', function () {
        state.formDirty = true;
        input.classList.remove('input-error');
        var notice = $('form-notice');
        if (notice && notice.textContent.indexOf('切换为非 none') !== -1) notice.textContent = '';
        var message = $('form-message');
        if (message && message.dataset.kind === 'error') { message.hidden = true; message.replaceChildren(); }
      });
      input.addEventListener('change', function () { state.formDirty = true; });
    });
  }

  /* ---------- 启动 ---------- */
  function start() {
    state.role = initialRole();
    state.profiles = [];
    mountChrome();
    renderRoleCounts();
    renderRoleMeta();
    renderProfiles();
    renderEditor();
    bind();
    loadData();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
