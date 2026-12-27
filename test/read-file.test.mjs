import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from '../editor/read-file.js'

test('cancelling while a large file is being read cancels the reader and reports AbortError', async () => {
  const controller = new AbortController()
  let reading
  let cancelled = false
  const started = new Promise((resolve) => { reading = resolve })
  const stream = new ReadableStream({ pull: reading, cancel() { cancelled = true } })
  const result = readFile({ size: 5 * 1024 * 1024, stream: () => stream }, controller.signal)
  await started
  controller.abort()
  await assert.rejects(result, { name: 'AbortError' })
  assert.equal(cancelled, true)
  assert.equal(stream.locked, false)
})

test('a stream that ends early without cancellation still reports a read error', async () => {
  const stream = new ReadableStream({ start(c) { c.close() } })
  await assert.rejects(readFile({ size: 5 * 1024 * 1024, stream: () => stream }, new AbortController().signal), /the file ended after 0/)
})

test('cancelling a small read settles before the browser finishes arrayBuffer', async () => {
  const controller = new AbortController()
  let finish
  const bytes = new Promise((resolve) => { finish = resolve })
  const result = readFile({ size: 12, arrayBuffer: () => bytes }, controller.signal)
  controller.abort()
  await assert.rejects(result, { name: 'AbortError' })
  finish(new ArrayBuffer(12))
})
