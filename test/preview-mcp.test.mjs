import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const supported=Number(process.versions.node.split('.')[0])>=24;
const cmd=fileURLToPath(new URL('../database/preview-mcp.mjs',import.meta.url));
function run(path,requests,writable=false) {
  const input=requests.map(([method,params],i)=>JSON.stringify({jsonrpc:'2.0',id:i,method,params})).join('\n')+'\n';
  return spawnSync(process.execPath,[cmd,...(path?['--workspace',path]:[])],{input,encoding:'utf8',env:{...process.env,NIUMA_PREVIEW_MCP_WRITE:writable?'1':'0'}});
}
const text=result=>JSON.parse(result.content[0].text);
test('MCP only opens a migrated workspace; default stdio read-only and explicit writes idempotent',{skip:!supported},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'niuma-mcp-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'migration');
  const {migrateLegacy}=await import('../database/legacy-import.mjs');
  migrateLegacy({browser:{tasks:[],lists:[],projects:[],reportDrafts:{'day-2026-12-19':{text:'手写稿',secretField:'never return extra'}}},server:{reportApiKey:'secret-never-read'},output:path});
  const link=join(dir,'link'); symlinkSync(path,link);
  for(const bad of [null,dir,link,'relative']) {
    const r=run(bad,[]);
    assert.equal(r.status,1);
    assert.equal(r.stdout,'');
  }
  function requests(list,writable=false) {
    const r=run(path,list,writable);
    assert.equal(r.status,0,r.stderr);
    assert.doesNotMatch(r.stdout,/secret-never-read|never return extra/);
    return r.stdout.trim().split('\n').map(line=>JSON.parse(line).result);
  }
  const args={confirmed:true,idempotencyKey:'stable:mcp-key',title:'示例任务',dueDate:'2026-12-21'};
  const call=(name,arguments_)=>['tools/call',{name,arguments:arguments_}];
  const [init,tools,denied,report]=requests([
    ['initialize',{protocolVersion:'2025-06-18'}],['tools/list'],call('create_task',args),
    call('get_report',{kind:'day',date:'2026-12-19'})
  ]);
  assert.equal(init.protocolVersion,'2025-06-18');
  assert.ok(!tools.tools.some(t=>t.name==='create_task'));
  assert.equal(denied.isError,true);
  assert.equal(text(report).report.body,'手写稿');
  const [disallowed,first,second,collision,list]=requests([
    call('create_task',{...args,confirmed:false}),call('create_task',args),call('create_task',args),
    call('create_task',{...args,title:'不可换内容'}),call('list_tasks',{q:'示例'})
  ],true);
  assert.equal(disallowed.isError,true);
  assert.equal(text(first).state,'created',first.content[0].text);
  assert.equal(text(second).state,'duplicate');
  assert.equal(text(first).task.number,text(second).task.number);
  assert.equal(collision.isError,true);
  assert.equal(text(list).total,1);
  const [found]=requests([call('list_tasks',{number:text(first).task.number})]);
  assert.equal(text(found).tasks[0].dueDate,'2026-12-21');
});
