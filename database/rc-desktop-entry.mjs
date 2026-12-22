// Native candidate runtime. Never discover, read, import, or modify the stable workspace.
import {localDesktopRelease} from './desktop-local-release.mjs';
import {acceptanceRelease} from './acceptance-release.mjs';
import {createDesktopServer} from './desktop-server.mjs';
import {openPreviewWorkspace} from './preview-mcp.mjs';
import {migrateLegacy} from './legacy-import.mjs';
import {lstatSync,mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createInterface} from 'node:readline';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';

export async function startDesktopCandidate({workspace,key,localRelease=false,routed=false,acceptance=false,tryout=false,port=acceptance?acceptanceRelease.port:localRelease?localDesktopRelease.port:64146,clock}={}){
  if(typeof workspace!=='string'||!isAbsolute(workspace)||typeof key!=='string'||key.length<12||key.length>256)
    throw Error('测试工作区或口令无效');
  if(!Number.isInteger(port)||port<0||port>65535||[4177,64034,64035].includes(port))throw Error('不能使用旧版工作台端口');
  if(acceptance&&(!localRelease||![0,acceptanceRelease.port].includes(port)))throw Error('验收版必须使用独立端口及本地授权');
  if(tryout&&(!localRelease||!routed||acceptance||port!==0))throw Error('源码试用仅支持独立随机端口和本机 Vue 入口');
  let stat;
  try{stat=lstatSync(workspace);}catch(error){if(error.code!=='ENOENT')throw error;}
  if(tryout&&stat)throw Error('源码试用必须新建工作区');
  if(!stat)migrateLegacy({browser:{tasks:[],lists:[]},output:workspace});
  else if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('测试工作区不是独立真实目录');
  const db=openPreviewWorkspace(workspace,{writable:true});
  let server;
  try{
    server=createDesktopServer({db,key,localRelease,acceptance,tryout,clock,...(routed?{frontendDirectory:fileURLToPath(new URL('../frontend/build/',import.meta.url))}:{workbenchDirectory:fileURLToPath(new URL('../dist/',import.meta.url))}),workspaceDirectory:workspace});
    await new Promise((resolve,reject)=>{
      server.once('error',reject);
      server.listen(port,'127.0.0.1',()=>{server.off('error',reject);resolve();});
    });
  }catch(error){db.close();throw error;}
  let closing;
  const close=()=>closing??=(async()=>{
    server.closeEventStreams();
    const reportsIdle=server.stopReportAutomation?.();
    await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
    await reportsIdle;
    db.close();
  })();
  return {origin:'http://127.0.0.1:'+server.address().port,close,issueDesktopLaunch:server.issueDesktopLaunch};
}

