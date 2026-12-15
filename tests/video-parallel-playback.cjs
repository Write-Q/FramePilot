const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const [base, project, board] = process.argv.slice(2);
const url = `${base}/storyboard?project=${project}&board=${board}`;
const apiRunsUrl = `${base}/api/production/projects/${project}/storyboards/${board}/video-runs?version=1`;
const editingUrl = `${base}/api/production/projects/${project}/storyboards/${board}/editing`;
const evidenceDir = process.env.FRAMEPILOT_EVIDENCE_DIR || '.runtime/frameow-evidence';
fs.mkdirSync(evidenceDir, { recursive: true });
const shot = name => path.join(evidenceDir, name);

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.FRAMEPILOT_CHROME });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('framepilot:frameow:seen', '1'); } catch (e) {} });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let posts = 0;
    page.on('request', request => { if (request.method() === 'POST' && /\/video-runs\/[^/]+\/select$/.test(request.url())) posts++; });

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: '视频与检查', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('#video-runs .run-item').length === 4);
    await page.waitForFunction(() => document.querySelectorAll('#video-runs [data-video-action="select"]').length === 4);
    await page.waitForFunction(() => document.querySelectorAll('#sync-review-entry .sync-row').length === 2);
    const initial = (await (await page.request.get(apiRunsUrl)).json()).runs;
    assert.equal(initial.length, 4);
    assert.equal(initial.filter(run => run.selected).length, 0);
    const s1 = initial.filter(run => run.shot_key === 'shot-1').sort((a, b) => a.output.metadata.duration_ms - b.output.metadata.duration_ms);
    const s2 = initial.filter(run => run.shot_key === 'shot-2').sort((a, b) => a.output.metadata.duration_ms - b.output.metadata.duration_ms);
    assert.deepEqual(s1.map(run => run.output.metadata.duration_ms), [1000, 2000]);
    assert.deepEqual(s2.map(run => run.output.metadata.duration_ms), [3000, 4000]);
    const S1a = s1[0].id, S1b = s1[1].id, S2a = s2[0].id, S2b = s2[1].id;

    // 只延迟真实 GET 的交付时机（route.fetch 已取得快照），不伪造业务响应。
    let holdNextRead = false;
    let heldRelease = null;
    let failNextRead = false;
    const reads = [];
    await page.route(apiRunsUrl, async route => {
      if (failNextRead) {
        failNextRead = false;
        reads.push('503');
        return route.fulfill({ status: 503, json: { detail: '临时不可用' } });
      }
      const response = await route.fetch();
      const data = await response.json();
      reads.push(data.runs.filter(run => run.selected).map(run => run.shot_key).sort().join('+'));
      if (holdNextRead) {
        holdNextRead = false;
        await new Promise(resolve => { heldRelease = resolve; });
      }
      return route.fulfill({ response });
    });
    const waitHeld = async () => {
      for (let i = 0; i < 200 && !heldRelease; i++) await page.waitForTimeout(30);
      assert.ok(heldRelease, '延迟的整板 GET 应已在途');
    };
    const releaseHeld = async () => { const release = heldRelease; heldRelease = null; if (release) release(); };
    const btn = id => page.locator(`#video-runs .run-item[data-video-run-id="${id}"] [data-video-action="select"]`);
    const buttons = () => page.evaluate(() => [...document.querySelectorAll('#video-runs .run-item')].map(article => {
      const button = article.querySelector('[data-video-action="select"]');
      return { run: article.dataset.videoRunId, shot: article.dataset.videoShotKey, text: button?.textContent || '', disabled: button ? button.disabled : null, adoption: article.dataset.adoptionState || '' };
    }));
    const noteText = () => page.evaluate(() => document.querySelector('#video-adoption-note')?.textContent || '');
    const apiRuns = async () => (await page.request.get(apiRunsUrl)).json();
    const selectedIds = async () => (await apiRuns()).runs.filter(run => run.selected).map(run => run.id).sort();
    const assertEditing = async expected => {
      const response = await page.request.get(editingUrl);
      const data = await response.json();
      assert.equal(data.timeline, null, '采用不得自动生成或改写时间线');
      const clips = data.selected_clips || [];
      assert.equal(clips.length, 2, '剪辑应看到两镜各一条选片');
      const byShot = Object.fromEntries(clips.map(clip => [clip.shot_key, clip.run_id]));
      assert.deepEqual(byShot, expected, '剪辑选片按 run.id 与两镜采用结果一致');
      for (const clip of clips) assert.equal(clip.media_url, `/api/production/projects/${project}/storyboards/${board}/video-runs/${clip.run_id}/media`);
    };
    const waitReady = () => page.waitForFunction(() => {
      const state = window.StoryboardVideo.sync.state();
      return state && state.ready.a && state.ready.b && !state.failed.a && !state.failed.b;
    });
    const assertReopenedDialog = async (shotKey, expectedSelected, expectedOther) => {
      await page.locator(`#sync-review-entry .sync-row[data-sync-shot="${shotKey}"] [data-sync-open="${shotKey}"]`).click();
      await page.waitForSelector('#sync-review-dialog');
      await waitReady();
      const state = await page.evaluate(() => window.StoryboardVideo.sync.state());
      assert.equal(state.pair.a, expectedSelected, `${shotKey} 重开弹窗按 run.id 将当前采用排在 A`);
      assert.equal(state.pair.b, expectedOther, `${shotKey} 重开弹窗另一候选正确`);
      assert.equal(await page.locator('[data-sync-adopt="a"]').textContent(), '当前已采用');
      assert.equal(await page.locator('[data-sync-adopt="a"]').isDisabled(), true);
      await page.locator('.sync-close').click();
      await page.waitForFunction(() => !document.querySelector('#sync-review-dialog'));
    };

    // A. 第一镜回读延迟；第二镜先完成。放行旧回读后第二镜必须仍保持已选（不手动刷新）。
    holdNextRead = true;
    await btn(S1a).click();
    await waitHeld();
    assert.equal(posts, 1);
    let list = await buttons();
    assert.ok(list.filter(item => item.shot === 'shot-1').every(item => item.disabled === true && item.adoption === 'pending'));
    assert.ok(list.filter(item => item.shot === 'shot-2').every(item => item.disabled === false), '第一镜核对中，第二镜仍可操作');
    assert.equal(await page.evaluate(() => document.body.classList.contains('busy')), false, '列表选用不占用整页 busy');
    assert.match(await noteText(), /正在核对中/);
    await btn(S2a).click();
    await page.waitForFunction(([one, two]) => document.querySelector(`[data-video-run-id="${one}"] [data-video-action="select"]`)?.textContent === '已选用此视频' && document.querySelector(`[data-video-run-id="${two}"] [data-video-action="select"]`)?.textContent === '已选用此视频', [S1a, S2a], { timeout: 8000 });
    list = await buttons();
    assert.equal(list.find(item => item.run === S2a).adoption, '', '第二镜核对完成，待确认已清除');
    assert.equal(list.find(item => item.run === S1b).adoption, 'pending', '第一镜仍在等待其回读');
    assert.equal(list.find(item => item.run === S2b).disabled, false, '第二镜另一候选可选用');
    await releaseHeld();
    await page.waitForFunction(() => !document.querySelector('#video-runs [data-adoption-state="pending"]'), null, { timeout: 8000 });
    await page.waitForTimeout(450);
    list = await buttons();
    assert.equal(list.find(item => item.run === S2a).text, '已选用此视频', '第一镜的迟到回读不得覆盖第二镜的已选状态');
    assert.equal(list.find(item => item.run === S2a).disabled, true);
    assert.equal(list.find(item => item.run === S1a).text, '已选用此视频');
    assert.equal(list.find(item => item.run === S1b).text, '选用此视频');
    assert.equal(list.find(item => item.run === S1b).disabled, false);
    assert.equal(list.find(item => item.run === S2b).text, '选用此视频');
    assert.equal(list.find(item => item.run === S2b).disabled, false);
    assert.equal(posts, 2, '两次明确采用只发出两次 POST');
    assert.deepEqual(await selectedIds(), [S1a, S2a].sort());
    assert.equal((await apiRuns()).selections.length, 2);
    await assertEditing({ 'shot-1': S1a, 'shot-2': S2a });
    await page.locator(`#video-runs .run-item[data-video-run-id="${S2a}"]`).scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await page.screenshot({ path: shot('55-two-shots-selected.png') });
    await assertReopenedDialog('shot-1', S1a, S1b);
    await assertReopenedDialog('shot-2', S2a, S2b);

    // B. 交换顺序：第二镜回读延迟、第一镜先完成。放行旧回读后第一镜必须仍保持已选。
    holdNextRead = true;
    await btn(S2b).click();
    await waitHeld();
    assert.equal(posts, 3);
    list = await buttons();
    assert.ok(list.filter(item => item.shot === 'shot-2').every(item => item.disabled === true && item.adoption === 'pending'));
    assert.equal(list.find(item => item.run === S1b).disabled, false, '第二镜核对中，第一镜仍可操作');
    assert.equal(list.find(item => item.run === S1b).text, '选用此视频');
    await btn(S1b).click();
    await page.waitForFunction(id => document.querySelector(`[data-video-run-id="${id}"] [data-video-action="select"]`)?.textContent === '已选用此视频', S1b, { timeout: 8000 });
    list = await buttons();
    assert.equal(list.find(item => item.run === S2b).text, '已选用此视频');
    assert.equal(list.find(item => item.run === S2b).adoption, 'pending');
    await releaseHeld();
    await page.waitForFunction(() => !document.querySelector('#video-runs [data-adoption-state="pending"]'), null, { timeout: 8000 });
    await page.waitForTimeout(450);
    list = await buttons();
    assert.equal(list.find(item => item.run === S1b).text, '已选用此视频', '第二镜的迟到回读不得覆盖第一镜的已选状态');
    assert.equal(list.find(item => item.run === S1b).disabled, true);
    assert.equal(list.find(item => item.run === S2b).text, '已选用此视频');
    assert.equal(list.find(item => item.run === S2b).disabled, true);
    assert.equal(list.find(item => item.run === S1a).text, '选用此视频');
    assert.equal(list.find(item => item.run === S1a).disabled, false);
    assert.equal(list.find(item => item.run === S2a).text, '选用此视频');
    assert.equal(list.find(item => item.run === S2a).disabled, false);
    assert.equal(posts, 4, '交换顺序后仍只有两次新增 POST');
    assert.deepEqual(await selectedIds(), [S1b, S2b].sort());
    await assertEditing({ 'shot-1': S1b, 'shot-2': S2b });
    await assertReopenedDialog('shot-1', S1b, S1a);
    await assertReopenedDialog('shot-2', S2b, S2a);

    // C. 核对失败：只读恢复；另一镜保持已选且其另一候选仍可操作，不出现第二个 POST。
    failNextRead = true;
    await btn(S1a).click();
    await page.waitForFunction(() => document.querySelector('#video-adoption-note')?.textContent.includes('待核对'), null, { timeout: 8000 });
    assert.equal(posts, 5);
    list = await buttons();
    assert.ok(list.filter(item => item.shot === 'shot-1').every(item => item.disabled === true && item.adoption === 'unverified'));
    assert.equal(list.find(item => item.run === S2b).text, '已选用此视频');
    assert.equal(list.find(item => item.run === S2b).disabled, true);
    assert.equal(list.find(item => item.run === S2a).text, '选用此视频');
    assert.equal(list.find(item => item.run === S2a).disabled, false, '核对失败期间其他镜头仍保持独立可操作');
    assert.match(await noteText(), /刷新视频状态与记录/);
    await page.locator('#refresh-videos').click();
    await page.waitForFunction(id => document.querySelector(`[data-video-run-id="${id}"] [data-video-action="select"]`)?.textContent === '已选用此视频' && document.querySelector('#video-adoption-note')?.hidden === true, S1a, { timeout: 8000 });
    list = await buttons();
    assert.equal(list.find(item => item.run === S1a).text, '已选用此视频');
    assert.equal(list.find(item => item.run === S1b).text, '选用此视频');
    assert.equal(list.find(item => item.run === S1b).disabled, false);
    assert.equal(list.find(item => item.run === S2b).text, '已选用此视频');
    assert.equal(posts, 5, '只读刷新恢复不重发 POST');
    assert.deepEqual(await selectedIds(), [S1a, S2b].sort());
    await assertEditing({ 'shot-1': S1a, 'shot-2': S2b });
    await assertReopenedDialog('shot-1', S1a, S1b);
    await assertReopenedDialog('shot-2', S2b, S2a);

    // D. 整板手动刷新与采用回读共享防过期：刷新读取后，更早的采用回读被忽略，
    // 但仍要用有效快照完成该次采用的核对（按钮不能卡在核对中，也不能回退刷新后的选中）。
    holdNextRead = true;
    await btn(S2a).click();
    await waitHeld();
    assert.equal(posts, 6);
    await page.locator('#refresh-videos').click();
    await page.waitForFunction(id => document.querySelector(`[data-video-run-id="${id}"] [data-video-action="select"]`)?.textContent === '已选用此视频', S2a, { timeout: 8000 });
    await page.waitForFunction(() => !document.body.classList.contains('busy'));
    list = await buttons();
    assert.equal(list.find(item => item.run === S2a).adoption, 'pending', '刷新后原采用仍在核对中');
    await releaseHeld();
    await page.waitForFunction(() => !document.querySelector('#video-runs [data-adoption-state="pending"]'), null, { timeout: 8000 });
    await page.waitForTimeout(400);
    list = await buttons();
    assert.equal(list.find(item => item.run === S2a).text, '已选用此视频', '更早的采用回读被忽略后仍以有效快照完成核对，不卡核对中');
    assert.equal(list.find(item => item.run === S2b).text, '选用此视频');
    assert.equal(list.find(item => item.run === S2b).disabled, false);
    assert.equal(list.find(item => item.run === S1a).text, '已选用此视频');
    assert.equal(posts, 6, '核对与只读刷新不新增 POST');
    assert.deepEqual(await selectedIds(), [S1a, S2a].sort());
    await assertEditing({ 'shot-1': S1a, 'shot-2': S2a });
    await assertReopenedDialog('shot-1', S1a, S1b);
    await assertReopenedDialog('shot-2', S2a, S2b);

    // E. 旧回读不能误报成功：第一镜采用回读在途时，服务端当前选用被外部改成另一候选；
    // 手动只读刷新取得更新快照后，旧快照（仍显示被采用候选）不得覆盖或报成功。
    holdNextRead = true;
    await btn(S1b).click();
    await waitHeld();
    const postsBeforeExternal = posts;
    assert.equal(postsBeforeExternal, 7);
    await page.request.post(`${base}/api/production/projects/${project}/storyboards/${board}/video-runs/${S1a}/select`, { data: { expected_version: 1 } });
    await page.locator('#refresh-videos').click();
    await page.waitForFunction(id => document.querySelector(`[data-video-run-id="${id}"] [data-video-action="select"]`)?.textContent === '已选用此视频' && !document.body.classList.contains('busy'), S1a, { timeout: 8000 });
    await releaseHeld();
    await page.waitForFunction(() => !document.querySelector('#video-runs [data-adoption-state="pending"]'), null, { timeout: 8000 });
    await page.waitForTimeout(450);
    list = await buttons();
    assert.equal(list.find(item => item.run === S1a).text, '已选用此视频', '旧快照不得覆盖更新后的当前选用');
    assert.equal(list.find(item => item.run === S1b).text, '选用此视频');
    assert.equal(list.find(item => item.run === S1b).disabled, false);
    assert.equal(list.find(item => item.run === S2a).text, '已选用此视频');
    assert.equal(posts, postsBeforeExternal, '忽略旧回读时仍完成核对，且不新增 POST');
    const noteAfterStale = await noteText();
    assert.match(noteAfterStale, /未显示该候选已被采用|核对/);
    assert.ok(!/已采用/.test(noteAfterStale), '旧快照不得误报采用成功');
    assert.deepEqual(await selectedIds(), [S1a, S2a].sort());
    await assertEditing({ 'shot-1': S1a, 'shot-2': S2a });
    await assertReopenedDialog('shot-1', S1a, S1b);
    await assertReopenedDialog('shot-2', S2a, S2b);
    // F. 第一镜的整板快照取得后，第二镜才写入并遭遇核对 503。
    // 放行旧快照不能解除第二镜的待核对，也不能让用户重复选用。
    const beforeOverlap = posts;
    holdNextRead = true;
    await btn(S1b).click();
    await waitHeld();
    failNextRead = true;
    await btn(S2b).click();
    await page.waitForSelector('[data-video-shot-key="shot-2"][data-adoption-state="unverified"]');
    await releaseHeld();
    await page.waitForFunction(() => !document.querySelector('#video-runs [data-adoption-state="pending"]'));
    list = await buttons();
    assert.equal(list.find(item => item.run === S1b).text, '已选用此视频');
    assert.ok([S2a, S2b].every(id => list.some(item =>
      item.run === id && item.disabled && item.adoption === 'unverified'
    )), '第一镜写入后的旧快照不得解锁核对失败的第二镜');
    assert.match(await noteText(), /待核对/);
    assert.deepEqual(await selectedIds(), [S1b, S2b].sort());
    await page.locator('#refresh-videos').click();
    await page.waitForFunction(id =>
      document.querySelector(`[data-video-run-id="${id}"] [data-video-action="select"]`)?.textContent === '已选用此视频'
      && document.querySelector('#video-adoption-note')?.hidden, S2b);
    assert.equal(await btn(S2a).isEnabled(), true);
    assert.equal(posts, beforeOverlap + 2, '只读刷新不得重新选用');
    await assertEditing({ 'shot-1': S1b, 'shot-2': S2b });
    assert.deepEqual(errors, []);
    console.log('parallel adoption checks passed', JSON.stringify({ reads, posts }));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
