// Run through tests/test_writer_browser.py so each run gets an isolated PostgreSQL database.
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const base = process.env.FRAMEPILOT_UI_URL;
const story = '小禾把唯一的钥匙交给阿林。小禾随后用这把钥匙打开门。';
let browser;

before(async () => {
  assert.ok(base, 'Run via pytest tests/test_writer_browser.py');
  browser = await chromium.launch({headless:true,
    ...(process.env.FRAMEPILOT_CHROME ? {executablePath:process.env.FRAMEPILOT_CHROME} : {})});
});
after(async () => { await browser?.close(); });

test('编剧原按钮直接带入选库和偏好，项目内可清空，原稿不读库',async()=>{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(9000);
  const errors=[], submissions=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{
    if(r.method()==='POST'&&r.url().endsWith('/stream'))submissions.push(r.postDataJSON());
  });
  try{
    await page.goto(base);
    const workspace=page.getByRole('button',{name:'工作区',exact:true});
    if(await workspace.isVisible())await workspace.click();
    if(!await page.locator('#story').isVisible())await page.getByText('创作输入与项目切换',{exact:true}).click();
    const start=page.locator('#knowledge-start');
    await page.locator('#mode').selectOption('direct');
    assert.equal(await start.isVisible(),false);
    await page.locator('#mode').selectOption('collaborative');
    await start.locator('.wk-card>summary').click();
    await start.locator('.wk-manage>summary').click();
    await start.locator('.wk-name').fill('道具资料');
    await start.locator('.wk-name').press('Enter');
    await start.locator('.wk-create').click();
    await start.locator('.wk-result').filter({hasText:'已创建'}).waitFor();
    await start.locator('.wk-title').fill('钥匙清单');
    await start.locator('.wk-body').fill('钥匙是铜制的。');
    await start.locator('.wk-import').click();
    await start.locator('.wk-result').filter({hasText:'已保存'}).waitFor();
    assert.equal(submissions.length,0);
    await start.locator('.wk-sources input').check();
    await start.locator('.wk-priority').fill('钥匙');
    await start.locator('.wk-checks').fill('检查钥匙数量');
    await page.locator('#story').fill(story);
    await page.locator('#create-form button[type=submit]').click();
    await page.locator('.issue-choice').waitFor();
    assert.equal(submissions.length,1);
    assert.equal(submissions[0].knowledge.library_ids.length,1);
    assert.equal(submissions[0].knowledge.checks,'检查钥匙数量');
    assert.equal(await start.locator('.wk-sources input:checked').count(),0);
    const current=page.locator('#writer-knowledge');
    await current.locator('.wk-card>summary').click();
    await current.locator('.wk-sources input:checked').waitFor();
    await current.locator('.wk-history summary').click();
    assert.equal(await current.locator('blockquote').innerText(),'钥匙是铜制的。');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await current.locator('.wk-sources input').uncheck();
    assert.equal(await page.evaluate(()=>window.FramePilotWorkspace.getContext().workspace_dirty),true);
    await refresh(page);
    assert.equal(await current.locator('.wk-sources input').isChecked(),false);
    await current.locator('.wk-checks').fill('');
    await current.locator('.wk-priority').fill('');
    await page.locator('#feedback').fill('保留铜钥匙');
    await Promise.all([page.waitForResponse(r=>r.url().endsWith('/resume/stream')),page.locator('#clarify').click()]);
    await current.locator('.wk-card>summary').filter({hasText:'未启用'}).waitFor();
    assert.deepEqual(submissions[1].knowledge,{});
    assert.deepEqual(errors,[]);
  }finally{await page.close();}
});

async function create(page, input=story) {
  const workspace=page.getByRole('button',{name:'工作区',exact:true});
  if(await workspace.isVisible())await workspace.click();
  if(!await page.locator('#story').isVisible())await page.getByText('创作输入与项目切换',{exact:true}).click();
  await page.locator('#story').fill(input);
  await page.locator('#create-form button[type=submit]').click();
  await page.locator('.issue-choice').waitFor();
  return page.locator('#project-id').inputValue();
}
async function refresh(page) {
  await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/versions') && r.request().method()==='GET'),
    page.locator('#refresh').click(),
  ]);
}
async function load(page, id) {
  const workspace=page.getByRole('button',{name:'工作区',exact:true});
  if(await workspace.isVisible())await workspace.click();
  if(!await page.locator('#project-id').isVisible())await page.getByText('创作输入与项目切换',{exact:true}).click();
  await page.locator('#project-id').fill(id);
  await Promise.all([
    page.waitForResponse(r => r.url().endsWith(`/api/projects/${id}/versions`)),
    page.locator('#load-form button').click(),
  ]);
}

