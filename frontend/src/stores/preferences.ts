import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
const key='niuma:preview:ui:v1'
type Section='tasks'|'projects'|'knowledge'|'settings'
interface Preferences {
  workspaceName:string
  showStats:boolean
  showCounts:boolean
  collapsed:Record<Section,boolean>
}
const defaults:Preferences={workspaceName:'个人工作台',showStats:true,showCounts:true,collapsed:{tasks:false,projects:false,knowledge:false,settings:false}}
function initial():Preferences {
  try {
    const data=JSON.parse(localStorage.getItem(key)??'{}')
    return {workspaceName:typeof data.workspaceName==='string'&&data.workspaceName.trim()?data.workspaceName.slice(0,60):defaults.workspaceName,
      showStats:typeof data.showStats==='boolean'?data.showStats:true,showCounts:typeof data.showCounts==='boolean'?data.showCounts:true,
      collapsed:Object.fromEntries(Object.keys(defaults.collapsed).map(section=>[section,data.collapsed?.[section]===true])) as Preferences['collapsed']}
  } catch {return {...defaults,collapsed:{...defaults.collapsed}}}
}
export const usePreferences=defineStore('preferences',()=>{
  const settings=ref(initial())
  const storageAvailable=ref(true)
  watch(settings,value=>{
    try {localStorage.setItem(key,JSON.stringify(value));storageAvailable.value=true}
    catch {storageAvailable.value=false}
  },{deep:true,flush:'sync'})
  function toggle(section:Section){settings.value.collapsed[section]=!settings.value.collapsed[section]}
  function expand(section:Section){settings.value.collapsed[section]=false}
  function save(value:Pick<Preferences,'workspaceName'|'showStats'|'showCounts'>){settings.value={...settings.value,...value}}
  return {settings,storageAvailable,toggle,expand,save}
})
