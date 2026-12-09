<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  watch
} from 'vue'
import {
  backend,
  type Appearance,
  type PublicConfig,
  type Task,
  type TaskEvent
} from './api'
import { TaskStore } from './taskStore'
import AppIcon from './components/AppIcon.vue'
import TaskProgress from './components/TaskProgress.vue'
import DownloadDetails from './components/DownloadDetails.vue'
import {
  addBatch,
  batchLineLimit,
  downloadError,
  speedWindowMs,
  type BatchResult,
  type SpeedSample
} from './downloadTools'
import {
  formatBytes as bytes,
  isPayloadComplete,
  progressState,
  taskSizeText,
  taskStatusLabel
} from './presentation'
import kisakiBackground from './assets/kisaki/kisaki-background.jpg'
import kisakiAvatar from './assets/kisaki/kisaki-avatar.png'
import appIcon from './assets/app-icon.svg'

const store = reactive(new TaskStore())
const tasks = computed(() => store.tasks)
const config = ref<PublicConfig>({
  output: '',
  maxDownload: '',
  engineVersion: '1.37.0',
  appearance: 'kisaki'
})
const themed = computed(() => config.value.appearance === 'kisaki')
const savingAppearance = ref(false)
const activeView = ref<'tasks' | 'settings'>('tasks')
const filter = ref<'all' | 'active' | 'complete'>('all')
const showAdd = ref(false)
const detailId = ref<string>()
const detailTask = computed(() =>
  tasks.value.find((task) => task.id === detailId.value)
)
const speedSamples = new Map<string, SpeedSample[]>()
const sampleTime = ref(performance.now())
const addMode = ref<'single' | 'batch'>('single')
const source = ref('')
const mirrors = ref('')
const showMirrors = ref(false)
const batchInput = ref('')
const batchResults = ref<BatchResult[]>()
const submitError = ref('')
const activeInput = computed(() =>
  addMode.value === 'batch' ? batchInput.value : source.value
)
const batchSummary = computed(() => {
  const results = batchResults.value ?? []
  const added = results.filter((row) => row.outcome === 'added').length
  const skipped = results.filter((row) => row.outcome === 'skipped').length
  return `已入队 ${added} 项，跳过 ${skipped} 行，失败 ${results.length - added - skipped} 项`
})
const output = ref('')
const busy = ref(false)
const notice = ref('')
const noticeKind = ref<'success' | 'error'>('success')
const connection = ref<'connecting' | 'ready' | 'error'>('connecting')
const dialog = ref<HTMLElement>()
const detailDialog = ref<HTMLElement>()
const newTaskButton = ref<HTMLButtonElement>()
const sourceInput = ref<HTMLTextAreaElement>()
const batchInputElement = ref<HTMLTextAreaElement>()
const doneButton = ref<HTMLButtonElement>()
let previousFocus: HTMLElement | null = null
let previousDetailId: string | undefined

const modalOpen = computed(() => showAdd.value || !!detailTask.value)
watch(modalOpen, async (open) => {
  await nextTick()
  if (!open) {
    const detailButton = previousDetailId
      ? document.querySelector<HTMLButtonElement>(
          `[data-detail-task="${CSS.escape(previousDetailId)}"]`
        )
      : null
    const addButton =
      !previousDetailId && previousFocus?.isConnected
        ? previousFocus
        : newTaskButton.value
    const focusTarget = detailButton ?? addButton
    focusTarget?.focus()
  } else if (showAdd.value) {
    sourceInput.value?.focus()
  } else {
    detailDialog.value?.querySelector('button')?.focus()
  }
})

function openAdd(event: MouseEvent) {
  previousDetailId = undefined
  if (event.currentTarget instanceof HTMLElement)
    previousFocus = event.currentTarget
  addMode.value = 'single'
  submitError.value = ''
  if (batchResults.value) {
    batchResults.value = undefined
    batchInput.value = ''
  }
  showAdd.value = true
}

function openDetails(task: Task) {
  previousDetailId = task.id
  detailId.value = task.id
}

function closeDialog() {
  if (busy.value) return
  showAdd.value = false
  detailId.value = undefined
}

async function changeAddMode(mode: 'single' | 'batch') {
  addMode.value = mode
  submitError.value = ''
  await nextTick()
  if (mode === 'batch') batchInputElement.value?.focus()
  else sourceInput.value?.focus()
}

