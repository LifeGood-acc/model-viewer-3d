import { Box3, Ray, Triangle, Vector3 } from './vendor/three.core.js'
import { MAX_FACES, MAX_VERTICES, spatialTree } from './deviation.js'
import { printTopology } from './print-topology.js'

export const MAX_PRINT_MARKS = 1000
const MAX_RAY_VISITS = 2_000_000

function preparePart({ xyz, indices }) {
  const box = new Box3()
  const faces = []
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [indices[i], indices[i + 1], indices[i + 2]].map((index) => new Vector3().fromArray(xyz, index * 3))
    for (const p of corners) {
      if (![p.x, p.y, p.z].every((v) => Number.isFinite(v) && Math.abs(v) <= 1e12)) throw new Error('coords')
      box.expandByPoint(p)
    }
    const tri = new Triangle(...corners)
    faces.push({ tri, p: tri.getMidpoint(new Vector3()), normal: tri.getNormal(new Vector3()), box: new Box3().setFromPoints(corners) })
  }
  return { box, faces }
}

function raySearch() {
  let visits = 0
  const hit = new Vector3()
  const ray = new Ray()
  return (root, face, epsilon) => {
    ray.direction.copy(face.normal).negate()
    ray.origin.copy(face.p).addScaledVector(ray.direction, epsilon)
    let distance = Infinity
    let target = null
    function visit(node) {
      if (++visits > MAX_RAY_VISITS) throw new Error('budget')
      if (!ray.intersectBox(node.box, hit) || (!node.box.containsPoint(ray.origin) && hit.distanceTo(ray.origin) > distance)) return
      if (!node.items) {
        visit(node.left)
        visit(node.right)
        return
      }
      for (const item of node.items) {
        if (item === face || !ray.intersectTriangle(item.tri.a, item.tri.b, item.tri.c, false, hit)) continue
        const d = ray.origin.distanceTo(hit)
        if (d < distance || (d === distance && item.normal.dot(ray.direction) < target.normal.dot(ray.direction))) {
          target = item
          distance = d
        }
      }
    }
    visit(root)
    // The first hit must be an exit through a reasonably opposing face. Grazing and ambiguous hits stay unresolved.
    return target && distance > epsilon && target.normal.dot(ray.direction) >= 0.5 ? distance + epsilon : null
  }
}

function inspectWalls(parts, mm, threshold, push, counts) {
  if (!(Number.isFinite(mm) && mm > 0 && Number.isFinite(threshold) && threshold > 0)) throw new Error('input')
  let checked = 0
  let unresolved = 0
  const distance = raySearch()
  for (const part of parts) {
    if (!printTopology(part.faces, 0).reliable) {
      unresolved += part.faces.length
      continue
    }
    const epsilon = Math.max(1e-8 / mm, Number.EPSILON * 32 * Math.max(part.box.min.length(), part.box.max.length()))
    const root = spatialTree(part.faces.slice())
    for (const face of part.faces) {
      const length = distance(root, face, epsilon)
      if (length === null) {
        unresolved++
        continue
      }
      checked++
      const thickness = length * mm
      if (thickness < threshold) {
        counts.thin++
        push('thin', face.p.toArray(), thickness)
      }
    }
  }
  return { checked, unresolved }
}

function inspectPrint(parts, axis, angle, push, counts) {
  const component = 'xyz'.indexOf(axis?.[0] ?? '?')
  const sign = axis?.[1] === '-' ? -1 : 1
  if (component < 0 || !Number.isFinite(angle) || angle < 0 || angle > 90) throw new Error('input')
  const height = (point) => point.getComponent(component) * sign
  const minimum = Math.min(...parts.map(({ box }) => height(sign > 0 ? box.min : box.max)))
  const limit = Math.sin(angle * Math.PI / 180)
  let unresolved = 0
  for (const part of parts) {
    const topo = printTopology(part.faces, MAX_PRINT_MARKS)
    for (const [kind, count] of Object.entries(topo.counts)) counts[kind] += count
    for (const [kind, points] of topo.issues) push(kind, points)
    for (const { tri, p, normal } of part.faces) {
      if (!topo.reliable) {
        unresolved++
        continue
      }
      const down = -height(normal)
      // Selecting a signed coordinate and finding its minimum introduce no rounding.
      if (down <= limit + 1e-12 || [tri.a, tri.b, tri.c].every((point) => height(point) === minimum)) continue
      counts.overhang++
      push('overhang', p.toArray(), Math.asin(Math.min(1, down)) * 180 / Math.PI)
    }
  }
  return { checked: parts.reduce((sum, p) => sum + p.faces.length, 0) - unresolved, unresolved }
}

export function inspectMesh({ parts, mode, mm, threshold, axis, angle }) {
  const faces = parts.reduce((sum, p) => sum + (p.indices?.length ?? 0) / 3, 0)
  const vertices = parts.reduce((sum, p) => sum + p.xyz.length / 3, 0)
  if (!faces || parts.some((p) => !p.indices?.length || p.indices.length % 3)) throw new Error('kind')
  if (faces > MAX_FACES || vertices > MAX_VERTICES) throw new Error('limit')
  const meshes = parts.map(preparePart)
  const counts = { thin: 0, overhang: 0, open: 0, nonmanifold: 0, pinch: 0, flipped: 0, degenerate: 0, inverted: 0 }
  const marks = Object.create(null)
  function push(kind, points, value) {
    const group = marks[kind] ??= []
    if (group.length < MAX_PRINT_MARKS) group.push({ points, value })
  }
  const coverage = mode === 'walls' ? inspectWalls(meshes, mm, threshold, push, counts) : inspectPrint(meshes, axis, angle, push, counts)
  return { ...coverage, counts, marks }
}
