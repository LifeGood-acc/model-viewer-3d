// Shared by 3D Model Viewer and STEP Viewer 3D (canonical copy: plugins/_shared; do not edit the copies in editor/shared).
// Which parts of an assembly are inside each other: every pair of parts whose boxes meet is intersected with Manifold (Apache-2.0, loaded only
// when somebody asks). Runs as the task 'overlaps' of the tools worker (tools-core.js). Pure besides the module M that is handed in.
//
// The lengths are the model's own, whatever its unit is, so every limit comes from the numbers of the model itself:
// - The vertices go onto a grid that is as fine as the 32-bit numbers of a file can carry, as whole numbers below 2^24, which such floats hold exactly.
// - A body of an intersection is judged by its mean depth 2V/A, not by its volume: the rounding of two flush faces leaves a film with a large area,
//   which has a volume too but no depth.
// - A curved face is a polygon in the mesh. A pin that fits its hole exactly crosses the hole's polygon by the height of the arc over an edge. That height is
//   read from the smooth edges next to the overlap; an overlap that is not deeper is reported as unsure instead of being called a fault or left out.

import { weldExact } from './export.js'

const STEPS = 2 ** 22 // the farthest coordinate, in steps of the grid
const FLOAT_ERROR = 2 ** -23 // relative rounding of a coordinate that was stored in 32 bits
const NOISE_STEPS = 5 // mean depth (in steps) that rounding alone can reach
const SMOOTH = [0.5, 35].map((deg) => Math.cos((deg * Math.PI) / 180)) // the bend of an edge that belongs to a curved face
const FACET_MAX = 0.01 // of the size of a part: a bend that is wider than this is a shape, not the accuracy of a mesh
export const MAX_BODIES = 20000
export const MAX_MESH_BYTES = 96 * 1024 * 1024 // unique input buffers, before handing them to the worker
const OPERAND_BUDGET = 250000 // triangle slots plus one slot per three input vertices, shared with the cache
const CACHE_BODIES = 64
const MAX_RESULTS = 20000
const MAX_INTERSECTIONS = 250000
const MAX_SPATIAL_PAIRS = 50000
const MAX_NODE_VISITS = 2000000
const FACE_SAMPLES = 64
const FACE_DIRECTIONS = 4 // per operand
const MAX_INTERSECTION_TRIANGLES = 60000 // limit the mesh before asking Manifold to allocate its components
const PAIR_TRIANGLES = 20000 // an overlap with more triangles is reported without its shape
const ALL_TRIANGLES = 400000
class PairWorkLimit extends Error {}

const trianglesOf = (mesh) => Math.floor((mesh.indices?.length ?? mesh.positions.length / 3) / 3)
const operandCost = (mesh) => trianglesOf(mesh) + Math.ceil(mesh.positions.length / 9)
const axes3 = [0, 1, 2]
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]

function snapCoordinate(p, offset, m, axis, origin, step) {
  const v = m[axis] * p[offset] + m[axis + 4] * p[offset + 1] + m[axis + 8] * p[offset + 2] + m[axis + 12]
  return Math.round((v - origin[axis]) / step)
}

