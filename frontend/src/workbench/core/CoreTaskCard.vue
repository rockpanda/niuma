<script setup lang="ts">
import Icon from './CoreIcon.vue'
import StatusBadge from '../../components/StatusBadge.vue'
import type { TaskCard } from './types'
defineProps<{ row: TaskCard }>()
</script>
<template>
  <article class="task" :class="{ done: row.done && !row.closed }">
    <button type="button" class="check" :class="row.color" :disabled="row.closed" :data-check="row.id" :aria-pressed="row.done" :aria-label="(row.done ? '重新打开 ' : '完成 ') + row.title"><span><Icon v-if="row.done" name="check" /></span></button>
    <button type="button" class="task-open" :data-task="row.id">
      <span class="task-title"><span v-if="row.number" class="task-number">#{{ row.number }}</span><strong>{{ row.title }}</strong></span><span class="task-meta">
        <StatusBadge :status="row.status ?? (row.closed ? 'closed' : row.done ? 'done' : 'todo')"/>
        <span v-if="row.schedule && !row.closed" class="task-date" :class="{ late: row.schedule.late }"><Icon name="calendar" /><span>{{ row.schedule.label }} <template v-for="(time, idx) in row.schedule.times" :key="time.value + idx"><template v-if="idx"> 至 </template><time :datetime="time.value">{{ time.label }}</time></template></span></span>
        <span class="task-list-label"><i :style="{ '--tone': row.listColor }"></i>{{ row.list }}</span>
        <span v-if="row.color" class="task-priority" :style="{ '--tone': 'var(--' + row.color + ')' }"><Icon name="flag" />{{ row.priority }}</span>
        <span v-for="(badge, idx) in row.badges" :key="idx" class="tag" :class="{ 'task-chip': badge.chip }" :title="badge.title"><Icon v-if="badge.icon" :name="badge.icon" />{{ badge.text }}</span>
        <span v-for="(tag, idx) in row.tags" :key="idx" class="tag">{{ tag }}</span>
      </span>
    </button>
  </article>
</template>
