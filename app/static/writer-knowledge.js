'use strict';
// Each form owns its selection. Never infer consent from a recent project or library.
window.WriterKnowledge = (() => {
  const base = '/api/knowledge/libraries';
  const fields = ['priority', 'style', 'checks'];
  const node = (tag, text) => {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  };

  function history(container, entries) {
    const actions = {start:'开始创作', choose:'选择方向', revise:'改稿', clarify:'澄清复审'};
    for (const entry of entries.slice().reverse()) {
      const details = document.createElement('details');
      const hits = entry.references.length;
      const result = !entry.sources.length ? '仅偏好' : hits ? hits+' 段参考' : '未命中资料';
      details.append(node('summary', 'V'+entry.source_version+' · '+actions[entry.action]+' · '+result));
      if (entry.query) {
        details.append(node('p', (entry.selection.mode==='hybrid'?'混合':'关键词')+'检索 · '+entry.query));
        details.append(node('p', entry.sources.map(s=>s.name+' · '+s.candidates+' 条候选').join(' / ')));
      }
      const {priority,style,checks} = entry.selection;
      if (priority || style || checks) details.append(node('p',
        '检索重点 '+(priority||'—')+' ｜ 拍摄倾向 '+(style||'—')+' ｜ 额外检查 '+(checks||'—')));
      for (const r of entry.references) {
        details.append(node('strong', r.source+' / '+r.title+' · V'+r.version+' · 第 '+r.ordinal+' 段'),
          node('blockquote', r.quote), node('small', '原文第 '+(r.begin_at+1)+'–'+r.end_at+' 字'));
      }
      container.append(details);
    }
  }

  function mount(host, project) {
    const state = project?.state;
    const saved = state?.writer_knowledge;
    const entries = state?.writer_history || [];
    const selected = new Set(saved?.library_ids || []);
    const editable = !project || !!project.interrupt;
    host.hidden = state?.mode==='direct' || (!editable && !entries.length);
    host.classList.add('writer-kb');
    // Static template only. All library names, quotations and user text use textContent/value.
    host.innerHTML = `
      <details class="wk-card"><summary>知识库与偏好卡 <span></span></summary>
        <div class="wk-settings">
          <p class="hint">独立知识库可跨项目使用，最多选 3 个。所选资料的相关片段及偏好会发给编剧模型，随创作保存。偏好不作为事实依据。</p>
          <div class="wk-sources"></div>
          <label class="wk-private"><input type="checkbox">同时检索本项目私有资料</label>
          <p role="status" class="wk-status"></p>
          <button type="button" class="secondary wk-refresh">刷新知识库</button>
          <details class="wk-manage"><summary>管理独立知识库</summary>
            <fieldset>
              <label>新库名称<input class="wk-name" maxlength="80" placeholder="例如，产品手册"></label>
              <button type="button" class="secondary wk-create">创建知识库</button>
              <label>写入知识库<select class="wk-target"></select></label>
              <label>文档标题<input class="wk-title" maxlength="160" placeholder="同标题更新为新版本"></label>
              <label>正文<textarea class="wk-body" rows="4" maxlength="50000"></textarea></label>
              <button type="button" class="secondary wk-import">导入文档</button>
              <p role="status" class="wk-result"></p>
            </fieldset>
          </details>
          <label>检索方式<select class="wk-mode"><option value="bm25">关键词 · BM25</option><option value="hybrid">混合 · BM25 + 向量</option></select></label>
          <label>优先查什么<input class="wk-priority" maxlength="150" placeholder="例如，产品材质、颜色与功能"></label>
          <label>倾向怎么拍<textarea class="wk-style" rows="2" maxlength="300" placeholder="例如，自然光，尽量用动作交代功能"></textarea></label>
          <label>额外检查什么<textarea class="wk-checks" rows="2" maxlength="300" placeholder="例如，核对产品颜色和使用条件"></textarea></label>
          <p class="hint wk-note">改动随选方向、改稿或复审生效。确认和失败重试沿用原记录。</p>
        </div>
        <div class="wk-history"></div>
      </details>`;
    const card = host.querySelector('.wk-card');
    const find = selector => card.querySelector(selector);
    const privateInput = find('.wk-private input');
    const status = find('.wk-status');
    const target = find('.wk-target');
    const mode = find('.wk-mode');
    const result = find('.wk-result');
    find('.wk-settings').hidden = !editable;
    find('.wk-private').hidden = find('.wk-note').hidden = !project;
    privateInput.checked = !!saved?.include_project;
    mode.value = saved?.mode || 'bm25';
    for (const k of fields) find('.wk-'+k).value = saved?.[k] || '';
    if (entries.length) {
      const pane = find('.wk-history');
      pane.append(node('h4','历次参考 · 检索命中不等于模型已采纳'));
      history(pane, entries);
    }
    function summary() {
      const current = entries.at(-1);
      const count = selected.size + Number(privateInput.checked);
      const pref = fields.some(k=>find('.wk-'+k).value.trim());
      const labels = [count ? count+' 个来源' : pref ? '仅偏好' : '未启用'];
      if (current?.sources.length) labels.push('上次命中 '+current.references.length+' 段');
      find('summary span').textContent = labels.join(' · ');
    }
    let generation = 0;
    async function refresh(preferred) {
      const ticket = ++generation;
      status.textContent = '读取中…';
      try {
        const libraries = await api(base);
        if (ticket !== generation) return;
        const previous = preferred || target.value;
        target.replaceChildren(new Option('选择导入目标', ''));
        const list = find('.wk-sources');
        list.replaceChildren();
        for (const {name,id} of libraries) target.add(new Option(name,id));
        target.value = previous;
        for (const id of selected) {
          if (!libraries.some(l=>l.id===id)) libraries.push({id,name:'不可用的库，请取消选择',documents:0});
        }
        for (const {id,name,documents} of libraries) {
          const label = document.createElement('label');
          const input = document.createElement('input');
          input.type = 'checkbox';
          input.value = id;
          input.checked = selected.has(id);
          input.onchange = () => {
            if (input.checked && selected.size >= 3) {
              input.checked = false;
              status.textContent = '最多选择三个独立知识库。';
              return;
            }
            if (input.checked) selected.add(id); else selected.delete(id);
            status.textContent = '';
            summary();
          };
          label.append(input,node('span',name+' · '+documents+' 篇'));
          list.append(label);
        }
        status.textContent = libraries.length ? '' : '还没有独立知识库，可在下方创建。';
      } catch (e) {
        status.textContent = '知识库清单读取失败，已保留原选择。'+e.message;
      }
    }
    async function manage(create) {
      const fieldset = find('fieldset');
      const name = find('.wk-name'), title = find('.wk-title'), body = find('.wk-body');
      if (create ? !name.value.trim() : !target.value || !title.value.trim() || !body.value.trim()) {
        result.textContent = create ? '请填写新库名称。' : '请选择知识库并填写标题与正文。';
        return;
      }
      fieldset.disabled = true;
      result.textContent = '正在保存…';
      try {
        if (create) {
          const library = await api(base,{name:name.value});
          name.value = '';
          await refresh(library.id);
          result.textContent = '已创建。导入文档后，在上方勾选该库即可使用。';
        } else {
          const id = target.value;
          const doc = await api(base+'/'+id+'/sources',{title:title.value,body:body.value});
          title.value = body.value = '';
          await refresh(id);
          result.textContent = '已保存 V'+doc.version+'。请在上方核对勾选范围。';
        }
      } catch (e) { result.textContent = e.message; }
      finally { fieldset.disabled = false; }
    }
    card.ontoggle = () => { if (card.open && editable) refresh(); };
    card.oninput = summary;
    card.onkeydown = e => { if (e.key==='Enter' && e.target.tagName==='INPUT') e.preventDefault(); };
    find('.wk-refresh').onclick = () => refresh();
    find('.wk-create').onclick = () => manage(true);
    find('.wk-import').onclick = () => manage(false);
    summary();
    const controller = {
      request() {
        const knowledge = {library_ids:[...selected], include_project:privateInput.checked, mode:mode.value};
        for (const k of fields) knowledge[k] = find('.wk-'+k).value.trim();
        const active = selected.size || privateInput.checked || fields.some(k=>knowledge[k]);
        return active ? {knowledge} : saved ? {knowledge:{}} : {};
      },
      dirty() { return JSON.stringify(controller.request()) !== initial; },
      reset() {
        selected.clear();
        for (const input of find('.wk-sources').querySelectorAll('input')) input.checked = false;
        for (const k of fields) find('.wk-'+k).value = '';
        mode.value = 'bm25';
        card.open = false;
        summary();
      },
    };
    const initial = JSON.stringify(controller.request());
    return controller;
  }
  return {mount};
})();
