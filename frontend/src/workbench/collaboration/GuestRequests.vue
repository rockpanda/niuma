<script setup lang="ts">
import type { GuestRequest } from './entry'
defineProps<{
  requests: GuestRequest[]
  submit: (id: string, text: string, button: HTMLButtonElement) => void
}>()
function onSubmit(event: SubmitEvent, id: string, submit: (id: string, text: string, button: HTMLButtonElement) => void) {
  if (!(event.currentTarget instanceof HTMLFormElement) || !(event.submitter instanceof HTMLButtonElement)) return
  const text = new FormData(event.currentTarget).get('text')
  if (typeof text === 'string' && !event.submitter.disabled) submit(id, text, event.submitter)
}
</script>

<template>
  <section v-for="request in requests" :key="request.id" class="tool-tile">
    <h3>{{ request.title }}</h3>
    <p class="collab-message">{{ request.detail }}</p>
    <template v-if="request.reply">
      <p class="tool-empty">已提交结果</p>
      <p class="collab-message">{{ request.reply.text }}</p>
    </template>
    <form v-else class="collab-form" @submit.prevent="onSubmit($event, request.id, submit)">
      <label class="field"><span>你的验证结果</span><textarea name="text" rows="5" required maxlength="1600"></textarea></label>
      <button class="primary">提交结果</button>
    </form>
  </section>
</template>
