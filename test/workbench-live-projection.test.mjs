import {createWorkspaceRefreshQueue,subscribeWorkspaceEvents} from '../frontend/src/api/workspace-live.ts';
import {projectClassicWorkspace,classicLegacyPreferences} from '../frontend/src/workbench/workspace-projection.ts';
import {requestWorkspaceJson} from '../frontend/src/api/transport.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

test('SQLite SSE refreshes task views without interrupting open forms, focus or a changed route',async()=>{
  const callbacks={},timers=[];
  let version=0,reads=0,renders=0,onRead,stream,expired=false;const notices=[];
  const body={dataset:{workbenchSqlite:'true'}};
  const document={body,activeElement:body,addEventListener(){}};
  const ctx={data:{},defaults:{},colors:[],priorities:{none:true},document,dialog:{open:false},
    view:'board',filter:'keep-filter',location:{origin:'http://127.0.0.1:12345'},URL,localStorage:{getItem:()=>null},
    EventSource:class{constructor(){stream=this}addEventListener(name,fn){callbacks[name]=fn;}close(){this.closed=true}},setTimeout:fn=>timers.push(fn),clearTimeout:()=>{},
    $:()=>null,toast:message=>notices.push(message),
    render(){renders++;},
    async fetch(url){
      assert.equal(url.pathname,'/api/workspace');reads++;
      if(expired)return {ok:false,status:401,json:async()=>({error:'登录过期'})};
      onRead?.();
      return {ok:true,json:async()=>({lists:[],projects:[],tasks:[{id:'one',number:1,title:'测试任务 '+version,status:'todo'}]})};
    }};
  ctx.NiumaBoardUI={createWorkspaceRefreshQueue,subscribeWorkspaceEvents,projectClassicWorkspace,classicLegacyPreferences,requestWorkspaceJson:(path,body)=>requestWorkspaceJson(path,body,{origin:ctx.location.origin,fetchImpl:ctx.fetch})};
  runInNewContext(readFileSync(new URL('../dist/workbench-sqlite.js',import.meta.url),'utf8')+'\nglobalThis.refresh=refreshWorkbenchSqlite;globalThis.mutate=runWorkbenchSqliteMutation;globalThis.state=workbenchSqliteState;',ctx);
  await ctx.refresh();
  version=1;callbacks.changed();callbacks.changed();
  assert.equal(timers.length,1);
  ctx.dialog.open=true;
  await timers.shift()();assert.equal(reads,1);
  ctx.dialog.open=false;document.activeElement={id:'task-title'};
  await timers.shift()();assert.equal(reads,1);
  document.activeElement=body;ctx.view='reports';
  await timers.shift()();assert.equal(reads,1);
  ctx.view='board';
  onRead=()=>{ctx.view='im';onRead=null;};
  await timers.shift()();
  assert.equal(reads,2);assert.equal(renders,1);assert.equal(ctx.data.tasks[0].title,'测试任务 0');
  ctx.view='board';
  await timers.shift()();
  assert.equal(reads,3);assert.equal(renders,2);assert.equal(ctx.data.tasks[0].title,'测试任务 1');
  assert.equal(ctx.filter,'keep-filter');
  // First ready also closes the gap between the snapshot and subscription.
  callbacks.ready();await timers.shift()();assert.equal(reads,4);assert.equal(renders,2);
  stream.onerror();version=2;callbacks.ready();await timers.shift()();
  assert.equal(ctx.data.tasks[0].title,'测试任务 2');assert.equal(renders,3);
  // A failed write must not replace the form with a sign-in dialog.
  ctx.dialog.open=true;expired=true;
  assert.equal(await ctx.mutate('/api/workspace',{},'保存'),false);
  assert.equal(ctx.state.authenticated,false);assert.equal(ctx.dialog.open,true);
  assert.equal(stream.closed,true);assert.match(notices[0],/当前修改未丢失/);
  callbacks.changed();assert.equal(timers.length,0);
});
