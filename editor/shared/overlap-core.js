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

const STEPS = 2 ** 22 // the farthest coordinate, in steps of the grid
const FLOAT_ERROR = 2 ** -23 // relative rounding of a coordinate that was stored in 32 bits
const NOISE_STEPS = 5 // mean depth (in steps) that rounding alone can reach
const SMOOTH = [0.5, 35].map((deg) => Math.cos((deg * Math.PI) / 180)) // the bend of an edge that belongs to a curved face
const FACET_MAX = 0.01 // of the size of a part: a bend that is wider than this is a shape, not the accuracy of a mesh
const MAX_BODIES = 20000
const PAIR_TRIANGLES = 20000 // an overlap with more triangles is reported without its shape
const ALL_TRIANGLES = 400000

const times = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]

/** The box of a body in the model, and the largest number that was rounded on the way there. */
function measure(mesh, matrix) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  const P = mesh.positions
  let local = 0
  for (let i = 0; i + 2 < P.length; i += 3) {
    const v = times(matrix, P[i], P[i + 1], P[i + 2])
    for (let k = 0; k < 3; k++) {
      if (v[k] < min[k]) min[k] = v[k]
      if (v[k] > max[k]) max[k] = v[k]
      const a = Math.abs(P[i + k])
      if (a > local) local = a
    }
  }
  const scale = Math.max(...[0, 4, 8].map((c) => Math.hypot(matrix[c], matrix[c + 1], matrix[c + 2])))
  return { min, max, largest: Math.max(local * scale, ...min.map(Math.abs), ...max.map(Math.abs)) }
}

/** The pairs of boxes that meet (sweep along X), as [i, j] with i < j. */
export function meetingPairs(boxes) {
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[a].min[0] - boxes[b].min[0])
  const pairs = []
  let open = []
  for (const i of order) {
    const b = boxes[i]
    open = open.filter((j) => boxes[j].max[0] > b.min[0])
    for (const j of open) {
      const a = boxes[j]
      if (a.max[1] > b.min[1] && b.max[1] > a.min[1] && a.max[2] > b.min[2] && b.max[2] > a.min[2]) pairs.push(i < j ? [i, j] : [j, i])
    }
    open.push(i)
  }
  return pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1])
}

/** A closed solid on the grid, or null when the mesh is not one. The caller frees it with delete(). */
function solidOf(M, mesh, matrix, origin, step) {
  const P = mesh.positions
  const vertProperties = new Float32Array(P.length)
  for (let i = 0; i + 2 < P.length; i += 3) {
    const v = times(matrix, P[i], P[i + 1], P[i + 2])
    for (let k = 0; k < 3; k++) vertProperties[i + k] = Math.round((v[k] - origin[k]) / step)
  }
  const triVerts = mesh.indices ? Uint32Array.from(mesh.indices) : Uint32Array.from({ length: P.length / 3 }, (_, i) => i)
  const make = () => {
    let solid = null
    try {
      const m = new M.Mesh({ numProp: 3, vertProperties, triVerts })
      m.merge() // a file may give every face or every triangle its own vertices
      solid = M.Manifold.ofMesh(m)
      if (solid.status() === 'NoError' && !solid.isEmpty()) return solid
    } catch {
      // not a closed mesh
    }
    if (solid) solid.delete()
    return null
  }
  const solid = make()
  if (!solid || solid.volume() >= 0) return solid
  // inside out (a mirrored part, or a file with its triangles the wrong way round)
  solid.delete()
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

/** What two solids share, in steps: null, or { volume, depth, box, sure, shape }. */
function sharedBy(a, b, room) {
  const own = []
  try {
    const both = a.solid.intersect(b.solid)
    own.push(both)
    const pieces = both.decompose()
    own.push(...pieces)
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
      depth: Math.max(...real.map((x) => x.depth)),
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
  if (bodies.length > MAX_BODIES) throw new Error(`more than ${MAX_BODIES} parts`)
  const boxes = bodies.map((b) => measure(meshes[b.mesh], b.matrix))
  const all = boxes.filter((b) => b.min[0] <= b.max[0])
  const low = [0, 1, 2].map((k) => all.reduce((v, b) => Math.min(v, b.min[k]), Infinity))
  const high = [0, 1, 2].map((k) => all.reduce((v, b) => Math.max(v, b.max[k]), -Infinity))
  const origin = low.map((v, k) => (v + high[k]) / 2)
  const step = Math.max(all.reduce((v, b) => Math.max(v, b.largest), 0) * FLOAT_ERROR, Math.max(...high.map((v, k) => v - origin[k])) / STEPS)
  if (!Number.isFinite(step) || step <= 0) return { pairs: [], open: [...new Set(bodies.map((b) => b.part))], checked: 0 }

  const pairs = meetingPairs(boxes)
  const left = new Int32Array(bodies.length) // pairs that still need the body: its solid is freed after the last one
  for (const [i, j] of pairs) {
    left[i]++
    left[j]++
  }
  const live = new Map()
  const open = new Set()
  const closed = new Set()
  const bodyAt = (i) => {
    if (!live.has(i)) {
      const solid = solidOf(M, meshes[bodies[i].mesh], bodies[i].matrix, origin, step)
      live.set(i, solid && { solid, edges: null })
      ;(solid ? closed : open).add(bodies[i].part)
    }
    return live.get(i)
  }
  const done = (i) => {
    if (--left[i] > 0) return
    live.get(i)?.solid.delete()
    live.delete(i)
  }
  const out = []
  let room = ALL_TRIANGLES
  let last = Date.now()
  const total = pairs.length + bodies.length
  const breathe = async (n) => {
    if (ctl.isCancelled()) throw new Error('cancelled')
    if (Date.now() - last < 100) return
    ctl.progress(n / total)
    await new Promise((r) => setTimeout(r)) // on the page (no worker) this keeps Cancel alive
    last = Date.now()
  }
  try {
    // a part that meets no other one is looked at too: whether it is a solid belongs to the answer
    for (let i = 0; i < bodies.length; i++) {
      if (!left[i]) {
        bodyAt(i)
        live.get(i)?.solid.delete()
        live.delete(i)
      }
      await breathe(i)
    }
    for (const [n, [i, j]] of pairs.entries()) {
      const a = bodyAt(i)
      const b = bodyAt(j)
      const found = a && b ? sharedBy(a, b, room) : null
      if (found) {
        const shape = found.shape ? shapeOf(found.shape, origin, step) : null
        if (shape) room -= shape.length / 9
        const place = (v) => v.map((x, k) => x * step + origin[k])
        out.push({ a: bodies[i].part, b: bodies[j].part, volume: found.volume * step ** 3, depth: found.depth * step, min: place(found.box.min), max: place(found.box.max), sure: found.sure, shape })
      }
      done(i)
      done(j)
      await breathe(bodies.length + n)
    }
  } finally {
    for (const b of live.values()) b?.solid.delete()
  }
  out.sort((p, q) => Number(q.sure) - Number(p.sure) || q.volume - p.volume)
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
