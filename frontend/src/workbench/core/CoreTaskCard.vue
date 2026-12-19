<script setup lang="ts">
import Icon from './CoreIcon.vue'
import type { TaskCard } from './types'
defineProps<{ row: TaskCard }>()
</script>
<template>
  <article class="task" :class="{ done: row.done && !row.closed }">
    <button class="check" :class="row.color" :disabled="row.closed" :data-check="row.id" :aria-pressed="row.done" :aria-label="(row.done ? '重新打开 ' : '完成 ') + row.title"><span><Icon v-if="row.done" name="check" /></span></button>
    <button class="task-open" :data-task="row.id">
      <span class="task-title">{{ row.title }}</span><span class="task-meta">
        <span v-if="row.closed" class="tag">已关闭</span>
        <span v-else-if="row.schedule" class="task-date" :class="{ late: row.schedule.late }"><Icon name="calendar" /><span>{{ row.schedule.label }} <template v-for="(time, idx) in row.schedule.times" :key="time.value + idx"><template v-if="idx"> 至 </template><time :datetime="time.value">{{ time.label }}</time></template></span></span>
        <span class="task-list-label"><i :style="{ '--tone': row.listColor }"></i>{{ row.list }}</span>
        <span v-if="row.color" class="task-priority" :style="{ '--tone': 'var(--' + row.color + ')' }"><Icon name="flag" />{{ row.priority }}</span>
        <span v-for="(badge, idx) in row.badges" :key="idx" class="tag" :class="{ 'task-chip': badge.chip }" :title="badge.title"><Icon v-if="badge.icon" :name="badge.icon" />{{ badge.text }}</span>
        <span v-for="(tag, idx) in row.tags" :key="idx" class="tag">{{ tag }}</span>
      </span>
    </button>
  </article>
</template>
