import {requestWorkspaceJson} from './transport.ts'
export const modelFeatures={im:'消息任务识别',project:'项目归类',daily:'日报',weekly:'周报',hearing:'AI 听记'} as const
export type ModelFeature=keyof typeof modelFeatures
export interface ModelRoute {providerId:string;model:string}
export type ModelFormat='openai'|'anthropic'
export interface SavedModelProvider {id:string;name:string;format:ModelFormat;baseUrl:string;hasKey:boolean;noKey:boolean;models:string[]}
export interface AutomationChoice {kind:'im'|'project';enabled:boolean;label?:string;host?:string;target?:string}
export interface ModelSettings {automation?:AutomationChoice[];configured:boolean;readError:boolean;providers:SavedModelProvider[];defaultRoute:ModelRoute|null;routes:Partial<Record<ModelFeature,ModelRoute>>;isolatedSettings?:boolean;automaticUse?:boolean}
export interface ProviderDraft extends Omit<SavedModelProvider,'models'> {modelsText:string;apiKey:string}
export function modelNames(text:string){return [...new Set(text.split(/\r?\n/).map(v=>v.trim()).filter(Boolean))]}
export function routeKey(route:ModelRoute|null|undefined){return route?JSON.stringify([route.providerId,route.model]):''}
export function modelChoices(providers:Pick<ProviderDraft,'id'|'name'|'modelsText'>[]){
  return providers.flatMap(p=>modelNames(p.modelsText).map(model=>({label:(p.name.trim()||'未命名接口')+' · '+model,value:routeKey({providerId:p.id,model})})))
}
export function draftFromStatus(status:ModelSettings){
  return {providers:status.providers.map(({models,...provider})=>({...provider,apiKey:'',modelsText:models.join('\n')})),
    defaultRoute:routeKey(status.defaultRoute),routes:Object.fromEntries(Object.keys(modelFeatures).map(key=>[key,routeKey(status.routes[key as ModelFeature])])) as Record<ModelFeature,string>}
}
export type ModelDraft=ReturnType<typeof draftFromStatus>
export function modelSettingsWrite(draft:ModelDraft){
  const valid=new Set(modelChoices(draft.providers).map(o=>o.value))
  function pick(value:string):ModelRoute|null{
    if(!value)return null
    if(!valid.has(value))throw Error('默认或专用模型已被移除，请重新分配。')
    const [providerId,model]=JSON.parse(value)
    return {providerId,model}
  }
  return {providers:draft.providers.map(({id,name,format,baseUrl,apiKey,noKey,modelsText})=>({id,name,format,baseUrl,apiKey:noKey?'':apiKey,noKey,models:modelNames(modelsText)})),
    defaultRoute:pick(draft.defaultRoute),routes:Object.fromEntries(Object.entries(draft.routes).filter(([,v])=>v).map(([k,v])=>[k,pick(v)]))}
}
export const modelSettingsApi={
  authorize:(choice:AutomationChoice)=>requestWorkspaceJson<ModelSettings>('/api/settings/ai-automation',{kind:choice.kind,target:choice.target,enabled:!choice.enabled,confirmed:true}),
  read:()=>requestWorkspaceJson<ModelSettings>('/api/settings/ai-models'),
  save:(draft:ModelDraft)=>requestWorkspaceJson<ModelSettings>('/api/settings/ai-models',modelSettingsWrite(draft)),
  test:(route:ModelRoute)=>requestWorkspaceJson<{ok:boolean}>('/api/settings/ai-models/test',route)
}
