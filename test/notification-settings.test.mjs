import assert from 'node:assert/strict';
import {test} from 'node:test';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,chmodSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase,applyMigrations,migrations} from '../database/sqlite.mjs';
import {createPreviewServer} from '../database/preview-server.mjs';
import {reportDeliveryDefaults} from '../database/report-delivery-settings.mjs';
import {createNotificationSettings,notificationDefaults} from '../database/notification-settings.mjs';
import {openPreviewWorkspace} from '../database/preview-mcp.mjs';
import {snapshotPreviewWorkspace,restorePreviewWorkspace,verifyPreviewRecovery} from '../database/preview-recovery.mjs';

test('原工作台通过授权 HTTP 持久化通知配置，拒绝无效填值及跨窗口覆盖，不创建通知作业',async t=>{
  const db=openDatabase(':memory:');
  const key='synthetic-local-workbench-test';
  const server=createPreviewServer({db,key,workbenchDirectory:fileURLToPath(new URL('../dist/',import.meta.url))});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();});
  const base='http://127.0.0.1:'+server.address().port, url=base+'/api/settings/notifications';
  assert.equal((await fetch(url)).status,401);
  const login=await fetch(base+'/api/session',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({key})});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const post=(body,origin=base)=>fetch(url,{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify(body)});
  const get=async()=>await (await fetch(url,{headers:{cookie}})).json();
  const first=await get();
  assert.deepEqual(first,{mode:'off',reportDeliveryMode:'off',reports:{...reportDeliveryDefaults,revision:0},settings:{...notificationDefaults,revision:0}});
  const patch={...notificationDefaults,clock:'21:45',first:18,second:3,expectedRevision:0};
  assert.equal((await post(patch,'https://example.invalid')).status,403);
  assert.equal((await post({...patch,clock:'24:00'})).status,400);
  assert.equal((await post({...patch,first:2})).status,400);
  assert.equal((await post({...patch,bindingRef:'not allowed'})).status,400);
  assert.equal((await post(patch)).status,200);
  assert.equal((await post({...patch,clock:'18:00'})).status,409);
  assert.equal((await post({...patch,expectedRevision:1})).status,200);
  const next=await get();
  assert.equal(next.mode,'off');assert.equal(next.settings.revision,1);assert.equal(next.settings.clock,'21:45');
  assert.equal(next.settings.first,18);assert.equal(next.settings.second,3);
  const reports={...reportDeliveryDefaults,weekly:true,weeklyClock:'22:30',expectedRevision:0};
  assert.equal((await post({...patch,expectedRevision:1,clock:'19:45',reports:{...reports,weeklyDay:9}})).status,400);
  assert.equal((await get()).settings.clock,'21:45'); // atomic rollback
  assert.equal((await post({...patch,expectedRevision:1,clock:'19:45',reports})).status,200);
  const saved=await get();assert.equal(saved.reports.weeklyClock,'22:30');assert.equal(saved.reports.revision,1);
  assert.equal(saved.settings.revision,2);
  assert.equal((await post({...patch,expectedRevision:2,clock:'18:00',reports})).status,409);
  assert.equal((await get()).settings.clock,'19:45');
  for(const table of ['automation_jobs','notifications']) {
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM '+table).get().count,0);
  }
});

test('旧 Schema 004 快照保持可读，升级不会启用通道，设置随新版备份恢复',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'niuma-notification-config-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const source=join(dir,'old'), previous=join(dir,'previous'), saved=join(dir,'saved'), restored=join(dir,'restored');
  mkdirSync(source,{mode:0o700});mkdirSync(join(source,'blobs'),{mode:0o700});
  const path=join(source,'workspace.sqlite'), old=new DatabaseSync(path);
  chmodSync(path,0o600);old.exec('PRAGMA foreign_keys=ON');applyMigrations(old,migrations.slice(0,4));
  old.prepare("INSERT INTO audit_logs VALUES(?,?,?,?,?,?)").run("migration:browser-extras","import","workspace","legacy-browser",0,"{}");old.close();
  writeFileSync(join(source,'READY.json'),JSON.stringify({counts:{tasks:0},highWater:0}),{mode:0o600});
  const prior=await snapshotPreviewWorkspace(source,previous);
  assert.equal(prior.schemaVersion,4);
  const db=openPreviewWorkspace(source,{writable:true});
  try {
    const service=createNotificationSettings(db);
    assert.equal(service.read().revision,0);
    service.save({...notificationDefaults,enabled:false,clock:'21:56',expectedRevision:0});
  }finally{db.close();}
  assert.deepEqual(verifyPreviewRecovery(previous),prior);
  const manifest=await snapshotPreviewWorkspace(source,saved);
  assert.equal(manifest.schemaVersion,8);assert.equal(manifest.counts.notification_settings,1);
  await restorePreviewWorkspace(saved,restored);
  const copy=openPreviewWorkspace(restored);
  try{assert.deepEqual(createNotificationSettings(copy).read(),{...notificationDefaults,enabled:false,clock:'21:56',revision:1});}finally{copy.close();}
});
