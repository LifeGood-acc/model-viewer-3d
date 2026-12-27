// Shared by 3D Model Viewer and STEP Viewer 3D (the same file in both). The parts table and the small-parts filter without a browser (G-S1).
import test from 'node:test'
import assert from 'node:assert/strict'
import { WINDOW_AT, ROW_H, matchLines, sortOrder, windowOf, lineState, meshesOfLines, smallSet, sizesFromLines, partSize, linesFromParts } from '../editor/shared/part-bom-core.js'

const L = (path, name, count, ext, meshes) => ({ path, name, count, ext, meshes })
const lines = [
  L('Machine / Frame', 'Screw M6x20', 8, [20, 6, 6], [0, 1, 2, 3, 4, 5, 6, 7]),
  L('Machine / Frame', 'Plate', 1, [80, 50, 4], [8]),
  L('Machine / Cover', 'Screw M6x20', 3, [20, 6, 6], [9, 10, 11]),
  L('Machine / Cover', 'Nut M6', 3, null, [12, 13, 14]),
  L('', 'Base', 1, [200, 100, 10], [15])
]

test('search: every word must be in path or name, case-insensitive, empty keeps all', () => {
  assert.deepEqual(matchLines(lines, ''), [0, 1, 2, 3, 4])
  assert.deepEqual(matchLines(lines, '  '), [0, 1, 2, 3, 4])
  assert.deepEqual(matchLines(lines, 'm6'), [0, 2, 3])
  assert.deepEqual(matchLines(lines, 'M6 cover'), [2, 3]) // path and name together
  assert.deepEqual(matchLines(lines, 'frame plate'), [1])
  assert.deepEqual(matchLines(lines, 'zzz'), [])
})

test('sort: by column, stable, reverse, a missing size is always last, null key keeps the list order', () => {
  const all = [0, 1, 2, 3, 4]
  assert.deepEqual(sortOrder(lines, all, null), all)
  assert.deepEqual(sortOrder(lines, all, 'count', -1), [0, 2, 3, 1, 4]) // 8, then 3 and 3 in list order, then 1 and 1
  assert.deepEqual(sortOrder(lines, all, 'count', 1), [1, 4, 2, 3, 0])
  assert.deepEqual(sortOrder(lines, all, 'size', 1), [0, 2, 1, 4, 3]) // 20, 20, 80, 200, none
  assert.deepEqual(sortOrder(lines, all, 'size', -1), [4, 1, 0, 2, 3]) // none still last
  assert.deepEqual(sortOrder(lines, all, 'name', 1), [4, 3, 1, 0, 2])
  assert.deepEqual(sortOrder(lines, [3, 1], 'unknown'), [3, 1])
  assert.deepEqual(all, [0, 1, 2, 3, 4]) // the input is not changed
})

test('window: short lists are drawn whole, long ones only what is in view plus a margin; the spacers add up', () => {
  assert.deepEqual(windowOf(WINDOW_AT, 0, 300), { from: 0, to: WINDOW_AT, top: 0, bottom: 0, windowed: false })
  const total = 5000
  const w = windowOf(total, 24 * 1000, 240)
  assert.equal(w.windowed, true)
  assert.ok(w.from <= 1000 && w.to >= 1010, 'the visible rows 1000..1010 are drawn')
  assert.ok(w.to - w.from <= 10 + 2 * 8 + 2, 'only a window is drawn')
  assert.equal(w.top + (w.to - w.from) * ROW_H + w.bottom, total * ROW_H)
  assert.deepEqual(windowOf(total, 0, 240).from, 0)
  const end = windowOf(total, total * ROW_H, 240) // scrolled past the end
  assert.equal(end.to, total)
  assert.ok(end.from < end.to)
  assert.equal(windowOf(total, -50, 240).from, 0)
})

test('line state is the rule of the tree: all parts selected = 2, some = 1', () => {
  assert.equal(lineState(lines[0], new Set()), 0)
  assert.equal(lineState(lines[0], new Set([0, 1])), 1)
  assert.equal(lineState(lines[0], new Set([0, 1, 2, 3, 4, 5, 6, 7])), 2)
  assert.equal(lineState({ meshes: [] }, new Set([1])), 0)
  assert.deepEqual(meshesOfLines(lines, [2, 0]).slice(0, 3), [0, 1, 2])
  assert.equal(meshesOfLines(lines, [0, 2]).length, 11)
  assert.deepEqual(meshesOfLines(lines, [0, 0]).length, 8) // no doubles
})

test('small parts: below a share of the diagonal; unknown sizes are never hidden; 0 or no diagonal hides nothing', () => {
  const sizes = sizesFromLines(lines, 16)
  assert.equal(sizes[0], 20)
  assert.equal(sizes[12], null) // the nut has no size yet
  assert.equal(sizes[15], 200)
  assert.deepEqual([...smallSet(sizes, 400, 0)], [])
  assert.deepEqual([...smallSet(sizes, 0, 10)], [])
  const s5 = smallSet(sizes, 400, 5) // 5 % of 400 = 20: strictly below hides, 20 itself stays
  assert.equal(s5.size, 0)
  const s6 = smallSet(sizes, 400, 6) // 24: the screws (11 parts) go, the nut (unknown) stays
  assert.deepEqual([...s6].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11])
  assert.equal(smallSet(sizes, 400, 25).has(8), true)
  assert.equal(smallSet(sizes, 400, 25).has(12), false)
  assert.equal(partSize([3, 2, 1]), 3)
  assert.equal(partSize(null), null)
  assert.equal(partSize([NaN, 1, 1]), null)
})

test('model viewer parts become lines: same groups, name, triangles, points and size = one line', () => {
  const items = [
    { path: [{ name: 'A' }], name: 'Bolt', tris: 100, verts: 60, ext: [10, 3, 3] },
    { path: [{ name: 'A' }], name: 'Bolt', tris: 100, verts: 60, ext: [10, 3, 3.00001] },
    { path: [{ name: 'B' }], name: 'Bolt', tris: 100, verts: 60, ext: [10, 3, 3] },
    { path: ['A', ' '], name: 'Bolt', tris: 120, verts: 60, ext: [10, 3, 3] },
    { path: [], name: 'Cloud', tris: 0, verts: 500, ext: null }
  ]
  const out = linesFromParts(items)
  assert.equal(out.length, 4)
  assert.deepEqual(out[0].meshes, [0, 1])
  assert.equal(out[0].count, 2)
  assert.equal(out[0].path, 'A')
  assert.equal(out[2].path, 'A') // a blank group name is dropped
  assert.equal(out[3].ext, null)
  assert.equal(out.reduce((a, l) => a + l.count, 0), items.length) // nothing lost
})

test('the quantity of an instanced item contributes placements without multiplying selection indices', () => {
  const bolt = { name: 'Bolt', tris: 100, verts: 60, ext: [10, 3, 3] }
  const out = linesFromParts([{ ...bolt, quantity: 5 }, bolt, { name: 'Empty', quantity: 0 }])
  assert.equal(out.length, 1)
  assert.equal(out[0].count, 6)
  assert.deepEqual(out[0].meshes, [0, 1])
  assert.deepEqual(meshesOfLines(out, [0]), [0, 1])
})
