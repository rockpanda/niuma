import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,symlinkSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createDesktopServer} from '../database/desktop-server.mjs';
import {startDesktopCandidate} from '../database/rc-desktop-entry.mjs';

const project=fileURLToPath(new URL('../',import.meta.url));
const key='synthetic-desktop-composition';
function temporary(t){
  const dir=mkdtempSync(join(tmpdir(),'niuma-composition-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('桌面组装拒绝模拟开关和外部注入的报告配置，且不创建业务服务',()=>{
  for(const name of ['notificationSimulation','hearingImportToken','imFixture','channelRehearsalFixture',
    'reportFixturePolish','reportDeliverySettings','reportDeliverySimulation','projectFixtureAssist','hearingFixtureAssist']){
    assert.throws(()=>createDesktopServer({localRelease:true,key,[name]:true}),/不得启用联调/);
  }
});

test('桌面和验收模式只注册正式设置接口，模拟路由不可用',async t=>{
  const root=temporary(t);
  for(const acceptance of [false,true]){
    const app=await startDesktopCandidate({key,workspace:join(root,String(acceptance)),localRelease:true,acceptance,port:0});
    try{
      const origin=app.origin;
      const headers={origin,'Content-Type':'application/json'};
      const post=(path,body)=>fetch(origin+path,{method:'POST',headers,body:JSON.stringify(body)});
      const settings=()=>fetch(origin+'/api/settings/notifications',{headers});
      assert.equal((await settings()).status,401);
      const login=await post('/api/desktop-session',{ticket:app.issueDesktopLaunch()});
      assert.equal(login.status,200);
      headers.cookie=login.headers.get('set-cookie').split(';')[0];
      const plan=await (await settings()).json();
      assert.equal(plan.reportDeliveryMode,'local');
      assert.equal(plan.mode,'off');
      for(const path of ['/api/fixture/channel-rehearsal','/api/fixture/im/receive','/api/reports/candidate']){
        assert.equal((await post(path,{})).status,404,path);
      }
    }finally{await app.close();}
  }
});

test('桌面打包模块不含模拟入口，独立加载并完成启动自检',{skip:process.platform==='win32'},t=>{
  const root=temporary(t),database=join(root,'database');
  mkdirSync(database);
  execFileSync('bash',[join(project,'desktop/macos/copy-runtime-modules.sh'),database]);
  assert.deepEqual(readdirSync(database).filter(name=>name==='preview-server.mjs'||name.endsWith('-fixture.mjs')),[]);
  for(const name of ['database/migrations','dist','ai','vendor','im-intake.mjs','archive-search.mjs','weixin.mjs','integrations.mjs']){
    symlinkSync(join(project,name),join(root,name));
  }
  const result=execFileSync(process.execPath,[join(database,'rc-desktop-entry.mjs'),'--self-test'],{
    cwd:root,encoding:'utf8',timeout:20000,env:{...process.env,NIUMA_DESKTOP_LOCAL_RELEASE:'0',NIUMA_DESKTOP_ROUTED:'0'}
  });
  assert.match(result,/自检通过/);
});
