import test from 'node:test'
import assert from 'node:assert/strict'
import {withAttachmentDraft,stageAttachment,attachmentDownloadPath,validateAttachmentUploads} from '../frontend/src/api/attachment-commands.ts'
import {taskCommands} from '../frontend/src/api/task-commands.ts'
import {activityMessage,activityTime} from '../frontend/src/workbench/core/task-activity-model.ts'
const file=(name='说明.txt')=>({name,type:'text/plain',size:3,blob:new Blob(['abc'])})
const mock=(failStage=false)=>{
 const calls=[]
 const fetchImpl=async(url,options)=>{
  calls.push({url:new URL(url),options})
  if(url.pathname==='/api/attachments/stage'){
   if(failStage&&calls.length===2)return Response.json({error:'暂无空间'},{status:429})
   return Response.json({token:'staged-'+calls.length,expiresAt:123},{status:201})
  }
  return Response.json({ok:true})
 }
 return {calls,options:{origin:'http://127.0.0.1:64146',fetchImpl}}
}
test('附件仅保存时暂存，消息来源命令携带修订和事务载荷，成功后清理暂存凭证',async()=>{
 const {calls,options}=mock()
 const actual=await withAttachmentDraft({keep:[],files:[file()]},async attachments=>taskCommands.create({title:'合成'},{kind:'message',id:'msg',expectedRevision:'revision-x'},attachments),options)
 assert.deepEqual(actual,{path:'/api/messages/convert',body:{id:'msg',expectedRevision:'revision-x',draft:{title:'合成'},attachments:{keep:[],add:['staged-1']}}})
 assert.equal(calls[0].url.searchParams.get('name'),'说明.txt')
 assert.equal(calls[0].options.redirect,'error');assert.equal(calls[0].options.credentials,'same-origin')
 assert.equal(await calls[0].options.body.text(),'abc')
 assert.equal(calls[1].url.pathname,'/api/attachments/discard')
 assert.deepEqual(JSON.parse(calls[1].options.body),{token:'staged-1'})
 assert.equal(attachmentDownloadPath('a/b'),'/api/attachments/download?id=a%2Fb')
})
test('部分暂存或保存失败清理全部已取得的凭证，不伪造成功或自动重试',async()=>{
 const first=mock(true),draft={keep:['old'],files:[file(),file('2.txt')]}
 let wrote=false
 await assert.rejects(withAttachmentDraft(draft,async()=>{wrote=true},first.options),/暂无空间/)
 assert.equal(wrote,false);assert.equal(first.calls.at(-1).url.pathname,'/api/attachments/discard')
 const second=mock()
 await assert.rejects(withAttachmentDraft(draft,async()=>{throw Error('版本冲突')},second.options),/版本冲突/)
 assert.deepEqual(second.calls.slice(2).map(c=>JSON.parse(c.options.body).token),['staged-1','staged-2'])
 assert.equal(draft.files.length,2);assert.deepEqual(draft.keep,['old'])
 assert.throws(()=>validateAttachmentUploads([file('../bad')]),/名称/)
 assert.throws(()=>validateAttachmentUploads(Array.from({length:21},()=>file())),/最多 20/)
 assert.equal(await withAttachmentDraft(undefined,async edit=>edit===undefined,second.options),true)
})
test('正式和 Router 任务动态共用字段和时间解释',()=>{
 assert.equal(activityMessage({kind:'updated',detail:'board:waiting'}),'更新任务：状态 → 等反馈')
 assert.equal(activityMessage({kind:'updated',detail:'title,steps'}),'更新任务：任务名称、子任务')
 assert.equal(activityMessage({kind:'legacy',detail:'原记录'}),'原记录')
 assert.match(activityTime(Date.parse('2026-12-20T16:00:00Z')),/2026\/12\/21.*00:00/)
})
