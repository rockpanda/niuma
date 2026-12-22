import {fail,readBody} from './workspace-request.mjs';

export function registerTaskRoutes(routes,{tasks,catalog,board,modelSettings,intake,organizer},
  {projectAssist},{localRelease,workbenchDirectory,projectTarget,withAttachments}){
  const post=(path,command,status=200)=>routes.set('/api/'+path,async context=>{
    if(context.req.method!=='POST')fail(404,'接口不存在');
    const body=await readBody(context.req);
    return context.send(status,await command(body,context));
  });
  const create=(path,command)=>post(path,(body,{token})=>({
    task:withAttachments(body,token,()=>command(body))
  }),201);

  create('tasks/create',body=>{
    const {id,title,notes,projectId,listId,dueDate,dueTime,startDate,startTime,priority,
      status,milestone,tags,steps,repeat,reminders}=body;
    if(status!==undefined&&!['todo','doing','waiting'].includes(status))fail(400,'无效的初始任务状态');
    // An omitted project allows matching. Explicit null preserves the user's choice.
    const assignment=catalog.matchAssignment({kind:'web',title,notes:notes??'',projectId,listId});
    return tasks.create({...(workbenchDirectory&&id?{id}:{}),title,notes,dueDate,dueTime,
      startDate,startTime,priority,status,milestone,tags,steps,repeat,reminders,
      manualProjectChoice:projectId===null,...assignment,actor:'web'});
  });
  create('meetings/task',body=>intake.createMeetingTask(body));
  create('messages/convert',body=>intake.convertMessage(body));
  for(const kind of ['ideas','templates']){
    create('organizer/'+kind+'/task',body=>organizer.fromOrganizer(kind,body));
  }

  const actor=({expectedRevision})=>({expectedRevision,actor:'web'});
  post('tasks/update',(body,{token})=>({
    task:withAttachments(body,token,()=>tasks.update(body.id,body.patch,actor(body)),body.id)
  }));
  post('tasks/batch',body=>tasks.batch(body.items));
  post('tasks/transition',body=>({task:tasks.transition(body.id,body.action,{...actor(body),result:body.result})}));
  post('tasks/checklist',body=>({task:tasks.setStep(body.id,body.stepId,body.done,actor(body))}));
  post('tasks/progress',body=>({task:tasks.recordProgress(body.id,body.text,actor(body))}));
  post('board/tasks',body=>({task:board.quickCreate(body)}),201);
  post('board/stage',body=>({task:tasks.moveBoardStage(body.id,body.status,actor(body))}));
  post('board/undo-assignment',body=>board.undoAssignment(body.batchId));
  post('board/assign-unassigned',({target},{port})=>{
    if(target===undefined)return projectAssist?board.assignUnassignedWithModel(projectAssist):board.assignUnassigned();
    if(!localRelease||typeof target!=='string'||target!==projectTarget()?.target)
      fail(409,'归类模型配置已变更，请刷新工作台');
    return board.assignUnassignedWithModel((input,signal)=>modelSettings.assistProject(target,port,input,signal),{timeoutMs:68000});
  });
}
