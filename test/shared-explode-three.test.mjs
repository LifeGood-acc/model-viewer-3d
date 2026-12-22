// Tests for the explode view (editor/shared/explode-three.js) with the vendored three.js, in Node. Same file in both plugins.
import test from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'

const vendor = new URL('../editor/vendor/three.module.js', import.meta.url).href
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) { if (s === 'three') return { url: ${JSON.stringify(vendor)}, shortCircuit: true }; return next(s, c) }`))
const THREE = await import(vendor)
const { createExplode } = await import('../editor/shared/explode-three.js')
const { partMesh } = await import('../editor/shared/tools-scene.js')

function viewer() {
  const modelRoot = new THREE.Group()
  modelRoot.rotation.x = -Math.PI / 2
  let model = new THREE.Group()
  modelRoot.add(model)
  const group = new THREE.Group()
  group.scale.setScalar(2)
  group.rotation.z = 0.4
  model.add(group)
  const a = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2))
  a.position.x = -3
  const b = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2)) // this one keeps its place in its matrix only
  b.matrixAutoUpdate = false
  b.matrix.makeTranslation(3, 1, 0)
  group.add(a, b)
  modelRoot.updateMatrixWorld(true)
  const moved = []
  const slider = { value: '0' }
  const v = { modelRoot, a, b, parts: [{ obj: a }, { obj: b }], moved, slider, replace: () => (model = new THREE.Group()) }
  v.explode = createExplode({ slider, modelRoot, getModel: () => model, getParts: () => v.parts, onMoved: (f) => moved.push(f) })
  v.slide = (n) => {
    slider.value = String(n)
    slider.oninput({ target: slider })
  }
  v.places = () => [a, b].map((o) => o.matrixWorld.elements.map((x) => Math.round(x * 1e9) / 1e9))
  v.apart = () => new THREE.Vector3().setFromMatrixPosition(a.matrixWorld).distanceTo(new THREE.Vector3().setFromMatrixPosition(b.matrixWorld))
  v.A = { modelRoot, getModel: () => model, homeOf: (o) => v.explode.home(o) }
  return v
}

test('the slider pulls the parts apart and puts them back exactly', () => {
  const v = viewer()
  const before = v.places()
  const d = v.apart()
  v.slide(50)
  const half = v.apart()
  assert.ok(half > d * 1.5, `${half} vs ${d}`)
  v.slide(100)
  assert.ok(v.apart() > half)
  v.slide(0)
  assert.deepEqual(v.places(), before)
  assert.deepEqual(v.moved, [0.5, 1, 0])
})

test('the place in the assembly is known while the parts are apart, and distances use it', () => {
  const v = viewer()
  const before = v.places()
  const mesh = [...partMesh(v.A, v.parts[0]).positions]
  v.slide(80)
  ;[v.a, v.b].forEach((o, i) => v.explode.home(o).elements.forEach((x, k) => assert.ok(Math.abs(x - before[i][k]) < 1e-8)))
  partMesh(v.A, v.parts[0]).positions.forEach((x, i) => assert.ok(Math.abs(x - mesh[i]) < 1e-5))
})

test('a file is written from the assembled model; the view is pulled apart again afterwards', async () => {
  const v = viewer()
  const before = v.places()
  v.slide(60)
  const apart = v.places()
  let during
  await assert.rejects(v.explode.assembled(async () => {
    during = v.places()
    throw new Error('no space')
  }), /no space/)
  assert.deepEqual(during, before)
  assert.deepEqual(v.places(), apart)
  await v.explode.assembled(async () => v.replace())
  assert.deepEqual(v.places(), before, 'not for a model that was replaced meanwhile')
})

test('collapse puts the slider back too; forget only forgets', () => {
  const v = viewer()
  const before = v.places()
  v.slide(30)
  v.explode.collapse()
  assert.equal(v.slider.value, '0')
  assert.deepEqual(v.places(), before)
  v.slide(30)
  const n = v.moved.length
  v.explode.forget()
  assert.equal(v.explode.factor(), 0)
  assert.equal(v.slider.value, '0')
  assert.equal(v.moved.length, n)
})

test('a part that hangs under another part (usual in glTF): its place in the assembly is right while both are moved, and both go back', () => {
  const v = viewer()
  const c = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1))
  c.position.set(5, 0, 1)
  v.a.add(c)
  v.parts.push({ obj: c })
  v.modelRoot.updateMatrixWorld(true)
  const before = c.matrixWorld.elements.slice()
  v.slide(60)
  assert.ok(c.matrixWorld.elements.some((x, k) => Math.abs(x - before[k]) > 0.1), 'it was moved')
  v.explode.home(c).elements.forEach((x, k) => assert.ok(Math.abs(x - before[k]) < 1e-8, `${k}: ${x} vs ${before[k]}`))
  v.slide(0)
  c.matrixWorld.elements.forEach((x, k) => assert.ok(Math.abs(x - before[k]) < 1e-8))
})