function trapDialogKeys(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    closeDialog()
    return
  }
  if (event.key !== 'Tab') return
  const controls = (
    showAdd.value ? dialog.value : detailDialog.value
  )?.querySelectorAll<HTMLElement>(
    'button:not(:disabled), input:not(:disabled), textarea:not(:disabled)'
  )
  if (!controls?.length) return
  // WebKit may skip buttons with the OS default keyboard navigation setting.
  // Move explicitly so every dialog control is reachable on all platforms.
  event.preventDefault()
  const index = Array.from(controls).findIndex(
    (control) => control === document.activeElement
  )
  const next =
    index < 0
      ? event.shiftKey
        ? controls.length - 1
        : 0
      : (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length
  controls[next].focus()
}
const taskTotal = computed(() => store.total)
const loadedOffset = computed(() => store.tasks.length)
const loadingMore = ref(false)
let unsubscribe: undefined | (() => void)
let noticeTimer: ReturnType<typeof setTimeout> | undefined
let disposed = false
let sampleTimer: ReturnType<typeof setInterval> | undefined
const pageSize = 100

const visibleTasks = computed(() =>
  tasks.value.filter((task) => {
    if (filter.value === 'active')
      return ['active', 'waiting', 'paused'].includes(task.status)
    if (filter.value === 'complete') return isPayloadComplete(task)
    return true
  })
)
const activeCount = computed(() => store.stats.active)
const completeCount = computed(() => store.stats.complete)
const totalSpeed = computed(() => store.stats.downloadBps)
const canLoadMore = computed(() => loadedOffset.value < taskTotal.value)

onMounted(async () => {
  try {
    unsubscribe = backend.onTask(upsert)
    config.value = await backend.config()
    output.value = config.value.output
    await reload()
    if (disposed) return
    connection.value = 'ready'
    sampleSpeeds()
    sampleTimer = setInterval(sampleSpeeds, 1000)
  } catch (error) {
    connection.value = 'error'
    showError(error)
  }
})

onUnmounted(() => {
  disposed = true
  unsubscribe?.()
  clearTimeout(noticeTimer)
  clearInterval(sampleTimer)
})

function sampleSpeeds() {
  const now = performance.now()
  const loaded = new Set(tasks.value.map((task) => task.id))
  for (const id of speedSamples.keys()) {
    if (!loaded.has(id)) speedSamples.delete(id)
  }
  for (const task of tasks.value) {
    const samples = speedSamples.get(task.id) ?? []
    while (samples.length && samples[0].time < now - speedWindowMs)
      samples.shift()
    if (task.status === 'active' || samples.at(-1)?.speed) {
      const speed =
        task.status === 'active' && Number.isFinite(task.downloadBps)
          ? Math.max(0, task.downloadBps)
          : 0
      samples.push({ time: now, speed })
    }
    if (samples.length) speedSamples.set(task.id, samples)
    else speedSamples.delete(task.id)
  }
  sampleTime.value = now
}

function upsert(event: TaskEvent) {
  if (!disposed) store.apply(event)
}

async function reload() {
  for (let attempt = 0; attempt < 3; attempt++) {
    const page = await backend.list(0, pageSize)
    if (disposed || store.page(page)) return
  }
  throw new Error('任务列表正在变化，请稍后重试')
}

async function loadMore() {
  if (!canLoadMore.value || loadingMore.value) return
  loadingMore.value = true
  try {
    const page = await backend.list(loadedOffset.value, pageSize)
    if (!disposed && !store.page(page, true)) await reload()
  } catch (error) {
    showError(error)
  } finally {
    loadingMore.value = false
  }
}

async function submit() {
  if (
    busy.value ||
    batchResults.value ||
    !activeInput.value.trim() ||
    !output.value.trim()
  )
    return
  busy.value = true
  submitError.value = ''
  const target = output.value
  try {
    if (addMode.value === 'batch') {
      batchResults.value = await addBatch(batchInput.value, (link) =>
        backend.add(link, target)
      )
    } else {
      const primary = source.value.trim()
      const sources = showMirrors.value
        ? [
            ...new Set([
              primary,
              ...mirrors.value
                .split(/\r\n|\n|\r/)
                .map((line) => line.trim())
                .filter(Boolean)
            ])
          ]
        : [primary]
      if (sources.length > 1) await backend.addWithSources(sources, target)
      else await backend.add(primary, target)
      source.value = ''
      mirrors.value = ''
      showMirrors.value = false
      showAdd.value = false
      flash('任务已加入下载队列')
    }
    filter.value = 'all'
    // The queue already accepted the submissions. Task events update the list
    // even if a fresh snapshot races with another event.
    try {
      await reload()
    } catch (error) {
      if (!store.initialized) showError(error)
    }
  } catch (error) {
    submitError.value = downloadError(error)
  } finally {
    busy.value = false
    if (batchResults.value) {
      await nextTick()
      doneButton.value?.focus()
    }
  }
}

