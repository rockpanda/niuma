import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import type {LegacyLayout} from '../api/types'
const key='niuma:preview:ui:v1'
type Section='tasks'|'projects'|'knowledge'
interface Preferences {
  workspaceName:string
  taskSort:'priority'|'date'|'newest'
  taskSortTouched:boolean
  showSidebar:boolean
  listsCollapsed:boolean
  showStats:boolean
  showCounts:boolean
  collapsed:Record<Section,boolean>
}
const savedChoiceKey=key+':personal-saved'
function savedPersonal(){try{return localStorage.getItem(savedChoiceKey)==='1'}catch{return false}}
const defaults:Preferences={workspaceName:'我的工作空间',taskSort:'priority',taskSortTouched:false,showSidebar:true,listsCollapsed:true,showStats:true,showCounts:true,collapsed:{tasks:false,projects:true,knowledge:true}}
function initial():Preferences {
  try {
    const data=JSON.parse(localStorage.getItem(key)??'{}')
    return {workspaceName:typeof data.workspaceName==='string'&&data.workspaceName.trim()?data.workspaceName.slice(0,60):defaults.workspaceName,
      taskSort:['priority','date','newest'].includes(data.taskSort)?data.taskSort:'priority',taskSortTouched:data.taskSortTouched===true,
      showSidebar:data.showSidebar!==false,listsCollapsed:data.listsCollapsed!==false,
      showStats:typeof data.showStats==='boolean'?data.showStats:true,showCounts:typeof data.showCounts==='boolean'?data.showCounts:true,
      collapsed:Object.fromEntries(Object.keys(defaults.collapsed).map(section=>[section,typeof data.collapsed?.[section]==='boolean'?data.collapsed[section]:defaults.collapsed[section as Section]])) as Preferences['collapsed']}
  } catch {return {...defaults,collapsed:{...defaults.collapsed}}}
}
export const usePreferences=defineStore('preferences',()=>{
  const settings=ref(initial())
  const storageAvailable=ref(true)
  const personalSaved=ref(savedPersonal())
  function seedLegacy(value:LegacyLayout|null|undefined){
    if(!value)return
    if(!settings.value.taskSortTouched&&value.sort)settings.value.taskSort=value.sort
    if(personalSaved.value)return
    for(const key of ['workspaceName','showSidebar','showStats'] as const){
      const chosen=value[key];if(chosen===undefined)continue
      if(key==='workspaceName'&&typeof chosen==='string')settings.value.workspaceName=chosen
      if(key==='showSidebar'&&typeof chosen==='boolean')settings.value.showSidebar=chosen
      if(key==='showStats'&&typeof chosen==='boolean')settings.value.showStats=chosen
    }
  }
  watch(settings,value=>{
    try {localStorage.setItem(key,JSON.stringify(value));storageAvailable.value=true}
    catch {storageAvailable.value=false}
  },{deep:true,flush:'sync'})
  function toggle(section:Section){settings.value.collapsed[section]=!settings.value.collapsed[section]}
  function expand(section:Section){settings.value.collapsed[section]=false}
  function save(value:Pick<Preferences,'workspaceName'|'showSidebar'|'showStats'|'showCounts'>){personalSaved.value=true;try{localStorage.setItem(savedChoiceKey,'1')}catch{};settings.value={...settings.value,...value}}
  return {settings,storageAvailable,toggle,expand,save,seedLegacy,setTaskSort:(sort:Preferences['taskSort'])=>{settings.value.taskSort=sort;settings.value.taskSortTouched=true},toggleLists:()=>{settings.value.listsCollapsed=!settings.value.listsCollapsed},expandLists:()=>{settings.value.listsCollapsed=false}}
})
