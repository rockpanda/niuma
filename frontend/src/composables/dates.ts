export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })
export const dateKey = (date: Date) => date.toISOString().slice(0,10)
export const parseDay = (value: string) => new Date(value + 'T00:00:00Z')
export function validDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = parseDay(value)
  return Number.isFinite(date.getTime()) && dateKey(date) === value
}
export function shiftDay(value: string, offset: number) {
  const date = parseDay(value)
  date.setUTCDate(date.getUTCDate() + offset)
  return dateKey(date)
}
export function shiftMonth(month: string, offset: number) {
  const date = parseDay(month + '-01')
  date.setUTCMonth(date.getUTCMonth() + offset)
  return dateKey(date).slice(0,7)
}
export function monthDays(month: string) {
  const first = parseDay(month + '-01')
  const shift = (first.getUTCDay() + 6) % 7
  const last=new Date(first.getTime())
  last.setUTCMonth(last.getUTCMonth()+1,0)
  const count=Math.ceil((shift+last.getUTCDate())/7)*7
  return Array.from({ length: count }, (_, index) => shiftDay(month + '-01', index - shift))
}
export const monthLabel = (month: string) => month.slice(0,4) + '年' + Number(month.slice(5)) + '月'
export function formatDateTime(value: string | number | null | undefined) {
  if(value===null||value===undefined||value==='') return '未设置'
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(date) : '日期待核对'
}
