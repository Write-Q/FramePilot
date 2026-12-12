const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.FRAMEPILOT_CHROME});
  try {
    const home = await browser.newPage();
    home.setDefaultTimeout(8000);
    await home.goto(process.env.FRAMEPILOT_UI_URL);
    const response = await home.request.post(process.env.FRAMEPILOT_UI_URL+'/api/projects',
      {data:{mode:'direct', story:'小狐狸在北门等待开馆。'}});
    const {id} = await response.json();
    assert.ok(id);
    await home.click('.studio-tools > summary');
    await home.locator('#project-id').fill(id);
    await home.locator('#load-form').evaluate(form=>form.requestSubmit());
    const [page] = await Promise.all([home.waitForEvent('popup'), home.click('#data-link')]);
    page.setDefaultTimeout(8000);
    const body = '🌲'.repeat(480)+'北门每天九点开馆';
    await page.setInputFiles('#file',{name:'展馆.md',mimeType:'text/markdown',buffer:Buffer.from(body)});
    await page.waitForFunction(()=>document.getElementById('title').value==='展馆.md');
    await page.click('#importer button');
    await page.waitForSelector('#sources li');
    assert.match(await page.textContent('#settings'), /1024/);
    await page.fill('#limit','1');
    await page.fill('#query','北门每天九点开馆');
    await page.click('#finder button');
    await page.locator('article button').first().click();
    assert.equal(await page.locator('article').count(),1);
    assert.equal(await page.textContent('mark'),Array.from(body).slice(416).join(''));
    assert.equal(await page.textContent('#original'),body);
    await page.click('#reader button');
    assert.match(await page.textContent('article'), /RRF 融合分/);
    assert.match(await page.textContent('.match'), /语义第 1 名 · 关键词第 1 名 · 命中词/);
    await page.setViewportSize({width:390,height:844});
    for(const [name, metric] of [['关键词','BM25 得分'],['语义','余弦相似度'],['混合','RRF 融合分']]){
      await page.getByText(name,{exact:true}).click();
      assert.equal(await page.locator('article').count(),0);
      await page.click('#finder button');
      await page.waitForSelector('article');
      assert.ok((await page.textContent('article')).includes(metric));
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=390));
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
