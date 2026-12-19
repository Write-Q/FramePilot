'use strict';
window.FramePilotEvidence=(()=>{
  const el=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node;};
  const id=row=>row.version_id+':'+row.ordinal;
  const caption=row=>row.title+' · v'+row.version+' · 片段 '+row.ordinal;
  function dataHref(projectId, boardId) {
    if (!projectId) return '/static/data.html';
    var href = '/static/data.html?project=' + encodeURIComponent(projectId);
    if (boardId) href += '&board=' + encodeURIComponent(boardId);
    return href;
  }
  const contextNow=()=>{try{const value=window.FramePilotWorkspace?.getContext?.();return value?.project_id?value:null;}catch(error){return null;}};
  let active=null;
  // 顶栏/设置/依据面板共用同一条资料库地址；分镜载入或切换后由上下文事件同步 board。
  window.addEventListener('framepilot:studio-context',()=>{
    const value=contextNow();
    if(active?.link&&value)active.link.href=dataHref(value.project_id,value.storyboard_id);
  });
  function mount(anchor, projectId, mode, editor, boardId){
    document.getElementById('evidence-panel')?.remove();
    const panel=el('details','');
    panel.id='evidence-panel';
    panel.append(el('summary','创作依据 · 从项目资料选择'));
    anchor.after(panel);
    const link=el('a','检索资料与提问');
    link.href=dataHref(projectId,boardId);
    link.addEventListener('click',()=>{const value=contextNow();if(value)link.href=dataHref(value.project_id,value.storyboard_id);});
    const reload=el('button','刷新依据');
    reload.type='button';
    reload.className='secondary';
    const list=el('div',''), status=el('p','');
    status.setAttribute('role','status');
    panel.append(link,document.createTextNode(' · '),reload,status,list);
    const board=mode==='board';
    const selected=new Map();
    active={projectId,panel,selected,link};
    const api='/api/projects/'+encodeURIComponent(projectId)+'/data/pins';
    async function read(){
      const res=await fetch(api);
      if(!res.ok)throw Error('暂时无法读取创作依据，请检查项目与数据库版本。');
      return res.json();
    }
    async function refresh(){
      try{
        const rows=await read();
        if(active?.panel!==panel)return;
        const valid=new Set(rows.filter(r=>r.current).map(id));
        for(const key of selected.keys())if(!valid.has(key))selected.delete(key);
        list.replaceChildren();
        status.textContent=!rows.length?(board?'暂无手选依据。自动检索不需要提前收藏。':'先在项目资料中把原文加入创作依据。'):
          board?'勾选后随分镜生成发送原文给分镜模型，最多 5 段、共 3000 字。':
          editor?'插入后可先编辑，再决定是否提交给编剧模型。':'此剧本当前不可修订，可在分镜规划时选用。';
        for(const row of rows){
          const box=el('div','');
          const quote=el('p',row.quote);
          quote.style.overflowWrap='anywhere';
          box.append(el('strong',caption(row)),quote);
          if(!row.current)box.append(el('small','已有新版，请重新检索'));
          else if(board){
            const label=el('label','用于分镜');
            const input=document.createElement('input');
            input.type='checkbox';input.style.width='auto';input.checked=selected.has(id(row));
            input.onchange=()=>{
              if(input.checked)selected.set(id(row),row);
              else selected.delete(id(row));
              if(selected.size>5||[...selected.values()].reduce((n,r)=>n+Array.from(r.quote).length,0)>3000){
                selected.delete(id(row));input.checked=false;status.textContent='超出 5 段或 3000 字的上限。';
              }
            };
            label.prepend(input);
            box.append(label);
          }else if(editor){
            const add=el('button','插入编剧意见');
            add.type='button';
            add.onclick=async()=>{
              try{
                const latest=await read();
                if(active?.panel!==panel||editor.disabled)return;
                if(!latest.some(r=>r.current&&id(r)===id(row)))throw Error('此依据已更新或移除，请刷新。');
                const marker='【项目资料 '+caption(row)+' · '+id(row)+'】';
                if(editor.value.includes(marker))return;
                const next=[editor.value,marker+'\n'+row.quote].filter(Boolean).join('\n');
                if(Array.from(next).length>3000)throw Error('合计超过 3000 字，请先缩短意见或选择其他片段。');
                editor.value=next;editor.dispatchEvent(new Event('input',{bubbles:true}));editor.focus();
              }catch(e){status.textContent=e.message;}
            };
            box.append(add);
          }
          list.append(box);
        }
      }catch(e){status.textContent=e.message;}
    }
    panel.ontoggle=()=>{if(panel.open)refresh();};
    reload.onclick=refresh;
  }
  function selection(projectId){
    if(active?.projectId!==projectId)return [];
    return [...active.selected.values()].map(({version_id,ordinal})=>({version_id,ordinal}));
  }
  function history(box,rows,knowledge){
    if(knowledge){
      const info=el('details','');
      const status=knowledge.status==='preferences_only'?'仅偏好':knowledge.status==='manual_budget_full'?'手选已占满预算':
        '自动带入 '+knowledge.automatic_count+' 段';
      info.append(el('summary','本次资料 · 手选 '+knowledge.manual_count+' 段 · '+status));
      if(knowledge.query)info.append(el('p','检索词 · '+knowledge.query));
      for(const item of knowledge.sources)info.append(el('p',item.name+' · '+item.candidates+' 条候选，'+item.lexical+' 条有关键词支持'));
      const {priority,style,checks}=knowledge.preferences;
      if(priority||style||checks)info.append(el('p','重点 '+(priority||'—')+' / 拍摄 '+(style||'—')+' / 核对 '+(checks||'—')));
      info.append(el('p','参考原文随请求保存，不能证明模型已采用。'));
      box.append(info);
    }
    if(!rows?.length)return;
    const details=el('details','');
    details.append(el('summary','使用的创作依据 · '+rows.length+' 段'));
    for(const row of rows){
      const source=row.origin==='automatic'?'自动 · '+row.source+' / ':row.origin==='manual'?'手选 · ':'';
      const position=Number.isInteger(row.begin_at)&&Number.isInteger(row.end_at)?' · 第 '+(row.begin_at+1)+'–'+row.end_at+' 字':'';
      details.append(el('strong',source+caption(row)+position),el('p',row.quote));
    }
    box.append(details);
  }
  return {mount,selection,history};
})();
