const assert = require('node:assert/strict');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({headless: true, executablePath: process.env.FRAMEPILOT_CHROME || undefined});
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.FRAMEPILOT_REVIEW_UI_URL);
    const workspace = page.getByRole('button', {name: '工作区', exact: true});
    if (await workspace.isVisible()) await workspace.click();
    await page.getByRole('button', {name: '视频与检查', exact: true}).click();
    await page.getByText('AI 视频审核', {exact: true}).click();
    await page.getByLabel('前镜或单镜候选').selectOption(process.env.FRAMEPILOT_REVIEW_UI_RUN);
    const endpoint = process.env.FRAMEPILOT_REVIEW_UI_API;
    const submission = page.waitForResponse(response => response.url() === endpoint && response.request().method() === 'POST');
    await page.getByRole('button', {name: '提交 AI 审核', exact: true}).click();
    assert.equal((await submission).status(), 201);
    const panel = page.locator('#semantic-review');
    const finding = panel.getByText(/测试发现：钥匙换手/);
    const refresh = panel.getByRole('button', {name: '刷新 AI 审核记录'});
    const deadline = Date.now() + 10000;
    while (!(await finding.isVisible())) {
      assert.ok(Date.now() < deadline, `未显示审核结果 ${await panel.innerText()}`);
      await refresh.click();
      await delay(200);
    }
    await page.waitForFunction(() => document.querySelector('#video-runs video')?.readyState >= 2);
    await page.getByRole('button', {name: '定位 shot-1 0.300 秒'}).click();
    await page.waitForFunction(() => {
      const video = document.querySelector('#video-runs video');
      return video && !video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - .3) < .05;
    });
    await page.getByRole('button', {name: '检查视频', exact: true}).click();
    await page.locator('#video-runs [data-content-status="pending"]').waitFor();
    await page.locator('#video-runs .video-inspection-form select').first().selectOption('reviewed');
    await page.getByLabel('审核补充说明').fill('已现场核对 AI 提示的时间。');
    await page.locator('#video-runs [data-video-action="note"]').click();
    await page.locator('#video-runs [data-content-status="reviewed"]').waitFor();
    assert.equal(await page.getByRole('button', {name: '选用此视频', exact: true}).count(), 1);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
