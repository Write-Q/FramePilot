const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.FRAMEPILOT_UI_URL;
const deepLinkStory = '小禾把唯一的钥匙交给阿林。小禾随后用这把钥匙打开门。';
const recent = page => page.evaluate(() => JSON.parse(localStorage.getItem('framepilot:frameow:recent') || '[]'));
const waitRecent = (page, id, stage, board) => page.waitForFunction(({ id, stage, board }) => {
  try {
    const rows = JSON.parse(localStorage.getItem('framepilot:frameow:recent') || '[]');
    const row = rows.find(x => x.id === id);
    if (!row || row.stage !== stage) return false;
    return board === undefined || row.board === board;
  } catch { return false; }
}, { id, stage, board });

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.FRAMEPILOT_CHROME });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('framepilot:frameow:seen', '1'); } catch (e) {} });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const post = async (path, data) => {
      const response = await page.request.post(base + path, { data });
      assert.ok(response.ok(), `${path} -> ${response.status()} ${await response.text()}`);
      return response.json();
    };
    const createProject = async () => {
      const project = await post('/api/projects', { story: deepLinkStory });
      await post(`/api/projects/${project.id}/resume`, { action: 'confirm', version: 1, interrupt_id: project.interrupt.id });
      return project;
    };
    const A = await createProject();
    const B = await createProject();
    const profile = await post('/api/production/model-profiles', {
      name: '最近记录分镜', model: 'story-test', adapter: 'openai_chat', purpose: 'text', base_url: 'https://example.test/v1'
    });
    const createBoard = async (project, key) => {
      const run = await post(`/api/production/projects/${project.id}/storyboard-runs`, {
        source_version: 1, profile: { profile_id: profile.id, version: profile.version }, target_shots: 1, idempotency_key: key
      });
      assert.equal(run.status, 'succeeded', JSON.stringify(run.error || run));
      const boards = await (await page.request.get(base + `/api/production/projects/${project.id}/storyboards`)).json();
      return boards[0];
    };
    const boardA = await createBoard(A, 'recent-board-key-a-0001');
    const boardB = await createBoard(B, 'recent-board-key-b-0001');

    // 1. 真实加载创作板后记录项目，标题来自真实项目状态而非“未说明”。
    await page.goto(base + `/storyboard?project=${A.id}&board=${boardA.id}`, { waitUntil: 'networkidle' });
    await waitRecent(page, A.id, 'board', boardA.id);
    const first = await recent(page);
    assert.equal(first[0].id, A.id);
    assert.equal(first[0].board, boardA.id);
    assert.ok(first[0].label && first[0].label !== '未说明', 'recent label should be a real title');
    assert.equal(first[0].stage, 'board');

    // 2. 项目下拉里的「打开项目资料库」必须带当前有效 board。
    await page.locator('.fw-project-chip').click();
    await page.waitForTimeout(250);
    const menuData = await page.evaluate(() => [...document.querySelectorAll('.fw-popover .fw-menu-item')]
      .find(a => a.textContent.includes('打开项目资料库'))?.getAttribute('href'));
    assert.match(menuData || '', new RegExp(`project=${A.id}.*board=${boardA.id}`), 'project menu data link should keep board');
    await page.keyboard.press('Escape');

    // 3. 访问 B 后回到 A：A 在首位且只出现一次；最近记录各自携带自己的 board。
    await page.goto(base + `/storyboard?project=${B.id}&board=${boardB.id}`, { waitUntil: 'networkidle' });
    await waitRecent(page, B.id, 'board', boardB.id);
    await page.goto(base + `/storyboard?project=${A.id}&board=${boardA.id}`, { waitUntil: 'networkidle' });
    await page.waitForFunction(id => {
      const rows = JSON.parse(localStorage.getItem('framepilot:frameow:recent') || '[]');
      return rows[0]?.id === id;
    }, A.id);
    const ordered = await recent(page);
    assert.equal(ordered.filter(row => row.id === A.id).length, 1, 'A appears once');
    assert.equal(ordered[0].id, A.id, 'A is first after returning');
    assert.equal(ordered[1].id, B.id);

    // 4. 下拉最近列表：B 的链接带 B 自己的 board，不残留 A 的 board；点击后线程不能复用 A 的旧 thread。
    await page.locator('.fw-project-chip').click();
    await page.waitForTimeout(250);
    const recentLinks = await page.evaluate(() => [...document.querySelectorAll('.fw-recent a')].map(a => a.getAttribute('href')));
    assert.equal(recentLinks.length, 1);
    assert.match(recentLinks[0], new RegExp(`project=${B.id}.*board=${boardB.id}`));
    assert.ok(!recentLinks[0].includes(boardA.id));
    const oldThread = new URL(page.url()).searchParams.get('thread');
    await page.locator('.fw-recent a').first().click();
    await page.waitForURL(url => url.pathname === '/storyboard' && url.searchParams.get('project') === B.id);
    await page.waitForTimeout(900);
    const switched = new URL(page.url());
    assert.equal(switched.searchParams.get('board'), boardB.id, 'switch project by recent keeps only that project board');
    const newThread = switched.searchParams.get('thread');
    assert.ok(!oldThread || newThread !== oldThread, 'thread must not be reused across projects');

    // 5. 失效或无权限的访问不应写入/推进最近记录。
    const beforeInvalid = await recent(page);
    await page.goto(base + `/editing?project=${A.id}&board=missing-board-id`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#board-picker');
    assert.deepEqual((await recent(page)).map(row => [row.id, row.at]), beforeInvalid.map(row => [row.id, row.at]), 'invalid board must not touch recent');
    await page.goto(base + `/?project=missing-project-id`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(900);
    assert.deepEqual((await recent(page)).map(row => [row.id, row.at]), beforeInvalid.map(row => [row.id, row.at]), 'missing project must not touch recent');

    // 6. 剪辑成功加载后记录编辑阶段；刷新后仍在首位且只有一条。
    await page.goto(base + `/editing?project=${A.id}&board=${boardA.id}`, { waitUntil: 'networkidle' });
    await waitRecent(page, A.id, 'editing', boardA.id);
    await page.waitForTimeout(700);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);
    const afterEditing = await recent(page);
    assert.equal(afterEditing.filter(row => row.id === A.id).length, 1);
    assert.equal(afterEditing[0].id, A.id);
    assert.equal(afterEditing[0].stage, 'editing');
    assert.equal(afterEditing[0].board, boardA.id);

    // 7. 回到编剧：阶段归一化 writer + 标题仍有效。
    await page.goto(base + `/?project=${A.id}`, { waitUntil: 'networkidle' });
    await waitRecent(page, A.id, 'writer');
    const writerRow = (await recent(page))[0];
    assert.equal(writerRow.stage, 'writer');
    assert.equal(writerRow.board, '');
    assert.ok(writerRow.label && writerRow.label !== '未说明');

    console.log('recent+project-menu browser checks passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
