import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addBatch,
  batchLineLimit,
  remainingSeconds
} from '../.test-dist/downloadTools.js'

test('batch preserves line numbers, skips repeats and continues after failures', async () => {
  const attempted = []
  const results = await addBatch(
    [
      ' https://example.test/a ',
      '',
      'https://example.test/a',
      'invalid',
      ' https://example.test/b'
    ].join('\r\n'),
    async (source) => {
      attempted.push(source)
      if (source === 'invalid') throw '无效来源'
    }
  )
  assert.deepEqual(attempted, [
    'https://example.test/a',
    'invalid',
    'https://example.test/b'
  ])
  assert.deepEqual(
    results.map(({ line, outcome }) => [line, outcome]),
    [
      [1, 'added'],
      [2, 'skipped'],
      [3, 'skipped'],
      [4, 'failed'],
      [5, 'added']
    ]
  )
  assert.equal(results[3].message, '无效来源')
})

test('an oversized batch is rejected before any task is added', async () => {
  let attempted = 0
  const input = Array(batchLineLimit + 1)
    .fill('https://example.test/file')
    .join('\n')
  await assert.rejects(
    addBatch(input, async () => {
      attempted++
    }),
    /最多 100 行/
  )
  assert.equal(attempted, 0)
})

test('ETA requires a running download, a known remaining size and positive speed', () => {
  const active = {
    status: 'active',
    total: 1000,
    completed: 499,
    downloadBps: 100
  }
  assert.equal(remainingSeconds(active), 6)
  for (const override of [
    { status: 'paused' },
    { status: 'waiting' },
    { status: 'complete' },
    { total: 0 },
    { completed: 1000 },
    { downloadBps: 0 },
    { downloadBps: Infinity }
  ]) {
    assert.equal(remainingSeconds({ ...active, ...override }), null)
  }
})
