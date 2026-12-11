const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright');

test('semantic review requires an explicit adjacent pair and keeps generation selection independent', async () => {
  const browser = await chromium.launch({headless: true,
    ...(process.env.FRAMEPILOT_CHROME ? {executablePath: process.env.FRAMEPILOT_CHROME} : {})});
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 844}});
    page.setDefaultTimeout(4000);
    await page.route('**/*', route => route.fulfill({contentType: 'text/html',
      body: fs.readFileSync('app/static/storyboard.html', 'utf8').replace(/<script[\s\S]*?<\/script>/g, '')}));
    await page.goto('http://localhost/storyboard');
    await page.evaluate(() => {
      window.$ = id => document.getElementById(id);
      window.project = {id: 'p'};
      window.current = {id: 'b', version: 1, current_version: 1, confirmed: true};
      window.draft = {shots: [{key: 'shot-1'}, {key: 'shot-2'}, {key: 'shot-3'}]};
      window.selected = 0;
      window.working = false;
      window.dirty = false;
      window.readonly = () => false;
      window.node = (tag, text, cls) => {
        const el = document.createElement(tag);
        if (text !== undefined) el.textContent = text;
        if (cls) el.className = cls;
        return el;
      };
      window.readMemory = key => JSON.parse(sessionStorage.getItem(key) || 'null');
      window.memory = (key, value) => value === null ? sessionStorage.removeItem(key) : sessionStorage.setItem(key, JSON.stringify(value));
      window.prefix = '/api/production';
      window.boardUrl = () => '/b';
      window.sent = [];
      window.redoRequests = [];
      window.notice = () => {};
      window.busy = async fn => { await fn(); };
      window.api = async (url, body) => {
        const runs = [1, 2, 3].map(i => ({id: `v${i}`, shot_key: `shot-${i}`, version: 1,
          applicable: true, status: 'succeeded', media_url: `/v${i}.mp4`}));
        if (url.endsWith('video-adapters')) return {registered: ['fixture'], media_validator_configured: true};
        if (url.includes('/media-runs?')) return {runs: [{id: 'reference-1', shot_key: 'shot-1', frame_role: 'first',
          applicable: true, selected: true, status: 'succeeded', media_url: '/reference.png'}]};
        if (url.endsWith('/video-runs') && body) { redoRequests.push(body); return {id: 'new-candidate'}; }
        if (!url.endsWith('semantic-reviews')) return {runs};
        if (body) sent.push(body);
        return {configured: true, reviews: sent.length ? [{id: 'review-1', kind: 'adjacent',
          status: 'succeeded', applicable: true, version: 1, run_ids: ['v1', 'v2'],
          shot_keys: ['shot-1', 'shot-2'], findings: [{check: 'prop', verdict: 'deviation',
            expected: '左手持钥匙', observed: '钥匙换手', evidence: [{run_id: 'v2', start_ms: 200, end_ms: 300}]}]}] : []};
      };
      $('board').hidden = false;
      for (const el of document.querySelectorAll('[hidden]')) el.hidden = false;
    });
    await page.addScriptTag({content: fs.readFileSync('app/static/storyboard-redo.js', 'utf8')});
    await page.addScriptTag({content: fs.readFileSync('app/static/storyboard-semantic-review.js', 'utf8')});
    await page.addScriptTag({content: fs.readFileSync('app/static/storyboard-video.js', 'utf8')});
    await page.evaluate(() => StoryboardVideo.refresh());
    await page.getByText('AI 视频审核', {exact: true}).click();
    await page.getByLabel('前镜或单镜候选').selectOption('v1');
    assert.deepEqual(await page.getByLabel('下一镜候选').locator('option').evaluateAll(options => options.map(o => o.value)), ['', 'v2']);
    await page.getByLabel('下一镜候选').selectOption('v2');
    await page.getByRole('button', {name: '提交 AI 审核'}).click();
    await page.getByText('钥匙换手', {exact: false}).waitFor();
    assert.deepEqual(await page.evaluate(() => sent.map(item => [item.kind, item.run_ids])), [['adjacent', ['v1', 'v2']]]);
    assert.equal(await page.getByRole('button', {name: '定位 shot-2 0.200 秒'}).count(), 1);
    assert.equal(await page.getByRole('button', {name: '选用此视频', exact: true}).count(), 3);
    await page.evaluate(() => StoryboardVideo.setProfiles([{id: 'profile', version: 1,
      config: {name: 'Fixture', model: 'fixture', purpose: 'video', adapter: 'ark_seedance'}}]));
    await page.locator('#video-profile').selectOption('profile:1');
    await page.getByRole('button', {name: '带参考重做 shot-2', exact: true}).click();
    await page.getByLabel('服装参考图').selectOption('reference-1');
    await page.getByLabel('补充修正要求（可选）').fill('使用左手持物');
    await page.getByLabel('将本镜已选首帧也作为起幅参考').uncheck();
    await page.getByRole('button', {name: '提交带参考重做'}).click();
    assert.equal(await page.evaluate(() => redoRequests.length), 0);
    await page.getByLabel('确认提交生成及适用的相邻复审，可能产生费用').check();
    await page.getByRole('button', {name: '提交带参考重做'}).click();
    await page.waitForFunction(() => redoRequests.length === 1);
    const received = await page.evaluate(() => redoRequests[0]);
    assert.equal(received.shot_key, 'shot-2');
    assert.deepEqual(received.redo, {review_id: 'review-1', original_run_id: 'v2', check: 'prop',
      references: {wardrobe: 'reference-1'}, use_first_frame: false, direction: '使用左手持物'});
  } finally {
    await browser.close();
  }
});
