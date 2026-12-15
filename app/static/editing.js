'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const project = params.get('project'), board = params.get('board');
  const batch = params.get('batch');
  const base = `/api/production/projects/${encodeURIComponent(project || '')}/storyboards/${encodeURIComponent(board || '')}/editing`;
  const pendingKey = `framepilot:editing:export:${project}:${board}`;
  let data = null, draft = null, saved = '', busy = false, historical = false, pending = null, blocked = false, loadedBoard = null;
  let localPending = null, previewExport = null;
  const copy = value => JSON.parse(JSON.stringify(value));
  const el = (tag, text, cls) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (cls) node.className = cls; return node; };
  const button = (text, action, label) => { const n = el('button', text, 'secondary'); n.type = 'button'; if (label) n.setAttribute('aria-label', label); n.addEventListener('click', action); return n; };
  const dirty = () => !!draft && JSON.stringify(draft) !== saved;
  const writable = () => data && data.source_current && data.confirmed && !historical && !blocked;
  const safeMedia = value => { try { const url = new URL(value, location.origin); return value && url.origin === location.origin && /^https?:$/.test(url.protocol) ? url.href : null; } catch { return null; } };
  function showError(error) {
    $('error').hidden = false;
    $('error').textContent = error.message || String(error);
    $('error').focus();
  }
  function clearError() { $('error').hidden = true; $('error').textContent = ''; }
  async function api(path = '', body, extra = {}) {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', ...(body === undefined ? {} : {headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)}), ...extra });
    let result; try { result = await response.json(); } catch { result = {}; }
    if (!response.ok) {
      const detail = typeof result.detail === 'string' ? result.detail : JSON.stringify(result.detail || result.error || '请求失败');
      const error = new Error(response.status === 409 ? '版本已改变。请点击“重新读取”核对最新时间线，再重新编辑；本次没有覆盖保存。' : detail);
      error.status = response.status; throw error;
    }
    return result;
  }
  async function work(action) {
    if (busy) return;
    busy = true; clearError(); availability();
    try { await action(); } catch (error) { if (error.status === 409) blocked = true; showError(error); }
    finally { busy = false; availability(); }
  }
  function availability() {
    emitStudioContext();
    const editable = writable() && !busy;
    document.querySelectorAll('#clips input,#clips button,#subtitles input,#subtitles textarea,#subtitles button,#audio-tracks input,#audio-tracks select,#audio-tracks button').forEach(n => n.disabled = !editable);
    $('preset').disabled = !editable;
    $('add-subtitle').disabled = !editable || draft.subtitles.length >= 100;
    $('add-audio').disabled = !editable || !data.audio.length || draft.audio_tracks.length >= 4;
    $('save').disabled = !editable || !draft.clips.length || !dirty();
    $('export').disabled = !editable || dirty() || !data.timeline || data.timeline.applicable === false || data.timeline.source_version !== data.source_version || !!pending;
    $('refresh').disabled = busy;
    $('history').disabled = busy || !data;
    $('new-from-selection').disabled = busy || !data || !data.source_current || !data.confirmed;
    const rough = $('new-from-batch');
    rough.hidden = !data?.rough_cut;
    rough.disabled = !editable;
    $('upload').disabled = busy || !data || !data.source_current || !data.confirmed;
    $('audio-file').disabled = $('upload').disabled;
    $('retry-export').disabled = busy || !pending;
    $('upload-local').disabled = !editable || !!localPending;
    $('local-video-file').disabled = $('upload-local').disabled;
    $('retry-local').hidden = !localPending;
    $('retry-local').disabled = busy || !localPending;
    document.querySelectorAll('#local-clips button').forEach(n => n.disabled = !editable || n.dataset.applicable !== 'true' || draft.clips.length >= 30 || draft.clips.some(c=>c.run_id===n.dataset.asset));
    document.querySelectorAll('#exports button').forEach(n => n.disabled = busy);
    if (draft) {
      $('duration').replaceChildren(document.createTextNode((total() / 1000).toFixed(2) + ' '), el('small','秒'));
      $('clip-count').textContent = `${draft.clips.length} 镜`;
      $('save-state').textContent = historical ? '历史版本 · 只读' : blocked ? '版本冲突 · 需要重新读取' : dirty() ? '有未保存的编辑 · 请先保存' : data.timeline ? `时间线 V${data.timeline.version} · 已保存` : '尚无时间线';
    }
    $('pending-panel').hidden = !pending;
  }
  const total = () => draft.clips.reduce((sum, clip) => sum + clip.end_ms - clip.start_ms, 0);
  const roughNotice = () => total()>600000
    ? `本批粗剪共 ${(total()/1000).toFixed(1)} 秒，请先裁切至 600 秒以内再保存。`
    : '已按分镜顺序铺入本批选片。核对后另存时间线新版本。';
  function changed() { availability(); renderTimeline(); }
  function numberField(parent, label, item, key, options = {}) {
    const wrap = el('label',label), input = el('input');
    input.type='number'; input.dataset.field=key; input.min=options.min ?? 0; input.step=options.step ?? '.01';
    if(options.max !== undefined)input.max=options.max;
    input.value=options.seconds ? item[key]/1000 : item[key];
    input.addEventListener('input',()=>{ item[key] = Number(input.value) * (options.seconds ? 1000 : 1); if(options.seconds)item[key]=Math.round(item[key]); changed(); });
    wrap.append(input);parent.append(wrap);return input;
  }
  function renderDraft() {
    $('preset').value=draft.preset;
    $('clips').replaceChildren();
    draft.clips.forEach((clip,index)=>{
      const source=data.selected_clips.find(x=>x.run_id===clip.run_id) || data.local_clips.find(x=>x.run_id===clip.run_id);
      const previous=data.timeline?.manifest?.clips?.find(item=>item.run_id===clip.run_id);
      const title=source?.shot_key || previous?.shot_key || `素材 ${clip.run_id}`;
      const replacement=!source && !historical && data.timeline?.source_version===data.source_version &&
        previous && previous.source!=='local_upload' && data.selected_clips.find(item=>item.shot_key===previous.shot_key);
      const row=el('article',undefined,'clip'), head=el('div',undefined,'clip-head'), info=el('div',undefined,'clip-info');
      const heading=el('h3');heading.append(el('span',String(index+1).padStart(2,'0'),'clip-index'),document.createTextNode(title));info.append(heading,el('small',source ? `${source.source==='local_upload'?'本地导入 · ':''}素材时长 ${(source.duration_ms/1000).toFixed(2)} 秒` : '该素材来自已保存版本'));
      const actions=el('div',undefined,'row');
      if(index>0)actions.append(button('↑',()=>{[draft.clips[index-1],draft.clips[index]]=[draft.clips[index],draft.clips[index-1]];renderDraft();},`${title} 上移`));
      if(index<draft.clips.length-1)actions.append(button('↓',()=>{[draft.clips[index+1],draft.clips[index]]=[draft.clips[index],draft.clips[index+1]];renderDraft();},`${title} 下移`));
      if(replacement)actions.append(button('替换为当前选片',()=>{
        if(!writable() || busy)return;
        clearError();
        if(clip.end_ms>replacement.duration_ms){
          showError(Error(`${title} 的新素材时长不足（${(replacement.duration_ms/1000).toFixed(2)} 秒），请先调整裁切终点。`));
          return;
        }
        clip.run_id=replacement.run_id;
        renderDraft();
        $('message').textContent=`${title} 已替换。请预览并保存时间线新版本。`;
      },`${title} 替换为当前选片`));
      actions.append(button('移除',()=>{draft.clips.splice(index,1);renderDraft();},`${title} 移除`));head.append(info,actions);row.append(head);
      const media=safeMedia(source?.media_url);if(media){const video=el('video');video.controls=true;video.preload='none';video.src=media;video.setAttribute('aria-label',`${title} 素材预览`);row.append(video);}
      const fields=el('div',undefined,'fields');numberField(fields,'起点（秒）',clip,'start_ms',{seconds:true,max:source?source.duration_ms/1000:undefined});numberField(fields,'终点（秒）',clip,'end_ms',{seconds:true,max:source?source.duration_ms/1000:undefined});numberField(fields,'原声增益',clip,'gain',{max:2});row.append(fields);$('clips').append(row);
    });
    if(!draft.clips.length)$('clips').append(el('p','暂无镜头。可从上方本地素材库加入片段，或返回分镜选用视频后重新建立时间线。','empty'));
    $('subtitles').replaceChildren();
    draft.subtitles.forEach((item,index)=>{
      const row=el('div',undefined,'subtitle'),fields=el('div',undefined,'fields');
      numberField(fields,'开始（秒）',item,'start_ms',{seconds:true});numberField(fields,'结束（秒）',item,'end_ms',{seconds:true});fields.append(button('移除',()=>{draft.subtitles.splice(index,1);renderDraft();},`移除字幕 ${index+1}`));
      const label=el('label',`字幕 ${index+1}`),text=el('textarea');text.rows=2;text.maxLength=200;text.dataset.field='text';text.value=item.text;text.addEventListener('input',()=>{item.text=text.value;changed();});label.append(text);row.append(fields,label);$('subtitles').append(row);
    });
    if(!draft.subtitles.length)$('subtitles').append(el('p','尚未添加字幕。','empty'));
    $('audio-tracks').replaceChildren();
    draft.audio_tracks.forEach((item,index)=>{
      const row=el('div',undefined,'audio-track'),fields=el('div',undefined,'fields'),label=el('label','音频素材'),select=el('select');select.dataset.field='asset_id';
      data.audio.forEach(asset=>{const option=el('option',asset.filename || asset.name || asset.id);option.value=asset.id;select.append(option);});
      if(!data.audio.some(a=>a.id===item.asset_id)){const option=el('option',`历史音频 ${item.asset_id}`);option.value=item.asset_id;select.append(option);}
      select.value=item.asset_id;select.addEventListener('change',()=>{item.asset_id=select.value;changed();});label.append(select);fields.append(label);
      numberField(fields,'进入时间（秒）',item,'offset_ms',{seconds:true});numberField(fields,'音量增益',item,'gain',{max:2});
      const loop=el('label',undefined,'check'),check=el('input');check.type='checkbox';check.checked=item.loop;check.addEventListener('change',()=>{item.loop=check.checked;changed();});loop.append(check,document.createTextNode('循环至片尾'));
      const actions=el('div',undefined,'row');actions.append(loop,button('移除音轨',()=>{draft.audio_tracks.splice(index,1);renderDraft();},`移除音轨 ${index+1}`));row.append(fields,actions);$('audio-tracks').append(row);
    });
    $('audio-state').textContent=`已上传 ${data.audio.length} 份音频 · 当前 ${draft.audio_tracks.length} / 4 条音轨`;
    renderLocalClips();renderTimeline();openSettingsFold();availability();
  }
  function renderLocalClips() {
    $('local-clips').replaceChildren();
    for(const asset of data.local_clips) {
      const row=el('article',undefined,'clip'), title=asset.filename || asset.shot_key || asset.id;
      row.append(el('h3',title,'clip-info'),el('p',`本地导入 · 分镜 V${asset.version} · ${(asset.duration_ms/1000).toFixed(2)} 秒`,'hint'));
      const media=safeMedia(asset.media_url);
      if(media){const video=el('video');video.controls=true;video.preload='none';video.src=media;video.setAttribute('aria-label',`${title} 本地素材预览`);row.append(video);}
      const add=button('加入时间线',()=>{if(!writable()||draft.clips.length>=30||draft.clips.some(c=>c.run_id===asset.run_id))return;draft.clips.push({run_id:asset.run_id,start_ms:0,end_ms:asset.duration_ms,gain:1});renderDraft();},`${title} 加入时间线`);
      add.dataset.asset=asset.run_id;add.dataset.applicable=String(asset.applicable===true);row.append(add);
      if(!asset.applicable)row.append(el('p','历史素材 · 不能用于当前分镜新导出','hint'));
      $('local-clips').append(row);
    }
    if(!data.local_clips.length)$('local-clips').append(el('p','尚未上传本地视频。','empty'));
    $('local-state').textContent=`已保存 ${data.local_clips.length} 份本地素材 · 上传不自动加入时间线`;
  }
  /* ---------- 时间线轨道观感 ----------
     只按真实草稿数据绘制片段/字幕/音轨，点击定位到对应编辑项；
     没有拖拽裁剪接口，因此不做假拖拽，裁切仍由下方参数控件完成。 */
  let timelineZoom = 1;
  const reducedMotion = () => {
    try { return window.Frameow ? window.Frameow.reducedMotion() : matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return true; }
  };
  function timelineClock(ms, precise) {
    const seconds = Math.max(0, Number(ms) || 0) / 1000;
    const minutes = Math.floor(seconds / 60);
    const rest = seconds - minutes * 60;
    const digits = precise ? rest.toFixed(1) : String(Math.round(rest));
    return `${String(minutes).padStart(2, '0')}:${digits.padStart(precise ? 4 : 2, '0')}`;
  }
  function timelineStep(span) {
    const steps = [100, 250, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000];
    return steps.find(step => span / step <= 5) || 300000;
  }
  function timelineTitle(clip) {
    const source = (data?.selected_clips || []).find(item => item.run_id === clip.run_id) || (data?.local_clips || []).find(item => item.run_id === clip.run_id);
    const previous = data?.timeline?.manifest?.clips?.find(item => item.run_id === clip.run_id);
    return source?.shot_key || previous?.shot_key || `素材 ${clip.run_id}`;
  }
  function revealTimelineTarget(target) {
    if (!target) return;
    const details = target.closest('details');
    if (details) details.open = true;
    target.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
    const control = target.querySelector('input:not([type=file]),textarea,select,button');
    if (control) { try { control.focus({ preventScroll: true }); } catch (_) {} }
  }
  function timelineRow(label, track, build) {
    const row = el('div', undefined, 'tl-row'); row.dataset.track = track;
    row.append(el('span', label, 'tl-label'));
    const lane = el('div', undefined, 'tl-lane'); row.append(lane);
    build(lane);
    return row;
  }
  function segmentStyle(segment, start, length, span) {
    segment.style.left = (Math.max(0, Math.min(start, span)) / span * 100) + '%';
    segment.style.width = Math.max(length / span * 100, 1.6) + '%';
  }
  function renderTimeline() {
    const ruler = $('timeline-ruler'), tracks = $('timeline-tracks');
    if (!ruler || !tracks) return;
    const canvas = $('timeline-canvas');
    if (canvas) {
      canvas.style.setProperty('--tl-zoom', String(timelineZoom));
      canvas.style.minWidth = timelineZoom > 1.01 ? `calc(100% * ${timelineZoom.toFixed(2)})` : '';
    }
    const zoomLabel = $('timeline-zoom-label');
    if (zoomLabel) zoomLabel.textContent = Math.round(timelineZoom * 100) + '%';
    const note = $('timeline-note');
    if (!draft) {
      ruler.replaceChildren(); tracks.replaceChildren();
      if (note) note.textContent = '读取分镜与时间线后显示轨道。';
      return;
    }
    const span = Math.max(total(), 1);
    const step = timelineStep(span), precise = step < 1000;
    const rulerRow = el('div', undefined, 'tl-row tl-ruler-row');
    rulerRow.append(el('span', '时间', 'tl-label'));
    const rulerLane = el('div', undefined, 'tl-lane'); rulerRow.append(rulerLane);
    for (let mark = 0; mark <= span; mark += step) {
      const tick = el('span', undefined, 'tl-tick');
      tick.style.left = (mark / span * 100) + '%';
      tick.append(el('span', timelineClock(mark, precise), 'tl-tick-label'));
      rulerLane.append(tick);
    }
    ruler.replaceChildren(rulerRow);
    const clips = draft.clips || [], subtitles = draft.subtitles || [], audioTracks = draft.audio_tracks || [];
    tracks.replaceChildren(
      timelineRow('视频', 'video', lane => {
        let cursor = 0;
        clips.forEach((clip, index) => {
          const duration = Math.max(0, Number(clip.end_ms) - Number(clip.start_ms));
          const title = timelineTitle(clip);
          const segment = el('button', undefined, 'tl-seg tl-seg--clip'); segment.type = 'button';
          segmentStyle(segment, cursor, duration, span);
          segment.append(el('span', `${String(index + 1).padStart(2, '0')} ${title}`, 'tl-seg-text'));
          segment.title = `${title} · ${(duration / 1000).toFixed(2)} 秒（${timelineClock(clip.start_ms)} → ${timelineClock(clip.end_ms)}）`;
          segment.setAttribute('aria-label', `定位到镜头 ${index + 1} ${title} 的裁切参数`);
          segment.addEventListener('click', () => revealTimelineTarget($('clips')?.querySelectorAll('.clip')[index]));
          lane.append(segment); cursor += duration;
        });
        if (!clips.length) lane.append(el('p', '尚无镜头。', 'tl-empty'));
      }),
      timelineRow('字幕', 'subtitle', lane => {
        subtitles.forEach((item, index) => {
          const start = Math.max(0, Math.min(Number(item.start_ms) || 0, span));
          const end = Math.max(start, Math.min(Number(item.end_ms) || start, span));
          const segment = el('button', undefined, 'tl-seg tl-seg--subtitle'); segment.type = 'button';
          segmentStyle(segment, start, end - start, span);
          segment.append(el('span', item.text || `字幕 ${index + 1}`, 'tl-seg-text'));
          segment.setAttribute('aria-label', `定位到字幕 ${index + 1}`);
          segment.addEventListener('click', () => revealTimelineTarget($('subtitles')?.querySelectorAll('.subtitle')[index]));
          lane.append(segment);
        });
        if (!subtitles.length) lane.append(el('p', '尚未添加字幕。', 'tl-empty'));
      }),
      timelineRow('音乐', 'audio', lane => {
        audioTracks.forEach((item, index) => {
          const asset = (data?.audio || []).find(entry => entry.id === item.asset_id);
          const offset = Math.max(0, Math.min(Number(item.offset_ms) || 0, span));
          const available = Number(asset?.duration_ms) || 0;
          const end = item.loop ? span : Math.min(span, offset + (available || span - offset));
          const segment = el('button', undefined, 'tl-seg tl-seg--audio'); segment.type = 'button';
          segmentStyle(segment, offset, Math.max(end - offset, 0), span);
          segment.append(el('span', asset?.filename || `音轨 ${index + 1}`, 'tl-seg-text'));
          segment.title = `进入 ${timelineClock(offset)} · 音量 ${Number(item.gain).toFixed(2)}${item.loop ? ' · 循环至片尾' : ''}`;
          segment.setAttribute('aria-label', `定位到音轨 ${index + 1}`);
          segment.addEventListener('click', () => revealTimelineTarget($('audio-tracks')?.querySelectorAll('.audio-track')[index]));
          lane.append(segment);
        });
        if (!audioTracks.length) lane.append(el('p', '尚未添加音轨。', 'tl-empty'));
      })
    );
    if (note) note.textContent = `共 ${timelineClock(total())} · ${clips.length} 镜 · ${subtitles.length} 条字幕 · ${audioTracks.length} 条音轨 · 缩放 ${Math.round(timelineZoom * 100)}%`;
  }
  /* 输出设置与版本默认展开，符合设计稿左栏信息；折叠结构仍可手动收起。 */
  function openSettingsFold() {
    const preset = document.getElementById('preset');
    const details = preset?.closest('details.studio-tools');
    if (details && !details.open) details.open = true;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { openSettingsFold(); if (data) renderExports(); });
  else window.setTimeout(() => { openSettingsFold(); if (data) renderExports(); }, 0);
  const zoomTimeline = value => { timelineZoom = Math.max(.75, Math.min(4, value)); renderTimeline(); };
  $('timeline-zoom-in')?.addEventListener('click', () => zoomTimeline(timelineZoom * 1.25));
  $('timeline-zoom-out')?.addEventListener('click', () => zoomTimeline(timelineZoom / 1.25));
  $('timeline-zoom-fit')?.addEventListener('click', () => zoomTimeline(1));
  function selectionDraft() { return {preset:'landscape',clips:data.selected_clips.map(x=>({run_id:x.run_id,start_ms:0,end_ms:x.duration_ms,gain:1})),subtitles:[],audio_tracks:[]}; }
  function validate() {
    if(!draft.clips.length || draft.clips.length>30)throw Error('请选择 1 至 30 个镜头。');
    draft.clips.forEach((c,i)=>{const source=data.selected_clips.find(x=>x.run_id===c.run_id)||data.local_clips.find(x=>x.run_id===c.run_id);if(!Number.isInteger(c.start_ms)||!Number.isInteger(c.end_ms)||c.start_ms<0||c.end_ms-c.start_ms<200||(source&&c.end_ms>source.duration_ms)||!Number.isFinite(c.gain)||c.gain<0||c.gain>2)throw Error(`镜头 ${i+1} 的裁切或增益无效；至少保留 0.2 秒，裁切不能超出素材。`);});
    if(total()>600000)throw Error('成片总时长不能超过 600 秒。');
    if(draft.subtitles.length>100||draft.subtitles.some(s=>!s.text.trim()||s.text.length>200||s.start_ms<0||s.end_ms<=s.start_ms||s.end_ms>total()))throw Error('请核对字幕：正文不能为空，时间范围必须在成片内。');
    if(draft.audio_tracks.length>4||draft.audio_tracks.some(a=>!a.asset_id||!Number.isFinite(a.offset_ms)||a.offset_ms<0||a.offset_ms>=total()||!Number.isFinite(a.gain)||a.gain<0||a.gain>2))throw Error('请核对音轨：进入时间必须在成片内，增益为 0 至 2。');
  }
  function renderExports() {
    $('exports').replaceChildren();
    const statuses={queued:'排队等待',running:'正在渲染',succeeded:'渲染成功',failed:'渲染失败',unknown:'结果未知'};
    const successful=(data.exports||[]).filter(x=>x.status==='succeeded');
    if(!successful.some(x=>x.id===previewExport))previewExport=successful[0]?.id||null;
    const current=successful.find(x=>x.id===previewExport);
    const preview=$('export-preview');if(preview){preview.replaceChildren();if(current){const path=`/exports/${encodeURIComponent(current.id)}`,media=safeMedia(current.media_url||base+path+'/media');preview.append(el('p',`正在预览：时间线 V${current.timeline_version??current.version??'?'} · ${current.id.slice(0,8)}`,'status'));if(media){const video=el('video');video.controls=true;video.preload='metadata';video.src=media;video.setAttribute('aria-label','导出成片预览');preview.append(video);}const link=el('a','下载当前成片');link.href=safeMedia(current.download_url)||base+path+'/download';link.download='';preview.append(link);}else preview.append(el('p','保存时间线并导出后，在这里预览成片。','empty'));}
    (data.exports||[]).forEach(record=>{
      const row=el('article',undefined,'export-item'),head=el('h3',`时间线 V${record.timeline_version??record.version??'?'} · ${statuses[record.status]||record.status}`);row.append(head);
      const identity=el('details'),identityText=el('small',record.id);identity.append(el('summary','任务编号'),identityText);row.append(identity);
      if(['queued','running'].includes(record.status))row.append(el('p',record.status==='queued'?'已排队，等待独立渲染进程。':'独立渲染进程正在处理。','hint'));
      if(record.error)row.append(el('p',typeof record.error==='string'?record.error:JSON.stringify(record.error),'hint'));
      if(record.status==='unknown')row.append(el('p','结果未知，请核对已有文件；不会自动重新渲染。','hint'));
      const path=`/exports/${encodeURIComponent(record.id)}`;
      if(['running','queued'].includes(record.status))row.append(button('标记结果未知',()=>work(async()=>{await api(path+'/abandon',{});await load(false);})));
      if(record.status==='succeeded'){
        const choose=button(record.id===previewExport?'正在预览':'预览此版本',()=>{previewExport=record.id;renderExports();$('export-preview')?.scrollIntoView({block:'start'});});choose.setAttribute('aria-pressed',String(record.id===previewExport));row.append(choose);
        const accepted=record.acceptance||record.accepted_at||record.accepted;
        row.append(el('p',accepted?'已人工验收':'未人工验收 · 请播放检查画面、声音与字幕。','status'));
        if(!accepted){const label=el('label',`验收时间线 V${record.timeline_version??record.version??'?'} · ${record.id.slice(0,8)}`),text=el('textarea');text.rows=2;text.maxLength=2000;label.append(text);row.append(label,button('记录人工验收',()=>work(async()=>{if(previewExport!==record.id)throw Error('请先预览此版本，再记录对应成片的人工验收。');await api(path+'/accept',{comment:text.value.trim()});await load(false);})));}
      }
      $('exports').append(row);
    });
    if(!data.exports?.length)$('exports').append(el('p','还没有导出记录。','empty'));
  }
  async function load(replaceDraft=true) {
    const includeBatch=batch && (replaceDraft || !data);
    let result, batchUnavailable=false;
    try { result=await api(includeBatch ? '?batch='+encodeURIComponent(batch) : ''); }
    catch(error) {
      if(!includeBatch||![404,409].includes(error.status))throw error;
      result=await api();
      batchUnavailable=true;
    }
    if(!replaceDraft && data && result.timeline?.version !== data.timeline?.version) {
      blocked=true;
      showError(Error('时间线已在其他页面更新。当前编辑内容仍保留，请点击“重新读取”核对新版本后再保存或导出。'));
    }
    data={...result,rough_cut:includeBatch?result.rough_cut:data?.rough_cut,audio:result.audio||[],selected_clips:result.selected_clips||[],local_clips:result.local_clips||[],versions:result.versions||[],exports:result.exports||[]};
    loadedBoard=board;
    $('source-state').textContent=!data.source_current?'上游来源已变化 · 请返回分镜重新确认。':!data.confirmed?'分镜尚未确认 · 请先完成确认。':`分镜 V${data.source_version} · 已确认`;
    $('message').textContent=data.source_current&&data.confirmed?'选用分镜视频或加入本地素材。先整理节奏与声音，再保存并导出。':'当前来源不能用于新导出；已有记录仍可回看。';
    if(batchUnavailable)$('message').textContent='批次粗剪不可用，请返回分镜核对选片。这里已读取时间线和历史。';
    if(replaceDraft){blocked=false;historical=false;draft=data.timeline?copy(data.timeline.content):copy(data.rough_cut||selectionDraft());saved=data.timeline?JSON.stringify(draft):'';$('history').value='latest';renderDraft();}
    if(includeBatch&&data.rough_cut&&!data.timeline)$('message').textContent=roughNotice();
    const choice=$('history').value;$('history').replaceChildren();const latest=el('option','最新时间线');latest.value='latest';$('history').append(latest);
    data.versions.forEach(version=>{const option=el('option',`V${version.version} · 分镜 V${version.source_version}`);option.value=String(version.version);$('history').append(option);});$('history').value=choice||'latest';
    renderExports();availability();
  }
  async function submitPending() {
    if(!pending)return;
    let result;
    try { result=await api('/exports',pending); }
    catch(error) {
      if([400,404,409,413,422].includes(error.status)){localStorage.removeItem(pendingKey);pending=null;}
      throw error;
    }
    localStorage.removeItem(pendingKey);pending=null;
    await load(false);
    $('message').textContent=`导出 ${result.id || ''} 已提交。等待独立渲染进程处理。`;
  }
  $('save').addEventListener('click',()=>work(async()=>{validate();const result=await api('/timeline',{expected_version:data.timeline?.version||0,source_version:data.source_version,content:copy(draft)});data.timeline=result;saved=JSON.stringify(draft);await load(false);$('message').textContent=`时间线 V${result.version} 已保存，可以提交成片导出。`;}));
  $('export').addEventListener('click',()=>work(async()=>{validate();if(dirty()||!data.timeline||historical||!writable())throw Error('请先保存当前且适用的时间线。');pending={expected_version:data.timeline.version,idempotency_key:crypto.randomUUID()};localStorage.setItem(pendingKey,JSON.stringify(pending));await submitPending();}));
  $('retry-export').addEventListener('click',()=>work(submitPending));
  $('refresh').addEventListener('click',()=>{if(dirty()&&!confirm('重新读取会替换尚未保存的编辑。继续吗？'))return;work(()=>load());});
  $('preset').addEventListener('change',()=>{draft.preset=$('preset').value;changed();});
  $('add-subtitle').addEventListener('click',()=>{draft.subtitles.push({start_ms:0,end_ms:Math.min(total(),2000),text:''});renderDraft();});
  $('add-audio').addEventListener('click',()=>{draft.audio_tracks.push({asset_id:data.audio[0].id,offset_ms:0,gain:1,loop:false});renderDraft();});
  $('new-from-selection').addEventListener('click',()=>{if(dirty()&&!confirm('将替换尚未保存的编辑。继续吗？'))return;historical=false;draft=selectionDraft();saved=data.timeline?JSON.stringify(data.timeline.content):'';$('history').value='latest';$('history-state').textContent='已从当前选片重新建立，请保存新版本。';renderDraft();});
  $('new-from-batch').addEventListener('click',()=>{
    if (dirty() && !confirm('应用批次粗剪会替换尚未保存的编辑。继续吗？')) return;
    work(async()=>{
      let fresh;
      try { fresh=await api('?batch='+encodeURIComponent(batch)); }
      catch(error) {
        if(![404,409].includes(error.status))throw error;
        data.rough_cut=null;
        $('message').textContent='批次选片已变化，请返回分镜核对。当前时间线仍可编辑。';
        return;
      }
      if(fresh.timeline?.version!==data.timeline?.version)throw Object.assign(Error('时间线已更新，请重新读取。'),{status:409});
      draft=copy(fresh.rough_cut);
      data.selected_clips=fresh.selected_clips;
      data.rough_cut=fresh.rough_cut;
      renderDraft();
      $('message').textContent=roughNotice();
    });
  });
  $('history').addEventListener('change',()=>{
    const version=$('history').value;
    if(dirty()&&!confirm('查看版本会替换尚未保存的编辑。继续吗？')){$('history').value='latest';return;}
    work(async()=>{if(version==='latest'){historical=false;draft=data.timeline?copy(data.timeline.content):copy(data.rough_cut||selectionDraft());saved=data.timeline?JSON.stringify(draft):'';}
      else{let timeline=data.versions.find(v=>String(v.version)===version);if(!timeline?.content)timeline=await api('/timeline?version='+encodeURIComponent(version));historical=true;draft=copy(timeline.content);saved=JSON.stringify(draft);}
      $('history-state').textContent=historical?'历史版本只读。选择最新时间线继续编辑。':'每次保存都会保留独立版本。';renderDraft();});
  });
  $('upload-form').addEventListener('submit',event=>{event.preventDefault();work(async()=>{const file=$('audio-file').files[0];if(!file||!/\.wav$/i.test(file.name)||file.size>20*1024*1024)throw Error('请选择不超过 20 MiB 的 WAV 文件。');const asset=await api('/audio',undefined,{method:'POST',headers:{'Content-Type':'audio/wav','X-Filename':encodeURIComponent(file.name)},body:file});data.audio.push(asset);$('audio-file').value='';renderDraft();$('message').textContent='音频已上传。点击“添加音轨”将它放入时间线。';});});
  async function submitLocal() {
    const attempt=localPending;
    if(!attempt)return;
    let asset;
    try {
      asset=await api('/local-clips',undefined,{method:'POST',headers:{'Content-Type':attempt.mime,'X-Filename':encodeURIComponent(attempt.file.name),'X-Expected-Version':String(attempt.version),'X-Idempotency-Key':attempt.key},body:attempt.file});
      if(!asset.id||!asset.run_id||!Number.isInteger(asset.duration_ms))throw Error('上传结果尚未确认，请用原文件恢复上传。');
    } catch(error) {if([400,404,409,413,422].includes(error.status))localPending=null;throw error;}
    data.local_clips=data.local_clips.filter(x=>x.id!==asset.id);data.local_clips.push(asset);
    localPending=null;$('local-video-file').value='';renderDraft();
    $('message').textContent='本地视频已保存。请先预览，再明确加入时间线。';
  }
  $('local-upload-form').addEventListener('submit',event=>{event.preventDefault();work(async()=>{
    if(!writable())throw Error('请重新读取当前已确认分镜后上传。');
    const file=$('local-video-file').files[0];
    if(!file||!file.size||! /\.(mp4|webm)$/i.test(file.name)||file.size>256*1024*1024)throw Error('请选择不超过 256 MiB 的 MP4 或 WebM 文件。');
    localPending={file,version:data.source_version,key:crypto.randomUUID(),mime:/\.webm$/i.test(file.name)?'video/webm':'video/mp4'};
    await submitLocal();
  });});
  $('retry-local').addEventListener('click',()=>work(submitLocal));
  window.addEventListener('beforeunload',event=>{if(dirty()||localPending){event.preventDefault();event.returnValue='';}});
  window.FramePilotWorkspace = {
    getContext(){return {stage:'editing',project_id:project,storyboard_id:loadedBoard,workspace_dirty:dirty(),project_label:'后期项目',version_label:data?.timeline?'时间线 V'+data.timeline.version:'尚无时间线',save_label:dirty()?'有未保存修改':'已保存',context_label:data?.timeline?'时间线 V'+data.timeline.version:'后期制作'};},
    async refresh(){if(dirty())throw Error('时间线有未保存修改，请先处理后重新读取。');await load();}
  };
  function emitStudioContext(){const detail=window.FramePilotWorkspace?.getContext?.();window.dispatchEvent(detail?new CustomEvent('framepilot:studio-context',{detail}):new Event('framepilot:studio-context'));}
  async function recordProjectVisit(){
    let label='';
    try{const response=await fetch('/api/projects/'+encodeURIComponent(project),{headers:{Accept:'application/json'}});if(response.ok){const value=await response.json();const raw=String(value?.state?.card?.plot?.text||'').replace(/\s+/g,' ').trim();const fallback=String(value?.state?.draft||value?.state?.original_story||'').replace(/\s+/g,' ').trim();label=(/^(未说明|尚未确定|未知|暂无)?$/.test(raw)?fallback:raw).slice(0,26);}}catch{}
    window.dispatchEvent(new CustomEvent('framepilot:project-loaded',{detail:{stage:'editing',project_id:project,storyboard_id:board,project_label:label}}));
  }
  // 只有项目、没有分镜时：读取该项目已有的分镜方案，让用户选择或回到创作板；不再停在“准备中”。
  async function offerBoardChoice(note){
    document.getElementById('board-picker')?.remove();
    $('source-state').textContent='尚未选择分镜方案';
    $('identity').textContent=`项目 ${project} / 未选择分镜`;
    $('message').textContent=note||'项目已载入，请选择一个分镜方案进入剪辑。';
    const picker=el('section',undefined,'board-picker');
    picker.id='board-picker';
    picker.append(el('h2','选择一个分镜方案'));
    picker.append(el('p','剪辑作用于某一个已保存的分镜版本；未确认的方案仍可进入但只读，需先在创作板确认。','hint'));
    const list=el('div',undefined,'board-picker-list');
    const back=el('a','回到创作板','secondary');
    back.href='/storyboard?project='+encodeURIComponent(project);
    picker.append(list,back);
    $('message').after(picker);
    try{
      const response=await fetch('/api/production/projects/'+encodeURIComponent(project)+'/storyboards',{headers:{Accept:'application/json'}});
      const boards=await response.json();
      if(!response.ok){const error=Error(typeof boards.detail==='string'?boards.detail:'无法读取分镜方案');error.status=response.status;throw error;}
      if(!boards.length){
        list.append(el('p','这个项目还没有分镜方案。先去创作板生成并确认分镜，再回来剪辑。','empty'));
        return;
      }
      for(const boardItem of boards){
        const title=boardItem.content?.title||'未命名分镜';
        const effective=!!boardItem.confirmation_effective;
        const state=effective?'已确认':boardItem.confirmed?'上游已更新 · 需重新确认':boardItem.source_current===false?'上游剧本已更新':'待确认';
        const link=el('a',`${title} · V${boardItem.version} · ${state}`,'board-option');
        link.href='/editing?project='+encodeURIComponent(project)+'&board='+encodeURIComponent(boardItem.id);
        list.append(link);
      }
    }catch(error){
      const text=error.status===404
        ?'项目不存在或没有权限读取，无法列出分镜方案。请打开正确的项目。'
        :'无法读取分镜方案：'+error.message+'。可以返回创作板检查项目状态。';
      list.append(el('p',text,'hint'));
    }
  }
  function initialLoadFailure(error){
    if(error.status===404){
      $('source-state').textContent='分镜不存在或已删除';
      offerBoardChoice('没有找到这个分镜方案，可能已被删除，请重新选择方案或回到创作板。');
    }else if(error.status===403||error.status===401){
      $('message').textContent='没有权限读取这个分镜方案。请回到创作板确认项目归属。';
      $('source-state').textContent='无权读取';
    }else{
      $('message').textContent='暂时无法读取剪辑数据：'+(error.message||'网络异常')+'。可以点击“重新读取”重试。';
      $('source-state').textContent='读取失败';
    }
  }
  availability();renderTimeline();
  $('identity').textContent=project&&board?`项目 ${project} / 分镜 ${board}`:'缺少项目或分镜编号';
  if(project&&board){$('back').href=`/storyboard?project=${encodeURIComponent(project)}&board=${encodeURIComponent(board)}`;try{const stored=JSON.parse(localStorage.getItem(pendingKey)||'null');if(stored&&Number.isInteger(stored.expected_version)&&typeof stored.idempotency_key==='string')pending=stored;}catch{showError(Error('无法读取上一次导出请求；请检查浏览器本地存储。'));}$('message').textContent='正在读取剪辑数据…';work(async()=>{try{await load();await recordProjectVisit();}catch(error){initialLoadFailure(error);throw error;}});}
  else if(project){$('refresh').disabled=true;$('back').href='/storyboard?project='+encodeURIComponent(project);offerBoardChoice();}
  else{showError(Error('请从分镜工作台进入后期，或在地址中提供 project 和 board。'));$('refresh').disabled=true;}
})();
