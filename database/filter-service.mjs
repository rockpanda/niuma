import {randomUUID} from 'node:crypto';
import {inTransaction} from './sqlite.mjs';

const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
const validObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
function text(value,max,label,required=false){
  if(typeof value!=='string'||value.length>max||value.includes('\0')||required&&!value.trim())fail(400,label+'无效');
  return value.trim();
}
function date(value){
  if(value==='')return value;
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'1900-01-01'||value>'9999-12-31')fail(400,'筛选日期无效');
  const parsed=Date.parse(value);
  if(!Number.isFinite(parsed)||new Date(parsed).toISOString().slice(0,10)!==value)fail(400,'筛选日期无效');
  return value;
}
function choice(value,options,label){if(!options.includes(value))fail(400,label+'无效');return value;}
export function filterFields(input){
  if(!validObject(input))fail(400,'筛选器无效');
  const name=text(input.name,40,'筛选器名称',true),query=text(input.query??'',100,'关键词'),tag=text(input.tag??'',100,'标签');
  const list=text(input.list??'all',245,'清单');
  if(!['all','inbox'].includes(list)&&(!list.startsWith('list:')||!list.slice(5).trim()))fail(400,'清单筛选无效');
  const state=choice(input.state??'all',['all','open','todo','doing','waiting','done'],'状态');
  const priority=choice(input.priority??'all',['all','none','low','medium','high'],'优先级');
  const dateMode=choice(input.dateMode??'all',['all','today','week','late','none','range'],'日期范围');
  let from=date(input.from??''),to=date(input.to??'');
  if(from&&to&&from>to)fail(400,'日期区间倒置');
  if(dateMode!=='range')from=to='';
  const milestone=input.milestone??false,attachment=input.attachment??false;
  if(typeof milestone!=='boolean'||typeof attachment!=='boolean')fail(400,'筛选条件无效');
  return {name,query,tag,list,state,priority,dateMode,from,to,milestone,attachment};
}
// Legacy snapshots with invalid entries are preserved verbatim in the import audit.
export function importFilterRows(value){
  const rows=[],ids=new Set();
  for(const item of Array.isArray(value)?value:[]){
    try{
      const id=text(item?.id,240,'编号',true);
      if(ids.has(id))continue;
      const fields=filterFields(item);ids.add(id);
      rows.push([id,JSON.stringify(fields),1,rows.length]);
    }catch(error){if(error.status!==400)throw error;}
  }
  return rows;
}
export function createFilterService(db,{clock=Date.now}={}){
  const select=db.prepare('SELECT id,fields_json,revision FROM saved_filters WHERE id=?');
  const toRule=row=>({id:row.id,...filterFields(JSON.parse(row.fields_json)),revision:row.revision});
  function list(){
    return db.prepare('SELECT id,fields_json,revision FROM saved_filters ORDER BY updated_at,id').all().flatMap(row=>{
      try{return [toRule(row)];}catch(error){if(error.status!==400)throw error;return [];}
    });
  }
  function checked(input){
    const id=text(input.id,240,'筛选器编号',true),row=select.get(id);
    if(!row)fail(404,'筛选器不存在');
    if(input.expectedRevision!==row.revision)fail(409,'筛选器已被其他操作更新');
    return row;
  }
  function save(input){
    const fields=filterFields(input);
    return inTransaction(db,()=>{
      const id=input.id===undefined?randomUUID():checked(input).id;
      if(input.id===undefined)db.prepare('INSERT INTO saved_filters VALUES(?,?,1,?)').run(id,JSON.stringify(fields),clock());
      else db.prepare('UPDATE saved_filters SET fields_json=?,revision=revision+1,updated_at=? WHERE id=?').run(JSON.stringify(fields),clock(),id);
      return toRule(select.get(id));
    });
  }
  function remove(input){return inTransaction(db,()=>{const {id}=checked(input);db.prepare('DELETE FROM saved_filters WHERE id=?').run(id);return {ok:true};});}
  return {list,save,remove};
}