// A bounded hierarchy of snapped triangle boxes. A common frame aligned to one operand's support planes
// keeps nearby parallel sheets distinct even if their triangle boxes overlap in world coordinates.
function candidateAxes(m) {
  const columns = [0, 4, 8].map((i) => m.slice(i, i + 3))
  const axes = columns.map((_, k) => {
    const [x, y, z] = columns[(k + 1) % 3]
    const [a, b, c] = columns[(k + 2) % 3]
    const n = [y * c - z * b, z * a - x * c, x * b - y * a]
    const len = Math.hypot(...n)
    return Number.isFinite(len) && len > 0 ? n.map((v) => v / len) : null
  })
  return axes.every(Boolean) ? axes : [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
}

function triangleTree({ positions, indices }, matrix, origin, step, count, axes) {
  const triangles = new Float32Array(6 * count)
  const vertices = new Float32Array(positions.length)
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const x = snapCoordinate(positions, i, matrix, 0, origin, step)
    const y = snapCoordinate(positions, i, matrix, 1, origin, step)
    const z = snapCoordinate(positions, i, matrix, 2, origin, step)
    for (let k = 0; k < 3; k++) {
      const n = axes[k]
      vertices[i + k] = n[0] * x + n[1] * y + n[2] * z
    }
  }
  const order = new Uint32Array(count)
  let valid = 0
  for (let i = 0; i < count; i++) {
    const a = 3 * (indices ? indices[3 * i] : 3 * i)
    const b = 3 * (indices ? indices[3 * i + 1] : 3 * i + 1)
    const c = 3 * (indices ? indices[3 * i + 2] : 3 * i + 2)
    let finite = true
    for (let k = 0; k < 3; k++) {
      const lo = Math.min(vertices[a + k], vertices[b + k], vertices[c + k])
      const hi = Math.max(vertices[a + k], vertices[b + k], vertices[c + k])
      finite &&= Number.isFinite(lo) && Number.isFinite(hi)
      triangles[6 * i + k] = lo - NOISE_STEPS
      triangles[6 * i + k + 3] = hi + NOISE_STEPS
    }
    if (finite) order[valid++] = i
  }
  const bounds = new Float32Array(12 * valid)
  const left = new Int32Array(2 * valid)
  const right = new Int32Array(2 * valid)
  let nodes = 0
  function build(from, to) {
    const node = nodes++
    const off = node * 6
    for (let k = 0; k < 3; k++) {
      let lo = Infinity, hi = -Infinity
      for (let i = from; i < to; i++) {
        lo = Math.min(lo, triangles[6 * order[i] + k])
        hi = Math.max(hi, triangles[6 * order[i] + k + 3])
      }
      bounds[off + k] = lo
      bounds[off + k + 3] = hi
    }
    if (to - from <= 8) {
      left[node] = -1 - from
      right[node] = to
      return node
    }
    let axis = 0
    for (let k = 1; k < 3; k++) {
      if (bounds[off + k + 3] - bounds[off + k] > bounds[off + axis + 3] - bounds[off + axis]) axis = k
    }
    const mid = bounds[off + axis] + bounds[off + axis + 3]
    let split = from
    for (let i = from; i < to; i++) {
      const t = 6 * order[i] + axis
      if (triangles[t] + triangles[t + 3] < mid) {
        const previous = order[split]
        order[split++] = order[i]
        order[i] = previous
      }
    }
    // Keep the hierarchy bounded even for coincident centers or badly skewed input.
    if (Math.min(split - from, to - split) < (to - from) / 8) split = from + Math.floor((to - from) / 2)
    left[node] = build(from, split)
    right[node] = build(split, to)
    return node
  }
  if (valid) build(0, valid)
  return { triangles, order, bounds, left, right, valid }
}

function intersectBounds(a, ai, b, bi) {
  for (let k = 0; k < 3; k++) {
    if (a[ai + k + 3] < b[bi + k] || b[bi + k + 3] < a[ai + k]) return false
  }
  return true
}

function* checkPairWork(aMesh, aMatrix, bMesh, bMatrix, origin, step, axes = candidateAxes(aMatrix)) {
  const aCount = trianglesOf(aMesh), bCount = trianglesOf(bMesh)
  // Small pairs are already within budget even if every triangle box is a candidate.
  if (aCount * bCount <= MAX_SPATIAL_PAIRS) return
  const a = triangleTree(aMesh, aMatrix, origin, step, aCount, axes)
  const b = triangleTree(bMesh, bMatrix, origin, step, bCount, axes)
  if (!a.valid || !b.valid) return
  const stack = [0, 0]
  let visits = 0, candidates = 0
  while (stack.length) {
    if (++visits > MAX_NODE_VISITS) throw new PairWorkLimit('two parts exceed the spatial work limit for a fit intersection')
    if ((visits & 2047) === 0) yield
    const j = stack.pop(), i = stack.pop()
    if (!intersectBounds(a.bounds, 6 * i, b.bounds, 6 * j)) continue
    const l = a.left[i], r = b.left[j]
    if (l >= 0 && r >= 0) stack.push(l, r, l, b.right[j], a.right[i], r, a.right[i], b.right[j])
    else if (l >= 0) stack.push(l, j, a.right[i], j)
    else if (r >= 0) stack.push(i, r, i, b.right[j])
    else {
      for (let x = -1 - l; x < a.right[i]; x++) {
        for (let y = -1 - r; y < b.right[j]; y++) {
          if (intersectBounds(a.triangles, 6 * a.order[x], b.triangles, 6 * b.order[y]) && ++candidates > MAX_SPATIAL_PAIRS) {
            throw new PairWorkLimit('two parts exceed the spatial candidate limit for a fit intersection')
          }
        }
      }
    }
  }
}

// Exact dyadics in units of 2^-1074. The proof uses the stored affine matrices and local box endpoints,
// not the rounded intersection grid: even a positive penetration smaller than that grid cannot pass this shortcut.
const bits = new DataView(new ArrayBuffer(8))
function dyadic(value) {
  bits.setFloat64(0, value)
  const hi = bits.getUint32(0)
  const exp = (hi >>> 20) & 2047
  let int = (BigInt(hi & 0xfffff) << 32n) | BigInt(bits.getUint32(4))
  if (exp) int = ((1n << 52n) | int) << BigInt(exp - 1)
  return hi >>> 31 ? -int : int
}

const exactColumns = (m) => [0, 4, 8, 12].map((i) => [dyadic(m[i]), dyadic(m[i + 1]), dyadic(m[i + 2])])

