<script setup lang="ts">
import UiSelect from '../components/UiSelect.vue'
import PageHeading from '../workbench/core/PageHeading.vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { organizerApi, type Idea, type Category } from '../api/organizer'
import { useWorkspace } from '../stores/workspace'
const store=useWorkspace()
const taskNumber=ref<number|null>(null)
const ideas=ref<Idea[]>([]), categories=ref<Category[]>([])
const quickTitle=ref(''), quickInput=ref<HTMLInputElement|null>(null)
const query=ref(''), filter=ref('all'), busy=ref(false), error=ref(''), notice=ref(''), loading=ref(true)
const form=ref<{id:string;revision:number;title:string;categoryId:string;tags:string;body:string;url:string}|null>(null)
const categoryForm=ref<{id:string;revision:number;name:string}|null>(null)
const managing=ref(false), confirm=ref('')
const conversion=ref<{row:Idea;title:string;requestKey:string}|null>(null)
const hasDraft=computed(()=>Boolean(form.value||conversion.value||categoryForm.value))
watch(hasDraft,value=>{store.editing=value},{flush:'sync'})
onUnmounted(()=>{store.editing=false})

const categoryOptions=computed(()=>categories.value.map(c=>({value:c.id,label:c.name})))
const shown=computed(()=>ideas.value.filter(r=>(filter.value==='all'||(r.categoryId??'none')===filter.value)&&
  query.value.trim().toLowerCase().split(/\s+/).every(w=>(r.title+' '+r.body+' '+r.tags+' '+r.url).toLowerCase().includes(w))))
