import type {OperationRow,OperationsPage,ReportSchedulePlan} from '../api/types'
const kinds:Record<string,string>={'notification-dispatch':'通知调度','report-candidate':'报告候选生成','report-delivery':'报告自动发送','im-assist':'消息 AI 补判','project-assist':'新任务归类','weekly-report':'周报','daily-report':'日报','daily-brief':'每日简报','command-receipt':'指令回执','task-reminder':'任务提醒'}
const channels:Record<string,string>={weixin:'微信',dingtalk:'钉钉',simulation:'模拟通道'}
export function operationLabel(row:OperationRow){
  return [row.kind?(kinds[row.kind]??'后台作业'):'',row.channel?(channels[row.channel]??'其他渠道'):''].filter(Boolean).join(' · ')
}
export const operationReasons:Record<string,string>={REPORT_CONSENT_REVOKED:'报告授权已撤回或变更，未发送',CHANNEL_UNAVAILABLE:'微信连接未就绪',WECHAT_REJECTED:'微信明确拒绝或授权已失效',PROVIDER_REJECTED:'模型拒绝或返回无效内容',DELIVERY_UNKNOWN:'回执不明确，未重发',STALE_SCHEDULE:'计划已变更或超过执行时段',HISTORICAL_RECEIPT:'已有历史回执，未补发',ALREADY_ACCEPTED:'已有受理回执，未重发',ALREADY_HANDLED:'已有处理回执，未重发',SEND_FAILED:'通道明确拒绝',CANDIDATE_DISCARDED:'候选稿已忽略',MODEL_UNVERIFIED:'候选稿未通过模型验证',MATERIAL_CHANGED:'工作素材有更新，未发送',DRAFT_CHANGED:'已有人工修改，未覆盖或发送',OUTPUT_INVALID:'模型输出无效',GENERATION_FAILED:'报告生成失败',GENERATION_CANCELLED:'报告生成已取消',MATERIAL_TOO_LARGE:'报告素材超限',GENERATION_UNCONFIRMED:'模型结果不明确，未重试',AUTHORIZATION_CHANGED:'自动处理授权已变更',EVIDENCE_INSUFFICIENT:'原文依据不足，请手动确认',SOURCE_CHANGED:'来源已变更，请核对最新内容',AMBIGUOUS_TASK:'同名任务不唯一，请手动关联',LEASE_EXPIRED:'执行中断，请检查处理结果',MODEL_UNAVAILABLE:'模型不可用，保留待确认',PROVIDER_RETRYABLE:'模型暂忙，请稍后检查处理结果'}

export const operationStates:Record<string,string>={queued:'待执行',running:'执行中',succeeded:'成功',sent:'已发送',unknown:'送达未确认',failed:'失败',cancelled:'已取消'}
export function operationState(row:OperationRow){return row.state==='sent'&&row.channel==='simulation'?'模拟受理':row.state==='sent'&&row.channel==='weixin'?'微信已受理':operationStates[row.state]??row.state}
export function pushPlanStatus(result:OperationsPage|null|undefined){
  const plan=result?.notificationPlan,push=result?.livePush
  if(!plan)return '正在读取';if(!plan.enabled)return '通知规则已停用';if(!push)return result?.schedulerMode==='simulation'?'仅模拟通知':'已保存规则，未开启实际推送'
  return ({live:'已开启',waiting:'等待微信连接',unavailable:'需重新确认绑定',off:'未开启实际推送'} as const)[push.state]
}
export function reportPlanStatus(plan:ReportSchedulePlan|undefined){
  if(!plan)return '';if(plan.enabled)return plan.connected?'已授权 · 运行中':'已授权 · 等待微信连接'
  if(!plan.plans.some(row=>row.configured))return '未启用自动发送'
  return ({WECHAT_UNCONFIGURED:'未绑定微信',MODEL_UNCONFIGURED:'未配置写作模型',SETTINGS_INVALID:'配置无法读取',PREVIEW_ONLY:'已保存规则，本实例不自动发送',SIMULATION_ONLY:'仅模拟发送'} as Record<string,string>)[plan.reason??'']??'等待自动发送授权'
}
const weekdays=['周日','周一','周二','周三','周四','周五','周六']
export const reportRunLabels:Record<string,string>={generating:'正在生成',empty:'本期暂无素材',queued:'待执行',running:'生成中',succeeded:'候选已生成',cancelled:'未发送',failed:'执行失败',sent:'微信已受理',unknown:'送达未确认','too-large':'素材超限'}
export const reportScheduleLabel=(row:ReportSchedulePlan['plans'][number])=>(row.configured?'':'未启用 · ')+(row.kind==='daily'?'每天':weekdays[row.weekday??0])+' '+row.clock
export function deadlinePlanLabel(plan:NonNullable<OperationsPage['notificationPlan']>){return plan.deadline?'提前 '+[...new Set([plan.first,plan.second])].join('、')+' 小时':'已停用'}
export function briefPlanLabel(result:OperationsPage){const plan=result.notificationPlan;if(!plan)return '未配置';return plan.brief?'每天 '+plan.clock+(result.briefSuppressed?' · AI 日报替代':''):'已停用 · '+plan.clock}
