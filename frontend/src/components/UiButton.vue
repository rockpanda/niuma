<script setup lang="ts">
withDefaults(defineProps<{ variant?: 'primary' | 'secondary' | 'danger'; type?: 'button' | 'submit'; disabled?: boolean; loading?: boolean }>(), {
  variant: 'secondary', type: 'button',
})
</script>

<template>
  <button :type="type" class="ui-button" :class="'ui-button--' + variant" :disabled="disabled || loading" :aria-busy="loading || undefined">
    <slot />
  </button>
</template>
