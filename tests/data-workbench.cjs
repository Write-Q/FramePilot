const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.FRAMEPILOT_CHROME});
  try {
    const home = await browser.newPage();
    home.setDefaultTimeout(8000);
    await home.goto(process.env.FRAMEPILOT_UI_URL);
    const response = await home.request.post(process.env.FRAMEPILOT_UI_URL+'/api/projects',
      {data:{mode:'collaborative', story:'小禾把唯一的钥匙交给阿林。小禾随后用这把钥匙打开门。'}});
    const {id,state,interrupt} = await response.json();
    assert.ok(id);
    await home.click('.studio-tools > summary');
    await home.locator('#project-id').fill(id);
    await home.locator('#load-form').evaluate(form=>form.requestSubmit());
    // 资料库已接入共享外壳，与阶段导航一样在当前窗口打开；保留同一项目上下文。
    await Promise.all([home.waitForURL(url=>url.pathname==='/static/data.html'), home.click('#data-link')]);
    const page = home;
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
    await page.click('#qa summary');
    await page.click('#ask');
    await page.waitForSelector('blockquote');
    assert.ok((await page.textContent('blockquote')).includes('北门每天九点开馆'));
    await page.locator('article button').last().click();
    await page.waitForSelector('#pins details');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=390));
    await home.setViewportSize({width:1280,height:720});
    await home.goto(process.env.FRAMEPILOT_UI_URL+'/?project='+id);
    await home.waitForSelector('#evidence-panel summary');
    await home.click('#evidence-panel summary');
    await home.click('#evidence-panel button:last-child');
    await home.waitForFunction(()=>document.getElementById('feedback').value.includes('北门每天九点开馆'));
    assert.equal(await home.locator('.studio-stages a[href*="data.html"]').count(),1);
    const confirmed=await home.request.post(process.env.FRAMEPILOT_UI_URL+'/api/projects/'+id+'/resume',
      {data:{action:'confirm',version:state.version,interrupt_id:interrupt.id}});
    assert.ok(confirmed.ok());
    const created=await home.request.post(process.env.FRAMEPILOT_UI_URL+'/api/production/model-profiles',
      {data:{name:'测试分镜',model:'story-test',adapter:'openai_chat',purpose:'text',base_url:'https://example.test/v1'}});
    assert.ok(created.ok());
    const board=await browser.newPage();
    board.setDefaultTimeout(8000);
    await board.goto(process.env.FRAMEPILOT_UI_URL+'/storyboard?project='+id);
    await board.locator('.studio-tools > summary').first().click();
    await board.locator('#evidence-panel summary').click();
    await board.locator('#evidence-panel input').check();
    await board.fill('#target-shots','1');
    const [res]=await Promise.all([board.waitForResponse(r=>r.url().endsWith('/storyboard-runs') &&
      r.request().method()==='POST'),board.click('#generate')]);
    const run=await res.json();
    assert.equal(run.status,'succeeded',JSON.stringify(run.detail));
    assert.equal(run.manifest.project_evidence[0].quote,Array.from(body).slice(416).join(''));
    await board.close();
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
