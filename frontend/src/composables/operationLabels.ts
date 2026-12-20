import type {OperationRow} from '../api/types'
const kinds:Record<string,string>={'notification-dispatch':'通知调度','report-candidate':'报告候选生成','report-delivery':'报告自动发送','im-assist':'消息 AI 补判','weekly-report':'周报','daily-report':'日报','daily-brief':'每日简报','command-receipt':'指令回执','task-reminder':'任务提醒'}
const channels:Record<string,string>={weixin:'微信',dingtalk:'钉钉',simulation:'模拟通道'}
export function operationLabel(row:OperationRow){
  return [row.kind?(kinds[row.kind]??row.kind):'',row.channel?(channels[row.channel]??row.channel):''].filter(Boolean).join(' · ')
}
export const operationReasons:Record<string,string>={DELIVERY_UNKNOWN:'回执不明确，未重发',STALE_SCHEDULE:'计划已变更或超过执行时段',HISTORICAL_RECEIPT:'已有历史回执，未补发',ALREADY_ACCEPTED:'已有受理回执，未重发',ALREADY_HANDLED:'已有处理回执，未重发',SEND_FAILED:'通道明确拒绝',CANDIDATE_DISCARDED:'候选稿已忽略',MODEL_UNVERIFIED:'候选稿未通过模型验证',MATERIAL_CHANGED:'工作素材有更新，未发送',DRAFT_CHANGED:'已有人工修改，未覆盖或发送',OUTPUT_INVALID:'模型输出无效',GENERATION_FAILED:'报告生成失败',GENERATION_CANCELLED:'报告生成已取消',MATERIAL_TOO_LARGE:'报告素材超限',GENERATION_UNCONFIRMED:'模型结果不明确，未重试',EVIDENCE_INSUFFICIENT:'消息证据不足，保留待确认',SOURCE_CHANGED:'消息状态已变更，未建任务',MODEL_UNAVAILABLE:'模型不可用，保留待确认',PROVIDER_RETRYABLE:'模型限流，等待重试'}
