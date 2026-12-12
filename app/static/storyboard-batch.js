'use strict';

window.StoryboardBatch = (() => {
  const panel = $('video-batch');
  const scene = $('video-batch-scene'), shots = $('video-batch-shots'), submit = $('video-batch-submit');
  const status = $('video-batch-status'), runs = $('video-batch-runs'), consent = $('video-batch-confirm');
  const labels = {queued:'排队中', submitting:'正在提交', submitted:'生成中', polling:'正在查询',
    succeeded:'已生成', failed:'失败', unknown:'结果未知', cancelled:'已取消'};
  let scope = '', groups = [], loading = false, refreshRequested = false;
  const context = () => current ? `${project?.id}:${current.id}:${current.version}` : '';
  const storageKey = () => `framepilot:video-batch:${scope}`;
  const path = () => boardUrl() + '/video-batches';
  const editable = () => !!current?.confirmed && !dirty && !readonly();
  const selectedKeys = () => [...shots.querySelectorAll('input:checked')].map(item => item.value);
  const show = text => { status.textContent = text; };

  function action(text, handler) {
    const button = node('button', text, 'secondary');
    button.type = 'button'; button.onclick = handler;
    return button;
  }

  function renderShots() {
    shots.replaceChildren();
    for (const shot of (draft?.shots || []).filter(item => item.scene_key === scene.value)) {
      const input = node('input'); input.type = 'checkbox'; input.value = shot.key; input.checked = true;
      const label = node('label', undefined, 'check');
      label.append(input, document.createTextNode(` ${shot.key}${shot.purpose ? ' · ' + shot.purpose : ''}`));
      shots.append(label);
    }
    consent.checked = false;
  }

  function renderRuns() {
    runs.replaceChildren();
    if (!groups.length) runs.append(node('p', '本分镜版本暂无批次。', 'hint'));
    for (const group of groups) {
      const section = node('section', undefined, 'video-inspection-report');
      const done = group.shots.filter(shot => shot.status === 'succeeded').length;
      const picked = group.shots.filter(shot => shot.selected_run_id).length;
      const title = draft?.scenes?.find(item => item.key === group.scene_key)?.title || group.scene_key;
      section.append(node('h4', `${title} · 批次 ${group.id.slice(0, 8)}`),
        node('p', `已生成 ${done}/${group.shots.length} · 已选片 ${picked}/${group.shots.length}`));
      for (const shot of group.shots) {
        const row = node('div', undefined, 'row');
        row.append(node('span', `${shot.shot_key} · ${labels[shot.status] || shot.status} · 第 ${shot.attempt} 次${shot.selected ? ' · 已选用' : ''}`));
        if (shot.error) row.append(node('span', shot.error, 'hint'));
        if (shot.media_url) {
          const link = node('a', '预览');
          link.href = shot.media_url; link.target = '_blank'; link.rel = 'noopener'; row.append(link);
          if (group.applicable && !shot.selected) row.append(action('选用 ' + shot.shot_key, () => perform({
            path: boardUrl() + '/video-runs/' + encodeURIComponent(shot.id) + '/select',
            body: {expected_version: current.version}, kind: 'select'
          })));
        }
        if (group.applicable && shot.status === 'failed') row.append(action('重跑 ' + shot.shot_key, () => {
          if (confirm(`只重跑 ${shot.shot_key}，本次可能产生费用。继续吗？`)) perform({
            path: path() + '/' + encodeURIComponent(group.id) + '/' + encodeURIComponent(shot.id) + '/retry',
            body: {idempotency_key: crypto.randomUUID()}, kind: 'retry'
          });
        }));
        section.append(row);
      }
      if (group.rough_ready) {
        const url = new URL('/editing', location.origin);
        url.search = new URLSearchParams({project: project.id, board: current.id, batch: group.id});
        const link = node('a', '铺到粗剪时间线'); link.href = url.href;
        section.append(link);
      }
      runs.append(section);
    }
  }

  async function refresh() {
    if (!scope || working) return;
    if (loading) { refreshRequested = true; return; }
    const original = scope;
    loading = true;
    try {
      const result = await api(path() + '?version=' + current.version);
      if (original !== scope) return;
      const next = result.batches || [];
      if (!runs.childElementCount || JSON.stringify(groups) !== JSON.stringify(next)) {
        groups = next;
        renderRuns();
      }
    } catch (error) {
      if (original === scope) show('读取批次失败：' + error.message);
    } finally {
      loading = false; availability();
      if (refreshRequested) { refreshRequested = false; void refresh(); }
    }
  }

  function availability() {
    if (scope !== context()) {
      scope = context(); groups = []; runs.replaceChildren(); show('');
      scene.replaceChildren();
      for (const item of draft?.scenes || []) {
        const option = node('option', item.title || item.key); option.value = item.key; scene.append(option);
      }
      const currentScene = draft?.shots?.[selected]?.scene_key;
      if ([...scene.options].some(option => option.value === currentScene)) scene.value = currentScene;
      renderShots();
      if (panel.open) void refresh();
    }
    const pending = scope && readMemory(storageKey());
    $('video-batch-recover').hidden = !pending;
    $('video-batch-recover').disabled = working || !editable();
    submit.disabled = working || !editable() || !!pending || !consent.checked || !selectedKeys().length;
    for (const button of runs.querySelectorAll('button')) button.disabled = working || !editable() || !!pending;
  }

  async function perform(intent, recovering = false) {
    if (!editable() || working || (!recovering && readMemory(storageKey()))) return;
    const key = storageKey(), original = scope;
    const persisted = intent.kind !== 'select';
    if (persisted) memory(key, intent);
    await busy(async () => {
      try {
        await api(intent.path, intent.body);
        if (persisted) memory(key, null);
        if (scope === original) {
          if (intent.kind === 'select') await window.StoryboardVideo?.refresh();
          show(intent.kind === 'select' ? '已确认选片。' : '任务已排队。');
        }
      } catch (error) {
        if (persisted && error.status >= 400 && error.status < 500) memory(key, null);
        if (scope === original) show(error.message);
      }
    });
    if (scope === original) { consent.checked = false; availability(); await refresh(); }
  }

  $('video-batch-form').onsubmit = event => {
    event.preventDefault();
    if (submit.disabled) return;
    const [profile_id, version] = $('video-profile').value.split(':');
    if (!profile_id || !version) { show('请先在视频模型栏选择配置。'); return; }
    const keys = selectedKeys();
    if (keys.length > 30) { show('每批最多 30 镜，请取消部分勾选。'); return; }
    perform({path: path(), kind: 'batch', body: {expected_version: current.version, scene_key: scene.value,
      shot_keys: keys, profile: {profile_id, version: Number(version)}, idempotency_key: crypto.randomUUID()}});
  };
  scene.onchange = () => { renderShots(); availability(); };
  shots.onchange = () => { consent.checked = false; availability(); };
  consent.onchange = availability;
  $('video-batch-refresh').onclick = refresh;
  $('video-batch-recover').onclick = () => { const pending = readMemory(storageKey()); if (pending) perform(pending, true); };
  panel.ontoggle = () => { if (panel.open) { availability(); void refresh(); } };
  setInterval(() => {
    if (panel.open && !document.hidden && panel.getClientRects().length && groups.some(group =>
      group.shots.some(shot => ['queued','submitting','submitted','polling'].includes(shot.status)))) void refresh();
  }, 4000);
  return {availability};
})();
