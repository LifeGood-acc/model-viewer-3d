// Tests for the overlap check (editor/shared/overlap-core.js, overlap-scene.js) with the vendored Manifold and three.js, in Node. Same file in both plugins.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { register } from 'node:module'

const vendor = new URL('../editor/vendor/three.module.js', import.meta.url).href
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) { if (s === 'three') return { url: ${JSON.stringify(vendor)}, shortCircuit: true }; return next(s, c) }`))
const THREE = await import(vendor)
const { findOverlaps, loadManifold, meetingPairs } = await import('../editor/shared/overlap-core.js')
const { collectBodies, createOverlapMark } = await import('../editor/shared/overlap-scene.js')
const M = await loadManifold(readFileSync(new URL('../editor/vendor/manifold/manifold.wasm', import.meta.url)))

const quiet = { progress() {}, isCancelled: () => false }
const at = (x = 0, y = 0, z = 0) => new THREE.Matrix4().makeTranslation(x, y, z)
const meshOf = (g) => ({ positions: Float32Array.from(g.getAttribute('position').array), indices: g.index ? Uint32Array.from(g.index.array) : null })
const box = (w, h, d) => meshOf(new THREE.BoxGeometry(w, h, d))
/** Every entry: [mesh, matrix]; the part numbers are the places in the list. */
const run = (list, ctl = quiet) => findOverlaps(M, { meshes: list.map((x) => x[0]), bodies: list.map((x, i) => ({ mesh: i, part: i, matrix: x[1].toArray() })) }, ctl)
const near = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`)
// a ring (or, with inner = 0, a rod) whose polygon starts at an angle
function ring(outer, inner, height, n, phase = 0) {
  const p = []
  const quad = (a, b, c, d) => p.push(...a, ...b, ...c, ...a, ...c, ...d)
  const v = (r, k, z) => [r * Math.cos(phase + (2 * Math.PI * k) / n), r * Math.sin(phase + (2 * Math.PI * k) / n), z]
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n
    quad(v(outer, k, 0), v(outer, j, 0), v(outer, j, height), v(outer, k, height))
    if (inner) {
      quad(v(inner, j, 0), v(inner, k, 0), v(inner, k, height), v(inner, j, height))
      quad(v(inner, k, height), v(outer, k, height), v(outer, j, height), v(inner, j, height))
      quad(v(inner, j, 0), v(outer, j, 0), v(outer, k, 0), v(inner, k, 0))
    } else {
      p.push(0, 0, height, ...v(outer, k, height), ...v(outer, j, height))
      p.push(0, 0, 0, ...v(outer, j, 0), ...v(outer, k, 0))
    }
  }
  return { positions: Float32Array.from(p), indices: null }
}

test('two boxes that share a corner: the volume, the place and the shape of the overlap', async () => {
  const r = await run([[box(10, 10, 10), at()], [box(10, 10, 10), at(8, 7, 6)], [box(1, 1, 1), at(40)]])
  assert.equal(r.pairs.length, 1)
  const [p] = r.pairs
  assert.deepEqual([p.a, p.b, p.sure], [0, 1, true])
  near(p.volume, 2 * 3 * 4, 1e-3)
  p.min.forEach((v, k) => near(v, [3, 2, 1][k], 1e-4))
  p.max.forEach((v) => near(v, 5, 1e-4))
  assert.ok(p.shape.length >= 12 * 9 && [...p.shape].every((v) => v > 0.99 && v < 5.01), 'the shape is the shared box')
  assert.equal(r.checked, 3)
  assert.deepEqual(r.open, [])
})

test('the unit does not matter: the same boxes in metres and in micrometres', async () => {
  for (const k of [1e-3, 1e3]) {
    const r = await run([[box(10 * k, 10 * k, 10 * k), at()], [box(10 * k, 10 * k, 10 * k), at(8 * k, 7 * k, 6 * k)]])
    assert.equal(r.pairs.length, 1)
    near(r.pairs[0].volume / k ** 3, 24, 1e-2)
  }
})

test('flush faces are no overlap: 240 turned positions, near and far from the origin', async () => {
  let seed = 7
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 240; i++) {
    const turn = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(random() * 6, random() * 6, random() * 6))
    const far = i % 3 === 0 ? 0 : i % 3 === 1 ? 100 : 5000
    const place = at(far * random(), far * random(), far * random()).multiply(turn)
    const [w, h, d] = [5 + 90 * random(), 5 + 90 * random(), 5 + 90 * random()]
    // the second box stands on the first one; a third one fills the notch between them
    const r = await run([[box(w, h, d), place.clone()], [box(w / 2, h, d), place.clone().multiply(at(w / 4, h, 0))], [box(w / 2, h, d / 3), place.clone().multiply(at(-w / 4, h, 0))]])
    assert.equal(r.pairs.length, 0, `position ${i}: ${JSON.stringify(r.pairs.map((p) => [p.a, p.b, p.volume, p.depth]))}`)
  }
})

