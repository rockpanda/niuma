// Both schedulers use the date of the scheduled instant in Beijing, including
// the part of a late-night grace window that falls on the next calendar day.
const minute=60000,zone=480*minute;
export function reportWindows(now,{dailyTime,weeklyTime,weeklyDay,graceMinutes}){
  const rows=[],midnight=Math.floor((now+zone)/86400000)*86400000-zone;
  for(const [type,time] of [['daily',dailyTime],['weekly',weeklyTime]]){
    if(!time)continue;
    const [hour,min]=time.split(':').map(Number);
    let at=midnight+(hour*60+min)*minute;
    if(at>now)at-=86400000;
    if(now-at>=graceMinutes*minute)continue;
    const local=new Date(at+zone);
    if(type==='weekly'&&local.getUTCDay()!==weeklyDay)continue;
    rows.push({type,day:local.toISOString().slice(0,10),at});
  }
  return rows;
}
