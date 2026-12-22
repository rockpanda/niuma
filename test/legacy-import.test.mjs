import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
let migrateLegacy,openDatabase;
try {
  ({migrateLegacy}=await import('../database/legacy-import.mjs'));
  ({openDatabase}=await import('../database/sqlite.mjs'));
} catch(error) {
  if(error.code!=='ERR_UNKNOWN_BUILTIN_MODULE'||!error.message.includes('node:sqlite')||Number(process.versions.node.split('.')[0])>=24) throw error;
}
const opts={skip:!migrateLegacy&&'SQLite requires Node 24+'};
const fixture=()=>({
  browser:{
    settings:{name:'合成旧工作台',showMetrics:false,showSidebar:true,sort:'date',apiKey:'must-not-leak'},
    tasks:[
      {id:'im-row',title:'已完成示例',created:16,done:true,completedDate:'2026-12-01',list:'l',projectId:'p',activity:[{when:50,message:'事实'}],attachments:[{id:'a',name:'test.txt',type:'text/plain',size:3}]},
      {id:'closed',title:'已关',created:17,done:false,closedAt:62},
    ],lists:[{id:'l',name:'清单'}],projects:[{id:'p',name:'项目',aliases:'其一, 其二'}],
    attachmentFiles:[{id:'a',body:'YWJj'}],taskTemplates:[{id:'template1',name:'定制模板',title:'任务默认名',steps:['核验']}],
    noteCategories:[['my-category','自定义分类']],notes:[{id:'note1',title:'灵感',type:'my-category',text:'正文',updated:89}],
    reportDrafts:{'week-2026-11-30':{text:'人工周报',previousBody:{text:'上一版'}}},
    reviews:[{day:'2026-12-01',wins:'旧版人工复盘',issues:'',next:''}],
    projectReviews:[{id:'rev1',projectId:'p',day:'2026-12-01',reflection:'项目回看'}]
  },
  server:{
    taskNumberRegistry:{entries:{'im-row':9,'missing-task':10},last:12},
    imIntake:[{id:'row',key:'weixin:row',source:'weixin',created:'2026-12-01T01:00:00Z',status:'imported',text:'合成消息'}],
    imDeleted:[{id:'row-deleted',key:'weixin:deleted'}],
    hearingRecords:[{id:'m1',key:'hearing:one',title:'合成纪要',recordedAt:'2026-12-01T01:00:00Z',summary:'摘要'}],
    weixin:{token:'must-not-leak'},wechatReminderReceipts:{example:'unknown'}
  }
});
const directory=t=>{
  const d=mkdtempSync(join(tmpdir(),'niuma-legacy-test-'));
  t.after(()=>rmSync(d,{recursive:true,force:true}));
  return d;
};
test('旧包预演和正式产物对账：编号、手写正文、附件、删除回执且不读旧凭据',opts,t=>{
  const d=directory(t);
  const {browser,server}=fixture();
  const preview=migrateLegacy({browser,server});
  assert.equal(preview.dryRun,true);
  assert.equal(preview.highWater,13);
  assert.equal(preview.counts.tasks,2);
  const out=join(d,'converted');
  const final=migrateLegacy({browser,server,output:out});
  assert.deepEqual(final,{...preview,dryRun:false});
  assert.throws(()=>migrateLegacy({browser,server,output:out}),/EEXIST/);
  const file=join(out,'workspace.sqlite'),db=openDatabase(file);
  t.after(()=>db.close());
  assert.equal(db.prepare("SELECT number FROM task_numbers WHERE task_id='missing-task'").get().number,10);
  assert.equal(db.prepare("SELECT completed_date FROM tasks WHERE id='im-row'").get().completed_date,'2026-12-01');
  assert.equal(db.prepare("SELECT status FROM tasks WHERE id='closed'").get().status,'closed');
  assert.equal(db.prepare('SELECT name FROM task_templates').get().name,'定制模板');
  assert.equal(db.prepare('SELECT category_id FROM ideas').get().category_id,'my-category');
  assert.equal(db.prepare('SELECT count(*) AS n FROM idea_categories').get().n,1);
  assert.equal(db.prepare('SELECT body FROM reports').get().body,'人工周报');
  assert.equal(JSON.parse(db.prepare("SELECT body_json FROM reviews WHERE id='legacy-daily:2026-12-01'").get().body_json).wins,'旧版人工复盘');
  assert.equal(JSON.parse(db.prepare('SELECT snapshot_json FROM report_items').get().snapshot_json).previousBody.text,'上一版');
  assert.equal(db.prepare("SELECT body FROM messages WHERE id='row-deleted'").get().body,null);
  assert.equal(db.prepare('SELECT task_id FROM task_sources').get().task_id,'im-row');
  assert.equal(readFileSync(join(out,db.prepare('SELECT storage_key FROM attachments').get().storage_key),'utf8'),'abc');
  const layout=db.prepare("SELECT detail_json FROM audit_logs WHERE id='migration:legacy-layout'").get();
  assert.deepEqual(JSON.parse(layout.detail_json),{workspaceName:'合成旧工作台',showStats:false,showSidebar:true,sort:'date'});
  assert.equal(readFileSync(file).includes(Buffer.from('must-not-leak')),false);
  assert.equal(JSON.parse(readFileSync(join(out,'READY.json'))).counts.tasks,2);
});
test('附件缺失或写库失败不留可用目标；输入文件内容不变',opts,t=>{
  const d=directory(t);
  const {browser,server}=fixture();
  const input=join(d,'input.json'),out=join(d,'converted');
  writeFileSync(input,JSON.stringify(browser));
  const before=readFileSync(input);
  browser.attachmentFiles[0].body='YQ==';
  assert.throws(()=>migrateLegacy({browser,server,output:out}),/Attachment/);
  assert.equal(existsSync(out),false);
  browser.attachmentFiles[0].body='YWJj';
  server.imIntake.push({...server.imIntake[0]});
  assert.throws(()=>migrateLegacy({browser,server,output:out}),/UNIQUE/);
  assert.equal(existsSync(out),false);
  assert.deepEqual(readFileSync(input),before);
});
test('CLI 默认只预演，拒绝改旧目录，显式新目录才落库',opts,t=>{
  const d=directory(t),input=join(d,'input.json'),out=join(d,'converted');
  const {browser}=fixture();
  writeFileSync(input,JSON.stringify(browser));
  const run=(...args)=>spawnSync(process.execPath,['database/niuma-migrate.mjs','--browser',input,...args],{encoding:'utf8'});
  const preview=run();
  assert.equal(preview.status,0,preview.stderr);
  assert.equal(JSON.parse(preview.stdout).dryRun,true);
  assert.equal(existsSync(out),false);
  assert.notEqual(run('--apply-to',d).status,0);
  const success=run('--apply-to',out);
  assert.equal(success.status,0,success.stderr);
  assert.equal(JSON.parse(success.stdout).dryRun,false);
  assert.equal(existsSync(join(out,'READY.json')),true);
});
