// Standalone operator probe. Does not import or open a workbench, its database, or its settings.
import {openSync,writeSync,fsyncSync,closeSync,constants} from 'node:fs';
import {parseArgs} from 'node:util';
import {isIP} from 'node:net';
import process from 'node:process';
import {aiModelEndpoint,modelRequest,boundedModelJson,completedModelText} from '../ai/model-protocol.mjs';
import {dailyTemplate,weeklyTemplate,buildWorkReportRequest,formatWorkReportResponse} from '../ai/report-template.mjs';

const project='合成验收项目';
const day='2026-12-20';
const material='（虚构样例）合成验收项目：已核对测试清单两项。接口测试尚待安排，未承诺日期。';
const options={help:{type:'boolean'},simulate:{type:'boolean'},kind:{type:'string'},format:{type:'string'},
  base:{type:'string'},model:{type:'string'},approve:{type:'string'},receipt:{type:'string'}};

function plan(v) {
  if(!['daily','weekly'].includes(v.kind)||!['openai','anthropic'].includes(v.format)||
     typeof v.model!=='string'||!/^[-a-zA-Z0-9._:/]{1,140}$/.test(v.model)||!v.base)throw Error('请明确填写 kind、format、base 和 model');
  const url=aiModelEndpoint(v.base,v.format);
  if(v.simulate) {
    if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||
      Number(url.port)<1024||[4177,64034,64035,64142,64144].includes(Number(url.port)))throw Error('模拟探针仅允许独立回环端口');
  } else if(url.protocol!=='https:'||url.port||!url.hostname.includes('.')||isIP(url.hostname)||
    /\.(?:localhost|local|internal|invalid|test|example)$/i.test(url.hostname)||url.hostname.endsWith('.')) {
    throw Error('实际探针需要显式选择的公开 HTTPS 域名（默认端口）');
  }
  return {mode:v.simulate?'simulation':'live',kind:v.kind,format:v.format,model:v.model,
    endpoint:url.href,approval:[v.kind,v.format,url.href,v.model].join(' ')};
}

async function keyFromStdin(stdin) {
  if(stdin.isTTY)throw Error('请通过本机密码管理器或安全输入程序的标准输入管道提供一次性测试密钥');
  let size=0;const chunks=[];
  // Avoid an accidental open pipe waiting forever.
  const timeout=setTimeout(()=>stdin.destroy(Error('读取测试密钥超时')),10000);
  try {
    for await(const chunk of stdin) {
      const bytes=Buffer.from(chunk);
      if((size+=bytes.length)>4096)throw Error('测试密钥无效');
      chunks.push(bytes);
    }
  } finally {clearTimeout(timeout);}
  const key=Buffer.concat(chunks,size).toString('utf8').trim();
  if(!/^[!-~]{8,2048}$/.test(key))throw Error('测试密钥无效');
  return key;
}

async function main(argv) {
  const {values:v}=parseArgs({args:argv,options});
  if(v.help||argv.length===0) {
    console.log('node preview/report-model-probe.mjs --kind daily|weekly --format openai|anthropic --base <URL> --model <ID> [--simulate] [--approve <输出的精确 approval> --receipt <新回执文件>]');
    return;
  }
  const p=plan(v);
  if(!v.approve&&!v.receipt) {console.log(JSON.stringify({...p,state:'planned',requests:0}));return;}
  if(v.approve!==p.approval||!v.receipt)throw Error('必须确认计划打印的精确模型、接口与周期，并指定新的独立测试回执文件');
  let key=p.mode==='simulation'?'synthetic-receipt-test-key':await keyFromStdin(process.stdin);
  let fd;
  try {fd=openSync(v.receipt,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY,0o600);}
  catch {throw Error('无法独占创建测试回执；该次测试未发起，不自动重试');}
  const report=buildWorkReportRequest({type:v.kind==='weekly'?'week':'day',start:v.kind==='weekly'?'2026-12-14':day,end:day,
    text:material,template:v.kind==='weekly'?weeklyTemplate:dailyTemplate,projectNames:[project]});
  const {auth,body}=modelRequest({format:p.format,model:p.model,apiKey:key,system:report.system,
    content:JSON.stringify(report.input),maxTokens:1000,stream:false});
  key='';
  const receipt={mode:p.mode,kind:p.kind,format:p.format,endpoint:p.endpoint,model:p.model};
  try {
    writeSync(fd,JSON.stringify({...receipt,state:'reserved',at:new Date().toISOString()})+'\n');fsyncSync(fd);
    let state='unknown';
    try {
      const response=await fetch(p.endpoint,{method:'POST',headers:{'content-type':'application/json',...auth},
        body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
      if(!response.ok) {
        state=response.status>=400&&response.status<500&&response.status!==408?'rejected':'unknown';
        await response.body?.cancel();
      } else {
        const raw=completedModelText(await boundedModelJson(response),p.format);
        try {const result=formatWorkReportResponse(raw,report);state=result.trim()&&result.length<=1970?'passed':'rejected';}
        catch {state='rejected';}
      }
    }catch {state='unknown';}
    // Persist only outcome metadata, never model text, raw error details, headers or credentials.
    const outcome={...receipt,state,at:new Date().toISOString()};
    writeSync(fd,JSON.stringify(outcome)+'\n');fsyncSync(fd);
    console.log(JSON.stringify(outcome));
    if(state!=='passed')process.exitCode=1;
  } finally {closeSync(fd);}
}
try {await main(process.argv.slice(2));}catch(e) {
  console.error(e?.code==='ERR_PARSE_ARGS_UNKNOWN_OPTION'||e?.code==='ERR_PARSE_ARGS_INVALID_OPTION_VALUE'?
    '参数无效，请查看 --help':(typeof e?.message==='string'&&/[\u4e00-\u9fff]/u.test(e.message)?e.message:'探针无法运行；没有自动重试'));
  process.exitCode=1;
}
