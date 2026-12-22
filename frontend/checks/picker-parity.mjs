// Evaluated inside the browser snapshot. The bridge recreates the trigger on
// each render, so compare its backing control instead of its mount counter.
export const pickerId = `(/^native-picker-[0-9]+-value$/.test(e.id)
  ? 'picker:'+e.closest('[data-vue-native-picker]').querySelector('.ui-control-native').id
  : e.getAttribute('id'))`
