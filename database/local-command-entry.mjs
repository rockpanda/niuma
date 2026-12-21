// Fixed Finder/Terminal launcher for the same local workspace as the native app.
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {lstatSync,mkdirSync,mkdtempSync,rmSync,unlinkSync} from 'node:fs';
import {createConnection,createServer} from 'node:net';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {localDesktopRelease} from './desktop-local-release.mjs';
import {startDesktopCandidate} from './rc-desktop-entry.mjs';

const generation=process.env.NIUMA_LOCAL_GENERATION||localDesktopRelease.version;
if(!/^[0-9]+\.[0-9]+\.[0-9]+(?:-[a-f0-9]{12})?$/u.test(generation))throw Error('本地程序版本标识无效');
const key=()=>randomBytes(24).toString('hex');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const ownDir=(dir)=>{
  try{mkdirSync(dir,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
  const s=lstatSync(dir);
  if(!s.isDirectory()||s.mode&0o077||s.uid!==process.getuid())throw Error('启动目录权限不安全');
};
function command(path,value){
  return new Promise((resolve,reject)=>{
    const socket=createConnection(path);
    socket.setTimeout(1500,()=>socket.destroy(Error('无法联系当前罗盘启动窗口')));
    let body='';
    socket.on('connect',()=>socket.write(value+'\n'));
    socket.on('data',part=>{
      body+=part.toString('utf8');
      if(body.includes('\n')){socket.destroy();resolve(body.split('\n',1)[0]);}
      else if(body.length>80)socket.destroy(Error('本机启动响应格式异常'));
    });
    socket.on('end',()=>reject(Error('现有罗盘没有返回启动状态')));
    socket.on('error',error=>{
      if(error.code==='ENOENT'||error.code==='ECONNREFUSED')resolve(null);
      else reject(error);
    });
  });
}
function unlinkSocket(path){
  try {
    const stat=lstatSync(path);
    if(!stat.isSocket()||stat.uid!==process.getuid())throw Error('本机启动文件不安全');
    unlinkSync(path);
  }catch(error){if(error.code!=='ENOENT')throw error;}
}
async function startTerminalBackend({ipcDir,workspace,port=localDesktopRelease.port,browserOpen}){
  ownDir(ipcDir);
  const path=join(ipcDir,'open.sock');
  if(await command(path,'VERSION')!==null)throw Error('罗盘已在另一个终端启动');
  unlinkSocket(path);
  const app=await startDesktopCandidate({workspace,key:key(),localRelease:true,port,routed:true});
  let closing;
  function open(){
    browserOpen(app.origin+'/#niuma-open='+app.issueDesktopLaunch());
  }
  const ipc=createServer(socket=>{
    let text='';
    socket.setTimeout(1000,()=>socket.destroy());
    socket.on('error',()=>{});
    socket.on('data',part=>{
      text+=part.toString('utf8');
      if(text.length>24){socket.destroy();return;}
      if(!text.includes('\n'))return;
      socket.removeAllListeners('data');
      if(text==='VERSION\n')return socket.end(generation+'\n');
      if(text==='OPEN\n'&&!closing){open();return socket.end('OPENED\n');}
      if(text==='STOP\n'&&!closing)return socket.end('STOPPING\n',()=>void close());
      socket.end('CLOSED\n');
    });
  });
  try{await new Promise((resolve,reject)=>{ipc.once('error',reject);ipc.listen(path,()=>{ipc.off('error',reject);resolve();});});}
  catch(error){await app.close();throw error;}
  function close(){
    return closing??=(async()=>{
      await new Promise(resolve=>ipc.close(resolve));
      await app.close();
    })();
  }
  return {app,close,open,path};
}

async function selfTest(){
  const root=mkdtempSync(join(tmpdir(),'niuma-command-test-'));
  const config={ipcDir:join(root,'ipc'),workspace:join(root,'workspace'),port:0};
  const opened=[];
  let active;
  try{
    active=await startTerminalBackend({...config,browserOpen:url=>opened.push(url)});
    assert.equal(await command(active.path,'VERSION'),generation);
    assert.equal(await command(active.path,'OPEN'),'OPENED');
    const url=new URL(opened[0]);
    const page=await (await fetch(url.origin)).text();
    assert.ok(page.includes('data-niuma-version="v'+localDesktopRelease.version+'"'));
    assert.doesNotMatch(page,/src="\/?(?:app|advanced|reports)\.js/);
    assert.equal((await fetch(url.origin+'/api/workspace')).status,401);
    const login=await fetch(url.origin+'/api/desktop-session',{method:'POST',
      headers:{origin:url.origin,'content-type':'application/json'},body:JSON.stringify({ticket:url.hash.slice('#niuma-open='.length)})});
    assert.equal(login.status,200);
    const cookie=login.headers.get('set-cookie').split(';')[0];
    const made=await fetch(url.origin+'/api/tasks/create',{method:'POST',headers:{cookie,origin:url.origin,'content-type':'application/json'},body:JSON.stringify({title:'启动文件自检任务'})});
    assert.equal(made.status,201);
    assert.equal(await command(active.path,'STOP'),'STOPPING');
    await active.close();
    active=await startTerminalBackend({...config,browserOpen:url=>opened.push(url)});
    assert.equal(await command(active.path,'OPEN'),'OPENED');
    const next=new URL(opened[1]);
    const login2=await fetch(next.origin+'/api/desktop-session',{method:'POST',
      headers:{origin:next.origin,'content-type':'application/json'},body:JSON.stringify({ticket:next.hash.slice('#niuma-open='.length)})});
    const list=await (await fetch(next.origin+'/api/workspace',{headers:{cookie:login2.headers.get('set-cookie').split(';')[0]}})).json();
    assert.equal(list.tasks[0].title,'启动文件自检任务');
    console.log('启动文件自检通过：免输口令、重复打开、正常停止、重启保留任务。');
  }finally{await active?.close();rmSync(root,{recursive:true,force:true});}
}

async function main(){
  if(process.argv.includes('--self-test'))return selfTest();
  process.umask(0o077);
  const support=join(homedir(),'Library','Application Support','牛马罗盘本地版');
  ownDir(support);
  const ipcDir=join(tmpdir(),'niuma-local-'+process.getuid()),path=join(ipcDir,'open.sock');
  ownDir(ipcDir);
  const prior=await command(path,'VERSION');
  if(prior===generation){await command(path,'OPEN');return;}
  if(prior){
    if(!/^[0-9]+\.[0-9]+\.[0-9]+(?:-[a-f0-9]{12})?$/u.test(prior)||await command(path,'STOP')!=='STOPPING')
      throw Error('无法安全关闭正在运行的旧启动窗口');
    for(let i=0;i<30;i++){if(await command(path,'VERSION')===null)break;await sleep(100);}
  }
  let active;
  const options={ipcDir,workspace:join(support,'workspace'),browserOpen:url=>{
    const child=spawn('/usr/bin/open',[url],{stdio:'ignore'});
    child.once('error',()=>console.error('没有自动打开浏览器，请重新点启动文件。'));
  }};
  for(let retry=0;;retry++){
    try{active=await startTerminalBackend(options);break;}
    catch(error){
      if(error.code!=='EADDRINUSE')throw error;
      if(!prior||retry>=24)throw Error('端口 '+localDesktopRelease.port+' 仍被占用。首次改用启动文件时，请先退出已打开的牛马罗盘 App 再试。');
      await sleep(100);
    }
  }
  for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.once(signal,()=>void active.close());
  console.log('牛马罗盘 v'+localDesktopRelease.version+' 已启动：'+active.app.origin+'/');
  console.log('这个终端窗口负责运行服务。可关闭浏览器；退出服务请在此按 Control-C。');
  active.open();
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
