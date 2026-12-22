import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {acceptanceRelease} from './acceptance-release.mjs';
import {fail,readBody} from './workspace-request.mjs';

const sha=s=>createHash('sha256').update(s).digest();
const same=(a,b)=>timingSafeEqual(sha(a),sha(b));

export function createWorkspaceSessions({key,clock,localRelease,acceptance,tryout}){
  const sessions=new Map(), ttl=12*3600000, maxSessions=10;
  const sessionCookie=tryout?'niuma_tryout_160':acceptance?acceptanceRelease.sessionCookie:localRelease?'niuma_desktop_local':'niuma_preview';
  const sessionPattern=new RegExp('(?:^|;\\s*)'+sessionCookie+'=([A-Za-z0-9_-]{43})(?:;|$)');
  const launchTickets=new Map(), ticketLifetime=60_000;
  const pruneTickets=now=>{for(const [id,expires] of launchTickets)if(expires<=now)launchTickets.delete(id);};
  const establishSession=(res,now)=>{
    while(sessions.size>=maxSessions)sessions.delete(sessions.keys().next().value);
    const id=randomBytes(32).toString('base64url');
    sessions.set(id,now+ttl);
    res.setHeader('Set-Cookie',sessionCookie+'='+id+'; Path=/api/; HttpOnly; SameSite=Strict; Max-Age='+ttl/1000);
  };
  let failures=[];

  function active(token,now=clock()){return (sessions.get(token)??0)>now;}
  async function authenticate({req,res,pathname,searchParams,now,send}){
    for(const [id,expires] of sessions) if(expires<=now) sessions.delete(id);
    if(pathname==='/api/desktop-session'&&localRelease&&req.method==='POST') {
      if(searchParams.size)fail(400,'启动验证不接受查询参数');
      const {ticket}=await readBody(req,256);
      if(typeof ticket!=='string'||!(/^[A-Za-z0-9_-]{43}$/u.test(ticket)))fail(401,'请从罗盘菜单栏重新打开工作台');
      const checkedAt=clock();
      pruneTickets(checkedAt);
      if(!launchTickets.delete(ticket))fail(401,'请从罗盘菜单栏重新打开工作台');
      establishSession(res,checkedAt);
      return send(200,{ok:true});
    }
    if(pathname==='/api/session'&&req.method==='POST') {
      if(localRelease)fail(404,'本地版请从应用打开工作台');
      failures=failures.filter(t=>t>now-60000);
      if(failures.length>=8) fail(429,'尝试过多，请稍后再试');
      const {key:supplied}=await readBody(req);
      if(typeof supplied!=='string'||supplied.length>256||!same(key,supplied)) {failures.push(now);fail(401,'口令错误');}
      failures=[];
      establishSession(res,now);
      return send(200,{ok:true});
    }
    const token=(req.headers.cookie??'').match(sessionPattern)?.[1];
    if(!sessions.has(token)) fail(401,'请先解锁预览');
    return token;
  }
  function issueDesktopLaunch(){
    const now=clock();
    pruneTickets(now);
    while(launchTickets.size>=8)launchTickets.delete(launchTickets.keys().next().value);
    const ticket=randomBytes(32).toString('base64url');
    launchTickets.set(ticket,now+ticketLifetime);
    return ticket;
  }
  return {active,authenticate,issueDesktopLaunch:localRelease?issueDesktopLaunch:undefined};
}
