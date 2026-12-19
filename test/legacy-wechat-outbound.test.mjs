import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
const supported=Number(process.versions.node.split('.')[0])>=24;
const hash=text=>createHash('sha256').update(text).digest('hex');
test('historical WeChat deliveries gate exact old IDs without copying private content or scheduling sends',{skip:!supported},async()=>{
  const {openDatabase}=await import('../database/sqlite.mjs');
  const {checkLegacyWechatOutbound:check,reconcileLegacyWechatOutbound:reconcile,legacyWechatScheduleKey:key}=await import('../database/legacy-wechat-outbound.mjs');
  const db=openDatabase(':memory:');
  try {
    const due=key({kind:'due',taskId:'sample',deadline:1760000000000,offset:2});
    assert.equal(due,hash(JSON.stringify(['due','sample',1760000000000,2])));
    const weekly=key({kind:'weekly',date:'2026-12-20'});
    assert.equal(weekly,hash('weekly:2026-12-20'));
    const daily=key({kind:'daily',date:'2026-12-20'});
    const input={wechatReminderReceipts:{
      [due]:{status:'unknown',at:500,attempts:2,providerCode:42},
      [weekly]:{status:'accepted',at:300,attempts:1}
    },wechatWeeklyLast:{end:'2026-12-20',status:'rejected',at:600,sendAttempts:2},
    wechatDailyLast:{end:'2026-12-20',status:'model-failed',at:300,attempts:1},
    weixinSends:[{id:'local-test-send-001',status:'sending',hash:'secret-hash'},{id:'local-test-send-002',status:'expired'}],
    wechatReminderSnapshot:{day:'2026-12-20',at:650,rows:[{title:'secret-title'}]},
    weixin:{token:'secret-token'}};
    reconcile(db,input);
    reconcile(db,input);
    assert.deepEqual(check(db,{scheduleKey:due}),{state:'unknown',at:500,attempts:2,blocked:true,auditOnly:false});
    assert.equal(check(db,{scheduleKey:weekly}).state,'accepted');
    assert.equal(check(db,{scheduleKey:daily}).blocked,false);
    assert.equal(check(db,{sendId:'local-test-send-001'}).state,'unknown');
    assert.equal(check(db,{sendId:'local-test-send-002'}).auditOnly,true);
    assert.throws(()=>check(db,{sendId:'local-test-send-002',scheduleKey:weekly}),TypeError);
    assert.equal(db.prepare('SELECT count(*) AS n FROM audit_logs').get().n,6);
    assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM audit_logs').all()),/secret|local-test-send|providerCode/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM automation_jobs').get().n,0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM notifications').get().n,0);
  } finally {db.close();}
});

test('notification queue and reservation block historical schedule identities only for WeChat',{skip:!supported},async()=>{
  const {openDatabase}=await import('../database/sqlite.mjs');
  const {createJobService}=await import('../database/job-service.mjs');
  const {reconcileLegacyWechatOutbound,legacyWechatScheduleKey}=await import('../database/legacy-wechat-outbound.mjs');
  const db=openDatabase(':memory:');
  try {
    const service=createJobService(db);
    const old={channel:'weixin',bindingRef:'new-binding',scheduleKey:'weekly:2026-12-20'};
    const queued=service.queueNotification(old);
    const exact=legacyWechatScheduleKey({kind:'weekly',date:'2026-12-20'});
    reconcileLegacyWechatOutbound(db,{wechatReminderReceipts:{[exact]:{status:'unknown',attempts:1,at:3}}});
    assert.equal(service.reserveNotification(queued.id),null);
    assert.equal(service.getNotification(queued.id).state,'queued');
    for(const scheduleKey of [old.scheduleKey,exact]) {
      const denied=service.queueNotification({...old,scheduleKey});
      assert.equal(denied.state,'unknown');
      assert.equal(denied.blocked,true);
      assert.equal(service.reserveNotification(denied.id),null);
    }
    assert.equal(service.reserveNotification(service.queueNotification({...old,channel:'different'}).id).state,'unknown');
    assert.equal(service.reserveNotification(service.queueNotification({...old,scheduleKey:'weekly:2026-12-27'}).id).state,'unknown');
  } finally {db.close();}
});
