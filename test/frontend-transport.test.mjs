import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requestWorkspaceJson,workspaceApiUrl,ApiError} from '../frontend/src/api/transport.ts';
const origin='http://127.0.0.1:65432';
test('共享 API 限定同源 API 路径，禁止重定向和越界请求',async()=>{
  const calls=[];
  const options={origin,fetchImpl:async(url,init)=>{calls.push({url,init});return Response.json({ok:true});}};
  assert.deepEqual(await requestWorkspaceJson('/api/tasks/create',{title:'合成任务'},options),{ok:true});
  const [{url,init}]=calls;
  assert.equal(url.href,origin+'/api/tasks/create');
  assert.equal(init.redirect,'error');assert.equal(init.credentials,'same-origin');assert.equal(init.cache,'no-store');
  assert.equal(JSON.parse(init.body).title,'合成任务');
  for(const bad of ['https://example.invalid/api/x','//example.invalid/api/x','/api/../secret','/api/%2e%2e/secret','/api/\\other','/api/workspace#x']){
    await assert.rejects(requestWorkspaceJson(bad,undefined,options));
  }
  assert.equal(calls.length,1);
  assert.equal(workspaceApiUrl('/api/workspace?kind=weekly&day=2026-12-21',origin).pathname,'/api/workspace');
});
test('共享 API 保留 401、409、错误文案并拒绝非 JSON 或空响应',async()=>{
  for(const [status,message] of [[401,'会话过期'],[409,'修订冲突']]){
    await assert.rejects(requestWorkspaceJson('/api/tasks/update',{},{
      origin,fetchImpl:async()=>Response.json({error:message},{status})
    }),error=>error instanceof ApiError&&error.status===status&&error.message===message);
  }
  for(const response of [new Response('<html>坏响应</html>'),Response.json(null),Response.json('无效数据')]){
    await assert.rejects(requestWorkspaceJson('/api/workspace',undefined,{origin,fetchImpl:async()=>response}),{status:200});
  }
});
