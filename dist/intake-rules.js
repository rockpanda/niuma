"use strict";

const intakeRules=(()=>{
  const projectMatchText=value=>(value??"").normalize("NFKC").toLowerCase();
  const projectMatchKey=value=>projectMatchText(value).replace(/[^\p{L}\p{N}]/gu,"");
  const genericProjectNames=new Set(["项目","平台","系统","产品","方案","技术","工作","支持","建设","管理","客户","更新","整理","进行","测试","验证","验收"]);
  const projectNameEquivalents=[["四川航空","川航"]];
  function projectAssignmentIndex(projects) {
    return projects.filter(project=>["planned","active"].includes(project.status??"active")).map(project=>{
      const bracketNames=[...projectMatchText(project.name).matchAll(/\(([^()]+)\)/g)].map(match=>match[1]);
      const names=new Set([project.name,...bracketNames,...(project.aliases??"").split(/[,，、;；\n]/)].map(projectMatchKey)
        .filter(name=>name.length>=2&&!genericProjectNames.has(name)));
      for(const equivalents of projectNameEquivalents) {
        if([...names].some(name=>equivalents.some(alias=>name.startsWith(alias)))) {
          for(const alias of equivalents) names.add(alias);
        }
      }
      const aliases=[...names].map(name=>/^[a-z0-9]+$/.test(name)?new RegExp("(?<![a-z0-9])"+name+"(?![a-z0-9])"):name);
      return {project,aliases};
    });
  }
  function findProjectMatches(task,index) {
    const fields=[task.title,task.notes,task.tags,...(task.steps??[]).map(step=>step.title)];
    const normalized=fields.map(projectMatchText);
    const keys=normalized.map(projectMatchKey);
    return index.filter(({aliases})=>aliases.some(alias=>typeof alias==="string"?
      keys.some(key=>key.includes(alias)):normalized.some(text=>alias.test(text))));
  }
  function matchTaskProject(task,index) {
    const direct=findProjectMatches(task,index);
    return direct.length===1?direct[0].project:null;
  }
  const listMatchKey=value=>String(value??"").normalize("NFKC").replace(/\s+/g,"").toLowerCase();
  function matchTaskList(task,lists,{listName="",hasProject=false}={}) {
    if(task.list) return task.list;
    const active=lists.filter(list=>!list.archivedAt&&!list.deletedAt);
    const title=listMatchKey(task.title);
    const named=name=>active.filter(list=>listMatchKey(list.name)===name);
    if(listName) {
      const hinted=named(listMatchKey(listName));
      return hinted.length===1?hinted[0].id:"";
    }
    const prefix=title.split(/[:：]/,1)[0];
    const explicit=named(prefix);
    if(explicit.length) return explicit.length===1?explicit[0].id:"";
    let target="";
    if(isPrivateWorkspaceTask({title:task.title},active)) target="个人事务";
    else {
      const delivery=hasProject||/(?:云平台迁移|川航|四川航空|(?:^|[^a-z0-9])\d{3,}项目|(?:客户|现场)(?:迁移|交付|上线|部署))/.test(title);
      const matches=[
        [/投标|招标|标书|控标|应标/, "投标与方案"],
        [/poc|复测|测试|验收/, "POC 与测试"],
        [/周报|复盘|培训|知识沉淀/, "周报与知识沉淀"]
      ].filter(([rule])=>rule.test(title));
      if(matches.length>1) return "";
      // A generic word like “方案” does not override customer delivery or a specific workflow.
      target=matches[0]?.[1]??(delivery?"客户项目":/方案|产品资料/.test(title)?"投标与方案":/(?:客户|现场)/.test(title)?"客户项目":"");
    }
    if(!target) return "";
    const candidates=named(listMatchKey(target));
    return candidates.length===1?candidates[0].id:"";
  }
  function hearingAssignment(row,lists,index) {
    const projectHint=listMatchKey(row.projectName);
    const direct=index.length?findProjectMatches(row,index):[];
    // The related meeting is provenance, not enough by itself to assign each of its tasks.
    const hint=projectHint?index.filter(({project})=>listMatchKey(project.name)===projectHint):[];
    const project=projectHint?hint.length===1&&(!direct.length||direct.length===1&&direct[0]===hint[0])?hint[0].project:null:
      direct.length===1?direct[0].project:null;
    return {list:matchTaskList(row,lists,{listName:row.listName,hasProject:!!project}),projectId:project?.id??""};
  }
  function isPrivateWorkspaceTask(task,lists) {
    const list=lists.find(item=>item.id===task.list);
    if(task.list==="personal"||/^(?:个人|家庭|家务|生活)(?:$|事务|日程|待办|安排|事项)/.test(list?.name?.trim()??"")) return true;
    if(task.list||task.projectId) return false;
    const title=task.title?.normalize("NFKC").trim()??"";
    return /^(?:吃烧烤|吃饭|聚餐|聚会|体检)$/.test(title)||/(?:家宴|接娃|接孩子|孩子(?:上学|放学|体检)|幼儿园(?:亲子|参观|活动)|个人(?:事务|日程|体检|考试)|家庭(?:聚会|聚餐)|体检预约|人工智能培训师考试)/.test(title);
  }

  function imAssignment(row,lists,index) {
    const title=row.draft.title;
    const project=isPrivateWorkspaceTask({title},lists)?null:matchTaskProject({title,notes:row.taskText??row.text},index);
    return {projectId:project?.id??"",list:matchTaskList({title},lists,{hasProject:!!project})};
  }
  function taskReference(number) {
    return Number.isSafeInteger(number)&&number>0?"#"+number:"";
  }
  function reportTaskRefs(rows) {
    const seen=new Set();
    return rows.flatMap(row=>{
      if(typeof row.id!=="string"||!row.id||seen.has(row.id)||typeof row.title!=="string"||!row.title.trim()) return [];
      seen.add(row.id);
      return [{id:row.id,title:[...row.title.replace(/[\p{Cc}\p{Cf}]+/gu," ").trim()].slice(0,58).join("")}];
    });
  }
  function appendReportTaskRefs(body,rows,max=1970,numberFor=()=>null) {
    const entries=reportTaskRefs(rows).filter(row=>taskReference(numberFor(row.id)));
    if(!entries.length) return body;
    const heading="\n\n本期关联任务（编号）";
    let list="";
    for(const [index,row] of entries.entries()) {
      const entry="\n• "+taskReference(numberFor(row.id))+" "+row.title;
      const remaining=entries.length-index-1;
      if((body+heading+list+entry+(remaining?"\n另有 "+remaining+" 项，请在罗盘查看。":"")).length>max) break;
      list+=entry;
    }
    const remaining=entries.length-list.split("\n").length+1;
    const suffix=remaining?"\n另有 "+remaining+" 项，请在罗盘查看。":"";
    return (body+heading+list+suffix).length<=max?body+heading+list+suffix:body;
  }
  return {taskReference,reportTaskRefs,appendReportTaskRefs,projectAssignmentIndex,findProjectMatches,matchTaskProject,isPrivateWorkspaceTask,matchTaskList,hearingAssignment,imAssignment};
})();

if(typeof module==="object") module.exports=intakeRules;
