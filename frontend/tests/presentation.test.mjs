import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatBytes,
  isPayloadComplete,
  progressState,
  taskSizeText,
  taskStatusLabel
} from '../.test-dist/presentation.js'

const task = (overrides = {}) => ({
  status: 'active',
  total: 100,
  completed: 0,
  ...overrides
})

test('progress follows byte counts without prematurely announcing completion', () => {
  for (const [completed, percent] of [
    [0, 0],
    [29, 29],
    [58, 58],
    [99.999, 99],
    [100, 99],
    [150, 99],
    [-10, 0]
  ]) {
    const view = progressState(task({ completed }))
    assert.equal(view.percent, percent, `completed=${completed}`)
    assert.ok(view.ratio >= 0 && view.ratio < 1)
    assert.equal(view.indeterminate, false)
  }
})

test('unknown length animates only while downloading and has no fabricated percentage', () => {
  for (const total of [0, -1, NaN, Infinity]) {
    for (const status of ['active', 'paused', 'waiting', 'error']) {
      const view = progressState(task({ total, status }))
      assert.equal(view.percent, null)
      assert.equal(view.indeterminate, status === 'active')
      assert.equal(view.unknown, true)
    }
  }
})

test('complete history fills the bar even when its total length is unavailable', () => {
  for (const total of [0, 100]) {
    const view = progressState(
      task({ status: 'complete', total, completed: 0 })
    )
    assert.equal(view.ratio, 1)
    assert.equal(view.percent, 100)
    assert.equal(view.indeterminate, false)
  }
  assert.equal(progressState(task({ completed: NaN })).percent, 0)
})

test('binary size units match the calculation, including sub-byte and invalid input', () => {
  assert.equal(formatBytes(1024), '1.0 KiB')
  assert.equal(formatBytes(1024 ** 2), '1.0 MiB')
  assert.equal(formatBytes(1024 ** 3), '1.0 GiB')
  assert.equal(formatBytes(512), '512 B')
  assert.equal(formatBytes(0.5), '1 B')
  for (const value of [0, -1, NaN, Infinity])
    assert.equal(formatBytes(value), '0 B')
})

test('size descriptions distinguish unknown totals from a zero-length completion', () => {
  assert.equal(taskSizeText(task({ total: 0 })), '文件大小尚未获取')
  assert.equal(
    taskSizeText(task({ total: 0, completed: 1024 })),
    '1.0 KiB / 大小未知'
  )
  assert.equal(taskSizeText(task({ status: 'complete', total: 0 })), '大小未知')
  assert.equal(
    taskSizeText(task({ total: 2048, completed: 1024 })),
    '1.0 KiB / 2.0 KiB'
  )
})

test('torrent metadata is not labeled or filtered as completed payload', () => {
  const metadata = task({ status: 'complete', followedBy: ['payload-gid'] })
  assert.equal(taskStatusLabel(metadata), '种子信息已获取')
  assert.equal(isPayloadComplete(metadata), false)
  assert.equal(isPayloadComplete(task({ status: 'complete' })), true)
  assert.equal(isPayloadComplete(task({ status: 'paused' })), false)
  assert.equal(taskStatusLabel(task({ status: 'error' })), '下载失败')
})
