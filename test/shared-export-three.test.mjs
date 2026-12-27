// Tests for collectParts (editor/shared/export-three.js) with the vendored three.js, in Node. Same file in both plugins.
import test from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'

const vendor = new URL('../editor/vendor/three.module.js', import.meta.url).href
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) { if (s === 'three') return { url: ${JSON.stringify(vendor)}, shortCircuit: true }; return next(s, c) }`))
const THREE = await import(vendor)
const { collectParts, exportPlacedMesh } = await import('../editor/shared/export-three.js')
const { writeSTL, writeOBJ } = await import('../editor/shared/export.js')
const { initExportUi } = await import('../editor/shared/export-ui.js')

// a unit tetrahedron with outward normals computed from the winding
function tetra(material) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]), 3))
  g.setIndex([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3])
  g.computeVertexNormals()
  return new THREE.Mesh(g, material)
}
const part = (obj, extra = {}) => ({ obj, kind: 'mesh', name: 'T', orig: obj.material, visible: true, ...extra })
const root = () => new THREE.Group()
const approx = (a, b, eps = 1e-5) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`)

test('the view rotation ("Up is") is taken off: the copy is in the file axes, then turned to the wanted up', () => {
  const modelRoot = root()
  modelRoot.rotation.x = -Math.PI / 2 // the viewer's +Z up
  const mesh = tetra(new THREE.MeshStandardMaterial())
  modelRoot.add(mesh)
  modelRoot.updateMatrixWorld(true)
  const keep = collectParts([part(mesh)], modelRoot, { fileUp: 'z', target: 'keep' }).parts[0]
  assert.deepEqual([...keep.positions.slice(9, 12)].map((v) => Math.round(v * 1e5) / 1e5), [0, 0, 1], 'the file coordinates')
  const toY = collectParts([part(mesh)], modelRoot, { fileUp: 'z', target: 'y' }).parts[0]
  assert.deepEqual([...toY.positions.slice(9, 12)].map((v) => Math.round(v * 1e5) / 1e5), [0, 1, 0], 'Z up turned to Y up')
})

test('a mirrored part keeps its outside outside: winding swapped, normals not negated', () => {
  const modelRoot = root()
  const mesh = tetra(new THREE.MeshStandardMaterial())
  mesh.scale.x = -1
  modelRoot.add(mesh)
  const [p] = collectParts([part(mesh)], modelRoot, { withNormals: true }).parts
  assert.deepEqual([...p.indices.slice(0, 3)], [0, 1, 2], 'the first triangle (0,2,1) is written (0,1,2)')
  const n = (i) => [p.normals[3 * i], p.normals[3 * i + 1], p.normals[3 * i + 2]]
  const plain = tetra(new THREE.MeshStandardMaterial())
  const [q] = collectParts([part(plain)], (() => { const r = root(); r.add(plain); return r })(), { withNormals: true }).parts
  const o = (i) => [q.normals[3 * i], q.normals[3 * i + 1], q.normals[3 * i + 2]]
  for (let i = 0; i < 4; i++) {
    approx(n(i)[0], -o(i)[0]) // mirrored in x: the x part of every normal changes sign, nothing else
    approx(n(i)[1], o(i)[1])
    approx(n(i)[2], o(i)[2])
  }
  // geometric check: the winding normal of every triangle agrees with the stored normals (both outward)
  for (let t = 0; t < p.indices.length / 3; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => p.indices[3 * t + k])
    const P = (i) => new THREE.Vector3(p.positions[3 * i], p.positions[3 * i + 1], p.positions[3 * i + 2])
    const face = new THREE.Vector3().crossVectors(P(b).sub(P(a)), P(c).sub(P(a)))
    const stored = new THREE.Vector3(...n(a))
    assert.ok(face.dot(stored) > 0, `triangle ${t}: winding and normal agree`)
  }
})

test('a mirrored part without an index still gets one (to swap the winding)', () => {
  const modelRoot = root()
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3))
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial())
  mesh.scale.y = -1
  modelRoot.add(mesh)
  const [p] = collectParts([part(mesh)], modelRoot).parts
  assert.deepEqual([...p.indices], [0, 2, 1])
})

test('colors: vertex colors become sRGB bytes, a real material color is kept, the viewer\'s own gray is not data', () => {
  const modelRoot = root()
  const m1 = tetra(new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(1, 0, 0, THREE.SRGBColorSpace) }))
  const m2 = tetra(new THREE.MeshStandardMaterial({ color: 0xc8ccd2 }))
  m2.material.userData.generic = true
  const m3 = tetra(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true }))
  m3.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(0.2140411404), 3)) // linear 0.214 is sRGB 128
  for (const m of [m1, m2, m3]) modelRoot.add(m)
  const { parts } = collectParts([part(m1), part(m2), part(m3)], modelRoot)
  assert.deepEqual(parts[0].color, [255, 0, 0])
  assert.equal(parts[1].color, null)
  assert.equal(parts[2].color, null, 'vertex colors define the color, not the white material')
  assert.ok(Math.abs(parts[2].colors[0] - 128) <= 1, `sRGB byte ${parts[2].colors[0]}`)
})

