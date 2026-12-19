import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { migrateLegacy } from './legacy-import.mjs';

try {
  const {values}=parseArgs({options:{browser:{type:'string'},server:{type:'string'},'apply-to':{type:'string'},help:{type:'boolean'}}});
  if (values.help) {
    console.log('Usage: node database/niuma-migrate.mjs --browser <backup.json> [--server <collab-copy.json>] [--apply-to <new-dir>]');
  } else {
    if (!values.browser) throw new Error('Pass --browser with a v1.2.3 backup JSON; no default data paths are read');
    if (values['apply-to']==='') throw new Error('Specify a new output directory');
    const load=path=>{
      try {return JSON.parse(readFileSync(path,'utf8'));} catch {throw new Error('Unable to read a valid input JSON file');}
    };
    console.log(JSON.stringify(migrateLegacy({browser:load(values.browser),server:values.server?load(values.server):undefined,output:values['apply-to']}),null,2));
  }
} catch(error) {
  console.error('Migration refused:',error.message);
  process.exitCode=1;
}
