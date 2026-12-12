const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright');

test('a scene batch reports progress, retries one shot and offers rough cut after selection', async () => {
  const browser = await chromium.launch({headless: true, executablePath: process.env.FRAMEPILOT_CHROME || undefined});
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 844}});
    page.setDefaultTimeout(5000);
    page.on('dialog', dialog => dialog.accept());
    await page.route('**/*', route => route.fulfill({contentType: 'text/html',
      body: fs.readFileSync('app/static/storyboard.html', 'utf8').replace(/<script[\s\S]*?<\/script>/g, '')}));
    await page.goto('http://localhost/storyboard');
    await page.evaluate(() => {
      window.$ = id => document.getElementById(id);
      window.project = {id:'p'}; window.current = {id:'b', version:2, confirmed:true};
      window.draft = {scenes:[{key:'s1',title:'室内'},{key:'s2',title:'街道'}], shots:[
        {key:'shot-1',scene_key:'s1'},{key:'shot-2',scene_key:'s1'},{key:'shot-3',scene_key:'s2'}]};
      window.selected=0; window.dirty=false; window.working=false; window.readonly=()=>false;
      window.boardUrl=()=>'/b';
      window.node=(tag,text,cls)=>{const n=document.createElement(tag); if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
      window.busy=async task=>task();
      window.readMemory=key=>JSON.parse(sessionStorage.getItem(key)||'null');
      window.memory=(key,value)=>sessionStorage.setItem(key,JSON.stringify(value));
      window.posts=[]; window.groups=[];
      window.api=async (url,body)=>{
        if(!body)return {batches:structuredClone(groups)};
        posts.push({url,body});
        if(url==='/b/video-batches')groups.push({id:'batch1',scene_key:'s1',applicable:true,rough_ready:false,shots:[
          {id:'one',shot_key:'shot-1',status:'succeeded',attempt:1,media_url:'/one.mp4'},
          {id:'two',shot_key:'shot-2',status:'failed',attempt:1}]});
        else if(url.endsWith('/retry')) groups[0].shots[1]={id:'new-two',shot_key:'shot-2',status:'succeeded',attempt:2,media_url:'/two.mp4'};
        else if(url.endsWith('/select')) {
          const item=groups[0].shots.find(shot=>url.includes('/'+shot.id+'/'));
          item.selected=true;item.selected_run_id=item.id;
          groups[0].rough_ready=groups[0].shots.every(shot=>shot.selected);
        }
        return {};
      };
      for(const el of document.querySelectorAll('[hidden]'))el.hidden=false;
      $('video-profile').append(new Option('测试配置','profile:1'));$('video-profile').value='profile:1';
    });
    await page.addScriptTag({content: fs.readFileSync('app/static/storyboard-batch.js','utf8')});
    await page.getByText('整场批量制作',{exact:true}).click();
    await page.locator('#video-batch-shots input').first().waitFor();
    assert.equal(await page.locator('#video-batch-shots input').count(),2);
    assert.equal(await page.locator('#video-batch-submit').isDisabled(),true);
    await page.locator('#video-batch-confirm').check();
    await page.locator('#video-batch-submit').click();
    await page.getByText('已生成 1/2 · 已选片 0/2').waitFor();
    assert.deepEqual(await page.evaluate(()=>posts[0].body.shot_keys),['shot-1','shot-2']);
    assert.equal(await page.getByRole('link',{name:'铺到粗剪时间线'}).count(),0);
    await page.getByRole('button',{name:'重跑 shot-2'}).click();
    await page.getByText('shot-2 · 已生成 · 第 2 次').waitFor();
    assert.equal(await page.evaluate(()=>posts[1].url),'/b/video-batches/batch1/two/retry');
    await page.getByRole('button',{name:'选用 shot-2'}).click();
    await page.getByText('已生成 2/2 · 已选片 1/2').waitFor();
    await page.getByRole('button',{name:'选用 shot-1'}).click();
    const href = await page.getByRole('link',{name:'铺到粗剪时间线'}).getAttribute('href');
    assert.equal(new URL(href).searchParams.get('batch'),'batch1');
  } finally {
    await browser.close();
  }
});
