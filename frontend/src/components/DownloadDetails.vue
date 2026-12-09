<script setup lang="ts">
import { computed } from 'vue'
import {
  remainingSeconds,
  speedWindowMs,
  type SpeedSample
} from '../downloadTools'
import {
  formatBytes,
  progressState,
  taskSizeText,
  taskStatusLabel
} from '../presentation'
import type { Task } from '../taskStore'
import TaskProgress from './TaskProgress.vue'

const props = defineProps<{ task: Task; samples: SpeedSample[]; now: number }>()
const speed = computed(() =>
  props.task.status === 'active' ? props.task.downloadBps : 0
)
const percent = computed(() => progressState(props.task).percent)
const eta = computed(() => {
  const seconds = remainingSeconds(props.task)
  if (seconds === null) return ''
  if (seconds >= 3600)
    return `${Math.floor(seconds / 3600)} 小时 ${Math.floor((seconds % 3600) / 60)} 分钟`
  if (seconds >= 60)
    return `${Math.floor(seconds / 60)} 分钟 ${seconds % 60} 秒`
  return `${seconds} 秒`
})

const chartWidth = 480
const chartHeight = 100
const ceiling = computed(() =>
  Math.max(1024, ...props.samples.map(({ speed }) => speed))
)
const points = computed(() =>
  props.samples.map((sample) => {
    const x =
      chartWidth *
      Math.max(0, Math.min(1, 1 - (props.now - sample.time) / speedWindowMs))
    const y = chartHeight * (1 - sample.speed / ceiling.value)
    return { x, y }
  })
)
const line = computed(() =>
  points.value.map(({ x, y }) => `${x},${y}`).join(' ')
)
const latest = computed(() => points.value.at(-1))
</script>

<template>
  <div class="detail-title">
    <h3>{{ task.name }}</h3>
    <span :class="['badge', task.status]">{{ taskStatusLabel(task) }}</span>
  </div>
  <TaskProgress
    :name="task.name"
    :status="task.status"
    :total="task.total"
    :completed="task.completed"
  />
  <dl class="download-metrics">
    <div>
      <dt>下载进度</dt>
      <dd>
        {{ taskSizeText(task) }}
        <span v-if="percent !== null">· {{ percent }}%</span>
      </dd>
    </div>
    <div>
      <dt>当前速度</dt>
      <dd>{{ formatBytes(speed) }}/s</dd>
    </div>
    <div v-if="eta">
      <dt>预计剩余</dt>
      <dd>{{ eta }}</dd>
    </div>
    <div class="metric-path">
      <dt>保存目录</dt>
      <dd>{{ task.output }}</dd>
    </div>
  </dl>
  <p v-if="task.error" class="task-error">{{ task.error }}</p>
  <figure class="speed-chart">
    <figcaption>下载速度 · 最近 60 秒</figcaption>
    <template v-if="latest">
      <div class="chart-scale">{{ formatBytes(ceiling) }}/s</div>
      <svg
        viewBox="-3 -3 486 106"
        preserveAspectRatio="none"
        role="img"
        aria-label="最近 60 秒的下载速度曲线"
      >
        <path class="chart-grid" d="M0 0H480 M0 50H480 M0 100H480" />
        <polyline :points="line" />
        <circle :cx="latest.x" :cy="latest.y" r="2.5" />
      </svg>
      <div class="chart-scale">0 B/s</div>
      <div class="chart-time"><span>60 秒前</span><span>现在</span></div>
    </template>
    <p v-else>最近 60 秒暂无速度记录。</p>
  </figure>
</template>

<style scoped>
.detail-title {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.detail-title h3 {
  margin: 0;
  font-size: 15px;
  overflow-wrap: anywhere;
}
.detail-title .badge {
  flex-shrink: 0;
}
.download-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(115px, 1fr));
  gap: 13px;
  margin: 17px 0 0;
}
.download-metrics dt {
  color: #5f747b;
  font-size: 11px;
  margin-bottom: 4px;
}
.download-metrics dd {
  margin: 0;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.metric-path {
  grid-column: 1 / -1;
}
.speed-chart {
  margin: 19px 0 0;
  padding: 14px;
  border: 1px solid #dce5d8;
  border-radius: 10px;
  background: #f4f7ee;
}
.speed-chart figcaption {
  margin-bottom: 10px;
  font-size: 12px;
  font-weight: 600;
}
.chart-scale,
.chart-time {
  display: flex;
  justify-content: space-between;
  font-size: 10px;
  color: #5f747b;
}
.speed-chart svg {
  display: block;
  width: 100%;
  height: 100px;
  margin: 4px 0;
}
.chart-grid {
  stroke: #d9e2d7;
  stroke-width: 1;
}
.speed-chart polyline {
  fill: none;
  stroke: var(--progress-active, #34786e);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.speed-chart circle {
  fill: var(--progress-active, #34786e);
}
.speed-chart p {
  margin: 0;
  color: #5f747b;
  font-size: 11px;
}
</style>