async function pickTorrent() {
  try {
    const path = await backend.chooseTorrent()
    if (path) source.value = path
  } catch (error) {
    showError(error)
  }
}

async function pickOutput(target = output) {
  try {
    const path = await backend.chooseOutput()
    if (path) target.value = path
  } catch (error) {
    showError(error)
  }
}

async function pickSettingsOutput() {
  try {
    const path = await backend.chooseOutput()
    if (path) config.value.output = path
  } catch (error) {
    showError(error)
  }
}

async function openOutput() {
  try {
    await backend.openOutput()
  } catch (error) {
    showError(error)
  }
}

async function saveSettings() {
  busy.value = true
  try {
    await backend.saveSettings(config.value.output, config.value.maxDownload)
    const saved = await backend.config()
    config.value.output = saved.output
    config.value.maxDownload = saved.maxDownload
    output.value = config.value.output
    flash('设置已保存')
  } catch (error) {
    showError(error)
  } finally {
    busy.value = false
  }
}

async function changeAppearance(next: Appearance) {
  if (savingAppearance.value || config.value.appearance === next) return
  savingAppearance.value = true
  try {
    await backend.setAppearance(next)
    config.value.appearance = next
  } catch (error) {
    showError(error)
  } finally {
    savingAppearance.value = false
  }
}

async function taskAction(task: Task) {
  try {
    if (task.status === 'paused') await backend.resume(task.id)
    else await backend.pause(task.id)
  } catch (error) {
    showError(error)
  }
}

async function remove(task: Task) {
  try {
    await backend.remove(task.id)
    await reload()
  } catch (error) {
    showError(error)
  }
}

function flash(message: string, kind: 'success' | 'error' = 'success') {
  noticeKind.value = kind
  notice.value = message
  clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => {
    notice.value = ''
  }, 5000)
}

function showError(error: unknown) {
  flash(downloadError(error), 'error')
}
</script>

