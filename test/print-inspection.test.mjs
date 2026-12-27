import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inspectMesh, MAX_PRINT_MARKS } from '../editor/print-inspection.js'

function box(x, y, z, offset = 0) {
  const xyz = new Float64Array([
    0, 0, offset, x, 0, offset, x, y, offset, 0, y, offset,
    0, 0, offset + z, x, 0, offset + z, x, y, offset + z, 0, y, offset + z,
  ])
  const indices = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 1, 2, 6, 1, 6, 5, 3, 0, 4, 3, 4, 7])
  return { xyz, indices }
}

const wall = (parts, threshold, mm = 1) => inspectMesh({ parts, mode: 'walls', mm, threshold })
const print = (parts, axis = 'z+', angle = 45) => inspectMesh({ parts, mode: 'print', axis, angle })

test('a 0.6 mm slab marks four thin samples with a 1 mm limit and none with 0.5 mm', () => {
  const parts = [box(12, 8, 0.6)]
  const thin = wall(parts, 1)
  assert.equal(thin.checked, 12)
  assert.equal(thin.unresolved, 0)
  assert.equal(thin.counts.thin, 4)
  assert.ok(thin.marks.thin.every(({ value, points }) =>
    Math.abs(value - 0.6) < 1e-8 && (points[2] === 0 || Math.abs(points[2] - 0.6) < 1e-8)))
  assert.equal(wall(parts, 0.5).counts.thin, 0)
  assert.equal(wall([box(1.2, 0.8, 0.06)], 1, 10).counts.thin, 4)
})

test('through an open sheet or inward-facing solid the wall check reports unresolved faces', () => {
  const open = box(12, 8, 0.6)
  open.indices = open.indices.slice(6)
  const inward = box(12, 8, 0.6)
  inward.indices.reverse()
  for (const [part, triangles] of [[open, 10], [inward, 12]]) {
    const result = wall([part], 1)
    assert.equal(result.checked, 0)
    assert.equal(result.unresolved, triangles)
    assert.equal(result.counts.thin, 0)
  }
  assert.equal(print([inward]).counts.inverted, 1)
})

test('floor faces are excluded, raised bottoms respond to direction and angle', () => {
  const parts = [box(8, 8, 2), box(8, 8, 2, 5)]
  const z = print(parts)
  assert.equal(z.counts.overhang, 2)
  assert.ok(z.marks.overhang.every(({ points, value }) => points[2] === 5 && value === 90))
  assert.equal(z.checked, 24)
  assert.equal(z.unresolved, 0)
  assert.equal(print(parts, 'z-', 45).counts.overhang, 2)
  assert.ok(print(parts, 'z-').marks.overhang.every(({ points }) => points[2] === 2))
  assert.equal(print(parts, 'x+').counts.overhang, 0)
  assert.equal(print(parts, 'z+', 90).counts.overhang, 0)
})

test('open and non-manifold edges get navigable segments and incomplete overhang coverage', () => {
  const open = box(8, 8, 2)
  open.indices = open.indices.slice(6)
  const defect = box(8, 8, 2, 5)
  defect.indices = new Uint32Array([...defect.indices, 0, 2, 1, 0, 0, 0])
  const result = print([open, defect])
  assert.equal(result.counts.open, 4)
  assert.equal(result.counts.nonmanifold, 3)
  assert.equal(result.counts.degenerate, 1)
  assert.equal(result.unresolved, 24)
  assert.equal(result.checked, 0)
  for (const key of ['open', 'nonmanifold']) {
    assert.equal(result.marks[key].length, result.counts[key])
    assert.ok(result.marks[key].every(({ points }) => points.length === 6 && points.every(Number.isFinite)))
  }
})

test('bad geometry and input size cannot produce a reassuring result', () => {
  assert.throws(() => print([{ xyz: new Float64Array(75_003), indices: new Uint32Array([0, 1, 2]) }]), /limit/)
  const corrupt = box(8, 8, 2)
  corrupt.indices[0] = 100
  assert.throws(() => wall([corrupt], 1), /coords/)
})

test('marker limiting keeps the complete edge count', () => {
  const { xyz } = box(8, 8, 2)
  const sheet = { xyz, indices: new Uint32Array([0, 2, 1, 0, 3, 2]) }
  const parts = Array(Math.floor(MAX_PRINT_MARKS / 4) + 1).fill(sheet)
  const result = print(parts)
  assert.equal(result.counts.open, parts.length * 4)
  assert.equal(result.marks.open.length, MAX_PRINT_MARKS)
  assert.equal(result.unresolved, parts.length * 2)
})

test('a seam between coordinates with the same centered Float32 representation stays open', () => {
  const { xyz, indices } = box(8, 8, 2)
  const shifted = xyz.slice(0, 12)
  for (let i = 2; i < shifted.length; i += 3) shifted[i] = 1e-10
  const slit = { xyz: new Float64Array([...xyz, ...shifted]), indices: indices.slice() }
  for (let i = 0; i < 6; i++) slit.indices[i] += 8
  assert.equal(print([slit]).counts.open, 8)
  assert.equal(wall([slit], 1).unresolved, 12)
  assert.equal(print([{ xyz, indices }]).counts.open, 0)
})

test('two otherwise closed shells touching only at a vertex have separate face fans', () => {
  const a = box(8, 8, 2)
  const b = box(8, 8, 2, 2)
  const joined = (gap) => ({
    xyz: new Float64Array([...a.xyz, ...b.xyz.map((v, i) => i % 3 === 2 ? v : v + 8 + gap)]),
    indices: new Uint32Array([...a.indices, ...b.indices.map((i) => i + 8)]),
  })
  const touching = print([joined(0)])
  assert.equal(touching.counts.open, 0)
  assert.equal(touching.counts.nonmanifold, 0)
  assert.equal(touching.counts.pinch, 1)
  assert.deepEqual(touching.marks.pinch[0].points, [8, 8, 2])
  assert.equal(touching.unresolved, 24)
  assert.equal(wall([joined(0)], 3).unresolved, 24)
  assert.equal(print([joined(0.01)]).counts.pinch, 0)
})

test('a tall neighbor does not make a shallow gap part of the build plane', () => {
  const tower = box(8, 8, 1e9)
  const floating = box(8, 8, 2, 0.0001)
  assert.equal(print([tower]).counts.overhang, 0)
  const result = print([tower, floating])
  assert.equal(result.counts.overhang, 2)
  assert.ok(result.marks.overhang.every(({ points }) => Math.abs(points[2] - 0.0001) < 1e-12))
})