test('hidden parts are left out unless asked for; lines are never exported', () => {
  const modelRoot = root()
  const a = tetra(new THREE.MeshStandardMaterial())
  const b = tetra(new THREE.MeshStandardMaterial())
  modelRoot.add(a, b)
  const list = [part(a), part(b, { visible: false }), part(b, { kind: 'lines' })]
  const r = collectParts(list, modelRoot, { visibleOnly: true })
  assert.equal(r.parts.length, 1)
  assert.equal(r.hidden, 1)
  assert.equal(collectParts(list, modelRoot, { visibleOnly: false }).parts.length, 2)
})

test('GLB GPU instances export their placed triangles to STL and OBJ, including a mirrored copy', async () => {
  const modelRoot = root()
  modelRoot.rotation.x = -Math.PI / 2
  const base = tetra(new THREE.MeshStandardMaterial())
  const mesh = new THREE.InstancedMesh(base.geometry, base.material, 2)
  const group = new THREE.Group()
  group.position.set(1, 2, 3)
  modelRoot.add(group)
  group.add(mesh)
  mesh.position.x = 2
  mesh.setMatrixAt(0, new THREE.Matrix4())
  mesh.setMatrixAt(1, new THREE.Matrix4().makeRotationZ(Math.PI / 2).scale(new THREE.Vector3(-2, 3, 4)).setPosition(10, 0, 0))
  const copies = collectParts([part(mesh)], modelRoot, { withNormals: true }).parts
  assert.equal(copies.length, 2)
  const placed = [[3, 2, 3, 4, 2, 3, 3, 3, 3, 3, 2, 4], [13, 2, 3, 13, 0, 3, 10, 2, 3, 13, 2, 7]]
  copies.forEach((p, i) => [...p.positions].forEach((value, k) => approx(value, placed[i][k])))
  assert.deepEqual([...copies[0].indices.slice(0, 3)], [0, 2, 1])
  assert.deepEqual([...copies[1].indices.slice(0, 3)], [0, 1, 2])
  const stl = new DataView(writeSTL(copies).buffer)
  assert.equal(stl.getUint32(80, true), 8)
  assert.deepEqual([0, 4, 8].map((o) => stl.getFloat32(84 + 4 * 50 + 12 + o, true)), [13, 2, 3])
  const obj = new TextDecoder().decode(writeOBJ(copies)).split('\n')
  assert.equal(obj.filter((line) => line.startsWith('f ')).length, 8)
  assert.ok(obj.includes('f 5 6 7'))
  assert.ok(obj.some((line) => line.startsWith('v 13 2 7')))
  assert.deepEqual(await exportPlacedMesh('stl', [part(mesh)], modelRoot), writeSTL(copies))
  assert.deepEqual(await exportPlacedMesh('obj', [part(mesh)], modelRoot), writeOBJ(copies))
  mesh.visible = false // the viewer's size filter only changes this flag
  assert.equal(collectParts([part(mesh)], modelRoot).parts.length, 2)
  group.visible = false
  assert.equal(collectParts([part(mesh)], modelRoot).parts.length, 0)
  await assert.rejects(exportPlacedMesh('obj', [part(mesh)], modelRoot), /none/)
  assert.deepEqual(await exportPlacedMesh('obj', [part(mesh)], modelRoot, { visibleOnly: false }), writeOBJ(copies))
  group.visible = true
  const hidden = collectParts([part(mesh, { visible: false })], modelRoot)
  assert.deepEqual(hidden, { parts: [], hidden: 1 })
  assert.equal(collectParts([part(mesh, { visible: false })], modelRoot, { visibleOnly: false }).parts.length, 2)
  mesh.count = 0
  assert.equal(collectParts([part(mesh)], modelRoot).parts.length, 0)
})

test('large copies are checked before reading positions or instance matrices', async () => {
  const modelRoot = root()
  const geo = new THREE.BufferGeometry()
  const pos = new THREE.Float32BufferAttribute(new Float32Array(2700), 3)
  pos.getX = () => assert.fail('an oversized export attempted a vertex read')
  geo.setAttribute('position', pos)
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial(), 90000)
  mesh.getMatrixAt = () => assert.fail('an oversized export attempted a placement read')
  modelRoot.add(mesh)
  await assert.rejects(exportPlacedMesh('stl', [part(mesh)], modelRoot), /output memory limit/)
  await assert.rejects(exportPlacedMesh('obj', [part(mesh)], modelRoot), /output memory limit/)
  assert.throws(() => collectParts([part(mesh)], modelRoot), /copy memory limit/)
})

