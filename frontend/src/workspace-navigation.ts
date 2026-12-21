import type { RouteLocationRaw } from 'vue-router'

export type WorkspaceSection = 'tasks'|'projects'|'knowledge'
type NavEntry = { id:string; formalId:string;formalLabel?:string;label:string;icon:string;to:RouteLocationRaw }

// The original workbench uses formalId; the routed app uses id and to.
// Keep the actual product order in one place, not in separate route sidebars.
export const workspaceNav:Record<WorkspaceSection,{label:string;links:NavEntry[]}> = {
  tasks:{label:'任务管理',links:[
    {id:'meetings',formalId:'hearing',label:'AI 听记',icon:'note',to:{name:'meetings'}},
    {id:'messages',formalId:'im',label:'消息收件箱',icon:'chat',to:{name:'messages'}},
    {id:'today',formalId:'today',label:'今日',icon:'sun',to:{name:'today'}},
    {id:'upcoming',formalId:'upcoming',label:'最近 7 天',icon:'calendar',to:{name:'upcoming'}},
    {id:'inbox',formalId:'inbox',label:'收集箱',icon:'inbox',to:{name:'inbox'}},
    {id:'tasks',formalId:'all',label:'全部任务',icon:'layers',to:{name:'tasks'}},
    {id:'done',formalId:'done',label:'已完成',icon:'checkcircle',to:{name:'tasks',query:{status:'done'}}},
    {id:'filters',formalId:'filters',label:'筛选器',icon:'filter',to:{name:'tasks',query:{filters:'1'}}},
    {id:'quadrants',formalId:'matrix',label:'四象限',icon:'grid',to:{name:'quadrants'}},
  ]},
  projects:{label:'项目与排程',links:[
    {id:'projects',formalId:'projects',label:'项目总览',icon:'folder',to:{name:'projects'}},
    {id:'board',formalId:'board',label:'项目看板',icon:'board',to:{name:'board'}},
    {id:'week-plan',formalId:'week',label:'周计划',icon:'calendar',to:{name:'week-plan'}},
    {id:'calendar',formalId:'month',label:'日历',icon:'calendar',to:{name:'calendar'}},
    {id:'templates',formalId:'templates',label:'任务模板',icon:'layers',to:{name:'templates'}},
  ]},
  knowledge:{label:'知识与复盘',links:[
    {id:'ideas',formalId:'notes',label:'灵感与资料库',icon:'note',to:{name:'ideas'}},
    {id:'reviews',formalId:'review',formalLabel:'每日复盘',label:'复盘记录',icon:'review',to:{name:'reviews'}},
    {id:'reports',formalId:'reports',label:'日报 / 周报',icon:'report',to:{name:'reports'}},
  ]},
}

export const formalNavModules = [
  ['task',workspaceNav.tasks.links.map(link=>link.formalId)],
  // Collaboration remains visible only where the older workbench offers it.
  ['project',[...workspaceNav.projects.links.map(link=>link.formalId),'collab']],
  ['knowledge',workspaceNav.knowledge.links.map(link=>link.formalId)],
] as const

export function formalNavItem(id:string) {
  return Object.values(workspaceNav).flatMap(section=>section.links).find(link=>link.formalId===id)
}
