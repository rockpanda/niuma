<script setup lang="ts">
import CardLandscape from './CardLandscape.vue'
import CoreIcon from '../workbench/core/CoreIcon.vue'
import type { CatalogEntry } from '../api/types'

defineProps<{
  project: CatalogEntry & { completed:number; total:number; pending:number; ratio:number; late:number }
  statusLabel: string
}>()
defineEmits<{ open: [] }>()
</script>

<template>
  <article class="project-card" :data-status="project.status || 'active'">
    <CardLandscape :seed="project.id" class="project-landscape"/>
    <header>
      <svg class="folder" viewBox="0 0 32 28" aria-hidden="true">
        <path fill="currentColor" opacity=".56" d="M1 6a4 4 0 0 1 4-4h7l4 4h11a4 4 0 0 1 4 4v12H1Z"/>
        <rect x="4" y="8" width="24" height="10" rx="2" fill="white" opacity=".8"/>
        <path fill="currentColor" d="M1 13a2 2 0 0 1 2-2h26a2 2 0 0 1 2 2v9a4 4 0 0 1-4 4H5a4 4 0 0 1-4-4Z"/>
      </svg>
      <h2><button type="button" class="project-name" @click="$emit('open')">{{ project.name }}</button></h2>
      <span class="state">{{ statusLabel }}</span>
    </header>
    <div class="completion">
      <span v-if="project.total">已完成 {{ project.completed }} / {{ project.total }} 项任务</span>
      <span v-else>暂无任务</span>
      <strong v-if="project.total">{{ project.ratio }}%</strong>
    </div>
    <div class="track" aria-hidden="true"><span :style="{width:project.ratio+'%'}"></span></div>
    <footer>
      <span v-if="project.pending">待完成 {{ project.pending }} 项</span>
      <span v-else-if="project.total" class="finished"><CoreIcon name="checkcircle"/>任务已全部完成</span>
      <span v-else>进入项目添加任务</span>
      <span v-if="project.late" class="late"><CoreIcon name="clock"/>逾期 {{ project.late }} 项</span>
      <CoreIcon class="arrow" name="right"/>
    </footer>
  </article>
</template>

<style scoped>
.project-card{--tone:var(--accent);position:relative;isolation:isolate;min-width:0;padding:18px;background:radial-gradient(ellipse at right bottom,color-mix(in srgb,var(--tone) 12%,transparent),transparent 78%),var(--panel);border:1px solid var(--line);border-radius:var(--radius);font-variant-numeric:tabular-nums}
.project-card[data-status=planned]{--tone:var(--blue)}
.project-card[data-status=paused]{--tone:var(--amber)}
.project-card[data-status=completed]{--tone:var(--green)}
.project-card .project-landscape{bottom:0;color:var(--tone);width:min(38%,108px);border-bottom-right-radius:inherit;opacity:.8}
.project-card:hover{border-color:var(--tone)}
header,footer,.completion,footer span,.state{display:flex;align-items:center}
header{gap:10px}
.folder{width:28px;height:25px;flex:none;color:var(--tone)}
h2{margin:0;min-width:0;font-size:16px;line-height:1.4}
.project-name{background:none;border:0;color:inherit;font:inherit;padding:0;text-align:left;overflow-wrap:anywhere;cursor:pointer}
.project-name::after{content:'';position:absolute;inset:0;border-radius:var(--radius)}
.project-name:focus-visible::after{outline:2px solid var(--focus);outline-offset:2px}
.state{margin-left:auto;flex:none;color:var(--tone);font-size:12px;gap:6px}
.state::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor}
.completion,footer{color:var(--muted);font-size:12px}
.completion{margin:20px 0 8px;justify-content:space-between}
strong{color:var(--text);font-size:14px}
.track{border-radius:4px;height:6px;background:var(--line)}
.track span{display:block;height:100%;border-radius:inherit;background:var(--tone)}
footer{margin-top:15px;gap:6px 14px;flex-wrap:wrap}
footer span{gap:5px}
footer svg{width:14px;height:14px}
.finished{color:var(--green)}
.late{color:var(--red)}
.arrow{margin-left:auto;color:var(--text)}
.project-card:hover .arrow{color:var(--tone)}
</style>
