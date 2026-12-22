import {harnessBridge} from '../integrations/deepseek-harness/workspace-bridge.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('Harness 新旧配置冲突或直连参数缺失时拒绝启动，不回退到旧写入端',()=>{
  const cli=fileURLToPath(new URL('../integrations/deepseek-harness/server.mjs',import.meta.url));
  const token='a'.repeat(43);
  for(const [args,env] of [
    [['--workspace-v1'],{}],
    [[],{NIUMA_AGENT_TOKEN:token}],
    [[],{NIUMA_AGENT_TOKEN:token,NIUMA_AGENT_PORT:'64000',NIUMA_MCP_ALLOW_WRITE:'1'}],
    [['--workspace-v1'],{NIUMA_MCP_PORT:'64000'}],
  ]){
    const run=spawnSync(process.execPath,[cli,...args],{env,encoding:'utf8',input:''});
    assert.equal(run.status,1);
    assert.match(run.stderr,/配置冲突|工作台直连需要/);
    assert.ok(!run.stderr.includes(token));
    assert.equal(run.stdout,'');
  }
});

test('直连命令不能把缺失回执当作落库成功，也不会自动重复提交',async()=>{
  let calls=0;
  const bridge=harnessBridge({async call(){calls++;return {isError:false,content:[]};}});
  const result=await bridge.call('submit_task_command',{action:'create',title:'资料核对',confirmed:true,idempotencyKey:'test-once'});
  assert.equal(result.isError,true);
  assert.equal(JSON.parse(result.content[0].text).error,'UNCONFIRMED');
  assert.equal(calls,1);
});