function separatedBySupport(a, aMatrix, b, bMatrix) {
  const fields = [...a.localMin, ...a.localMax, ...b.localMin, ...b.localMax, ...aMatrix, ...bMatrix]
  if (!fields.every(Number.isFinite)) return false
  const A = exactColumns(aMatrix), B = exactColumns(bMatrix)
  const limits = (box) => [box.localMin.map(dyadic), box.localMax.map(dyadic)]
  const aLimits = limits(a), bLimits = limits(b)
  const project = (n, [lo, hi], columns) => {
    let min = dot(n, columns[3]) << 1074n // same units as the products with local vertex coordinates
    let max = min
    for (let k = 0; k < 3; k++) {
      const d = dot(n, columns[k])
      min += d * (d < 0n ? hi[k] : lo[k])
      max += d * (d < 0n ? lo[k] : hi[k])
    }
    return [min, max]
  }
  for (const columns of [A, B]) {
    for (let k = 0; k < 3; k++) {
      const n = cross(columns[(k + 1) % 3], columns[(k + 2) % 3])
      if (n.every((v) => v === 0n)) continue
      const [aMin, aMax] = project(n, aLimits, A)
      const [bMin, bMax] = project(n, bLimits, B)
      if (aMax <= bMin || bMax <= aMin) return true
    }
  }
  return false
}

function unitVector(v) {
  const length = Math.hypot(...v)
  return Number.isFinite(length) && length > 0 ? v.map((x) => x / length) : null
}

// Samples only propose directions. Neither the sampling nor the rounded projections can prove a separation.
function faceDirections(mesh, matrix, operand) {
  const { positions, indices } = mesh
  const count = trianglesOf(mesh)
  const samples = Math.min(FACE_SAMPLES, count)
  const directions = []
  for (let i = 0; i < samples && directions.length < FACE_DIRECTIONS; i++) {
    const t = Math.floor(i * (count - 1) / Math.max(1, samples - 1))
    const vertices = axes3.map((k) => 3 * (indices ? indices[3 * t + k] : 3 * t + k))
    const edge = (end) => axes3.map((k) => matrix[k] * (positions[end] - positions[vertices[0]]) +
      matrix[k + 4] * (positions[end + 1] - positions[vertices[0] + 1]) + matrix[k + 8] * (positions[end + 2] - positions[vertices[0] + 2]))
    const axis = unitVector(cross(edge(vertices[1]), edge(vertices[2])))
    if (axis && !directions.some((d) => Math.abs(dot(d.axis, axis)) > 1 - 1e-8)) directions.push({ axis, vertices, operand })
  }
  return directions
}

function floatRange(p, matrix, n) {
  const coeff = [0, 4, 8, 12].map((i) => dot(n, matrix.slice(i, i + 3)))
  let low = Infinity, high = -Infinity
  for (let i = 0; i + 2 < p.length; i += 3) {
    const value = coeff[0] * p[i] + coeff[1] * p[i + 1] + coeff[2] * p[i + 2] + coeff[3]
    low = Math.min(low, value)
    high = Math.max(high, value)
  }
  return [low, high]
}

// The Float32 source coordinates can use a smaller common quantum, 2^-149, without losing any bits.
function dyadic32(word) {
  const exp = (word >>> 23) & 255
  let mantissa = BigInt(word & 0x7fffff)
  if (exp) mantissa = ((1n << 23n) | mantissa) << BigInt(exp - 1)
  return word >>> 31 ? -mantissa : mantissa
}

function exactFaceSeparation(positions, columns, { vertices, operand }) {
  const source = positions[operand]
  const m = columns[operand]
  const edge = (end) => {
    const local = axes3.map((k) => dyadic(source[end + k]) - dyadic(source[vertices[0] + k]))
    return axes3.map((k) => local[0] * m[0][k] + local[1] * m[1][k] + local[2] * m[2][k])
  }
  const n = cross(edge(vertices[1]), edge(vertices[2]))
  if (n.every((v) => v === 0n)) return false
  const floats = positions.every((p) => p instanceof Float32Array)
  const coeffs = columns.map((col) => col.map((v) => dot(n, v)))
  const allBits = coeffs.flat().reduce((mask, v) => mask | (v < 0n ? -v : v), 0n)
  if (!allBits) return false
  const shift = BigInt((allBits & -allBits).toString(2).length - 1)
  function project(p, c) {
    const [x, y, z, t] = c.map((v) => v >> shift)
    const words = floats ? new Uint32Array(p.buffer, p.byteOffset, p.length) : null
    const read = words ? (i) => dyadic32(words[i]) : (i) => dyadic(p[i])
    let min, max
    for (let i = 0; i + 2 < p.length; i += 3) {
      if (!Number.isFinite(p[i] + p[i + 1] + p[i + 2])) return null
      const value = x * read(i) + y * read(i + 1) + z * read(i + 2)
      if (min === undefined || value < min) min = value
      if (max === undefined || value > max) max = value
    }
    if (min === undefined) return null
    const offset = t << (floats ? 149n : 1074n)
    return [min + offset, max + offset]
  }
  const a = project(positions[0], coeffs[0]), b = project(positions[1], coeffs[1])
  return a && b && (a[1] <= b[0] || b[1] <= a[0])
}

