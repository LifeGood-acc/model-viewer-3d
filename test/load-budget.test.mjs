import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assessLoad, gltfGeometryBytes } from '../editor/load-budget.js'
import { glbBudget, gltfToGlb } from '../editor/gltf-pack.js'

const MiB = 1024 ** 2
const glb = (doc) => gltfToGlb({ asset: { version: '2.0' }, ...doc }, () => null).glb

test('a tiny file with sparse point positions budgets its full decoded allocation', () => {
  const cost = glbBudget(glb({
    accessors: [{ componentType: 5126, count: 25_000_000, type: 'VEC3', sparse: {
      count: 1, indices: { bufferView: 0, componentType: 5125 }, values: { bufferView: 1 },
    } }],
    bufferViews: [{ byteLength: 4 }, { byteLength: 12 }],
    meshes: [{ primitives: [{ mode: 0, attributes: { POSITION: 0 } }] }],
  }))
  assert.equal(cost.geometryBytes, 300_000_016)
  assert.equal(cost.points, 25_000_000)
  assert.equal(cost.tris, 0)
  assert.equal(assessLoad({ bytes: 512, budget: cost }, []).action, 'warn')
  assert.equal(assessLoad({ bytes: 512, budget: { geometryBytes: 120_000_000, points: 10_000_001 } }, []).action, 'warn')
  assert.equal(assessLoad({ bytes: 512, budget: { geometryBytes: 12, points: 1 } }, []).action, 'load')
})

test('interleaved buffers are shared, meshopt and sparse expansions reserve bytes, and Draco uses decoded arrays', () => {
  const accessors = [
    { count: 100, type: 'VEC3', componentType: 5126, bufferView: 0 },
    { count: 100, type: 'VEC3', componentType: 5126, bufferView: 0 },
    { count: 100, type: 'VEC3', componentType: 5126, bufferView: 0,
      sparse: { count: 3, indices: { bufferView: 1, componentType: 5123 }, values: { bufferView: 2 } } },
    { count: 500, type: 'VEC3', componentType: 5126 },
    { count: 900, type: 'SCALAR', componentType: 5123 },
  ]
  const bufferViews = [
    { byteLength: 80, byteStride: 24, extensions: { EXT_meshopt_compression: { count: 200, byteStride: 24 } } },
    { byteLength: 6 }, { byteLength: 36 }, { byteLength: 50 },
  ]
  const regular = { attributes: { POSITION: 0, NORMAL: 1 }, targets: [{ POSITION: 2 }] }
  const compressed = { attributes: { POSITION: 3 }, indices: 4,
    extensions: { KHR_draco_mesh_compression: { bufferView: 3, attributes: { POSITION: 0 } } } }
  const meshes = [{ primitives: [regular, regular, compressed, compressed] }]
  assert.equal(gltfGeometryBytes({ accessors, bufferViews, meshes }), 4800 + 2400 + 6 + 36 + 50 + 6000 + 3600)
})

test('instance draws increase load counts and matrix bytes without copying mesh attributes', () => {
  const doc = {
    accessors: [{ count: 300, type: 'VEC3', componentType: 5126 }, { count: 100, type: 'VEC3', componentType: 5126 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0 }, { mesh: 0, extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 1 } } } }],
    scenes: [{ nodes: [0, 1] }, { nodes: [0] }],
  }
  const cost = glbBudget(glb(doc))
  assert.equal(cost.geometryBytes, 300 * 12 + 100 * 12 + 100 * 64)
  assert.equal(cost.tris, 10_200)
})

test('a warning for a costly candidate still carries A, B and retiring decode costs', () => {
  const a = { bytes: 100, budget: { geometryBytes: 8 * MiB, tris: 4 } }
  const b = { bytes: 200 }
  const retiring = { bytes: 300, budget: { geometryBytes: 32 * MiB, points: 5 } }
  const candidate = { bytes: 400, budget: { geometryBytes: 260 * MiB, points: 7 } }
  const combined = assessLoad(candidate, [a, b, retiring])
  assert.equal(assessLoad(candidate, []).action, 'warn')
  assert.equal(combined.action, 'warn')
  assert.equal(combined.residentCount, 3)
  assert.deepEqual(combined.total, { bytes: 1000, geometryBytes: 300 * MiB, textureBytes: 0, tris: 4, points: 12, images: 0 })
  assert.equal(assessLoad({ bytes: 10, budget: { geometryBytes: 220 * MiB } }, [a, b, retiring]).action, 'warn')
})

test('oversized decoded metadata saturates and is refused before a typed array allocation', () => {
  const cost = glbBudget(glb({
    accessors: [{ componentType: 5126, count: Number.MAX_VALUE, type: 'VEC3' }],
    meshes: [{ primitives: [{ mode: 0, attributes: { POSITION: 0 } }] }],
  }))
  assert.equal(cost.geometryBytes, Number.MAX_SAFE_INTEGER)
  const plan = assessLoad({ bytes: 512, budget: cost }, [{ bytes: 512, budget: cost }])
  assert.equal(plan.total.geometryBytes, Number.MAX_SAFE_INTEGER)
  assert.equal(plan.action, 'refuse')
})