const name=(id:string|null)=>categories.value.find(c=>c.id===id)?.name??'未分类'
async function load(){const data=await organizerApi.list();ideas.value=data.ideas;categories.value=data.categories;loading.value=false}
onMounted(async()=>{try{await load()}catch(e){error.value=e instanceof Error?e.message:'暂时无法读取灵感';loading.value=false}})
async function run(fn:()=>Promise<void>){
  if(busy.value)return
  busy.value=true;error.value='';notice.value=''
  try{await fn()}catch(e){error.value=e instanceof Error?e.message:'操作未完成'}finally{busy.value=false}
}
async function quickSave(){
  const title=quickTitle.value.trim()
  if(!title||loading.value||busy.value||hasDraft.value)return
  const categoryId=filter.value==='all'?(categories.value.find(c=>c.id==='idea')?.id??null):
    filter.value==='none'?null:categories.value.find(c=>c.id===filter.value)?.id??null
  await run(async()=>{
    await organizerApi.save('ideas',{title,categoryId,tags:'',body:'',url:''})
    // Clear only once the write succeeds; a failed reload must not create a second record.
    quickTitle.value='';query.value='';await load();notice.value='灵感已保存'
  })
  quickInput.value?.focus()
}
function edit(r?:Idea){
  conversion.value=null;confirm.value=''
  form.value=r?{...r,categoryId:r.categoryId??''}:{id:'',revision:0,title:'',categoryId:['all','none'].includes(filter.value)?'':filter.value,tags:'',body:'',url:''}
}
function save(){
  const f=form.value;if(!f)return
  void run(async()=>{await organizerApi.save('ideas',{...(f.id?{id:f.id,expectedRevision:f.revision}:{}),
    title:f.title,categoryId:f.categoryId||null,tags:f.tags,body:f.body,url:f.url})
    form.value=null;filter.value=f.categoryId||'none';query.value='';await load();notice.value='灵感已保存'
  })
}
function saveCategory(){
  const f=categoryForm.value;if(!f)return
  void run(async()=>{await organizerApi.save('categories',{...(f.id?{id:f.id,expectedRevision:f.revision}:{}),name:f.name})
    categoryForm.value=null;await load();notice.value='分类已保存'
  })
}
function convert(r:Idea){form.value=null;conversion.value={row:r,title:r.title,requestKey:crypto.randomUUID()}}
function create(){
  const c=conversion.value;if(!c)return
  void run(async()=>{const {task}=await organizerApi.task('ideas',c.row,c.title,c.requestKey)
    conversion.value=null;taskNumber.value=task.number;notice.value='已创建任务 #'+task.number;await store.refresh(true,true)
  })
}
</script>
<template>
  <section class="page">
    <PageHeading title="灵感与资料库" summary="收集方案、客户需求与技术案例，可转成任务继续跟进。" glyph="spark" tone="knowledge"><div><button class="ui-button ui-button--primary" :disabled="busy || hasDraft" @click="edit()">新建记录</button> <button class="ui-button ui-button--secondary" :disabled="Boolean(categoryForm)" @click="managing=!managing">管理分类</button></div></PageHeading>
    <p v-if="error" role="alert">{{ error }}</p><p v-if="notice" role="status">{{ notice }} <RouterLink v-if="notice.includes('#')" :to="{path:'/tasks',query:{q:'#'+taskNumber}}">查看任务</RouterLink></p>
    <section v-if="managing" class="editor-panel">
      <div class="section-heading"><h2>分类管理</h2><button class="ui-button ui-button--secondary" @click="categoryForm={id:'',revision:0,name:''}">新建分类</button></div>
      <form v-if="categoryForm" class="form-grid" @submit.prevent="saveCategory">
        <label class="ui-field">分类名称<input v-model="categoryForm.name" required maxlength="30"></label>
      <div class="form-footer"><button class="ui-button ui-button--secondary" type="button" @click="categoryForm=null">取消</button><button class="ui-button ui-button--primary" :disabled="busy">保存分类</button></div>
      </form>
      <ul class="category-list"><li v-for="c in categories" :key="c.id"><span>{{ c.name }} · {{ ideas.filter(r=>r.categoryId===c.id).length }} 条</span>
        <button class="ui-button ui-button--secondary" @click="categoryForm={...c}">重命名</button>
        <button class="ui-button ui-button--secondary" v-if="confirm!=='cat:'+c.id" @click="confirm='cat:'+c.id">删除分类</button>
        <template v-else><span>记录将移至未分类。</span><button class="ui-button ui-button--secondary" :disabled="busy" @click="run(async()=>{await organizerApi.remove('categories',c);confirm='';if(filter===c.id)filter='none';if(form?.categoryId===c.id)form.categoryId='';await load();notice='分类已删除'})">确认删除</button><button class="ui-button ui-button--secondary" @click="confirm=''">取消</button></template>
      </li></ul>
    </section>
    <form v-if="form" class="editor-panel" @submit.prevent="save">
      <h2>{{ form.id?'编辑记录':'新建记录' }}</h2>
      <div class="form-grid"><label class="ui-field">标题<input v-model="form.title" required maxlength="120"></label>
        <UiSelect label="分类" v-model="form.categoryId" :options="[{value:'',label:'未分类'},...categoryOptions]" :disabled="busy"/>
        <label class="ui-field">标签<input v-model="form.tags" maxlength="100"></label><label class="ui-field">来源链接<input v-model="form.url" maxlength="2048" type="url"></label>
      </div>
      <label class="ui-field">内容<textarea v-model="form.body" rows="4" maxlength="4000" /></label>
      <div class="form-footer"><button class="ui-button ui-button--secondary" type="button" @click="form=null">取消</button><button class="ui-button ui-button--primary" :disabled="busy">保存记录</button></div>
    </form>
    <form v-if="conversion" class="editor-panel" @submit.prevent="create">
      <h2>转成任务</h2><label class="ui-field">任务名称<input v-model="conversion.title" required maxlength="240"></label>
      <p>记录内容、来源链接与标签将保留在任务描述中。</p>
      <div class="form-footer"><button class="ui-button ui-button--secondary" type="button" @click="conversion=null">取消</button><button class="ui-button ui-button--primary" :disabled="busy">创建任务</button></div>
    </form>
    <form class="idea-quick" @submit.prevent="quickSave">
      <input ref="quickInput" v-model="quickTitle" aria-label="快速记录" required maxlength="120" placeholder="输入记录标题，回车保存" :disabled="loading||busy||hasDraft">
      <button class="ui-button ui-button--secondary" type="submit" :disabled="loading||busy||hasDraft||!quickTitle.trim()">快速记录</button>
    </form>
    <div class="form-grid"><label class="ui-field">搜索灵感<input v-model="query" type="search" placeholder="标题、内容或标签"></label>
      <UiSelect label="分类筛选" v-model="filter" :options="[{value:'all',label:'全部'},{value:'none',label:'未分类'},...categoryOptions]" :disabled="busy"/></div>
    <p v-if="loading">正在加载灵感…</p><p v-else-if="!shown.length">没有匹配的记录。</p>
    <div v-else class="form-grid">
      <article v-for="r in shown" :key="r.id" class="editor-panel">
        <h3>{{ r.title }}</h3><p>{{ name(r.categoryId) }}{{ r.tags?' · '+r.tags:'' }}</p>
        <p v-if="r.body" style="white-space:pre-wrap;overflow-wrap:anywhere">{{ r.body }}</p>
        <p v-if="r.url"><a :href="r.url" target="_blank" rel="noopener noreferrer">打开来源链接</a></p>
          <div class="record-actions">
        <button class="ui-button ui-button--secondary" :disabled="busy || hasDraft" @click="edit(r)">编辑记录</button>
        <button class="ui-button ui-button--secondary" :disabled="busy || hasDraft" @click="convert(r)">转成任务</button>
        <button class="ui-button ui-button--secondary" v-if="confirm!=='idea:'+r.id" @click="confirm='idea:'+r.id">删除记录</button>
        <template v-else><button class="ui-button ui-button--secondary" :disabled="busy" @click="run(async()=>{await organizerApi.remove('ideas',r);confirm='';if(form?.id===r.id)form=null;await load();notice='记录已删除'})">确认删除</button><button class="ui-button ui-button--secondary" @click="confirm=''">取消</button></template>
          </div>
      </article>
    </div>
  </section>
</template>
<style scoped>
.idea-quick{display:flex;align-items:center;gap:8px;min-width:0;padding:7px 9px;border:1px solid var(--line);border-radius:9px;background:var(--panel)}
.idea-quick input{flex:1;min-width:0;border:0;background:transparent;color:inherit;padding:6px 4px}
.idea-quick .ui-button{flex:none;white-space:nowrap}
.category-list{padding:0;margin:0;list-style:none}
.category-list li{display:flex;flex-wrap:wrap;align-items:center;gap:8px;border-top:1px solid var(--line);padding-block:10px}
.category-list li span:first-child{flex:1 1 110px;overflow-wrap:anywhere}
</style>
