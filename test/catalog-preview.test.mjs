import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { openDatabase } from '../database/sqlite.mjs';
import { createPreviewServer } from '../database/preview-server.mjs';

test('authenticated preview writes and reloads project metadata and list colors in SQLite',async t=>{
  const db=openDatabase(':memory:'),key='synthetic-catalog-preview-key';
  const server=createPreviewServer({db,key});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close();});
  const origin='http://127.0.0.1:'+server.address().port;
  let cookie='';
  const post=(path,payload)=>fetch(origin+'/api/'+path,{method:'POST',
    headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(payload)});
  const get=path=>fetch(origin+'/api/'+path,{headers:{cookie}});
  assert.equal((await post('lists/create',{name:'未经授权'})).status,401);
  const auth=await post('session',{key});
  assert.equal(auth.status,200);
  cookie=auth.headers.get('set-cookie').split(';')[0];
  const p=await post('projects/create',{name:'联调项目',owner:'合成负责人',status:'planned',aliases:'联调；合成',
    startDate:'2026-12-20',dueDate:'2026-12-30',summary:'合成项目说明'});
  assert.equal(p.status,201);
  const {project}=await p.json();
  assert.deepEqual(project.aliases,['联调','合成']);
  assert.equal((await post('projects/update',{id:project.id,patch:{dueDate:'2026-12-19'}})).status,400);
  assert.equal((await post('projects/update',{id:project.id,patch:{owner:'更新后负责人',status:'active'}})).status,200);
  assert.equal((await post('lists/create',{name:'非法颜色',color:'red'})).status,400);
  const l=await post('lists/create',{name:'联调清单',color:'#71dabe'});
  assert.equal(l.status,201);
  const {list}=await l.json();
  assert.equal(list.color,'#71dabe');
  db.prepare('UPDATE lists SET legacy_json=? WHERE id=?').run(JSON.stringify({color:list.color,untouched:'migration marker'}),list.id);
  assert.equal((await post('lists/update',{id:list.id,patch:{color:'invalid'}})).status,400);
  assert.equal((await post('lists/update',{id:list.id,patch:{name:'新清单名',color:'#ad9aff'}})).status,200);
  assert.equal((await post('lists/update',{id:list.id,patch:{name:'最终清单名'}})).status,200);
  const response=await get('workspace');
  assert.equal(response.status,200);
  const workspace=await response.json();
  assert.deepEqual(workspace.projects.find(row=>row.id===project.id),{...project,owner:'更新后负责人',status:'active'});
  assert.deepEqual(workspace.lists.find(row=>row.id===list.id),{...list,name:'最终清单名',color:'#ad9aff'});
  assert.deepEqual(JSON.parse(db.prepare('SELECT legacy_json FROM lists WHERE id=?').get(list.id).legacy_json),
    {color:'#ad9aff',untouched:'migration marker'});
});