test('项目意见隔离，返回原项目恢复自己的意见', async () => {
  const page=await browser.newPage();
  try {
    await page.goto(base);
    const original=await create(page);
    await page.locator('#feedback').fill('仅属于原项目的修改要求');
    await create(page, '另一个故事：'+story);
    assert.equal(await page.locator('#feedback').inputValue(), '');
    await page.locator('#feedback').fill('第二个项目自己的要求');
    await load(page, original);
    assert.equal(await page.locator('#feedback').inputValue(), '仅属于原项目的修改要求');
  } finally { await page.close(); }
});

test('刷新与重新载入后保留同一暂停点的逐条方案', async () => {
  const page=await browser.newPage();
  try {
    await page.goto(base);
    const id=await create(page);
    await page.locator('.issue-choice').selectOption('replace');
    await page.locator('.issue-replacement').fill('只补充归还钥匙，不修改其他句子');
    await page.locator('#feedback').fill('保持温暖结尾');
    await refresh(page);
    assert.equal(await page.locator('.issue-choice').inputValue(), 'replace');
    assert.equal(await page.locator('.issue-replacement').inputValue(), '只补充归还钥匙，不修改其他句子');
    assert.equal(await page.locator('#feedback').inputValue(), '保持温暖结尾');
    await page.reload();
    await load(page,id);
    assert.equal(await page.locator('.issue-choice').inputValue(), 'replace');
    assert.equal(await page.locator('.issue-replacement').inputValue(), '只补充归还钥匙，不修改其他句子');
  } finally { await page.close(); }
});

test('桌面和手机的底部校验提示可见且获得焦点', async () => {
  for (const viewport of [{width:1440,height:1000},{width:390,height:844}]) {
    const page=await browser.newPage({viewport});
    try {
      await page.goto(base);
      await create(page);
      await page.locator('.issue-choice').selectOption('adopt');
      await page.locator('#clarify').click();
      assert.equal(await page.locator('#action-message').count(),1);
      assert.match(await page.locator('#action-message').innerText(), /仅澄清不能采用修改建议/);
      const bounds=await page.locator('#action-message').boundingBox();
      assert.ok(bounds && bounds.y>=0 && bounds.y+bounds.height<=viewport.height);
      assert.equal(await page.locator('#action-message').evaluate(e=>e===document.activeElement),true);
      if(process.env.FRAMEPILOT_UI_ARTIFACTS){
        fs.mkdirSync(process.env.FRAMEPILOT_UI_ARTIFACTS,{recursive:true});
        await page.screenshot({path:path.join(process.env.FRAMEPILOT_UI_ARTIFACTS,`validation-${viewport.width}.png`)});
      }
    } finally { await page.close(); }
  }
});

test('成功提交后不会把上一暂停点意见恢复到新版本', async () => {
  const page=await browser.newPage();
  try {
    await page.goto(base);
    await create(page);
    await page.locator('.issue-choice').selectOption('replace');
    await page.locator('.issue-replacement').fill('补充钥匙归还过程');
    await page.locator('#feedback').fill('只改这一处');
    await page.locator('#revise').click();
    await page.waitForFunction(()=>document.querySelector('#summary').textContent.includes('版本 2'));
    await page.locator('#refresh').waitFor({state:'visible'});
    // Wait until render's version lookup finishes and busy() re-enables controls.
    await page.waitForFunction(()=>!document.querySelector('#refresh').disabled);
    assert.equal(await page.locator('#feedback').inputValue(),'');
    assert.equal(await page.locator('.issue-choice').inputValue(),'');
    await refresh(page);
    assert.equal(await page.locator('.issue-choice').inputValue(),'');
    assert.equal(await page.locator('.issue-replacement').inputValue(),'');
  } finally { await page.close(); }
});

test('仅澄清不增加正文版本，但新暂停点不恢复已提交意见', async () => {
  const page=await browser.newPage();
  try {
    await page.goto(base);
    const id=await create(page);
    const previous=await (await page.request.get(`${base}/api/projects/${id}`)).json();
    await page.locator('.issue-choice').selectOption('keep');
    await page.locator('.issue-replacement').fill('这是后续才揭示的伏笔');
    await page.locator('#feedback').fill('仅解释设定，保留原稿');
    await Promise.all([
      page.waitForResponse(r=>r.url().endsWith(`/api/projects/${id}/versions`)),
      page.locator('#clarify').click(),
    ]);
    await page.waitForFunction(()=>!document.querySelector('#refresh').disabled);
    const current=await (await page.request.get(`${base}/api/projects/${id}`)).json();
    assert.equal(current.state.version,previous.state.version);
    assert.equal(current.state.draft,previous.state.draft);
    assert.notEqual(current.interrupt.id,previous.interrupt.id);
    assert.equal(await page.locator('#feedback').inputValue(),'');
    assert.equal(await page.locator('.issue-choice').inputValue(),'');
    await refresh(page);
    assert.equal(await page.locator('.issue-replacement').inputValue(),'');
  } finally { await page.close(); }
});
