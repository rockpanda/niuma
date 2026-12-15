import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync, rmSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {webcrypto} from 'node:crypto';
import {createContext,runInContext} from 'node:vm';
import {createCollabServer} from '../server.mjs';

test('邀请、成员隔离、临时参与、回填和持久化',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'niuma-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const ownerKey='local-test-only-'+ 'a'.repeat(30);
  const origin='http://127.0.0.1';
  const server=createCollabServer({dir,ownerKey,origin});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const base=origin+':'+server.address().port;
  const client=()=>{
    let cookie='';
    return async(path,body,source=origin)=>{
      const r=await fetch(base+'/api/collab/'+path,{method:body===undefined?'GET':'POST',
        headers:{cookie,...(body===undefined?{}:{'Content-Type':'application/json',origin:source})},
        body:body===undefined?undefined:JSON.stringify(body)});
      const next=r.headers.get('set-cookie');
      if(next) cookie=next.split(';')[0];
      return {status:r.status,body:await r.json()};
    };
  };
  const owner=client(), network=client(), software=client(), guest=client(), anonymous=client();
  const token=invite=>invite.path.split('#')[1];
  const draft={title:'负载均衡切换验证',detail:'仅共享验证请求',taskId:'local-1',clientId:'unique-1'};
  assert.equal((await owner('overview')).status,401);
  assert.equal((await owner('owner/login',{key:ownerKey},'https://other.test')).status,403);
  assert.equal((await owner('owner/login',{key:ownerKey})).status,200);
  const invite=(name,role)=>owner('members',{name,project:'川航',role});
  const a=await invite('测试同事甲','网络'), b=await invite('测试同事乙','软件');
  assert.equal(a.status,201);
  assert.equal(b.status,201);
  const members=(await owner('overview')).body.members;
  assert.equal(members.every(m=>!m.active),true);
  assert.equal((await owner('requests',{...draft,memberId:members[0].id})).status,400);
  assert.equal((await network('activate',{token:token(a.body),proof:'错误码'})).status,403);
  assert.equal((await network('activate',{token:token(a.body),proof:a.body.proof})).status,200);
  assert.equal((await anonymous('activate',{token:token(a.body),proof:a.body.proof})).status,403);
  assert.equal((await software('activate',{token:token(b.body),proof:b.body.proof})).status,200);
  const created=await owner('requests',{...draft,memberId:members[0].id});
  assert.equal(created.status,201);
  const id=created.body.id;
  assert.equal((await owner('requests',{...draft,memberId:members[0].id})).body.id,id);
  assert.equal((await network('inbox')).body.requests[0].detail,draft.detail);
  assert.equal((await network('inbox')).body.requests[0].taskId,undefined);
  assert.equal((await software('inbox')).body.requests.length,0);
  assert.equal((await network('overview')).status,401);
  assert.equal((await anonymous('inbox')).status,401);
  assert.equal((await software('reply',{id,text:'无权回复'})).status,404);
  const temp=await owner('requests',{...draft,title:'临时协办',clientId:'unique-2',guestName:'测试访客'});
  assert.equal((await guest('activate',{token:token(temp.body),proof:temp.body.proof})).status,200);
  assert.deepEqual((await guest('inbox')).body.requests.map(r=>r.id),[temp.body.id]);
  assert.equal((await guest('reply',{id,text:'越界'})).status,404);
  const result='切换通过，告警待复核';
  assert.equal((await network('reply',{id,text:result})).status,200);
  assert.equal((await network('reply',{id,text:result})).status,409);
  assert.equal((await owner('overview')).body.requests.find(r=>r.id===id).reply.text,result);
  assert.equal((await owner('requests/review',{id})).status,200);
  assert.equal((await owner('requests/review',{id})).status,200);
  assert.equal(JSON.parse(readFileSync(join(dir,'collab.json'),'utf8')).requests.find(r=>r.id===id).status,'reviewed');
  assert.equal((await fetch(base+'/collaborate.html')).status,200);
  assert.equal((await fetch(base+'/data/collab.json')).status,404);
});

test('现有工作台入口与自然语言找人',()=>{
  const elements=new Map();
  const button=()=>({innerHTML:'',style:{},dataset:{},setAttribute(){},toggleAttribute(){},focus(){},classList:{toggle(){},contains(){return false}}});
  const document={getElementById(id){if(!elements.has(id)) elements.set(id,button());return elements.get(id)},
    querySelector:button,querySelectorAll:()=>[],addEventListener(){}};
  const localStorage={value:null,getItem(){return this.value},setItem(_,value){this.value=value}};
  const ctx=createContext({document,crypto:webcrypto,localStorage,clearTimeout(){},setTimeout(){},setInterval(){},assert});
  for(const name of ['intake-rules.js','app.js','advanced.js','planner.js','reports.js','collab.js'])runInContext(readFileSync(new URL('../dist/'+name,import.meta.url),'utf8'),ctx);
  runInContext(`
    assert.match($("project-nav").innerHTML,/按需协作/);
    assert.match($("knowledge-nav").innerHTML,/日报/);
    navigate("collab");
    assert.match($("advanced-panel").innerHTML,/所有者口令/);
    const people=[
      {name:"甲",project:"川航",role:"网络",active:true},
      {name:"乙",project:"川航",role:"应用",active:true},
      {name:"丙",project:"川航",role:"网络",active:false}
    ];
    assert.equal(rankCollaborators(people,"找川航负责网络的同事")[0].name,"甲");
    assert.equal(rankCollaborators(people,"丙").length,0);
    const task=data.tasks[0];
    const request={id:"reply-01",taskId:task.id,recipient:"测试人员",reply:{text:"验证通过"}};
    task.notes="原始备注";
    writeCollabResult(request);
    writeCollabResult(request);
    const saved=JSON.parse(localStorage.value).tasks.find(t=>t.id===task.id);
    assert.match(saved.notes,/原始备注/);
    assert.equal(saved.notes.split("验证通过").length,2);
    assert.equal(saved.collabApplied[0],"reply-01");
    assert.equal(saved.activity[0].message,"写回协作结果");
    assert.throws(()=>writeCollabResult({...request,taskId:"missing"}),/找不到关联/);
    assert.throws(()=>writeCollabResult({...request,id:"reply-02",reply:{text:"长".repeat(3000)}}),/备注上限/);
  `,ctx);
});
