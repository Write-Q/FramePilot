const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const evidenceDir = process.env.FRAMEPILOT_EVIDENCE_DIR || '.runtime/frameow-evidence';
fs.mkdirSync(evidenceDir, { recursive: true });
const shot = name => path.join(evidenceDir, name);
const assert = require('node:assert/strict');
const [base, project, board] = process.argv.slice(2);
const url = `${base}/storyboard?project=${project}&board=${board}`;

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.FRAMEPILOT_CHROME });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('framepilot:frameow:seen', '1'); } catch (e) {} });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const state = () => page.evaluate(() => window.StoryboardVideo?.sync?.state() || null);
    const videos = () => page.evaluate(() => [...document.querySelectorAll('#sync-review-dialog video')].map(v => ({
      side: v.dataset.syncVideo, duration: v.duration, t: +v.currentTime.toFixed(3), paused: v.paused, ended: v.ended, muted: v.muted
    })));
    const setSlider = value => page.locator('#sync-progress').evaluate((el, v) => {
      el.value = String(v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
    const waitReady = () => page.waitForFunction(() => {
      const s = window.StoryboardVideo.sync.state();
      return s && s.ready.a && s.ready.b && !s.failed.a && !s.failed.b;
    });
    const openSync = async () => {
      await page.locator('#sync-review-entry [data-sync-open="shot-1"]').click();
      await page.waitForSelector('#sync-review-dialog');
      await waitReady();
    };

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: '视频与检查', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('#video-runs video').length === 2);
    await page.waitForFunction(() => document.querySelector('#sync-review-entry [data-sync-open="shot-1"]'));
    const entry = await page.evaluate(() => ({
      rows: [...document.querySelectorAll('#sync-review-entry .sync-row')].map(row => ({ key: row.dataset.syncShot, count: row.dataset.syncCount, text: row.innerText })),
      note: document.querySelector('#sync-review-entry .sync-entry-note')?.textContent || ''
    }));
    assert.equal(entry.rows.length, 1, 'only the shot with candidates is listed');
    assert.equal(entry.rows[0].key, 'shot-1');
    assert.equal(entry.rows[0].count, '2');
    assert.match(entry.rows[0].text, /2 条当前版本成功候选/);
    assert.match(entry.note, /另有 1 镜当前版本没有成功候选/);

    // 1. 打开同步审片：两路就绪、实测时长、较长片为时钟、默认只一路有声。
    await openSync();
    const init = await page.evaluate(() => ({
      state: window.StoryboardVideo.sync.state(),
      title: document.querySelector('#sync-title').textContent,
      subtitle: document.querySelector('#sync-subtitle').textContent,
      playDisabled: document.querySelector('[data-sync-action="play"]').disabled,
      adopt: [...document.querySelectorAll('[data-sync-adopt]')].map(b => ({ side: b.dataset.syncAdopt, text: b.textContent, disabled: b.disabled })),
      statuses: [...document.querySelectorAll('[data-sync-status]')].map(n => n.textContent),
      statusBelowStage: (() => {
        const stage = document.querySelector('.sync-stage')?.getBoundingClientRect();
        const status = document.querySelector('[data-sync-status]')?.getBoundingClientRect();
        return stage && status ? status.top >= stage.bottom - 1 : false;
      })()
    }));
    assert.match(init.title, /同步审片 · 镜 01 · shot-1/);
    assert.match(init.subtitle, /V1/);
    assert.equal(init.playDisabled, false);
    const initVideos = await videos();
    const sortedDurations = initVideos.map(v => v.duration).sort((a, b) => a - b);
    assert.ok(Math.abs(sortedDurations[0] - 1) < 0.2 && Math.abs(sortedDurations[1] - 2) < 0.2, JSON.stringify(sortedDurations));
    const longSide = initVideos.reduce((a, b) => (a.duration >= b.duration ? a : b)).side;
    assert.equal(init.state.master, longSide, 'longer clip is the clock');
    assert.equal(init.state.audible, longSide, 'default audible side is the clock');
    assert.equal(initVideos.filter(v => !v.muted).length, 1, 'exactly one side audible');
    assert.ok(init.adopt.every(a => !a.disabled), 'both adopt buttons enabled when selectable and ready');
    assert.ok(init.statuses.every(t => /已就绪/.test(t)));
    assert.equal(init.statusBelowStage, true, 'ready status sits below the video, not over subtitles');
    await page.screenshot({ path: shot('50-sync-review.png') });

    // 2. 同步播放：采样稳定段偏差，随后短片到片尾保持末帧、长片继续。
    await page.locator('[data-sync-action="play"]').click();
    await page.waitForFunction(() => window.StoryboardVideo.sync.state()?.playing);
    const samples = await page.evaluate(() => new Promise(resolve => {
      const list = [...document.querySelectorAll('#sync-review-dialog video')];
      const long = list.reduce((a, b) => (a.duration >= b.duration ? a : b));
      const short = list.find(v => v !== long);
      const out = [];
      const start = performance.now();
      function loop() {
        const elapsed = performance.now() - start;
        if (elapsed > 880) { resolve(out); return; }
        out.push({ t: Math.round(elapsed), drift: Math.round(Math.abs(long.currentTime - short.currentTime) * 1000), long: +long.currentTime.toFixed(3), short: +short.currentTime.toFixed(3) });
        requestAnimationFrame(loop);
      }
      requestAnimationFrame(loop);
    }));
    const stable = samples.filter(s => s.t >= 150 && s.t <= 850);
    const maxDrift = Math.max(...stable.map(s => s.drift));
    const avgDrift = stable.reduce((sum, s) => sum + s.drift, 0) / stable.length;
    console.log('drift-samples', JSON.stringify({ count: stable.length, maxMs: maxDrift, avgMs: Math.round(avgDrift * 10) / 10, last: stable.slice(-3) }));
    assert.ok(maxDrift <= 80, `stable drift should stay within 80ms, got ${maxDrift}ms`);
    await page.waitForFunction(() => {
      const list = [...document.querySelectorAll('#sync-review-dialog video')];
      const short = list.reduce((a, b) => (a.duration <= b.duration ? a : b));
      const long = list.reduce((a, b) => (a.duration >= b.duration ? a : b));
      return short.paused && short.currentTime > 0.9 && long.currentTime > 1.12;
    }, null, { timeout: 5000 });
    const hold = await page.evaluate(() => {
      const s = window.StoryboardVideo.sync.state();
      const list = [...document.querySelectorAll('#sync-review-dialog video')];
      const short = list.reduce((a, b) => (a.duration <= b.duration ? a : b));
      const long = list.reduce((a, b) => (a.duration >= b.duration ? a : b));
      return { shortT: +short.currentTime.toFixed(2), shortPaused: short.paused, longT: +long.currentTime.toFixed(2), longPaused: long.paused, playing: s.playing, msg: document.querySelector('[data-sync-message]').textContent };
    });
    assert.ok(hold.shortPaused && hold.shortT > 0.9, JSON.stringify(hold));
    assert.ok(hold.longT > 1.05 && !hold.longPaused, JSON.stringify(hold));
    assert.equal(hold.playing, true);
    assert.match(hold.msg, /片尾|末帧/);

    // 3. 拖回 0.45 秒：短片重新加入同步。
    await setSlider(0.45);
    await page.waitForFunction(() => {
      const s = window.StoryboardVideo.sync.state();
      const list = [...document.querySelectorAll('#sync-review-dialog video')];
      const short = list.reduce((a, b) => (a.duration <= b.duration ? a : b));
      return s?.playing && !short.paused && short.currentTime > 0.46 && short.currentTime < 0.92;
    }, null, { timeout: 5000 });
    await page.waitForTimeout(120);
    const resumed = await videos();
    const resumedDrift = Math.abs(resumed[0].t - resumed[1].t);
    assert.ok(Math.abs(Math.min(...resumed.map(v => v.t)) - 0.45) < 0.35, JSON.stringify(resumed));
    assert.ok(resumedDrift <= 0.08, `drift after seek-back ${resumedDrift}`);

    // 4. 拖到 1.5 秒：短片保持末帧；再拖回 0.3 秒恢复同步。
    await setSlider(1.5);
    await page.waitForFunction(() => {
      const s = window.StoryboardVideo.sync.state();
      const list = [...document.querySelectorAll('#sync-review-dialog video')];
      const short = list.reduce((a, b) => (a.duration <= b.duration ? a : b));
      const long = list.reduce((a, b) => (a.duration >= b.duration ? a : b));
      return s?.playing && short.paused && short.currentTime > 0.9 && long.currentTime > 1.55;
    }, null, { timeout: 5000 });
    const heldForward = await page.evaluate(() => {
      const list = [...document.querySelectorAll('#sync-review-dialog video')];
      const short = list.reduce((a, b) => (a.duration <= b.duration ? a : b));
      const long = list.reduce((a, b) => (a.duration >= b.duration ? a : b));
      return { shortPaused: short.paused, shortT: +short.currentTime.toFixed(2), longT: +long.currentTime.toFixed(2), msg: document.querySelector('[data-sync-message]').textContent };
    });
    assert.ok(heldForward.shortPaused && heldForward.shortT > 0.9);
    assert.ok(heldForward.longT > 1.5);
    await setSlider(0.3);
    await page.waitForFunction(() => {
      const s = window.StoryboardVideo.sync.state();
      const list = [...document.querySelectorAll('#sync-review-dialog video')];
      const short = list.reduce((a, b) => (a.duration <= b.duration ? a : b));
      return s?.playing && !short.paused && short.currentTime > 0.3 && short.currentTime < 0.85;
    }, null, { timeout: 5000 });
    await page.waitForTimeout(120);
    const rejoined = await videos();
    assert.ok(Math.abs(rejoined[0].t - rejoined[1].t) <= 0.08, `drift after rejoin ${JSON.stringify(rejoined)}`);

    // 5. 声音来源切换：始终只允许一路有声。
    const audibleNow = (await state()).audible;
    const otherSide = audibleNow === 'a' ? 'b' : 'a';
    await page.locator(`[data-sync-audio="${otherSide}"]`).click();
    await page.waitForTimeout(180);
    const switchedAudio = await videos();
    assert.equal(switchedAudio.filter(v => !v.muted).length, 1);
    assert.equal(switchedAudio.find(v => !v.muted).side, otherSide);
    assert.equal(await page.locator(`[data-sync-audio="${otherSide}"]`).getAttribute('aria-pressed'), 'true');
    await page.locator(`[data-sync-audio="${audibleNow}"]`).click();
    await page.waitForTimeout(150);
    assert.equal((await videos()).filter(v => !v.muted).length, 1);

    // 6. 暂停/继续；拖到片尾后两路停止并显示播放结束。
    await page.locator('[data-sync-action="play"]').click();
    await page.waitForFunction(() => window.StoryboardVideo.sync.state()?.playing === false);
    const pausedVideos = await videos();
    assert.ok(pausedVideos.every(v => v.paused), 'both sides pause together');
    assert.equal(await page.locator('[data-sync-action="play"]').textContent(), '播放');
    await page.locator('[data-sync-action="play"]').click();
    await page.waitForFunction(() => window.StoryboardVideo.sync.state()?.playing === true);
    await setSlider(1.95);
    await page.waitForFunction(() => document.querySelector('[data-sync-message]').textContent.includes('播放结束'), null, { timeout: 5000 });
    const ended = await page.evaluate(() => ({ state: window.StoryboardVideo.sync.state(), videos: [...document.querySelectorAll('#sync-review-dialog video')].map(v => ({ paused: v.paused, t: +v.currentTime.toFixed(2), ended: v.ended })) }));
    assert.equal(ended.state.playing, false);
    assert.ok(ended.videos.every(v => v.paused));
    assert.equal(await page.locator('[data-sync-action="play"]').textContent(), '播放');

    // 7. 采用冲突：先用 409 模拟，必须重新读取但不能自动重试；随后采用成功并核对。
    let mode = 'conflict';
    const posts = [];
    const gets = [];
    page.on('request', request => { if (request.method() === 'GET' && /video-runs\?version=/.test(request.url())) gets.push(request.url()); });
    await page.route('**/video-runs/*/select', async route => {
      posts.push({ url: route.request().url(), body: route.request().postDataJSON() });
      if (mode === 'conflict') return route.fulfill({ status: 409, json: { detail: '版本已改变' } });
      if (mode === 'abort') return route.abort();
      if (mode === 'delay') {
        const response = await route.fetch();
        await new Promise(resolve => setTimeout(resolve, 480));
        return route.fulfill({ response });
      }
      return route.continue();
    });
    const pair = (await state()).pair;
    const pairIds = [pair.a, pair.b];
    await page.locator('[data-sync-adopt="a"]').click();
    await page.waitForFunction(() => {
      const s = window.StoryboardVideo.sync.state();
      return s && !s.adoptBusy && /冲突|未确认|未采用/.test(document.querySelector('[data-sync-message]').textContent);
    });
    assert.equal(posts.length, 1, 'conflict must not auto-retry');
    assert.deepEqual(posts[0].body, { expected_version: 1 });
    assert.ok(gets.length >= 1, 'conflict must re-read authoritative records');
    const afterConflict = await (await page.request.get(`${base}/api/production/projects/${project}/storyboards/${board}/video-runs?version=1`)).json();
    assert.equal(afterConflict.runs.filter(run => run.selected).length, 0, 'conflict leaves selection unchanged');
    assert.equal(await page.locator('[data-sync-adopt="a"]').isEnabled(), true);

    // 请求结果未知（网络中断）：同样先核对服务端，不盲目重试。
    mode = 'abort';
    const getsBeforeUnknown = gets.length;
    await page.locator('[data-sync-adopt="a"]').click();
    await page.waitForFunction(() => {
      const s = window.StoryboardVideo.sync.state();
      return s && !s.adoptBusy && /未确认/.test(document.querySelector('[data-sync-message]').textContent);
    });
    assert.ok(gets.length > getsBeforeUnknown, 'unknown result re-reads records');
    const afterUnknown = await (await page.request.get(`${base}/api/production/projects/${project}/storyboards/${board}/video-runs?version=1`)).json();
    assert.equal(afterUnknown.runs.filter(run => run.selected).length, 0);

    mode = 'normal';
    await page.locator('[data-sync-adopt="a"]').click();
    await page.waitForFunction(() => {
      const s = window.StoryboardVideo.sync.state();
      return s && !s.adoptBusy && /已采用候选 A/.test(document.querySelector('[data-sync-message]').textContent);
    });
    assert.equal(posts.length, 3);
    assert.deepEqual(posts[2].body, { expected_version: 1 });
    let afterAdopt = await (await page.request.get(`${base}/api/production/projects/${project}/storyboards/${board}/video-runs?version=1`)).json();
    assert.equal(afterAdopt.runs.filter(run => run.selected).length, 1);
    assert.equal(afterAdopt.runs.find(run => run.selected).id, pairIds[0]);
    assert.equal(await page.locator('[data-sync-adopt="a"]').textContent(), '当前已采用');
    assert.equal(await page.locator('[data-sync-adopt="a"]').isDisabled(), true);
    assert.equal(await page.locator('[data-sync-adopt="b"]').isEnabled(), true);

    // 再采用另一候选：依次采用，服务端只保留一个当前选用。
    await page.locator('[data-sync-adopt="b"]').click();
    await page.waitForFunction(() => /已采用候选 B/.test(document.querySelector('[data-sync-message]').textContent));
    afterAdopt = await (await page.request.get(`${base}/api/production/projects/${project}/storyboards/${board}/video-runs?version=1`)).json();
    assert.equal(afterAdopt.selections.length, 1, 'server keeps only one current selection');
    assert.equal(afterAdopt.runs.filter(run => run.selected).length, 1);
    assert.equal(afterAdopt.runs.find(run => run.selected).id, pairIds[1]);

    // 7b. 采用请求独立于弹窗生命周期：重读失败、Esc/关闭后核对、切镜后返回。
    // 注意：重开弹窗时会让已选候选排在 A，因此跨弹窗断言一律按 run.id 映射，不依赖 A/B 字母。
    const apiRuns = async () => (await page.request.get(`${base}/api/production/projects/${project}/storyboards/${board}/video-runs?version=1`)).json();
    const sideForRun = async runId => { const st = await state(); return st.pair.a === runId ? 'a' : st.pair.b === runId ? 'b' : null; };
    let failNextRunsGet = false;
    await page.route('**/video-runs?version=1', async route => {
      if (failNextRunsGet) { failNextRunsGet = false; return route.fulfill({ status: 503, json: { detail: '临时不可用' } }); }
      return route.continue();
    });
    // (a) 重读失败：明确待核对、禁用重复采用、只读刷新核对（不再 POST）。
    const targetA = pairIds[0];
    const sideA = await sideForRun(targetA);
    const otherA = sideA === 'a' ? 'b' : 'a';
    const postsBeforeReloadFail = posts.length;
    failNextRunsGet = true;
    await page.locator(`[data-sync-adopt="${sideA}"]`).click();
    await page.waitForFunction(() => {
      const s = window.StoryboardVideo.sync.state();
      return s && !s.adoptBusy && /待核对|无法确认/.test(document.querySelector('[data-sync-message]').textContent);
    });
    const reloadFail = await page.evaluate(() => ({
      msg: document.querySelector('[data-sync-message]').textContent,
      adoptDisabled: [...document.querySelectorAll('[data-sync-adopt]')].map(b => b.disabled),
      refreshVisible: !document.querySelector('[data-sync-action="refresh"]').hidden,
      refreshDisabled: document.querySelector('[data-sync-action="refresh"]').disabled
    }));
    assert.match(reloadFail.msg, /待核对|无法确认/);
    assert.ok(reloadFail.adoptDisabled.every(Boolean), 'adopt disabled while verification is pending');
    assert.equal(reloadFail.refreshVisible, true);
    assert.equal(reloadFail.refreshDisabled, false);
    assert.equal(posts.length, postsBeforeReloadFail + 1);
    let serverRuns = await apiRuns();
    assert.equal(serverRuns.runs.find(run => run.selected).id, targetA, 'POST applied on server before re-read failed');
    await page.locator('[data-sync-action="refresh"]').click();
    await page.waitForFunction(() => {
      const s = window.StoryboardVideo.sync.state();
      return s && !s.refreshing && /已只读重新读取/.test(document.querySelector('[data-sync-message]').textContent);
    });
    const sideAAfter = await sideForRun(targetA);
    assert.equal(await page.locator(`[data-sync-adopt="${sideAAfter}"]`).textContent(), '当前已采用');
    assert.equal(await page.locator(`[data-sync-adopt="${sideAAfter}"]`).isDisabled(), true);
    assert.equal(await page.locator(`[data-sync-adopt="${sideAAfter === 'a' ? 'b' : 'a'}"]`).isEnabled(), true);
    assert.equal(await page.locator('[data-sync-action="refresh"]').isHidden(), true);
    assert.equal(posts.length, postsBeforeReloadFail + 1, 'read-only refresh never re-submits adoption');

    // (b) Esc 关窗后立即重开：响应稍后到达时仍核对并更新页面（按 run.id）。
    mode = 'delay';
    const targetB = pairIds[1];
    const sideB = await sideForRun(targetB);
    const postsBeforeEsc = posts.length;
    const getsBeforeEsc = gets.length;
    await page.locator(`[data-sync-adopt="${sideB}"]`).click();
    await page.waitForFunction(side => window.StoryboardVideo.sync.state()?.adoptBusy === side, sideB);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#sync-review-dialog'));
    await page.locator('#sync-review-entry [data-sync-open="shot-1"]').click();
    await page.waitForSelector('#sync-review-dialog');
    await waitReady();
    await page.waitForFunction(() => /核对中|等待/.test(document.querySelector('[data-sync-message]').textContent));
    const sideBReopen = await sideForRun(targetB);
    assert.equal(await page.locator(`[data-sync-adopt="${sideBReopen}"]`).isDisabled(), true, 'reopened dialog blocks duplicate adopt while pending');
    await page.waitForFunction(() => /已采用候选/.test(document.querySelector('[data-sync-message]').textContent), null, { timeout: 6000 });
    assert.equal(posts.length, postsBeforeEsc + 1, 'exactly one POST for the explicit adoption');
    assert.ok(gets.length > getsBeforeEsc, 'verification GET continues after dialog closed and reopened');
    serverRuns = await apiRuns();
    assert.equal(serverRuns.runs.find(run => run.selected).id, targetB);
    const sideBSettled = await sideForRun(targetB);
    assert.equal(await page.locator(`[data-sync-adopt="${sideBSettled}"]`).textContent(), '当前已采用');
    assert.equal(await page.locator(`[data-sync-adopt="${sideBSettled === 'a' ? 'b' : 'a'}"]`).isEnabled(), true);

    // (c) 关闭按钮关窗，响应到达并核对完成后重开：页面以核对后的状态显示（已选候选重开后会排在 A）。
    await page.locator('.sync-close').click();
    await page.waitForFunction(() => !document.querySelector('#sync-review-dialog'));
    const postsBeforeClose = posts.length;
    await page.locator('#sync-review-entry [data-sync-open="shot-1"]').click();
    await page.waitForSelector('#sync-review-dialog');
    await waitReady();
    const targetC = pairIds[0];
    const sideC = await sideForRun(targetC);
    assert.equal(await page.locator(`[data-sync-adopt="${sideC}"]`).isEnabled(), true);
    await page.locator(`[data-sync-adopt="${sideC}"]`).click();
    await page.waitForFunction(side => window.StoryboardVideo.sync.state()?.adoptBusy === side, sideC);
    await page.locator('.sync-close').click();
    await page.waitForFunction(() => !document.querySelector('#sync-review-dialog'));
    await page.waitForTimeout(1100);
    serverRuns = await apiRuns();
    assert.equal(serverRuns.runs.find(run => run.selected).id, targetC);
    assert.equal(posts.length, postsBeforeClose + 1);
    const getsBeforeReopen = gets.length;
    await page.locator('#sync-review-entry [data-sync-open="shot-1"]').click();
    await page.waitForSelector('#sync-review-dialog');
    await waitReady();
    const reopenedC = await state();
    assert.equal(reopenedC.pair.a, targetC, 'reopened dialog orders the selected candidate first');
    assert.equal(await page.locator('[data-sync-adopt="a"]').textContent(), '当前已采用');
    assert.equal(await page.locator('[data-sync-adopt="a"]').isDisabled(), true);
    assert.equal(await page.locator('[data-sync-adopt="b"]').isEnabled(), true);
    assert.equal(gets.length, getsBeforeReopen, 'already-verified page state is reused when reopening');

    // (d) 采用响应未回时切镜，返回后记录与页面一致（按 run.id）。
    await page.locator('.sync-close').click();
    await page.waitForFunction(() => !document.querySelector('#sync-review-dialog'));
    const targetD = pairIds[1];
    const postsBeforeShot = posts.length;
    await page.locator('#sync-review-entry [data-sync-open="shot-1"]').click();
    await page.waitForSelector('#sync-review-dialog');
    await waitReady();
    const sideD = await sideForRun(targetD);
    await page.locator(`[data-sync-adopt="${sideD}"]`).click();
    await page.waitForFunction(side => window.StoryboardVideo.sync.state()?.adoptBusy === side, sideD);
    await page.evaluate(() => window.FramePilotWorkspace.selectShot(1));
    await page.waitForFunction(() => !document.querySelector('#sync-review-dialog'));
    await page.waitForTimeout(1100);
    serverRuns = await apiRuns();
    assert.equal(serverRuns.runs.find(run => run.selected).id, targetD);
    await page.evaluate(() => window.FramePilotWorkspace.selectShot(0));
    await page.waitForTimeout(350);
    await page.locator('#sync-review-entry [data-sync-open="shot-1"]').click();
    await page.waitForSelector('#sync-review-dialog');
    await waitReady();
    const reopenedD = await state();
    assert.equal(reopenedD.pair.a, targetD, 'returning to the shot shows the verified selected run');
    assert.equal(await page.locator('[data-sync-adopt="a"]').textContent(), '当前已采用');
    assert.equal(await page.locator('[data-sync-adopt="b"]').isEnabled(), true);
    assert.equal(posts.length, postsBeforeShot + 1);
    mode = 'normal';

    // 仅发生 select 与只读 GET：不触发审核/检查/时间线接口。
    const writes = [];
    page.on('request', request => {
      if (!['GET', 'HEAD'].includes(request.method()) && !request.url().includes('/api/assistant/') && !request.url().includes('/select')) writes.push(request.method() + ' ' + request.url());
    });
    await page.waitForTimeout(250);
    assert.deepEqual(writes, [], 'sync review/adoption must not write other business records');
    assert.deepEqual(errors, []);

    // 8. 切换镜头：停止播放并关闭弹层。
    await setSlider(0.3);
    await page.waitForTimeout(650);
    await page.locator('[data-sync-action="play"]').click();
    await page.waitForFunction(() => window.StoryboardVideo.sync.state()?.playing);
    await page.evaluate(() => {
      window.__pauseCalls = 0;
      if (!window.__pauseHooked) {
        window.__pauseHooked = true;
        const original = HTMLMediaElement.prototype.pause;
        HTMLMediaElement.prototype.pause = function () { window.__pauseCalls = (window.__pauseCalls || 0) + 1; return original.call(this); };
      }
    });
    await page.evaluate(() => window.FramePilotWorkspace.selectShot(1));
    await page.waitForFunction(() => !document.querySelector('#sync-review-dialog'));
    assert.equal(await page.evaluate(() => window.StoryboardVideo.sync.state()), null);
    assert.ok(await page.evaluate(() => window.__pauseCalls) > 0, 'shot switch pauses playback before cleanup');
    assert.equal(await page.evaluate(() => selected), 1);
    assert.equal(await page.evaluate(() => document.body.classList.contains('sync-open')), false);
    await page.screenshot({ path: shot('52-sync-shot-2.png') });

    // 9. 外部刷新与 Esc：停止播放并清理；重新打开正常。
    await page.getByRole('button', { name: '视频与检查', exact: true }).click();
    await page.waitForTimeout(400);
    await openSync();
    await page.locator('[data-sync-action="play"]').click();
    await page.waitForFunction(() => window.StoryboardVideo.sync.state()?.playing);
    await page.evaluate(() => {
      window.__pauseCalls = 0;
      window.StoryboardVideo.refresh();
    });
    await page.waitForFunction(() => !document.querySelector('#sync-review-dialog') && window.StoryboardVideo.sync.state() === null);
    assert.ok(await page.evaluate(() => window.__pauseCalls) > 0, 'external refresh pauses playback');
    await page.waitForTimeout(500);
    await openSync();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#sync-review-dialog'));
    assert.equal(await page.evaluate(() => window.StoryboardVideo.sync.state()), null);
    assert.equal(await page.evaluate(() => document.body.classList.contains('sync-open')), false);

    // 9b. 从剪辑页核对结果：最终采用的 B 成为剪辑选片，未自动生成时间线或改写既有记录。
    const editingData = await (await page.request.get(`${base}/api/production/projects/${project}/storyboards/${board}/editing`)).json();
    const editingClips = (editingData.selected_clips || []).filter(clip => clip.shot_key === 'shot-1');
    assert.equal(editingClips.length, 1, 'editing sees exactly one selected clip for shot-1');
    assert.equal(editingClips[0].run_id, targetD, 'the explicitly adopted candidate is the clip used by editing');
    assert.equal(editingData.timeline, null, 'adoption does not create or rewrite a saved timeline');
    const editPage = await ctx.newPage();
    await editPage.goto(`${base}/editing?project=${project}&board=${board}`, { waitUntil: 'networkidle' });
    await editPage.waitForFunction(() => document.querySelector('#source-state')?.textContent.includes('已确认'));
    assert.equal(await editPage.locator('#error').isHidden(), true);
    assert.equal(await editPage.locator('#board-picker').count(), 0);
    await editPage.close();

    // 10. 390 宽：弹层单列、无横向溢出；播放与拖动条首屏可见并吸顶。
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await openSync();
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const mobileCols = await page.evaluate(() => getComputedStyle(document.querySelector('.sync-sides')).gridTemplateColumns.split(' ').length);
    assert.equal(mobileCols, 1, 'mobile dialog stacks both candidates');
    const mobileControls = await page.evaluate(() => {
      const play = document.querySelector('[data-sync-action="play"]').getBoundingClientRect();
      const slider = document.querySelector('#sync-progress').getBoundingClientRect();
      const controls = document.querySelector('.sync-controls');
      return {
        play: { top: Math.round(play.top), bottom: Math.round(play.bottom) },
        slider: { top: Math.round(slider.top), bottom: Math.round(slider.bottom) },
        position: getComputedStyle(controls).position,
        innerHeight
      };
    });
    const inViewport = rect => rect.top >= 0 && rect.bottom <= mobileControls.innerHeight + 1;
    assert.equal(inViewport(mobileControls.play), true, `mobile play button visible on first screen ${JSON.stringify(mobileControls)}`);
    assert.equal(inViewport(mobileControls.slider), true, `mobile progress slider visible on first screen ${JSON.stringify(mobileControls)}`);
    assert.equal(mobileControls.position, 'sticky');
    await page.evaluate(() => { const shell = document.querySelector('.sync-shell'); if (shell) shell.scrollTop = 460; });
    await page.waitForTimeout(250);
    const stickyPlay = await page.evaluate(() => {
      const play = document.querySelector('[data-sync-action="play"]').getBoundingClientRect();
      const slider = document.querySelector('#sync-progress').getBoundingClientRect();
      return { play: { top: Math.round(play.top), bottom: Math.round(play.bottom) }, slider: { top: Math.round(slider.top), bottom: Math.round(slider.bottom) }, innerHeight, scroll: document.querySelector('.sync-shell').scrollTop };
    });
    assert.equal(stickyPlay.scroll > 100, true, 'mobile dialog actually scrolled');
    assert.equal(inViewport(stickyPlay.play), true, `play controls stay visible while scrolling ${JSON.stringify(stickyPlay)}`);
    assert.equal(inViewport(stickyPlay.slider), true, `slider stays visible while scrolling ${JSON.stringify(stickyPlay)}`);
    await page.evaluate(() => { const shell = document.querySelector('.sync-shell'); if (shell) shell.scrollTop = 0; });
    await page.waitForTimeout(200);
    await page.screenshot({ path: shot('51-sync-mobile.png') });
    await page.locator('.sync-close').click();
    await page.waitForFunction(() => !document.querySelector('#sync-review-dialog'));
    await ctx.close();

    // 11. 0 / 1 / >2 候选的降级与选择（路由替身只替换视频任务列表）。
    const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await c2.addInitScript(() => { try { localStorage.setItem('framepilot:frameow:seen', '1'); } catch (e) {} });
    const p2 = await c2.newPage();
    p2.setDefaultTimeout(10000);
    const errors2 = [];
    p2.on('pageerror', error => errors2.push(error.message));
    await p2.goto(url, { waitUntil: 'networkidle' });
    await p2.waitForTimeout(800);
    const realRuns = (await (await p2.request.get(`${base}/api/production/projects/${project}/storyboards/${board}/video-runs?version=1`)).json()).runs;
    const fakeThird = { ...realRuns[0], id: 'fake-third-candidate', selected: false };
    let variant = 'none';
    await p2.route('**/video-runs?version=1', route => {
      if (variant === 'none') return route.fulfill({ json: { runs: [], selections: [] } });
      if (variant === 'one') return route.fulfill({ json: { runs: [realRuns[0]], selections: [] } });
      if (variant === 'three') return route.fulfill({ json: { runs: [realRuns[0], realRuns[1], fakeThird], selections: [] } });
      return route.continue();
    });
    await p2.getByRole('button', { name: '视频与检查', exact: true }).click();
    await p2.evaluate(() => window.StoryboardVideo.refresh());
    await p2.waitForFunction(() => document.querySelector('#sync-review-entry [data-sync-reason="none"]'));
    assert.match(await p2.locator('#sync-review-entry').textContent(), /0 条/);
    variant = 'one';
    await p2.evaluate(() => window.StoryboardVideo.refresh());
    await p2.waitForFunction(() => document.querySelector('#sync-review-entry .sync-row[data-sync-count="1"]'));
    const one = await p2.evaluate(() => ({
      row: document.querySelector('#sync-review-entry .sync-row').innerText,
      button: !!document.querySelector('#sync-review-entry [data-sync-open]'),
      note: document.querySelector('#sync-review-entry .sync-entry-note')?.textContent || ''
    }));
    assert.match(one.row, /仅 1 条成功候选/);
    assert.equal(one.button, false, 'single candidate offers no sync comparison');
    assert.match(one.note, /另有 1 镜/);
    variant = 'three';
    await p2.evaluate(() => window.StoryboardVideo.refresh());
    await p2.waitForFunction(() => document.querySelector('#sync-review-entry .sync-row[data-sync-count="3"] [data-sync-pick="a"]'));
    const picks = p2.locator('#sync-review-entry [data-sync-pick]');
    assert.equal(await picks.count(), 2);
    await picks.nth(1).selectOption(await picks.nth(0).inputValue());
    await p2.waitForTimeout(200);
    assert.equal(await p2.locator('#sync-review-entry [data-sync-open="shot-1"]').isDisabled(), true, 'same candidate cannot be paired');
    assert.equal(await p2.locator('#sync-review-entry .sync-row-msg').isVisible(), true);
    const optionValues = await picks.nth(0).locator('option').evaluateAll(options => options.map(option => option.value));
    const chosenA = optionValues.find(id => id !== realRuns[0].id) || optionValues[0];
    const chosenB = optionValues.find(id => id !== chosenA);
    await picks.nth(0).selectOption(chosenA);
    await picks.nth(1).selectOption(chosenB);
    await p2.waitForTimeout(200);
    assert.equal(await p2.locator('#sync-review-entry [data-sync-open="shot-1"]').isEnabled(), true);
    await p2.locator('#sync-review-entry [data-sync-open="shot-1"]').click();
    await p2.waitForSelector('#sync-review-dialog');
    const pairState = await p2.evaluate(() => window.StoryboardVideo.sync.state());
    assert.deepEqual([pairState.pair.a, pairState.pair.b], [chosenA, chosenB], 'A/B mapping follows explicit user picks, not CSS order');
    await p2.locator('.sync-close').click();
    await p2.waitForFunction(() => !document.querySelector('#sync-review-dialog'));

    // 12. 一侧媒体加载失败：给出明确提示，禁用播放与采用（不自动改选其他候选）。
    await p2.route(`**/video-runs/${chosenB}/media`, route => route.abort());
    await p2.locator('#sync-review-entry [data-sync-open="shot-1"]').click();
    await p2.waitForSelector('#sync-review-dialog');
    await p2.waitForFunction(() => {
      const s = window.StoryboardVideo.sync.state();
      return s && (s.failed.a || s.failed.b);
    }, null, { timeout: 12000 });
    const failed = await p2.evaluate(() => ({
      state: window.StoryboardVideo.sync.state(),
      msg: document.querySelector('[data-sync-message]').textContent,
      playDisabled: document.querySelector('[data-sync-action="play"]').disabled,
      adoptDisabled: [...document.querySelectorAll('[data-sync-adopt]')].map(button => button.disabled),
      statuses: [...document.querySelectorAll('[data-sync-status]')].map(node => node.textContent)
    }));
    assert.ok(failed.state.failed.a || failed.state.failed.b);
    assert.match(failed.msg, /加载失败/);
    assert.equal(failed.playDisabled, true);
    assert.ok(failed.adoptDisabled.every(Boolean), 'both adopt buttons disabled when a side fails to load');
    assert.ok(failed.statuses.some(text => /加载失败/.test(text)));
    await p2.locator('.sync-close').click();
    await p2.waitForFunction(() => !document.querySelector('#sync-review-dialog'));
    assert.deepEqual(errors2, []);
    await c2.close();

    console.log('video sync browser checks passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