<template>
  <div class="shell" :data-appearance="config.appearance">
    <div
      v-if="themed && activeView === 'settings'"
      class="scene"
      aria-hidden="true"
    >
      <img :src="kisakiBackground" alt="" draggable="false" />
    </div>
    <aside class="sidebar" :inert="modalOpen">
      <div class="brand">
        <img
          v-if="themed"
          class="brand-mark"
          :src="appIcon"
          alt=""
          draggable="false"
        />
        <span v-else class="brand-mark plain-brand"
          ><AppIcon name="download" :size="21"
        /></span>
        <div>
          <strong>Bang<span>.</span></strong
          ><small v-if="themed">KISAKI EDITION</small>
        </div>
      </div>
      <p v-if="themed" class="nav-label">工作空间</p>
      <nav aria-label="主导航">
        <button
          :class="{ selected: activeView === 'tasks' }"
          :aria-current="activeView === 'tasks' ? 'page' : undefined"
          @click="activeView = 'tasks'"
        >
          <AppIcon name="download" /><span>下载任务</span
          ><span v-if="taskTotal" class="nav-count">{{ taskTotal }}</span>
        </button>
        <button
          :class="{ selected: activeView === 'settings' }"
          :aria-current="activeView === 'settings' ? 'page' : undefined"
          @click="activeView = 'settings'"
        >
          <AppIcon name="settings" /><span>偏好设置</span>
        </button>
      </nav>
      <div class="sidebar-bottom">
        <div v-if="themed" class="theme-note">
          <span class="theme-note-icon"
            ><AppIcon name="file" :size="18"
          /></span>
          <p>把喜欢的故事留在身边。<small>一页一章，安静抵达。</small></p>
          <span class="theme-star" aria-hidden="true">✦</span>
        </div>
        <div class="engine-card">
          <span :class="['online-dot', connection]"></span>
          <div>
            <strong>{{
              connection === 'ready'
                ? '引擎已连接'
                : connection === 'error'
                  ? '连接失败'
                  : '正在连接'
            }}</strong
            ><small>aria2 {{ config.engineVersion }}</small>
          </div>
          <span class="engine-local">LOCAL</span>
        </div>
        <p class="edition-label">Bang Downloader <span>2.0.1</span></p>
      </div>
    </aside>

    <main
      v-if="activeView === 'tasks'"
      class="downloads-view"
      :inert="modalOpen"
    >
      <header class="topbar">
        <div>
          <h1>我的下载<span class="heading-dot">.</span></h1>
        </div>
        <button
          ref="newTaskButton"
          class="primary"
          :disabled="connection !== 'ready'"
          @click="openAdd"
        >
          <AppIcon name="plus" :size="18" />新建任务
        </button>
      </header>
      <section v-if="themed" class="welcome" aria-label="月社妃主题欢迎区">
        <div class="welcome-art" aria-hidden="true">
          <img :src="kisakiBackground" alt="" draggable="false" />
        </div>
        <div class="welcome-copy">
          <h2>「呐，你什么时候喜欢上我的」</h2>
          <div class="welcome-dialogue">
            <p><em>-「从看到你的那个瞬间开始」</em></p>
            <p><em>-「从听到你声音的那个瞬间开始」</em></p>
            <p>
              <em>-「最初开始我就只有你哦 至少假如翻阅我最古老的记忆</em
              >——我在那时已经爱上了你」
            </p>
          </div>
        </div>
      </section>
      <section class="stats" aria-label="下载统计">
        <article>
          <span class="stat-icon pink"><AppIcon name="activity" /></span>
          <div>
            <small>当前速度</small
            ><strong>{{ bytes(totalSpeed) }}<em>/s</em></strong>
          </div>
        </article>
        <article>
          <span class="stat-icon blue"><AppIcon name="download" /></span>
          <div>
            <small>下载中</small
            ><strong>{{ activeCount }}<em>项任务</em></strong>
          </div>
        </article>
        <article>
          <span class="stat-icon yellow"><AppIcon name="check" /></span>
          <div>
            <small>已完成</small
            ><strong>{{ completeCount }}<em>项任务</em></strong>
          </div>
        </article>
      </section>
      <section class="task-panel" aria-label="下载任务列表">
        <div class="panel-head">
          <div class="tabs" aria-label="任务筛选">
            <button
              v-for="item in ['all', 'active', 'complete'] as const"
              :key="item"
              :class="{ active: filter === item }"
              :aria-pressed="filter === item"
              @click="filter = item"
            >
              {{
                item === 'all'
                  ? '全部任务'
                  : item === 'active'
                    ? '进行中'
                    : '已完成'
              }}<span v-if="item === 'all'" class="tab-count">{{
                taskTotal
              }}</span>
            </button>
          </div>
          <button class="ghost directory-button" @click="openOutput">
            <AppIcon name="folder" :size="16" />下载目录
          </button>
        </div>
        <div v-if="connection !== 'ready'" class="empty connection-empty">
          <AppIcon
            :name="connection === 'error' ? 'info' : 'activity'"
            :size="28"
          />
          <h3>
            {{
              connection === 'error'
                ? '暂时无法连接下载引擎'
                : '正在读取下载队列'
            }}
          </h3>
          <p>
            {{
              connection === 'error'
                ? '请重新打开应用，或查看缓存目录中的 bang.log。'
                : '稍等一下，马上就好。'
            }}
          </p>
        </div>
        <div v-else-if="!visibleTasks.length" class="empty">
          <img
            v-if="themed"
            :src="kisakiAvatar"
            alt="月社妃"
            class="empty-character"
            draggable="false"
          />
          <span v-else class="plain-empty-icon"
            ><AppIcon name="download" :size="28"
          /></span>
          <div>
            <h3>
              {{
                filter === 'all'
                  ? themed
                    ? '这里还很安静。'
                    : '暂无下载任务'
                  : filter === 'complete'
                    ? canLoadMore
                      ? '已加载列表中暂无已完成任务'
                      : '还没有已完成的任务'
                    : canLoadMore
                      ? '已加载列表中暂无进行中任务'
                      : '暂时没有进行中的任务'
              }}
            </h3>
            <p>
              {{
                taskTotal === 0
                  ? '添加磁力链接、HTTP(S) 地址或本地种子。'
                  : canLoadMore
                    ? '继续加载，查看其余任务。'
                    : '可在「全部任务」中查看其他记录。'
              }}
            </p>
            <button class="secondary" @click="openAdd">
              <AppIcon name="plus" :size="16" />添加任务</button
            ><button
              v-if="canLoadMore"
              class="load-more"
              :disabled="loadingMore"
              @click="loadMore"
            >
              加载更多任务
            </button>
          </div>
        </div>
        <DynamicScroller
          v-else
          class="task-list"
          :items="visibleTasks"
          :min-item-size="110"
          key-field="id"
          @scroll-end="loadMore"
        >
          <template #default="{ item, active }"
            ><DynamicScrollerItem
              :item="item"
              :active="active"
              :size-dependencies="[item.name, item.status, item.error]"
              ><article :class="['task-row', item.status]">
                <div :class="['file-icon', item.status]">
                  <AppIcon
                    :name="item.status === 'complete' ? 'check' : 'file'"
                  />
                </div>
                <div class="task-content">
                  <div class="task-title">
                    <strong :title="item.name">{{ item.name }}</strong
                    ><span :class="['badge', item.status]">{{
                      taskStatusLabel(item)
                    }}</span>
                  </div>
                  <TaskProgress
                    :key="item.id"
                    :name="item.name"
                    :status="item.status"
                    :total="item.total"
                    :completed="item.completed"
                    compact-complete
                  />
                  <div class="task-meta">
                    <span>{{ taskSizeText(item) }}</span>
                    <span
                      v-if="progressState(item).percent !== null"
                      class="task-percent"
                      >{{ progressState(item).percent }}%</span
                    ><span v-if="item.status === 'active'" class="task-speed"
                      >{{ bytes(item.downloadBps) }}/s</span
                    >
                  </div>
                  <p v-if="item.error" class="task-error">{{ item.error }}</p>
                </div>
                <div class="actions">
                  <button
                    type="button"
                    :data-detail-task="item.id"
                    :aria-label="`查看 ${item.name} 的下载详情`"
                    title="下载详情"
                    @click="openDetails(item)"
                  >
                    <AppIcon name="activity" :size="16" />
                  </button>
                  <button
                    v-if="
                      !['complete', 'error', 'removed'].includes(item.status)
                    "
                    :aria-label="
                      item.status === 'paused' ? '恢复任务' : '暂停任务'
                    "
                    :title="item.status === 'paused' ? '恢复任务' : '暂停任务'"
                    @click="taskAction(item)"
                  >
                    <AppIcon
                      :name="item.status === 'paused' ? 'play' : 'pause'"
                      :size="16"
                    /></button
                  ><button
                    aria-label="移除任务，保留文件"
                    title="移除记录，保留已下载文件"
                    class="remove-button"
                    @click="remove(item)"
                  >
                    <AppIcon name="close" :size="16" />
                  </button>
                </div></article></DynamicScrollerItem
          ></template>
          <template #after
            ><button
              v-if="canLoadMore"
              class="load-more"
              :disabled="loadingMore"
              @click="loadMore"
            >
              {{ loadingMore ? '正在加载…' : '加载更多任务'
              }}<AppIcon name="arrow" :size="14" /></button
          ></template>
        </DynamicScroller>
        <footer v-if="themed" class="panel-footer">
          <span><span class="footer-dot"></span>本地下载 · 文件由你保管</span
          ><span>按自己的节奏来。</span>
        </footer>
      </section>
    </main>

    <main v-else class="settings-view" :inert="modalOpen">
      <header class="topbar">
        <div>
          <p v-if="themed" class="eyebrow">A PLACE FOR YOUR STORIES</p>
          <h1>偏好设置<span class="heading-dot">.</span></h1>
        </div>
        <span v-if="themed" class="page-chip"
          ><span class="theme-star" aria-hidden="true">✦</span
          >你的收藏，你的节奏</span
        >
      </header>
      <section
        class="settings-card appearance-card"
        aria-labelledby="appearance-title"
      >
        <h2 id="appearance-title">外观</h2>
        <div
          class="tabs appearance-options"
          role="group"
          aria-labelledby="appearance-title"
          :aria-busy="savingAppearance"
        >
          <button
            type="button"
            :class="{ active: themed }"
            :aria-pressed="themed"
            :disabled="savingAppearance"
            @click="changeAppearance('kisaki')"
          >
            月社妃
          </button>
          <button
            type="button"
            :class="{ active: !themed }"
            :aria-pressed="!themed"
            :disabled="savingAppearance"
            @click="changeAppearance('simple')"
          >
            简洁
          </button>
        </div>
        <p role="status">
          {{
            savingAppearance
              ? '正在保存外观…'
              : themed
                ? '月社妃插画与对白'
                : '蓝灰配色与紧凑的任务列表'
          }}
        </p>
      </section>
      <section class="settings-card">
        <div class="settings-intro">
          <span class="settings-icon"
            ><AppIcon name="settings" :size="24"
          /></span>
          <div>
            <h2>{{ themed ? '为喜欢的故事，留一个位置' : '下载设置' }}</h2>
            <p v-if="themed">选好保存位置，下一次的抵达也会被记得。</p>
          </div>
        </div>
        <form @submit.prevent="saveSettings">
          <label for="default-output"
            >默认保存目录<span class="field-hint"
              >新建任务时默认使用这个位置。</span
            ></label
          >
          <div class="input-row">
            <input
              id="default-output"
              v-model="config.output"
              autocomplete="off"
            /><button
              type="button"
              class="input-button"
              @click="pickSettingsOutput"
            >
              <AppIcon name="folder" :size="16" />选择目录
            </button>
          </div>
          <label for="download-limit"
            >全局下载限速<span class="field-hint"
              >支持 512K、10M、1G（每秒字节数），留空或 0 表示不限速。</span
            ></label
          >
          <div class="limit-input">
            <input
              id="download-limit"
              v-model="config.maxDownload"
              placeholder="不限速"
              autocomplete="off"
            /><span>所有下载任务</span>
          </div>
          <div class="settings-actions">
            <span>设置保存在这台电脑上。</span
            ><button class="primary" :disabled="busy || connection !== 'ready'">
              <AppIcon name="check" :size="16" />{{
                busy ? '正在保存…' : '保存设置'
              }}
            </button>
          </div>
        </form>
      </section>
      <section v-if="themed" class="theme-card">
        <img :src="kisakiAvatar" alt="月社妃" draggable="false" />
        <div>
          <span class="eyebrow">KISAKI EDITION</span>
          <h3>书页之间，是安静的魔法。</h3>
          <p>月社妃主题 · 纸上的魔法使</p>
          <span
            class="theme-swatches"
            aria-label="主题配色：暖白、墨蓝、淡金、青绿"
            ><i></i><i></i><i></i><i></i
          ></span>
        </div>
        <span class="theme-credit">插画 © UGUISU KAGURA · 非官方主题</span>
      </section>
    </main>

    <Transition name="modal">
      <div v-if="showAdd" class="backdrop" @click.self="closeDialog">
        <form
          ref="dialog"
          class="drawer"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-title"
          :aria-busy="busy"
          @keydown="trapDialogKeys"
          @submit.prevent="submit"
        >
          <div class="drawer-head">
            <span class="dialog-icon"
              ><AppIcon name="download" :size="22"
            /></span>
            <button
              type="button"
              class="icon-button close"
              aria-label="关闭添加任务窗口"
              :disabled="busy"
              @click="closeDialog"
            >
              <AppIcon name="close" />
            </button>
          </div>
          <h2 id="add-title">
            {{ batchResults ? '批量添加结果' : '新建任务' }}
          </h2>
          <template v-if="batchResults">
            <p class="batch-summary" role="status">{{ batchSummary }}</p>
            <ul class="batch-results" aria-label="逐行处理结果">
              <li v-for="row in batchResults" :key="row.line">
                <strong>第 {{ row.line }} 行</strong>
                <span :class="['batch-outcome', row.outcome]">{{
                  row.message
                }}</span>
                <span
                  v-if="row.source"
                  class="batch-source"
                  :title="row.source"
                  >{{ row.source }}</span
                >
              </li>
            </ul>
            <p class="dialog-hint">已入队的任务可在下载列表中查看进度。</p>
            <div class="drawer-actions">
              <button
                ref="doneButton"
                type="button"
                class="primary"
                :disabled="busy"
                @click="closeDialog"
              >
                完成
              </button>
            </div>
          </template>
          <template v-else>
            <div class="tabs add-modes" role="group" aria-label="添加方式">
              <button
                type="button"
                :class="{ active: addMode === 'single' }"
                :aria-pressed="addMode === 'single'"
                :disabled="busy"
                @click="changeAddMode('single')"
              >
                单个任务
              </button>
              <button
                type="button"
                :class="{ active: addMode === 'batch' }"
                :aria-pressed="addMode === 'batch'"
                :disabled="busy"
                @click="changeAddMode('batch')"
              >
                批量添加
              </button>
            </div>
            <template v-if="addMode === 'single'">
              <label for="download-source">下载来源</label>
              <textarea
                id="download-source"
                ref="sourceInput"
                v-model="source"
                rows="2"
                placeholder="粘贴磁力链接、HTTP(S) 地址或本地 .torrent 文件路径"
                :disabled="busy"
                required
              ></textarea>
              <button
                type="button"
                class="file-pick"
                :disabled="busy"
                @click="pickTorrent"
              >
                <AppIcon name="file" :size="16" />选择 .torrent 文件<AppIcon
                  name="arrow"
                  :size="14"
                />
              </button>
              <button
                type="button"
                class="mirror-toggle"
                :disabled="busy"
                :aria-expanded="showMirrors"
                @click="showMirrors = !showMirrors"
              >
                <AppIcon name="link" :size="16" />{{
                  showMirrors ? '收起备用下载源' : '设置备用下载源'
                }}
              </button>
              <template v-if="showMirrors">
                <label for="download-mirrors">备用下载源（可选）</label>
                <textarea
                  id="download-mirrors"
                  v-model="mirrors"
                  rows="2"
                  :disabled="busy"
                  aria-describedby="mirror-hint"
                ></textarea>
                <p id="mirror-hint" class="dialog-hint">
                  每行一个 HTTP(S) 地址。主源和备用源必须指向同一个文件。
                </p>
              </template>
            </template>
            <template v-else>
              <label for="batch-sources">下载来源</label>
              <textarea
                id="batch-sources"
                ref="batchInputElement"
                v-model="batchInput"
                rows="6"
                placeholder="每行一个 HTTP(S) 地址、磁力链接或本地 .torrent 路径"
                aria-describedby="batch-hint"
                :disabled="busy"
                required
              ></textarea>
              <p id="batch-hint" class="dialog-hint">
                每批最多
                {{ batchLineLimit }} 行，自动跳过空行和本批内重复的来源。
              </p>
            </template>
            <label for="task-output">保存目录</label>
            <div class="input-row">
              <input
                id="task-output"
                v-model="output"
                required
                autocomplete="off"
                :disabled="busy"
              />
              <button
                type="button"
                class="input-button"
                :disabled="busy"
                @click="pickOutput()"
              >
                <AppIcon name="folder" :size="16" />选择
              </button>
            </div>
            <p v-if="submitError" class="task-error submit-error" role="alert">
              {{ submitError }}
            </p>
            <div class="drawer-actions">
              <button
                type="button"
                class="ghost"
                :disabled="busy"
                @click="closeDialog"
              >
                取消
              </button>
              <button
                class="primary"
                :disabled="busy || !activeInput.trim() || !output.trim()"
              >
                {{
                  busy
                    ? '正在添加…'
                    : addMode === 'batch'
                      ? '添加到队列'
                      : '开始下载'
                }}
                <AppIcon name="arrow" :size="17" />
              </button>
            </div>
          </template>
        </form>
      </div>
    </Transition>
    <Transition name="modal">
      <div v-if="detailTask" class="backdrop" @click.self="closeDialog">
        <section
          ref="detailDialog"
          class="drawer detail-drawer"
          role="dialog"
          aria-modal="true"
          aria-labelledby="detail-title"
          @keydown="trapDialogKeys"
        >
          <div class="drawer-head">
            <h2 id="detail-title">下载详情</h2>
            <button
              type="button"
              class="icon-button close"
              aria-label="关闭下载详情"
              @click="closeDialog"
            >
              <AppIcon name="close" />
            </button>
          </div>
          <DownloadDetails
            :task="detailTask"
            :samples="speedSamples.get(detailTask.id) ?? []"
            :now="sampleTime"
          />
        </section>
      </div>
    </Transition>
    <Transition name="toast"
      ><div
        v-if="notice"
        :class="['toast', noticeKind]"
        :role="noticeKind === 'error' ? 'alert' : 'status'"
      >
        <AppIcon
          :name="noticeKind === 'error' ? 'info' : 'check'"
          :size="18"
        /><span>{{ notice }}</span
        ><button class="toast-close" aria-label="关闭提示" @click="notice = ''">
          <AppIcon name="close" :size="14" />
        </button></div
    ></Transition>
  </div>
</template>
