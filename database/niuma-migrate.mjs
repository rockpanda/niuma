import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { migrateLegacy } from './legacy-import.mjs';
import { applyLegacyWechatHistory } from './legacy-wechat-sync.mjs';
import { openPreviewWorkspace } from './preview-mcp.mjs';

try {
  const {values}=parseArgs({options:{browser:{type:'string'},server:{type:'string'},'apply-to':{type:'string'},'sync-wechat-to':{type:'string'},help:{type:'boolean'}}});
  if (values.help) {
    console.log('Usage: node database/niuma-migrate.mjs --browser <backup.json> [--server <collab-copy.json>] [--apply-to <new-dir> | --sync-wechat-to <existing-isolated-dir>]');
  } else {
    if (!values.browser) throw new Error('Pass --browser with a v1.2.3 backup JSON; no default data paths are read');
    if (values['apply-to']==='') throw new Error('Specify a new output directory');
    const load=path=>{
      try {return JSON.parse(readFileSync(path,'utf8'));} catch {throw new Error('Unable to read a valid input JSON file');}
    };
    const browser=load(values.browser),server=values.server?load(values.server):undefined;
    if(values['sync-wechat-to']!==undefined) {
      if(values['apply-to']!==undefined||!server||!values['sync-wechat-to']) throw Error('Sync requires --server and an existing isolated destination, not --apply-to');
      if(existsSync(join(values['sync-wechat-to'],'RECOVERY.json'))) throw Error('保留快照不变，请指定独立运行工作区而非恢复快照');
      const db=openPreviewWorkspace(values['sync-wechat-to'],{writable:true});
      try {console.log(JSON.stringify(applyLegacyWechatHistory(db,{browser,server,verifyWorkspace:true}),null,2));}
      finally {db.close();}
    } else console.log(JSON.stringify(migrateLegacy({browser,server,output:values['apply-to']}),null,2));
  }
} catch(error) {
  console.error('Migration refused:',error.message);
  process.exitCode=1;
}