test('a pin that fits its hole exactly is never called an overlap, a pin that is too thick is', async () => {
  for (const n of [24, 48, 96]) {
    for (const phase of [0, Math.PI / n, 0.7 / n]) {
      const exact = await run([[ring(12, 5, 20, n), at()], [ring(5, 0, 20, n, phase), at()]])
      assert.ok(exact.pairs.every((p) => !p.sure), `n ${n}, phase ${phase}: ${JSON.stringify(exact.pairs.map((p) => p.depth))}`)
      const thick = await run([[ring(12, 5, 20, n), at()], [ring(5.5, 0, 20, n, phase), at()]])
      assert.equal(thick.pairs.length, 1)
      assert.ok(thick.pairs[0].sure, `n ${n}, phase ${phase}: 0.5 too thick is sure (${thick.pairs[0].depth})`)
    }
  }
  const slight = await run([[ring(12, 5, 20, 24), at()], [ring(5, 0, 20, 24, Math.PI / 24), at()]])
  assert.equal(slight.pairs.length, 1, 'polygons that cross are not kept quiet: the pair is listed as unsure')
})

test('a part inside another one, a mirrored part and a mesh with its triangles the wrong way round', async () => {
  const inside = await run([[box(10, 10, 10), at()], [box(2, 2, 2), at(1, 1, 1)]])
  near(inside.pairs[0].volume, 8, 1e-3)
  const mirrored = await run([[box(10, 10, 10), new THREE.Matrix4().makeScale(-1, 1, 1)], [box(10, 10, 10), at(9)]])
  near(mirrored.pairs[0].volume, 100, 1e-2)
  const wrong = box(10, 10, 10)
  for (let i = 0; i < wrong.indices.length; i += 3) [wrong.indices[i], wrong.indices[i + 1]] = [wrong.indices[i + 1], wrong.indices[i]]
  const turned = await run([[wrong, at()], [box(10, 10, 10), at(9)]])
  near(turned.pairs[0].volume, 100, 1e-2)
})

test('a part that fills the cavity of a hollow one is no overlap', async () => {
  // a box with a box-shaped cavity: the outer shell and, turned inside out, the inner one
  const outer = box(20, 20, 20)
  const inner = box(10, 10, 10)
  for (let i = 0; i < inner.indices.length; i += 3) [inner.indices[i], inner.indices[i + 1]] = [inner.indices[i + 1], inner.indices[i]]
  const shift = outer.positions.length / 3
  const hollow = { positions: Float32Array.from([...outer.positions, ...inner.positions]), indices: Uint32Array.from([...outer.indices, ...[...inner.indices].map((i) => i + shift)]) }
  const turn = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.3, 0.5, 0.7))
  assert.equal((await run([[hollow, turn], [box(10, 10, 10), turn]])).pairs.length, 0)
  const big = await run([[hollow, turn], [box(12, 10, 10), turn]])
  near(big.pairs[0].volume, 200, 1e-1)
})

test('parts that are no closed solids are named, also when they meet nothing', async () => {
  const open = box(10, 10, 10)
  open.indices = open.indices.slice(6) // one side is missing
  const r = await run([[box(10, 10, 10), at()], [open, at(5)], [open, at(100)], [{ positions: new Float32Array(0), indices: null }, at()]])
  assert.deepEqual(r.open, [1, 2, 3])
  assert.equal(r.checked, 1)
  assert.equal(r.pairs.length, 0)
  assert.deepEqual((await run([])).pairs, [])
})

test('the largest overlap comes first, and an unsure one never stands before a sure one', async () => {
  const r = await run([[ring(12, 5, 20, 24), at()], [ring(5, 0, 20, 24, Math.PI / 24), at()], [box(4, 4, 4), at(100)], [box(4, 4, 4), at(103)], [box(4, 4, 4), at(101, 20)], [box(4, 4, 4), at(102, 20)]])
  assert.deepEqual(r.pairs.map((p) => [p.a, p.b]), [[4, 5], [2, 3], [0, 1]])
})

