import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from '../editor/vendor/three.module.js'
import { placeCopy, serializeCopy } from '../editor/export-worker.js'

test('the format worker expands placed meshes and reverses mirrored face winding', () => {
  const matrix = new Matrix4()
  const source = {
    positions: new Float64Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    indices: new Uint32Array([0, 1, 2]),
    colors: new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255]),
  }
  const matrices = new Float32Array([
    ...matrix.makeTranslation(1, 0, 0).elements,
    ...matrix.makeScale(-1, 1, 1).setPosition(4, 0, 0).elements,
  ])
  const rows = placeCopy([{ source, matrices, count: 2, base: new Matrix4().toArray(), name: 'Placed', kind: 'mesh' }], null)
  assert.deepEqual([...rows[0].positions], [1, 0, 0, 2, 0, 0, 1, 1, 0])
  assert.deepEqual([...rows[1].positions], [4, 0, 0, 3, 0, 0, 4, 1, 0])
  assert.deepEqual([...rows[0].indices], [0, 1, 2])
  assert.deepEqual([...rows[1].indices], [0, 2, 1])
  assert.deepEqual(rows[1].colors, source.colors)
  const ply = new TextDecoder().decode(serializeCopy('ply', rows, 'mm').subarray(0, 350))
  assert.match(ply, /element vertex 6\n/)
  assert.match(ply, /element face 2\n/)
})
