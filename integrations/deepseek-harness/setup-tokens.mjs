import {writeFile,realpath,stat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {randomBytes} from 'node:crypto';

const [, , target, ...flags]=process.argv;
if(!target||flags.some(flag=>flag!=='--write')||flags.length>1) {
  console.error('用法：node setup-tokens.mjs <已有罗盘数据目录> [--write]');
  process.exit(2);
}
const dir=await realpath(resolve(target)),details=await stat(dir);
if(!details.isDirectory()||(process.getuid&&process.getuid()!==details.uid)||(details.mode&0o022)) {
  console.error('需要当前用户所有且其他人不可写入的罗盘数据目录。');
  process.exit(2);
}
for(const file of ['harness-read-token',...(flags.includes('--write')?['harness-write-token']:[])]) {
  try {
    await writeFile(join(dir,file),randomBytes(32).toString('base64url')+'\n',{flag:'wx',mode:0o600});
    console.log('已创建 '+join(dir,file)+'（不显示内容）');
  } catch (error) {
    if(error.code!=='EEXIST') throw error;
    console.log('保留已有 '+join(dir,file)+'；不覆盖。');
  }
}
