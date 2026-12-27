// Shared by the viewers. Adapters invalidate before changing the model, effective visibility, geometry or placement.
const revisions = new WeakMap()

export function invalidateSceneChecks(A) {
  const previous = revisions.get(A)
  revisions.delete(A)
  previous?.abort()
}

export function sceneCheckSignal(A) {
  if (!revisions.has(A)) revisions.set(A, new AbortController())
  return revisions.get(A).signal
}

export function checkCancelled(signal) {
  if (signal.aborted) throw new Error('cancelled')
}

/** Whether the object (and its ancestors) is visible. An export uses its own visibility flag for the leaf. */
export function visibleInScene(obj) {
  for (let node = obj; node; node = node.parent) if (!node.visible) return false
  return true
}

/** Defensive guard for adapters that have not yet wired mutation notifications. */
export function captureScene(A) {
  const signal = sceneCheckSignal(A)
  const model = A.getModel()
  const parts = A.getParts().slice()
  model.updateWorldMatrix(true, true)
  const snapshots = parts.map((p) => {
    const { obj } = p
    const geometry = obj.geometry
    const position = geometry?.getAttribute('position')
    const index = geometry?.index
    const instanceMatrix = obj.instanceMatrix
    const version = (attr) => attr?.isInterleavedBufferAttribute ? attr.data.version : attr?.version
    const versions = [version(position), version(index), version(instanceMatrix)]
    const shown = visibleInScene(obj)
    const world = obj.matrixWorld.clone()
    const count = instanceMatrix ? obj.count : 1
    return () => {
      obj.updateWorldMatrix(true, false)
      return p.obj === obj && obj.geometry === geometry && geometry?.getAttribute('position') === position && geometry?.index === index &&
        obj.instanceMatrix === instanceMatrix && (!instanceMatrix || obj.count === count) &&
        version(position) === versions[0] && version(index) === versions[1] && version(instanceMatrix) === versions[2] &&
        visibleInScene(obj) === shown && obj.matrixWorld.equals(world)
    }
  })
  const flags = parts.map((p) => p.visible)
  return {
    signal, model, parts,
    check() {
      checkCancelled(signal)
      const current = A.getParts()
      if (A.getModel() !== model || current.length !== parts.length ||
        parts.some((p, i) => p !== current[i] || p.visible !== flags[i] || !snapshots[i]())) throw new Error('cancelled')
    }
  }
}
