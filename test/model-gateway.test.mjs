import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWorkbenchModelSettings} from '../database/workbench-model-settings.mjs';
import {createModelGateway} from '../ai/model-gateway.mjs';

const route={providerId:'mock',model:'base'};
const settings={providers:[{id:'mock',name:'合成模型',baseUrl:'http://127.0.0.1:65530/v1',format:'openai',
  apiKey:'',noKey:true,models:['base','meeting']}],defaultRoute:route,routes:{hearing:{...route,model:'meeting'}}};
async function setup(t,fetcher){
  const dir=await mkdtemp(join(tmpdir(),'niuma-gateway-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const models=createWorkbenchModelSettings(dir,{fetcher});
  models.save(settings);
  return models;
}
const ok=()=>Response.json({choices:[{message:{content:'OK'},finish_reason:'stop'}]});

test('模型调用共享并发限制，保存配置中止旧请求且晚到响应无效',async t=>{
  let release,signal;
  const models=await setup(t,async(url,options)=>{
    signal=options.signal;
    await new Promise(resolve=>{release=resolve;});
    return ok();
  });
  assert.match(models.reportTarget('hearing').label,/meeting/);
  assert.match(models.reportTarget('project').label,/base/);
  const target=models.reportTarget('hearing').target;
  const pending=models.test(route,12345);
  await assert.rejects(models.assistHearing(target,12345,{}),{status:409});
  assert.throws(()=>models.save({providers:123}),{status:400});
  assert.equal(signal.aborted,false);
  models.save(settings);
  assert.equal(signal.aborted,true);
  release();
  await assert.rejects(pending,{status:409});
  await assert.rejects(models.assistHearing(target,12345,{}),{status:409});
});

test('模型限流与调用取消不会自动重发，下一次独立调用可正常执行',async t=>{
  let count=0;
  const models=await setup(t,async()=>{
    count++;
    return count===1?new Response('internal provider detail',{status:429}):ok();
  });
  await assert.rejects(models.test(route,12345),{status:429,message:/请求过于频繁/});
  await assert.rejects(models.test(route,12345,AbortSignal.abort()),{status:409});
  assert.equal(count,1);
  assert.deepEqual(await models.test(route,12345),{ok:true});
  assert.equal(count,2);
});

test('协议超时及上层取消覆盖晚返回结果，释放工作区调用槽',async()=>{
  const gateway=createModelGateway({fetcher:async()=>ok()});
  const controller=new AbortController();
  await assert.rejects(gateway.run({},async()=>{
    await gateway.transport('https://example.invalid',{signal:controller.signal});
    controller.abort();
    return 'late';
  }),{status:504});
  const user=new AbortController();
  await assert.rejects(gateway.run({signal:user.signal},async()=>{
    user.abort();return 'late';
  }),{status:409});
  assert.equal(await gateway.run({},async()=>42),42);
});

test('浏览器断开会取消交互式调用，完成后解除监听，不影响下一项作业',async t=>{
  const {EventEmitter}=await import('node:events');
  const {whileConnected}=await import('../database/workspace-request.mjs');
  const response=new EventEmitter();
  let calls=0;
  const models=await setup(t,async(url,{signal})=>{
    calls++;
    if(calls===1){
      response.emit('close');
      assert.equal(signal.aborted,true);
    }
    return ok();
  });
  await assert.rejects(whileConnected(response,signal=>models.test(route,12345,signal)),{status:409});
  assert.equal(response.listenerCount('close'),0);
  response.destroyed=true;
  await assert.rejects(whileConnected(response,signal=>models.test(route,12345,signal)),{status:409});
  assert.equal(calls,1);
  assert.deepEqual(await models.test(route,12345),{ok:true});
});
