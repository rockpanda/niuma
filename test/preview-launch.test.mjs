import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { test } from 'node:test';

async function launch(t,fixed){
  const probe=createServer();
  probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const {port}=probe.address();
  await new Promise((resolve,reject)=>probe.close(error=>error?reject(error):resolve()));
  const env={...process.env,NIUMA_NODE_BIN:process.execPath,NIUMA_PREVIEW_PORT:String(port)};
  delete env.NIUMA_PREVIEW_HEARING_TOKEN;
  if(fixed===undefined)delete env.NIUMA_PREVIEW_KEY;
  else env.NIUMA_PREVIEW_KEY=fixed;
  const app=spawn('bash',['preview/启动预览.command'],{env,stdio:['ignore','pipe','pipe']});
  const exited=once(app,'exit');
  t.after(async()=>{if(app.exitCode===null&&!app.signalCode)app.kill('SIGTERM');await exited;});
  const output=await new Promise((resolve,reject)=>{
    let text='';
    const cleanup=()=>{clearTimeout(timeout);app.stdout.off('data',read);app.off('exit',early)};
    const early=()=>{cleanup();reject(Error('预览在显示就绪前退出'));};
    const read=chunk=>{text+=chunk.toString('utf8');if(text.includes('隔离预览：')&&text.endsWith('\n')&&(fixed!==undefined||text.includes('临时预览口令：'))){cleanup();resolve(text);}};
    const timeout=setTimeout(()=>{cleanup();reject(Error('预览未打印就绪信息'));},5000);
    app.stdout.on('data',read);app.once('exit',early);
  });
  const origin='http://127.0.0.1:'+port;
  const login=key=>fetch(origin+'/api/session',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({key})});
  return {output,login};
}
test('预览无交互启动时生成并打印 12 位口令，两次启动的口令不同',async t=>{
  const a=await launch(t),b=await launch(t);
  const key=text=>text.match(/临时预览口令：([A-Za-z0-9_-]{12})(?:\r?\n|$)/)?.[1];
  const first=key(a.output),second=key(b.output);
  assert(Boolean(first&&second),'两个实例都应打印 12 位口令');
  assert(first!==second,'两个实例不应共享口令');
  assert.equal((await a.login(first)).status,200);
  assert.equal((await b.login(first)).status,401);
  assert.equal((await b.login(second)).status,200);
});
test('手动配置的 12 位预览口令可用，不打印配置值',async t=>{
  const fixed='fixture-12ab';
  const started=await launch(t,fixed);
  assert(!started.output.includes(fixed),'配置值不应写入启动输出');
  assert.equal((await started.login(fixed)).status,200);
});
