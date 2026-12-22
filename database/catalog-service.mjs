import {randomUUID} from 'node:crypto';
import rules from '../dist/intake-rules.js';

const projectStates=new Set(['planned','active','paused','completed']);
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
function string(value,label,limit=240) {
  if(typeof value!=='string'||!value.trim()||value.length>limit||/[\u0000-\u001f]/.test(value))
    fail(400,'无效的'+label);
  return value.trim();
}
function aliases(value=[]) {
  if(typeof value==='string') value=value.split(/[,，、;；\n]/).map(s=>s.trim()).filter(Boolean);
  if(!Array.isArray(value)||value.length>50) fail(400,'无效的项目别名');
  return [...new Set(value.map(alias=>string(alias,'别名',180)))];
}
function legacyProject(row) {
  const parsed=JSON.parse(row.legacy_json??'{}');
  return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed:{};
}
const metadataText=(data,key)=>typeof data[key]==='string'?data[key]:'';
const project=row=>{
  if(!row) return null;
  const data=legacyProject(row);
  return {id:row.id,name:row.name,status:row.status,aliases:JSON.parse(row.aliases_json),archivedAt:row.deleted_at,deletedAt:row.deleted_at,
    owner:metadataText(data,'owner'),startDate:metadataText(data,'startDate'),dueDate:metadataText(data,'dueDate'),summary:metadataText(data,'summary')};
};
function projectMetadata(data,patch) {
  if (patch.owner!==undefined) {
    data.owner=patch.owner===''?'':string(patch.owner,'负责人',60);
  }
  if (patch.summary!==undefined) {
    if(typeof patch.summary!=='string'||patch.summary.length>1500||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(patch.summary)) fail(400,'无效的项目目标与说明');
    data.summary=patch.summary.trim();
  }
  for(const [field,label] of [['startDate','计划开始日期'],['dueDate','计划完成日期']]) {
    const value=patch[field];
    if(value===undefined) continue;
    if(value!==''&&(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'1900-01-01'
      ||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)) fail(400,'无效的'+label);
    data[field]=value;
  }
  if((patch.startDate!==undefined||patch.dueDate!==undefined)&&data.startDate&&data.dueDate&&data.startDate>data.dueDate)
    fail(400,'计划完成日期应晚于或等于开始日期');
  return JSON.stringify(data);
}
const list=row=>{
  if(!row) return null;
  const color=JSON.parse(row.legacy_json??'{}')?.color;
  return {id:row.id,name:row.name,position:row.position,archivedAt:row.archived_at,deletedAt:row.deleted_at,
    ...(/^#[a-f0-9]{6}$/i.test(color??'')?{color}:{})};
};

export function createCatalogService(db,{clock=Date.now,id=randomUUID}={}) {
  const rowFor=(table,key)=>db.prepare('SELECT * FROM '+table+' WHERE id=?').get(string(key,'编号'));
  const getProject=key=>project(rowFor('projects',key));
  const getList=key=>list(rowFor('lists',key));
  const listProjects=({includeArchived=false,includeDeleted=false}={})=>db.prepare(
    'SELECT * FROM projects'+(includeArchived||includeDeleted?'':' WHERE deleted_at IS NULL')+' ORDER BY name,id'
  ).all().map(project);
  const listLists=({includeArchived=false,includeDeleted=false}={})=>db.prepare(
    'SELECT * FROM lists WHERE (? OR archived_at IS NULL) AND (? OR deleted_at IS NULL) ORDER BY position,id'
  ).all(Number(includeArchived),Number(includeDeleted)).map(list);
  const projectStatus=(status)=>{
    if(!projectStates.has(status)) fail(400,'无效的项目状态');
    return status;
  };
  const position=(v)=>{
    if(!Number.isSafeInteger(v)) fail(400,'无效的清单位置');
    return v;
  };
  function uniqueProjectName(value,current) {
    const name=string(value,'项目名',60);
    if(current?.name!==name&&listProjects().some(p=>p.id!==current?.id&&p.name.toLocaleLowerCase()===name.toLocaleLowerCase())) fail(409,'项目名称已存在');
    return name;
  }
  function createProject(input) {
    const key=string(input?.id??id(),'项目编号');
    if(getProject(key)) fail(409,'项目编号已存在');
    db.prepare('INSERT INTO projects(id,name,status,aliases_json,legacy_json) VALUES(?,?,?,?,?)'
    ).run(key,uniqueProjectName(input?.name),projectStatus(input?.status??'active'),JSON.stringify(aliases(input?.aliases)),projectMetadata({},input));
    return getProject(key);
  }
  function listMetadata(row,patch) {
    if(patch.color===undefined) return row?.legacy_json??null;
    if(typeof patch.color!=='string'||!/^#[a-f0-9]{6}$/i.test(patch.color)) fail(400,'无效的清单颜色');
    return JSON.stringify({...legacyProject(row??{}),color:patch.color});
  }
  function createList(input) {
    const key=string(input?.id??id(),'清单编号');
    if(getList(key)) fail(409,'清单编号已存在');
    db.prepare('INSERT INTO lists(id,name,position,legacy_json) VALUES(?,?,?,?)'
    ).run(key,string(input?.name,'清单名',60),position(input?.position??0),listMetadata(null,input));
    return getList(key);
  }
  function updateProject(key,patch={}) {
    const row=rowFor('projects',key),prior=project(row);
    if(!prior) fail(404,'项目不存在');
    db.prepare('UPDATE projects SET name=?,status=?,aliases_json=?,legacy_json=? WHERE id=?').run(
      patch.name===undefined?prior.name:uniqueProjectName(patch.name,prior),
      patch.status===undefined?prior.status:projectStatus(patch.status),
      JSON.stringify(patch.aliases===undefined?prior.aliases:aliases(patch.aliases)),projectMetadata(legacyProject(row),patch),prior.id);
    return getProject(prior.id);
  }
  function updateList(key,patch={}) {
    const row=rowFor('lists',key),prior=list(row);
    if(!prior) fail(404,'清单不存在');
    if(prior.deletedAt!==null) fail(409,'清单已移出，请先恢复');
    db.prepare('UPDATE lists SET name=?,position=?,legacy_json=? WHERE id=?').run(
      patch.name===undefined?prior.name:string(patch.name,'清单名',60),
      patch.position===undefined?prior.position:position(patch.position),listMetadata(row,patch),prior.id);
    return getList(prior.id);
  }
  function archive(table,column,read,key,restore) {
    const prior=read(key);
    if(!prior) fail(404,'归属不存在');
    if(table==='lists'&&prior.deletedAt!==null) fail(409,'已删除的清单不能归档或恢复');
    db.prepare('UPDATE '+table+' SET '+column+'=? WHERE id=?').run(
      restore?null:(prior.archivedAt??clock()),prior.id);
    return read(prior.id);
  }
  function findSource({kind,scope,id:sourceId,itemKey}={}) {
    const row=db.prepare(`SELECT s.*, n.number, t.deleted_at FROM task_sources s
      JOIN task_numbers n ON n.task_id=s.task_id JOIN tasks t ON t.id=s.task_id
      WHERE source_kind=? AND source_scope=? AND source_id=? AND item_key=?`
    ).get(string(kind,'来源类型'),string(scope,'来源范围',500),string(sourceId,'来源编号',500),string(itemKey,'事项编号',500));
    return row?{kind:row.source_kind,scope:row.source_scope,id:row.source_id,itemKey:row.item_key,
      taskId:row.task_id,number:row.number,deletedAt:row.deleted_at,
      receipt:row.receipt_json===null?null:JSON.parse(row.receipt_json)}:null;
  }
  function matchAssignment({title='',notes='',projectName='',listName='',projectId,listId,kind='weixin'}={}) {
    if([title,notes,projectName,listName].some(v=>typeof v!=='string')) fail(400,'无效的分类输入');
    const projects=listProjects();
    const lists=listLists();
    const includeManual=(value,items)=>{
      if(value===undefined) return undefined;
      if(value===null||value==='') return null;
      if(!items.some(item=>item.id===value)) fail(400,'指定归属不存在或已归档');
      return value;
    };
    const explicitProject=includeManual(projectId,projects);
    const explicitList=includeManual(listId,lists);
    const index=rules.projectAssignmentIndex(projects.map(p=>({...p,aliases:p.aliases.join('、')})));
    const privateTask=explicitList
      ?rules.isPrivateWorkspaceTask({title,list:explicitList},lists)
      :rules.isPrivateWorkspaceTask({title},lists);
    const inferred=privateTask?null:kind==='hearing'||projectName
      ?rules.hearingAssignment({title,notes,projectName,listName},lists,index).projectId
      :rules.matchTaskProject({title,notes},index)?.id;
    const selectedProject=explicitProject===undefined?inferred||null:explicitProject;
    const selectedList=explicitList===undefined
      ? rules.matchTaskList({title},lists,{listName,hasProject:Boolean(selectedProject)})||null
      :explicitList;
    return {projectId:selectedProject,listId:selectedList};
  }
  return {listProjects,listLists,getProject,getList,createProject,createList,updateProject,updateList,
    archiveProject:key=>archive('projects','deleted_at',getProject,key,false),
    restoreProject:key=>archive('projects','deleted_at',getProject,key,true),
    archiveList:key=>archive('lists','archived_at',getList,key,false),
    restoreList:key=>archive('lists','archived_at',getList,key,true),
    findSource,matchAssignment};
}
