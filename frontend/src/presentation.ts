import type { Task } from './taskStore'

type ProgressTask = Pick<Task, 'status' | 'total' | 'completed'>

export function progressState(task: ProgressTask) {
  // Completion is authoritative even when aria2 has no recorded file size.
  if (task.status === 'complete')
    return { ratio: 1, percent: 100, unknown: false, indeterminate: false }
  if (!Number.isFinite(task.total) || task.total <= 0) {
    return {
      ratio: 0,
      percent: null,
      unknown: true,
      indeterminate: task.status === 'active'
    }
  }
  const completed = Number.isFinite(task.completed)
    ? Math.max(0, task.completed)
    : 0
  // Byte transfer reaching the total does not imply integrity checks have finished.
  const ratio = Math.min(0.999, completed / task.total)
  return {
    ratio,
    percent: Math.floor(ratio * 100 + Number.EPSILON * 100),
    unknown: false,
    indeterminate: false
  }
}

export function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return '0 B'
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  const unit = Math.max(
    0,
    Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1)
  )
  return `${(value / 1024 ** unit).toFixed(unit ? 1 : 0)} ${units[unit]}`
}

export function isPayloadComplete(task: Pick<Task, 'status' | 'followedBy'>) {
  return task.status === 'complete' && !task.followedBy?.length
}

export function taskStatusLabel(task: Pick<Task, 'status' | 'followedBy'>) {
  if (task.status === 'complete' && task.followedBy?.length)
    return '种子信息已获取'
  return (
    (
      {
        active: '下载中',
        waiting: '等待中',
        paused: '已暂停',
        complete: '已完成',
        error: '下载失败',
        removed: '已移除'
      } as Record<string, string>
    )[task.status] || task.status
  )
}

export function taskSizeText(task: ProgressTask) {
  if (Number.isFinite(task.total) && task.total > 0)
    return `${formatBytes(task.completed)} / ${formatBytes(task.total)}`
  if (task.completed > 0) return `${formatBytes(task.completed)} / 大小未知`
  return task.status === 'complete' ? '大小未知' : '文件大小尚未获取'
}