export async function selfTest(localRelease,routed,acceptance=false){
  const root=mkdtempSync(join(tmpdir(),'niuma-native-rc-test-')),workspace=join(root,'workspace');
  let app;
  try{
    const key=randomBytes(18).toString('hex');
    app=await startDesktopCandidate({workspace,key,port:0,localRelease,routed,acceptance});
    async function session(origin){
      const res=await fetch(origin+(localRelease?'/api/desktop-session':'/api/session'),{
        method:'POST',headers:{origin,'content-type':'application/json'},
        body:JSON.stringify(localRelease?{ticket:app.issueDesktopLaunch()}:{key})});
      assert.equal(res.status,200);
      const cookie=res.headers.get('set-cookie').split(';')[0];
      if(acceptance){
        assert.ok(cookie.startsWith(acceptanceRelease.sessionCookie+'='));
        assert.equal((await fetch(origin+'/api/workspace',{headers:{cookie:cookie.replace(acceptanceRelease.sessionCookie,'niuma_desktop_local')}})).status,401);
      }
      return async(path,body,status=200)=>{
        const res=await fetch(origin+path,{headers:{cookie,...(body?{origin,'content-type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
        assert.equal(res.status,status);return res.json();
      };
    }
    const html=await (await fetch(app.origin)).text();
    assert.equal((routed?html.match(/data-niuma-version="([^"]+)"/)?.[1]:html.match(/id="sidebar-version" title="当前版本">([^<]+)/)?.[1]),acceptance?'v'+acceptanceRelease.version:localRelease?'v'+localDesktopRelease.version:'v1.3.0-rc.6');
    assert.equal((await fetch(app.origin+'/api/workspace')).status,401);
    const request=await session(app.origin);
    assert.equal((await request('/api/workspace')).tasks.length,0);
    const ops=await request('/api/operations');
    assert.equal(ops.schedulerMode,localRelease?'local':'off');
    if(localRelease)assert.equal(ops.livePush.state,'off');
    const models='/api/settings/ai-models';
    assert.deepEqual((await request(models)).providers,[]);
    const route={providerId:'standalone-test',model:'fixture-only'};
    assert.equal((await request(models,{providers:[{id:route.providerId,name:'自检接口',format:'openai',
      baseUrl:'http://127.0.0.1:65530/v1',apiKey:'',noKey:true,models:[route.model]}],defaultRoute:route,routes:{}})).automaticUse,false);
    const task=(await request('/api/tasks/create',{title:'独立桌面版自检任务'},201)).task;
    await app.close();
    // Acceptance verification crosses the actual Router/classic entry boundary on the same isolated data.
    const reopenedRouted=acceptance?!routed:routed;
    app=await startDesktopCandidate({workspace,key,port:0,localRelease,routed:reopenedRouted,acceptance});
    if(acceptance){
      const reopenedHtml=await (await fetch(app.origin)).text();
      assert.equal((reopenedRouted?reopenedHtml.match(/data-niuma-version="([^"]+)"/)?.[1]:reopenedHtml.match(/id="sidebar-version" title="当前版本">([^<]+)/)?.[1]),'v'+acceptanceRelease.version);
      await assert.rejects(startDesktopCandidate({workspace,key,localRelease:true,acceptance:true,port:localDesktopRelease.port}),/独立端口/);
    }
    const reopened=await session(app.origin);
    assert.ok((await reopened('/api/workspace')).tasks.some(row=>row.id===task.id&&row.number===task.number));
    assert.equal((await reopened('/api/operations')).total,0);
    assert.deepEqual((await reopened(models)).defaultRoute,route);
    console.log((acceptance?'牛马罗盘验收版 '+acceptanceRelease.version+(routed?' Router':' 经典回退'):localRelease?'牛马罗盘本地版':'牛马罗盘桌面测试版')+'自检通过（'+process.arch+'，内置 Node.js '+process.version+'，持久化、权限、模拟隔离）');
  }finally{await app?.close();rmSync(root,{recursive:true,force:true});}
}

async function main(){
  const localRelease=process.env.NIUMA_DESKTOP_LOCAL_RELEASE==='1';
  const routed=localRelease||process.env.NIUMA_DESKTOP_ROUTED==='1';
  if(process.argv.includes('--self-test'))return selfTest(localRelease,routed);
  const app=await startDesktopCandidate({workspace:process.env.NIUMA_RC_DESKTOP_WORKSPACE,key:process.env.NIUMA_RC_DESKTOP_KEY,localRelease,routed});
  console.log('NIUMA_READY');
  const quit=async()=>{await app.close();process.exit(0);};
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,quit);
  process.stdin.once('end',quit);
  if(localRelease){
    // The launcher keeps this pipe open for the lifetime of the child.
    createInterface({input:process.stdin,terminal:false}).on('line',line=>{
      if(line==='OPEN')console.log('NIUMA_OPEN '+app.issueDesktopLaunch());
    });
  }else process.stdin.resume();
}
let executed=false;
try{executed=Boolean(process.argv[1]&&import.meta.url===pathToFileURL(realpathSync(process.argv[1])).href);}catch{}
if(executed){
  main().catch(error=>{console.error(error.code==='EADDRINUSE'?'端口已被占用：'+(process.env.NIUMA_DESKTOP_LOCAL_RELEASE==='1'?localDesktopRelease.port:64146):error.message);process.exitCode=1;});
}
