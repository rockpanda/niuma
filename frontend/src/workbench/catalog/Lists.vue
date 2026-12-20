<script setup lang="ts">
import EmptyState from "../../components/EmptyState.vue"
import type { ListsModel,ListRow } from './types'
import Heading from './Heading.vue'
import Glyph from './Glyph.vue'
defineProps<{model:ListsModel}>()
const actions=[['cards','卡片','panels'],['list','列表','layers']]
const itemTag=(row:ListRow)=>row.deleted?'div':'button'
</script>
<template>
  <Heading :model="model.heading"><button class="primary tool-button" id="manage-list-add"><Glyph name="plus"/>新建清单</button></Heading>
  <div class="list-management-controls">
    <div class="control-segment workspace-tabs" role="group" aria-label="清单状态"><button v-for="[id,label] in model.tabs" :key="id" type="button" class="secondary" :data-list-tab="id" :aria-pressed="id===model.activeTab">{{ label }}</button></div>
    <div class="control-segment" role="group" aria-label="清单展示方式"><button v-for="[id,label,glyph] in actions" :key="id" type="button" class="secondary" :id="'list-layout-'+id" :data-list-layout="id" :aria-pressed="model.layout===id"><Glyph :name="glyph"/>{{ label }}</button></div>
  </div>
  <div class="list-management-items" :data-list-layout-view="model.layout">
    <article v-for="row in model.rows" :key="row.id" class="tool-tile list-management-item" :style="{'--tone':row.color}">
      <component :is="itemTag(row)" :type="row.deleted?undefined:'button'" class="list-management-main" :data-view="row.deleted?undefined:'list:'+row.id">
        <span class="list-management-name"><span v-if="model.layout==='cards'" class="list-card-emblem" aria-hidden="true"><Glyph name="layers"/></span><i v-else class="list-dot" aria-hidden="true"/><strong :title="row.name">{{ row.name }}</strong><Glyph v-if="!row.deleted" name="right"/></span>
        <span class="list-management-stats">
          <span class="list-management-open"><b>{{ row.open }}</b><span>{{ model.layout==='cards'?'待完成':'项待完成' }}</span></span>
          <span class="list-management-done"><b>{{ row.done }}</b><span>{{ model.layout==='cards'?'已完成':'项已完成' }}</span></span>
          <span v-if="model.layout==='list'&&row.date" class="list-management-date">{{ row.date }}</span>
        </span>
        <template v-if="model.layout==='cards'">
          <span class="list-card-progress"><span class="list-card-progress-label"><template v-if="row.open+row.done"><span>完成进度</span><strong>{{ Math.round(row.done/(row.open+row.done)*100) }}%</strong></template><span v-else>还没有任务</span></span><progress class="list-management-progress" :max="Math.max(row.open+row.done,1)" :value="row.done" aria-label="清单任务完成比例"/></span>
          <span v-if="row.date" class="list-management-date">{{ row.date }}</span>
        </template>
      </component>
      <details class="list-row-actions"><summary :aria-label="'操作清单：'+row.name" title="清单操作"><Glyph name="more"/></summary><div class="list-row-menu"><button v-for="[id,label] in row.controls" :key="id" type="button" class="list-menu-action" :class="{'list-menu-destructive':id==='remove'}" :data-list-action="id" :data-list-id="row.id"><Glyph :name="id==='remove'?'trash':id"/><span>{{ label }}</span></button></div></details>
    </article>
    <EmptyState v-if="!model.rows.length" :title="model.activeTab==='active'?'暂无使用中的清单':'暂无已归档清单'" class="workbench-empty-panel"/>
  </div>
</template>
