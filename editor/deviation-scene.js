import { BufferAttribute, BufferGeometry, Color, Matrix4, Points, PointsMaterial, Vector3 } from 'three'
import { MAX_FACES, MAX_VERTICES } from './deviation.js'

export const MAP_LOW = '#2563eb'
export const MAP_HIGH = '#ef4823'

export function deviationGeometry(root, { respectMirroring = false } = {}) {
  if (root.userData.animations?.length || root.userData.isSplat) throw new Error('kind')
  root.updateWorldMatrix(true, true)
  const inv = root.parent.matrixWorld.clone().invert()
  const matrix = new Matrix4()
  const v = new Vector3()
  const parts = []
  let kind
  let vertices = 0
  let faces = 0
  // All geometry is measured, including hidden parts. Placement, turntable and view rotation are outside the file frame.
  root.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isLine)) return
    const g = o.geometry
    const pos = g?.getAttribute('position')
    if (!pos?.count) return
    const type = o.isMesh ? 'mesh' : o.isPoints ? 'points' : 'lines'
    if (type === 'lines' || o.isInstancedMesh || o.isSkinnedMesh || g.morphAttributes.position?.length || (kind && kind !== type)) throw new Error('kind')
    kind = type
    const count = g.index?.count ?? pos.count
    vertices += pos.count
    if (kind === 'mesh') {
      if (count % 3) throw new Error('coords')
      faces += count / 3
    }
    if (vertices > MAX_VERTICES || faces > MAX_FACES) throw new Error('limit')
    const xyz = new Float64Array(pos.count * 3)
    matrix.multiplyMatrices(inv, o.matrixWorld)
    for (let i = 0; i < pos.count; i++) v.fromBufferAttribute(pos, i).applyMatrix4(matrix).toArray(xyz, i * 3)
    const indices = kind === 'mesh' ? Uint32Array.from({ length: count }, (_, i) => g.index ? g.index.getX(i) : i) : null
    if (indices && respectMirroring && matrix.determinant() < 0) {
      for (let i = 0; i < indices.length; i += 3) {
        const second = indices[i + 1]
        indices[i + 1] = indices[i + 2]
        indices[i + 2] = second
      }
    }
    parts.push({ xyz, indices })
  })
  if (!kind) throw new Error('kind')
  return { parts, kind }
}

export function deviationMarkers(result, max) {
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(result.positions, 3))
  const colors = new Float32Array(result.positions.length)
  const start = new Color(MAP_LOW)
  const end = new Color(MAP_HIGH)
  const c = new Color()
  result.distances.forEach((d, i) => c.copy(start).lerp(end, max ? d / max : 0).toArray(colors, i * 3))
  geo.setAttribute('color', new BufferAttribute(colors, 3))
  const markers = new Points(geo, new PointsMaterial({ size: 5, sizeAttenuation: false, vertexColors: true, depthWrite: false, toneMapped: false }))
  markers.renderOrder = 20
  markers.name = 'deviation-map'
  return markers
}
