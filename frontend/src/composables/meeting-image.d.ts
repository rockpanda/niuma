import type { MeetingDetail } from '../api/types'
export function renderMeetingImage(row:MeetingDetail): HTMLCanvasElement | null
export function hearingSections(summary:string): {id:string;title:string;lines:string[];ranges?:string[]}[]
