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
  const ideaRow=r=>({id:r.id,title:r.title,categoryId:r.category_id,body:r.body,tags:r.tags,url:r.url,revision:r.revision,updatedAt:r.updated_at});
  const validCategory=id=> {
    id=id==null||id===''?null:field(id,'分类',240,true);
    if(id&&!lookup('idea_categories',id))fail(400,'分类不存在');
    return id;
  };
  const refs=(table,id)=>id==null||id===''?null:
    lookup(table,field(id,'归属',240,true))?.id??fail(400,'归属不存在');
  function list(){
    return {templates:[...db.prepare('SELECT * FROM task_templates ORDER BY updated_at DESC,id').all().map(templateRow),...builtin],
      ideas:db.prepare('SELECT * FROM ideas ORDER BY updated_at DESC,id').all().map(ideaRow),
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
      if(['全部','未分类'].includes(name)||db.prepare('SELECT 1 FROM idea_categories WHERE name=? AND id!=?').get(name,id))fail(409,'分类名称已存在');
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
    const id=field(b.id,'编号',240,true), requestKey=field(b.requestKey,'请求编号',100,true);
    return inTransaction(db,()=>{
      const linkedSource={kind:'web',scope:'organizer:'+kind,id,itemKey:requestKey};
      const previous=db.prepare("SELECT task_id FROM task_sources WHERE source_kind='web' AND source_scope=? AND source_id=? AND item_key=?").get(linkedSource.scope,id,requestKey);
      if(previous)return tasks.get(previous.task_id);
      const builtinTemplate=kind==='templates'?builtin.find(t=>t.id===id):null;
      if(builtinTemplate&&b.expectedRevision!==0)fail(409,'模板已变更');
      const t=kind==='templates'?(builtinTemplate??templateRow(checked('task_templates',b))):ideaRow(checked('ideas',b));
      const fromIdea=kind==='ideas';
      const title=field(b.title,'任务名称',240)||t.title||t.name;
      const notes=fromIdea?[t.body,t.url&&'来源：'+t.url,t.tags&&'标签：'+t.tags].filter(Boolean).join('\n\n'):
        [t.notes,t.tags&&'标签：'+t.tags,t.steps.length&&'子任务：\n'+t.steps.map(s=>'□ '+s).join('\n')].filter(Boolean).join('\n\n');
      const current=(rows,id)=>rows.some(r=>r.id===id&&!r.archivedAt&&!r.deletedAt)?id:null;
      const defaults=fromIdea?{}:{projectId:current(catalog.listProjects(),t.projectId),listId:current(catalog.listLists(),t.listId)};
      const assignment=catalog.matchAssignment({kind:'web',title,notes,...defaults});
      const task=tasks.create({title,notes,dueDate:fromIdea?null:deadline(clock,t.dueAfter),priority:t.priority??'none',...assignment,actor:'web',source:linkedSource});
      if(!fromIdea)db.prepare('UPDATE tasks SET legacy_json=? WHERE id=?').run(JSON.stringify({organizer:{templateId:t.id,steps:t.steps,tags:t.tags}}),task.id);
      return task;
    });
  }
  return {list,saveTemplate,saveIdea,saveCategory,deleteTemplate:b=>remove('task_templates',b),deleteIdea:b=>remove('ideas',b),deleteCategory:b=>remove('idea_categories',b),fromOrganizer};
}
