import { randomUUID } from 'node:crypto';
import { inTransaction } from './sqlite.mjs';

const builtin = [
 ['discovery','客户需求调研','project','需求调研',['整理客户现状与业务背景','确认核心需求、边界和优先级','输出纪要及下一步计划']],
 ['bid','投标材料复核','bid','投标检查',['核对实质性及评分条款','检查截图、证书和承诺材料','更新评分索引与交付清单']],
 ['poc','POC 测试推进','poc','POC',['明确测试范围和验收标准','落实环境、数据与测试用例','记录阻塞项与复测结果','输出测试报告']],
 ['weekly','售前周报整理','knowledge','周报',['售前项目支撑','产品需求与迭代','产品方案建设','内外部赋能','知识沉淀','行业洞察']],
].map(([id,name,listId,tags,steps])=>({id:'builtin:'+id,name,listId,tags,steps,title:'',projectId:null,priority:'none',dueAfter:null,notes:'',revision:0}));
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
function field(value,label,max,required=false){
  if(value===undefined&&!required)return '';
  if(typeof value!=='string'||value.length>max||required&&!value.trim())fail(400,label+'无效');
  return value.trim();
}
function url(value){
  value=field(value,'来源链接',2048);
  if(value) {
    let u;try{u=new URL(value);}catch{fail(400,'请输入 HTTP 或 HTTPS 链接');}
    if(!['https:','http:'].includes(u.protocol)||u.username||u.password)fail(400,'请输入 HTTP 或 HTTPS 链接');
  }
  return value;
}
function deadline(clock,days) {
  if(days===null)return null;
  const now=new Date(clock()+8*3600000);
  now.setUTCDate(now.getUTCDate()+days);
  return now.toISOString().slice(0,10);
}
export function createOrganizer(db,{tasks,catalog,clock=Date.now}={}) {
  const lookup=(table,id)=>db.prepare('SELECT * FROM '+table+' WHERE id=?').get(id);
  const checked=(table,{id,expectedRevision})=>{
    const row=lookup(table,field(id,'编号',240,true));
    if(!row)fail(404,'记录不存在');
    if(row.revision!==expectedRevision)fail(409,'记录已被其他操作更新');
    return row;
  };
  const templateRow=r=>({id:r.id,name:r.name,revision:r.revision,...JSON.parse(r.fields_json)});
  // Existing v3 migration copies kept the old note/task links in metadata and
  // the read-only import audit. Resolve them as well as canonical new sources.
  const legacyLinks=()=>{
    const row=db.prepare("SELECT detail_json FROM audit_logs WHERE id='migration:browser-extras' AND operation='import'").get();
    const notes=row?JSON.parse(row.detail_json)?.notes:[];
    return new Map((Array.isArray(notes)?notes:[]).filter(n=>n&&typeof n.id==='string'&&typeof n.taskId==='string').map(n=>[n.id,n.taskId]));
  };
  function ideaLinks(){
    const links=new Map();
    const sourceRows=db.prepare(`SELECT s.source_id AS ideaId,t.id AS taskId FROM task_sources s
      JOIN tasks t ON t.id=s.task_id WHERE s.source_kind='web' AND s.source_scope='organizer:ideas' AND t.deleted_at IS NULL
      ORDER BY t.created_at DESC,t.id`).all();
    for(const row of sourceRows)if(!links.has(row.ideaId))links.set(row.ideaId,row.taskId);
    const legacyRows=db.prepare(`SELECT id,json_extract(legacy_json,'$.sourceNoteId') AS ideaId FROM tasks
      WHERE deleted_at IS NULL AND json_type(legacy_json,'$.sourceNoteId')='text' ORDER BY created_at DESC,id`).all();
    for(const row of legacyRows)if(!links.has(row.ideaId))links.set(row.ideaId,row.id);
    const active=db.prepare('SELECT id FROM tasks WHERE id=? AND deleted_at IS NULL');
    for(const [ideaId,taskId] of legacyLinks())if(!links.has(ideaId)&&active.get(taskId))links.set(ideaId,taskId);
    return links;
  }
  const ideaRow=(r,links=ideaLinks())=>({id:r.id,title:r.title,categoryId:r.category_id,body:r.body,tags:r.tags,url:r.url,
    revision:r.revision,updatedAt:r.updated_at,taskId:links.get(r.id)??null});
  const validCategory=id=> {
    id=id==null||id===''?null:field(id,'分类',240,true);
    if(id&&!lookup('idea_categories',id))fail(400,'分类不存在');
    return id;
  };
  const refs=(table,id)=>id==null||id===''?null:
    lookup(table,field(id,'归属',240,true))?.id??fail(400,'归属不存在');
  function list(){
    const links=ideaLinks();
    return {templates:[...db.prepare('SELECT * FROM task_templates ORDER BY updated_at DESC,id').all().map(templateRow),...builtin],
      ideas:db.prepare('SELECT * FROM ideas ORDER BY updated_at DESC,id').all().map(row=>ideaRow(row,links)),
      categories:db.prepare('SELECT * FROM idea_categories ORDER BY rowid').all()};
  }
  function saveTemplate(b) {
    const name=field(b.name,'模板名称',60,true), title=field(b.title,'任务名称',120),dueAfter=b.dueAfter??null;
    if(dueAfter!==null&&(!Number.isInteger(dueAfter)||dueAfter<0||dueAfter>365))fail(400,'截止天数须是 0 到 365 的整数');
    if(!Array.isArray(b.steps)||b.steps.length>30)fail(400,'子任务最多 30 项');
    const steps=b.steps.map(s=>field(s,'子任务',120,true));
    const priority=b.priority??'none';
    if(!['none','low','medium','high'].includes(priority))fail(400,'优先级无效');
    return inTransaction(db,()=>{
      const id=b.id===undefined?randomUUID():checked('task_templates',b).id;
      const data={title,dueAfter,steps,priority,notes:field(b.notes,'备注',3000),tags:field(b.tags,'标签',100),
        listId:refs('lists',b.listId),projectId:refs('projects',b.projectId)};
      if(b.id===undefined)db.prepare('INSERT INTO task_templates VALUES(?,?,?,1,?)').run(id,name,JSON.stringify(data),clock());
      else db.prepare('UPDATE task_templates SET name=?,fields_json=?,revision=revision+1,updated_at=? WHERE id=?').run(name,JSON.stringify(data),clock(),id);
      return templateRow(lookup('task_templates',id));
    });
  }
  function saveIdea(b){
    const title=field(b.title,'标题',120,true),body=field(b.body,'内容',4000),tags=field(b.tags,'标签',100),source=url(b.url);
    return inTransaction(db,()=>{
      const category=validCategory(b.categoryId),id=b.id===undefined?randomUUID():checked('ideas',b).id;
      if(b.id===undefined)db.prepare('INSERT INTO ideas VALUES(?,?,?,?,?,?,1,?)').run(id,title,category,body,tags,source,clock());
      else db.prepare('UPDATE ideas SET title=?,category_id=?,body=?,tags=?,url=?,revision=revision+1,updated_at=? WHERE id=?').run(title,category,body,tags,source,clock(),id);
      return ideaRow(lookup('ideas',id));
    });
  }
  function saveCategory(b){
    const name=field(b.name,'分类名称',30,true);
    return inTransaction(db,()=>{
      const id=b.id===undefined?randomUUID():checked('idea_categories',b).id;
      if(['全部','未分类'].includes(name)||db.prepare('SELECT id,name FROM idea_categories WHERE id!=?').all(id).some(row=>row.name.toLocaleLowerCase()===name.toLocaleLowerCase()))fail(409,'分类名称已存在');
      if(b.id===undefined)db.prepare('INSERT INTO idea_categories VALUES(?,?,1)').run(id,name);
      else db.prepare('UPDATE idea_categories SET name=?,revision=revision+1 WHERE id=?').run(name,id);
      return lookup('idea_categories',id);
    });
  }
  function remove(table,b) {
    return inTransaction(db,()=>{
      const {id}=checked(table,b);
      if(table==='idea_categories')db.prepare('UPDATE ideas SET category_id=NULL,revision=revision+1 WHERE category_id=?').run(id);
      db.prepare('DELETE FROM '+table+' WHERE id=?').run(id);
      return {ok:true};
    });
  }
  function fromOrganizer(kind,b) {
    if(!['templates','ideas'].includes(kind))fail(400,'记录类型无效');
    const id=field(b.id,'编号',240,true), requestKey=field(b.requestKey,'请求编号',100,true);
    return inTransaction(db,()=>{
      const linkedSource={kind:'web',scope:'organizer:'+kind,id,itemKey:requestKey};
      const previous=db.prepare("SELECT task_id FROM task_sources WHERE source_kind='web' AND source_scope=? AND source_id=? AND item_key=?").get(linkedSource.scope,id,requestKey);
      if(previous){
        const task=tasks.get(previous.task_id);
        if(task.deletedAt!==null)fail(409,'此请求已创建过任务，该任务已删除');
        return task;
      }
      const builtinTemplate=kind==='templates'?builtin.find(t=>t.id===id):null;
      if(builtinTemplate&&b.expectedRevision!==0)fail(409,'模板已变更');
      const t=kind==='templates'?(builtinTemplate??templateRow(checked('task_templates',b))):ideaRow(checked('ideas',b));
      const fromIdea=kind==='ideas';
      if(fromIdea&&t.taskId)fail(409,'此记录已关联任务，请重新打开记录查看');
      const current=(rows,id)=>rows.some(r=>r.id===id&&!r.archivedAt&&!r.deletedAt)?id:null;
      const listByCategory={idea:'bid',need:'project',case:'knowledge',trend:'knowledge'};
      const defaultTitle=t.title||t.name;
      const defaultNotes=fromIdea?[t.body,t.url&&'来源：'+t.url].filter(Boolean).join('\n\n'):t.notes;
      const defaults={title:field(b.title,'任务名称',240)||defaultTitle,notes:defaultNotes,tags:t.tags,
        dueDate:fromIdea?null:deadline(clock,t.dueAfter),priority:t.priority??'none',
        ...(!fromIdea?{projectId:current(catalog.listProjects(),t.projectId),listId:current(catalog.listLists(),t.listId),
          steps:t.steps.map((title,i)=>({id:'step:'+(i+1),title,done:false}))}:
          {listId:current(catalog.listLists(),listByCategory[t.categoryId])??undefined})};
      // The original task editor lets the user adjust the preset before saving.
      // Accept only task fields; provenance and request key are server-owned.
      let draft=defaults;
      if(b.draft!==undefined){
        const allowed=['title','notes','tags','listId','projectId','priority','dueDate','dueTime','startDate','startTime','status','milestone','steps','repeat','reminders'];
        if(!b.draft||typeof b.draft!=='object'||Array.isArray(b.draft)||Object.keys(b.draft).some(k=>!allowed.includes(k)))fail(400,'任务表单无效');
        // In an explicit editor submission, an omitted list means automatic classification.
        draft={...defaults,...b.draft,listId:b.draft.listId,projectId:b.draft.projectId};
      }
      if(draft.status!==undefined&&!['todo','doing','waiting'].includes(draft.status))fail(400,'任务状态无效');
      if(!['none','low','medium','high'].includes(draft.priority))fail(400,'优先级无效');
      const assignment=catalog.matchAssignment({kind:'web',title:draft.title,notes:draft.notes??'',projectId:draft.projectId,listId:draft.listId});
      return tasks.create({...draft,...assignment,manualProjectChoice:draft.projectId===null,actor:'web',source:linkedSource});
    });
  }
  return {list,saveTemplate,saveIdea,saveCategory,deleteTemplate:b=>remove('task_templates',b),deleteIdea:b=>remove('ideas',b),deleteCategory:b=>remove('idea_categories',b),fromOrganizer};
}
