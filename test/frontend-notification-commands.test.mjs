import test from 'node:test'
import assert from 'node:assert/strict'
import {notificationSettingsWrite} from '../frontend/src/api/notification-commands.ts'
import {pushPlanStatus,reportPlanStatus} from '../frontend/src/composables/operationLabels.ts'
test('通知与报告计划分别使用当前修订，预览不伪装实际推送',()=>{
 const settings={revision:4,enabled:true,deadline:true,first:24,second:2,brief:true,clock:'22:00'}
 const reports={revision:8,daily:false,dailyClock:'22:00',dailyTemplate:'日报',weekly:true,weeklyClock:'22:00',weeklyDay:0,weeklyTemplate:'周报'}
 const body=notificationSettingsWrite(settings,reports)
 assert.equal(body.expectedRevision,4);assert.equal(body.reports.expectedRevision,8)
 assert.equal(body.reports.weeklyDay,0);assert.equal(body.revision,undefined);assert.equal(body.reports.revision,undefined)
 assert.equal(notificationSettingsWrite(settings).reports,undefined)
 assert.match(pushPlanStatus({notificationPlan:settings,schedulerMode:'off'}),/未开启实际推送/)
 assert.match(reportPlanStatus({enabled:false,reason:'PREVIEW_ONLY',plans:[{configured:true}]}),/本实例不自动发送/)
})
