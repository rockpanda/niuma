// Translate only legacy actions with an exact equivalent. No pending command queue.
const actions={create:'create_task',update:'record_progress',complete:'complete_task',close:'close_task'};
function failure(error){
  return {isError:true,content:[{type:'text',text:JSON.stringify({version:1,error})}]};
}
function describe(tools){
  // Older workflows call the todo state "pending". Keep the returned status canonical.
  tools=tools.map(tool=>{
    if(tool.name!=='list_tasks')return tool;
    const schema=tool.inputSchema,properties=schema.properties;
    return {...tool,inputSchema:{...schema,properties:{...properties,
      status:{...properties.status,enum:[...properties.status.enum,'pending']}}}};
  });
  const byName=new Map(tools.map(tool=>[tool.name,tool]));
  const supported=Object.entries(actions).filter(([,name])=>byName.has(name));
  if(!supported.length)return tools;
  const properties=Object.assign({},...supported.map(([,name])=>byName.get(name).inputSchema.properties));
  properties.action={type:'string',enum:supported.map(([action])=>action)};
  return [...tools,{
    name:'submit_task_command',
    description:'兼容旧任务流程，直接提交。create 需 title。其他动作需 number 和查询得到的 expectedRevision。update 只接受 progress，complete 和 close 需 result。成功返回 state=applied。',
    inputSchema:{type:'object',properties,required:['action','confirmed','idempotencyKey'],additionalProperties:false},
    annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:true,openWorldHint:false}
  }];
}
export function harnessBridge(client){
  return {
    get tools(){return client.tools.then(describe);},
    async call(name,args){
      if(name==='list_tasks'&&args?.status==='pending')args={...args,status:'todo'};
      if(name!=='submit_task_command')return client.call(name,args);
      if(!args||typeof args.action!=='string'||!Object.hasOwn(actions,args.action))return failure('UNSUPPORTED_ACTION');
      const {action,...params}=args;
      if(action!=='create'&&!Object.hasOwn(params,'expectedRevision'))return failure('REVISION_REQUIRED');
      // Preserve every field. The canonical schema rejects incompatible updates atomically.
      const result=await client.call(actions[action],params);
      if(result.isError)return result;
      const receipt=result.structuredContent;
      if(receipt?.version!==1||!Number.isSafeInteger(receipt.number)||receipt.number<=0||
        !Number.isSafeInteger(receipt.revision)||receipt.revision<=0||typeof receipt.replayed!=='boolean')
        return failure('UNCONFIRMED');
      const structuredContent={...receipt,state:'applied'};
      return {isError:false,structuredContent,content:[{type:'text',text:JSON.stringify(structuredContent)}]};
    }
  };
}
