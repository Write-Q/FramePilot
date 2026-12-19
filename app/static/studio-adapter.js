'use strict';
/* 把既有页面节点接到 Frameow 共享外壳上。
   只做可逆的整理与装饰：移动的仍是原有节点，不改变事件、ID 与业务状态。 */
(() => {
  const bridge=window.FramePilotWorkspace;
  if(!bridge||!window.FramePilotStudio)return;
  const FW=window.Frameow||null;
  const workspace=document.querySelector('main');
  const stage=bridge.getContext().stage;
  workspace.classList.add('studio-stage-'+stage);
  document.body.classList.add('studio-stage-'+stage);
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const fold=(target,title)=>{if(!target)return;const detail=document.createElement('details');detail.className='studio-tools';const summary=document.createElement('summary');summary.textContent=title;target.before(detail);detail.append(summary,target);};
  const icon=(name)=>{const img=document.createElement('img');img.src='/static/brand/icons/'+name+'.svg';img.alt='';img.width=20;img.height=20;img.decoding='async';img.setAttribute('aria-hidden','true');return img;};

  function writerLayout(){
    const output=document.getElementById('output');
    if(!output||output.dataset.frameowLayout)return null;
    output.dataset.frameowLayout='1';
    const $=id=>document.getElementById(id);
    const grid=el('div','writer-grid');
    const rail=el('aside','writer-rail');rail.setAttribute('aria-label','故事卡片与版本');
    const doc=el('section','writer-doc');doc.setAttribute('aria-label','剧本与审核');
    const side=el('aside','writer-side');side.setAttribute('aria-label','创作依据与项目信息');
    grid.append(rail,doc,side);

    const railHead=el('div','writer-rail-head');
    railHead.append(el('span','fw-eyebrow','STORY CARD'),el('h2','故事概览'));
    rail.append(railHead);
    const facet=$('facet-dock');
    if(facet){facet.classList.add('writer-facets');rail.append(facet);}

    const direct=[...output.children];
    // 先保存节点引用：grid 尚未挂到文档时 document.getElementById 找不到 identifier。
    const identifier=direct.find(n=>n.id==='identifier')||null;
    const versions=direct.find(n=>n.tagName==='DETAILS'&&/历史版本/.test(n.querySelector('summary')?.textContent||''));
    if(versions){versions.classList.add('writer-versions');rail.append(versions);}
    const railFoot=el('p','writer-rail-foot','卡片来自本轮审核结果；历史版本只读。');
    rail.append(railFoot);

    const row=direct.find(n=>n.classList&&n.classList.contains('row'));
    if(row){row.classList.add('writer-doc-head');doc.append(row);}
    for(const id of ['summary','writer-knowledge','directions-panel']){const node=$(id);if(node)doc.append(node);}
    const script=$('draft')?.closest('details');
    if(script)doc.append(script);
    const issues=$('issues');
    const heading=direct.find(n=>n.tagName==='H3'&&/一起把故事完善|把故事完善/.test(n.textContent||''));
    const issuesSection=el('section','writer-issues');
    if(heading){heading.classList.add('writer-issues-title');issuesSection.append(heading);}
    if(issues){issuesSection.append(issues);}
    if(heading||issues)doc.append(issuesSection);
    const actions=$('actions');
    if(actions)doc.append(actions);
    const meta=el('div','writer-meta');
    for(const node of direct){
      if(node.tagName==='DETAILS'&&node!==versions&&node!==script)meta.append(node);
    }
    const exportLink=$('export');
    if(exportLink&&exportLink.parentElement&&exportLink.parentElement.tagName==='P')meta.append(exportLink.parentElement);
    if(meta.children.length)doc.append(meta);

    for(const node of direct){
      if(!grid.contains(node))doc.append(node);
    }

    if(identifier){identifier.classList.add('writer-project-id');side.append(identifier);}
    const sideHead=el('div','writer-side-head');
    if(FW)sideHead.append(icon('cite'));
    sideHead.append(el('span','fw-eyebrow','EVIDENCE'),el('h2','','核对依据'));
    side.prepend(sideHead);
    const sideFoot=el('p','writer-side-foot','引用只展示服务端核验的原文；固定后由你确认是否带入意见。');
    side.append(sideFoot);
    side.dataset.peekHost='writer';
    output.append(grid);
    return {grid,rail,doc,side};
  }

  function writerToolbar(layout){
    if(!layout)return;
    const bar=el('div','writer-toolbar');
    bar.setAttribute('aria-label','剧本文档工具');
    const add=(label,glyph,action)=>{const button=el('button','writer-tool-button');if(glyph)button.append(icon(glyph));button.append(el('span','',label));button.type='button';button.addEventListener('click',action);bar.append(button);return button;};
    add('刷新','compose',()=>document.getElementById('refresh')?.click());
    add('版本历史','script',()=>{const versions=layout.rail.querySelector('.writer-versions');if(!versions)return;versions.open=true;versions.scrollIntoView({block:'center',behavior:'smooth'});versions.querySelector('summary')?.focus({preventScroll:true});});
    add('查看依据','cite',()=>{const panel=document.getElementById('evidence-panel');if(panel){panel.open=true;panel.scrollIntoView({block:'center',behavior:'smooth'});panel.querySelector('summary')?.focus({preventScroll:true});}else document.getElementById('data-link')?.click();});
    add('导出','edit',()=>document.getElementById('export')?.click());
    workspace.append(bar);
  }

  function placeWriterPeek(layout){
    if(!layout||!FW)return;
    const draw=()=>{
      const output=document.getElementById('output');
      const bound=!!bridge.getContext().project_id;
      if(output&&!output.hidden&&bound){FW.peek(layout.grid,{size:88,side:'right',right:'118px'});}
      else {
        const results=document.querySelector('.results');
        if(results)FW.peek(results,{size:104,side:'right',right:'72px'});
      }
    };
    draw();
    window.addEventListener('framepilot:studio-context',()=>{window.clearTimeout(placeWriterPeek.timer);placeWriterPeek.timer=window.setTimeout(draw,260);});
    document.addEventListener('frameow:theme',draw);
  }

  if(stage==='writer'){
    fold(workspace.firstElementChild,'创作输入与项目切换');
    const body=document.getElementById('draft')?.closest('details');
    if(body){body.open=true;body.classList.add('studio-script');document.getElementById('summary').after(body);}
    const layout=writerLayout();
    writerToolbar(layout);
    placeWriterPeek(layout);
  }
  if(stage==='storyboard'){
    fold(workspace.querySelector('aside'),'项目、生成设置与运行记录');
    const board=document.getElementById('board');
    if(board){
      const tabs=document.createElement('nav');tabs.className='studio-stage-tabs';tabs.setAttribute('aria-label','分镜工作视图');
      const groups=[['镜头',board.querySelector('.shot-workspace')],['文字审核',document.getElementById('model-review-panel'),board.querySelector('.review')],['图片素材',document.getElementById('media-panel')],['视频与检查',document.getElementById('video-runtime-panel'),document.getElementById('inspection-panel')]];
      const select=index=>{groups.forEach((g,i)=>{g.slice(1).forEach(n=>{if(n)n.hidden=i!==index;});tabs.children[i].setAttribute('aria-pressed',String(i===index));});};
      groups.forEach((g,i)=>{const button=document.createElement('button');button.type='button';button.textContent=g[0];button.onclick=()=>select(i);tabs.append(button);});
      board.querySelector('.shot-workspace')?.before(tabs);select(0);
      const monitorMedia=document.getElementById('monitor-media-actions');
      if(monitorMedia){monitorMedia.hidden=false;monitorMedia.onclick=()=>{window.StoryboardMedia?.openMonitorMedia();select(2);tabs.children[2].focus();};}
      workspace.addEventListener('invalid',e=>{const index=groups.findIndex(g=>g.slice(1).some(n=>n?.contains(e.target)));if(index>=0)select(index);},true);
      workspace.addEventListener('framepilot:show-shot',()=>select(0));
    }
  }
  if(stage==='editing'){
    const clips=document.getElementById('clips')?.closest('section');
    if(clips){const preview=document.createElement('section');preview.className='studio-preview';preview.id='export-preview';preview.setAttribute('aria-label','成片预览');clips.before(preview);}
    for(const [id,title] of [['local-upload-form','素材库'],['subtitles','字幕'],['audio-tracks','音轨'],['exports','成片历史与人工验收']])fold(document.getElementById(id)?.closest('section'),title);
    fold(workspace.querySelector('aside'),'输出设置与时间线版本');
  }
  const controller=window.FramePilotStudio.mount({stage,workspace,
    getContext:()=>bridge.getContext(),
    onResult:async result=>{
      if(result.stage&&result.stage!==stage){
        const target=new URL({writer:'/',storyboard:'/storyboard',editing:'/editing'}[result.stage],location.origin);
        target.searchParams.set('project',result.project_id);
        if(result.storyboard_id)target.searchParams.set('board',result.storyboard_id);
        const thread=new URL(location.href).searchParams.get('thread');if(thread)target.searchParams.set('thread',thread);
        location.assign(target);return;
      }
      await bridge.refresh(result);
    },
    onNavigateReference:ref=>{workspace.dispatchEvent(new Event('framepilot:show-shot'));return bridge.selectReference?.(ref);}
  });
  controller.setContext(bridge.getContext());
  if(location.hash==='#model-settings'||location.hash==='#config-details'){
    const config=document.getElementById('config-details');
    if(config){config.open=true;for(let p=config.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;config.scrollIntoView({block:'start'});}
  }
})();
