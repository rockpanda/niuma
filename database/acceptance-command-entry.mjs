// Standalone, isolated macOS acceptance launcher. No stable launcher/active-release changes.
import {acceptanceRelease} from './acceptance-release.mjs';
import {startDesktopCandidate,selfTest} from './rc-desktop-entry.mjs';
import {randomBytes} from 'node:crypto';
import {lstatSync} from 'node:fs';
import {userInfo} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';

async function main(){
  const args=process.argv.slice(2);
  if(args.some(arg=>!['--classic','--self-test'].includes(arg)))throw Error('未知启动参数');
  const routed=!args.includes('--classic');
  if(args.includes('--self-test'))return selfTest(true,routed,true);
  const user=userInfo();
  const workspace=join(user.homedir,'Library','Application Support',acceptanceRelease.workspaceFolder);
  try{
    const stat=lstatSync(workspace);
    if(!stat.isDirectory()||stat.isSymbolicLink()||stat.uid!==user.uid||(stat.mode&0o077))
      throw Error('验收数据目录不安全，未启动；请检查独立工作区权限。');
  }catch(error){if(error.code!=='ENOENT')throw error;}
  const app=await startDesktopCandidate({workspace,key:randomBytes(32).toString('hex'),localRelease:true,acceptance:true,routed});
  let quitting=false;
  const quit=async()=>{
    if(quitting)return;
    quitting=true;
    await app.close();
    process.exit(0);
  };
  for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.once(signal,quit);
  console.log('牛马罗盘 v'+acceptanceRelease.version+' · '+(routed?'新界面':'经典回退'));
  console.log('独立验收地址：'+app.origin+'/');
  console.log('工作区：'+workspace);
  console.log('请勿绑定正在正式版使用的微信或钉钉账号。\n保持此终端运行；停止请按 Control+C。');
  // A fresh one-use ticket, never written to disk or printed to the terminal.
  const browser=spawn('/usr/bin/open',[app.origin+'/#niuma-open='+app.issueDesktopLaunch()],{stdio:'ignore'});
  browser.on('error',()=>console.error('未能打开浏览器。请按 Control+C 后重新双击启动文件。'));
  browser.on('exit',code=>{if(code!==0)console.error('未能打开浏览器。请按 Control+C 后重新双击启动文件。');});
}
main().catch(error=>{
  console.error(error.code==='EADDRINUSE'?'验收端口 '+acceptanceRelease.port+' 已占用。请先停止已运行的验收版，不会关闭其他进程。':error.message);
  process.exitCode=1;
});
