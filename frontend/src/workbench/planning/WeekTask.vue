<script setup lang="ts">
import type {WeekTask} from './model'
import Icon from './Icon.vue'
defineProps<{task:WeekTask}>()
</script>
<template>
  <article class="task" :class="{done:task.done}">
    <button class="check" :class="task.priorityColor" :data-check="task.id" :aria-pressed="task.done" :aria-label="(task.done?'重新打开 ':'完成 ')+task.title"><span><Icon v-if="task.done" name="check"/></span></button>
    <button class="task-open" :data-task="task.id">
      <span class="task-title">{{ task.title }}</span><span class="task-meta">
        <span v-if="task.schedule.length" class="task-date" :class="{late:task.late}"><Icon name="calendar"/><span>{{ task.schedulePrefix }} <template v-for="(date,index) in task.schedule" :key="date.datetime+'-'+index"><template v-if="index"> 至 </template><time :datetime="date.datetime">{{ date.label }}</time></template></span></span>
        <span class="task-list-label"><i :style="{'--tone':task.tone}"></i>{{ task.list }}</span>
        <span v-if="task.priorityLabel" class="task-priority" :style="{'--tone':'var(--'+task.priorityColor+')'}"><Icon name="flag"/>{{ task.priorityLabel }}</span>
        <span v-if="task.repeated" class="tag task-chip" :title="task.repeated"><Icon name="repeat"/></span>
        <span v-if="task.reminded" class="tag task-chip" title="任务或子任务提醒"><Icon name="bell"/></span>
        <span v-if="task.statusLabel" class="tag">{{ task.statusLabel }}</span>
        <span v-if="task.checklistLabel" class="tag" title="子任务">{{ task.checklistLabel }}</span>
        <span v-if="task.attachmentCount" class="tag">附件 {{ task.attachmentCount }}</span>
        <span v-for="(tag,index) in task.tags" :key="index" class="tag">{{ tag }}</span>
      </span>
    </button>
  </article>
</template>
