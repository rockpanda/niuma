import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {migrateLegacy} from '../database/legacy-import.mjs';
import {openPreviewWorkspace} from '../database/preview-mcp.mjs';
import {createTaskService} from '../database/task-service.mjs';
import {createNotificationSettings,notificationDefaults} from '../database/notification-settings.mjs';
import {snapshotPreviewWorkspace,restorePreviewWorkspace,comparePreviewRecovery} from '../database/preview-recovery.mjs';

test('切换基线与新增写入快照可对账恢复，退出码阻止误用旧备份且不泄露正文',async t=>{
  const root=mkdtempSync(join(tmpdir(),'niuma-cutover-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const ws=join(root,'workspace'), baseline=join(root,'baseline'), latest=join(root,'latest'), restored=join(root,'restored');
  migrateLegacy({browser:{lists:[],tasks:[{id:'test-base',title:'PRIVATE_BASE',done:false,created:Date.parse('2026-12-19T10:00:00+08:00')}]},output:ws});
  await snapshotPreviewWorkspace(ws,baseline);
  const db=openPreviewWorkspace(ws,{writable:true});
  try{
    const service=createTaskService(db);
    const old=service.list()[0];
    service.update(old.id,{title:'PRIVATE_CHANGED'},{expectedRevision:old.revision});
    service.create({title:'PRIVATE_NEW'});
    createNotificationSettings(db).save({...notificationDefaults,clock:'21:15',expectedRevision:0});
  }finally{db.close();}
  await snapshotPreviewWorkspace(ws,latest);
  const result=comparePreviewRecovery(baseline,latest);
  assert.equal(result.status,'changes-require-reconciliation');
  assert.deepEqual(result.tables.tasks,{added:1,changed:1,removed:0});
  assert.deepEqual(result.tables.notification_settings,{added:1,changed:0,removed:0});
  assert.equal(result.highWater.latest,result.highWater.baseline+1);
  const cli=fileURLToPath(new URL('../database/preview-recovery.mjs',import.meta.url));
  const run=(a,b)=>spawnSync(process.execPath,[cli,'compare','--source',a,'--latest',b],{encoding:'utf8'});
  const before=run(baseline,latest);
  assert.equal(before.status,2,before.stderr);
  assert.deepEqual(JSON.parse(before.stdout),result);
  assert.doesNotMatch(before.stdout,/PRIVATE_|test-base/);
  await restorePreviewWorkspace(latest,restored);
  const after=run(latest,restored);
  assert.equal(after.status,0,after.stderr);
  assert.equal(JSON.parse(after.stdout).status,'no-row-changes');
  const copy=openPreviewWorkspace(restored);
  try{assert.deepEqual(createTaskService(copy).list().map(row=>row.title).sort(),['PRIVATE_CHANGED','PRIVATE_NEW']);}finally{copy.close();}
  assert.throws(()=>comparePreviewRecovery(baseline,baseline),/different/);
  writeFileSync(join(restored,'RECOVERY.json'),'{}');
  assert.equal(run(latest,restored).status,1);
});
