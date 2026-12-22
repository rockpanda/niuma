<script setup lang="ts">
import {computed,ref,nextTick,onBeforeUnmount,watch} from 'vue'
import {api} from '../../api/client'
import type {ProofEdit,ProofRow,ReportProof} from '../../api/types'
import type {ReportContext} from '../../api/report-commands'
import {useWorkspace} from '../../stores/workspace'
import CoreIcon from '../core/CoreIcon.vue'
import UiButton from '../../components/UiButton.vue'
import UiSelect from '../../components/UiSelect.vue'
import StatusBadge from '../../components/StatusBadge.vue'
import PaginationBar from '../../components/PaginationBar.vue'
import EmptyState from '../../components/EmptyState.vue'
import {materialPage} from './material-model'

const props=defineProps<{sheet:ReportProof;context:ReportContext;dirty:boolean}>()
const store=useWorkspace()
const selected=ref(''),page=ref(0),byProject=ref(false)
const editor=ref<HTMLDialogElement>(),edit=ref<ProofEdit>(),error=ref('')
const active=computed(()=>props.sheet.rows.filter(r=>!r.excluded))
const tasks=computed(()=>active.value.filter(r=>r.status))
const done=computed(()=>tasks.value.filter(r=>r.status==='done').length)
const excluded=computed(()=>props.sheet.rows.length-active.value.length)
const roots=computed(()=>active.value.filter(r=>!r.mergeInto))
const children=(id:string)=>active.value.filter(r=>r.mergeInto===id)
function projectGroups(){
  const map=new Map<string,{id:string;label:string;glyph:string;rows:ProofRow[]}>()
  for(const row of roots.value){
    const id=row.projectId?'project:'+row.projectId:row.listId?'list:'+row.listId:'unassigned'
    const group=map.get(id)??{id,label:row.project||row.list||'未分配',glyph:'folder',rows:[] as ProofRow[]}
    group.rows.push(row)
    map.set(id,group)
  }
  return [...map.values()]
}
const groups=computed(()=>{
  const result=byProject.value
    ? projectGroups()
    : props.sheet.sections.map(s=>({...s,rows:roots.value.filter(r=>r.category===s.id)})).filter(s=>s.rows.length)
  if(excluded.value)result.push({id:'excluded',label:'已排除',glyph:'archive',rows:props.sheet.rows.filter(r=>r.excluded)})
  return result
})
watch(groups,list=>{
  if(!list.some(g=>g.id===selected.value))selected.value=list[0]?.id??''
},{immediate:true})
const view=computed(()=>materialPage<ProofRow,(typeof groups.value)[number]>(groups.value,selected.value,page.value,8))
watch(()=>view.value.current?.id,()=>{page.value=0})
const current=computed(()=>props.sheet.rows.find(r=>r.id===edit.value?.id))
const targets=computed(()=>roots.value.filter(r=>r.id!==edit.value?.id).map(r=>({value:r.id,label:r.text})))
async function open(row?:ProofRow){
  if(store.busy||store.editing)return
  error.value=''
  edit.value={id:row?.id??'',text:row?.text??'',category:row?.category??props.sheet.sections.find(s=>s.id===view.value.current?.id)?.id??'other',
    mergeInto:row?.mergeInto??'',excluded:!!row?.excluded,weekly:!!row?.weekly}
  store.editing=true
  await nextTick()
  editor.value?.showModal()
}
function close(){editor.value?.close();edit.value=undefined;store.editing=false}
onBeforeUnmount(()=>{if(edit.value)close()})
async function save(){
  const value=edit.value
  if(!value||store.busy)return
  const ok=await store.write(()=>api.saveProof(props.context,value),'已保存校对，生成或更新正文后生效。',close)
  if(!ok){error.value=store.notice;return}
  byProject.value=false
  selected.value=value.excluded?'excluded':props.sheet.rows.find(r=>r.id===value.mergeInto)?.category??value.category
  const index=groups.value.find(g=>g.id===selected.value)?.rows.findIndex(r=>r.id===(value.mergeInto||value.id)||(!value.id&&r.text===value.text.trim()))??0
  await nextTick()
  page.value=Math.max(0,Math.floor(index/8))
}
</script>
<template>
  <div class="proof">
    <header>
      <h2><CoreIcon name="layers"/>分类汇总</h2>
      <div class="tools">
        <UiButton :disabled="store.busy||dirty" @click="open()"><CoreIcon name="plus"/>添加补充</UiButton>
        <UiButton :disabled="store.busy||dirty" @click="store.requestRefresh()"><CoreIcon name="calendar"/>更新素材</UiButton>
      </div>
    </header>
    <div class="counts">
      <span>{{ roots.length }} 项纳入报告</span>
      <span class="done"><CoreIcon name="checkcircle"/>{{ done }} 已完成</span>
      <span class="pending">{{ tasks.length-done }} 未完成</span>
      <span v-if="excluded">{{ excluded }} 已排除</span>
      <button v-if="roots.length" @click="byProject=!byProject;selected='';page=0">{{ byProject?'按分类查看':'按项目查看' }}</button>
    </div>
    <p v-if="dirty" class="muted">保存正文后可继续校对素材。</p>
    <EmptyState v-if="!view.current" title="本期暂无工作素材" detail="任务进展会自动汇总在这里。" icon="report"><RouterLink to="/tasks">查看全部任务</RouterLink></EmptyState>
    <div v-else class="layout" :class="{split:groups.length>1}">
      <div v-if="groups.length>1" class="materials-index" role="group" aria-label="报告分类">
        <button v-for="g in groups" :key="g.id" :aria-pressed="g.id===view.current.id" :data-group="g.id" @click="selected=g.id;page=0">
          <CoreIcon :name="g.glyph"/><span>{{ g.label }}</span><small>{{ g.rows.length }}</small>
        </button>
      </div>
      <details class="materials-list" :key="view.current.id" open>
        <summary :data-group="view.current.id"><CoreIcon :name="view.current.glyph"/>{{ view.current.label }}<small>{{ view.current.rows.length }} 项</small></summary>
        <article v-for="row in view.rows" :key="row.id" class="report-item">
          <button class="pencil" :disabled="dirty||store.busy" :aria-label="'校对 '+row.text" title="校对" @click="open(row)"><CoreIcon name="edit"/></button>
          <RouterLink v-if="row.number" :to="{name:'tasks',query:{q:'#'+row.number}}"><span class="task-number">#{{ row.number }} </span>{{ row.text }}</RouterLink>
          <strong v-else>{{ row.text }}</strong>
          <div class="meta"><StatusBadge v-if="row.status" :status="row.status"/><span v-if="row.source">{{ row.source }}</span><span>{{ row.date }}</span><span>{{ row.project||row.list }}</span></div>
          <p v-for="(text,i) in row.evidence" :key="i">{{ text }}</p>
          <details v-if="children(row.id).length">
            <summary>合并条目 {{ children(row.id).length }}</summary>
            <button v-for="child in children(row.id)" :key="child.id" :disabled="dirty||store.busy" @click="open(child)">{{ child.text }} · 校对</button>
          </details>
        </article>
        <PaginationBar :page="view.page+1" :pages="view.pages" :total="view.current.rows.length" @change="page=$event-1"/>
      </details>
    </div>
    <dialog ref="editor" class="classic-dialog" aria-labelledby="proof-heading" @cancel.prevent="!store.busy&&close()">
      <form v-if="edit" @submit.prevent="save">
        <h2 id="proof-heading">{{ edit.id?'校对素材':'添加补充' }}</h2>
        <p v-if="current?.number" class="muted">原始条目　{{ current.original||current.text }}</p>
        <label class="ui-field">报告中的措辞<textarea v-model="edit.text" required maxlength="4000" rows="4" autofocus/></label>
        <UiSelect label="分类" v-model="edit.category" :options="sheet.sections.map(s=>({value:s.id,label:s.label}))"/>
        <UiSelect v-if="targets.length&&!children(edit.id).length&&!edit.excluded" label="合并到" v-model="edit.mergeInto" :options="[{value:'',label:'作为独立条目'},...targets]"/>
        <label v-if="edit.id&&!children(edit.id).length"><input type="checkbox" v-model="edit.excluded"> 从本期报告排除</label>
        <label v-if="context.kind==='daily'&&(!edit.id||edit.id.startsWith('extra:'))&&!edit.excluded"><input type="checkbox" v-model="edit.weekly"> 保存补充到周报</label>
        <p class="muted">校对用于手动生成正文，不修改原任务或自动推送计划。</p>
        <p v-if="error" role="alert">{{ error }}</p>
        <div class="form-footer"><UiButton :disabled="store.busy" @click="close">取消</UiButton><UiButton variant="primary" type="submit" :disabled="!edit.text.trim()||store.busy">{{ edit.id?'保存校对':'保存补充' }}</UiButton></div>
      </form>
    </dialog>
  </div>
