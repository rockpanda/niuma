import { randomUUID } from 'node:crypto';
import { inTransaction } from './sqlite.mjs';
import rules from '../dist/intake-rules.js';
import { checklistMetadata } from './task-checklist.mjs';

const liveStates=new Set(['todo','doing','waiting','done']);
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};

export function createBoardService(db,{tasks,catalog,clock=Date.now}){
  const listUnassigned=db.prepare(`SELECT t.id,t.title,t.notes,t.list_id,t.revision,t.legacy_json
    FROM tasks t LEFT JOIN lists l ON l.id=t.list_id
    WHERE t.project_id IS NULL AND t.deleted_at IS NULL AND t.status IN ('todo','doing','waiting')
      AND (t.list_id IS NULL OR (l.archived_at IS NULL AND l.deleted_at IS NULL)) ORDER BY t.created_at,t.id`);
  const meetingContext=db.prepare(`SELECT DISTINCT m.title,m.summary FROM meetings m JOIN task_sources s
    ON s.source_kind='hearing' AND (s.source_id=m.id OR (s.source_id=m.source_key AND NOT EXISTS(SELECT 1 FROM meetings n WHERE n.id=s.source_id)))
    WHERE s.task_id=? AND m.deleted_at IS NULL`);
  const normalize=value=>String(value??'').normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
  function contextualProject(row,index,lists){
    if(rules.isPrivateWorkspaceTask({title:row.title,list:row.list_id},lists))return null;
    // Any competing direct match or a multi-project meeting is ambiguous.
    if(rules.findProjectMatches(row,index).length)return null;
    const title=normalize(row.title);
    if(title.length<4)return null;
    const meetings=meetingContext.all(row.id);
    if(!meetings.length)return null;
    const found=new Set();
    for(const meeting of meetings){
      if(!normalize(meeting.summary).includes(title))return null;
      const matches=rules.findProjectMatches({title:meeting.title,notes:meeting.summary},index);
      if(matches.length!==1)return null;
      found.add(matches[0].project.id);
    }
    return found.size===1?[...found][0]:null;
  }
  const put=db.prepare(`INSERT INTO audit_logs VALUES(?,'board_project_assignment','workspace','board',?,?)`);
  const load=db.prepare(`SELECT detail_json FROM audit_logs WHERE id=? AND operation='board_project_assignment'`);
  const addUndo=db.prepare(`UPDATE audit_logs SET detail_json=? WHERE id=? AND operation='board_project_assignment'`);
  function quickCreate(input) {
    const {title,projectId,listId,status}=input;
    if(!liveStates.has(status)) fail(400,'无效的看板状态');
    const assignment=catalog.matchAssignment({kind:'web',title,projectId,listId});
    const completedDate=status==='done'?new Date(clock()+28800000).toISOString().slice(0,10):undefined;
    return tasks.create({title,status,completedDate,...assignment,actor:'web'});
  }
  function assignUnassigned(only){
    return inTransaction(db,()=>{
      const eligible=listUnassigned.all().filter(row=>{
        if(only&&row.id!==only)return false;
        const metadata=checklistMetadata(row.legacy_json);
        return metadata.sample!==true&&metadata.projectAssignmentManual!==true;
      });
      const applied=[];
      const projects=catalog.listProjects(),lists=catalog.listLists();
      const index=rules.projectAssignmentIndex(projects.map(p=>({...p,aliases:p.aliases.join('、')})));
      for(const row of eligible){
        const direct=catalog.matchAssignment({kind:'web',title:row.title,notes:row.notes,listId:row.list_id});
        const projectId=direct.projectId??contextualProject(row,index,lists);
        if(!projectId) continue;
        const saved=tasks.update(row.id,{projectId},{expectedRevision:row.revision,actor:'board-rule'});
        applied.push({id:saved.id,revision:saved.revision,projectId});
      }
      const batchId=applied.length?'board-assignment:'+randomUUID():null;
      if(batchId) put.run(batchId,clock(),JSON.stringify({applied,undone:false}));
      return {assigned:applied.length,remaining:eligible.length-applied.length,batchId};
    });
  }
  // The model can propose a semantic match only with unique shared evidence
  // in the task and a real project description. Re-read after the async call;
  // manual assignments, edits and any changed project catalog win.
  async function assignUnassignedWithModel(classify,{timeoutMs=10000,only,allowed=()=>true}={}){
    const result=assignUnassigned(only);
    if(typeof classify!=='function'||!result.remaining)return result;
    const list=()=>listUnassigned.all().filter(row=>{
      if(only&&row.id!==only)return false;
      const m=checklistMetadata(row.legacy_json);
      return m.sample!==true&&m.projectAssignmentManual!==true;
    });
    const projects=()=>catalog.listProjects().filter(p=>['planned','active'].includes(p.status)).map(p=>({
      id:p.id,name:p.name,aliases:p.aliases,summary:p.summary??''}));
    const projectRows=projects(),lists=catalog.listLists();
    const index=rules.projectAssignmentIndex(projectRows.map(p=>({...p,aliases:p.aliases.join('、')})));
    const rows=list().filter(row=>!rules.isPrivateWorkspaceTask({title:row.title,list:row.list_id},lists)&&
      !rules.findProjectMatches(row,index).length);
    if(!rows.length||!projectRows.length||projectRows.length>50||rows.length>50)return result;
    const frame={projects:projectRows,tasks:rows.map(row=>({id:row.id,title:row.title,notes:row.notes??''}))};
    if(JSON.stringify(frame).length>40000)return result;
    const controller=new AbortController();let timer,output;
    try{
      output=await Promise.race([Promise.resolve().then(()=>classify(frame,controller.signal)),
        new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(null);},timeoutMs);})]);
    }catch(error){
      if(only)throw error;
      return result;
    }finally{clearTimeout(timer);}
    if(!Array.isArray(output?.assignments)||output.assignments.length>rows.length){
      if(only)fail(502,'未收到有效项目归类结果');
      return result;
    }
    return inTransaction(db,()=>{
      if(!allowed()||JSON.stringify(projects())!==JSON.stringify(projectRows))return result;
      const current=new Map(list().map(row=>[row.id,row]));
      const originals=new Map(rows.map(row=>[row.id,row]));
      const byTask=new Map(),conflict=new Set();
      for(const item of output.assignments){
        if(item?.confidence!=='high'||!originals.has(item.taskId)||typeof item.evidence!=='string')continue;
        if(byTask.has(item.taskId))conflict.add(item.taskId);
        byTask.set(item.taskId,item);
      }
      const applied=[],freshLists=catalog.listLists();
      for(const [id,item] of byTask){
        const row=current.get(id),old=originals.get(id);
        if(!row||row.revision!==old.revision||conflict.has(id)||rules.isPrivateWorkspaceTask({title:row.title,list:row.list_id},freshLists))continue;
        const q=normalize(item.evidence);
        if(q.length<6||q.length>120||![row.title,row.notes].some(text=>normalize(text).includes(q)))continue;
        const matches=projectRows.filter(p=>[p.name,...p.aliases,p.summary].some(text=>normalize(text).includes(q)));
        if(matches.length!==1||matches[0].id!==item.projectId)continue;
        const saved=tasks.update(id,{projectId:item.projectId},{expectedRevision:row.revision,actor:'board-rule'});
        applied.push({id:saved.id,revision:saved.revision,projectId:item.projectId});
      }
      if(!applied.length)return result;
      const batchId=result.batchId??'board-assignment:'+randomUUID();
      if(result.batchId){
        const old=JSON.parse(load.get(batchId).detail_json);
        // An undo may have happened while waiting on the model; never apply a
        // new batch after the user explicitly undid the previous operation.
        if(old.undone)fail(409,'归类操作已撤销');
        addUndo.run(JSON.stringify({...old,applied:[...old.applied,...applied]}),batchId);
      }else put.run(batchId,clock(),JSON.stringify({applied,undone:false}));
      return {assigned:result.assigned+applied.length,remaining:Math.max(0,result.remaining-applied.length),batchId};
    });
  }
  function undoAssignment(id){
    if(typeof id!=='string'||!/^board-assignment:[a-f0-9-]{36}$/.test(id)) fail(400,'无效的归类记录');
    return inTransaction(db,()=>{
      const row=load.get(id);
      if(!row) fail(404,'归类记录不存在');
      const record=JSON.parse(row.detail_json);
      if(record.undone)return {undone:0,skipped:0};
      let undone=0,skipped=0;
      for(const item of record.applied){
        const current=tasks.get(item.id);
        if(!current||current.revision!==item.revision||current.projectId!==item.projectId||current.deletedAt!==null||!['todo','doing','waiting'].includes(current.status)) {skipped++;continue;}
        tasks.update(item.id,{projectId:null},{expectedRevision:item.revision,actor:'board-rule'});
        undone++;
      }
      addUndo.run(JSON.stringify({...record,undone:true}),id);
      return {undone,skipped};
    });
  }
  function recentAssignments(){
    return db.prepare(`SELECT id batchId,occurred_at AS at,json_array_length(detail_json,'$.applied') AS count
      FROM audit_logs WHERE operation='board_project_assignment' AND json_extract(detail_json,'$.undone')=0
      ORDER BY occurred_at DESC,rowid DESC LIMIT 10`).all();
  }
  return {recentAssignments,quickCreate,assignUnassigned,assignUnassignedWithModel,undoAssignment};
}