test('every solid that came out is freed: after an answer, after Cancel, also with an open part among them', async () => {
  const live = new Set()
  let made = 0
  const keep = (x) => {
    for (const o of [x].flat()) {
      live.add(o)
      made++
    }
    return x
  }
  const proto = Object.getPrototypeOf(M.Manifold.prototype) // the solids hang on this one: M.Manifold is a wrapper around the real class
  const { intersect, decompose } = proto
  const free = proto.delete
  const { ofMesh } = M.Manifold
  proto.intersect = function (o) { return keep(intersect.call(this, o)) }
  proto.decompose = function () { return keep(decompose.call(this)) }
  proto.delete = function () {
    live.delete(this)
    return free.call(this)
  }
  M.Manifold.ofMesh = (m) => keep(ofMesh(m))
  try {
    const open = box(10, 10, 10)
    open.indices = open.indices.slice(6)
    const list = [...Array.from({ length: 12 }, (_, i) => [box(10, 10, 10), at(i * 0.5)]), [open, at(1)], [box(1, 1, 1), at(500)]]
    const r = await run(list)
    assert.equal(r.pairs.length, 66)
    assert.ok(made > 140, `the counters see the solids (${made})`)
    assert.equal(live.size, 0, 'after an answer')
    let calls = 0
    await assert.rejects(run(list, { progress() {}, isCancelled: () => ++calls > 30 }), /cancelled/)
    assert.equal(live.size, 0, 'after Cancel')
  } finally {
    Object.assign(proto, { intersect, decompose })
    delete proto.delete
    if (proto.delete !== free) proto.delete = free
    M.Manifold.ofMesh = ofMesh
  }
})

test('the sweep finds the same pairs as trying every pair', () => {
  let seed = 3
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const boxes = Array.from({ length: 200 }, () => {
    const min = [random() * 50, random() * 50, random() * 50]
    return { min, max: min.map((v) => v + random() * 12) }
  })
  const all = []
  for (let i = 0; i < 200; i++) for (let j = i + 1; j < 200; j++) if ([0, 1, 2].every((k) => boxes[i].max[k] > boxes[j].min[k] && boxes[j].max[k] > boxes[i].min[k])) all.push([i, j])
  assert.ok(all.length > 50)
  assert.deepEqual(meetingPairs(boxes), all)
})

// ---------- the scene side ----------
function scene() {
  const modelRoot = new THREE.Group()
  modelRoot.rotation.x = -Math.PI / 2 // "Z is up"
  const model = new THREE.Group()
  modelRoot.add(model)
  const parts = []
  const add = (obj, kind = 'mesh') => {
    model.add(obj)
    parts.push({ obj, kind, name: obj.name })
    return obj
  }
  return { modelRoot, model, parts, add, A: { modelRoot, getModel: () => model, getParts: () => parts } }
}

test('the scene: hidden parts are left out, points and animated shapes are counted, every instance is a body, one geometry is copied once', async () => {
  const s = scene()
  const g = new THREE.BoxGeometry(10, 10, 10)
  s.add(new THREE.Mesh(g))
  s.add(new THREE.Mesh(g)).position.set(0, 0, 9)
  s.add(new THREE.Mesh(g)).visible = false
  s.add(new THREE.Points(new THREE.BufferGeometry()), 'points')
  const many = s.add(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 2))
  many.setMatrixAt(0, at(50, 0, 0))
  many.setMatrixAt(1, at(50.5, 0, 0))
  const c = collectBodies(s.A)
  assert.equal(c.meshes.length, 2)
  assert.deepEqual(c.bodies.map((b) => b.part), [0, 1, 4, 4])
  assert.equal(c.others, 1)
  const r = await findOverlaps(M, c, quiet)
  assert.deepEqual(r.pairs.map((p) => [p.a, p.b]), [[0, 1], [4, 4]])
  near(r.pairs[0].volume, 100, 1e-2)
  r.pairs[0].min.forEach((v, k) => near(v, [-5, -5, 4][k], 1e-4)) // in the model's own axes, not in the turned view
})

test('the mark hangs on the model root, not in the model, and gives its box in the view', () => {
  const s = scene()
  const mark = createOverlapMark(s.modelRoot)
  s.modelRoot.updateMatrixWorld(true)
  const b = mark.show({ min: [0, 0, 4], max: [1, 2, 5], shape: null })
  near(b.min.y, 4, 1e-6)
  near(b.max.y, 5, 1e-6)
  assert.equal(mark.object.parent, s.modelRoot)
  assert.equal(s.model.children.length, 0)
  mark.clear()
  assert.equal(s.modelRoot.children.length, 1)
})

test('the shared code fetches one thing only: the bundled kernel of this check', () => {
  const dir = new URL('../editor/shared/', import.meta.url)
  const own = "fetch(new URL('../vendor/manifold/manifold.wasm', import.meta.url))"
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const text = readFileSync(new URL(f, dir), 'utf8')
    if (f === 'overlap-core.js') assert.equal(text.split(own).length, 2, 'the kernel is fetched once, by a fixed relative path')
    assert.ok(!/\bfetch\s*\(/.test(text.split(own).join('')), `${f} fetches something`)
  }
})
