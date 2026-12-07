import type { Task } from './taskStore'

export const batchLineLimit = 100
export const speedWindowMs = 60_000

export type SpeedSample = { time: number; speed: number }

export type BatchResult = {
  line: number
  source: string
  outcome: 'added' | 'skipped' | 'failed'
  message: string
}

export function downloadError(error: unknown) {
  if (typeof error === 'string' && error) return error
  if (error instanceof Error) return error.message
  return '操作失败，请查看日志'
}

export async function addBatch(
  input: string,
  add: (source: string) => Promise<unknown>
): Promise<BatchResult[]> {
  const lines = input.split(/\r\n|\n|\r/)
  if (lines.length > batchLineLimit)
    throw new Error(`每批最多 ${batchLineLimit} 行，请分批添加`)
  const seen = new Set<string>()
  const results: BatchResult[] = []
  for (const [index, raw] of lines.entries()) {
    const source = raw.trim()
    const item = { line: index + 1, source }
    if (!source || seen.has(source)) {
      results.push({
        ...item,
        outcome: 'skipped',
        message: source ? '与本批前面的来源重复' : '空行'
      })
      continue
    }
    seen.add(source)
    try {
      await add(source)
      results.push({ ...item, outcome: 'added', message: '已入队' })
    } catch (error) {
      results.push({
        ...item,
        outcome: 'failed',
        message: downloadError(error)
      })
    }
  }
  return results
}

export function remainingSeconds(
  task: Pick<Task, 'status' | 'total' | 'completed' | 'downloadBps'>
) {
  const remaining = task.total - task.completed
  if (
    task.status !== 'active' ||
    task.total <= 0 ||
    task.completed < 0 ||
    !Number.isFinite(remaining) ||
    remaining <= 0 ||
    !Number.isFinite(task.downloadBps) ||
    task.downloadBps <= 0
  )
    return null
  const seconds = remaining / task.downloadBps
  return Number.isFinite(seconds) ? Math.ceil(seconds) : null
}
