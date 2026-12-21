import {requestWorkspaceJson} from './transport.ts'
export interface NotificationSettings {revision:number;enabled:boolean;deadline:boolean;first:number;second:number;brief:boolean;clock:string}
export interface ReportDeliverySettings {revision:number;daily:boolean;dailyClock:string;dailyTemplate:string;weekly:boolean;weeklyClock:string;weeklyDay:number;weeklyTemplate:string}
export interface LivePushStatus {enabled:boolean;bound:boolean;ready:boolean;channel:'weixin';state:'off'|'waiting'|'live'|'unavailable'}
export interface ReportAuthorization {ready:boolean;enabled:boolean;connected?:boolean;signature?:string;reason?:string;reports?:{kind:'daily'|'weekly';time:string;weekday:number|null;destination:string;host:string}[]}
export interface NotificationPlanSettings {settings:NotificationSettings;reports:ReportDeliverySettings;mode:'off'|'simulation';reportDeliveryMode:'off'|'simulation'|'local';livePush?:LivePushStatus;reportAuthorization?:ReportAuthorization;briefSuppressed?:boolean}
export function notificationSettingsWrite(settings:NotificationSettings,reports?:ReportDeliverySettings){
  const {revision,enabled,deadline,first,second,brief,clock}=settings
  const result={expectedRevision:revision,enabled,deadline,first,second,brief,clock}
  if(!reports)return result
  const {revision:reportRevision,daily,dailyClock,dailyTemplate,weekly,weeklyClock,weeklyDay,weeklyTemplate}=reports
  return {...result,reports:{expectedRevision:reportRevision,daily,dailyClock,dailyTemplate,weekly,weeklyClock,weeklyDay,weeklyTemplate}}
}
export const notificationPlanApi={
  read:()=>requestWorkspaceJson<NotificationPlanSettings>('/api/settings/notifications'),
  push:(enabled:boolean,confirmed:boolean)=>confirmed?requestWorkspaceJson<LivePushStatus>('/api/settings/wechat-live-push',{enabled,confirmed:true}):Promise.reject(Error('请确认推送授权操作。')),
  authorize:(action:'authorize'|'revoke',confirmed:boolean,signature?:string)=>{
    if(!confirmed||action==='authorize'&&!signature)return Promise.reject(Error('请核对并确认报告授权。'))
    return requestWorkspaceJson<ReportAuthorization>('/api/reports/delivery-authorization',{action,confirmed:true,...(action==='authorize'?{signature}:{})})
  },
  save:(settings:NotificationSettings,reports?:ReportDeliverySettings)=>requestWorkspaceJson<NotificationPlanSettings>('/api/settings/notifications',notificationSettingsWrite(settings,reports))
}
