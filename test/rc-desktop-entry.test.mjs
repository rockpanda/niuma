import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localDesktopRelease} from '../database/desktop-local-release.mjs';
import {startDesktopCandidate} from '../database/rc-desktop-entry.mjs';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

test('桌面测试组件通过符号链接路径实际执行自检并恢复任务',t=>{
  const temp=mkdtempSync(join(tmpdir(),'niuma-native-entry-'));
  t.after(()=>rmSync(temp,{recursive:true,force:true}));
  const alias=join(temp,'project');
  symlinkSync(fileURLToPath(new URL('../',import.meta.url)),alias,'dir');
  const run=spawnSync(process.execPath,[join(alias,'database','rc-desktop-entry.mjs'),'--self-test'],{encoding:'utf8',timeout:15000});
  assert.equal(run.status,0,run.stderr);
  assert.match(run.stdout,/牛马罗盘桌面测试版自检通过/);
});

test('本地正式版的启动器实际执行隔离数据回读和正式版本标签自检',()=>{
  const entry=fileURLToPath(new URL('../database/rc-desktop-entry.mjs',import.meta.url));
  const run=spawnSync(process.execPath,[entry,'--self-test'],{
    env:{...process.env,NIUMA_DESKTOP_LOCAL_RELEASE:'1'},encoding:'utf8',timeout:15000
  });
  assert.equal(run.status,0,run.stderr);
  assert.match(run.stdout,/牛马罗盘本地版自检通过/);
});

test('本地正式版保持用户指定的固定本机端口',()=>{
  assert.equal(localDesktopRelease.port,65432);
});

test('本地版仅接受短时一次性启动凭证；测试版仍使用手输口令',async t=>{
  const root=mkdtempSync(join(tmpdir(),'niuma-desktop-launch-'));
  let now=Date.now();
  const key='desktop-launch-test-key';
  const local=await startDesktopCandidate({workspace:join(root,'local'),key,port:0,localRelease:true,clock:()=>now});
  const preview=await startDesktopCandidate({workspace:join(root,'preview'),key,port:0});
  t.after(async()=>{await Promise.all([local.close(),preview.close()]);rmSync(root,{recursive:true,force:true});});
  const post=(app,path,body,headers={})=>fetch(app.origin+path,{method:'POST',
    headers:{origin:app.origin,'content-type':'application/json',...headers},body:JSON.stringify(body)});
  const open=(ticket,headers)=>post(local,'/api/desktop-session',{ticket},headers);
  const workspace=(app,cookie)=>fetch(app.origin+'/api/workspace',{headers:cookie?{cookie}:{}});
  assert.equal((await workspace(local)).status,401);
  assert.equal((await post(local,'/api/session',{key})).status,404);
  const ticket=local.issueDesktopLaunch();
  assert.equal((await open(ticket,{origin:'https://example.test'})).status,403);
  const attempts=await Promise.all([open(ticket),open(ticket)]);
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,401]);
  const header=attempts.find(r=>r.ok).headers.get('set-cookie');
  assert.match(header,/^niuma_desktop_local=.*; Path=\/api\/; HttpOnly; SameSite=Strict/);
  const cookie=header.split(';')[0];
  assert.equal((await workspace(local,cookie)).status,200);
  assert.equal((await workspace(preview,cookie)).status,401);
  const expired=local.issueDesktopLaunch();
  now+=60_000;
  assert.equal((await open(expired)).status,401);
  const html=await (await fetch(local.origin)).text();
  assert.match(html,/data-niuma-local-launch="true"/);
  assert.match(html,/<img class="brand-mark brand-mark-local" src="\/compass-mark\.svg"/);
  assert.match(html,/<link rel="icon" href="\/compass-mark\.svg"/);
  assert.doesNotMatch(html,/brand-mark" data-icon="panels"/);
  const icon=await fetch(local.origin+'/compass-mark.svg');
  assert.equal(icon.status,200);
  assert.match(icon.headers.get('content-type'),/^image\/svg\+xml/);
  const logo=await icon.text();
  assert.match(logo,/#4664DC/);
  assert.match(logo,/#FFB675/);
  assert.equal(preview.issueDesktopLaunch,undefined);
  const previewHTML=await (await fetch(preview.origin)).text();
  assert.doesNotMatch(previewHTML,/data-niuma-local-launch|compass-mark\.svg/);
  assert.match(previewHTML,/brand-mark" data-icon="panels"/);
  const legacy=await post(preview,'/api/session',{key});
  assert.equal(legacy.status,200);
  assert.match(legacy.headers.get('set-cookie'),/^niuma_preview=/);
});
