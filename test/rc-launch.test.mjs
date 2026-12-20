import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {mkdtemp,cp,mkdir,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';

test('RC 持久化测试入口创建隔离空库，重启保留任务且生成新口令、不启用通知',async t=>{
  const root=await mkdtemp(join(tmpdir(),'niuma-rc-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  for(const name of ['database','ai','dist','im-intake.mjs','archive-search.mjs','integrations.mjs','weixin.mjs','vendor'])await cp(name,join(root,name),{recursive:true});
  await mkdir(join(root,'preview'));const script='preview/启动测试版.command';
  await cp(script,join(root,script));
  const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const port=probe.address().port;await new Promise(r=>probe.close(r));
  const origin='http://127.0.0.1:'+port;
  const env={...process.env,NIUMA_NODE_BIN:process.execPath,NIUMA_RC_PORT:String(port),NIUMA_PREVIEW_KEY:'fixture-ignored-key'};
  async function boot(){
    const proc=spawn('bash',[script,'--no-open'],{cwd:root,env,stdio:['ignore','pipe','pipe']});
    const exited=once(proc,'exit');
    async function stop(){if(proc.exitCode===null&&!proc.signalCode)proc.kill('SIGTERM');await exited;}
    t.after(stop);
    const key=await new Promise((resolve,reject)=>{
      let log='',stderr='';proc.stderr.on('data',data=>stderr+=data.toString());
      function cleanup(){clearTimeout(timer);proc.stdout.off('data',read);proc.off('exit',early);}
      function early(){cleanup();reject(Error('RC exited before ready: '+stderr+' '+log));}
      function read(chunk){log+=chunk.toString();const key=log.match(/临时预览口令：([A-Za-z0-9_-]{12})\s/);if(key){cleanup();resolve(key[1]);}}
      const timer=setTimeout(()=>{cleanup();reject(Error('RC startup timeout'));},6000);
      proc.stdout.on('data',read);proc.once('exit',early);
    });
    assert.notEqual(key,env.NIUMA_PREVIEW_KEY);
    assert.match(await (await fetch(origin)).text(),/v1\.3\.0-rc\.6/);
    const res=await fetch(origin+'/api/session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({key})});
    assert.equal(res.status,200);
    const cookie=res.headers.get('set-cookie').split(';')[0];
    async function request(path,body,status=200){
      const r=await fetch(origin+path,{headers:{cookie,...(body?{origin,'content-type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
      assert.equal(r.status,status);return r.json();
    }
    return {key,stop,request};
  }
  const first=await boot();
  assert.equal((await first.request('/api/workspace')).tasks.length,0);
  const created=(await first.request('/api/tasks/create',{title:'RC 持久化合成任务'},201)).task;
  assert.equal((await first.request('/api/operations')).schedulerMode,'off');
  await first.stop();
  const second=await boot();
  assert.notEqual(second.key,first.key);
  assert.ok((await second.request('/api/workspace')).tasks.some(row=>row.id===created.id&&row.number===created.number));
  assert.equal((await second.request('/api/operations')).total,0);
  await second.stop();
  // A linked directory is never accepted by the launcher.
  await rm(join(root,'data-rc1'),{recursive:true,force:true});
  await symlink(join(root,'database'),join(root,'data-rc1'),'dir');
  const refused=spawn('bash',[script,'--no-open'],{cwd:root,env,stdio:'ignore'});
  assert.equal((await once(refused,'exit'))[0],2);
});
