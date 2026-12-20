// Candidate-only scheduling: there is deliberately no transport or draft-save capability.
const minute=60_000;
const beijingOffset=480*minute;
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
      const now=clock(),local=new Date(now+beijingOffset);
      const day=local.toISOString().slice(0,10);
      const due=time=>{
        if(time===null)return false;
        const at=Date.parse(day+'T'+time+':00+08:00');
        return at<=now&&now<at+graceMinutes*minute;
      };
      const plan=readPolicy?readPolicy():{dailyTime,weeklyTime};
      if([plan.dailyTime,plan.weeklyTime].some(value=>value!==null&&!isTime(value)))throw Error('无效的候选稿调度设置');
      const kinds=[];
      if(due(plan.dailyTime))kinds.push('daily');
      if(local.getUTCDay()===weeklyDay&&due(plan.weeklyTime))kinds.push('weekly');
      const outcomes=await Promise.allSettled(kinds.filter(kind=>settled.get(kind)!==day).map(async kind=>{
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
