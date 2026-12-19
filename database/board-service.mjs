import { randomUUID } from 'node:crypto';
import { inTransaction } from './sqlite.mjs';
import { checklistMetadata } from './task-checklist.mjs';

const liveStates=new Set(['todo','doing','waiting','done']);
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};

export function createBoardService(db,{tasks,catalog,clock=Date.now}){
  const listUnassigned=db.prepare(`SELECT t.id,t.title,t.notes,t.list_id,t.revision,t.legacy_json
    FROM tasks t LEFT JOIN lists l ON l.id=t.list_id
    WHERE t.project_id IS NULL AND t.deleted_at IS NULL AND t.status IN ('todo','doing','waiting')
      AND (t.list_id IS NULL OR (l.archived_at IS NULL AND l.deleted_at IS NULL)) ORDER BY t.created_at,t.id`);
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
  function assignUnassigned(){
    return inTransaction(db,()=>{
      const eligible=listUnassigned.all().filter(row=>{
        const metadata=checklistMetadata(row.legacy_json);
        return metadata.sample!==true&&metadata.projectAssignmentManual!==true;
      });
      const applied=[];
      for(const row of eligible){
        const {projectId}=catalog.matchAssignment({kind:'web',title:row.title,notes:row.notes,listId:row.list_id});
        if(!projectId) continue;
        const saved=tasks.update(row.id,{projectId},{expectedRevision:row.revision,actor:'board-rule'});
        applied.push({id:saved.id,revision:saved.revision,projectId});
      }
      const batchId=applied.length?'board-assignment:'+randomUUID():null;
      if(batchId) put.run(batchId,clock(),JSON.stringify({applied,undone:false}));
      return {assigned:applied.length,remaining:eligible.length-applied.length,batchId};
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
  return {quickCreate,assignUnassigned,undoAssignment};
}