function faceSupport(aMesh, aMatrix, bMesh, bMatrix) {
  const positions = [aMesh.positions, bMesh.positions]
  const matrices = [aMatrix, bMatrix]
  const candidates = [...faceDirections(aMesh, aMatrix, 0), ...faceDirections(bMesh, bMatrix, 1)]
  for (const candidate of candidates) {
    const [a, b] = positions.map((p, i) => floatRange(p, matrices[i], candidate.axis))
    candidate.gap = Math.max(b[0] - a[1], a[0] - b[1])
  }
  const ranked = candidates.filter((c) => Number.isFinite(c.gap)).sort((a, b) => b.gap - a.gap)
  if (!ranked.length) return {}
  const columns = matrices.map(exactColumns)
  // The estimate selects a small fixed number of proof attempts. Only a full exact projection can skip Manifold.
  const first = ranked[0]
  const second = ranked.find((c) => Math.abs(dot(first.axis, c.axis)) < 1 - 1e-8)
  if ([first, second].some((c) => c && exactFaceSeparation(positions, columns, c))) return { separated: true }
  const n = first.axis
  const k = axes3.reduce((best, i) => Math.abs(n[i]) < Math.abs(n[best]) ? i : best, 0)
  const u = unitVector(cross(n, axes3.map((i) => Number(i === k))))
  return { axes: [n, u, unitVector(cross(n, u))] }
}

// For pairs that cannot coexist in the kernel, a bounded edge pass screens for holes one mesh at a time.
// The screen cannot declare a mesh open: only the normal Manifold classification can do that.
function needsOpenCheck(mesh, matrix, origin, step) {
  const { positions, indices } = mesh
  const snapped = new Float32Array(positions.length)
  for (let i = 0; i + 2 < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = snapCoordinate(positions, i, matrix, k, origin, step)
      if (!Number.isFinite(v)) return true
      snapped[i + k] = v + 0
    }
  }
  const { indices: map, positions: welded } = weldExact(snapped)
  const verts = welded.length / 3
  const edges = new Float64Array(3 * trianglesOf(mesh))
  const at = (i) => map[indices ? indices[i] : i]
  let used = 0
  for (let i = 0; i < edges.length; i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2)
    if (a === undefined || b === undefined || c === undefined) return true
    if (a === b || a === c || b === c) continue
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      edges[used++] = 2 * (Math.min(u, v) * verts + Math.max(u, v)) + Number(u < v)
    }
  }
  if (!used || used % 2) return true
  edges.subarray(0, used).sort()
  for (let i = 0; i < used; i += 2) {
    const base = edges[i]
    if (base % 2 || edges[i + 1] !== base + 1) return true
  }
  return false
}

/** The box of a body in the model, and the largest number that was rounded on the way there. */
function measure({ positions: p }, m) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  const localMin = [...min], localMax = [...max]
  let local = 0
  for (let i = 0; i + 2 < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = m[k] * p[i] + m[k + 4] * p[i + 1] + m[k + 8] * p[i + 2] + m[k + 12]
      if (v < min[k]) min[k] = v
      if (v > max[k]) max[k] = v
      const a = Math.abs(p[i + k])
      if (a > local) local = a
      if (p[i + k] < localMin[k]) localMin[k] = p[i + k]
      if (p[i + k] > localMax[k]) localMax[k] = p[i + k]
    }
  }
  const scale = Math.max(...[0, 4, 8].map((c) => Math.hypot(m[c], m[c + 1], m[c + 2])))
  return { min, max, localMin, localMax, largest: Math.max(local * scale, ...min.map(Math.abs), ...max.map(Math.abs)) }
}

function sweepOrder(boxes, axis) {
  return boxes.map((_, i) => i).sort((a, b) => boxes[a].min[axis] - boxes[b].min[axis])
}

function boxesMeet(a, b) {
  for (let k = 0; k < 3; k++) {
    if (!(a.max[k] > b.min[k] && b.max[k] > a.min[k])) return false
  }
  return true
}

/** The pairs of boxes that meet, as [i, j] with i < j. The worker consumes the sweep without storing this list. */
export function meetingPairs(boxes) {
  const order = sweepOrder(boxes, 0)
  const pairs = []
  for (let x = 0; x < order.length; x++) {
    const i = order[x]
    for (let y = x + 1; y < order.length; y++) {
      const j = order[y]
      if (!(boxes[i].max[0] > boxes[j].min[0])) break
      if (boxesMeet(boxes[i], boxes[j])) pairs.push(i < j ? [i, j] : [j, i])
    }
  }
  return pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1])
}

