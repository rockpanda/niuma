<script setup lang="ts">
import { computed } from 'vue'
import type { Task, TaskStep } from '../api/types'

const props = defineProps<{ task: Task; disabled?: boolean }>()
const emit = defineEmits<{ toggle: [stepId: string, done: boolean] }>()
const steps = computed(() => props.task.steps ?? [])
const completeCount = computed(() => steps.value.filter(step => step.done).length)
function toggle(event: Event, step: TaskStep) {
  const input = event.currentTarget as HTMLInputElement
  const done = input.checked
  input.checked = step.done
  emit('toggle', step.id, done)
}
</script>

<template>
  <details v-if="steps.length" class="checklist">
    <summary>子任务 <small>{{ completeCount }}/{{ steps.length }}</small></summary>
    <ul>
      <li v-for="step in steps" :key="step.id">
        <label>
          <input type="checkbox" :checked="step.done" :disabled="disabled || task.status === 'done' || task.status === 'closed'"
            @change="toggle($event, step)">
          <span :class="{ complete: step.done }">{{ step.title }}</span>
        </label>
      </li>
    </ul>
  </details>
</template>

<style scoped>
.checklist { margin-top: .6rem; }
summary { cursor: pointer; display: list-item; width: fit-content; }
summary small { margin-inline-start: .4rem; }
ul { list-style: none; margin: .3rem 0 0; padding: 0; }
label { display: flex; align-items: flex-start; gap: .5rem; padding: .2rem 0; }
input { flex-shrink: 0; margin: .25em 0 0; }
span { overflow-wrap: anywhere; }
.complete { text-decoration: line-through; opacity: .75; }
</style>
