<script setup lang="ts">
import { computed } from 'vue'
import { meetingTimeRange } from '../composables/meeting-text'
import WorkspaceIcon from './WorkspaceIcon.vue'

const props=defineProps<{lines:string[]; ranges?:string[]}>()
type Row={text:string;bullet:boolean}
type Block={kind:'quote'|'list'|'point'|'paragraph'|'time';rows:Row[];number?:string;title?:string}
const blocks=computed(()=>{
  const result:Block[]=[]
  for(const line of props.lines){
    const last=result.at(-1)
    const quote=/^>\s*/.test(line)
    const content=line.replace(/^>\s*/,'')
    if(!content)continue
    const bullet=content.match(/^(?:[-+*]\s+|[•●]\s*)(.+)$/)
    const row={text:bullet?.[1]??content,bullet:!!bullet}
    const point=content.replaceAll('**','').match(/^(\d{1,3})(?:[.．](?!\d)|[、)）])\s*(.+)$/)
    const time=content.match(meetingTimeRange)
    if(quote){
      if(last?.kind==='quote'||last?.kind==='point')last.rows.push(row)
      else result.push({kind:'quote',rows:[row]})
    }else if(time){
      result.push({kind:'time',title:time[1],rows:[]})
    }else if(point){
      result.push({kind:'point',number:point[1],title:point[2],rows:[]})
    }else if(bullet&&(last?.kind==='point'||last?.kind==='list')){
      last.rows.push(row)
    }else result.push({kind:bullet?'list':'paragraph',rows:[row]})
  }
  return result
})
</script>

<template>
  <div class="minutes-content">
    <div v-if="ranges?.length" class="timing"><WorkspaceIcon name="clock"/>回听 {{ ranges.join(' · ') }}</div>
    <template v-for="(block,i) in blocks" :key="i">
      <div v-if="block.kind==='time'" class="timing"><WorkspaceIcon name="clock"/>{{ block.title }}</div>
      <component v-else :is="block.kind==='quote'?'blockquote':'div'" :class="[block.kind,{'short-label':block.rows.length&&block.title&&block.title.length<=12}]">
        <div v-if="block.number" class="point-heading"><span>{{ block.number }}</span>{{ block.title?.replaceAll('**','') }}</div>
        <div v-if="block.rows.length" class="lines">
          <p v-for="(row,j) in block.rows" :key="j" :class="{bullet:row.bullet&&(block.kind!=='point'||block.rows.length>1)}">
            <template v-for="(part,k) in row.text.split(/(\*\*[^*]+\*\*)/g)" :key="k"><strong v-if="k%2">{{ part.slice(2,-2) }}</strong><template v-else>{{ part }}</template></template>
          </p>
        </div>
      </component>
    </template>
  </div>
</template>

<style scoped>
.minutes-content{container-type:inline-size;min-width:0;overflow-wrap:anywhere;font-size:15px;line-height:1.75;color:#d6d4df}
.minutes-content>*+*{margin-top:10px}
.timing{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
.timing svg{width:14px;height:14px;flex:none}
.quote{margin-inline:0;margin-bottom:0;padding:0 0 0 14px;border-left:2px solid #4e777d;color:#ccd5de}
.quote:first-child{margin-top:0}
.lines p{margin:0}
.lines p+p{margin-top:6px}
.lines strong,.point-heading{font-weight:650;color:var(--text)}
.bullet{position:relative;padding-left:16px}
.bullet:before{content:'';position:absolute;left:2px;top:.72em;width:5px;height:5px;border-radius:50%;background:var(--focus)}
.quote .bullet:before{background:var(--aqua)}
.point{display:grid;gap:4px}
.point+.point{border-top:1px solid #ffffff10;padding-top:10px}
.point-heading{display:flex;gap:9px;align-items:baseline}
.point-heading span{flex:none;font-size:12px;line-height:21px;min-width:21px;text-align:center;color:#cebeff;background:#39304e;border-radius:6px;font-variant-numeric:tabular-nums}
.point .lines{padding-left:30px}
@container (min-width:560px){
  .point.short-label{grid-template-columns:11.5em minmax(0,1fr);gap:16px}
  .point.short-label .lines{padding-left:0}
}
</style>
