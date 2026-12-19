import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { Page } from '../api/types'
import { useWorkspace } from '../stores/workspace'

export function useIntakePage<Row extends {id:string}, Detail, Result extends Page<Row>>(
  list:()=>Promise<Result>, get:(id:string)=>Promise<Detail>,
) {
  const route=useRoute(),router=useRouter(),store=useWorkspace()
  const result=shallowRef<Result|null>(null),detail=shallowRef<Detail|null>(null)
  const selected=ref(''),loading=ref(false),error=ref('')
  let sequence=0
  async function load() {
    if(store.editing||store.busy) return
    const ticket=++sequence
    loading.value=true;error.value=''
    try {
      const next=await list()
      if(ticket!==sequence||store.editing||store.busy) return
      const requested=typeof route.query.id==='string'?route.query.id:''
      const id=next.items.some(row=>row.id===requested)?requested:next.items[0]?.id??''
      const nextDetail=id?await get(id):null
      if(ticket!==sequence||store.editing||store.busy) return
      result.value=next;selected.value=id;detail.value=nextDetail
    } catch(cause) {
      if(ticket===sequence) {error.value=cause instanceof Error?cause.message:'数据加载失败';detail.value=null}
    } finally {
      if(ticket===sequence) loading.value=false
    }
  }
  function change(query:Record<string,string|undefined>) {
    if(store.editing||store.busy) return
    void router.replace({query:{...route.query,...query}})
  }
  watch([()=>route.fullPath,()=>store.generation,()=>store.busy,()=>store.editing],()=>void load(),{immediate:true})
  onBeforeUnmount(()=>{sequence++})
  return {result,detail,selected,loading,error,load,change}
}
export const queryString=(value:unknown,fallback='')=>typeof value==='string'?value:fallback
