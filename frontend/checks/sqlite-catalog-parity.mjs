import assert from 'node:assert/strict'

/** Requires the original workbench authenticated against an isolated SQLite preview. */
export async function checkSqliteCatalog(evaluate,poll) {
  const projectName='合成联调项目',listName='合成联调清单'
  assert.equal(await evaluate('document.body.dataset.workbenchSqlite'), 'true')
  const action = script => evaluate('(()=>{'+script+'})()')
  await action("navigate('projects');document.querySelector('#board-project-add').click()")
  await action("const f=document.querySelector('#project-form');f.elements.name.value='合成联调项目';f.elements.owner.value='合成负责人';f.elements.startDate.value='2026-12-20';f.elements.dueDate.value='2026-12-30';f.elements.aliases.value='合成简称；另一个简称';f.elements.summary.value='合成项目说明';f.requestSubmit()")
  await poll(()=>evaluate("!document.querySelector('#dialog').open&&Boolean(document.querySelector('.project-profile'))"))
  const project=await evaluate("workbenchSqliteRequest('/api/workspace').then(w=>w.projects.find(row=>row.name==='合成联调项目'))")
  assert.equal(project.name,projectName)
  assert.deepEqual(project.aliases,['合成简称','另一个简称'])
  assert.equal(project.owner,'合成负责人')
  assert.equal(await evaluate("document.querySelector('.project-facts dd').textContent"),'合成负责人')
  await action("document.querySelector('#board-project-edit').click();const f=document.querySelector('#project-form');f.elements.owner.value='修改后负责人';f.requestSubmit()")
  await poll(()=>evaluate("!document.querySelector('#dialog').open&&document.querySelector('.project-facts dd')?.textContent==='修改后负责人'"))
  assert.equal(await evaluate("workbenchSqliteRequest('/api/workspace').then(w=>w.projects.find(row=>row.name==='合成联调项目').owner)"),'修改后负责人')
  await action("openListManagement('active');document.querySelector('#manage-list-add').click()")
  await action("const f=document.querySelector('#list-form');f.elements.name.value='合成联调清单';f.elements.color.value='#71dabe';f.requestSubmit()")
  await poll(()=>evaluate("!document.querySelector('#dialog').open&&Boolean(data.lists.find(row=>row.name==='合成联调清单'))"))
  const list=await evaluate("workbenchSqliteRequest('/api/workspace').then(w=>w.lists.find(row=>row.name==='合成联调清单'))")
  assert.equal(list.name,listName)
  assert.equal(list.color,'#71dabe')
  await action(`openListManagement('active');const id=data.lists.find(row=>row.name==='合成联调清单').id;document.querySelector('[data-list-action=edit][data-list-id="'+id+'"]').click();const f=document.querySelector('#list-form');f.elements.name.value='更新合成清单';f.elements.color.value='#ad9aff';f.requestSubmit()`)
  await poll(()=>evaluate("!document.querySelector('#dialog').open&&Boolean(data.lists.find(row=>row.name==='更新合成清单'))"))
  const saved=await evaluate("workbenchSqliteRequest('/api/workspace').then(w=>w.lists.find(row=>row.name==='更新合成清单'))")
  assert.equal(saved.id,list.id)
  assert.equal(saved.color,'#ad9aff')
}
