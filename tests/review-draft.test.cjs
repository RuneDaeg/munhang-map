/* oxlint-disable typescript/no-require-imports */
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

test('opt-in draft survives a server restart, keeps its PDF and rejects stale tab writes', { timeout: 30_000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'review-draft-'));
  const live = new Set();
  async function stop(server) {
    if (!live.delete(server)) return;
    const exited = once(server,'exit');
    server.kill('SIGTERM');
    await exited;
  }
  t.after(async () => {
    for (const server of live) await stop(server);
    fs.rmSync(dir,{recursive:true,force:true});
  });
  async function start() {
    const server = spawn(process.execPath,[process.env.MUNHANG_TEST_SERVER || path.join(__dirname,'../local/server.cjs')],{
      env:{...process.env,MUNHANG_NO_OPEN:'1',MUNHANG_DATA_DIR:dir},stdio:['ignore','pipe','inherit'],
    });
    live.add(server);
    const origin = await new Promise((resolve,reject) => {
      let output = '';
      server.stdout.on('data',chunk => { output += chunk; const found=output.match(/http:\/\/127\.0\.0\.1:\d+/); if(found) resolve(found[0]); });
      server.once('exit',() => reject(new Error('Local server exited before readiness')));
      server.once('error',reject);
    });
    const endpoint = origin + '/api/review-draft';
    return {server,status:async () => (await fetch(endpoint)).json(),get:(suffix,revision) => fetch(endpoint+suffix,{headers:{'If-Match':revision}}),
      post:(suffix,revision,headers={},body) => fetch(endpoint+suffix,{method:'POST',headers:{'If-Match':revision,Origin:origin,...headers},body})};
  }
  const first = await start();
  const off = await first.status();
  assert.equal(off.enabled,false);
  assert.equal(fs.existsSync(path.join(dir,'review-draft.sqlite3')),false);
  assert.equal((await first.post('/enable',off.revision,{Origin:'https://elsewhere.invalid'})).status,400);
  const on = await (await first.post('/enable',off.revision)).json();
  const snapshot = Buffer.from(JSON.stringify({format:'munhang-map-review',version:1,fileName:'예시.pdf',sourcePages:['page'],questions:[{number:1,text:'직접 수정',answer:'④',standardCode:'원래 기준',regions:[{page:1,box:[0,0,1,1]}]},{number:2,text:'두번째'}]}));
  const pdf = Buffer.from('%PDF-source', 'utf8');
  const headers = {'X-Draft-Selected':'0','X-Draft-Pdf':'replace','X-Review-Bytes':String(snapshot.length)};
  const saved = await first.post('/save',on.revision,headers,Buffer.concat([snapshot,pdf]));
  assert.equal(saved.status,200);
  const meta = await saved.json();
  assert.equal(meta.hasPdf,true);
  const second=await start(); // independent process, same data, another port
  const cursor=await (await second.post('/cursor',meta.revision,{'X-Draft-Selected':'1'})).json();
  assert.equal(cursor.selected,1);
  assert.equal((await first.post('/save',meta.revision,headers,Buffer.concat([snapshot,pdf]))).status,409);
  assert.equal((await first.post('/save',cursor.revision,{...headers,'X-Review-Bytes':'8'},'not-json')).status,400);
  await stop(first.server); await stop(second.server);
  const reopened=await start();
  const restored=await reopened.status();
  assert.equal(restored.selected,1);
  assert.equal(restored.revision,cursor.revision);
  assert.deepEqual(Buffer.from(await (await reopened.get('/review',restored.revision)).arrayBuffer()),snapshot);
  assert.deepEqual(Buffer.from(await (await reopened.get('/pdf',restored.revision)).arrayBuffer()),pdf);
  assert.equal((await reopened.get('/review',meta.revision)).status,409);
  const disabled=await (await reopened.post('/disable',restored.revision)).json();
  assert.equal(disabled.enabled,false); assert.equal(disabled.count,0);
  assert.equal((await reopened.get('/pdf',disabled.revision)).status,409);
  assert.equal((await reopened.post('/save',cursor.revision,headers,Buffer.concat([snapshot,pdf]))).status,409);
});
