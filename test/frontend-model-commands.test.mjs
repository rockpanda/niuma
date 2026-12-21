import assert from 'node:assert/strict';
import {test} from 'node:test';
import {draftFromStatus,modelNames,modelSettingsWrite,routeKey} from '../frontend/src/api/model-commands.ts';
test('模型设置草稿不读取密钥，按接口和模型显式分配，移除引用时拒绝保存',()=>{
  const route={providerId:'a',model:'example'};
  const draft=draftFromStatus({configured:true,readError:false,providers:[{id:'a',name:'合成模型',baseUrl:'https://example.com/v1',format:'openai',hasKey:true,noKey:false,models:['example']}],defaultRoute:route,routes:{weekly:route}});
  assert.equal(draft.providers[0].apiKey,'');
  assert.deepEqual(modelNames('a\r\na\n b\n'),['a','b']);
  const write=modelSettingsWrite(draft);
  assert.equal(write.providers[0].apiKey,'');
  assert.equal('hasKey' in write.providers[0],false);
  assert.deepEqual(write.defaultRoute,route);
  assert.deepEqual(write.routes,{weekly:route});
  draft.providers[0].modelsText='other';
  assert.throws(()=>modelSettingsWrite(draft),/移除/);
  draft.defaultRoute=routeKey({providerId:'a',model:'other'});
  draft.routes.weekly='';
  assert.deepEqual(modelSettingsWrite(draft).routes,{});
});
