import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {startDesktopCandidate} from '../../database/rc-desktop-entry.mjs';

async function check(app){
  const {origin}=app;
  const page=await fetch(origin);
  assert.match(await page.text(),/data-niuma-version="v1\.6\.0-dev"/);
  const post=(path,body,cookie)=>fetch(origin+path,{method:'POST',
    headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
  const ticket=app.issueDesktopLaunch();
  const login=await post('/api/desktop-session',{ticket});
  assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  assert.ok(cookie.startsWith('niuma_tryout_160='));
  assert.equal((await post('/api/desktop-session',{ticket})).status,401);
  const get=path=>fetch(origin+path,{headers:{cookie}});
  const connections=await (await get('/api/settings/connections')).json();
  assert.equal(connections.wechat,null);
  assert.equal(connections.dingtalk,null);
  assert.equal(connections.hearing.enabled,false);
  assert.equal((await (await get('/api/operations')).json()).schedulerMode,'off');
  assert.equal((await get('/api/settings/agents')).status,200);
  console.log('1.6 试用自检通过，独立登录、Agent 与听记入口可用，渠道和调度已关闭。');
}

async function main(){
  const test=process.argv[2]==='--self-test';
  if(process.argv.length!==(test?3:2))throw Error('试用入口不接受自定义工作区和端口。');
  const root=mkdtempSync(join(tmpdir(),'niuma-16-try-'));
  const workspace=join(root,'workspace');
  let app;
  try{
    app=await startDesktopCandidate({workspace,key:randomUUID(),localRelease:true,routed:true,tryout:true,port:0});
    if(test)return await check(app);
    console.log('牛马罗盘 v1.6.0-dev · 临时试用，仅使用虚构数据。按 Control+C 退出。');
    console.log('临时工作区',workspace);
    console.log('命令',process.execPath);
    console.log('参数 1',fileURLToPath(new URL('../../integrations/deepseek-harness/server.mjs',import.meta.url)));
    console.log('参数 2 --workspace-v1');
    console.log('NIUMA_AGENT_PORT',new URL(app.origin).port);
    try{
      execFileSync('/usr/bin/open',[app.origin+'/#niuma-open='+app.issueDesktopLaunch()],{stdio:'ignore'});
    }catch{throw Error('浏览器打开失败，请检查默认浏览器后重试。');}
    await new Promise(resolve=>{
      for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.once(signal,resolve);
    });
  }finally{
    await app?.close();
    if(test)rmSync(root,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