/** A closed solid on the grid, or null when the mesh is not one. The caller frees it with delete(). */
function solidOf(M, kernel, mesh, m, origin, step) {
  const P = mesh.positions
  if (P.length < 9 || (mesh.indices && mesh.indices.length < 3)) return null
  const vertProperties = new Float32Array(P.length)
  for (let i = 0; i + 2 < P.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      vertProperties[i + k] = snapCoordinate(P, i, m, k, origin, step)
    }
  }
  const triVerts = mesh.indices ? Uint32Array.from(mesh.indices) : Uint32Array.from({ length: P.length / 3 }, (_, i) => i)
  const make = () => {
    const mesh = new M.Mesh({ numProp: 3, vertProperties, triVerts })
    mesh.merge() // a file may give every face or every triangle its own vertices
    // The bundled ofMesh wrapper throws away the handle on bad input. fromMesh returns it so every handle can be deleted.
    const solid = kernel.fromMesh(mesh)
    let keep = false
    try {
      const status = solid.status()
      if (['NotManifold', 'NonFiniteVertex', 'VertexOutOfBounds'].includes(status)) return null
      if (status !== 'NoError') throw new Error(`Manifold: ${status}`)
      keep = !solid.isEmpty()
      return keep ? solid : null
    } finally {
      if (!keep) solid.delete()
    }
  }
  const solid = make()
  if (!solid) return null
  let outward = false
  try {
    outward = solid.volume() >= 0
    if (outward) return solid
  } finally {
    if (!outward) solid.delete()
  }
  // inside out (a mirrored part, or a file with its triangles the wrong way round)
  for (let t = 0; t + 2 < triVerts.length; t += 3) [triVerts[t + 1], triVerts[t + 2]] = [triVerts[t + 2], triVerts[t + 1]]
  return make()
}

/** The smooth edges of a solid: { box, rise } with the height of the arc over the edge's neighbours, in steps. */
function smoothEdges(solid) {
  const { vertProperties: V, triVerts: T, numProp } = solid.getMesh()
  const at = (v) => [V[v * numProp], V[v * numProp + 1], V[v * numProp + 2]]
  const count = V.length / numProp
  const seen = new Map() // edge -> { normal, height } of the first triangle
  const edges = []
  for (let t = 0; t + 2 < T.length; t += 3) {
    const p = [at(T[t]), at(T[t + 1]), at(T[t + 2])]
    const u = p[1].map((x, k) => x - p[0][k])
    const w = p[2].map((x, k) => x - p[0][k])
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
    const twice = Math.hypot(...n)
    if (!twice) continue
    const normal = n.map((x) => x / twice)
    for (let k = 0; k < 3; k++) {
      const a = T[t + k]
      const b = T[t + ((k + 1) % 3)]
      const pa = p[k]
      const pb = p[(k + 1) % 3]
      const height = twice / (Math.hypot(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]) || 1)
      const key = Math.min(a, b) * count + Math.max(a, b)
      const other = seen.get(key)
      if (!other) {
        seen.set(key, { normal, height })
        continue
      }
      seen.delete(key)
      const cos = normal[0] * other.normal[0] + normal[1] * other.normal[1] + normal[2] * other.normal[2]
      if (cos > SMOOTH[0] || cos < SMOOTH[1]) continue
      const rise = (Math.min(height, other.height) / 2) * Math.tan(Math.acos(cos) / 4)
      edges.push({ min: pa.map((x, i) => Math.min(x, pb[i])), max: pa.map((x, i) => Math.max(x, pb[i])), rise })
    }
  }
  return edges
}
/** The most that facetNear can give for a body. */
function facetMost(body) {
  const { min, max } = body.solid.boundingBox()
  return FACET_MAX * Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2])
}
/** How far the mesh of a body may be from the curved face it stands for, near a box (in steps). */
function facetNear(body, box) {
  body.edges ??= smoothEdges(body.solid)
  const most = facetMost(body)
  let rise = 0
  for (const e of body.edges) {
    if (e.rise <= rise) continue
    if ([0, 1, 2].every((k) => e.min[k] - e.rise <= box.max[k] && e.max[k] + e.rise >= box.min[k])) rise = e.rise
  }
  return Math.min(rise, most)
}

