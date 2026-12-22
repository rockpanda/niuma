import test from 'node:test';
import assert from 'node:assert/strict';
import {operationState,reportPlanStatus,reportScheduleLabel,deadlinePlanLabel,briefPlanLabel,pushPlanStatus} from '../frontend/src/composables/operationLabels.ts';
test('operation visibility distinguishes configured schedules, authorization and channel acceptance',()=>{
  const plan={enabled:false,ready:false,connected:false,reason:'MODEL_UNCONFIGURED',plans:[{kind:'weekly',configured:true,clock:'22:00',weekday:0,nextAt:null,last:null}]};
  assert.equal(reportPlanStatus(plan),'未配置写作模型');assert.equal(reportScheduleLabel(plan.plans[0]),'周日 22:00');
  assert.equal(reportPlanStatus({...plan,enabled:true}),'已授权 · 等待微信连接');
  assert.equal(operationState({state:'sent',channel:'simulation'}),'模拟受理');assert.equal(operationState({state:'sent',channel:'weixin'}),'微信已受理');assert.equal(operationState({state:'unknown',channel:'weixin'}),'送达未确认');
  const notificationPlan={enabled:true,deadline:true,first:2,second:2,brief:true,clock:'22:00'};
  assert.equal(deadlinePlanLabel(notificationPlan),'提前 2 小时');assert.equal(briefPlanLabel({notificationPlan,briefSuppressed:true}),'每天 22:00 · AI 日报替代');
  assert.equal(pushPlanStatus({notificationPlan,livePush:{state:'waiting'}}),'等待微信连接');
});
