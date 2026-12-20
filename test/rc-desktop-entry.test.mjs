import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

test('桌面测试组件通过符号链接路径实际执行自检并恢复任务',t=>{
  const temp=mkdtempSync(join(tmpdir(),'niuma-native-entry-'));
  t.after(()=>rmSync(temp,{recursive:true,force:true}));
  const alias=join(temp,'project');
  symlinkSync(fileURLToPath(new URL('../',import.meta.url)),alias,'dir');
  const run=spawnSync(process.execPath,[join(alias,'database','rc-desktop-entry.mjs'),'--self-test'],{encoding:'utf8',timeout:15000});
  assert.equal(run.status,0,run.stderr);
  assert.match(run.stdout,/牛马罗盘桌面测试版自检通过/);
});

test('本地正式版的启动器实际执行隔离数据回读和正式版本标签自检',()=>{
  const entry=fileURLToPath(new URL('../database/rc-desktop-entry.mjs',import.meta.url));
  const run=spawnSync(process.execPath,[entry,'--self-test'],{
    env:{...process.env,NIUMA_DESKTOP_LOCAL_RELEASE:'1'},encoding:'utf8',timeout:15000
  });
  assert.equal(run.status,0,run.stderr);
  assert.match(run.stdout,/牛马罗盘本地版自检通过/);
});