</template>
<style scoped>
.proof{container-type:inline-size;min-width:0}
header,.tools,.counts,.counts span,.meta,h2,summary{display:flex;align-items:center;gap:8px}
header,.counts,.meta,.tools{flex-wrap:wrap}
header{justify-content:space-between}
svg{width:15px;height:15px;flex:none}
h2 svg,.counts button{color:var(--accent)}
[data-group]{--group-tone:var(--focus)}
[data-group=presales]{--group-tone:var(--work-info)}
[data-group=product]{--group-tone:var(--orchid)}
[data-group=solution]{--group-tone:var(--aqua)}
[data-group=training]{--group-tone:var(--amber)}
[data-group=industry]{--group-tone:var(--blue)}
[data-group=risk]{--group-tone:var(--work-risk)}
[data-group=next]{--group-tone:var(--green)}
[data-group=other]{--group-tone:var(--muted)}
[data-group] svg,.materials-index button small{color:var(--group-tone)}
summary[data-group]{background:color-mix(in srgb,var(--group-tone) 7%,transparent);border-radius:9px}
.done{color:var(--green)}
.pending{color:var(--amber)}
.tools :deep(button){min-height:32px;font-size:12px;padding:6px 9px}
.counts{margin:10px 0 16px;color:var(--muted);font-size:12px;gap:6px 14px}
.counts span{gap:4px}
button:not(.ui-button){cursor:pointer;border:none;background:none;color:inherit;padding:0;font:inherit;text-align:left}
.counts button:not(.ui-button){margin-left:auto;color:var(--focus)}
.layout{display:grid;gap:12px;align-items:start}
.split{grid-template-columns:182px minmax(0,1fr)}
.materials-index,.materials-list{min-width:0;border:1px solid var(--line);border-radius:10px;background:var(--panel)}
.materials-index{display:grid;gap:4px;padding:6px}
.materials-index button:not(.ui-button){display:grid;grid-template-columns:15px minmax(0,1fr) auto;align-items:center;gap:7px;min-height:36px;padding:6px 8px;border-radius:6px;font-size:13px;color:#c9c2da;overflow-wrap:anywhere}
.materials-index button:hover{background:color-mix(in srgb,var(--group-tone) 8%,transparent)}
.materials-index button[aria-pressed=true]{background:color-mix(in srgb,var(--group-tone) 16%,transparent);color:var(--text);box-shadow:inset 3px 0 var(--group-tone)}
summary{padding:11px 13px;cursor:pointer;font-weight:650;list-style:none;overflow-wrap:anywhere}
summary small{margin-left:auto;white-space:nowrap;font-size:12px;color:var(--muted);font-weight:400}
.materials-list>summary:after{content:'›';transform:rotate(90deg);color:var(--muted)}
.materials-list:not([open])>summary:after{transform:none}
.report-item{border-top:1px solid var(--line);padding:11px 13px;font-size:13px}
.task-number{margin-right:6px;font-weight:400}
.report-item a{color:inherit;font-weight:600;text-decoration:none}
.report-item a:hover,.report-item button:hover{color:var(--focus)}
.report-item .pencil{float:right;margin:-4px -4px 0 7px;padding:6px;color:var(--muted)}
.meta,.report-item p,.report-item details{font-size:12px;color:var(--muted);margin:6px 0 0}
.report-item summary{padding:4px 0}
.report-item details button{display:block;overflow-wrap:anywhere}
form{display:grid;gap:14px;overflow-wrap:anywhere}
@container(max-width:520px){.split{grid-template-columns:minmax(0,1fr)}.materials-index{grid-template-columns:repeat(auto-fit,minmax(min(145px,100%),1fr))}}
</style>
