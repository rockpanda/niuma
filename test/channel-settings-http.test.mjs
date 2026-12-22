import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {openDatabase} from '../database/sqlite.mjs';
import {createPreviewServer} from '../database/preview-server.mjs';
import {startDesktopCandidate} from '../database/rc-desktop-entry.mjs';

test('独立 Router 接入状态区分未启用与未绑定；未授权及预览均不可发起真实绑定',async t=>{
  const root=await mkdtemp(join(tmpdir(),'niuma-connection-preview-'));
  const frontendDirectory=join(root,'frontend');
  await mkdir(join(frontendDirectory,'assets'),{recursive:true});
  await writeFile(join(frontendDirectory,'index.html'),'<div id="app"></div>');
  await writeFile(join(frontendDirectory,'assets','app.js'),'');
  const db=openDatabase(':memory:');const key='synthetic-channel-settings-key';
  const server=createPreviewServer({db,key,frontendDirectory,workspaceDirectory:root});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{server.closeEventStreams();server.closeAllConnections();await new Promise(r=>server.close(r));db.close();await rm(root,{recursive:true,force:true})});
  const origin='http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(origin+'/api/settings/connections')).status,401);
  const login=await fetch(origin+'/api/session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({key})});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const read=path=>fetch(origin+path,{headers:{cookie}});
  assert.deepEqual(await (await read('/api/settings/connections')).json(),{mode:'preview',wechat:null,dingtalk:null,hearing:null,unavailable:[]});
  assert.equal((await read('/api/settings/connections?x=1')).status,400);
  for(const path of ['/api/channels/weixin/begin','/api/channels/dingtalk/settings','/api/settings/hearing-receiver','/api/reports/delivery-authorization']){
    const res=await fetch(origin+path,{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify({confirmed:true,handoffConfirmed:true})});
    assert.ok(!res.ok,path+' unexpectedly enabled in preview');
  }
});
test('独立正式服务状态不暴露密钥、听记授权一次性显示与撤销；报告模板校验不绕过',async t=>{
  const root=await mkdtemp(join(tmpdir(),'niuma-connection-formal-'));
  const app=await startDesktopCandidate({workspace:join(root,'workspace'),key:'synthetic-channel-settings-key',localRelease:true,port:0});
  t.after(async()=>{await app.close();await rm(root,{recursive:true,force:true});});
  const login=await fetch(app.origin+'/api/desktop-session',{method:'POST',headers:{origin:app.origin,'content-type':'application/json'},body:JSON.stringify({ticket:app.issueDesktopLaunch()})});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const ask=(path,body)=>fetch(app.origin+path,{headers:{cookie,...(body?{origin:app.origin,'content-type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  const path='/api/settings/connections';
  const base=await (await ask(path)).json();
  assert.equal(base.mode,'local');
  // Browser snapshot sync has a different version model. Never alias it to
  // workspace import or Agent tools, even for a signed-in desktop user.
  for(const [route,body] of [['head'],['devices'],['pair/create',{}],['commit',{baseVersion:null}]]){
    assert.equal((await ask('/api/collab/private/'+route,body)).status,404);
  }
  assert.deepEqual(base.wechat.capabilities,{receive:'personal-text',send:'self',commandReceipts:true});
  assert.deepEqual(base.dingtalk.capabilities,{receive:'personal-text',send:'none',commandReceipts:false});
  assert.equal((await ask('/api/channels/dingtalk/send',{test:true})).status,404);
  assert.equal(base.wechat.state,'unbound');assert.equal(base.dingtalk.dingtalk,'unconfigured');assert.equal(base.hearing.enabled,false);
  assert.equal((await ask('/api/settings/hearing-receiver',{action:'issue',confirmed:false})).status,400);
  const issued=await (await ask('/api/settings/hearing-receiver',{action:'issue',confirmed:true})).json();
  assert.match(issued.token,/^hearing_/);
  const after=await (await ask(path)).json();
  assert.equal(after.hearing.enabled,true);assert.equal(after.hearing.automaticSync,false);
  assert.doesNotMatch(JSON.stringify(after),/hearing_|clientSecret|apiKey/);
  await ask('/api/settings/hearing-receiver',{action:'revoke',confirmed:true});
  assert.equal((await (await ask(path)).json()).hearing.enabled,false);
  const settingsPath='/api/settings/notifications';
  const {settings,reports}=await (await ask(settingsPath)).json();
  const {revision,...settingsFields}=settings;
  const {revision:reportRevision,...reportFields}=reports;
  const invalid=await ask(settingsPath,{...settingsFields,expectedRevision:revision,reports:{...reportFields,expectedRevision:reportRevision,weeklyTemplate:'无栏目模板'}});
  assert.equal(invalid.status,400);
  assert.equal((await (await ask(settingsPath)).json()).reports.revision,reportRevision);
});
