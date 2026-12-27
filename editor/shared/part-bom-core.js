// Shared by 3D Model Viewer and STEP Viewer 3D (canonical copy: plugins/_shared; do not edit the copies in editor/shared).
// The logic of the parts table and of the small-parts filter (G-S1), free of the page so that it can be tested without a browser.
//   line        { path, name, count, ext: [longest, middle, shortest] | null, meshes: number[] }   one line of the parts list; `meshes` = every placed copy (indices into the viewer's parts)
//   matchLines  the search over path and name
//   sortOrder   the order of the lines by a column
//   windowOf    which lines are drawn when the table is long (a window of rows; the rest is an empty spacer)
//   smallSet    the parts below a relative size (of the whole model's diagonal)
//   linesFromParts   the Model Viewer's flat parts (with the groups above them) grouped into lines like the STEP viewer's parts list

/** From this many lines on the table draws only the rows in view. Chosen from the G-S1 spike (headless Chromium, software rendering, a plain table of
 *  4 columns, 09.12.2026): p95 frame time while scrolling 20 ms at 400 lines, 48 ms at 2,000; in Orca and on a GPU not measured (estimate). */
export const WINDOW_AT = 1000
export const ROW_H = 24
export const OVERSCAN = 8
/** The slider of the small-parts filter: percent of the model's diagonal, 0 = off. */
export const SMALL_MAX = 20
export const SMALL_STEP = 0.5

const norm = (s) => String(s == null ? '' : s).toLowerCase()

/** Indices of the lines whose path or name contains every word of the query (case-insensitive); an empty query keeps all lines. */
export function matchLines(lines, query) {
  const words = norm(query).split(/\s+/).filter(Boolean)
  if (!words.length) return lines.map((_, i) => i)
  const out = []
  lines.forEach((l, i) => {
    const text = `${norm(l.path)} ${norm(l.name)}`
    if (words.every((w) => text.includes(w))) out.push(i)
  })
  return out
}

const KEYS = {
  path: (l) => norm(l.path),
  name: (l) => norm(l.name),
  count: (l) => l.count,
  size: (l) => (l.ext && Number.isFinite(l.ext[0]) ? l.ext[0] : null) // the longest edge; a line without a size goes last in both directions
}
export const SORT_KEYS = Object.keys(KEYS)

/** `idx` (line indices) sorted by a column; stable (equal keys keep the order of the list), a missing size always last. dir: 1 up, -1 down; key null = list order. */
export function sortOrder(lines, idx, key, dir = 1) {
  const out = idx.slice()
  if (!key || !KEYS[key]) return out
  const f = KEYS[key]
  const d = dir < 0 ? -1 : 1
  return out
    .map((i, pos) => ({ i, pos, k: f(lines[i]) }))
    .sort((a, b) => {
      if (a.k === null || b.k === null) return a.k === b.k ? a.pos - b.pos : a.k === null ? 1 : -1
      const c = a.k < b.k ? -1 : a.k > b.k ? 1 : 0
      return c ? c * d : a.pos - b.pos
    })
    .map((x) => x.i)
}

/** The rows to draw: { from, to (exclusive), top, bottom (px of empty space before and after) }. Short lists are drawn whole. */
export function windowOf(total, scrollTop, viewH, rowH = ROW_H, over = OVERSCAN, at = WINDOW_AT) {
  if (total <= at) return { from: 0, to: total, top: 0, bottom: 0, windowed: false }
  const first = Math.max(0, Math.floor(Math.max(0, scrollTop) / rowH) - over)
  const last = Math.min(total, Math.ceil((Math.max(0, scrollTop) + Math.max(0, viewH)) / rowH) + over)
  const from = Math.min(first, Math.max(0, total - 1))
  const to = Math.max(from, last)
  return { from, to, top: from * rowH, bottom: (total - to) * rowH, windowed: true }
}

/** A line is selected when all its parts are (the same rule as a row of the tree). 0 none, 1 some, 2 all. */
export function lineState(line, selected) {
  if (!line || !line.meshes.length) return 0
  let n = 0
  for (const k of line.meshes) if (selected.has(k)) n++
  return n === 0 ? 0 : n === line.meshes.length ? 2 : 1
}

/** Every part index of the given lines, sorted, without doubles. */
export function meshesOfLines(lines, idx) {
  const set = new Set()
  for (const i of idx) for (const k of lines[i].meshes) set.add(k)
  return [...set].sort((a, b) => a - b)
}

/** The size of a part for the filter: its longest edge (ext[0]); null when unknown (such a part is never hidden by the filter). */
export const partSize = (ext) => (ext && Number.isFinite(ext[0]) ? ext[0] : null)

/** Part indices smaller than `percent` of the diagonal. sizes[k] = size of part k or null. percent <= 0 or no diagonal: nothing. */
export function smallSet(sizes, diagonal, percent) {
  const out = new Set()
  if (!(percent > 0) || !(diagonal > 0)) return out
  const limit = (percent / 100) * diagonal
  sizes.forEach((s, k) => {
    if (s !== null && s !== undefined && s < limit) out.add(k)
  })
  return out
}

/** sizes of the parts from the lines (equal parts have equal sizes): one entry per part index, null where no line knows it. */
export function sizesFromLines(lines, partCount) {
  const sizes = new Array(partCount).fill(null)
  for (const l of lines) {
    const s = partSize(l.ext)
    if (s === null) continue
    for (const k of l.meshes) if (k >= 0 && k < partCount) sizes[k] = s
  }
  return sizes
}

const round4 = (x) => (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : 0)

/** The Model Viewer's parts as lines. items: [{ path: [names of the groups above], name, tris, verts, ext }]; parts with the same groups, name, triangles, points and size are one line.
 *  `ext` is optional (null while it is not worked out). `quantity` is the number of placements represented by one item (default 1).
 *  Returns lines in the order of the first part. `meshes` refers to item indices, regardless of quantity. */
export function linesFromParts(items) {
  const lines = []
  const by = new Map()
  items.forEach((it, k) => {
    const quantity = it.quantity ?? 1
    if (quantity === 0) return
    const path = (it.path || []).map((g) => (typeof g === 'string' ? g : g.name)).filter((x) => x && String(x).trim()).join(' / ')
    const e = it.ext && Number.isFinite(it.ext[0]) ? it.ext.map(round4) : null
    const key = JSON.stringify([path, it.name, it.tris || 0, it.verts || 0, e])
    const hit = by.get(key)
    if (hit) {
      hit.count += quantity
      hit.meshes.push(k)
      return
    }
    const line = { path, name: String(it.name || ''), count: quantity, ext: it.ext || null, meshes: [k] }
    by.set(key, line)
    lines.push(line)
  })
  return lines
}
