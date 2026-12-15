import {openSync,closeSync,readSync,fstatSync,constants} from 'node:fs';
import {join} from 'node:path';

function secureToken(path){
  let fd;
  try {
    fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const stat=fstatSync(fd),buf=Buffer.alloc(521);
    if(!stat.isFile()||stat.size>520||(stat.mode&0o077)||(process.getuid&&process.getuid()!==stat.uid)) return;
    const count=readSync(fd,buf,0,buf.length,0),token=buf.subarray(0,count).toString('utf8').trim();
    if(count<=520&&/^[A-Za-z0-9_-]{32,512}$/.test(token)) return token;
  } catch { /* No secure file is the default: the gateway stays disabled. */ }
  finally {if(fd!==undefined) closeSync(fd);}
}
export function harnessEnvironment(env,dir) {
  const inherited={...env};
  if(!dir) return inherited;
  for(const [key,file] of [['NIUMA_HARNESS_READ_TOKEN','harness-read-token'],['NIUMA_HARNESS_WRITE_TOKEN','harness-write-token']]){
    if(inherited[key]!==undefined) continue; // Explicit configuration takes precedence.
    const token=secureToken(join(dir,file));
    if(token) inherited[key]=token;
  }
  return inherited;
}
