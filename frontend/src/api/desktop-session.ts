import {requestWorkspaceJson,type RequestOptions} from './transport.ts'

// A desktop ticket is a one-time credential. Remove it before the router or
// application starts, and never put it in state, persistent storage or logs.
export async function connectDesktopLaunch(location:Pick<Location,'hash'|'pathname'|'search'|'origin'>,history:Pick<History,'replaceState'>,local:boolean,options:RequestOptions={}){
  if(!local||!location.hash.startsWith('#niuma-open='))return false
  const ticket=location.hash.slice('#niuma-open='.length)
  history.replaceState(null,'',location.pathname+location.search+'#/today')
  if(!/^[A-Za-z0-9_-]{43}$/.test(ticket))return false
  try{
    await requestWorkspaceJson('/api/desktop-session',{ticket},{...options,origin:location.origin})
    return true
  }catch{return false}
}
