// Tests for the zstd decoder (editor/zstd.js). Node's own zlib.zstdCompressSync makes the test data; older Node skips.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import { zstdDecompress, isZstd, ZstdError } from '../editor/zstd.js'

const have = typeof zlib.zstdCompressSync === 'function'
const opts = { skip: !have && 'node has no zstd' }
let seed = 7
const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
const bytes = (n, f) => Uint8Array.from({ length: n }, (_, i) => f(i))
const same = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0
const pack = (d, level) => new Uint8Array(zlib.zstdCompressSync(d, level === undefined ? {} : { params: { [zlib.constants.ZSTD_c_compressionLevel]: level } }))
const code = (fn) => {
  try {
    fn()
  } catch (e) {
    assert.ok(e instanceof ZstdError, `only ZstdError, got ${e && e.stack}`)
    return e.code
  }
  return null
}

test('round trips: empty, tiny, repetitive, random, text-like and float data, at several levels', opts, () => {
  const text = Uint8Array.from(Buffer.from('The quick brown fox jumps over the lazy dog. '.repeat(3000)))
  const floats = new Uint8Array(new Float32Array(20000).map((_, i) => Math.sin(i / 50) * 100 + (i % 7)).buffer)
  const samples = [new Uint8Array(0), Uint8Array.of(1), Uint8Array.of(1, 2, 3), new Uint8Array(300000).fill(7), bytes(100000, () => Math.floor(rnd() * 256)), bytes(100000, (i) => (i % 13) * (i % 5) + (rnd() < 0.1 ? 1 : 0)), text, floats]
  for (const [k, d] of samples.entries()) for (const level of [1, 3, 9, 19]) assert.ok(same(zstdDecompress(pack(d, level)), d), `sample ${k} level ${level}`)
})

test('several frames and a skippable frame in a row (as Blender writes them)', opts, () => {
  const a = Uint8Array.from(Buffer.from('first frame '.repeat(500)))
  const b = Uint8Array.from(Buffer.from('second frame '.repeat(700)))
  const skip = Uint8Array.of(0x50, 0x2a, 0x4d, 0x18, 4, 0, 0, 0, 9, 9, 9, 9)
  const all = Buffer.concat([pack(a), skip, pack(b)])
  assert.ok(isZstd(all))
  assert.ok(same(zstdDecompress(new Uint8Array(all)), Buffer.concat([a, b])))
})

test('a size limit stops the decoder', opts, () => {
  const d = new Uint8Array(200000)
  assert.equal(code(() => zstdDecompress(pack(d), { maxBytes: 1000 })), 'zstd_too_large')
  assert.ok(same(zstdDecompress(pack(d), { maxBytes: 200000 }), d))
})

test('cut off, damaged and not-zstd input give a ZstdError and nothing else', opts, () => {
  const z = pack(bytes(50000, (i) => (i * 7) % 251))
  assert.ok(code(() => zstdDecompress(new Uint8Array(0))))
  for (let i = 0; i < 200; i++) {
    const cut = Math.floor((z.length * i) / 200)
    assert.ok(code(() => zstdDecompress(z.subarray(0, cut))), `cut at ${cut} of ${z.length}`)
  }
  let errors = 0
  for (let i = 0; i < 800; i++) {
    const d = Uint8Array.from(z)
    for (let k = 0; k < 1 + Math.floor(rnd() * 4); k++) d[Math.floor(rnd() * d.length)] = Math.floor(rnd() * 256)
    try {
      zstdDecompress(d, { maxBytes: 1e7 })
    } catch (e) {
      assert.ok(e instanceof ZstdError, `iteration ${i}: ${e && e.stack}`)
      errors++
    }
  }
  assert.ok(errors > 0)
  assert.equal(code(() => zstdDecompress(Uint8Array.from(Buffer.from('this is not zstd at all')))), 'zstd_corrupt')
})

test('isZstd looks at the magic number only', () => {
  assert.ok(isZstd(Uint8Array.of(0x28, 0xb5, 0x2f, 0xfd, 0)))
  assert.ok(!isZstd(Uint8Array.of(0x1f, 0x8b)))
  assert.ok(!isZstd(new Uint8Array(0)))
})
