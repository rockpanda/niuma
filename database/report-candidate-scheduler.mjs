// Candidate-only scheduling: there is deliberately no transport or draft-save capability.
import {reportWindows} from './report-window.mjs';
const isTime=value=>typeof value==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

export function createReportCandidateScheduler({worker,clock=Date.now,dailyTime='22:00',weeklyTime='22:00',weeklyDay=0,graceMinutes=10,readPolicy}={}) {
  if(typeof worker?.generate!=='function'||typeof clock!=='function'||
    [dailyTime,weeklyTime].some(value=>value!==null&&!isTime(value))||
    !Number.isInteger(weeklyDay)||weeklyDay<0||weeklyDay>6||
    !Number.isInteger(graceMinutes)||graceMinutes<1||graceMinutes>30)throw new TypeError('无效的候选稿调度设置');
  let ticking=false;
  const settled=new Map();
  return {async tick(){
    if(ticking)return [];
    ticking=true;
    try {
      const plan=readPolicy?readPolicy():{dailyTime,weeklyTime};
      if([plan.dailyTime,plan.weeklyTime].some(value=>value!==null&&!isTime(value)))throw Error('无效的候选稿调度设置');
      const due=reportWindows(clock(),{...plan,weeklyDay,graceMinutes});
      const outcomes=await Promise.allSettled(due.filter(({type,day})=>settled.get(type)!==day).map(async ({type:kind,day})=>{
        const {state}=await worker.generate({kind,day});
        // Empty periods can pick up newly saved evidence while the window is
        // open. The worker owns persistent deduplication and retry leases.
        if(['ready','adopted','discarded','failed','cancelled'].includes(state))settled.set(kind,day);
        return {kind,day,state};
      }));
      if(outcomes.some(outcome=>outcome.status==='rejected'))throw Error('候选稿任务运行失败');
      return outcomes.map(outcome=>outcome.value);
    }finally{ticking=false;}
  }};
}