test('an accepted instanced mesh export can be cancelled after it starts', async () => {
  const modelRoot = root()
  const base = tetra(new THREE.MeshBasicMaterial())
  const mesh = new THREE.InstancedMesh(base.geometry, base.material, 128)
  modelRoot.add(mesh)
  for (const format of ['stl', 'obj']) {
    let probes = 0
    await assert.rejects(exportPlacedMesh(format, [part(mesh)], modelRoot, { isCancelled: () => ++probes === 20 }), /cancelled/)
    assert.equal(probes, 20)
  }
})

test('a g820 OBJ fits according to encoded bytes even when its size estimate does not', async () => {
  const modelRoot = root()
  const geometry = new THREE.PlaneGeometry(820, 820, 820, 820)
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
  mesh.material.userData.generic = true
  modelRoot.add(mesh)
  const maxOutputBytes = 64 * 1024 * 1024
  const obj = await exportPlacedMesh('obj', [part(mesh, { name: 'G' })], modelRoot, { maxOutputBytes })
  let triangles = 0
  for (let i = 1; i + 1 < obj.length; i++) {
    if (obj[i - 1] === 10 && obj[i] === 102 && obj[i + 1] === 32) triangles++
  }
  assert.equal(triangles, 2 * 820 * 820)
  assert.ok(obj.byteLength < maxOutputBytes)
})

test('OBJ enforces the actual byte limit, including UTF-8 names, without returning partial bytes', async () => {
  const modelRoot = root()
  const mesh = tetra(new THREE.MeshBasicMaterial())
  modelRoot.add(mesh)
  const parts = [part(mesh, { name: 'Géométrie' })]
  const expected = writeOBJ(collectParts(parts, modelRoot).parts)
  await assert.rejects(exportPlacedMesh('obj', parts, modelRoot, { maxOutputBytes: expected.byteLength - 1 }), /output memory limit/)
  assert.deepEqual(await exportPlacedMesh('obj', parts, modelRoot, { maxOutputBytes: expected.byteLength }), expected)
})

test('export keeps the same positions, indices and colors across yielded placements', async () => {
  const modelRoot = root()
  const base = tetra(new THREE.MeshBasicMaterial())
  const mesh = new THREE.InstancedMesh(base.geometry, base.material, 2)
  mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(3, 0, 0))
  const color = new THREE.Float32BufferAttribute(new Float32Array(12).fill(0.25), 3)
  base.geometry.setAttribute('color', color)
  modelRoot.add(mesh)
  const parts = [part(mesh)]
  const initial = writeOBJ(collectParts(parts, modelRoot).parts)
  const pos = base.geometry.getAttribute('position')
  const { index } = base.geometry
  let probes = 0
  const out = await exportPlacedMesh('obj', parts, modelRoot, {
    isCancelled() {
      // The first and second copy checkpoints follow the initial and post-snapshot checks.
      if (++probes === 4) {
        pos.setX(0, 2)
        color.setX(0, 1)
        index.setX(0, 1)
        index.setX(2, 0)
      }
      return false
    }
  })
  assert.ok(probes >= 4)
  assert.deepEqual(out, initial)
  assert.notDeepEqual(writeOBJ(collectParts(parts, modelRoot).parts), initial)
})

test('the dialog offers cancellation for opted-in builders and discards a late result', async () => {
  const original = globalThis.document
  try {
    for (const [format, extra, offered] of [
      ['glb', { cancellableMeshFormats: ['glb', 'ply', '3mf'] }, true],
      ['ply', { cancellableMeshFormats: ['glb', 'ply', '3mf'] }, true],
      ['3mf', { cancellableMeshFormats: ['glb', 'ply', '3mf'] }, true],
      ['3mf', {}, false]
    ]) {
      const elements = new Map()
      const get = (id) => {
        if (!elements.has(id)) elements.set(id, { options: [], append() {}, replaceChildren() {} })
        return elements.get(id)
      }
      get('ex-format').value = format
      globalThis.document = { getElementById: get, createElement: () => ({}), documentElement: { dataset: {} } }
      let received
      const started = new Promise((resolve) => { received = resolve })
      let complete
      const pending = new Promise((resolve) => { complete = resolve })
      let calls = 0
      initExportUi({
        ...extra, t: (key) => key, hasModel: () => true, glLost: () => false, currentName: () => 'model.step',
        counts: () => ({ tris: 1, verts: 3, points: 0 }), nextFrame() {}, exportable: () => true, requestRender() {},
        async buildMesh(fmt, { setCancel, isCancelled }) {
          assert.equal(fmt, format)
          setCancel(() => calls++)
          received(isCancelled)
          return pending
        }
      })
      const made = get('b-ex-make').onclick()
      const isCancelled = await started
      assert.equal(get('b-ex-cancel').hidden, !offered)
      if (offered) {
        get('b-ex-cancel').onclick()
        assert.equal(calls, 1)
        assert.equal(isCancelled(), true)
      }
      complete(Uint8Array.of(1, 2, 3))
      await made
      assert.equal(get('b-ex-save').disabled, offered)
    }
  } finally {
    globalThis.document = original
  }
})
