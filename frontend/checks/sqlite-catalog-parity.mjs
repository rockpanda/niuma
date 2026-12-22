import assert from 'node:assert/strict'

/** Requires the original workbench authenticated against an isolated SQLite preview. */
export async function checkSqliteCatalog(evaluate,poll,{clickVisible,setWidth,fixtureTasks}) {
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
  await clickVisible('.project-profile #project-task-add')
  const taskTitle='项目详情就地新建任务'
  assert.equal(await evaluate("document.querySelector('#task-form')?.elements.projectId?.value"),project.id)
  await action(`const f=document.querySelector('#task-form');f.elements.title.value=${JSON.stringify(taskTitle)};f.requestSubmit()`)
  const created=await poll(()=>evaluate(`workbenchSqliteRequest('/api/workspace').then(w=>w.tasks.find(t=>t.title===${JSON.stringify(taskTitle)}))`),'new contextual project task')
  assert.equal(created.projectId,project.id)
  const [target,other]=fixtureTasks(project.id)
  await evaluate('refreshWorkbenchSqlite()')
  for(const width of [1360,390]){
    await setWidth(width)
    const card='.project-card[data-view="project:'+project.id+'"]',panel='#project-metric-details'
    const metricRow=(scope,id)=>scope+' [data-task="'+id+'"]'
    await evaluate("navigate('projects')")
    await clickVisible(card)
    await poll(()=>evaluate('view==='+JSON.stringify('project:'+project.id)+"&&document.querySelector('.project-profile')"),'correct project card')
    await clickVisible('.project-profile [data-project-metric="allTasks"]')
    assert.equal(await evaluate('Boolean(document.querySelector('+JSON.stringify(metricRow(panel,target.id))+'))'),true)
    assert.equal(await evaluate('Boolean(document.querySelector('+JSON.stringify(metricRow(panel,other.id))+'))'),false)
    await clickVisible(metricRow(panel,target.id),{between:async()=>{
      const selector=JSON.stringify(metricRow(panel,target.id));
      assert.equal(await evaluate(`(async()=>{const row=document.querySelector(${selector});await refreshWorkbenchSqlite();return row===document.querySelector(${selector})})()`),true,
        'unchanged SQLite refresh must not replace the pressed metric row at '+width+'px');
    }})
    await poll(()=>evaluate("document.querySelector('#task-form')?.elements.title.value==="+JSON.stringify(target.title)),'correct task from project metric')
    await evaluate("document.querySelector('#dialog').close();navigate('projects')")
    await clickVisible('[data-project-metric="late"]')
    for(const row of [target,other]){
      assert.equal(await evaluate('Boolean(document.querySelector('+JSON.stringify(metricRow(panel,row.id))+'))'),true)
    }
    await clickVisible(panel+' .project-metric-project[data-view="project:'+project.id+'"]')
    await poll(()=>evaluate('view==='+JSON.stringify('project:'+project.id)+"&&document.querySelector('.project-facts dd')?.textContent==='修改后负责人'"),'correct project from late metric')
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,'project viewport '+width)
  }
  await setWidth(1360)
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
