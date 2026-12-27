// Distances are unsigned, measured in mm. A mesh is sampled at its referenced vertices and face centroids.
import { Box3, Triangle, Vector3 } from './vendor/three.core.js'

export const ZERO_MM = 0.001
export const MAX_VERTICES = 25000
export const MAX_FACES = 25000
const MAX_VISITS = 10_000_000

function prepare(parts, up, mm) {
  const box = new Box3()
  const primitives = []
  const samples = []
  const positions = []
  const point = (index, xyz) => {
    const [x, y, z] = xyz.subarray(index * 3, index * 3 + 3)
    const p = up === 'z' ? new Vector3(x, z, -y) : up === '-y' ? new Vector3(x, -y, -z) : new Vector3(x, y, z)
    p.multiplyScalar(mm)
    if (![p.x, p.y, p.z].every((v) => Number.isFinite(v) && Math.abs(v) <= 1e12)) throw new Error('coords')
    return p
  }
  for (const { xyz, indices } of parts) {
    const verts = Array.from({ length: xyz.length / 3 }, (_, i) => point(i, xyz))
    const offsets = []
    const used = indices ? new Set(indices) : verts.keys()
    for (const i of used) {
      const p = verts[i]
      if (!p) throw new Error('coords')
      offsets.push(i * 3)
      samples.push(p)
      box.expandByPoint(p)
      if (!indices) primitives.push({ p, box: new Box3(p, p) })
    }
    const local = offsets.map((i) => xyz.subarray(i, i + 3))
    for (let i = 0; indices && i < indices.length; i += 3) {
      const a = verts[indices[i]]
      const b = verts[indices[i + 1]]
      const c = verts[indices[i + 2]]
      const tri = new Triangle(a, b, c)
      if (!(tri.getArea() > 0)) throw new Error('degenerate')
      const p = tri.getMidpoint(new Vector3())
      primitives.push({ p, tri, box: new Box3().setFromPoints([a, b, c]) })
      samples.push(p)
      local.push([0, 1, 2].map((k) => (xyz[indices[i] * 3 + k] + xyz[indices[i + 1] * 3 + k] + xyz[indices[i + 2] * 3 + k]) / 3))
    }
    // Coordinates in the model's file frame, before comparison unit conversion and alignment.
    for (const p of local) positions.push(...p)
  }
  if (!primitives.length) throw new Error('kind')
  return { box, primitives, samples, positions: Float32Array.from(positions) }
}

export function spatialTree(items) {
  const box = new Box3()
  for (const item of items) box.union(item.box)
  if (items.length <= 8) return { box, items }
  const span = box.getSize(new Vector3())
  const axis = span.x >= span.y && span.x >= span.z ? 'x' : span.y >= span.z ? 'y' : 'z'
  items.sort((a, b) => a.p[axis] - b.p[axis])
  const middle = Math.floor(items.length / 2)
  return { box, left: spatialTree(items.slice(0, middle)), right: spatialTree(items.slice(middle)) }
}

export function measureDeviation({ a, b, align }) {
  const A = prepare(a.parts, a.up, a.mm)
  const B = prepare(b.parts, b.up, b.mm)
  const offset = new Vector3()
  if (align === 'floor') {
    offset.copy(A.box.getCenter(new Vector3())).sub(B.box.getCenter(new Vector3()))
    offset.y = A.box.min.y - B.box.min.y
  }
  const scratch = new Vector3()
  let visits = 0
  function nearest(node, p, best, lower) {
    if (++visits > MAX_VISITS) throw new Error('budget')
    if (lower >= best) return best
    if (node.items) {
      for (const item of node.items) {
        const q = item.tri ? item.tri.closestPointToPoint(p, scratch) : item.p
        best = Math.min(best, p.distanceToSquared(q))
      }
      return best
    }
    const { left, right } = node
    const l = p.distanceToSquared(left.box.clampPoint(p, scratch))
    const r = p.distanceToSquared(right.box.clampPoint(p, scratch))
    return l <= r ? nearest(right, p, nearest(left, p, best, l), r) : nearest(left, p, nearest(right, p, best, r), l)
  }
  function directed(source, target, delta) {
    const root = spatialTree(target.primitives)
    const p = new Vector3()
    let max = 0
    let squares = 0
    const distances = Float64Array.from(source.samples, (sample) => {
      p.copy(sample).add(delta)
      const d = Math.sqrt(nearest(root, p, Infinity, 0))
      const value = d <= ZERO_MM ? 0 : d
      max = Math.max(max, value)
      squares += value * value
      return value
    })
    return { positions: source.positions, distances, max, rms: Math.sqrt(squares / distances.length) }
  }
  return { a: directed(A, B, offset.clone().negate()), b: directed(B, A, offset), offset: offset.toArray() }
}