// Certify one closed, edge-connected shell using only topology. The exported Float32 positions
// are never used for measurements or welding. Manifold's merge lists identify property seams.
function isSingleShell(mesh, triangles) {
  const { triVerts, numVert, mergeFromVert, mergeToVert } = mesh
  const edgeCount = 3 * triangles
  // A power-of-two stride keeps packing and unpacking the edge and its incident triangle exact.
  const stride = 2 ** Math.ceil(Math.log2(2 * triangles))
  if (triVerts.length !== edgeCount || edgeCount % 2 || numVert > edgeCount || !Number.isSafeInteger(numVert ** 2 * stride)) return false

  function root(parent, i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  function join(parent, a, b) {
    const u = root(parent, a), v = root(parent, b)
    parent[Math.max(u, v)] = Math.min(u, v)
    return u !== v
  }

  const verts = Uint32Array.from({ length: numVert }, (_, i) => i)
  for (let i = 0; i < (mergeFromVert?.length ?? 0); i++) join(verts, mergeFromVert[i], mergeToVert[i])
  const edges = new Float64Array(edgeCount)
  const pack = (u, v, t) => (Math.min(u, v) * numVert + Math.max(u, v)) * stride + Number(u < v) * triangles + t
  for (let i = 0; i < edgeCount; i += 3) {
    const a = root(verts, triVerts[i]), b = root(verts, triVerts[i + 1]), c = root(verts, triVerts[i + 2])
    if (a === b || b === c || c === a) return false
    edges[i] = pack(a, b, i / 3)
    edges[i + 1] = pack(b, c, i / 3)
    edges[i + 2] = pack(c, a, i / 3)
  }
  edges.sort()
  const parents = Uint32Array.from({ length: triangles }, (_, i) => i)
  let shells = triangles
  let previous = -1
  for (let i = 0; i < edgeCount; i += 2) {
    const key = Math.floor(edges[i] / stride)
    const reverse = edges[i] - key * stride
    const forward = edges[i + 1] - key * stride - triangles
    if (key === previous || reverse >= triangles || forward < 0 || forward >= triangles) return false
    if (join(parents, forward, reverse)) shells--
    previous = key
  }
  return shells === 1
}

/** What two solids share, in steps: null, or { volume, depth, box, sure, shape }. */
function sharedBy(a, b, room) {
  const own = []
  try {
    const both = a.solid.intersect(b.solid)
    own.push(both)
    const status = both.status()
    if (status !== 'NoError') throw new Error(`Manifold intersection: ${status}`)
    const trianglesInBoth = both.numTri()
    let pieces
    if (trianglesInBoth <= MAX_INTERSECTION_TRIANGLES) {
      pieces = both.decompose()
      for (const piece of pieces) own.push(piece)
    } else {
      // The mesh copy and topology arrays are bounded by the budget already reserved for this pair.
      // With one shell, the original solid gives exactly the measurements decomposition would give.
      if (trianglesInBoth > a.cost + b.cost || !isSingleShell(both.getMesh(), trianglesInBoth)) {
        throw new Error('an intersection exceeds the limit for decomposition')
      }
      pieces = [both]
    }
    const bodies = pieces.map((solid) => ({ solid, box: solid.boundingBox(), volume: solid.volume(), area: solid.surfaceArea() }))
    const outer = bodies.filter((x) => x.volume > 0).sort((x, y) => x.volume - y.volume)
    // a negative volume is the inner shell of a hollow body (a ball that fills its cavity): with the smallest body around it, it is a thin film
    for (const shell of bodies.filter((x) => x.volume < 0)) {
      const around = outer.find((x) => [0, 1, 2].every((k) => x.box.min[k] <= shell.box.min[k] && x.box.max[k] >= shell.box.max[k]))
      if (!around) continue
      around.volume += shell.volume
      around.area += shell.area
      around.shells = [...(around.shells || []), shell]
    }
    const real = outer.map((x) => ({ ...x, depth: (2 * x.volume) / x.area })).filter((x) => x.depth > NOISE_STEPS)
    if (!real.length) return null
    const most = NOISE_STEPS + facetMost(a) + facetMost(b)
    // the edges are read only when the depth does not settle it (they take memory and time in a fine mesh)
    const sure = real.some((x) => x.depth > most) || real.some((x) => x.depth > NOISE_STEPS + facetNear(a, x.box) + facetNear(b, x.box))
    const largest = real.reduce((x, y) => (y.volume > x.volume ? y : x))
    const solids = real.flatMap((x) => [x, ...(x.shells || [])]).map((x) => x.solid)
    const triangles = solids.reduce((n, s) => n + s.numTri(), 0)
    return {
      volume: real.reduce((n, x) => n + x.volume, 0),
      depth: real.reduce((max, x) => Math.max(max, x.depth), 0),
      box: { min: [...largest.box.min], max: [...largest.box.max] },
      sure,
      shape: triangles <= Math.min(room, PAIR_TRIANGLES) ? solids.map((s) => s.getMesh()) : null
    }
  } finally {
    for (const s of own) s.delete()
  }
}

/** The meshes of an overlap as one list of triangles in the model's lengths. */
function shapeOf(meshes, origin, step) {
  const positions = new Float32Array(meshes.reduce((n, m) => n + m.triVerts.length * 3, 0))
  let o = 0
  for (const { triVerts, vertProperties, numProp } of meshes)
    for (const v of triVerts) for (let k = 0; k < 3; k++) positions[o++] = vertProperties[v * numProp + k] * step + origin[k]
  return positions
}

/**
 * meshes: [{ positions, indices | null }]; bodies: [{ mesh, part, matrix }] (matrix: 16 numbers, column by column, mesh -> model).
 * ctl: { progress(fraction), isCancelled() }.
 * Resolves { pairs: [{ a, b, volume, depth, min, max, sure, shape }], open: [part], checked } with the parts a and b as given; volume, depth and the
 * box (min, max: of the largest body) are in the model's unit, shape is a Float32Array of triangles or null. `open`: parts that are no closed solid.
 */
export async function findOverlaps(M, { meshes, bodies }, ctl) {
  const checkCancelled = () => {
    if (ctl.isCancelled()) throw new Error('cancelled')
  }
  checkCancelled()
  if (bodies.length > MAX_BODIES) throw new Error(`more than ${MAX_BODIES} parts`)
  let bytes = 0
  for (const mesh of meshes) {
    bytes += mesh.positions.byteLength + (mesh.indices?.byteLength ?? 0)
    if (bytes > MAX_MESH_BYTES) throw new Error('the mesh data exceeds the memory limit for the fit check')
    if (operandCost(mesh) > OPERAND_BUDGET) throw new Error('one part exceeds the fit operand budget')
  }
  let last = Date.now()
  function breathe(fraction) {
    checkCancelled()
    if (Date.now() - last < 100) return
    ctl.progress(fraction)
    return new Promise((resolve) => setTimeout(resolve)).then(() => {
      last = Date.now()
      checkCancelled()
    })
  }
  const boxes = []
  for (const [i, body] of bodies.entries()) {
    const pause = breathe(i / bodies.length * 0.25)
    if (pause) await pause
    boxes.push(measure(meshes[body.mesh], body.matrix))
  }
  const all = boxes.filter((b) => b.min[0] <= b.max[0])
  const low = [0, 1, 2].map((k) => all.reduce((v, b) => Math.min(v, b.min[k]), Infinity))
  const high = [0, 1, 2].map((k) => all.reduce((v, b) => Math.max(v, b.max[k]), -Infinity))
  const origin = low.map((v, k) => (v + high[k]) / 2)
  const step = Math.max(all.reduce((v, b) => Math.max(v, b.largest), 0) * FLOAT_ERROR, Math.max(...high.map((v, k) => v - origin[k])) / STEPS)
  if (!Number.isFinite(step) || step <= 0) return { pairs: [], open: [...new Set(bodies.map((b) => b.part))], checked: 0 }

  // Sweep along the axis with the smallest average span relative to the whole assembly.
  const fill = low.map((v, k) => high[k] > v ? all.reduce((n, b) => n + (b.max[k] - b.min[k]), 0) / (high[k] - v) : Infinity)
  const axis = fill.indexOf(Math.min(...fill))
  const order = sweepOrder(boxes, axis)
  const seen = new Uint8Array(bodies.length) // 0 unknown, 1 open, 2 closed
  const live = new Map() // least recently used first
  let cached = 0
  const open = new Set()
  const closed = new Set()
  const kernel = new M.ExecutionContext()
  const bodyAt = (i, keep) => {
    if (seen[i] === 1) return null
    let b = live.get(i)
    if (b) {
      live.delete(i)
    } else {
      const { mesh, matrix, part } = bodies[i]
      const source = meshes[mesh]
      const cost = operandCost(source)
      trim(keep, undefined, OPERAND_BUDGET - cost, CACHE_BODIES - 1)
      if (cached + cost > OPERAND_BUDGET) throw new Error('two parts exceed the fit operand budget')
      const solid = solidOf(M, kernel, source, matrix, origin, step)
      if (!solid) {
        open.add(part)
        seen[i] = 1
        return null
      }
      b = { solid, cost, edges: null }
      live.set(i, b)
      cached += cost
      seen[i] = 2
      closed.add(part)
    }
    live.set(i, b)
    return b
  }
  const drop = (i) => {
    const b = live.get(i)
    cached -= b.cost
    b.solid.delete()
    live.delete(i)
  }
  function trim(keep, other, budget = OPERAND_BUDGET, count = CACHE_BODIES) {
    for (const i of live.keys()) {
      if (cached <= budget && live.size <= count) break
      if (i !== keep && i !== other) drop(i)
    }
  }
  function classifyAlone(i) {
    if (seen[i]) return seen[i] === 1
    bodyAt(i)
    if (live.has(i)) drop(i)
    return seen[i] === 1
  }
  function screenForOpen(i) {
    if (seen[i]) return seen[i] === 1
    const { mesh, matrix } = bodies[i]
    return needsOpenCheck(meshes[mesh], matrix, origin, step) && classifyAlone(i)
  }
  const out = []
  let room = ALL_TRIANGLES
  let intersections = 0
  try {
    for (let x = 0; x < order.length; x++) {
      const fraction = 0.25 + 0.75 * x / order.length
      const pause = breathe(fraction)
      if (pause) await pause
      const i = order[x]
      const box = boxes[i]
      for (let y = x + 1; seen[i] !== 1 && y < order.length; y++) {
        const j = order[y]
        if (!(box.max[axis] > boxes[j].min[axis])) break
        if ((y & 255) === 0) {
          const pause = breathe(fraction)
          if (pause) await pause
        }
        if (seen[j] === 1 || !boxesMeet(box, boxes[j])) continue
        const wait = breathe(fraction)
        if (wait) await wait
        const ai = bodies[i], bj = bodies[j]
        const aMesh = meshes[ai.mesh], bMesh = meshes[bj.mesh]
        const combined = operandCost(aMesh) + operandCost(bMesh)
        const dense = trianglesOf(aMesh) * trianglesOf(bMesh) > MAX_SPATIAL_PAIRS
        if (dense && separatedBySupport(box, ai.matrix, boxes[j], bj.matrix)) continue
        if (combined > OPERAND_BUDGET) {
          if (screenForOpen(i) || screenForOpen(j)) continue
          throw new Error('two parts exceed the fit operand budget')
        }
        // Reserve both operands and release unrelated solids before bounding the kernel work or building either operand.
        const missing = (live.has(i) ? 0 : operandCost(aMesh)) + (live.has(j) ? 0 : operandCost(bMesh))
        const slots = Number(!live.has(i)) + Number(!live.has(j))
        trim(i, j, OPERAND_BUDGET - missing, CACHE_BODIES - slots)
        const support = dense ? faceSupport(aMesh, ai.matrix, bMesh, bj.matrix) : {}
        if (support.separated) continue
        try {
          for (const _ of checkPairWork(aMesh, ai.matrix, bMesh, bj.matrix, origin, step, support.axes)) {
            const pause = breathe(fraction)
            if (pause) await pause
          }
        } catch (error) {
          if (!(error instanceof PairWorkLimit)) throw error
          if (classifyAlone(i) || classifyAlone(j)) continue
          throw error
        }
        const a = bodyAt(i)
        if (!a) break
        const b = bodyAt(j, i)
        if (!b) continue
        if (++intersections > MAX_INTERSECTIONS) throw new Error(`more than ${MAX_INTERSECTIONS} candidate pairs require intersection`)
        // A lack of surface candidates does not exclude containment. Manifold still checks the volume.
        const found = i < j ? sharedBy(a, b, room) : sharedBy(b, a, room)
        trim(i)
        if (!found) continue
        if (out.length === MAX_RESULTS) throw new Error(`more than ${MAX_RESULTS} overlaps were found`)
        const shape = found.shape ? shapeOf(found.shape, origin, step) : null
        if (shape) room -= shape.length / 9
        const place = (v) => v.map((x, k) => x * step + origin[k])
        out.push({ a: bodies[Math.min(i, j)].part, b: bodies[Math.max(i, j)].part, volume: found.volume * step ** 3, depth: found.depth * step, min: place(found.box.min), max: place(found.box.max), sure: found.sure, shape })
      }
      // Check even isolated parts, but don't recreate a body just to classify it again.
      if (!seen[i]) bodyAt(i)
      if (live.has(i)) drop(i) // a later row only needs bodies further along the sweep
      trim()
    }
  } finally {
    for (const b of live.values()) b.solid.delete()
    kernel.delete()
  }
  checkCancelled()
  ctl.progress(1)
  out.sort((p, q) => Number(q.sure) - Number(p.sure) || q.volume - p.volume || p.a - q.a || p.b - q.b)
  return { pairs: out, open: [...open].sort((p, q) => p - q), checked: [...closed].filter((p) => !open.has(p)).length }
}

/** @type {Promise<any> | null} */
let modulePromise = null
/** The Manifold module; `bytes` replaces the fetch of the .wasm file (tests in Node). */
export function loadManifold(bytes) {
  modulePromise ||= (async () => {
    const { default: Module } = await import('../vendor/manifold/manifold.js')
    let wasmBinary = bytes
    if (!wasmBinary) {
      const r = await fetch(new URL('../vendor/manifold/manifold.wasm', import.meta.url))
      if (!r.ok) throw new Error('manifold.wasm not available')
      wasmBinary = new Uint8Array(await r.arrayBuffer())
    }
    const M = await Module({ wasmBinary })
    M.setup()
    return M
  })()
  modulePromise.catch(() => (modulePromise = null)) // a failed load may be tried again
  return modulePromise
}
