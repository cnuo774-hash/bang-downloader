<script setup lang="ts">
import { computed } from 'vue'
import { progressState } from '../presentation'

const props = defineProps<{
  name: string
  status: string
  total: number
  completed: number
  compactComplete?: boolean
}>()
const view = computed(() => progressState(props))
const valueText = computed(() => {
  if (!view.value.unknown) return undefined
  if (props.status === 'active') return '正在下载，文件大小未知'
  if (props.status === 'paused') return '已暂停，文件大小未知'
  return '文件大小尚未获取'
})
</script>

<template>
  <div
    :class="[
      'task-progress',
      status,
      {
        unknown: view.unknown,
        indeterminate: view.indeterminate,
        'compact-complete': compactComplete
      }
    ]"
    role="progressbar"
    :aria-label="`${name} 下载进度${view.indeterminate ? '，文件大小未知' : ''}`"
    :aria-valuenow="view.percent ?? undefined"
    :aria-valuetext="valueText"
    :aria-valuemin="0"
    :aria-valuemax="100"
  >
    <span
      class="progress-fill"
      :style="view.unknown ? undefined : { transform: `scaleX(${view.ratio})` }"
    ></span>
  </div>
</template>

<style scoped>
.task-progress {
  height: 4px;
  margin: 12px 0 9px;
  background: var(--progress-track, #e5eade);
  border-radius: 10px;
  overflow: hidden;
}
.progress-fill {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  transform-origin: left center;
  background: var(--progress-active, #34786e);
  transition: transform 0.35s linear;
}
.complete .progress-fill {
  background: var(--progress-complete, #9fbcb3);
}
.complete.compact-complete {
  height: 2px;
  margin-top: 13px;
  margin-bottom: 10px;
}
.paused .progress-fill {
  background: #d3bd83;
}
.error .progress-fill {
  background: #ce8c95;
}
.unknown .progress-fill {
  width: 0;
}
.indeterminate .progress-fill {
  width: 30%;
  transform: translateX(115%);
  animation: progress-drift 1.6s ease-in-out infinite;
}
.unknown.paused .progress-fill {
  width: 30%;
  transform: translateX(115%);
}
@keyframes progress-drift {
  from {
    transform: translateX(-105%);
  }
  to {
    transform: translateX(440%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .progress-fill {
    transition: none;
    animation: none;
  }
}
</style>
