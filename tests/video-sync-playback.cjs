const { chromium } = require('playwright');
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
      statuses: [...document.querySelectorAll('[data-sync-status]')].map(n => n.textContent)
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
    await page.screenshot({ path: 'docs/qa/frameow-ui-phase1/final/50-sync-review.png' });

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
    await page.route('**/video-runs/*/select', route => {
      posts.push({ url: route.request().url(), body: route.request().postDataJSON() });
      if (mode === 'conflict') return route.fulfill({ status: 409, json: { detail: '版本已改变' } });
      if (mode === 'abort') return route.abort();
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
    await page.screenshot({ path: 'docs/qa/frameow-ui-phase1/final/52-sync-shot-2.png' });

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

    // 10. 390 宽：弹层单列、无横向溢出。
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await openSync();
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const mobileCols = await page.evaluate(() => getComputedStyle(document.querySelector('.sync-sides')).gridTemplateColumns.split(' ').length);
    assert.equal(mobileCols, 1, 'mobile dialog stacks both candidates');
    await page.screenshot({ path: 'docs/qa/frameow-ui-phase1/final/51-sync-mobile.png' });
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
