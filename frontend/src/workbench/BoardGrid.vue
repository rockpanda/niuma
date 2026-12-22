<script setup lang="ts">
import BoardIcon from './BoardIcon.vue'
import BoardTaskCard from './BoardTaskCard.vue'
import type { BoardModel } from './board-types'
defineProps<BoardModel>()
</script>

<template>
  <section v-for="lane in lanes" :key="lane.id" class="tool-tile board-column" :class="{ 'board-column-current': activeLane === lane.id }" :data-board-stage="lane.id">
    <header class="board-lane-head" :data-stage-tone="lane.id"><h3><BoardIcon :name="lane.glyph" /><span>{{ lane.label }}</span></h3><small>{{ lane.cards.length }}</small></header>
    <form class="board-quick" :data-board-add="lane.id">
      <input name="title" required maxlength="120" :aria-label="'在' + lane.label + '列新建任务'" placeholder="快速新建任务">
      <button class="icon-btn" type="submit" :aria-label="'在' + lane.label + '列新建任务'"><BoardIcon name="plus" /></button>
    </form>
    <BoardTaskCard v-for="card in lane.cards" :key="card.id" :card="card" :lane="lane.id" :lane-label="lane.label" :glyph="lane.glyph" :stages="lanes" />
    <p v-if="!lane.cards.length" class="tool-empty board-lane-empty">暂无任务</p>
  </section>
</template>
