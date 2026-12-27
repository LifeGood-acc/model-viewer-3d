import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDecodeQueue } from '../editor/decode-queue.js'

function deferred() {
  let resolve
  const promise = new Promise((ok) => { resolve = ok })
  return { promise, resolve }
}

test('one cancelled decoder may drain while the next file decodes, and its result is disposed', async () => {
  const disposed = []
  const queue = createDecodeQueue((obj) => disposed.push(obj), { allowRetiring: true })
  const first = new AbortController()
  const started = deferred()
  const pending = deferred()
  const cost = { bytes: 42, budget: { geometryBytes: 240 } }
  const work = queue.run(() => { started.resolve(); return pending.promise }, first.signal, null, cost)
  await started.promise
  first.abort()
  await assert.rejects(work, { name: 'AbortError' })
  assert.deepEqual(queue.retainedCosts, [cost])
  assert.equal(await queue.run(() => 'new', new AbortController().signal), 'new')
  pending.resolve('old')
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(disposed, ['old'])
  assert.deepEqual(queue.retainedCosts, [])
})

test('a third physical decoder waits, then proceeds when one retiring job releases its slot', async () => {
  const queue = createDecodeQueue(() => {}, { allowRetiring: true })
  const first = new AbortController()
  const second = new AbortController()
  const pendingOne = deferred()
  const pendingTwo = deferred()
  const secondStarted = deferred()
  const one = queue.run(() => pendingOne.promise, first.signal)
  await Promise.resolve()
  first.abort()
  await assert.rejects(one, { name: 'AbortError' })
  const two = queue.run(() => { secondStarted.resolve(); return pendingTwo.promise }, second.signal)
  await secondStarted.promise
  second.abort()
  await assert.rejects(two, { name: 'AbortError' })
  let thirdStarted = false
  const three = queue.run(() => { thirdStarted = true; return 3 }, new AbortController().signal)
  await Promise.resolve()
  assert.equal(thirdStarted, false)
  pendingOne.resolve()
  assert.equal(await three, 3)
  pendingTwo.resolve()
})
