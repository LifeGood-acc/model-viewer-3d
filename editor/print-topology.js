import { Vector3 } from './vendor/three.core.js'

// Each corner joins two neighbors in the link of a vertex. Separate links are separate face fans.
function splitFan(link) {
  const first = link.keys().next().value
  const visited = new Set([first])
  const pending = [first]
  while (pending.length) {
    for (const neighbor of link.get(pending.pop())) {
      if (visited.has(neighbor)) continue
      visited.add(neighbor)
      pending.push(neighbor)
    }
  }
  return visited.size < link.size
}

export function printTopology(faces, issueLimit) {
  const ids = new Map()
  const vertices = []
  const edges = new Map()
  const parents = []
  const triangles = []
  const issues = []
  const counts = { open: 0, nonmanifold: 0, pinch: 0, flipped: 0, degenerate: 0, inverted: 0 }
  const identify = (point) => {
    // Number strings round-trip to the original coordinates and equate signed zero.
    const key = point.toArray().join(',')
    if (!ids.has(key)) {
      ids.set(key, vertices.length)
      parents.push(vertices.length)
      vertices.push({ point, link: new Map() })
    }
    return ids.get(key)
  }
  const root = (id) => {
    while (parents[id] !== id) {
      parents[id] = parents[parents[id]]
      id = parents[id]
    }
    return id
  }
  function connect(link, from, to) {
    if (!link.has(from)) link.set(from, [])
    link.get(from).push(to)
  }
  for (const { tri, p, normal } of faces) {
    if (!normal.lengthSq()) {
      counts.degenerate++
      if (counts.degenerate <= issueLimit) issues.push(['degenerate', p.toArray()])
      continue
    }
    const corners = [tri.a, tri.b, tri.c].map(identify)
    triangles.push(corners)
    parents[root(corners[1])] = root(corners[0])
    parents[root(corners[2])] = root(corners[0])
    for (let i = 0; i < 3; i++) {
      const a = corners[i], b = corners[(i + 1) % 3], c = corners[(i + 2) % 3]
      const { link } = vertices[a]
      connect(link, b, c)
      connect(link, c, b)
      const key = a < b ? `${a},${b}` : `${b},${a}`
      if (!edges.has(key)) edges.set(key, { a, b, uses: 0, winding: 0 })
      const edge = edges.get(key)
      edge.uses++
      edge.winding += a < b ? 1 : -1
    }
  }
  for (const { a, b, uses, winding } of edges.values()) {
    if (uses === 2) {
      if (winding) counts.flipped++
      continue
    }
    const kind = uses === 1 ? 'open' : 'nonmanifold'
    counts[kind]++
    if (counts[kind] <= issueLimit) issues.push([kind, [...vertices[a].point.toArray(), ...vertices[b].point.toArray()]])
  }
  for (const { point, link } of vertices) {
    if (!splitFan(link)) continue
    counts.pinch++
    if (counts.pinch <= issueLimit) issues.push(['pinch', point.toArray()])
  }
  if (Object.values(counts).some(Boolean)) return { reliable: false, counts, issues }

  // Use a local origin for each connected shell only for volume arithmetic, after identifying all vertices.
  const sums = new Map()
  const u = new Vector3(), v = new Vector3(), w = new Vector3()
  for (const [a, b, c] of triangles) {
    const id = root(a)
    const origin = vertices[id].point
    u.subVectors(vertices[a].point, origin)
    v.subVectors(vertices[b].point, origin)
    w.subVectors(vertices[c].point, origin)
    sums.set(id, (sums.get(id) ?? 0) + u.dot(v.cross(w)))
  }
  counts.inverted = [...sums.values()].filter((volume) => volume < 0).length
  return { reliable: sums.size > 0 && [...sums.values()].every((volume) => volume > 0), counts, issues }
}
