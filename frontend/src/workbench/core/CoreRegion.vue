<script setup lang="ts">
import Icon from './CoreIcon.vue'
import PageHeading from './PageHeading.vue'
import EmptyState from '../../components/EmptyState.vue'
import TaskCard from './CoreTaskCard.vue'
import Completed from './CoreCompleted.vue'
import NavButtons from './NavButtons.vue'
import CoreSelect from './CoreSelect.vue'
import type { CoreModel } from './types'
defineProps<{ model: CoreModel }>()
</script>
<template>
  <NavButtons v-if="model.kind === 'nav'" :buttons="model.buttons"/>
  <PageHeading v-else-if="model.kind === 'hero'" :title="model.title" :summary="model.summary" :glyph="model.glyph" :tone="model.tone" :date="model.date">
    <template v-if="model.templateAction" #default><button class="primary tool-button" id="template-add" type="button"><Icon name="plus"/>新建模板</button></template>
  </PageHeading>
  <template v-else-if="model.kind === 'metrics'">
    <button v-for="row in model.rows" :key="row.id" class="metric" :class="{ selected: row.active }" :data-metric="row.id" :aria-pressed="row.active" :style="{ '--tone': row.color }">
      <span class="metric-icon"><Icon :name="row.glyph" /></span><span><strong>{{ row.count }}</strong><small>{{ row.label }}</small></span>
    </button>
  </template>
  <template v-else-if="model.kind === 'toolbar'">
    <span class="task-toolbar-select"><CoreSelect id="task-status-filter" label="筛选任务" glyph="filter" :value="model.filter" :options="model.filters"/></span>
    <span class="task-toolbar-select"><CoreSelect id="task-sort-order" label="排序方式" glyph="sort" :value="model.sort" :options="model.sorts"/></span>
  </template>
  <template v-else-if="model.kind === 'tasks'">
    <section v-for="group in model.groups" :key="group.id" class="group">
      <button type="button" class="group-head" :data-group="group.id" :aria-controls="'tasks-' + group.id" :aria-expanded="!group.collapsed"><Icon :name="group.collapsed ? 'right' : 'down'" />{{ group.title }}<small>{{ group.count }}</small></button>
      <div :id="'tasks-' + group.id" :hidden="group.collapsed"><template v-if="!group.collapsed">
        <div class="task-group"><TaskCard v-for="card in group.cards" :key="card.id" :row="card" /></div>
        <div v-if="group.more" class="task-group-footer"><span>已显示 {{ group.show }} / {{ group.count }} 项</span>
          <button type="button" class="secondary" :data-task-more="group.id" :aria-controls="'tasks-' + group.id"><Icon name="down" />再显示 {{ group.more }} 项</button>
        </div>
      </template></div>
    </section>
    <EmptyState v-if="!model.groups.length" :title="model.empty" class="workbench-empty-panel"/>
  </template>
  <Completed v-else-if="model.kind === 'completed'" :result="model.result" />
  <template v-else-if="model.kind === 'calendar'">
    <div class="panel-title"><h2><Icon name="calendar" />日历</h2><button class="icon-btn" data-action="today" aria-label="回到今天" title="回到今天"><Icon name="target" /></button></div>
    <div class="calendar-header"><strong>{{ model.year }} 年 {{ model.month }} 月</strong><span class="calendar-nav"><button class="icon-btn" data-month="-1" aria-label="上个月"><Icon name="left" /></button><button class="icon-btn" data-month="1" aria-label="下个月"><Icon name="right" /></button></span></div>
    <div class="calendar-grid"><span v-for="day in '一二三四五六日'" :key="day" class="weekday">{{ day }}</span><button v-for="cell in model.cells" :key="cell.day" class="day" :class="{ outside: cell.outside, today: cell.today, 'has-task': cell.scheduled }" :data-date="cell.day" :aria-label="cell.label" :aria-pressed="cell.selected">{{ cell.number }}</button></div>
    <div class="panel-foot"><button data-action="full-calendar">打开完整日历</button></div>
  </template>
  <template v-else-if="model.kind === 'milestones'">
    <div class="panel-title"><h2><Icon name="flag" />近期交付节点</h2></div><div class="milestone-list">
      <button v-for="item in model.items" :key="item.id" class="milestone" :data-task="item.id"><i class="milestone-dot" :style="{ '--tone': item.color }"></i><span><strong class="mile-title">{{ item.title }}</strong><small>{{ item.list }}</small></span><time :datetime="item.date">{{ item.label }}</time></button>
      <p v-if="!model.count" class="settings-note">为带截止日期的任务标记交付节点后即可在这里查看。</p>
    </div><div v-if="model.count" class="panel-foot"><button data-action="milestones">查看全部节点 {{ model.count }} {{ model.count === 1 ? '项' : '项' }}</button></div>
  </template>
  <template v-else-if="model.kind === 'search'">
    <button v-for="item in model.items" :key="item.id" class="result" :data-task="item.id"><strong>{{ item.title }}</strong><small>{{ item.description }}</small></button><p v-if="!model.items.length" class="settings-note">{{ model.empty }}</p>
  </template>
</template>
