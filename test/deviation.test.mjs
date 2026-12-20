import test from 'node:test'
import assert from 'node:assert/strict'
import { measureDeviation, ZERO_MM } from '../editor/deviation.js'

const plane = (z = 0, mm = 1, up = 'y') => ({
  parts: [{ xyz: Float64Array.of(0, 0, z, 120 / mm, 0, z, 0, 50 / mm, z), indices: Uint32Array.of(0, 1, 2) }], mm, up
})
const point = (x, y, z, up = 'y') => ({ parts: [{ xyz: Float64Array.of(x, y, z), indices: null }], mm: 1, up })

test('identical surfaces with different file units have zero deviation in both directions', () => {
  const { a, b } = measureDeviation({ a: plane(), b: plane(0, 1000), align: 'origin' })
  for (const result of [a, b]) {
    assert.deepEqual([...result.distances], [0, 0, 0, 0])
    assert.equal(result.rms, 0)
    assert.equal(result.max, 0)
  }
})

test('translated parallel triangles measure to the surface, and tolerance excludes sub-threshold noise', () => {
  const r = measureDeviation({ a: plane(), b: plane(5), align: 'origin' })
  for (const result of [r.a, r.b]) {
    assert.deepEqual([...result.distances], [5, 5, 5, 5])
    assert.equal(result.rms, 5)
    assert.equal(result.max, 5)
  }
  assert.equal(measureDeviation({ a: plane(), b: plane(ZERO_MM / 2) }).a.max, 0)
  assert.equal(measureDeviation({ a: plane(), b: plane(ZERO_MM * 2) }).a.max, ZERO_MM * 2)
})

test('axes and floor alignment are applied to the comparison only', () => {
  const a = point(2, 4, 6)
  const b = point(2, -6, 9, 'z')
  assert.equal(measureDeviation({ a, b }).a.max, 5)
  const r = measureDeviation({ a, b, align: 'floor' })
  assert.equal(r.a.max, 0)
  assert.deepEqual(r.offset, [0, -5, 0])
  assert.deepEqual([...r.b.positions], [2, -6, 9])
  assert.deepEqual([...b.parts[0].xyz], [2, -6, 9])
})

test('directional distances find nearby points and reject degenerate triangles', () => {
  const a = point(0, 0, 0)
  const b = point(0, 0, 0)
  // 20 candidates exercise a search beyond a single leaf.
  b.parts[0].xyz = Float64Array.from(Array.from({ length: 20 }, (_, i) => [i, 0, 0]).flat())
  const r = measureDeviation({ a, b })
  assert.equal(r.a.max, 0)
  assert.equal(r.b.max, 19)
  const bad = plane()
  bad.parts[0].indices = Uint32Array.of(0, 0, 0)
  assert.throws(() => measureDeviation({ a: bad, b: plane() }), /degenerate/)
})

test('two surface regions distinguish a local 2 mm offset from an unchanged area', () => {
  const a = plane()
  a.parts[0].xyz = Float64Array.of(0, 0, 0, 50, 0, 0, 0, 50, 0)
  const b = { ...a, parts: [a.parts[0]] }
  for (const [model, z] of [[a, 0], [b, 2]]) {
    model.parts.push({ xyz: Float64Array.of(70, 0, z, 120, 0, z, 70, 50, z), indices: Uint32Array.of(0, 1, 2) })
  }
  const result = measureDeviation({ a, b })
  for (const side of [result.a, result.b]) {
    assert.deepEqual([...side.distances], [0, 0, 0, 0, 2, 2, 2, 2])
    assert.equal(side.max, 2)
    assert.equal(side.rms, Math.SQRT2)
  }
})
