import type { RouteLocationRaw } from 'vue-router'

export type WorkspaceSection = 'tasks'|'projects'|'knowledge'
type NavEntry = { id:string;label:string;icon:string;to:RouteLocationRaw }
export const workspaceNav:Record<WorkspaceSection,{label:string;links:NavEntry[]}>={
  tasks:{label:'任务管理',links:[
    {id:'meetings',label:'AI 听记',icon:'mic',to:{name:'meetings'}},
    {id:'messages',label:'消息收件箱',icon:'inbox',to:{name:'messages'}},
    {id:'today',label:'今日',icon:'sun',to:{name:'today'}},
    {id:'upcoming',label:'最近 7 天',icon:'calendar',to:{name:'upcoming'}},
    {id:'inbox',label:'收集箱',icon:'inbox',to:{name:'inbox'}},
    {id:'tasks',label:'全部任务',icon:'layers',to:{name:'tasks'}},
    {id:'done',label:'已完成',icon:'checkcircle',to:{name:'tasks',query:{status:'done'}}},
    {id:'filters',label:'筛选器',icon:'filter',to:{name:'tasks',query:{filters:'1'}}},
    {id:'quadrants',label:'四象限',icon:'grid',to:{name:'quadrants'}},
  ]},
  projects:{label:'项目与排程',links:[
    {id:'projects',label:'项目总览',icon:'folder',to:{name:'projects'}},
    {id:'board',label:'项目看板',icon:'board',to:{name:'board'}},
    {id:'week-plan',label:'周计划',icon:'calendar',to:{name:'week-plan'}},
    {id:'calendar',label:'日历',icon:'calendar',to:{name:'calendar'}},
    {id:'templates',label:'任务模板',icon:'layers',to:{name:'templates'}},
  ]},
  knowledge:{label:'知识与复盘',links:[
    {id:'ideas',label:'灵感与资料库',icon:'note',to:{name:'ideas'}},
    {id:'reviews',label:'复盘记录',icon:'review',to:{name:'reviews'}},
    {id:'reports',label:'日报 / 周报',icon:'report',to:{name:'reports'}},
  ]},
}
