import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connectDesktopLaunch} from '../frontend/src/api/desktop-session.ts';
const origin='http://127.0.0.1:65432';
test('桌面票据在同源交换前清理且只在本地模式使用',async()=>{
  const ticket='x'.repeat(43),actions=[];
  const location={hash:'#niuma-open='+ticket,pathname:'/',search:'',origin};
  const history={replaceState(...args){actions.push(['replace',...args]);}};
  const fetchImpl=async(url,options)=>{
    assert.equal(url.href,origin+'/api/desktop-session');
    assert.equal(options.redirect,'error');assert.equal(options.credentials,'same-origin');
    assert.deepEqual(JSON.parse(options.body),{ticket});actions.push(['request']);
    return Response.json({ok:true});
  };
  assert.equal(await connectDesktopLaunch(location,history,false,{fetchImpl}),false);assert.deepEqual(actions,[]);
  assert.equal(await connectDesktopLaunch(location,history,true,{fetchImpl}),true);
  assert.deepEqual(actions,[['replace',null,'','/#/today'],['request']]);
  actions.length=0;assert.equal(await connectDesktopLaunch({...location,hash:'#niuma-open=bad'},history,true,{fetchImpl}),false);
  assert.deepEqual(actions,[['replace',null,'','/#/today']]);
  assert.equal(await connectDesktopLaunch({...location,hash:'#/tasks'},history,true,{fetchImpl}),false);
});
