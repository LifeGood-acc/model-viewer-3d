// Tests for the overlap check (editor/shared/overlap-core.js, overlap-scene.js) with the vendored Manifold and three.js, in Node. Same file in both plugins.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { register } from 'node:module'

const vendor = new URL('../editor/vendor/three.module.js', import.meta.url).href
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) { if (s === 'three') return { url: ${JSON.stringify(vendor)}, shortCircuit: true }; return next(s, c) }`))
const THREE = await import(vendor)
const { findOverlaps, loadManifold, meetingPairs } = await import('../editor/shared/overlap-core.js')
const { collectBodies, createOverlapMark, overlapTask } = await import('../editor/shared/overlap-scene.js')
const { invalidateSceneChecks } = await import('../editor/shared/scene-revision.js')
const { weldExact } = await import('../editor/shared/export.js')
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
  const { fromMesh } = M.ExecutionContext.prototype
  proto.intersect = function (o) { return keep(intersect.call(this, o)) }
  proto.decompose = function () { return keep(decompose.call(this)) }
  proto.delete = function () {
    live.delete(this)
    return free.call(this)
  }
  M.ExecutionContext.prototype.fromMesh = function (m) { return keep(fromMesh.call(this, m)) }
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
    M.ExecutionContext.prototype.fromMesh = fromMesh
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

test('a large sparse assembly checks every repeated solid and still reports the one intersection', async () => {
  const mesh = box(1, 1, 1)
  const bodies = Array.from({ length: 1500 }, (_, part) => ({ mesh: 0, part, matrix: at(0, part * 2, 0).toArray() }))
  bodies.at(-1).matrix = at(0, 0.5, 0).toArray()
  const r = await findOverlaps(M, { meshes: [mesh], bodies }, quiet)
  assert.equal(r.checked, bodies.length)
  assert.deepEqual(r.open, [])
  assert.deepEqual(r.pairs.map(({ a, b }) => [a, b]), [[0, bodies.length - 1]])
  near(r.pairs[0].volume, 0.5, 1e-3)
})

test('a dense sweep keeps a bounded number of solids, and a kernel failure rejects the whole check', async () => {
  const mesh = box(1, 1, 1)
  const bodies = Array.from({ length: 90 }, (_, part) => ({ mesh: 0, part, matrix: at(part / 1000).toArray() }))
  const proto = Object.getPrototypeOf(M.Manifold.prototype)
  const { intersect, delete: free } = proto
  const { fromMesh } = M.ExecutionContext.prototype
  const live = new Set()
  let peak = 0
  let calls = 0
  M.ExecutionContext.prototype.fromMesh = function (m) {
    const body = fromMesh.call(this, m)
    live.add(body)
    peak = Math.max(peak, live.size)
    return body
  }
  proto.delete = function () {
    live.delete(this)
    return free.call(this)
  }
  proto.intersect = function (other) {
    if (++calls === 90) throw new Error('test kernel failure')
    return intersect.call(this, other)
  }
  try {
    await assert.rejects(findOverlaps(M, { meshes: [mesh], bodies }, quiet), /test kernel failure/)
    assert.equal(calls, 90)
    assert.ok(peak <= 66 && peak > 1, `live solids peaked at ${peak}`)
    assert.equal(live.size, 0)
  } finally {
    M.ExecutionContext.prototype.fromMesh = fromMesh
    proto.delete = free
    proto.intersect = intersect
  }
})

test('a crossing array of bars is refused before a large Boolean can allocate intersections', async () => {
  const count = 100
  const geometry = new THREE.BoxGeometry(count * 2, 1, 1).toNonIndexed()
  const bar = geometry.getAttribute('position').array
  const positions = new Float32Array(bar.length * count)
  for (let i = 0; i < count; i++) {
    positions.set(bar, i * bar.length)
    for (let j = 1; j < bar.length; j += 3) positions[i * bar.length + j] += i * 2 - count + 1
  }
  const grid = { positions, indices: null }
  const proto = Object.getPrototypeOf(M.Manifold.prototype)
  const { intersect } = proto
  let called = false
  proto.intersect = function (other) {
    called = true
    return intersect.call(this, other)
  }
  try {
    await assert.rejects(run([[grid, at()], [grid, new THREE.Matrix4().makeRotationZ(Math.PI / 2)]]), /spatial candidate limit/)
    assert.equal(called, false)
  } finally {
    proto.intersect = intersect
  }
})

test('rotated dense boxes distinguish separation, contact and a small penetration', async () => {
  const mesh = meshOf(new THREE.BoxGeometry(1, 1, 1, 1, 120, 120))
  const rotation = new THREE.Matrix4().makeRotationZ(Math.PI / 4)
  const placed = (x) => rotation.clone().multiply(at(x))
  const separated = await run([[mesh, rotation], [mesh, placed(1.001)]])
  const touching = await run([[mesh, rotation], [mesh, placed(1)]])
  assert.equal(separated.checked, 2)
  assert.deepEqual(separated.pairs, [])
  assert.equal(touching.checked, 2)
  assert.deepEqual(touching.pairs, [])
  const small = await run([[mesh, rotation], [mesh, placed(0.999)]])
  assert.deepEqual(small.open, [])
  assert.equal(small.pairs.length, 1)
  assert.equal(small.pairs[0].sure, true)
  near(small.pairs[0].volume, 0.001, 2e-6)
})

function bakedBox(center, segments, height = 1, depth = 1, z = 0) {
  const mesh = meshOf(new THREE.BoxGeometry(1, height, depth, 1, segments, segments))
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const x = mesh.positions[i] + center
    const y = mesh.positions[i + 1]
    mesh.positions[i] = x - y
    mesh.positions[i + 1] = x + y
    mesh.positions[i + 2] += z
  }
  return mesh
}

test('baked 128×128 contact and penetration are independent of operand order and other overlaps', async () => {
  const baked = (center) => [bakedBox(center, 128), at()]
  const left = baked(-0.5)
  const separateHit = [[box(2, 2, 2), at(8)], [box(2, 2, 2), at(9)]]
  for (const gap of [0, 1 / 1024, -1 / 1024]) {
    const right = baked(0.5 + gap)
    for (const pair of [[left, right], [right, left]]) {
      const r = await run([...pair, ...separateHit])
      assert.equal(r.checked, 4)
      assert.deepEqual(r.open, [])
      assert.deepEqual(r.pairs.map(({ a, b }) => [a, b]), gap < 0 ? [[2, 3], [0, 1]] : [[2, 3]])
      near(r.pairs[0].volume, 4, 1e-4)
      if (gap < 0) {
        assert.equal(r.pairs[1].sure, true)
        near(r.pairs[1].volume, -2 * gap, 5e-6)
      }
    }
  }
})

test('disconnected intersections keep both volumes within the decomposition budget and reject beyond it', async () => {
  const gap = 1 / 1024
  const combined = (center, segments) => {
    const big = bakedBox(center, segments)
    const small = bakedBox(center, 1, 0.5, 0.25, 0.75)
    const positions = new Float32Array(big.positions.length + small.positions.length)
    positions.set(big.positions)
    positions.set(small.positions, big.positions.length)
    const indices = new Uint32Array(big.indices.length + small.indices.length)
    indices.set(big.indices)
    indices.set(small.indices.map((i) => i + big.positions.length / 3), big.indices.length)
    return [{ positions, indices }, at()]
  }
  // Keep the snapping grid from the dense single-shell fixture above.
  const separateHit = [[box(2, 2, 2), at(8)], [box(2, 2, 2), at(9)]]
  const list = (segments) => [combined(-0.5, segments), combined(0.5 - gap, segments), ...separateHit]
  const result = await run(list(1))
  assert.deepEqual(result.pairs.map(({ a, b }) => [a, b]), [[2, 3], [0, 1]])
  near(result.pairs[1].volume, 2 * gap * (1 + 0.5 * 0.25), 5e-6)
  near(result.pairs[1].max[2], 0.5, 5e-6) // the highlighted bounds are for the larger shell
  await assert.rejects(run(list(128)), /limit for decomposition/)
})

test('an open dense operand cannot suppress an independent collision in the assembly', async () => {
  const geometry = new THREE.BoxGeometry(1, 1, 1, 1, 120, 120)
  const mesh = meshOf(geometry)
  const farCap = geometry.groups.find((g) => g.materialIndex === 1)
  assert.ok(farCap.count > 0)
  const indices = new Uint32Array(mesh.indices.length - farCap.count)
  indices.set(mesh.indices.subarray(0, farCap.start))
  indices.set(mesh.indices.subarray(farCap.start + farCap.count), farCap.start)
  const open = { positions: mesh.positions, indices }
  const rotation = new THREE.Matrix4().makeRotationZ(Math.PI / 4)
  const unrelated = [[box(2, 2, 2), at(8)], [box(2, 2, 2), at(9)]]
  for (const other of [rotation.clone().multiply(at(1)), rotation.clone()]) {
    // The second case has too many coincident surface candidates and cannot use the support plane shortcut.
    const r = await run([[mesh, rotation], [open, other], ...unrelated])
    assert.deepEqual(r.open, [1])
    assert.equal(r.checked, 3)
    assert.deepEqual(r.pairs.map(({ a, b }) => [a, b]), [[2, 3]])
    near(r.pairs[0].volume, 4, 1e-4)
  }
})

test('ordinary tessellated spheres can be separated, intersecting or fully contained', async () => {
  const ico = new THREE.IcosahedronGeometry(1)
  const welded = weldExact(Float32Array.from(ico.getAttribute('position').array, (v) => v + 0))
  const vertices = Array.from({ length: welded.positions.length / 3 }, (_, i) => new THREE.Vector3().fromArray(welded.positions, 3 * i))
  let indices = welded.indices
  for (let level = 0; level < 3; level++) {
    const edges = new Map()
    const next = new Uint32Array(4 * indices.length)
    const middle = (a, b) => {
      const key = `${Math.min(a, b)}:${Math.max(a, b)}`
      if (!edges.has(key)) {
        edges.set(key, vertices.length)
        vertices.push(vertices[a].clone().add(vertices[b]).normalize())
      }
      return edges.get(key)
    }
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = indices.subarray(i, i + 3)
      const ab = middle(a, b), bc = middle(b, c), ca = middle(c, a)
      next.set([a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca], 4 * i)
    }
    indices = next
  }
  const mesh = { positions: Float32Array.from(vertices.flatMap((v) => v.toArray())), indices }
  assert.equal(indices.length / 3, 1280)
  const separated = await run([[mesh, at()], [mesh, at(1.5, 1.5)]])
  assert.equal(separated.checked, 2)
  assert.deepEqual(separated.pairs, [])
  const intersects = await run([[mesh, at()], [mesh, at(0.75)]])
  assert.equal(intersects.pairs.length, 1)
  assert.ok(intersects.pairs[0].sure && intersects.pairs[0].volume > 1)
  const inside = await run([[mesh, at()], [mesh, new THREE.Matrix4().makeScale(0.4, 0.4, 0.4)]])
  assert.equal(inside.pairs.length, 1)
  assert.ok(inside.pairs[0].sure && inside.pairs[0].volume > 0.2)
})

test('an oversized pair is rejected before either of its large solids is built', async () => {
  const mesh = meshOf(new THREE.BoxGeometry(1, 1, 1, 170, 170, 64))
  assert.ok(mesh.indices.length / 3 > 200000)
  const { fromMesh } = M.ExecutionContext.prototype
  let built = 0
  M.ExecutionContext.prototype.fromMesh = function (source) {
    built++
    return fromMesh.call(this, source)
  }
  try {
    await assert.rejects(run([[mesh, at()], [mesh, at(0.25)]]), /fit operand budget/)
    assert.equal(built, 0)
  } finally {
    M.ExecutionContext.prototype.fromMesh = fromMesh
  }
})

test('a large intersection mesh is freed before decomposition', async () => {
  const proto = Object.getPrototypeOf(M.Manifold.prototype)
  const { intersect, decompose, delete: free } = proto
  let intersection
  let freed = false
  let decomposed = false
  proto.intersect = function (other) {
    intersection = intersect.call(this, other)
    intersection.numTri = () => 60001
    return intersection
  }
  proto.decompose = function () {
    decomposed = true
    return decompose.call(this)
  }
  proto.delete = function () {
    if (this === intersection) freed = true
    return free.call(this)
  }
  try {
    await assert.rejects(run([[box(2, 2, 2), at()], [box(2, 2, 2), at(1)]]), /limit for decomposition/)
    assert.ok(freed)
    assert.equal(decomposed, false)
  } finally {
    Object.assign(proto, { intersect, decompose, delete: free })
  }
})

test('a fit check can be invalidated before it sends its scene copy to the worker', async () => {
  const s = scene()
  const obj = s.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)))
  const hidden = overlapTask(s.A)
  obj.visible = false
  await assert.rejects(hidden.promise, /cancelled/)
  const stopped = overlapTask(s.A)
  stopped.cancel()
  await assert.rejects(stopped.promise, /cancelled/)
})

test('a hidden parent excludes the part, and a revision change terminates an already-started fit worker', async () => {
  const s = scene()
  const group = new THREE.Group()
  const obj = s.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)))
  s.model.add(group)
  group.add(obj)
  group.visible = false
  assert.equal(collectBodies(s.A).bodies.length, 0)
  group.visible = true
  const original = globalThis.Worker
  let started
  const sent = new Promise((resolve) => { started = resolve })
  globalThis.Worker = class extends EventTarget {
    constructor() {
      super()
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: { type: 'ready' } })))
    }

    postMessage() { started(this) }

    terminate() { this.stopped = true }
  }
  try {
    const fit = overlapTask(s.A)
    const worker = await sent
    group.visible = false
    invalidateSceneChecks(s.A)
    group.visible = true
    invalidateSceneChecks(s.A)
    await assert.rejects(fit.promise, /cancelled/)
    assert.equal(worker.stopped, true)
  } finally {
    globalThis.Worker = original
  }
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
