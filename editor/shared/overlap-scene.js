// Shared by 3D Model Viewer and STEP Viewer 3D (canonical copy: plugins/_shared; do not edit the copies in editor/shared).
// The scene side of the overlap check: hands the visible parts to the worker, and draws a found overlap in red over the model.
import * as THREE from 'three'
import { runTask } from './tools-run.js'

const COLOR = 0xe5342b

/** Why a part cannot be checked, or null. Points, lines, and meshes that a skeleton or a morph moves are not solids as they are stored. */
const cannot = (p) => (p.kind || 'mesh') !== 'mesh' || p.obj.isSkinnedMesh || Object.keys(p.obj.geometry.morphAttributes || {}).length > 0

/** { meshes, bodies, others } of the visible parts, in the model's own axes and unit (copies; nothing of the scene changes). */
export function collectBodies(A) {
  const parts = A.getParts()
  A.getModel().updateWorldMatrix(true, true)
  const inv = new THREE.Matrix4().copy(A.modelRoot.matrixWorld).invert()
  const meshes = []
  const bodies = []
  const known = new Map() // geometry -> index in meshes
  let others = 0
  const v = new THREE.Vector3()
  parts.forEach((p, part) => {
    if (!p.obj.visible) return
    if (cannot(p)) {
      others++
      return
    }
    const g = p.obj.geometry
    if (!known.has(g)) {
      const pos = g.getAttribute('position')
      const positions = new Float32Array(pos.count * 3)
      for (let i = 0; i < pos.count; i++) v.fromBufferAttribute(pos, i).toArray(positions, 3 * i)
      known.set(g, meshes.length)
      meshes.push({ positions, indices: g.index ? Uint32Array.from(g.index.array) : null })
    }
    const mesh = known.get(g)
    const m = new THREE.Matrix4().multiplyMatrices(inv, A.homeOf ? A.homeOf(p.obj) : p.obj.matrixWorld) // where the part belongs, also while the parts are pulled apart
    if (!p.obj.isInstancedMesh) bodies.push({ mesh, part, matrix: m.toArray() })
    else {
      const im = new THREE.Matrix4()
      for (let i = 0; i < p.obj.count; i++) {
        p.obj.getMatrixAt(i, im)
        bodies.push({ mesh, part, matrix: new THREE.Matrix4().multiplyMatrices(m, im).toArray() })
      }
    }
  })
  return { meshes, bodies, others }
}

/** Looks for overlaps between the visible parts: { promise, cancel() }. The promise gives what findOverlaps gives, and `others`: the visible parts that are no meshes. */
export function overlapTask(A, { onProgress } = {}) {
  const { meshes, bodies, others } = collectBodies(A)
  const transfer = meshes.flatMap((m) => [m.positions.buffer, ...(m.indices ? [m.indices.buffer] : [])])
  const task = runTask('overlaps', { meshes, bodies }, { transfer, onProgress })
  return { promise: task.promise.then((r) => ({ ...r, others })), cancel: () => task.cancel() }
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
