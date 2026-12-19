import {harnessEnvironment} from "./harness-token-files.mjs";
import {createCollabServer} from './server.mjs';
import {once} from 'node:events';
import {mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';

async function selfTest() {
  const dir=mkdtempSync(join(tmpdir(),'niuma-desktop-test-'));
  const ownerKey=randomBytes(24).toString('hex');
  const origin='http://127.0.0.1';
  const server=createCollabServer({dir,ownerKey,origin});
  try {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const base=origin+':'+server.address().port;
    const page=await fetch(base);
    assert.equal(page.status,200);
    assert.match(await page.text(),/牛马罗盘/);
    const reports=await fetch(base+'/reports.js');
    assert.match(await reports.text(),/工作素材/);
    const version=await (await fetch(base+'/api/collab/version')).json();
    assert.match(version.version,/^\d+\.\d+\.\d+$/);
    const login=await fetch(base+'/api/collab/owner/login',{
      method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({key:ownerKey})
    });
    assert.equal(login.status,200);
    const overview=await fetch(base+'/api/collab/overview',{headers:{cookie:login.headers.get('set-cookie').split(';')[0]}});
    assert.equal(overview.status,200);
    const {members,features}=await overview.json();
    assert.deepEqual(members,[]);
    assert.equal(features.ai,false);
    console.log('牛马罗盘桌面版自检通过（内置 Node.js '+process.version+'）');
  } finally {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    rmSync(dir,{recursive:true,force:true});
  }
}

if(process.argv.includes('--self-test')) {
  await selfTest();
} else {
  const port=Number(process.env.NIUMA_PORT||4177);
  const origin='http://127.0.0.1:'+port;
  const server=createCollabServer({
    dir:process.env.NIUMA_DATA_DIR,ownerKey:process.env.NIUMA_OWNER_KEY,origin,env:harnessEnvironment(process.env,process.env.NIUMA_DATA_DIR)
  });
  server.once('error',error=>{
    console.error(error.code==='EADDRINUSE'?'端口已被占用：'+port:error.message);
    process.exit(1);
  });
  server.listen(port,'127.0.0.1',()=>process.stdout.write('NIUMA_READY\n'));
  process.stdin.on('end',()=>{
    server.close(()=>process.exit(0));
    server.closeAllConnections();
  });
  process.stdin.resume();
}
