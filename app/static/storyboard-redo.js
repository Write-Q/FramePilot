'use strict';

window.StoryboardRedo = (() => {
  const roles = {scene: '场景参考图', wardrobe: '服装参考图', character: '人物参考图'};
  const action = (text, handler) => {
    const button = node('button', text, 'secondary');
    button.type = 'button';
    button.onclick = handler;
    return button;
  };

  function panel(host, options) {
    const {isCurrent, editable, endpoint, board, key} = options;
    let ticket = 0;
    function recover() {
      const pending = readMemory(key);
      if (!pending) return;
      host.replaceChildren(node('p', '上次重做请求尚未确认。核对时沿用同一个请求。', 'hint'),
        action('核对上次重做请求', () => send(pending)));
    }
    function send(payload) {
      if (!isCurrent() || working || !editable()) return;
      return busy(async () => {
        memory(key, payload);
        try { await api(endpoint, payload); }
        catch (error) {
          if (error.status >= 400 && error.status < 500) memory(key, null);
          if (isCurrent()) recover();
          throw error;
        }
        memory(key, null);
        if (isCurrent()) {
          await StoryboardVideo.refresh();
          notice('单镜重做已排队。视频成功后将自动排队复审相邻衔接。');
        }
      });
    }

    async function open(report, finding, candidate) {
      if (!isCurrent() || working || !editable()) return;
      if (readMemory(key)) { recover(); return; }
      const attempt = ++ticket;
      const status = node('p', '正在读取本版已选参考图…', 'hint');
      status.setAttribute('role', 'status');
      host.replaceChildren(status);
      let images;
      try {
        const {runs} = await api(endpoint.replace(/video-runs$/, 'media-runs') + '?version=' + board);
        images = runs.filter(run => run.selected && run.applicable && run.status === 'succeeded' && run.media_url);
      } catch (error) {
        if (isCurrent() && attempt === ticket) status.textContent = '读取参考图失败：' + error.message;
        return;
      }
      if (!isCurrent() || attempt !== ticket) return;
      const form = node('form', undefined, 'video-inspection-form');
      form.append(node('h4', `带参考重做 ${candidate.shot_key}`),
        node('p', `观察：${finding.observed}。修正目标：${finding.expected}。`));
      const shots = draft?.shots || [];
      const position = shots.findIndex(shot => shot.key === candidate.shot_key);
      for (const [adjacent, field, title] of [[shots[position - 1], 'state_end', '前镜结束'],
        [position >= 0 && shots[position + 1], 'state_start', '后镜开始']]) {
        if (adjacent) form.append(node('p', `${title} ${adjacent.key} · ${adjacent[field] || '分镜未填写状态'}`, 'hint'));
      }
      const refs = {};
      for (const [role, title] of Object.entries(roles)) {
        const label = node('label', title), select = node('select');
        const empty = node('option', '选择一张已选静态帧');
        empty.value = '';
        select.append(empty);
        for (const image of images) {
          const option = node('option', `${image.shot_key} · ${image.frame_role} · ${image.id.slice(0, 8)}`);
          option.value = image.id;
          select.append(option);
        }
        const preview = node('img');
        preview.width = 120;
        preview.alt = `${title}预览`;
        preview.hidden = true;
        select.onchange = () => {
          const image = images.find(item => item.id === select.value);
          const url = image && new URL(image.media_url, location.origin);
          preview.hidden = !url || url.origin !== location.origin;
          if (!preview.hidden) preview.src = url.href;
          else preview.removeAttribute('src');
        };
        label.append(select);
        refs[role] = select;
        form.append(label, preview);
      }
      const first = node('input');
      first.type = 'checkbox'; first.checked = true;
      const opening = node('label', '将本镜已选首帧也作为起幅参考', 'check'); opening.prepend(first);
      const direction = node('textarea'); direction.maxLength = 1000;
      const correction = node('label', '补充修正要求（可选）'); correction.append(direction);
      const consent = node('input'); consent.type = 'checkbox'; consent.required = true;
      const cost = node('label', '确认提交生成及适用的相邻复审，可能产生费用', 'check'); cost.prepend(consent);
      const submit = node('button', '提交带参考重做'); submit.type = 'submit';
      form.append(opening, correction, cost, status, submit);
      status.textContent = images.length ? '前镜结束与后镜开始的状态会写入修正提示。请选择要用的参考图。' : '请先在图片素材页选用可复用的静态帧。';
      submit.disabled = !images.length;
      form.onsubmit = event => {
        event.preventDefault();
        if (!isCurrent() || working || !editable()) return;
        const references = Object.fromEntries(Object.entries(refs).filter(([, input]) => input.value)
          .map(([role, input]) => [role, input.value]));
        const [profile_id, version] = $('video-profile').value.split(':');
        if (!Object.keys(references).length || !profile_id || !version) {
          status.textContent = '请选择至少一张参考图，并在上方选择视频模型。';
          return;
        }
        send({expected_version: board, shot_key: candidate.shot_key, profile: {profile_id, version: Number(version)},
          idempotency_key: crypto.randomUUID(), redo: {review_id: report.id, original_run_id: candidate.id,
            check: finding.check, references, use_first_frame: first.checked, direction: direction.value.trim()}});
      };
      host.replaceChildren(form);
      form.scrollIntoView({block: 'nearest'});
    }
    recover();
    return open;
  }

  return {panel, action};
})();
