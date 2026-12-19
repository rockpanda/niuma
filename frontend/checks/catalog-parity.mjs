import assert from 'node:assert/strict'

export async function checkCatalogParity(evaluate,viewport) {
  assert.equal(await evaluate("typeof NiumaBoardUI.renderCatalog"),'function')
  const posture = () => evaluate("(()=>{const host=document.querySelector('#advanced-panel');return [...host.querySelectorAll('.page-heading,.board-controls,.board-lanes,.workspace-cards,.project-profile,.workspace-stats,.project-sections,.list-management-controls,.list-management-items')].map(a=>[a.className,a.innerText,a.offsetWidth,a.offsetHeight,[...a.querySelectorAll('button,select')].map(e=>[e.className,e.id,e.type,e.title,e.value]),[...a.querySelectorAll('svg path')].map(e=>e.getAttribute('d'))]);})()")
  for(const view of ['board','projects','project:example-project','lists']){
    await evaluate('navigate('+JSON.stringify(view)+')')
    assert.equal(await evaluate("Boolean(document.querySelector('#advanced-panel [data-vue-catalog]'))"), true)
    for(const width of [1440,390]){
      await viewport(width)
      const migrated=await posture()
      await evaluate("window.NiumaBoardUI=undefined;renderPanel();")
      assert.deepEqual(migrated,await posture(),view+' at width '+width)
      await evaluate("window.NiumaBoardUI=window.boardVueImpl;renderPanel();")
    }
  }
  await evaluate("document.querySelector('#list-layout-list').click()")
  assert.equal(await evaluate("document.querySelector('.list-management-items').dataset.listLayoutView"),'list')
  await evaluate("navigate('projects');document.querySelector('#board-project-add').click()")
  assert.equal(await evaluate("Boolean(document.querySelector('#dialog-body [data-vue-catalog] #project-form'))"),true)
  await evaluate("(()=>{const f=document.querySelector('#project-form');f.elements.name.value='Vue项目表单';f.elements.owner.value='Vue负责人';f.elements.startDate.value='2026-12-19';f.elements.summary.value='项目说明';f.requestSubmit()})()")
  assert.equal(await evaluate("data.projects.find(p=>p.name==='Vue项目表单')?.owner"),'Vue负责人')
  assert.equal(await evaluate("document.querySelector('.project-facts dd')?.textContent"),'Vue负责人')
  // Ten overdue items exercise summary overflow, an eight-row page and detail-row task navigation.
  await evaluate("window.catalogTasksBefore=data.tasks; data.tasks=[...data.tasks,...Array.from({length:10},(_,i)=>({...defaultRow(),id:'synthetic-overdue-'+i,title:'合成逾期 '+i,projectId:'example-project',date:shifted(-1)}))];navigate('project:example-project')")
  assert.equal(await evaluate("document.querySelectorAll('.project-sections .project-task').length"),3)
  await evaluate("document.querySelector('[data-project-summary]').click()")
  assert.equal(await evaluate("document.querySelector('#project-metric-title').textContent"),'风险与待跟进')
  assert.equal(await evaluate("document.querySelectorAll('.project-metric-list li').length"),8)
  assert.equal(await evaluate("document.activeElement.id"),'project-metric-title')
  await evaluate("document.querySelector('[data-project-metric-page=\"2\"]').click()")
  assert.equal(await evaluate("document.querySelectorAll('.project-metric-list li').length"),2)
  assert.equal(await evaluate("Boolean(document.querySelector('.project-metric-list [data-task]'))"),true)
  await evaluate("document.querySelector('#project-metric-close').click(); data.tasks=window.catalogTasksBefore; delete window.catalogTasksBefore")
  await evaluate("setBoardFilters('*','*');navigate('board')")
}
