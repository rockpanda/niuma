import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const cli=new URL('../preview/report-model-probe.mjs',import.meta.url);
async function run(args) {
  const child=spawn(process.execPath,[fileURLToPath(cli),...args],{stdio:['ignore','pipe','pipe']});
  const collect=async stream=>{let result='';for await(const chunk of stream)result+=chunk;return result;};
  const [out,err,[code]]=await Promise.all([collect(child.stdout),collect(child.stderr),once(child,'close')]);
  return {out,err,code};
}

test('实际探针默认无网络；非 HTTPS、密钥在地址、错误确认均在执行前拒绝',async()=>{
  const args=['--kind','daily','--format','openai','--model','example-123','--base'];
  const plan=await run([...args,'https://model.company.com/v1']);
  assert.equal(plan.code,0);
  assert.equal(JSON.parse(plan.out).requests,0);
  assert.equal(JSON.parse(plan.out).state,'planned');
  for(const bad of ['http://model.company.com/v1','https://127.0.0.1/v1','https://model.company.com/v1?key=test','https://user:secret@model.company.com/v1'])
    assert.equal((await run([...args,bad])).code,1);
  assert.equal((await run([...args,'https://model.company.com/v1','--approve','wrong model','--receipt','not-created'])).code,1);
});

test('实际 CLI 走两种 HTTP 协议，保留一次回执；超时状态、限流或重定向不重发',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'niuma-report-probe-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const received=[];
  let scenario='success';
  const server=createServer(async (req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    received.push({url:req.url,headers:req.headers,body:JSON.parse(Buffer.concat(chunks).toString())});
    if(scenario==='redirect'){res.writeHead(307,{location:'/must-not-follow'}).end();return;}
    if(scenario==='timeout'){res.writeHead(408).end();return;}
    if(scenario==='limit'){res.writeHead(429).end();return;}
    if(scenario==='oversized'){res.writeHead(200,{'content-type':'application/json'}).end(' '.repeat(66000));return;}
    const sample=JSON.stringify({sections:[{name:'售前项目支撑',items:[{project:'合成验收项目',summary:'已核对测试清单两项。'}]}]});
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(req.url.endsWith('/messages')?
      {stop_reason:'end_turn',content:[{type:'text',text:sample}]}:
      {choices:[{finish_reason:'stop',message:{content:sample}}]}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port+'/v1';
  async function setup(format,kind,name) {
    const args=['--simulate','--kind',kind,'--format',format,'--model','fixture-selected','--base',base];
    const result=await run(args),plan=JSON.parse(result.out);
    const receipt=join(directory,name);
    return {args:[...args,'--approve',plan.approval,'--receipt',receipt],receipt};
  }
  for(const [format,kind] of [['openai','daily'],['anthropic','weekly']]) {
    const test=await setup(format,kind,format);
    const index=received.length;
    const result=await run(test.args);
    assert.equal(result.code,0,result.err);
    assert.equal(JSON.parse(result.out).state,'passed');
    assert.equal((await stat(test.receipt)).mode&0o777,0o600);
    const raw=await readFile(test.receipt,'utf8');
    assert.deepEqual(raw.trim().split('\n').map(l=>JSON.parse(l).state),['reserved','passed']);
    assert.doesNotMatch(raw+result.out,/synthetic-receipt-test-key|测试清单/);
    const {url,headers,body}=received[index];
    assert.equal(body.model,'fixture-selected');assert.equal(body.max_tokens,1000);assert.equal(body.stream,false);
    assert.equal(url,format==='anthropic'?'/v1/messages':'/v1/chat/completions');
    assert.equal(format==='anthropic'?headers['x-api-key']:headers.authorization,
      format==='anthropic'?'synthetic-receipt-test-key':'Bearer synthetic-receipt-test-key');
    assert.equal(body.messages.at(-1).role,'user');assert.match(body.messages.at(-1).content,/（虚构样例）/);
    assert.equal((await run(test.args)).code,1);
    assert.equal(received.length,index+1);
  }
  for(const [name,state] of [['redirect','unknown'],['timeout','unknown'],['limit','rejected'],['oversized','rejected']]) {
    scenario=name;
    const test=await setup('openai','daily',name);
    const index=received.length;
    const outcome=await run(test.args);
    assert.equal(JSON.parse(outcome.out).state,state);
    assert.equal(outcome.code,1);
    assert.equal((await run(test.args)).code,1);
    assert.equal(received.length,index+1);
  }
});
