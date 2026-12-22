// Each lane uses the existing job service for durable claims and receipts.
// Slow model work must never hold up reminders or create overlapping ticks.
export function createWorkspaceRunner(lanes,{interval=5000,clock=Date.now,onError}={}){
  const pending=new Map(),states=new Map();
  let timer,closing;
  function tick(){
    if(!timer)return Promise.resolve();
    for(const [name,lane] of Object.entries(lanes)){
      if(pending.has(name))continue;
      const state={lastAt:clock(),state:'running'};
      states.set(name,state);
      const work=Promise.resolve().then(()=>timer&&lane.tick()).then(()=>{
        state.state='ok';
      },()=>{state.state='failed';onError?.(name);}).finally(()=>pending.delete(name));
      pending.set(name,work);
    }
    return Promise.all(pending.values());
  }
  function start(){
    if(timer||closing)return;
    for(const lane of Object.values(lanes))lane.start?.({managed:true});
    timer=setInterval(tick,interval);
    timer.unref?.();
  }
  function stop(){
    if(closing)return closing;
    clearInterval(timer);timer=null;
    const stops=Object.values(lanes).map(lane=>lane.stop?.());
    return closing=Promise.allSettled([...pending.values(),...stops]);
  }
  function health(){
    return [...states].filter(([,s])=>s.state==='failed').map(([name,s])=>({name,lastAt:s.lastAt}));
  }
  return {start,stop,tick,health};
}
