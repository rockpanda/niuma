<script setup lang="ts">
import BoardIcon from './BoardIcon.vue'
import type { BoardGlyph, BoardModel, BoardStage, BoardCardModel } from './board-types'
defineProps<{ card: BoardCardModel; lane: BoardStage; laneLabel: string; glyph: BoardGlyph; stages: BoardModel['lanes'] }>()
</script>

<template>
  <article class="board-card board-task-card" draggable="true" :data-board-task="card.id">
    <div class="board-card-head">
      <button type="button" class="tile-open board-task-title" :data-task="card.id" :title="card.title" :aria-label="card.title">
        <strong><span v-if="card.number" class="task-number">#{{ card.number }} </span><span v-if="card.followUp" class="board-follow-up" aria-hidden="true">跟进</span>{{ card.shortTitle }}</strong>
      </button>
      <span class="board-stage-pill" :data-stage-tone="lane" :title="'更改状态： ' + laneLabel">
        <select :aria-label="card.title + '的状态'" :data-task-stage="card.id" :data-control-icon="glyph" :value="lane">
          <option v-for="stage in stages" :key="stage.id" :value="stage.id">{{ stage.label }}</option>
        </select>
      </span>
    </div>
    <div v-if="card.project || card.list || card.due" class="board-task-footer">
      <div class="board-task-meta">
        <span v-if="card.project" class="board-meta-label board-meta-project" :title="'项目：' + card.project"><BoardIcon name="layers" /><span>{{ card.project }}</span></span>
        <span v-if="card.list" class="board-meta-label board-meta-list" :title="'清单：' + card.list"><i aria-hidden="true" :style="{ '--tone': card.listColor }"></i><span>{{ card.list }}</span></span>
      </div>
      <time v-if="card.due" class="board-meta-date" :class="{ 'is-overdue': card.overdue }" :datetime="card.due" :title="card.dueTitle"><BoardIcon name="calendar" /> {{ card.dueLabel }}</time>
    </div>
  </article>
</template>
