<script setup lang="ts">
import type {PlanningModel} from './model'
import Icon from './Icon.vue'
import SmallTask from './SmallTask.vue'
import Shell from './Shell.vue'
import WeekTask from './WeekTask.vue'
defineProps<{ model:PlanningModel }>()
const hourLabel=(hour:number)=>String(hour).padStart(2,'0')+':00'
</script>

<template>
  <Shell :week="model.kind==='week'">
    <header class="page-heading">
      <div class="page-heading-identity">
        <span class="visual-mark visual-mark-module" :data-visual-tone="model.tone" aria-hidden="true"><Icon :name="model.glyph"/></span>
        <div class="page-heading-copy"><h1>{{ model.title }}</h1><p>{{ model.summary }}</p></div>
      </div>
      <div v-if="model.kind!=='matrix'" class="page-heading-actions">
        <div v-if="model.kind==='week'" class="control-segment week-pager" role="group" aria-label="切换周次">
          <button id="week-prev" type="button" class="icon-btn" aria-label="上周" title="上周"><Icon name="left"/></button>
          <button id="week-current" type="button">本周</button>
          <button id="week-next" type="button" class="icon-btn" aria-label="下周" title="下周"><Icon name="right"/></button>
        </div>
        <button v-else-if="model.kind==='filters'" id="new-custom-filter" class="primary tool-button"><Icon name="plus"/>新建筛选器</button>
        <div v-else class="control-segment planner-nav" role="group" aria-label="切换日期">
          <button id="planner-prev" class="secondary tool-button">上一{{ model.kind==='month'?'月':'天' }}</button>
          <button id="planner-today" class="secondary tool-button">今天</button>
          <button id="planner-next" class="secondary tool-button">下一{{ model.kind==='month'?'月':'天' }}</button>
          <input id="planner-date" type="date" aria-label="跳转日期" data-picker-align="end" required :min="model.bounds[0]" :max="model.bounds[1]" :value="model.day">
        </div>
      </div>
    </header>

    <template v-if="model.kind==='month'||model.kind==='timeline'">
      <div class="planner-controls">
        <div class="control-segment planner-tabs" role="group" aria-label="切换日历视图">
          <button class="secondary" data-view="month" :aria-pressed="model.kind==='month'">月视图</button>
          <button class="secondary" data-view="timeline" :aria-pressed="model.kind==='timeline'">时间轴</button>
        </div>
        <label class="tool-control">筛选器 <select id="planner-filter" :value="model.filter"><option v-for="option in model.filters" :key="option.id" :value="option.id">{{ option.label }}</option></select></label>
      </div>
      <div v-if="model.kind==='month'" class="month-frame"><div class="month-grid">
        <div v-for="weekday in '一二三四五六日'" :key="weekday" class="month-weekday">周{{ weekday }}</div>
        <div v-for="(row,index) in model.days" :key="index" class="month-cell" :class="{'month-out':!row.inMonth,'month-selected':row.day===model.day,'month-today':row.today}">
          <template v-if="row.day">
            <button class="month-day" :data-planner-day="row.day" :aria-pressed="row.day===model.day" :aria-label="row.label"><span>{{ Number(row.day.slice(8)) }}</span><small>{{ row.tasks.length||'' }}</small></button>
            <div class="month-items">
              <button v-for="task in row.tasks.slice(0,3)" :key="task.id" class="month-task" :class="{'tile-done':task.done}" :data-task="task.id" :style="{'--tone':task.tone}" :title="task.title+' · '+task.scheduleLabel"><i></i><strong>{{ task.title }}</strong></button>
              <button v-if="row.tasks.length>3" class="month-more" :data-planner-day="row.day">另有 {{ row.tasks.length-3 }} 项</button>
            </div>
          </template>
        </div>
      </div></div>
      <template v-else>
        <section class="tool-tile all-day"><h3>全天</h3><SmallTask v-for="task in model.allDay" :key="task.id" :task="task"/><p v-if="!model.allDay.length" class="tool-empty">暂无全天任务</p></section>
        <div class="timeline-scroll"><div class="timeline-grid" :style="{'--timeline-width':Math.max(330,110*model.laneCount+58)+'px'}">
          <div v-for="(_,hour) in 24" :key="hour" class="timeline-hour" :style="{'--offset':(hour/24*100)+'%'}"><button class="timeline-slot" :data-planner-hour="hour" :aria-label="'在 '+hourLabel(hour)+' 新建任务'">{{ hourLabel(hour) }}</button></div>
          <div class="timeline-events">
            <button v-for="event in model.events" :key="event.task.id" class="timeline-event" :class="{'tile-done':event.task.done}" :data-task="event.task.id" :title="event.task.title+' · '+event.label"
              :style="{'--top':(event.start/1440*100)+'%','--length':((event.end-event.start)/1440*100)+'%','--lane':(event.lane/model.laneCount*100)+'%','--lane-width':(100/model.laneCount)+'%','--tone':event.task.tone}">
              <strong>{{ event.task.title }}</strong><small>{{ event.label }}</small>
            </button>
          </div>
        </div></div>
      </template>
      <section class="tool-tile planner-agenda">
        <header class="tool-head"><div><h2>{{ model.dayLabel }}</h2><p>{{ model.tasks.length }} 项任务</p></div><button class="secondary" :data-add-day="model.day">＋ 新建任务</button></header>
        <div v-for="task in model.tasks" :key="task.id" class="agenda-row"><span class="agenda-time">{{ task.scheduleLabel }}</span><SmallTask :task="task"/></div>
        <p v-if="!model.tasks.length" class="tool-empty">这个日期没有符合筛选的任务。</p>
      </section>
    </template>

    <template v-else-if="model.kind==='week'">
      <div class="week-dates" role="group" aria-label="一周日期">
        <button v-for="row in model.days" :key="row.day" type="button" class="week-date" :data-week-day="row.day" :aria-label="row.label" :aria-current="row.today?'date':undefined" :aria-pressed="row.day===model.day">
          <span class="week-weekday">{{ row.weekday }}</span><time :datetime="row.day">{{ row.day.slice(8) }}</time><span class="week-date-count">{{ row.count ? row.count+' 项' : '' }}</span>
        </button>
      </div>
      <section class="week-agenda" aria-labelledby="week-agenda-title">
        <header class="week-agenda-head"><div><h2 id="week-agenda-title">{{ model.dayLabel }}<span v-if="model.today" class="week-today">今天</span></h2><p v-if="model.tasks.length">{{ model.tasks.length }} 项任务 · {{ model.done }} 项已完成</p></div>
          <button type="button" class="primary" :data-add-day="model.day"><Icon name="plus"/>新建任务</button>
        </header>
        <div v-if="model.tasks.length" class="task-group"><WeekTask v-for="task in model.tasks" :key="task.id" :task="task"/></div>
        <div v-else class="week-empty"><span aria-hidden="true"><Icon name="calendar"/></span><p>当天暂无任务</p></div>
      </section>
    </template>

    <template v-else-if="model.kind==='filters'">
      <div class="planner-controls">
        <label class="tool-control">任务范围 <select id="custom-filter-select" :value="model.filter"><option v-for="option in model.filters" :key="option.id" :value="option.id">{{ option.label }}</option></select></label>
        <button v-if="model.editable" class="secondary" id="edit-custom-filter">编辑规则</button>
        <span class="filter-result-count">{{ model.tasks.length }} 项任务</span>
      </div>
      <div class="task-group"><WeekTask v-for="task in model.tasks" :key="task.id" :task="task"/><p v-if="!model.tasks.length" class="empty">没有符合条件的任务。</p></div>
    </template>

    <div v-else class="matrix-grid">
      <section v-for="group in model.groups" :key="group.id" class="tool-tile matrix-tile" :style="{'--matrix':'var(--'+group.color+')'}" :aria-labelledby="group.id">
        <header class="matrix-tile-head"><span class="matrix-index" aria-hidden="true"><Icon :name="group.glyph"/></span><div><h3 :id="group.id">{{ group.label }}</h3><p>{{ group.detail }}</p></div><span class="matrix-count">{{ group.tasks.length }} 项</span></header>
        <div v-if="group.tasks.length" class="matrix-items" :tabindex="group.tasks.length>5?0:undefined" :role="group.tasks.length>5?'region':undefined" :aria-labelledby="group.tasks.length>5?group.id:undefined">
          <article v-for="task in group.tasks" :key="task.id" class="board-card"><SmallTask :task="task"/></article>
        </div>
        <p v-else class="matrix-empty">暂无任务</p>
      </section>
    </div>
  </Shell>
</template>
