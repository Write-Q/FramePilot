const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const evidenceDir = process.env.FRAMEPILOT_EVIDENCE_DIR || '.runtime/frameow-evidence';
fs.mkdirSync(evidenceDir, { recursive: true });
const shot = name => path.join(evidenceDir, name);
const assert = require('node:assert/strict');
const base = process.env.FRAMEPILOT_UI_URL;
const story = '小禾把唯一的钥匙交给阿林。小禾随后用这把钥匙打开门。';
const readRecent = page => page.evaluate(() => JSON.parse(localStorage.getItem('framepilot:frameow:recent') || '[]'));

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.FRAMEPILOT_CHROME });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('framepilot:frameow:seen', '1'); } catch (e) {} });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    page.on('dialog', dialog => dialog.accept());
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const post = async (path, data) => {
      const response = await page.request.post(base + path, { data });
      assert.ok(response.ok(), `${path} -> ${response.status()} ${await response.text()}`);
      return response.json();
    };
    const createProject = async () => {
      const project = await post('/api/projects', { story });
      await post(`/api/projects/${project.id}/resume`, { action: 'confirm', version: 1, interrupt_id: project.interrupt.id });
      return project;
    };
    const A = await createProject();
    const B = await createProject();
    const C = await createProject();
    const profile = await post('/api/production/model-profiles', {
      name: '首页测试分镜', model: 'story-test', adapter: 'openai_chat', purpose: 'text', base_url: 'https://example.test/v1'
    });
    const makeBoard = async (project, key) => {
      const run = await post(`/api/production/projects/${project.id}/storyboard-runs`, {
        source_version: 1, profile: { profile_id: profile.id, version: profile.version }, target_shots: 3, idempotency_key: key
      });
      assert.equal(run.status, 'succeeded', JSON.stringify(run.error || run));
      const board = (await (await page.request.get(base + `/api/production/projects/${project.id}/storyboards`)).json())[0];
      await post(`/api/production/projects/${project.id}/storyboards/${board.id}/confirm`, { expected_version: 1 });
      return board;
    };
    const boardA = await makeBoard(A, 'home-board-key-a-0001');
    const boardB = await makeBoard(B, 'home-board-key-b-0001');

    // 1. 空记录：可新建、可按编号打开。
    await page.goto(base + '/home', { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    assert.equal(await page.locator('#home-empty').isVisible(), true);
    assert.equal(await page.locator('#home-continue').isHidden(), true);
    assert.equal(await page.locator('.home-hero-new, .home-top-new').first().getAttribute('href'), '/');
    assert.equal(await page.locator('#home-empty .fw-primary-action').getAttribute('href'), '/');

    // 2. 真实访问 A→B→A→A 创作板→A 剪辑，记录来自真实加载。
    for (const url of [
      `/?project=${A.id}`, `/?project=${B.id}`, `/?project=${A.id}`,
      `/storyboard?project=${A.id}&board=${boardA.id}`,
      `/editing?project=${A.id}&board=${boardA.id}`
    ]) {
      await page.goto(base + url, { waitUntil: 'networkidle' });
      await page.waitForTimeout(900);
    }
    await page.waitForFunction(() => document.querySelector('#source-state')?.textContent.includes('已确认'));
    const stored = await readRecent(page);
    assert.equal(stored[0].id, A.id);
    assert.equal(stored[0].stage, 'editing');
    assert.equal(stored[0].board, boardA.id);
    assert.equal(stored.filter(row => row.id === A.id).length, 1);
    assert.equal(stored[1].id, B.id);
    assert.equal(stored[1].stage, 'writer');

    // 3. 首页确认记录并保留最后位置；A 在首位且只出现一次。
    await page.goto(base + '/home', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('.home-continue-card')?.dataset.state === 'valid');
    await page.waitForFunction(() => [...document.querySelectorAll('.home-card')].every(c => c.dataset.state !== 'checking'));
    const home = await page.evaluate(() => ({
      continueTitle: document.querySelector('.home-continue-title')?.textContent,
      continueMeta: document.querySelector('.home-continue-meta')?.innerText,
      continueHref: document.querySelector('.home-continue-foot .home-open-button')?.getAttribute('href'),
      continueBadge: document.querySelector('.home-state-badge')?.textContent,
      continueNote: document.querySelector('.home-continue-state')?.textContent || '',
      count: document.querySelector('#home-count')?.textContent,
      cards: [...document.querySelectorAll('.home-card')].map(c => ({ id: c.dataset.projectId, state: c.dataset.state, href: c.querySelector('.home-open-button')?.getAttribute('href'), title: c.querySelector('.home-card-title')?.textContent })),
      ids: [...document.querySelectorAll('.home-card')].map(c => c.dataset.projectId)
    }));
    assert.match(home.continueTitle || '', /钥匙|小禾|阿林/);
    assert.match(home.continueMeta || '', /剪辑/);
    assert.match(home.continueMeta || '', /方案 钥匙 · V1/, 'verified board title is shown');
    assert.equal(home.continueHref, `/editing?project=${A.id}&board=${boardA.id}`);
    assert.ok(!home.continueHref.includes('thread='));
    assert.equal(home.continueBadge, '已确认');
    assert.equal(home.continueNote, '', 'normal valid state is not repeated as a long confirmation line');
    assert.equal(home.cards.length, 1);
    assert.equal(home.cards[0].id, B.id);
    assert.equal(home.cards[0].href, `/?project=${B.id}`);
    assert.equal(home.count, '本机记录 2 / 8 条');
    await page.screenshot({ path: shot('40-home-1440.png') });

    // 4. 刷新后 A 仍在首位且只出现一次。
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('.home-continue-card')?.dataset.state === 'valid');
    await page.waitForFunction(() => [...document.querySelectorAll('.home-card')].every(c => c.dataset.state !== 'checking'));
    assert.equal(await page.locator('.home-continue-meta').innerText().then(t => t.includes(A.id)), true);
    assert.equal(await page.locator(`.home-card[data-project-id="${A.id}"]`).count(), 0, 'A only in continue card');
    assert.equal((await readRecent(page)).filter(row => row.id === A.id).length, 1);

    // 5. 继续打开：回到剪辑的最后方案，不出现方案选择。
    await page.locator('.home-continue-foot .home-open-button').click();
    await page.waitForURL(url => url.pathname === '/editing' && url.searchParams.get('project') === A.id && url.searchParams.get('board') === boardA.id);
    await page.waitForFunction(() => document.querySelector('#source-state')?.textContent.includes('已确认'));
    assert.equal(await page.locator('#board-picker').count(), 0);
    assert.equal(await page.locator('#error').isHidden(), true);

    // 6. 按编号打开：已知记录按最后位置；未记录项目回到剧本深链接；非法编号有可见错误。
    await page.goto(base + '/home', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('.home-continue-card')?.dataset.state === 'valid');
    await page.locator('#home-open-id').fill(A.id);
    await page.locator('#home-open-submit').click();
    await page.waitForURL(url => url.pathname === '/editing' && url.searchParams.get('project') === A.id && url.searchParams.get('board') === boardA.id);
    await page.goto(base + '/home', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('.home-continue-card')?.dataset.state === 'valid');
    await page.locator('#home-open-id').fill(C.id);
    await page.locator('#home-open-submit').click();
    await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('project') === C.id);
    await page.goto(base + '/home', { waitUntil: 'networkidle' });
    await page.locator('#home-open-id').fill('bad id!');
    await page.locator('#home-open-submit').click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#home-open-error').isVisible(), true);
    assert.match(await page.locator('#home-open-error').textContent(), /格式不正确/);
    assert.equal(new URL(page.url()).pathname, '/home');

    // 7. 移除记录：从本机删除并即时更新；全部移除后回到空态。
    await page.waitForFunction(() => document.querySelector('.home-continue-card')?.dataset.state === 'valid');
    await page.waitForFunction(() => [...document.querySelectorAll('.home-card')].every(c => c.dataset.state !== 'checking'));
    const beforeRemove = (await readRecent(page)).map(row => row.id);
    assert.deepEqual(beforeRemove, [C.id, A.id, B.id], JSON.stringify({ A: A.id, B: B.id, C: C.id, actual: beforeRemove }));
    await page.locator('.home-card [data-remove]').first().click();
    await page.waitForTimeout(350);
    assert.equal((await readRecent(page)).some(row => row.id === A.id), false);
    assert.equal(await page.locator('.home-card').count(), 1);
    await page.locator('.home-card [data-remove]').first().click();
    await page.waitForTimeout(350);
    assert.equal(await page.locator('.home-card').count(), 0);
    await page.locator('.home-continue-foot [data-remove]').click();
    await page.waitForTimeout(350);
    assert.equal(await page.locator('#home-empty').isVisible(), true);
    assert.equal(await page.locator('#home-continue').isHidden(), true);
    const remaining = await readRecent(page);
    assert.deepEqual(remaining, [], JSON.stringify(remaining));
    assert.deepEqual(errors, []);
    await ctx.close();

    // 8. 失效 / 无权限 / 身份变更 / 暂时无法确认 / 方案失效：分别标注，不伪造可继续。
    const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const now = Date.now();
    await c2.addInitScript(rows => { try { localStorage.setItem('framepilot:frameow:seen', '1'); localStorage.setItem('framepilot:frameow:recent', JSON.stringify(rows)); } catch (e) {} }, [
      { id: B.id, label: '本机旧标题', stage: 'board', board: 'missing-board-0001', at: now - 1000 },
      { id: 'forbidden-id-0001', label: '无权访问项目', stage: 'writer', board: '', at: now - 2000 },
      { id: A.id, label: '', stage: 'editing', board: boardA.id, at: now - 3000 },
      { id: 'mismatch-id-0001', label: '身份待核对', stage: 'writer', board: '', at: now - 4000 },
      { id: 'unknown-id-0001', label: '连接异常项目', stage: 'writer', board: '', at: now - 5000 },
      { id: 'missing-id-0001', label: '已删除项目', stage: 'writer', board: '', at: now - 6000 }
    ]);
    const p2 = await c2.newPage();
    p2.setDefaultTimeout(10000);
    const errors2 = [];
    p2.on('pageerror', error => errors2.push(error.message));
    let unknownRequests = 0;
    await p2.route('**/api/projects/forbidden-id-0001', route => route.fulfill({ status: 403, json: { detail: '无权读取' } }));
    await p2.route('**/api/projects/mismatch-id-0001', route => route.fulfill({ json: { id: 'someone-else', state: { draft: '另一个项目', card: { plot: { text: '另一个名字' } } } } }));
    await p2.route('**/api/projects/unknown-id-0001', route => { unknownRequests++; return route.abort(); });
    await p2.goto(base + '/home', { waitUntil: 'domcontentloaded' });
    await p2.waitForFunction(() => document.querySelector('.home-continue-card') && !document.querySelector('.home-continue-card').dataset.state.includes('checking'));
    await p2.waitForFunction(() => [...document.querySelectorAll('.home-card')].every(c => !c.dataset.state.includes('checking')));
    const states = await p2.evaluate(() => ({
      continueState: document.querySelector('.home-continue-card')?.dataset.state,
      continueTitle: document.querySelector('.home-continue-title')?.textContent,
      continueHref: document.querySelector('.home-continue-foot .home-open-button')?.getAttribute('href'),
      continueNote: document.querySelector('.home-continue-state')?.textContent,
      continueRetry: !!document.querySelector('.home-continue-card [data-retry]'),
      cards: Object.fromEntries([...document.querySelectorAll('.home-card')].map(c => [c.dataset.projectId, { state: c.dataset.state, href: c.querySelector('.home-open-button')?.getAttribute('href') || null, text: c.querySelector('.home-state')?.textContent, retry: !!c.querySelector('[data-retry]'), remove: !!c.querySelector('[data-remove]') }])),
      bodyHasOtherIdentity: document.body.innerText.includes('另一个名字') || document.body.innerText.includes('someone-else'),
      openableIds: [...document.querySelectorAll('.home-open-button')].map(a => a.dataset.open)
    }));
    assert.equal(states.continueState, 'valid');
    assert.match(states.continueNote, /原分镜方案已失效/);
    assert.equal(states.continueRetry, true, 'board issue can be re-checked');
    assert.equal(states.continueHref, `/storyboard?project=${B.id}`, 'stale board dropped, no old board leaked');
    assert.notEqual(states.continueTitle, '本机旧标题');
    assert.equal(states.cards['forbidden-id-0001'].state, 'forbidden');
    assert.equal(states.cards['forbidden-id-0001'].href, null);
    assert.equal(states.cards['forbidden-id-0001'].retry, true);
    assert.match(states.cards['forbidden-id-0001'].text, /没有权限/);
    assert.equal(states.cards['mismatch-id-0001'].state, 'mismatch');
    assert.match(states.cards['mismatch-id-0001'].text, /身份已变更/);
    assert.equal(states.cards['mismatch-id-0001'].href, null);
    assert.equal(states.bodyHasOtherIdentity, false);
    assert.equal(states.cards['unknown-id-0001'].state, 'unknown');
    assert.match(states.cards['unknown-id-0001'].text, /无法连接|无法确认/);
    assert.equal(states.cards['unknown-id-0001'].retry, true);
    assert.ok(states.cards['unknown-id-0001'].href, 'unknown allows retry-open while labelled');
    assert.equal(states.cards['missing-id-0001'].state, 'missing');
    assert.match(states.cards['missing-id-0001'].text, /不存在/);
    assert.equal(states.cards['missing-id-0001'].href, null);
    assert.equal(states.cards[A.id].state, 'valid');
    assert.equal(states.cards[A.id].href, `/editing?project=${A.id}&board=${boardA.id}`);
    assert.equal(unknownRequests, 1);
    await p2.locator('.home-card[data-project-id="unknown-id-0001"] [data-retry]').click();
    await p2.waitForFunction(() => document.querySelector('.home-card[data-project-id="unknown-id-0001"]')?.dataset.state === 'unknown');
    await p2.waitForFunction(() => !document.querySelector('.home-card[data-project-id="unknown-id-0001"]')?.dataset.state.includes('checking'));
    assert.ok(unknownRequests >= 2, 'retry re-checks the project');
    await p2.locator('.home-card[data-project-id="missing-id-0001"] [data-remove]').click();
    await p2.waitForTimeout(400);
    assert.equal(await p2.locator('.home-card[data-project-id="missing-id-0001"]').count(), 0);
    assert.equal((await p2.evaluate(() => JSON.parse(localStorage.getItem('framepilot:frameow:recent')))).some(row => row.id === 'missing-id-0001'), false);
    assert.deepEqual(errors2, []);
    await p2.screenshot({ path: shot('42-home-states.png') });
    await c2.close();

    // 8b. 项目可读但方案独立失败：403 去链接并提示重选；503/超时只去掉旧方案、可重试或仅打开项目。
    const c5 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await c5.addInitScript(rows => { try { localStorage.setItem('framepilot:frameow:seen', '1'); localStorage.setItem('framepilot:frameow:recent', JSON.stringify(rows)); } catch (e) {} }, [
      { id: A.id, label: '', stage: 'editing', board: boardA.id, at: now - 1000 },
      { id: B.id, label: '', stage: 'editing', board: boardB.id, at: now - 2000 }
    ]);
    const p5 = await c5.newPage();
    p5.setDefaultTimeout(10000);
    const errors5 = [];
    p5.on('pageerror', error => errors5.push(error.message));
    const boardsUrlA = `**/api/production/projects/${A.id}/storyboards`;
    const boardsUrlB = `**/api/production/projects/${B.id}/storyboards`;
    await p5.route(boardsUrlA, route => route.fulfill({ status: 403, json: { detail: '方案无权读取' } }));
    await p5.route(boardsUrlB, route => route.fulfill({ status: 503, json: { detail: '方案服务暂不可用' } }));
    await p5.goto(base + '/home', { waitUntil: 'domcontentloaded' });
    await p5.waitForFunction(() => document.querySelector('.home-continue-card')?.dataset.state === 'valid');
    await p5.waitForFunction(() => [...document.querySelectorAll('.home-card')].every(c => c.dataset.state !== 'checking'));
    const boardFail = await p5.evaluate(() => ({
      continueHref: document.querySelector('.home-continue-foot .home-open-button')?.getAttribute('href'),
      continueText: document.querySelector('.home-continue-state')?.textContent,
      continueBadge: document.querySelector('.home-state-badge')?.textContent,
      continueRetry: !!document.querySelector('.home-continue-card [data-retry]'),
      card: (() => { const c = document.querySelector('.home-card'); return c ? { href: c.querySelector('.home-open-button')?.getAttribute('href'), text: c.querySelector('.home-state')?.textContent, retry: !!c.querySelector('[data-retry]'), state: c.dataset.state } : null; })(),
      stored: JSON.parse(localStorage.getItem('framepilot:frameow:recent'))
    }));
    assert.equal(boardFail.continueBadge, '已确认');
    assert.equal(boardFail.continueHref, `/editing?project=${A.id}`, 'forbidden board dropped from link');
    assert.match(boardFail.continueText, /无权读取/);
    assert.match(boardFail.continueText, /重新选择方案/);
    assert.equal(boardFail.continueRetry, true);
    assert.equal(boardFail.card.state, 'valid');
    assert.equal(boardFail.card.href, `/editing?project=${B.id}`, 'unverified board dropped from link');
    assert.match(boardFail.card.text, /暂时无法确认上次方案/);
    assert.equal(boardFail.card.retry, true);
    assert.equal(boardFail.stored.find(row => row.id === B.id).board, boardB.id, 'local history keeps its last board');
    // 方案服务恢复后，只读重试可恢复已校验的方案名与链接；不写历史。
    await p5.unroute(boardsUrlB);
    await p5.unroute(boardsUrlA);
    await p5.locator('.home-card [data-retry]').click();
    await p5.waitForFunction(({ id, boardId }) => {
      const card = document.querySelector(`.home-card[data-project-id="${id}"]`);
      return card && card.dataset.state === 'valid' && card.querySelector('.home-open-button')?.getAttribute('href') === `/editing?project=${id}&board=${boardId}`;
    }, { id: B.id, boardId: boardB.id });
    const retried = await p5.evaluate(() => ({
      cardHref: document.querySelector('.home-card .home-open-button')?.getAttribute('href'),
      cardMeta: document.querySelector('.home-card .home-card-meta')?.innerText,
      cardStateText: document.querySelector('.home-card .home-state')?.textContent || '',
      cardRetry: !!document.querySelector('.home-card [data-retry]'),
      continueRetry: !!document.querySelector('.home-continue-card [data-retry]')
    }));
    assert.equal(retried.cardHref, `/editing?project=${B.id}&board=${boardB.id}`);
    assert.match(retried.cardMeta, /方案 钥匙 · V1/);
    assert.equal(retried.cardStateText, '', 'normal state line removed after verified board');
    assert.equal(retried.cardRetry, false);
    assert.equal(retried.continueRetry, true, 'the other row still requires re-checking');
    assert.deepEqual(errors5, []);
    await p5.screenshot({ path: shot('43-home-board-errors.png') });
    await c5.close();

    // 9. 本机存储不可用：提示明确，仍可按编号打开。
    const c3 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await c3.addInitScript(() => {
      try {
        Storage.prototype.getItem = function () { throw new Error('storage blocked'); };
        Storage.prototype.setItem = function () { throw new Error('storage blocked'); };
        Storage.prototype.removeItem = function () { throw new Error('storage blocked'); };
      } catch (e) {}
    });
    const p3 = await c3.newPage();
    p3.setDefaultTimeout(10000);
    const errors3 = [];
    p3.on('pageerror', error => errors3.push(error.message));
    await p3.goto(base + '/home', { waitUntil: 'domcontentloaded' });
    await p3.waitForFunction(() => document.querySelector('#home-main') && document.querySelector('#home-empty')?.hidden === false);
    assert.equal(await p3.locator('#home-notice').isVisible(), true);
    assert.match(await p3.locator('#home-notice').textContent(), /本机记录不可用/);
    assert.equal(await p3.locator('#home-continue').isHidden(), true);
    await p3.locator('#home-open-id').fill(C.id);
    await p3.locator('#home-open-submit').click();
    await p3.waitForURL(url => url.pathname === '/' && url.searchParams.get('project') === C.id);
    assert.deepEqual(errors3, []);
    await c3.close();

    // 10. 390 宽：卡片单列、无横向溢出。
    const c4 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await c4.addInitScript(rows => { try { localStorage.setItem('framepilot:frameow:seen', '1'); localStorage.setItem('framepilot:frameow:recent', JSON.stringify(rows)); } catch (e) {} }, [
      { id: A.id, label: '', stage: 'editing', board: boardA.id, at: now - 1000 },
      { id: B.id, label: '', stage: 'writer', board: '', at: now - 2000 }
    ]);
    const p4 = await c4.newPage();
    await p4.goto(base + '/home', { waitUntil: 'networkidle' });
    await p4.waitForFunction(() => document.querySelector('.home-continue-card')?.dataset.state === 'valid');
    await p4.waitForFunction(() => [...document.querySelectorAll('.home-card')].every(c => c.dataset.state !== 'checking'));
    await p4.waitForTimeout(300);
    assert.equal(await p4.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(await p4.locator('.home-card').count(), 1);
    await p4.screenshot({ path: shot('41-home-390.png') });
    await c4.close();

    console.log('home browser checks passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
