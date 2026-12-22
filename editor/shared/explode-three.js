// Shared by 3D Model Viewer and STEP Viewer 3D (canonical copy: plugins/_shared; do not edit the copies in editor/shared).
// Explode moves every part away from the middle of the model: a view only, the export always writes the parts where they belong.
import * as THREE from 'three'

/**
 * ctx: { getModel(), getParts() -> [{ obj }], modelRoot, slider (the range input, 0 to 100), onBefore(changed), onMoved(factor) }
 */
export function createExplode(ctx) {
  let base = null // part object -> { matrix, auto, position, center, inRoot } as the model was before it was pulled apart
  let factor = 0
  function set(f) {
    if (ctx.onBefore) ctx.onBefore(f !== factor)
    factor = f
    const parts = ctx.getParts()
    if (!ctx.getModel() || !parts.length) return
    if (!base) {
      if (f === 0) return
      base = new Map()
      ctx.modelRoot.updateMatrixWorld(true)
      const inv = new THREE.Matrix4().copy(ctx.modelRoot.matrixWorld).invert()
      for (const p of parts) {
        const g = p.obj.geometry
        if (!g.boundingBox) g.computeBoundingBox()
        base.set(p.obj, { matrix: p.obj.matrix.clone(), auto: p.obj.matrixAutoUpdate, position: p.obj.position.clone(), center: g.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(p.obj.matrixWorld), inRoot: new THREE.Matrix4().multiplyMatrices(inv, p.obj.matrixWorld) })
      }
    }
    const mid = new THREE.Vector3()
    for (const p of parts) mid.add(base.get(p.obj)?.center || new THREE.Vector3())
    mid.divideScalar(Math.max(1, parts.length))
    for (const p of parts) {
      const b = base.get(p.obj)
      if (!b) continue
      const off = b.center.clone().sub(mid).multiplyScalar(f * 1.2)
      const parent = p.obj.parent
      parent.updateWorldMatrix(true, false)
      const local = parent.worldToLocal(b.center.clone().add(off)).sub(parent.worldToLocal(b.center.clone()))
      if (b.auto) p.obj.position.copy(b.position).add(local)
      else p.obj.matrix.copy(b.matrix).premultiply(new THREE.Matrix4().makeTranslation(local.x, local.y, local.z))
      p.obj.matrixWorldNeedsUpdate = true
    }
    if (f === 0) base = null
    ctx.modelRoot.updateMatrixWorld(true)
    ctx.onMoved(f)
  }
  ctx.slider.oninput = (e) => set(Number(e.target.value) / 100)
  return {
    set,
    factor: () => factor,
    /** The world matrix a part has in the assembly, also while the parts are pulled apart. */
    home(obj) {
      const b = base && base.get(obj)
      return b ? new THREE.Matrix4().multiplyMatrices(ctx.modelRoot.matrixWorld, b.inRoot) : obj.matrixWorld // from the root: the parent may be a part that is moved itself
    },
    /** The parts are gone or replaced: nothing is moved back. */
    forget() {
      base = null
      factor = 0
      ctx.slider.value = '0'
    },
    /** Puts the model back together, slider included. */
    collapse() {
      if (!factor) return
      ctx.slider.value = '0'
      set(0)
    },
    /** Runs fn on the assembled model: what is written to a file never has the parts pulled apart. */
    async assembled(fn) {
      const f = factor
      const m = ctx.getModel()
      if (f) set(0)
      try {
        return await fn()
      } finally {
        if (f && ctx.getModel() === m) set(f) // not for a model that replaced this one meanwhile
      }
    }
  }
}
