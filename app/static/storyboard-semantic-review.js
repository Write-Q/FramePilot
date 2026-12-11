'use strict';

window.StoryboardSemanticReview = (() => {
  let update = null;
  const labels = {queued: '等待处理', running: '审核中', succeeded: '已有审核建议',
    failed: '审核失败', unknown: '审核结果未知'};
  const verdicts = {pass: '符合', deviation: '有偏差', insufficient_evidence: '证据不足'};
  const checks = {action: '动作', identity: '人物', prop: '道具', state: '起止状态', space: '空间连续性'};

  function videoFor(id) {
    return [...$('video-runs').children].find(item => item.dataset.videoRunId === id)?.querySelector('video');
  }

  function render(host, runs, active, editable) {
    if (!host) return;
    const details = node('details', undefined, 'video-inspection');
    const form = node('form', undefined, 'video-inspection-form');
    const status = node('p', '', 'hint');status.setAttribute('role', 'status');
    const reports = node('div');
    const submit = node('button', '提交 AI 审核');submit.type = 'submit';
    const refresh = node('button', '刷新 AI 审核记录', 'secondary');refresh.type = 'button';
    const inputs = node('div', undefined, 'pair');
    const first = node('select'), second = node('select');
    const shots = new Map((draft?.shots || []).map((shot, index) => [shot.key, index]));
    const candidates = runs.filter(run => run.status === 'succeeded' && run.applicable && run.version === current.version);
    const byId = new Map(runs.map(run => [run.id, run]));
    const endpoint = boardUrl() + '/semantic-reviews';
    const key = `framepilot:semantic-review:${project.id}:${current.id}:${current.version}`;
    let pending = readMemory(key), configured = false, loading = false;
    const isCurrent = () => details.isConnected && active();
    const redoHost = node('div');
    const redo = window.StoryboardRedo?.panel(redoHost, {isCurrent, editable, board: current.version,
      endpoint: boardUrl() + '/video-runs', key: key + ':redo'});

    function option(label, value) {
      const element = node('option', label);element.value = value;return element;
    }
    function candidateOption(run) {
      return option(`${run.shot_key} · ${run.selected ? '已选用 · ' : ''}${run.id.slice(0, 8)}`, run.id);
    }
    function field(label, fieldInput) {
      const wrapper = node('label', label);wrapper.append(fieldInput);return wrapper;
    }
    function updateSecond() {
      const index = shots.get(byId.get(first.value)?.shot_key);
      const previous = pending?.run_ids[1] || second.value;
      second.replaceChildren(option('仅审核本镜', ''), ...candidates.filter(run => shots.get(run.shot_key) === index + 1).map(candidateOption));
      if ([...second.options].some(entry => entry.value === previous)) second.value = previous;
    }
    function refreshAvailability() {
      const locked = working || loading || !editable();
      first.disabled = second.disabled = locked || !!pending;
      submit.disabled = locked || !configured || (!pending && !first.value);
      refresh.disabled = working || loading;
      submit.textContent = pending ? '核对上次 AI 审核请求' : '提交 AI 审核';
      for (const action of reports.querySelectorAll('[data-redo]')) action.disabled = locked;
    }
    function renderReports(items) {
      reports.replaceChildren();
      for (const report of items) {
        const card = node('section', undefined, 'video-inspection-report');
        card.append(node('h4', `${report.shot_keys.join(' → ')} · V${report.version} · ${labels[report.status]}`));
        if (!report.applicable) card.append(node('p', '历史分镜审核', 'hint'));
        if (report.error) card.append(node('p', report.error));
        for (const item of report.findings) {
          const evidence = node('div');
          evidence.append(node('p', `${checks[item.check]} · ${verdicts[item.verdict]} · ${item.observed}`),
            node('p', `分镜预期：${item.expected}`, 'hint'));
          for (const span of item.evidence) {
            const label = `${byId.get(span.run_id)?.shot_key || span.run_id} ${(span.start_ms / 1000).toFixed(3)} 秒`;
            const player = videoFor(span.run_id);
            if (!player) { evidence.append(node('span', label));continue; }
            const jump = node('button', `定位 ${label}`, 'secondary');jump.type = 'button';
            if (span.end_ms > span.start_ms) jump.title = `至 ${(span.end_ms / 1000).toFixed(3)} 秒`;
            jump.onclick = () => {
              if (!isCurrent()) return;
              player.currentTime = span.start_ms / 1000;
              player.scrollIntoView({block: 'nearest'});
            };
            evidence.append(jump);
          }
          if (redo && report.applicable && report.status === 'succeeded' && item.verdict === 'deviation') {
            for (const id of report.run_ids) {
              const candidate = byId.get(id);
              if (!candidate?.applicable || candidate.status !== 'succeeded') continue;
              const action = StoryboardRedo.action(`带参考重做 ${candidate.shot_key}`, () => redo(report, item, candidate));
              action.dataset.redo = 'true';
              evidence.append(action);
            }
          }
          card.append(evidence);
        }
        reports.append(card);
      }
    }
    async function load() {
      if (!isCurrent() || loading) return;
      loading = true;refreshAvailability();
      try {
        const data = await api(endpoint);
        if (!isCurrent()) return;
        configured = data.configured === true;
        renderReports(data.reviews || []);
        status.textContent = pending ? '上次请求尚未确认，请核对原请求。' : configured
          ? '提交会将所选视频或证据帧交给方舟审核，可能产生费用。结论由你复核。'
          : '本机尚未配置方舟视频审核模型。';
      } catch (error) {
        if (isCurrent()) status.textContent = '读取 AI 审核记录失败：' + error.message;
      } finally {
        loading = false;refreshAvailability();
      }
    }
    first.append(option('选择一个视频候选', ''), ...candidates.map(candidateOption));
    if (pending) first.value = pending.run_ids[0];
    first.onchange = () => { updateSecond();refreshAvailability(); };
    updateSecond();
    refresh.onclick = load;
    details.ontoggle = () => { if (details.open) load(); };
    form.onsubmit = async event => {
      event.preventDefault();
      if (!isCurrent() || submit.disabled) return;
      pending = pending || {kind: second.value ? 'adjacent' : 'single',
        run_ids: second.value ? [first.value, second.value] : [first.value], expected_version: current.version,
        idempotency_key: crypto.randomUUID()};
      memory(key, pending);
      loading = true;refreshAvailability();
      try {
        await api(endpoint, pending);
        pending = null;memory(key, null);
      } catch (error) {
        if (error.status >= 400 && error.status < 500) { pending = null;memory(key, null); }
        if (isCurrent()) status.textContent = error.message;
        return;
      } finally {
        loading = false;refreshAvailability();
      }
      await load();
    };
    inputs.append(field('前镜或单镜候选', first), field('下一镜候选', second));
    form.append(inputs, submit, refresh);
    details.append(node('summary', 'AI 视频审核'), status, form, redoHost, reports);
    host.replaceChildren(details);host.hidden = false;
    update = refreshAvailability;refreshAvailability();
  }

  function reset(host) {
    if (host) { host.replaceChildren();host.hidden = true; }
    update = null;
  }

  return {render, reset, availability: () => update?.()};
})();
