// Shared by 3D Model Viewer and STEP Viewer 3D (canonical copy: plugins/_shared; do not edit the copies in editor/shared).
// The scene side of the overlap check: hands the visible parts to the worker, and draws a found overlap in red over the model.
import * as THREE from 'three'
import { MAX_BODIES, MAX_MESH_BYTES } from './overlap-core.js'
import { runTask } from './tools-run.js'
import { captureScene, visibleInScene } from './scene-revision.js'

const COLOR = 0xe5342b

/** Why a part cannot be checked, or null. Points, lines, and meshes that a skeleton or a morph moves are not solids as they are stored. */
const cannot = (p) => (p.kind || 'mesh') !== 'mesh' || p.obj.isSkinnedMesh || Object.keys(p.obj.geometry.morphAttributes || {}).length > 0

/** { meshes, bodies, others } of the visible parts, in the model's own axes and unit (copies; nothing of the scene changes). */
export function collectBodies(A) {
  const parts = A.getParts()
  const steps = bodyCopies(A, A.getModel(), parts, parts.map((p) => visibleInScene(p.obj)))
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}

function* bodyCopies(A, model, parts, visible) {
  model.updateWorldMatrix(true, true)
  const inv = new THREE.Matrix4().copy(A.modelRoot.matrixWorld).invert()
  const meshes = []
  const bodies = []
  const known = new Map() // geometry -> index in meshes
  let others = 0
  let bytes = 0
  const v = new THREE.Vector3()
  const im = new THREE.Matrix4()
  for (const [part, p] of parts.entries()) {
    if ((part & 255) === 0) yield
    if (!visible[part]) continue
    if (cannot(p)) {
      others++
      continue
    }
    const count = p.obj.isInstancedMesh ? p.obj.count : 1
    if (!count) continue
    if (bodies.length + count > MAX_BODIES) throw new Error(`more than ${MAX_BODIES} parts`)
    const g = p.obj.geometry
    if (!known.has(g)) {
      const pos = g.getAttribute('position')
      bytes += 4 * (pos.count * 3 + (g.index?.count ?? 0))
      if (bytes > MAX_MESH_BYTES) throw new Error('the mesh data exceeds the memory limit for the fit check')
      const positions = new Float32Array(pos.count * 3)
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).toArray(positions, 3 * i)
        if ((i & 16383) === 16383) yield
      }
      known.set(g, meshes.length)
      meshes.push({ positions, indices: g.index ? Uint32Array.from(g.index.array) : null })
    }
    const mesh = known.get(g)
    const m = new THREE.Matrix4().multiplyMatrices(inv, A.homeOf ? A.homeOf(p.obj) : p.obj.matrixWorld) // where the part belongs, also while the parts are pulled apart
    if (!p.obj.isInstancedMesh) bodies.push({ mesh, part, matrix: m.toArray() })
    else {
      for (let i = 0; i < count; i++) {
        p.obj.getMatrixAt(i, im)
        bodies.push({ mesh, part, matrix: im.premultiply(m).toArray() })
        if ((i & 1023) === 1023) yield
      }
    }
  }
  return { meshes, bodies, others }
}

/** Looks for overlaps between the visible parts: { promise, cancel() }. The promise gives what findOverlaps gives, and `others`: the visible parts that are no meshes. */
export function overlapTask(A, { onProgress } = {}) {
  const scene = captureScene(A)
  const { model, parts, signal } = scene
  const visible = parts.map((p) => visibleInScene(p.obj))
  let cancelled = false
  let task = null
  const cancel = () => {
    cancelled = true
    task?.cancel()
  }
  signal.addEventListener('abort', cancel, { once: true })
  const checkCurrent = () => {
    if (cancelled || signal.aborted || A.getModel() !== model) throw new Error('cancelled')
  }
  const promise = (async () => {
    // Let the caller put the task in its cancel slot before any scene copying starts.
    await Promise.resolve()
    checkCurrent()
    scene.check()
    let last = Date.now()
    const steps = bodyCopies(A, model, parts, visible)
    let step = steps.next()
    while (!step.done) {
      checkCurrent()
      if (Date.now() - last >= 16) {
        await new Promise((resolve) => setTimeout(resolve))
        checkCurrent()
        scene.check()
        last = Date.now()
      }
      step = steps.next()
    }
    scene.check()
    const { meshes, bodies, others } = step.value
    const transfer = meshes.flatMap((m) => [m.positions.buffer, ...(m.indices ? [m.indices.buffer] : [])])
    task = runTask('overlaps', { meshes, bodies }, { transfer, onProgress })
    const result = await task.promise
    scene.check()
    return { ...result, others }
  })().finally(() => signal.removeEventListener('abort', cancel))
  return { promise, cancel }
}

/** The red body of one overlap. It hangs on the model's root (which turns with "Up is"), not in the model: it is no part, and no export has it. */
export function createOverlapMark(modelRoot) {
  let group = null
  const clear = () => {
    if (!group) return
    modelRoot.remove(group)
    group.traverse((o) => {
      o.geometry?.dispose()
      o.material?.dispose()
    })
    group = null
  }
  return {
    clear,
    get object() {
      return group
    },
    show(pair) {
      clear()
      group = new THREE.Group()
      group.name = 'overlap'
      if (pair.shape) {
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.BufferAttribute(pair.shape.slice(), 3))
        const body = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, opacity: 0.75, depthTest: false, depthWrite: false, side: THREE.DoubleSide }))
        body.renderOrder = 9
        group.add(body)
      }
      const box = new THREE.Box3(new THREE.Vector3(...pair.min), new THREE.Vector3(...pair.max))
      const frame = new THREE.Box3Helper(box, COLOR)
      frame.material.depthTest = false
      frame.renderOrder = 10
      group.add(frame)
      modelRoot.add(group)
      group.updateMatrixWorld(true)
      return box.clone().applyMatrix4(modelRoot.matrixWorld)
    }
  }
}

/** Points the camera at a box from the side it looks from now, with room around it. `diag`: the size of the model, so that a tiny spot does not fill the view. */
export function lookAtSpot({ camera, controls }, box, diag) {
  const c = box.getCenter(new THREE.Vector3())
  const d = Math.max(box.getSize(new THREE.Vector3()).length() * 2.5, diag * 0.15)
  const dir = camera.position.clone().sub(controls.target).normalize()
  controls.target.copy(c)
  camera.position.copy(c).addScaledVector(dir, d)
  controls.update()
}
