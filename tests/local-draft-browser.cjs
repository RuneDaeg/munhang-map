/* oxlint-disable typescript/no-require-imports */
// Usage: node tests/local-draft-browser.cjs fixture.pdf [printed question number]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {chromium,expect} = require(process.env.MUNHANG_PLAYWRIGHT_MODULE || 'playwright/test');

async function main() {
  const fixture = process.argv[2], number = Number(process.argv[3] || 1);
  assert(fixture && Number.isInteger(number));
  const data = await fs.mkdtemp(path.join(os.tmpdir(),'munhang-draft-browser-'));
  const browser = await chromium.launch();
  let server, context, origin;
  const unexpected = [];
  async function launch() {
    server=spawn(process.execPath,[process.env.MUNHANG_TEST_SERVER || path.join(__dirname,'../local/server.cjs')],{
      env:{...process.env,MUNHANG_DATA_DIR:data,MUNHANG_NO_OPEN:'1'},stdio:['ignore','pipe','inherit'],
    });
    origin=await new Promise((resolve,reject)=>{
      let output='';server.stdout.on('data',chunk=>{output+=chunk;const found=output.match(/http:\/\/127\.0\.0\.1:\d+/);if(found)resolve(found[0]);});
      server.once('exit',()=>reject(new Error('Local server startup failed')));server.once('error',reject);
    });
    context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
    await context.route('**/*',route=>{
      const req=route.request(), url=new URL(req.url());
      if(url.origin!==origin || (req.method()==='POST'&&url.pathname==='/api/recognize')){unexpected.push(url.origin+url.pathname);return route.abort();}
      if(url.pathname==='/api/version-check') return route.fulfill({status:503,json:{}});
      return route.continue();
    });
    const page=await context.newPage();
    page.on('dialog',dialog=>dialog.accept());
    page.setDefaultTimeout(12000);
    await page.goto(origin);
    return page;
  }
  async function stop() {
    await context.close();
    const done=once(server,'exit'); server.kill('SIGTERM'); await done; server=null;
  }
  const status=async ()=>(await fetch(origin+'/api/review-draft')).json();
  const bytes=async (suffix,revision)=>{
    const res=await fetch(origin+'/api/review-draft/'+suffix,{headers:{'If-Match':revision}});
    assert.equal(res.status,200);
    return Buffer.from(await res.arrayBuffer());
  };
  try {
    let page=await launch();
    const button=(name)=>page.getByRole('button',{name,exact:true});
    await expect(button('자동 저장 켜기')).toBeEnabled();
    await page.getByLabel('PDF 또는 HWPX 시험지 선택').setInputFiles(fixture);
    await button(number+'번 문항 정보 보기').click();
    assert.equal((await status()).enabled,false);
    await button('자동 저장 켜기').click();
    await expect(page.getByText('자동 저장 완료',{exact:true})).toBeVisible({timeout:30000});
    await button('캡처 범위 수정').click();
    const bottom=page.locator('#capture-bottom');
    await bottom.fill(String(Number(await bottom.inputValue())-0.3));
    await button('이 범위로 확정').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('textbox',{name:'문항 텍스트',exact:true}).fill('작업 복원용 검토 문항');
    await page.locator('#question-answer').fill('⑤');
    let verified;
    await expect.poll(async ()=>{
      const m=await status();
      const res=await fetch(origin+'/api/review-draft/review',{headers:{'If-Match':m.revision}});
      if(res.status!==200) return false;
      const review=await res.json(), q=review.questions[m.selected];
      if(q?.number!==number || !q.text.includes('작업 복원용 검토 문항') || q.answer!=='⑤' || !q.captureReviewed) return false;
      verified={q,review,meta:m};return true;
    },{timeout:30000}).toBe(true);
    assert(verified.meta.hasPdf);
    assert.equal(typeof verified.q.regions[0].imageIndex,'number');
    assert.deepEqual(await bytes('pdf',verified.meta.revision),await fs.readFile(fixture));
    await stop();
    page=await launch();
    await expect(page.locator('#question-inspector')).toHaveAttribute('aria-label',number+'번 문항 정보');
    await expect(page.locator('#question-answer')).toHaveValue('⑤');
    await expect(page.getByRole('textbox',{name:'문항 텍스트',exact:true})).toContainText('작업 복원용 검토 문항');
    const crop=page.locator('#question-inspector img[alt*="원문 캡처"]').first();
    assert.equal(await crop.getAttribute('src'),verified.review.captureImages[verified.q.regions[0].imageIndex]);
    await button('캡처 범위 수정').click();
    await expect(page.getByText(/저장된 페이지 미리보기의 해상도/)).toHaveCount(0);
    await button('취소').click();
    // A second tab is trying to resume the draft while the teacher explicitly
    // opens another file. Even a quickly failed open must cancel the old resume.
    const second = await context.newPage();
    let release, signal;
    const waiting = new Promise(resolve => { signal=resolve; });
    const gate = new Promise(resolve => { release=resolve; });
    await second.route('**/api/review-draft/review',async route=>{
      const res=await route.fetch();
      signal(); await gate;
      return route.fulfill({response:res});
    });
    second.on('dialog',dialog=>dialog.accept());
    await second.goto(origin);
    await waiting;
    await second.getByLabel('PDF 또는 HWPX 시험지 선택').setInputFiles({name:'손상.hwpx',mimeType:'application/octet-stream',buffer:Buffer.from('invalid')});
    await expect(second.getByText(/손상.hwpx 열기 실패/)).toBeVisible();
    release();
    await expect(second.getByText(/새 시험지 열기가 시작되어/)).toBeVisible();
    await expect(second.getByRole('button',{name:number+'번 문항 정보 보기',exact:true})).toHaveCount(0);
    const previous=(await status()).revision;
    await page.locator('#question-answer').fill('④');
    await expect.poll(async () => (await status()).revision).not.toBe(previous);
    await second.getByRole('button',{name:'자동 저장 끄기',exact:true}).click();
    await expect(second.getByRole('button',{name:'자동 저장 켜기',exact:true})).toBeEnabled();
    await page.locator('#question-answer').fill('③');
    await expect(page.getByText('다른 창에서 자동 저장 상태가 바뀌었습니다. 저장된 작업을 확인하세요.')).toBeVisible();
    assert.equal((await status()).count,0);
    assert.deepEqual(unexpected,[]);
    console.log('PASS PDF/capture/text/answer restart; newer file takes priority and stale tab cannot re-create a disabled draft',number);
  } finally {
    if(server) await stop();
    await browser.close();
    await fs.rm(data,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
