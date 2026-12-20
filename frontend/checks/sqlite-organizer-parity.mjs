import assert from 'node:assert/strict';

// Exercise the original Vue dialogs, not the separate demonstration routes.
export async function checkSqliteOrganizer(evaluate,poll) {
  const invoke=expression=>evaluate(`(()=>{${expression}})()`);
  await evaluate("navigate('templates');document.querySelector('#template-add').click()");
  await invoke("const f=document.querySelector('#template-form');f.elements.templateName.value='联调模板';f.elements.steps.value='检查材料';f.elements.tags.value='模板标签';f.elements.dueAfter.value='2';f.requestSubmit()");
  const template=await poll(()=>evaluate("data.taskTemplates.find(t=>t.name==='联调模板')"),'template persisted');
  await poll(()=>evaluate(`Boolean(document.querySelector('[data-template="${template.id}"]'))`),'template card');
  await evaluate(`document.querySelector('[data-template="${template.id}"]').click()`);
  await invoke("const f=document.querySelector('#task-form');f.elements.title.value='套用后修改标题';f.elements.notes.value='调整后的备注';f.elements.tags.value='调整标签';f.requestSubmit()");
  const task=await poll(()=>evaluate("data.tasks.find(t=>t.title==='套用后修改标题')"),'template task').catch(async error=>{
    const diagnostic=await evaluate(`(()=>{const form=document.querySelector('#task-form');return {
      toast:document.querySelector('#toast')?.textContent,invalid:[...(form?.querySelectorAll(':invalid')??[])].map(x=>[x.name,x.validationMessage]),
      matching:data.tasks.filter(t=>/联调模板|套用后/.test(t.title)).map(t=>t.title)
    }})()`);
    throw new Error('模板套用未创建任务: '+JSON.stringify(diagnostic),{cause:error});
  });
  assert.equal(task.steps[0].title,'检查材料');assert.equal(task.tags,'调整标签');
  await evaluate("navigate('notes');document.querySelector('#note-categories').click()");
  await invoke("const f=document.querySelector('#note-category-add');f.elements.categoryName.value='联调灵感分类';f.requestSubmit()");
  const category=await poll(()=>evaluate("data.noteCategories.find(c=>c[1]==='联调灵感分类')"),'category save');
  await poll(()=>evaluate(`Boolean(document.querySelector('[data-edit-note-category="${category[0]}"]'))`),'category dialog reloaded');
  await evaluate(`document.querySelector('[data-edit-note-category="${category[0]}"]').click()`);
  await invoke("const f=document.querySelector('#note-category-edit');f.elements.categoryName.value='联调分类改名';f.requestSubmit()");
  await poll(()=>evaluate("data.noteCategories.some(c=>c[1]==='联调分类改名')"),'category rename');
  await poll(()=>evaluate("Boolean(document.querySelector('#note-category-add'))"),'category dialog');
  await evaluate("document.querySelector('#dialog').close();document.querySelector('#note-add').click()");
  await invoke(`const f=document.querySelector('#note-form');f.elements.title.value='联调灵感';f.elements.noteType.value=${JSON.stringify(category[0])};f.elements.tags.value='灵感标签';f.elements.url.value='https://example.invalid/source';f.elements.text.value='原始内容';f.requestSubmit()`);
  const idea=await poll(()=>evaluate("data.notes.find(n=>n.title==='联调灵感')"),'idea persisted');
  await poll(()=>evaluate(`Boolean(document.querySelector('[data-note-task="${idea.id}"]'))`),'note action');
  await evaluate(`document.querySelector('[data-note-task="${idea.id}"]').click()`);
  await invoke("const f=document.querySelector('#task-form');f.elements.title.value='灵感关联任务';f.requestSubmit()");
  const linked=await poll(()=>evaluate(`data.notes.find(n=>n.id===${JSON.stringify(idea.id)})?.taskId`),'note linked task');
  await poll(()=>evaluate(`Boolean(document.querySelector('[data-task="${linked}"]'))`),'note task action');
  const current=await evaluate(`data.tasks.find(t=>t.id===${JSON.stringify(linked)})`);
  assert.equal(current.title,'灵感关联任务');assert.equal(current.tags,'灵感标签');
  await evaluate("document.querySelector('#note-categories').click()");
  await evaluate(`document.querySelector('[data-delete-note-category="${category[0]}"]').click();document.querySelector('#note-category-edit').requestSubmit()`);
  await poll(()=>evaluate(`data.notes.find(n=>n.id===${JSON.stringify(idea.id)})?.type==='uncategorized'`),'category removal retains note');
  await evaluate("document.querySelector('#dialog').close()");
  return {templateId:template.id,ideaId:idea.id,linked};
}
