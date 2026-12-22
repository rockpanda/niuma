const str=(maxLength,minLength=1)=>({type:'string',minLength,maxLength});
const int=(maximum,minimum=1)=>({type:'integer',maximum,minimum});
const day={...str(10),pattern:'^\\d{4}-\\d{2}-\\d{2}$'};
const enumOf=(...values)=>({type:'string',enum:values});
function tool(description,properties={},required=[],write=false) {
  return {description,inputSchema:{type:'object',properties,required,additionalProperties:false},
    annotations:{readOnlyHint:!write,destructiveHint:false,idempotentHint:write,openWorldHint:false}};
}
const taskFields=['id','number','title','notes','status','projectId','listId','dueDate','dueTime','completedDate','revision'];
const pick=(row,keys)=>row&&Object.fromEntries(keys.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));
function paramsFor(spec,args={}) {
  if (!args||typeof args!=='object'||Array.isArray(args)||spec.required.some(k=>!Object.hasOwn(args,k))) throw Error();
  const clean=Object.create(null);
  for(const k of Object.keys(spec.properties)) if(Object.hasOwn(args,k)) {
    const v=args[k], p=spec.properties[k];
    if (typeof v!==p.type && p.type!=='integer') throw Error();
    if (p.type==='integer'&&(!Number.isSafeInteger(v)||v<p.minimum||v>p.maximum)) throw Error();
    if (p.type==='boolean'&&v!==p.const) throw Error();
    if (p.type==='string'&&(v.trim().length<(p.minLength??1)||v.length>(p.maxLength??120)||(p.enum&&!p.enum.includes(v))||(p.pattern&&!new RegExp(p.pattern).test(v)))) throw Error();
    clean[k]=typeof v==='string'?v.trim():v;
  }
  if(Object.keys(clean).length!==Object.keys(args).length) throw Error();
  return clean;
}
export {str,int,day,enumOf,tool,taskFields,pick,paramsFor};
