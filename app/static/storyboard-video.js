'use strict';
window.StoryboardVideo = (() => {
  let loadedFor='', generation=0, modelProfiles=[], runs=[], intentContext='', historyFailureFor=null;
  let syncSession=null, syncSeq=0, syncEntry=null;
  // 选用请求的待确认状态独立于弹窗生命周期：按 项目+方案+版本+镜头 记录。
  const syncAdoptions=new Map();
  const adoptionKey=(identityValue,shotKey)=>identityValue+'|'+shotKey;
  const adoptionEntry=(identityValue,shotKey)=>syncAdoptions.get(adoptionKey(identityValue,shotKey))||null;
  function adoptionFor(session){return session?adoptionEntry(session.loadedIdentity,session.shotKey):null;}
  let adoptionNotice=null;
  function setAdoptionNotice(identityValue,text,tone){adoptionNotice=text?{identity:identityValue,text,tone:tone||''}:null;}
  // 整板读取防过期：每次 GET 领递增序号，按镜头合并；旧快照不覆盖较新镜头，也不解除无关镜头的待核对。
  let readClock=0, readScope='', readFloor=0;
  const shotReadClock=new Map();
  function ensureReadScope(){
    const scope=identity();
    if(readScope!==scope){readScope=scope;readFloor=0;shotReadClock.clear();}
  }
  function mergeRunsSnapshot(snapshotRuns, seq){
    ensureReadScope();
    if(seq<readFloor)return new Set();
    const byShot=new Map();
    for(const run of snapshotRuns||[]){
      if(!run||!run.id||!run.shot_key)continue;
      const list=byShot.get(run.shot_key)||[];
      if(!list.some(item=>item.id===run.id))list.push(run);
      byShot.set(run.shot_key,list);
    }
    const applied=new Set();
    for(const shotKey of byShot.keys())if(seq>=(shotReadClock.get(shotKey)||0))applied.add(shotKey);
    if(applied.size){
      const merged=[], emitted=new Set();
      for(const run of runs){
        if(applied.has(run.shot_key)){
          if(!emitted.has(run.shot_key)){merged.push(...(byShot.get(run.shot_key)||[]));emitted.add(run.shot_key);}
        }else merged.push(run);
      }
      for(const [shotKey,list] of byShot)if(applied.has(shotKey)&&!emitted.has(shotKey))merged.push(...list);
      runs=merged;
      for(const shotKey of applied)shotReadClock.set(shotKey,seq);
      loadedFor=identity();
    }
    return applied;
  }
  function snapshotViewFor(result){
    // 快照若已被同镜头更新的读取取代，则用当前合并后的状态完成核对，避免误报旧结果。
    return result.staleForTarget?runs:result.snapshot;
  }
  const pendingActions=new Map();
  const identity=()=>current?`${project?.id}:${current.id}:${current.version}`:'';
  const labels={queued:'等待生成服务处理',submitting:'正在提交生成请求',submitted:'已提交，等待结果',running:'正在生成',polling:'正在查询结果',succeeded:'已生成',failed:'生成失败',unknown:'结果未知',cancelled:'已取消'};
  const canSelect=()=>!!current&&current.confirmed&&!dirty&&!readonly()&&loadedFor===identity();
  const pendingKey=()=>`framepilot:video-pending:${project?.id}:${current?.id}`;
  const shot=()=>draft?.shots[selected];
  function setProfiles(items,selectedId) {
    modelProfiles=items.filter(p=>p.config.purpose==='video'&&p.config.adapter==='ark_seedance');
    const select=$('video-profile'), previous=selectedId||select.value;
    select.replaceChildren(node('option','选择视频模型'));select.firstChild.value='';
    for(const item of modelProfiles){const option=node('option',`${item.config.name} · ${item.config.model} · V${item.version}`);option.value=item.id+':'+item.version;select.append(option);}
    if([...select.options].some(o=>o.value===previous))select.value=previous;
    else if(select.options.length===2)select.selectedIndex=1;
    availability();
  }
  function mediaUrl(value) {
    if(!value)return null;
    try {const url=new URL(value,location.origin);return url.origin===location.origin&&['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url.href:null;}catch{return null;}
  }
  function ensureAdoptionNote(){
    const runsBox=$('video-runs'); if(!runsBox)return null;
    let note=$('video-adoption-note');
    if(!note){note=node('p','','hint video-adoption-note');note.id='video-adoption-note';note.setAttribute('role','status');note.setAttribute('aria-live','polite');runsBox.before(note);}
    return note;
  }
  function updateAdoptionUI(){
    const note=ensureAdoptionNote(); if(!note)return;
    const currentIdentity=identity(), listReady=!!current&&loadedFor===currentIdentity;
    const entries=listReady?[...syncAdoptions.entries()].filter(([key])=>key.startsWith(currentIdentity+'|')):[];
    const unverified=entries.filter(([,entry])=>entry.state==='unverified'), pending=entries.filter(([,entry])=>entry.state==='pending');
    let text='', tone='';
    if(unverified.length){text='有镜头的选用请求结果待核对：请点击上方「刷新视频状态与记录」只读刷新，核对前不要重复选用。';tone='warn';}
    else if(pending.length){text='有镜头的选用请求正在核对中；核对完成前不要重复选用。';}
    else if(listReady&&adoptionNotice&&adoptionNotice.identity===currentIdentity){text=adoptionNotice.text;tone=adoptionNotice.tone;}
    note.hidden=!text; note.textContent=text; note.dataset.tone=tone;
    for(const article of $('video-runs').querySelectorAll('.run-item')){
      const run=runs.find(item=>item.id===article.dataset.videoRunId), entry=run&&listReady?adoptionEntry(currentIdentity,run.shot_key):null;
      article.dataset.adoptionState=entry?entry.state:'';
      let hint=article.querySelector('.video-adoption-hint');
      if(entry){
        if(!hint){hint=node('p','','hint video-adoption-hint');const select=article.querySelector('button[data-video-action="select"]');if(select)select.before(hint);else article.append(hint);}
        hint.textContent=entry.state==='pending'?'该镜头的选用请求正在核对中；核对完成前不可重复选用。':'上次选用请求结果待核对：请点击上方「刷新视频状态与记录」只读刷新，核对前不可重复选用。';
      }else if(hint)hint.remove();
    }
  }
  function availability() {
    if(syncSession&&(syncSession.loadedIdentity!==identity()||selected!==syncSession.selectedAtOpen))closeSync('context');
    markSyncCurrent();
    const pending=current&&readMemory(pendingKey()), selectedShot=shot();
    if(pending){
      const value=pending.profile.profile_id+':'+pending.profile.version;
      if(![...$('video-profile').options].some(option=>option.value===value)){const option=node('option',`原视频请求配置 · V${pending.profile.version}`);option.value=value;$('video-profile').append(option);}
      $('video-profile').value=value;
    }
    const context=identity()+':'+selectedShot?.key+':'+$('video-profile').value;
    if(context!==intentContext){intentContext=context;$('video-cost-confirm').checked=false;}
    const profile=modelProfiles.find(p=>p.id+':'+p.version===$('video-profile').value);
    const options=profile?.config.video_options||{};
    $('video-shot-context').textContent=pending?`${pending.shot_key} · V${pending.expected_version} · 待核对原请求`:selectedShot?`${selectedShot.key} · V${current?.version||'—'} · 计划 ${selectedShot.duration_ms/1000} 秒 · 使用已选首帧`:'先选择镜头';
    $('video-profile-summary').textContent=profile?`${options.resolution||'720p'} · ${options.generate_audio?'生成同步声音':'无声视频'} · 保留水印 · 提交时固定此配置版本`:pending?`恢复原请求的配置 V${pending.profile.version}，不采用其他配置版本。`:'';
    $('video-profile').disabled=working||!!pending;
    $('video-cost-confirm').disabled=working||!!pending;
    const active=loadedFor===identity()&&runs.some(r=>r.version===current?.version&&r.shot_key===selectedShot?.key&&['queued','submitting','submitted','polling'].includes(r.status));
    $('generate-video').disabled=working||(pending?!current:!canSelect()||!selectedShot||!profile||!$('video-cost-confirm').checked||active||!window.StoryboardMedia?.firstFrameSelected(selectedShot?.key));
    $('generate-video').textContent=pending?'核对上次视频请求':active?'本镜已有视频任务':'生成本镜视频';
    $('video-create-status').textContent=pending?'响应尚未确认；核对会恢复原版本、镜头和请求编号，不创建新的生成意图。':dirty?'请先保存分镜修改，再人工确认。':!current?.confirmed?'请先人工确认分镜。':!window.StoryboardMedia?.firstFrameSelected(selectedShot?.key)?'请在图片页刷新并选用当前镜头的首帧。':loadedFor!==identity()?'请刷新视频状态与记录后继续。':'';
    $('refresh-videos').disabled=working||!current;
    if(loadedFor!==identity()) {
      $('video-runs').replaceChildren();
      window.StoryboardSemanticReview?.reset($('semantic-review'));
      if(historyFailureFor!==identity())$('video-runs-status').textContent=current?'请刷新当前分镜的视频记录。':'载入分镜后可查看视频记录。';
    }
    for(const button of $('video-runs').querySelectorAll('button')) {
      const action=button.dataset.videoAction;
      const mutation=['select','inspect','note','finding-add','finding-remove'].includes(action);
      const pending=pendingActions.has(button.dataset.pendingKey);
      let adoption=null, run=null;
      if(action==='select'){
        const article=button.closest('.run-item');
        run=runs.find(item=>item.id===article?.dataset.videoRunId)||null;
        adoption=run?adoptionEntry(identity(),run.shot_key):null;
        if(adoption){
          button.dataset.adoption=adoption.state;
          if(!run.selected){
            button.textContent=adoption.state==='pending'?'选用核对中…':'待核对';
            button.title=adoption.state==='pending'?'该镜头的选用请求正在核对中；核对完成前不可重复选用。':'上次选用请求结果待核对；请点击上方「刷新视频状态与记录」只读刷新后再选用。';
          }
        }else{
          delete button.dataset.adoption;
          if(run&&!button.dataset.selectable?.startsWith('false'))button.textContent=run.selected?'已选用此视频':'选用此视频';
          button.title='';
        }
      }
      button.disabled=working||(mutation&&(!canSelect()||button.dataset.selectable!=='true'))||(pending&&['finding-add','finding-remove'].includes(action))||!!adoption;
      if(action==='inspect')button.textContent=pending?'恢复上次检查请求':'检查视频';
      if(action==='note')button.textContent=pending?'恢复上次人工结论':'保存人工结论';
    }
    for(const input of $('video-runs').querySelectorAll('[data-video-field]'))input.disabled=working||!canSelect()||input.dataset.selectable!=='true'||pendingActions.has(input.dataset.pendingKey);
    window.StoryboardSemanticReview?.availability();
    window.StoryboardBatch?.availability();
    updateAdoptionUI();
  }
  const seconds=value=>Number.isFinite(value)?(value/1000).toFixed(3):'未知';
  const contentLabels={pending:'待人工审核',reviewed:'人工已审阅',needs_revision:'需修改'};
  const severityLabels={low:'低',medium:'中',high:'高'};
  const warningLabels={duration_mismatch:'实际时长与计划不一致，请人工核对。',aspect_ratio_mismatch:'实际画幅与计划不一致，请人工核对。'};
  async function submitOnce(key,endpoint,payload) {
    if(!pendingActions.has(key))pendingActions.set(key,payload);
    try {const result=await api(endpoint,pendingActions.get(key));pendingActions.delete(key);return result;}
    catch(error){if(error.status>=400&&error.status<500)pendingActions.delete(key);throw error;}
  }
  function inspectionPanel(article,video,run,endpoint,loadedIdentity) {
    const eligible=!!run.applicable&&run.version===current.version;
    const inspectKey=loadedIdentity+':'+run.id+':inspect';
    const panel=node('section',undefined,'video-inspection');
    const toolbar=node('div',undefined,'row'), status=node('p',pendingActions.has(inspectKey)?'上次检查响应未确认，请恢复原请求。':'按需抽帧并记录人工审核，不调用视觉模型。','hint');
    status.setAttribute('role','status');
    const reportsBox=node('div');
    const sameContext=()=>loadedIdentity===identity()&&article.isConnected;
    function assertContext(mutation=false) {
      if(!sameContext())throw new Error('分镜已切换，请刷新后操作。');
      if(mutation&&(!canSelect()||!eligible))throw new Error('请保存并确认当前有效分镜后检查或记录结论。');
    }
    function button(label,action,selectable=eligible,pendingKey='') {
      const element=node('button',label,'secondary');element.type='button';element.dataset.videoAction=action;element.dataset.selectable=String(selectable);element.dataset.pendingKey=pendingKey;return element;
    }
    async function loadReports() {
      assertContext();
      const value=await api(endpoint+'/inspections');
      if(!sameContext())return;
      reportsBox.replaceChildren();
      const reports=value.reports||[];
      status.textContent=reports.length?`共 ${reports.length} 份检查记录；请结合完整播放核对。`:'尚无检查记录。点击“检查视频”获取采样证据。';
      for(const report of reports)renderReport(report);
      availability();
    }
    function renderReport(report) {
      const editable=eligible&&report.applicable===true&&report.version===current.version;
      const section=node('section',undefined,'video-inspection-report');
      section.dataset.reportId=report.id;section.dataset.contentStatus=report.content_status||'pending';
      section.append(node('h4',`视频检查 · V${report.version} · ${contentLabels[report.content_status]||'待人工审核'}`));
      if(!editable)section.append(node('p','历史或已失效报告，只读保留。','hint'));
      const technical=report.technical||{},actual=technical.actual||{},planned=technical.planned||{},parts=[];
      if(Number.isFinite(actual.width)&&Number.isFinite(actual.height))parts.push(`${actual.width} × ${actual.height}`);
      if(Number.isFinite(actual.duration_ms))parts.push(`实际 ${seconds(actual.duration_ms)} 秒`);
      if(Number.isFinite(planned.duration_ms))parts.push(`计划 ${seconds(planned.duration_ms)} 秒`);
      if(planned.aspect_ratio)parts.push(`计划画幅 ${planned.aspect_ratio}`);
      if(parts.length)section.append(node('p',parts.join(' · '),'hint'));
      for(const warning of technical.warnings||[])section.append(node('p',warningLabels[warning]||`技术提示：${warning}`,'hint'));
      section.append(node('p','抽帧是稀疏证据，不能证明完整视频均无问题。请完整播放，人工核对动作、人物身份、口型与声音。技术检查不代表内容审核通过。','hint'));
      const frames=node('div',undefined,'video-inspection-frames');
      for(const frame of report.frames||[]) {
        const url=mediaUrl(frame.url);if(!url||!Number.isFinite(frame.at_ms)||frame.at_ms<0)continue;
        const jump=button('', 'seek',true);jump.setAttribute('aria-label',`定位视频至 ${seconds(frame.at_ms)} 秒`);
        const image=node('img');image.src=url;image.loading='lazy';image.alt=`采样画面 ${seconds(frame.at_ms)} 秒`;
        jump.append(image,node('span',`${seconds(frame.at_ms)} 秒`));
        jump.onclick=()=>{try{assertContext();video.currentTime=frame.at_ms/1000;}catch(error){status.textContent=error.message;}};
        frames.append(jump);
      }
      section.append(frames);
      for(const note of report.notes||[]) {
        const record=node('div',undefined,'video-inspection-note');
        record.append(node('strong',`人工记录 · ${contentLabels[note.decision]||'待人工审核'}`));
        if(note.comment)record.append(node('p',note.comment));
        for(const finding of note.findings||[])record.append(node('p',`${seconds(finding.start_ms)}–${seconds(finding.end_ms)} 秒 · ${severityLabels[finding.severity]||finding.severity||'中'} · ${finding.description}`));
        section.append(record);
      }
      if(editable)renderNoteForm(section,report,actual);
      reportsBox.append(section);
    }
    function renderNoteForm(section,report,actual) {
      const noteKey=loadedIdentity+':'+run.id+':note:'+report.id, pending=pendingActions.get(noteKey);
      const form=node('form',undefined,'video-inspection-form'), findings=node('div',undefined,'video-inspection-findings');
      const decision=node('select');decision.required=true;
      for(const [value,label] of [['','请选择人工结论'],['reviewed','人工已审阅'],['needs_revision','需修改']]){const option=node('option',label);option.value=value;decision.append(option);}
      const comment=node('textarea');comment.rows=3;comment.maxLength=2000;
      function field(label,input) {
        const wrapper=node('label',label);input.setAttribute('aria-label',label);input.dataset.videoField='true';input.dataset.selectable='true';input.dataset.pendingKey=noteKey;wrapper.append(input);return wrapper;
      }
      function addFinding(value={}) {
        const row=node('div',undefined,'video-inspection-finding'), range=node('div',undefined,'pair');
        const start=node('input'),end=node('input'),description=node('input'),severity=node('select');
        for(const input of [start,end]){input.type='number';input.min='0';input.step='0.001';input.required=true;if(Number.isFinite(actual.duration_ms))input.max=String(actual.duration_ms/1000);}
        description.required=true;description.maxLength=2000;
        start.value=Number.isFinite(value.start_ms)?String(value.start_ms/1000):'';end.value=Number.isFinite(value.end_ms)?String(value.end_ms/1000):'';description.value=value.description||'';
        for(const [value,label] of Object.entries(severityLabels)){const option=node('option',label);option.value=value;severity.append(option);}severity.value=value.severity||'medium';
        range.append(field('开始（秒）',start),field('结束（秒）',end));
        row.append(range,field('问题描述',description),field('严重程度',severity));
        const remove=button('移除这条发现','finding-remove',true,noteKey);remove.onclick=()=>{row.remove();availability();};row.append(remove);
        row.readFinding=()=>{const start_ms=Math.round(Number(start.value)*1000),end_ms=Math.round(Number(end.value)*1000);if(end_ms<=start_ms)throw new Error('发现的结束时间必须晚于开始时间。');if(!description.value.trim())throw new Error('请填写问题描述。');return {start_ms,end_ms,severity:severity.value,description:description.value.trim()};};
        findings.append(row);availability();
      }
      const add=button('添加时间区间发现','finding-add',true,noteKey);add.onclick=()=>addFinding();
      const save=button('保存人工结论','note',true,noteKey);save.type='submit';
      form.append(field('人工结论',decision),node('p','只有在人工核对后才选择结论；保存不会自动选用视频。','hint'),findings,add,field('审核补充说明',comment),save);
      if(pending){decision.value=pending.decision;comment.value=pending.comment;for(const finding of pending.findings)addFinding(finding);}
      form.onsubmit=event=>{
        event.preventDefault();
        if(!pendingActions.has(noteKey)&&!form.reportValidity())return;
        busy(async()=>{
          assertContext(true);
          if(!report.applicable||report.version!==current.version)throw new Error('此检查报告已失效，只能查看。');
          const payload=pendingActions.get(noteKey)||{expected_version:current.version,idempotency_key:crypto.randomUUID(),decision:decision.value,findings:Array.from(findings.children,row=>row.readFinding()),comment:comment.value.trim()};
          if(!['reviewed','needs_revision'].includes(payload.decision))throw new Error('请选择人工结论。');
          try {await submitOnce(noteKey,endpoint+'/inspections/'+encodeURIComponent(report.id)+'/notes',payload);if(sameContext())await loadReports();}
          catch(error){if(sameContext())status.textContent=pendingActions.has(noteKey)?'人工结论响应未确认，请恢复原请求：'+error.message:'人工结论未完成，请核对后重试：'+error.message;throw error;}
        });
      };
      section.append(form);
    }
    const inspect=button('检查视频','inspect',eligible,inspectKey), history=button('查看审核记录','inspection-history',true);
    inspect.onclick=()=>busy(async()=>{
      assertContext(true);status.textContent='正在抽取视频证据，请稍候…';
      try {await submitOnce(inspectKey,endpoint+'/inspections',{idempotency_key:crypto.randomUUID(),count:8});if(sameContext())await loadReports();}
      catch(error){if(sameContext())status.textContent=pendingActions.has(inspectKey)?'检查响应未确认，请恢复原请求：'+error.message:'检查未完成，请核对后重试：'+error.message;throw error;}
    });
    history.onclick=()=>busy(async()=>{try{await loadReports();}catch(error){if(sameContext())status.textContent='读取审核记录失败，请重试：'+error.message;throw error;}});
    toolbar.append(inspect,history);panel.append(toolbar,status,reportsBox);article.append(panel);
  }
  function showRuns(runs) {
    $('video-runs').replaceChildren();
    $('video-runs-status').textContent=runs.length?`本方案共 ${runs.length} 条视频任务记录。`:'本方案尚无视频任务。';
    for(const run of runs) {
      const article=node('article',undefined,'run-item');
      article.dataset.videoRunId=run.id;
      article.dataset.videoShotKey=run.shot_key;
      article.append(node('strong',`${run.shot_key} · V${run.version}${run.version!==current.version?' · 历史版本':''} · ${labels[run.status]||run.status}`));
      const loadedIdentity=identity(), endpoint=boardUrl()+'/video-runs/'+encodeURIComponent(run.id);
      function action(label,suffix,selectable=true) {
        const button=node('button',label,'secondary');button.type='button';button.dataset.videoAction=suffix;button.dataset.selectable=String(selectable);
        button.onclick=()=>{
          if(loadedIdentity!==identity()){error('分镜已切换，请刷新后操作。');return;}
          if(suffix!=='select'){busy(async()=>{await api(endpoint+'/'+suffix,{});await refresh();});return;}
          if(working)return;
          const currentRun=runs.find(item=>item.id===run.id)||run;
          const key=adoptionKey(loadedIdentity,currentRun.shot_key);
          if(syncAdoptions.has(key)){
            setAdoptionNotice(loadedIdentity,'该镜头的选用请求尚未核对完成；请先只读刷新视频记录，核对前不要重复选用。','warn');
            availability();
            error('该镜头的选用请求正在核对或待核对；请先使用只读刷新核对，不要重复提交。');
            return;
          }
          if(!canSelect()||!selectable||currentRun.selected||currentRun.applicable!==true||currentRun.version!==current.version){error('请保存并确认当前有效分镜后选用。');return;}
          adoptRun({run:currentRun,shotKey:currentRun.shot_key,loadedIdentity,side:null,source:'list',session:null}).catch(failure=>{error('选用请求失败：'+failure.message);availability();});
        };article.append(button);
      }
      const url=run.status==='succeeded'?mediaUrl(run.media_url):null;
      if(url) {
        const video=node('video');video.controls=true;video.preload='metadata';video.playsInline=true;video.src=url;video.setAttribute('aria-label',`${run.shot_key} V${run.version} 视频候选`);
        article.append(video);
        const metadata=run.output?.metadata||{}, parts=[];
        if(Number.isFinite(metadata.width)&&Number.isFinite(metadata.height))parts.push(`${metadata.width} × ${metadata.height}`);
        if(Number.isFinite(metadata.duration_ms))parts.push(`实际 ${(metadata.duration_ms/1000).toFixed(2)} 秒`);
        if(Number.isFinite(run.duration_ms)) {
          parts.push(`计划 ${(run.duration_ms/1000).toFixed(2)} 秒`);
          if(Number.isFinite(metadata.duration_ms)){const delta=(metadata.duration_ms-run.duration_ms)/1000;parts.push(`相差 ${delta>0?'+':''}${delta.toFixed(2)} 秒`);}
        }
        if(parts.length)article.append(node('p',parts.join(' · '),'hint'));
        article.append(node('p','请播放并核对画面、动作与声音。文件可播放不代表内容审核通过。','hint'));
        action(run.selected?'已选用此视频':'选用此视频','select',!!run.applicable&&run.version===current.version&&!run.selected);
        inspectionPanel(article,video,run,endpoint,loadedIdentity);
      }
      if(run.selected)article.append(node('p',run.applicable?'已选用':'历史选用记录，当前不可采用','hint'));
      if(run.error)article.append(node('p',run.error,'hint'));
      if(run.manifest?.redo){
        const redo=node('details');
        const links=run.output?.redo_review_ids;
        redo.append(node('summary','本镜重做提示词与参考图'),node('p',run.prompt));
        for(const reference of run.manifest.redo.references)redo.append(node('p',reference.label,'hint'));
        if(run.output?.redo_review_error)article.append(node('p',run.output.redo_review_error,'hint'));
        if(links?.length)article.append(node('p',`已提交 ${links.length} 处衔接复审。在 AI 视频审核中刷新结果。`,'hint'));
        article.append(redo);
      }
      if(run.status==='unknown')article.append(node('p','请核对服务端结果；不会自动重新提交。','hint'));
      if(run.status==='queued')action('取消排队','cancel');
      if(['submitting','submitted','polling'].includes(run.status)) {
        article.append(node('p','标记结果未知不会取消供应商的生成请求。','hint'));action('标记结果未知','abandon');
      }
      if(run.status==='polling'&&run.external_id) {
        article.append(node('p','恢复查询只检查原服务任务，不会重新提交生成。','hint'));action('恢复查询原任务','recover-poll');
      }
      if(run.external_id){const detail=node('details');detail.append(node('summary','服务任务编号'),node('p',run.external_id));article.append(detail);}
      $('video-runs').append(article);
    }
    const shownFor = identity();
    window.StoryboardSemanticReview?.render($('semantic-review'), runs, () => shownFor === identity() && loadedFor === shownFor, canSelect);
    renderSyncEntry();
  }
  async function refresh() {
    closeSync('refresh');
    adoptionNotice=null;
    ensureReadScope();
    const ticket=++generation, requested=identity(), readSeq=++readClock;
    readFloor=readSeq; shotReadClock.clear();
    loadedFor='';historyFailureFor=null;runs=[];$('video-runs').replaceChildren();
    $('video-service-status').textContent='正在读取视频服务状态…';
    $('video-runs-status').textContent=current?'正在读取视频任务记录…':'载入分镜后可查看视频记录。';
    const url=current?boardUrl()+'/video-runs?version='+current.version:null;
    const [service,history]=await Promise.allSettled([api(prefix+'/video-adapters'),url?api(url):Promise.resolve(null)]);
    if(ticket!==generation||requested!==identity())return;
    if(service.status==='rejected')$('video-service-status').textContent='无法读取视频服务状态：'+service.reason.message;
    else {
      const state=service.value;
      $('video-service-status').textContent=!state.registered.length?'尚未接入视频服务。':!state.media_validator_configured?'已注册视频服务，输出校验尚未配置。':'已注册视频服务并配置输出校验。';
      if(state.registered.length&&!state.capabilities_verified)$('video-service-status').textContent+=' 服务能力尚未验证。';
    }
    if(history.status==='rejected'){historyFailureFor=requested;$('video-runs-status').textContent='无法读取视频任务记录：'+history.reason.message;}
    else if(history.value){
      const appliedShots=mergeRunsSnapshot(history.value.runs||[],readSeq);
      for(const [key,entry] of [...syncAdoptions])if(key.startsWith(requested+'|')&&entry.state==='unverified'&&appliedShots.has(key.slice(requested.length+1)))syncAdoptions.delete(key);
      loadedFor=requested;
      const pending=readMemory(pendingKey());if(pending&&runs.some(r=>r.idempotency_key===pending.idempotency_key)){
        memory(pendingKey(),null);$('video-cost-confirm').checked=false;
      }
      showRuns(runs);
    }
    availability();
  }
  $('refresh-videos').onclick=()=>busy(refresh);
  $('video-profile').onchange=availability;
  $('video-cost-confirm').onchange=availability;
  $('video-form').onsubmit=event=>{event.preventDefault();busy(async()=>{
    let payload=readMemory(pendingKey());
    if(!payload){
      if(!canSelect()||!shot()||!$('video-profile').value||!$('video-cost-confirm').checked)throw new Error('请先核对已保存分镜、首帧与生成参数。');
      const [profile_id,version]=$('video-profile').value.split(':');
      payload={expected_version:current.version,shot_key:shot().key,profile:{profile_id,version:Number(version)},idempotency_key:crypto.randomUUID().replaceAll('-','')};
    }
    const endpoint=boardUrl()+'/video-runs', key=pendingKey();memory(key,payload);
    try{await api(endpoint,payload);memory(key,null);$('video-cost-confirm').checked=false;}
    catch(error){if([400,404,409,422].includes(error.status))memory(key,null);throw error;}
    await refresh();notice('视频请求已排队；独立视频服务运行时将提交火山生成，请刷新记录查看进度。');
  });};
  $('video-config-form').onsubmit=event=>{event.preventDefault();busy(async()=>{
    const item=await api(prefix+'/model-profiles',{name:$('video-config-name').value,purpose:'video',adapter:'ark_seedance',base_url:'https://ark.cn-beijing.volces.com/api/v3',model:$('video-config-model').value.trim(),api_key_env:$('video-config-env').value.trim(),capabilities:{first_frame:true},video_options:{resolution:$('video-config-resolution').value,generate_audio:$('video-config-audio').checked,watermark:true}});
    await profiles(item.id+':'+item.version,'video');$('video-config-details').open=false;notice('视频配置已保存；未调用生成，服务权限尚待真实验证。');
  });};
  /* ---------- 同步审片：同镜头两条当前版本成功视频的只读审阅 ---------- */
  const SYNC_SIDE={a:'A',b:'B'};
  const syncFmt=value=>{const total=Number.isFinite(value)&&value>0?value:0;const m=Math.floor(total/60),s=total-m*60;return String(m).padStart(2,'0')+':'+s.toFixed(1).padStart(4,'0');};
  function syncCurrentInfo(){
    if(!current||!project)return {eligible:false,reason:'载入分镜后可同步审片。'};
    if(loadedFor!==identity())return {eligible:false,reason:'请先刷新当前分镜的视频记录，再同步审片。'};
    if(current.current_version!==undefined&&current.version!==current.current_version)return {eligible:false,reason:`历史版本 V${current.version} 只读：可在下方单独回看视频，请切回当前版本 V${current.current_version} 再同步审片。`};
    if(current.confirmed!==true)return {eligible:false,reason:'当前分镜尚未人工确认；确认后才能同步审片与选用。'};
    if(current.source_current===false||current.source_confirmed===false)return {eligible:false,reason:'来源剧本已变化或尚未确认；当前分镜不可用于同步审片与选用。'};
    return {eligible:true,reason:''};
  }
  function syncCandidates(){
    const info=syncCurrentInfo();
    if(!info.eligible)return {...info,shots:[]};
    const map=new Map();
    for(const run of runs){
      if(!run||run.status!=='succeeded'||run.applicable!==true||!run.id)continue;
      if(run.version!==current.version||run.version!==current.current_version)continue;
      if(!mediaUrl(run.media_url))continue;
      if(run.manifest?.storyboard_id&&run.manifest.storyboard_id!==current.id)continue;
      const list=map.get(run.shot_key)||[];
      if(!list.some(item=>item.id===run.id))list.push(run);
      map.set(run.shot_key,list);
    }
    const sourceShots=Array.isArray(current?.content?.shots)?current.content.shots:(Array.isArray(draft?.shots)?draft.shots:[]);
    const shots=[],seen=new Set();
    sourceShots.forEach((item,index)=>{
      const key=item?.key; if(!key||seen.has(key))return; seen.add(key);
      const list=(map.get(key)||[]).slice();
      if(list.length===2){const selected=list.find(r=>r.selected);if(selected)list.sort((x,y)=>x.id===selected.id?-1:(y.id===selected.id?1:0));}
      shots.push({key,index,purpose:item.purpose||'',candidates:list});
    });
    for(const [key,list] of map){if(!seen.has(key))shots.push({key,index:-1,purpose:'',candidates:list});}
    return {eligible:true,reason:'',shots};
  }
  function syncCandidateLabel(run){
    const ms=run.output?.metadata?.duration_ms;
    const dur=Number.isFinite(ms)?` · 实测 ${(ms/1000).toFixed(2)} 秒`:'';
    return `视频任务 ${String(run.id).slice(0,8)}${dur}${run.selected?' · 当前采用':''}`;
  }
  function syncDefaultPair(list){
    if(!Array.isArray(list)||list.length<2)return null;
    const selected=list.find(r=>r.selected);
    if(list.length===2)return selected?[selected,list.find(r=>r.id!==selected.id)]:[list[0],list[1]];
    return selected?[selected,list.find(r=>r.id!==selected.id)]:[list[0],list[1]];
  }
  function ensureSyncEntry(){
    if(syncEntry&&syncEntry.isConnected)return syncEntry;
    const panel=$('video-runtime-panel'); if(!panel)return null;
    const box=node('section',undefined,'sync-entry');
    box.id='sync-review-entry';
    box.setAttribute('aria-labelledby','sync-entry-title');
    const form=$('video-form');
    if(form&&form.parentElement===panel)form.before(box); else panel.append(box);
    box.addEventListener('click',event=>{
      const trigger=event.target.closest('[data-sync-open]');
      if(!trigger)return;
      const row=trigger.closest('.sync-row'), key=trigger.dataset.syncOpen;
      const note=row?.querySelector('.sync-row-msg');
      const a=row?.querySelector('[data-sync-pick="a"]'), b=row?.querySelector('[data-sync-pick="b"]');
      let ids=null;
      if(a&&b){
        if(!a.value||!b.value||a.value===b.value){ if(note){note.textContent='请选择两条不同的候选视频（A 与 B 不能相同）。';note.hidden=false;} return; }
        ids=[a.value,b.value];
      }
      if(note)note.hidden=true;
      openSync(key,ids);
    });
    box.addEventListener('change',event=>{
      const select=event.target.closest('[data-sync-pick]');
      if(!select)return;
      const row=select.closest('.sync-row'); if(!row)return;
      const a=row.querySelector('[data-sync-pick="a"]'), b=row.querySelector('[data-sync-pick="b"]'), trigger=row.querySelector('[data-sync-open]'), note=row.querySelector('.sync-row-msg');
      const same=!!(a&&b&&a.value&&b.value&&a.value===b.value);
      if(trigger)trigger.disabled=same;
      if(note){note.hidden=!same;note.textContent=same?'请选择两条不同的候选视频（A 与 B 不能相同）。':'';}
    });
    syncEntry=box;
    return box;
  }
  function renderSyncEntry(){
    const box=ensureSyncEntry(); if(!box)return;
    const info=syncCurrentInfo();
    box.hidden=!current;
    if(!current){box.replaceChildren();return;}
    const fragment=document.createDocumentFragment();
    const head=node('div',undefined,'sync-entry-head');
    const copy=node('div',undefined,'sync-entry-copy');
    const title=node('h3','同步审片'); title.id='sync-entry-title';
    copy.append(title,node('p','同镜头两条当前版本成功视频可并排同步播放。审阅与选用分开：播放不会自动通过审核；只有明确点击「采用 A/B」才会调用原选用接口。','sync-entry-sub'));
    head.append(copy);
    fragment.append(head);
    const currentIdentity=identity();
    const adoptions=[...syncAdoptions.entries()].filter(([key])=>key.startsWith(currentIdentity+'|'));
    if(adoptions.some(([,entry])=>entry.state==='unverified')){
      const note=node('p','有镜头的采用请求结果待核对：请点击上方「刷新视频状态与记录」重新读取，核对前不要重复采用。','sync-entry-note sync-entry-warning'); note.dataset.syncReason='adopt-unverified';
      fragment.append(note);
    }else if(adoptions.some(([,entry])=>entry.state==='pending')){
      const note=node('p','有镜头的选用请求正在核对中；请等待结果，不要重复点击。','sync-entry-note'); note.dataset.syncReason='adopt-pending';
      fragment.append(note);
    }
    if(!info.eligible){
      const note=node('p',info.reason,'sync-entry-note'); note.dataset.syncReason='ineligible';
      fragment.append(note);
      box.replaceChildren(fragment); markSyncCurrent(); return;
    }
    const data=syncCandidates();
    const withAny=data.shots.filter(item=>item.candidates.length);
    if(!withAny.length){
      const note=node('p','当前版本还没有成功且适用的视频候选（0 条）；不会自动生成视频来凑对比。','sync-entry-note'); note.dataset.syncReason='none';
      fragment.append(note); box.replaceChildren(fragment); markSyncCurrent(); return;
    }
    const list=node('div',undefined,'sync-shot-list');
    for(const item of withAny){
      const row=node('div',undefined,'sync-row');
      row.dataset.syncShot=item.key;
      row.dataset.syncCount=String(item.candidates.length);
      const rowHead=node('div',undefined,'sync-row-head');
      const idx=item.index>=0?pad2(item.index+1):'--';
      const name=node('strong',`镜 ${idx} · ${item.key}`,'sync-row-title');
      rowHead.append(name);
      const currentChip=node('span','当前镜','sync-current-chip'); currentChip.dataset.syncCurrent=''; currentChip.hidden=true;
      rowHead.append(currentChip);
      rowHead.append(node('span',`${item.candidates.length} 条当前版本成功候选`,'sync-count-chip'));
      if(item.candidates.length===1){
        row.append(rowHead,node('p','仅 1 条成功候选，无法同步对比；可在下方单独播放或选用。','sync-row-hint'));
      }else if(item.candidates.length===2){
        row.append(rowHead,node('p',`候选 A：${syncCandidateLabel(item.candidates[0])}；候选 B：${syncCandidateLabel(item.candidates[1])}`,'sync-row-hint'));
        const open=node('button','同步审片','sync-open-button'); open.type='button'; open.dataset.syncOpen=item.key;
        row.append(open);
      }else{
        row.append(rowHead);
        const pick=node('div',undefined,'sync-pick');
        const makeSelect=(side,index,preferred)=>{
          const label=node('label',`候选 ${SYNC_SIDE[side]}`, 'sync-pick-label');
          const select=node('select'); select.dataset.syncPick=side; select.setAttribute('aria-label',`候选 ${SYNC_SIDE[side]}`);
          item.candidates.forEach(run=>{const option=node('option',syncCandidateLabel(run));option.value=run.id;select.append(option);});
          if(preferred)select.value=preferred;
          label.append(select);
          return label;
        };
        const selected=item.candidates.find(r=>r.selected)||item.candidates[0];
        const second=item.candidates.find(r=>r.id!==selected.id)||item.candidates[1];
        const a=makeSelect('a',0,selected.id), b=makeSelect('b',1,second.id);
        const open=node('button','同步审片','sync-open-button'); open.type='button'; open.dataset.syncOpen=item.key;
        pick.append(a,b,open);
        row.append(pick,node('p','','sync-row-msg'));
        row.querySelector('.sync-row-msg').hidden=true;
      }
      list.append(row);
    }
    fragment.append(list);
    const missing=data.shots.filter(item=>!item.candidates.length).length;
    if(missing)fragment.append(node('p',`另有 ${missing} 镜当前版本没有成功候选；不会为了对比自动生成。`,'sync-entry-note'));
    box.replaceChildren(fragment);
    markSyncCurrent();
  }
  function markSyncCurrent(){
    if(!syncEntry)return;
    const key=shot()?.key;
    for(const row of syncEntry.querySelectorAll('.sync-row')){
      const currentRow=row.dataset.syncShot===key;
      row.classList.toggle('is-current',currentRow);
      const chip=row.querySelector('[data-sync-current]');
      if(chip)chip.hidden=!currentRow;
    }
  }
  function pad2(value){return String(value).padStart(2,'0');}

  function buildSyncDialog(session){
    const dialog=document.createElement('dialog');
    dialog.id='sync-review-dialog'; dialog.className='sync-dialog';
    dialog.setAttribute('aria-labelledby','sync-title');
    const shell=node('div',undefined,'sync-shell');
    const head=node('header',undefined,'sync-head');
    const heading=node('div',undefined,'sync-heading');
    heading.append(node('span','SYNC REVIEW / 同步审片','eyebrow'));
    const title=node('h2',undefined,'sync-title'); title.id='sync-title';
    const sub=node('p',undefined,'sync-subtitle'); sub.id='sync-subtitle';
    heading.append(title,sub);
    const close=node('button','关闭','sync-close'); close.type='button'; close.setAttribute('aria-label','关闭同步审片');
    head.append(heading,close);
    const sides=node('div',undefined,'sync-sides');
    const els={sides:{},status:{},meta:{},duration:{},adopt:{},audioNote:{}};
    for(const side of ['a','b']){
      const run=session.pair[side];
      const card=node('section',undefined,'sync-side'); card.dataset.syncSide=side;
      const top=node('div',undefined,'sync-side-head');
      top.append(node('span',`候选 ${SYNC_SIDE[side]}`,'sync-side-label'),node('span','','sync-side-meta'));
      const stage=node('div',undefined,'sync-stage');
      const video=document.createElement('video');
      video.controls=false; video.playsInline=true; video.preload='auto'; video.muted=true;
      video.setAttribute('aria-label',`候选 ${SYNC_SIDE[side]}：${run.shot_key} V${run.version} 视频`);
      video.dataset.syncVideo=side;
      const status=node('div','正在加载视频…','sync-status'); status.dataset.syncStatus=side;
      stage.append(video);
      const foot=node('div',undefined,'sync-side-foot');
      const duration=node('span','时长读取中','sync-duration');
      const adopt=node('button',`采用 ${SYNC_SIDE[side]}`,'sync-adopt'); adopt.type='button'; adopt.dataset.syncAdopt=side;
      foot.append(duration,adopt);
      const audioNote=node('p','','sync-audio-note'); audioNote.dataset.syncAudioNote=side;
      card.append(top,stage,status,foot,audioNote);
      sides.append(card);
      els.sides[side]=card; els.status[side]=status; els.meta[side]=top.querySelector('.sync-side-meta'); els.duration[side]=duration; els.adopt[side]=adopt; els.audioNote[side]=audioNote;
      session.videos[side]=video;
    }
    const controls=node('div',undefined,'sync-controls');
    const play=node('button','播放','sync-play'); play.type='button'; play.dataset.syncAction='play'; play.disabled=true;
    const progressLabel=node('label','同步播放','sync-progress-label'); progressLabel.htmlFor='sync-progress';
    const slider=document.createElement('input'); slider.id='sync-progress'; slider.className='sync-progress'; slider.type='range'; slider.min='0'; slider.max='1'; slider.step='0.01'; slider.value='0'; slider.setAttribute('aria-label','同步播放进度');
    const time=node('span','00:00.0 / 00:00.0','sync-time'); time.dataset.syncTime='';
    const audio=node('div',undefined,'sync-audio'); audio.setAttribute('role','group'); audio.setAttribute('aria-label','声音来源');
    audio.append(node('span','声音','sync-audio-label'));
    const audioButtons={};
    for(const side of ['a','b']){
      const b=node('button',SYNC_SIDE[side],'sync-audio-button'); b.type='button'; b.dataset.syncAudio=side; b.setAttribute('aria-pressed',side==='a'?'true':'false'); b.setAttribute('aria-label',`只让候选 ${SYNC_SIDE[side]} 出声`);
      audio.append(b); audioButtons[side]=b;
    }
    controls.append(play,progressLabel,slider,time,audio);
    const refresh=node('button','刷新核对','sync-refresh'); refresh.type='button'; refresh.dataset.syncAction='refresh'; refresh.hidden=true; refresh.disabled=true;
    controls.append(refresh);
    const msg=node('p','','sync-message'); msg.dataset.syncMessage=''; msg.setAttribute('role','status'); msg.setAttribute('aria-live','polite');
    const hint=node('p','同步播放以较长片为时钟，短片到片尾保持末帧；只允许一路有声。审阅不会自动通过审核或改写剪辑时间线；采用只调用原视频选用接口。','sync-hint');
    shell.append(head,sides,controls,msg,hint);
    dialog.append(shell);
    session.dialog=dialog;
    session.els={...els,play,slider,time,msg,audioButtons,close,refresh};
    session.audioNotes={a:'',b:''};
    return dialog;
  }
  function syncSideOfMaster(session){return session.master==='a'?'b':'a';}
  function syncUpdate(){
    const s=syncSession; if(!s)return;
    const {els}=s;
    const adoption=adoptionFor(s);
    for(const side of ['a','b']){
      const run=s.pair[side], status=els.status[side], video=s.videos[side];
      if(s.failed[side]){status.textContent='加载失败：'+s.failed[side];status.dataset.state='error';}
      else if(s.ready[side]){status.textContent=`已就绪 · 实测 ${Number(s.durations[side]).toFixed(2)} 秒`;status.dataset.state='ready';}
      else {status.textContent='正在加载视频…';status.dataset.state='loading';}
      els.meta[side].textContent=`视频任务 ${String(run.id).slice(0,8)} · V${run.version}${run.selected?' · 当前采用':''}`;
      els.duration[side].textContent=s.durations[side]?`实测 ${s.durations[side].toFixed(2)} 秒`:'时长读取中';
      els.audioNote[side].textContent=s.audioNotes[side]||'';
      const adopt=els.adopt[side];
      adopt.textContent=run.selected?'当前已采用':`采用 ${SYNC_SIDE[side]}`;
      const readyBoth=s.ready.a&&s.ready.b&&!s.failed.a&&!s.failed.b;
      const blocked=!readyBoth||!!s.adoptBusy||!!adoption||!canSelect();
      adopt.disabled=!!run.selected||blocked;
      adopt.title=run.selected?'该候选已是当前采用':adoption?'该镜头上一次采用请求待核对，请先等待或使用只读刷新核对':!readyBoth?'请等待两路视频都就绪且无加载错误':!canSelect()?'请先保存并确认当前分镜，再选用视频':`采用候选 ${SYNC_SIDE[side]}（调用原选用接口并重新读取记录）`;
      adopt.dataset.selectable=String(!blocked&&!run.selected);
    }
    const readyBoth=s.ready.a&&s.ready.b&&!s.failed.a&&!s.failed.b;
    els.play.textContent=s.playing?'暂停':'播放';
    els.play.disabled=!readyBoth||!!s.adoptBusy;
    const md=s.durations[s.master]||0;
    els.slider.max=String(md||1);
    els.slider.disabled=!readyBoth;
    if(!s.dragging){const master=s.videos[s.master];els.slider.value=String(Math.min(md||0,master?master.currentTime:0));els.time.textContent=`${syncFmt(master?master.currentTime:0)} / ${syncFmt(md)}`;}
    for(const side of ['a','b'])els.audioButtons[side].setAttribute('aria-pressed',String(s.audible===side));
    if(els.refresh){
      els.refresh.hidden=!adoption;
      els.refresh.disabled=!adoption||adoption.state==='pending'||!!s.refreshing;
      els.refresh.title=adoption?.state==='unverified'?'只读重新读取视频记录并核对选用状态；不会再次提交采用':'选用请求核对中，请稍候';
    }
    let text=s.msg;
    if(!text){
      if(!readyBoth&&!s.failed.a&&!s.failed.b)text='正在加载两路视频；两路都就绪后才可开始同步播放。';
      else if(!readyBoth)text='有候选视频加载失败：已禁用同步播放与采用，请关闭后核对素材。';
      else if(adoption?.state==='pending')text='该镜头上一次的采用请求仍在核对中；请等待结果，不要重复点击。';
      else if(adoption?.state==='unverified')text='上次采用请求结果待核对：已禁用重复采用，请点击「刷新核对」或关闭后刷新视频记录。';
      else if(s.adoptBusy)text=`正在采用候选 ${SYNC_SIDE[s.adoptBusy]} 并核对服务端记录…`;
      else if(!canSelect())text=dirty?'分镜有未保存修改：可以只读审片，保存并确认后才能采用。':'当前不可选用；仅可只读审阅。';
      else text='两路已就绪，点击播放开始同步审片。';
    }
    els.msg.textContent=text;
    els.msg.dataset.tone=s.msgTone||'';
  }
  function syncApplyAudio(){
    const s=syncSession; if(!s)return;
    for(const side of ['a','b']){const video=s.videos[side];if(video)video.muted=s.audible!==side;}
    syncUpdate();
  }
  function syncFail(session,side,message){
    if(syncSession!==session)return;
    if(session.failed[side])return;
    session.failed[side]=message; session.loading[side]=false; session.ready[side]=false;
    try{session.videos[side]?.pause();}catch{}
    if(session.playing){session.playing=false;cancelAnimationFrame(session.raf);for(const s of ['a','b']){try{session.videos[s]?.pause();}catch{}}}
    session.msg='候选 '+SYNC_SIDE[side]+' 加载失败：'+message+'。已禁用同步播放与采用；请关闭后核对素材。'; session.msgTone='error';
    syncUpdate();
  }
  function syncReadyCheck(session){
    if(syncSession!==session)return;
    if((session.ready.a&&session.ready.b)||session.failed.a||session.failed.b){
      clearTimeout(session.timer); session.timer=null;
    }
    const readyBoth=session.ready.a&&session.ready.b&&!session.failed.a&&!session.failed.b;
    if(readyBoth&&!session.settled){
      session.settled=true;
      session.master=(session.durations.a>=session.durations.b)?'a':'b';
      const selectedSide=['a','b'].find(side=>session.pair[side].selected);
      session.audible=selectedSide||session.master;
      for(const side of ['a','b']){try{session.videos[side].currentTime=0;}catch{}}
      session.msg=''; session.msgTone='';
      syncApplyAudio();
      return;
    }
    syncUpdate();
  }
  async function syncReloadRuns(loadedIdentity,targetShotKey=null){
    ensureReadScope();
    const readSeq=++readClock;
    const value=await api(boardUrl()+'/video-runs?version='+current.version);
    if(loadedIdentity!==identity())return null;
    ensureReadScope();
    const snapshot=value.runs||[];
    const clockBefore=targetShotKey?(shotReadClock.get(targetShotKey)||0):0;
    const appliedShots=mergeRunsSnapshot(snapshot,readSeq);
    if(appliedShots.size){
      for(const [key,entry] of [...syncAdoptions])if(key.startsWith(loadedIdentity+'|')&&entry.state==='unverified'&&appliedShots.has(key.slice(loadedIdentity.length+1)))syncAdoptions.delete(key);
      showRuns(runs);
      availability();
    }
    return {snapshot,readSeq,clockBefore,appliedShots,staleForTarget:!!targetShotKey&&clockBefore>readSeq};
  }
  // 同步审片弹窗与下方常规视频列表共用同一选用入口与待确认状态。
  async function adoptRun({run,shotKey,loadedIdentity,side=null,source='list',session=null}){
    const key=adoptionKey(loadedIdentity,shotKey);
    const entry={state:'pending',side:side||null,runId:run.id,source,startedAt:Date.now()};
    syncAdoptions.set(key,entry);
    adoptionNotice=null;
    if(session){session.adoptBusy=side;session.msg='';session.msgTone='';}
    availability();
    if(session&&syncSession===session)syncUpdate();
    let failure=null;
    try{await api(boardUrl()+'/video-runs/'+encodeURIComponent(run.id)+'/select',{expected_version:current.version});}
    catch(error){failure=error;}
    const activeNow=()=>syncSession&&syncSession.loadedIdentity===loadedIdentity&&syncSession.shotKey===shotKey?syncSession:null;
    // 上下文已切走：不把旧响应写进当前页面，先标记待核对；返回原上下文刷新时清理。
    if(loadedIdentity!==identity()){entry.state='unverified';entry.failure=!!failure;const active=activeNow();if(active)active.adoptBusy=null;availability();return;}
    let result=null;
    try{result=await syncReloadRuns(loadedIdentity,shotKey);}
    catch(error){result=null;}
    if(loadedIdentity!==identity()){entry.state='unverified';entry.failure=!!failure;const active=activeNow();if(active)active.adoptBusy=null;availability();return;}
    const active=activeNow();
    if(result){
      syncAdoptions.delete(key);
      // 若这次回读比已应用的同镜头快照更旧，则用当前最新状态完成核对；旧快照只用于它确实是最新数据的镜头。
      const posted=snapshotViewFor(result);
      const after=posted.find(item=>item.id===run.id);
      if(active){
        for(const sideKey of ['a','b']){const match=posted.find(r=>r.id===active.pair[sideKey].id);if(match)active.pair[sideKey]=match;}
        active.adoptBusy=null;
        if(after?.selected){active.msg=side?`已采用候选 ${SYNC_SIDE[side]}；已重新读取服务端记录确认。`:'已采用该视频；已重新读取服务端记录确认。';active.msgTone='ok';}
        else if(failure){active.msg=(failure.status===409?'选用冲突：':'请求结果未确认：')+'服务端记录显示当前尚未采用该候选；已重新读取记录，请核对后再决定，不要盲目重试。';active.msgTone='warn';}
        else{active.msg='服务端记录未显示该候选已被采用；请核对后再决定。';active.msgTone='warn';}
      }
      if(after?.selected)setAdoptionNotice(loadedIdentity,side?`已采用候选 ${SYNC_SIDE[side]}；已重新读取服务端记录确认。`:'已采用该视频；已重新读取服务端记录确认。','ok');
      else if(failure)setAdoptionNotice(loadedIdentity,(failure.status===409?'选用冲突：':'请求结果未确认：')+'服务端记录显示当前尚未采用该候选；已重新读取记录，请核对后再决定。','warn');
      else setAdoptionNotice(loadedIdentity,'服务端记录未显示该候选已被采用；请核对后再决定。','warn');
    }else{
      entry.state='unverified'; entry.failure=!!failure;
      if(active){
        active.adoptBusy=null;
        active.msg='选用请求'+(failure?'未能确认':'已完成')+'，但重新读取服务端记录失败，无法确认结果；已标记为待核对并禁用重复采用，请点击「刷新核对」或关闭后刷新视频记录，不要盲目重试。'+(failure?`（${failure.message}）`:'');active.msgTone='warn';
      }
    }
    availability();
    if(active&&syncSession===active)syncUpdate();
  }
  async function syncAdopt(side){
    const s=syncSession; if(!s||s.adoptBusy)return;
    const run=s.pair[side];
    if(!run||run.selected||!s.ready.a||!s.ready.b||s.failed.a||s.failed.b)return;
    if(!canSelect()){s.msg=dirty?'请先保存分镜修改并确认后再采用。':'请先保存并确认当前分镜后再采用。';s.msgTone='warn';syncUpdate();return;}
    const loadedIdentity=s.loadedIdentity, shotKey=s.shotKey, key=adoptionKey(loadedIdentity,shotKey);
    if(syncAdoptions.has(key)){s.msg='该镜头上一次采用请求尚未核对完成；请先等待，或使用只读刷新核对。';s.msgTone='warn';syncUpdate();return;}
    return adoptRun({run,shotKey,loadedIdentity,side,source:'dialog',session:s});
  }
  async function syncRefresh(){
    const s=syncSession; if(!s||s.refreshing)return;
    const loadedIdentity=s.loadedIdentity, shotKey=s.shotKey;
    s.refreshing=true; s.msg='正在只读刷新视频记录并核对…'; s.msgTone=''; syncUpdate();
    let result=null, failure=null;
    try{result=await syncReloadRuns(loadedIdentity,shotKey);}catch(error){failure=error;}
    const active=syncSession&&syncSession.loadedIdentity===loadedIdentity&&syncSession.shotKey===shotKey?syncSession:null;
    if(!active)return;
    active.refreshing=false;
    if(result){
      const posted=snapshotViewFor(result);
      for(const sideKey of ['a','b']){const match=posted.find(r=>r.id===active.pair[sideKey].id);if(match)active.pair[sideKey]=match;}
      active.msg='已只读重新读取服务端记录并核对。'; active.msgTone='ok';
      setAdoptionNotice(loadedIdentity,'已只读刷新视频记录并核对。','ok');
    }else{
      active.msg='只读刷新失败，仍无法确认选用状态；请稍后重试或关闭后刷新视频记录。'+(failure?`（${failure.message}）`:''); active.msgTone='warn';
    }
    availability();
    syncUpdate();
  }
  function syncClearTick(session){if(session.raf){cancelAnimationFrame(session.raf);session.raf=0;}}
  function syncEnd(){
    const s=syncSession; if(!s)return;
    s.playing=false; s.held=true; syncClearTick(s);
    for(const side of ['a','b']){try{s.videos[side].pause();}catch{}}
    const md=s.durations[s.master]||0;
    try{s.videos[s.master].currentTime=md;}catch{}
    s.els.slider.value=String(md);
    s.els.time.textContent=`${syncFmt(md)} / ${syncFmt(md)}`;
    s.msg='播放结束。'; s.msgTone='';
    syncUpdate();
  }
  function syncPause(reason){
    const s=syncSession; if(!s)return;
    s.playing=false; syncClearTick(s);
    for(const side of ['a','b']){try{s.videos[side].pause();}catch{}}
    if(reason){s.msg=reason;s.msgTone='warn';}
    syncUpdate();
  }
  async function syncStartPlayback(){
    const s=syncSession; if(!s||s.playing||!s.ready.a||!s.ready.b||s.failed.a||s.failed.b)return;
    const masterSide=s.master, slaveSide=syncSideOfMaster(s);
    const master=s.videos[masterSide], slave=s.videos[slaveSide], md=s.durations[masterSide], sd=s.durations[slaveSide];
    if(master.currentTime>=md-0.02){try{master.currentTime=0;slave.currentTime=0;}catch{}}
    const target=master.currentTime;
    s.held=target>=sd-0.02;
    try{slave.currentTime=Math.min(target,Math.max(0,sd-0.02));}catch{}
    if(s.held){try{slave.pause();}catch{}}
    s.playing=true; s.msg=''; s.msgTone='';
    const plays=[master.play()]; if(!s.held)plays.push(slave.play());
    const results=await Promise.allSettled(plays);
    if(syncSession!==s)return;
    if(results[0].status==='rejected'){s.playing=false;for(const side of ['a','b']){try{s.videos[side].pause();}catch{}}s.msg='浏览器阻止了播放，请再次点击播放。';s.msgTone='warn';syncUpdate();return;}
    if(results[1]&&results[1].status==='rejected'){s.playing=false;try{master.pause();}catch{}s.msg='候选 '+SYNC_SIDE[slaveSide]+' 无法播放，已暂停；请关闭后核对素材。';s.msgTone='warn';syncUpdate();return;}
    syncUpdate(); syncTick();
    setTimeout(()=>{if(syncSession===s&&s.playing)syncAudioHints();},520);
  }
  function syncAudioHints(){
    const s=syncSession; if(!s)return;
    let changed=false;
    for(const side of ['a','b']){
      const v=s.videos[side]; if(!v||!s.ready[side])continue;
      let bytes=null;
      if(typeof v.webkitAudioDecodedByteCount==='number')bytes=v.webkitAudioDecodedByteCount;
      else if(typeof v.mozHasAudio==='boolean')bytes=v.mozHasAudio?1:0;
      let note='';
      if(bytes===0&&s.playing&&v.currentTime>0.05)note='浏览器尚未解码到音轨：该候选可能没有声音，请核对素材。';
      if(note!==s.audioNotes[side]){s.audioNotes[side]=note;changed=true;}
    }
    if(changed)syncUpdate();
  }
  function syncTick(){
    const s=syncSession; if(!s||!s.playing)return;
    const masterSide=s.master, slaveSide=syncSideOfMaster(s), master=s.videos[masterSide], slave=s.videos[slaveSide];
    const md=s.durations[masterSide], sd=s.durations[slaveSide];
    if(master.ended||master.currentTime>=md-0.02){syncEnd();return;}
    if(!s.dragging){const t=Math.min(md,master.currentTime);s.els.slider.value=String(t);s.els.time.textContent=`${syncFmt(t)} / ${syncFmt(md)}`;}
    if(!master.seeking&&!s.seekBusy){
      if(sd&&master.currentTime>=sd-0.02){
        if(!s.held){s.held=true;try{slave.pause();}catch{}s.msg='候选 '+SYNC_SIDE[slaveSide]+' 已到片尾并保持末帧；'+SYNC_SIDE[masterSide]+' 继续播放。'+(s.audible===slaveSide?'当前声音在短片，已随片尾结束；可切换声音来源。':'当前声音来自长片。');s.msgTone='';syncUpdate();}
      }else if(s.held&&master.currentTime<sd-0.05){
        s.held=false;try{slave.currentTime=master.currentTime;}catch{}try{slave.play().catch(()=>{});}catch{}s.msg='';s.msgTone='';syncUpdate();
      }
      if(!s.held&&!slave.seeking&&!slave.paused){
        const drift=slave.currentTime-master.currentTime;
        const audibleSlave=s.audible===slaveSide;
        const hard=audibleSlave?0.08:0.12;
        if(Math.abs(drift)>hard){
          try{slave.currentTime=Math.min(master.currentTime,Math.max(0,sd-0.001));}catch{}
          try{slave.playbackRate=1;}catch{}
        }else if(!audibleSlave){
          if(Math.abs(drift)>0.03){try{slave.playbackRate=Math.max(0.92,Math.min(1.08,1-drift*0.8));}catch{}}
          else if(slave.playbackRate!==1){try{slave.playbackRate=1;}catch{}}
        }else if(slave.playbackRate!==1){try{slave.playbackRate=1;}catch{}}
      }
    }
    s.raf=requestAnimationFrame(syncTick);
  }
  function syncWaitSeek(videos){
    return new Promise(resolve=>{
      let pending=videos.length, done=false;
      const finish=()=>{if(done)return;done=true;clearTimeout(timer);resolve();};
      const timer=setTimeout(finish,380);
      for(const v of videos){
        const onEnd=()=>{v.removeEventListener('seeked',onEnd);pending--;if(pending<=0)finish();};
        v.addEventListener('seeked',onEnd);
      }
    });
  }
  async function syncSeek(t){
    const s=syncSession; if(!s||!s.ready.a||!s.ready.b||s.seekBusy||s.failed.a||s.failed.b)return;
    const wasPlaying=s.playing; s.seekBusy=true;
    if(s.playing){s.playing=false;syncClearTick(s);}
    for(const side of ['a','b']){try{s.videos[side].pause();}catch{}}
    const masterSide=s.master, slaveSide=syncSideOfMaster(s), master=s.videos[masterSide], slave=s.videos[slaveSide];
    const md=s.durations[masterSide], sd=s.durations[slaveSide];
    const target=Math.max(0,Math.min(Number(t)||0,md));
    if(target>=md-0.02){
      try{master.currentTime=md;slave.currentTime=sd;}catch{}
      s.seekBusy=false; syncEnd(); return;
    }
    try{master.currentTime=target;slave.currentTime=Math.min(target,Math.max(0,sd-0.02));}catch{}
    await syncWaitSeek([master,slave]);
    if(syncSession!==s)return;
    s.seekBusy=false;
    s.els.slider.value=String(target);
    s.els.time.textContent=`${syncFmt(target)} / ${syncFmt(md)}`;
    if(wasPlaying){await syncStartPlayback();}
    else{
      s.msg=target>=sd-0.02?'已定位到片尾：短片保持在末帧，长片停在该位置。':'';
      s.msgTone='';
      syncUpdate();
    }
  }
  function openSync(shotKey,runIds){
    closeSync('reopen');
    const data=syncCandidates(); if(!data.eligible)return;
    const item=data.shots.find(entry=>entry.key===shotKey); if(!item)return;
    let pairA=null,pairB=null;
    if(Array.isArray(runIds)&&runIds.length===2){
      pairA=item.candidates.find(run=>run.id===runIds[0]);
      pairB=item.candidates.find(run=>run.id===runIds[1]);
      if(!pairA||!pairB||pairA.id===pairB.id)return;
    }else{
      const pair=syncDefaultPair(item.candidates); if(!pair)return;
      pairA=pair[0]; pairB=pair[1];
    }
    const session={
      token:++syncSeq, loadedIdentity:identity(), shotKey, selectedAtOpen:selected, pair:{a:pairA,b:pairB},
      videos:{}, durations:{}, ready:{a:false,b:false}, loading:{a:true,b:true}, failed:{a:'',b:''},
      master:'a', audible:'a', playing:false, held:false, dragging:false, raf:0, adoptBusy:null, seekBusy:false,
      buffering:false, slaveBuffering:false, settled:false, refreshing:false, msg:'', msgTone:'', audioNotes:{a:'',b:''},
      opener:document.activeElement, dialog:null, els:null, timer:null
    };
    syncSession=session;
    const dialog=buildSyncDialog(session);
    const index=item.index>=0?item.index:selected;
    dialog.querySelector('#sync-title').textContent=`同步审片 · 镜 ${pad2(index+1)} · ${shotKey}`;
    dialog.querySelector('#sync-subtitle').textContent=`${current.content?.title||draft?.title||'分镜'} · V${current.version} · 两条候选必须来自同镜头、同当前版本；采用后仍需人工审核`;
    document.body.append(dialog);
    document.body.classList.add('sync-open');
    const {els}=session;
    els.close.onclick=()=>closeSync('close');
    dialog.addEventListener('cancel',event=>{event.preventDefault();closeSync('escape');});
    dialog.addEventListener('click',event=>{if(event.target===dialog)closeSync('backdrop');});
    dialog.addEventListener('close',()=>{if(syncSession===session)closeSync('closed');});
    els.play.onclick=()=>{if(syncSession!==session)return;if(session.playing)syncPause('');else syncStartPlayback();};
    els.refresh.onclick=()=>{if(syncSession===session)syncRefresh();};
    els.slider.addEventListener('input',()=>{
      if(syncSession!==session)return;
      session.dragging=true;
      const t=Number(els.slider.value)||0;
      els.time.textContent=`${syncFmt(t)} / ${syncFmt(session.durations[session.master]||0)}`;
    });
    els.slider.addEventListener('change',()=>{
      if(syncSession!==session)return;
      session.dragging=false;
      syncSeek(Number(els.slider.value)||0);
    });
    for(const side of ['a','b']){
      els.audioButtons[side].onclick=()=>{if(syncSession!==session)return;session.audible=side;session.msg='';session.msgTone='';syncApplyAudio();setTimeout(()=>{if(syncSession===session&&session.playing)syncAudioHints();},350);};
    els.adopt[side].onclick=()=>{
      if(syncSession!==session)return;
      syncAdopt(side).catch(failure=>{if(syncSession===session){syncSession.adoptBusy=null;syncSession.msg='选用请求处理失败：'+failure.message;syncSession.msgTone='warn';syncUpdate();}availability();});
    };
      const video=session.videos[side];
      video.addEventListener('loadedmetadata',()=>{
        if(syncSession!==session)return;
        const value=video.duration;
        if(!Number.isFinite(value)||value<=0){syncFail(session,side,'媒体时长无效（无法读取可播放时长）');return;}
        session.durations[side]=value;
        session.els.duration[side].textContent=`实测 ${value.toFixed(2)} 秒`;
        syncUpdate();
      });
      video.addEventListener('canplay',()=>{
        if(syncSession!==session||session.ready[side]||session.failed[side])return;
        if(!(Number.isFinite(session.durations[side])&&session.durations[side]>0))return;
        session.ready[side]=true; session.loading[side]=false;
        syncReadyCheck(session);
      });
      video.addEventListener('error',()=>{
        if(syncSession!==session)return;
        const code=video.error?.code;
        const message=code===2?'网络或媒体读取错误':code===3?'媒体解码失败':code===4?'浏览器不支持该视频格式':'未知媒体错误';
        syncFail(session,side,message);
      });
      video.addEventListener('ended',()=>{if(syncSession===session&&side===session.master)syncEnd();});
      video.addEventListener('waiting',()=>{
        if(syncSession!==session||!session.playing)return;
        if(side===session.master){
          session.buffering=true;
          try{session.videos[syncSideOfMaster(session)].pause();}catch{}
          session.msg='主片缓冲中，已暂停另一路…'; session.msgTone=''; syncUpdate();
          setTimeout(()=>{if(syncSession===session&&session.buffering)syncAudioHints();},300);
        }else if(!session.held){
          session.slaveBuffering=true;
          session.msg='候选 '+SYNC_SIDE[side]+' 缓冲中，主片继续播放…'; session.msgTone=''; syncUpdate();
        }
      });
      video.addEventListener('playing',()=>{
        if(syncSession!==session||!session.playing)return;
        if(side===session.master&&session.buffering){
          session.buffering=false;
          const slaveSide=syncSideOfMaster(session), slave=session.videos[slaveSide];
          if(!session.held){
            if(Math.abs(slave.currentTime-session.videos[session.master].currentTime)>0.04){try{slave.currentTime=session.videos[session.master].currentTime;}catch{}}
            try{slave.play().catch(()=>{});}catch{}
          }
          session.msg=''; session.msgTone=''; syncUpdate();
        }else if(side!==session.master&&session.slaveBuffering){
          session.slaveBuffering=false;
          const master=session.videos[session.master], slave=session.videos[side];
          if(!session.held&&master&&Math.abs(slave.currentTime-master.currentTime)>0.06){try{slave.currentTime=master.currentTime;}catch{}}
          session.msg=''; session.msgTone=''; syncUpdate();
        }
      });
    }
    try{dialog.showModal();}catch{
      try{dialog.setAttribute('open','');}catch{}
    }
    syncUpdate();
    session.timer=setTimeout(()=>{
      if(syncSession!==session)return;
      for(const side of ['a','b']){if(!session.ready[side]&&!session.failed[side])syncFail(session,side,'加载超时（10 秒）');}
    },10000);
    for(const side of ['a','b']){
      const video=session.videos[side];
      video.src=mediaUrl(session.pair[side].media_url);
      try{video.load();}catch{}
    }
    try{els.close.focus({preventScroll:true});}catch{}
  }
  function closeSync(reason){
    const s=syncSession; if(!s)return;
    syncSession=null;
    clearTimeout(s.timer); s.timer=null;
    syncClearTick(s);
    for(const side of ['a','b']){
      const video=s.videos[side];
      if(!video)continue;
      try{video.pause();}catch{}
      try{video.removeAttribute('src');video.load();}catch{}
    }
    if(s.dialog){try{s.dialog.close();}catch{}try{s.dialog.remove();}catch{}}
    document.body.classList.remove('sync-open');
    try{s.opener?.focus?.({preventScroll:true});}catch{}
  }
  window.addEventListener('pagehide',()=>{if(syncSession)syncPause('');});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&syncSession?.playing)syncPause('页面切到后台，已暂停同步播放。');});
  renderSyncEntry();
  return {availability,refresh,setProfiles,sync:{open:openSync,close:()=>closeSync('api'),state:()=>syncSession?{shotKey:syncSession.shotKey,identity:syncSession.loadedIdentity,pair:{a:syncSession.pair.a.id,b:syncSession.pair.b.id},master:syncSession.master,audible:syncSession.audible,playing:syncSession.playing,ready:{...syncSession.ready},failed:{...syncSession.failed},durations:{...syncSession.durations},adoptBusy:syncSession.adoptBusy,adoption:adoptionFor(syncSession)?{...adoptionFor(syncSession)}:null}:null}};
})();
