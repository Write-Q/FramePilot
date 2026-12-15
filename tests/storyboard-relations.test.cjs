const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const evidenceDir = process.env.FRAMEPILOT_EVIDENCE_DIR || '.runtime/frameow-evidence';
fs.mkdirSync(evidenceDir, { recursive: true });
const shot = name => path.join(evidenceDir, name);
const assert = require('node:assert/strict');
const base = process.env.FRAMEPILOT_UI_URL;
const story = '小禾把唯一的钥匙交给阿林。小禾随后用这把钥匙打开门。';

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.FRAMEPILOT_CHROME });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('framepilot:frameow:seen', '1'); } catch (e) {} });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    page.on('dialog', dialog => dialog.accept());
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
    const profile = await post('/api/production/model-profiles', {
      name: '关系视图分镜', model: 'story-test', adapter: 'openai_chat', purpose: 'text', base_url: 'https://example.test/v1'
    });
    const run = await post(`/api/production/projects/${A.id}/storyboard-runs`, {
      source_version: 1, profile: { profile_id: profile.id, version: profile.version }, target_shots: 3, idempotency_key: 'relations-board-key-0001'
    });
    assert.equal(run.status, 'succeeded', JSON.stringify(run.error || run));
    const boardA = (await (await page.request.get(base + `/api/production/projects/${A.id}/storyboards`)).json())[0];
    const contentA = boardA.content;
    assert.equal(contentA.shots.length, 3);
    // 修订出 V2，用于验证历史版本只读与“生成后修订”提示。
    const revised = await post(`/api/production/projects/${A.id}/storyboards/${boardA.id}/versions`, {
      expected_version: 1, content: { ...contentA, title: '钥匙（修订）' }
    });
    assert.equal(revised.version, 2);
    // 手工创建方案：不应显示任何生成时参考资料。
    const manualBoard = await post(`/api/production/projects/${B.id}/storyboards`, { source_version: 1, content: contentA });

    const relationUrl = base + `/storyboard?project=${A.id}&board=${boardA.id}`;
    const writes = [];
    page.on('request', request => {
      if (!['GET', 'HEAD'].includes(request.method()) && !request.url().includes('/api/assistant/')) writes.push(request.method() + ' ' + request.url());
    });
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    // 1. 默认仍是参数编辑；切到关系视图。
    await page.goto(relationUrl, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);
    assert.equal(await page.evaluate(() => window.StoryboardRelations?.mode()), 'edit');
    assert.equal(await page.locator('#board').getAttribute('data-board-view'), 'edit');
    await page.locator('#board-view-switch button[data-view="relations"]').click();
    await page.waitForFunction(() => document.querySelector('#relation-state')?.textContent.includes('第 1 / 3 镜'));
    await page.waitForFunction(() => document.querySelector('#relation-evidence [data-relation-evidence-state]')?.dataset.relationEvidenceState !== 'loading');
    const first = await page.evaluate(() => ({
      title: document.querySelector('#relation-title')?.textContent,
      state: document.querySelector('#relation-state')?.textContent,
      quote: document.querySelector('#relation-evidence [data-relation-quote], #relation-evidence .relation-quote')?.innerText,
      evidenceState: document.querySelector('#relation-evidence [data-relation-evidence-state]')?.dataset.relationEvidenceState,
      evidenceText: document.querySelector('#relation-evidence [data-relation-evidence-state]')?.textContent,
      mediaKind: document.querySelector('#relation-media')?.dataset.relationMediaKind,
      endpoints: [...document.querySelectorAll('#relation-neighbors .relation-endpoint')].map(n => n.textContent),
      nextKey: document.querySelector('#relation-neighbors [data-relation-neighbor="next"]')?.dataset.shotKey
    }));
    assert.match(first.title, /关系视图 · 钥匙（修订）/);
    assert.match(first.quote || '', /钥匙交给阿林|小禾把唯一的钥匙交给阿林/);
    assert.equal(first.evidenceState, 'empty');
    assert.match(first.evidenceText, /生成运行/);
    assert.match(first.evidenceText, /之后的修订/);
    assert.equal(first.mediaKind, 'none');
    assert.deepEqual(first.endpoints, ['已是首镜 · 无前镜']);
    assert.equal(first.nextKey, 'shot-2');
    const desktopGeometry = await page.evaluate(() => {
      const media = document.querySelector('#relation-media').getBoundingClientRect();
      const edit = document.querySelector('#relation-view [data-relation-action="edit"]').getBoundingClientRect();
      const hit = document.elementFromPoint(media.left + media.width / 2, media.top + media.height / 2);
      return {
        media: { top: Math.round(media.top), bottom: Math.round(media.bottom), height: Math.round(media.height) },
        edit: { top: Math.round(edit.top), bottom: Math.round(edit.bottom) },
        hitStage: !!(hit && hit.closest && hit.closest('#relation-stage')),
        drawerVisible: getComputedStyle(document.querySelector('#relation-drawer')).display !== 'none',
        toolsHidden: getComputedStyle(document.querySelector('.studio-tools')).display === 'none',
        overflow: document.documentElement.scrollWidth > innerWidth
      };
    });
    assert.equal(desktopGeometry.overflow, false);
    assert.equal(desktopGeometry.hitStage, true, `desktop preview centre hits the shot stage ${JSON.stringify(desktopGeometry)}`);
    assert.equal(desktopGeometry.media.top < 620 && desktopGeometry.media.bottom <= 900, true, `desktop preview is pulled up and visible ${JSON.stringify(desktopGeometry)}`);
    assert.equal(desktopGeometry.edit.top >= 0 && desktopGeometry.edit.bottom <= 900, true);
    assert.equal(desktopGeometry.drawerVisible, false);
    assert.equal(desktopGeometry.toolsHidden, true);
    await page.screenshot({ path: shot('31-relations-1440.png') });

    // 2. 方向键切镜、首尾边界、邻镜点击；选镜复用原逻辑。
    await page.locator('#relation-stage').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('.relation-index')?.textContent === '镜 02 / 03');
    assert.equal(await page.locator('#shots .shot-card').nth(1).getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('.relation-index')?.textContent === '镜 03 / 03');
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#relation-neighbors .relation-endpoint')].map(n => n.textContent)), ['已是尾镜 · 无后镜']);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('.relation-index').textContent(), '镜 03 / 03');
    assert.match(await page.locator('#relation-announce').textContent(), /已是最后一镜/);
    await page.locator('#relation-neighbors [data-relation-neighbor="prev"]').click();
    await page.waitForFunction(() => document.querySelector('.relation-index')?.textContent === '镜 02 / 03');
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => document.querySelector('.relation-index')?.textContent === '镜 01 / 03');

    // 3. 未保存修改在切换视图后保留，关系视图明确标草稿。
    await page.locator('#board-view-switch button[data-view="edit"]').click();
    await page.waitForTimeout(350);
    assert.equal(await page.locator('#board').getAttribute('data-board-view'), 'edit');
    await page.locator('#edit-title').fill('未保存草稿标题');
    await page.waitForTimeout(300);
    await page.locator('#board-view-switch button[data-view="relations"]').click();
    await page.waitForFunction(() => document.querySelector('#relation-title')?.textContent.includes('未保存草稿标题'));
    const dirty = await page.evaluate(() => ({
      state: document.querySelector('#relation-state')?.textContent,
      chips: [...document.querySelectorAll('.relation-shot-head .relation-chip')].map(n => n.textContent),
      hint: document.querySelector('.relation-stage-body > .relation-hint')?.textContent
    }));
    assert.match(dirty.state, /未保存修改/);
    assert.ok(dirty.chips.includes('草稿 · 未保存'));
    assert.match(dirty.hint, /已保存的 V2/);
    await page.locator('#board-view-switch button[data-view="edit"]').click();
    await page.waitForTimeout(350);
    assert.equal(await page.locator('#edit-title').inputValue(), '未保存草稿标题');

    // 4. 参数校验不通过时，关系视图阻止切镜并给出可见提示。
    await page.locator('#edit-duration_ms').fill('');
    await page.waitForTimeout(300);
    await page.locator('#board-view-switch button[data-view="relations"]').click();
    await page.waitForFunction(() => document.querySelector('#relation-state')?.textContent.includes('第 1 / 3 镜'));
    await page.locator('#relation-stage').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(400);
    assert.equal(await page.locator('.relation-index').textContent(), '镜 01 / 03');
    assert.match(await page.locator('#relation-notice').textContent(), /未通过校验/);
    assert.equal(await page.locator('#relation-notice').isVisible(), true);
    await page.locator('#board-view-switch button[data-view="edit"]').click();
    await page.locator('#edit-duration_ms').fill('4');
    await page.waitForTimeout(300);

    // 5. 只读历史版本：切到 V1 后关系视图标历史只读；素材不可采用。
    await page.locator('#history-version').selectOption('1');
    await page.waitForFunction(() => document.querySelector('#board-version')?.textContent === 'V1');
    await page.waitForTimeout(600);
    await page.locator('#board-view-switch button[data-view="relations"]').click();
    await page.waitForFunction(() => document.querySelector('#relation-state')?.textContent.includes('历史版本 V1 · 只读'));
    const historyChips = await page.evaluate(() => [...document.querySelectorAll('.relation-shot-head .relation-chip')].map(n => n.textContent));
    assert.ok(historyChips.includes('历史版本 V1 · 只读'));
    await page.screenshot({ path: shot('36-relations-history-readonly.png') });
    await page.locator('#board-view-switch button[data-view="edit"]').click();
    await page.locator('#history-version').selectOption('2');
    await page.waitForFunction(() => document.querySelector('#board-version')?.textContent === 'V2');

    // 6. 关系视图内所有操作不产生写请求（切镜、切视图、切页签、滚轮）。
    assert.deepEqual(writes, [], 'relation view must not submit writes');
    assert.deepEqual(pageErrors, []);

    // 7. 收起助手扩大主区。
    await page.locator('#board-view-switch button[data-view="relations"]').click();
    await page.waitForFunction(() => document.querySelector('#relation-state')?.textContent.includes('第 1 / 3 镜'));
    await page.waitForTimeout(500);
    const collapse = page.locator('#relation-view [data-relation-action="collapse-assistant"]');
    assert.equal(await collapse.isVisible(), true);
    await collapse.click();
    await page.waitForFunction(() => document.querySelector('#studio-root')?.classList.contains('studio-assistant-collapsed'));
    await page.waitForTimeout(300);
    assert.equal(await collapse.isHidden(), true);
    await ctx.close();

    // 8. 生成时资料快照 + 选用视频 + 已有视觉参考 + 邻镜缩略图（只读接口用路由替身，不改业务状态）。
    const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await c2.addInitScript(() => { try { localStorage.setItem('framepilot:frameow:seen', '1'); } catch (e) {} });
    const p2 = await c2.newPage();
    const gets = [];
    p2.on('request', request => { if (request.method() === 'GET' && /media-runs|video-runs/.test(request.url())) gets.push(request.url()); });
    const currentBoard = await (await p2.request.get(base + `/api/production/projects/${A.id}/storyboards/${boardA.id}`)).json();
    await p2.route('**/storyboard-runs', route => route.fulfill({ json: [{
      id: currentBoard.provenance.run_id, project_id: A.id, status: 'succeeded', usage: { total_tokens: 42 }, error: '',
      manifest: { project_evidence: [{ title: '钥匙保管说明', version: 2, ordinal: 1, quote: '小禾把唯一的钥匙交给阿林。' }], request: { source_version: 1, profile: { version: 1 } } },
      board: { id: boardA.id, version: 1 }, created_at: '2026-12-13T10:00:00+08:00'
    }, {
      id: 'other-run', project_id: A.id, status: 'succeeded', usage: { total_tokens: 1 }, error: '',
      manifest: { project_evidence: [{ title: '不应被采用的资料', version: 9, ordinal: 9, quote: '其他运行的快照' }], request: { source_version: 1, profile: { version: 1 } } },
      board: { id: boardA.id, version: 1 }
    }] }));
    await p2.route('**/media-runs?version=2', route => route.fulfill({ json: { runs: [
      { id: 'm1', shot_key: 'shot-1', version: 2, selected: true, frame_role: 'first', media_url: '/static/brand/frameow-app.svg', applicable: false, status: 'succeeded' },
      { id: 'm2', shot_key: 'shot-1', version: 2, selected: true, frame_role: 'last', media_url: '/static/brand/frameow-app.svg', applicable: false, status: 'succeeded' },
      { id: 'm3', shot_key: 'shot-2', version: 2, selected: true, frame_role: 'first', media_url: '/static/brand/frameow-app.svg', applicable: false, status: 'succeeded' }
    ] } }));
    await p2.route('**/video-runs?version=2', route => route.fulfill({ json: { runs: [
      { id: 'v1', shot_key: 'shot-1', version: 2, selected: true, applicable: false, status: 'succeeded', media_url: '/static/brand/splash/frameow-quick.mp4', output: { metadata: { duration_ms: 1800 } } }
    ] } }));
    await p2.goto(relationUrl, { waitUntil: 'networkidle' });
    await p2.waitForTimeout(1000);
    await p2.locator('#board-view-switch button[data-view="relations"]').click();
    await p2.waitForFunction(() => document.querySelector('#relation-evidence [data-relation-evidence-state]')?.dataset.relationEvidenceState === 'snapshot');
    await p2.waitForFunction(() => !!document.querySelector('#relation-media video'));
    await p2.waitForFunction(() => document.querySelector('#relation-video-duration')?.textContent.includes('实测'));
    const media = await p2.evaluate(() => ({
      refs: [...document.querySelectorAll('#relation-evidence .relation-ref-item')].map(n => n.innerText),
      visual: document.querySelectorAll('#relation-evidence .relation-ref-figure').length,
      mediaKind: document.querySelector('#relation-media')?.dataset.relationMediaKind,
      videoDur: document.querySelector('#relation-video-duration')?.textContent,
      nextThumb: !!document.querySelector('#relation-neighbors [data-relation-neighbor="next"] img')
    }));
    assert.equal(media.refs.length, 1);
    assert.match(media.refs[0], /钥匙保管说明/);
    assert.ok(!media.refs.join(' ').includes('不应被采用的资料'));
    assert.equal(media.visual, 2);
    assert.equal(media.mediaKind, 'video');
    assert.match(media.videoDur, /1\.80 秒/);
    assert.equal(media.nextThumb, true);
    assert.equal(await p2.locator('#relation-evidence [data-relation-block="reference"] [data-relation-evidence-state]').textContent().then(t => t.includes('之后的修订')), true);

    // 9. 去审查 / 回镜头页签 / 返回参数编辑；回镜头时刷新只读数据。
    const beforeGets = gets.length;
    await p2.locator('#relation-view [data-relation-action="review"]').click();
    await p2.waitForTimeout(700);
    assert.equal(await p2.locator('.studio-stage-tabs button').nth(1).getAttribute('aria-pressed'), 'true');
    assert.equal(await p2.locator('#model-review-panel').isVisible(), true);
    await p2.locator('.studio-stage-tabs button').nth(0).click();
    await p2.waitForFunction(() => document.querySelector('#relation-view')?.getClientRects().length > 0);
    await p2.waitForTimeout(900);
    assert.ok(gets.length > beforeGets, 'returning to the shot tab refreshes relation data');
    await p2.locator('#relation-view [data-relation-action="edit"]').click();
    await p2.waitForTimeout(400);
    assert.equal(await p2.locator('#board').getAttribute('data-board-view'), 'edit');
    await p2.screenshot({ path: shot('34-relations-media-snapshot.png') });
    await c2.close();

    // 10. 390 / 320 宽：单镜头优先 + 底部抽屉（依据 / 邻镜），首屏预览不被抽屉遮挡。
    for (const [width, height] of [[390, 844], [320, 700]]) {
      const c3 = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
      await c3.addInitScript(() => { try { localStorage.setItem('framepilot:frameow:seen', '1'); localStorage.setItem('framepilot:frameow:mobile', 'workspace'); } catch (e) {} });
      const p3 = await c3.newPage();
      const errors3 = [];
      p3.on('pageerror', error => errors3.push(error.message));
      await p3.goto(relationUrl, { waitUntil: 'networkidle' });
      await p3.waitForTimeout(1500);
      await p3.getByRole('button', { name: '工作区' }).first().click();
      await p3.waitForTimeout(400);
      await p3.locator('#board-view-switch button[data-view="relations"]').click();
      await p3.waitForFunction(() => document.querySelector('#relation-state')?.textContent.includes('第 1 / 3 镜'));
      await p3.waitForTimeout(650);
      const geometry = () => p3.evaluate(() => {
        const media = document.querySelector('#relation-media').getBoundingClientRect();
        const drawer = document.querySelector('#relation-drawer').getBoundingClientRect();
        const edit = document.querySelector('#relation-view [data-relation-action="edit"]').getBoundingClientRect();
        const hit = document.elementFromPoint(media.left + media.width / 2, media.top + media.height / 2);
        return {
          media: { top: Math.round(media.top), bottom: Math.round(media.bottom), height: Math.round(media.height) },
          drawerTop: Math.round(drawer.top), edit: { top: Math.round(edit.top), bottom: Math.round(edit.bottom) },
          hitStage: !!(hit && hit.closest && hit.closest('#relation-stage')),
          previewVisible: media.top >= 0 && media.bottom <= innerHeight + 1 && media.height > 40,
          aboveDrawer: media.bottom <= drawer.top + 1,
          actionsVisible: edit.top >= 0 && edit.bottom <= innerHeight,
          overflow: document.documentElement.scrollWidth > innerWidth
        };
      });
      const first = await geometry();
      assert.equal(first.overflow, false, `${width}: no horizontal overflow`);
      assert.equal(first.previewVisible, true, `${width}: preview visible on first entry ${JSON.stringify(first)}`);
      assert.equal(first.aboveDrawer, true, `${width}: collapsed drawer must not cover the preview ${JSON.stringify(first)}`);
      assert.equal(first.hitStage, true, `${width}: preview centre hits the shot stage ${JSON.stringify(first)}`);
      assert.equal(first.actionsVisible, true, `${width}: edit/review actions visible on first entry ${JSON.stringify(first)}`);
      assert.equal(await p3.locator('#relation-drawer').isVisible(), true);
      assert.equal(await p3.evaluate(() => getComputedStyle(document.querySelector('#relation-evidence')).display), 'none');
      await p3.screenshot({ path: shot(`33-relations-${width}-first.png`) });
      // 切镜后仍在首屏可见、中心命中镜头。
      await p3.locator('#relation-stage').focus();
      await p3.keyboard.press('ArrowRight');
      await p3.waitForFunction(() => document.querySelector('#relation-state')?.textContent.includes('第 2 / 3 镜'));
      await p3.waitForTimeout(550);
      const switched = await geometry();
      assert.equal(switched.previewVisible && switched.aboveDrawer && switched.hitStage && switched.actionsVisible, true, `${width}: preview after shot switch ${JSON.stringify(switched)}`);
      // 展开依据 / 邻镜，再收起；收起后预览与主要操作回到可见区。
      await p3.locator('#relation-drawer [data-relation-tab="evidence"]').click();
      await p3.waitForTimeout(350);
      assert.equal(await p3.locator('#relation-drawer-evidence').isVisible(), true);
      await p3.screenshot({ path: shot(`33-relations-${width}-drawer.png`) });
      await p3.locator('#relation-drawer [data-relation-tab="neighbors"]').click();
      await p3.waitForTimeout(350);
      assert.equal(await p3.locator('#relation-drawer-neighbors [data-relation-neighbor="next"]').isVisible(), true);
      await p3.locator('#relation-drawer [data-relation-action="drawer-toggle"]').click();
      await p3.waitForTimeout(550);
      assert.equal(await p3.locator('#relation-drawer-neighbors').isHidden(), true);
      const closed = await geometry();
      assert.equal(closed.previewVisible && closed.aboveDrawer && closed.hitStage && closed.actionsVisible && !closed.overflow, true, `${width}: preview after closing drawer ${JSON.stringify(closed)}`);
      assert.deepEqual(errors3, []);
      await c3.close();
    }

    // 11. 手工方案：不显示生成时参考资料，也不借用任何运行记录。
    const c4 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await c4.addInitScript(() => { try { localStorage.setItem('framepilot:frameow:seen', '1'); } catch (e) {} });
    const p4 = await c4.newPage();
    await p4.goto(base + `/storyboard?project=${B.id}&board=${manualBoard.id}`, { waitUntil: 'networkidle' });
    await p4.waitForTimeout(1200);
    await p4.locator('#board-view-switch button[data-view="relations"]').click();
    await p4.waitForFunction(() => document.querySelector('#relation-evidence [data-relation-evidence-state]')?.dataset.relationEvidenceState === 'manual');
    const manual = await p4.evaluate(() => ({
      state: document.querySelector('#relation-evidence [data-relation-evidence-state]')?.dataset.relationEvidenceState,
      text: document.querySelector('#relation-evidence [data-relation-evidence-state]')?.textContent,
      refs: document.querySelectorAll('#relation-evidence .relation-ref-item').length
    }));
    assert.equal(manual.state, 'manual');
    assert.match(manual.text, /手工创建/);
    assert.equal(manual.refs, 0);
    await c4.close();

    console.log('storyboard relations browser checks passed');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
