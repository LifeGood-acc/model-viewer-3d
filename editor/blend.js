// Reader for Blender .blend files (read only). Pure code (no DOM, no three.js), so `orca plugin test` runs it in Node.
//
// A .blend file is a header, a list of blocks (each with a code, a size and the old memory address of its data) and a "DNA" block that
// describes every struct of the Blender build that wrote it. The reader looks the fields it needs up by name in that description, so it
// does not hard-code struct sizes of one Blender version. Since Blender 3.0 the file may be zstd-compressed (older: gzip), see zstd.js.
//
// What it returns: the objects of the file as a tree (Blender parent/child), the unique meshes cut into one group per material slot and
// triangulated, and the colour, metalness and roughness of each material's Principled BSDF. What it does not read: modifiers (they are
// counted, not applied), shape keys, armatures, curves, textures, animation (the saved frame is shown), camera and lights (counted).
//
// Checked against: a real Blender 4.3 file (see the docs); the 2.8x-3.5 mesh layouts (MVert, MLoop, MPoly), 32-bit pointers, big endian and the
// 4.4+ field names (verts_num, faces_num, corners_num, face_offset_indices) are handled from the format description and tested with files built
// in the tests, not with real files of those versions. Memory: the unpacked size (600 MB) plus up to 8e6 triangles as JS arrays can need several
// hundred MB more. Pointers are read as lo + hi * 2^32 (exact below 2^53, true for real addresses).
import { gunzipSync, Gunzip } from './vendor/addons/libs/fflate.module.js'
import { zstdDecompress, isZstd, ZstdError } from './zstd.js'

export const LIMITS = {
  maxUnpackedBytes: 600e6, // the file after decompression (decompression bomb guard)
  maxBlocks: 4e6,
  maxObjects: 50000,
  maxTriangles: 8e6, // drawn triangles of all unique meshes
  maxMeshVertices: 20e6,
  maxParentDepth: 256,
  maxMaterialGroups: 64 // material slots of one mesh that get a part of their own (the rest share the last)
}

export class BlendError extends Error {
  constructor(code, detail) {
    super(code)
    this.code = code // blend_not_blend | blend_old | blend_new_format | blend_truncated | blend_corrupt | blend_too_large | blend_zstd_bad | blend_dictionary
    this.detail = detail
  }
}

const TYPE_MESH = 1
const TYPE_CAMERA = 11
const TYPE_LAMP = 10
const CD_MVERT = 0
const CD_PROP_INT32 = 11
const CD_MPOLY = 25
const CD_MLOOP = 26
const CD_PROP_FLOAT3 = 48
const CD_PROP_BOOL = 50

// ---------- compression ----------
/** Returns { data, compression } with the plain .blend bytes. */
export function unpack(bytes) {
  const max = LIMITS.maxUnpackedBytes
  if (bytes.length >= 7 && bytes[0] === 0x42 && bytes[1] === 0x4c && bytes[2] === 0x45 && bytes[3] === 0x4e && bytes[4] === 0x44 && bytes[5] === 0x45 && bytes[6] === 0x52) return { data: bytes, compression: 'none' }
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    // a gzip file: unpacked in slices so a small file that claims to hold gigabytes stops at the limit
    const parts = []
    let total = 0
    try {
      const gz = new Gunzip((chunk) => {
        total += chunk.length
        if (total > max) throw new BlendError('blend_too_large', { max })
        parts.push(chunk)
      })
      const step = 32768
      for (let i = 0; i < bytes.length; i += step) gz.push(bytes.subarray(i, Math.min(bytes.length, i + step)), i + step >= bytes.length)
    } catch (e) {
      if (e instanceof BlendError) throw e
      throw new BlendError('blend_corrupt', { stage: 'gzip' })
    }
    const out = new Uint8Array(total)
    let o = 0
    for (const p of parts) {
      out.set(p, o)
      o += p.length
    }
    return { data: out, compression: 'gzip' }
  }
  if (isZstd(bytes)) {
    try {
      return { data: zstdDecompress(bytes, { maxBytes: max }), compression: 'zstd' }
    } catch (e) {
      if (!(e instanceof ZstdError)) throw e
      if (e.code === 'zstd_too_large') throw new BlendError('blend_too_large', { max })
      if (e.code === 'zstd_truncated') throw new BlendError('blend_truncated', { stage: 'zstd' })
      if (e.code === 'zstd_dictionary') throw new BlendError('blend_dictionary')
      throw new BlendError('blend_zstd_bad')
    }
  }
  throw new BlendError('blend_not_blend')
}
void gunzipSync

// ---------- file structure ----------
function parseHeader(d) {
  if (d.length < 12) throw new BlendError('blend_truncated', { stage: 'header' })
  const ch = (i) => String.fromCharCode(d[i])
  if (d.length < 7 || ch(0) + ch(1) + ch(2) + ch(3) + ch(4) + ch(5) + ch(6) !== 'BLENDER') throw new BlendError('blend_not_blend')
  const c7 = d[7]
  if (c7 >= 48 && c7 <= 57) {
    // "BLENDER17-01v0500": the file format of Blender 5.0 and newer, with larger block headers
    const text = String.fromCharCode(...d.subarray(0, Math.min(d.length, 17))).replace(/[^\x20-\x7e]/g, '?')
    throw new BlendError('blend_new_format', { header: text })
  }
  if (c7 !== 95 && c7 !== 45) throw new BlendError('blend_not_blend')
  const ptr = c7 === 45 ? 8 : 4
  const e = ch(8)
  if (e !== 'v' && e !== 'V') throw new BlendError('blend_not_blend')
  const num = Number(ch(9) + ch(10) + ch(11))
  if (!Number.isInteger(num)) throw new BlendError('blend_not_blend')
  if (num < 280) throw new BlendError('blend_old', { version: formatVersion(num) })
  return { ptr, le: e === 'v', version: num }
}
const formatVersion = (n) => `${Math.floor(n / 100)}.${n % 100}`

function cstr(d, off, max) {
  let e = off
  const stop = Math.min(d.length, off + max)
  while (e < stop && d[e] !== 0) e++
  return new TextDecoder().decode(d.subarray(off, e))
}

function readBlocks(d, h) {
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength)
  const hs = 16 + h.ptr
  const blocks = []
  let pos = 12
  for (;;) {
    if (pos + hs > d.length) throw new BlendError('blend_truncated', { stage: 'blocks' })
    const code = cstr(d, pos, 4)
    const len = dv.getUint32(pos + 4, h.le)
    const old = h.ptr === 8 ? dv.getUint32(pos + 8, h.le) + dv.getUint32(pos + 12, h.le) * 0x100000000 : dv.getUint32(pos + 8, h.le) // when the high half is a lot, the address is not exact: only a few pointers are looked up
    // (the pointer is read as one number; user-space addresses are below 2^53, so it is exact for real files)
    const sdna = dv.getUint32(pos + 8 + h.ptr, h.le)
    const data = pos + hs
    if (code === 'ENDB') return blocks
    if (data + len > d.length) throw new BlendError('blend_truncated', { stage: 'block', code })
    blocks.push({ code, len, old, sdna, data })
    if (blocks.length > LIMITS.maxBlocks) throw new BlendError('blend_too_large', { what: 'blocks' })
    pos = data + len
  }
}

function readDna(d, h, block) {
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength)
  let p = block.data
  const end = block.data + block.len
  const need = (tag) => {
    if (p + 4 > end || cstr(d, p, 4) !== tag) throw new BlendError('blend_corrupt', { stage: 'dna', tag })
    p += 4
  }
  const align = () => {
    p = block.data + ((p - block.data + 3) & ~3) // aligned relative to the start of the block
  }
  const i32 = () => {
    if (p + 4 > end) throw new BlendError('blend_corrupt', { stage: 'dna' })
    const v = dv.getInt32(p, h.le)
    p += 4
    return v
  }
  const strings = (n) => {
    if (n < 0 || n > 400000) throw new BlendError('blend_corrupt', { stage: 'dna' })
    const out = []
    for (let i = 0; i < n; i++) {
      let e = p
      while (e < end && d[e] !== 0) e++
      if (e >= end) throw new BlendError('blend_corrupt', { stage: 'dna' })
      out.push(new TextDecoder().decode(d.subarray(p, e)))
      p = e + 1
    }
    return out
  }
  need('SDNA')
  need('NAME')
  const names = strings(i32())
  align()
  need('TYPE')
  const types = strings(i32())
  align()
  need('TLEN')
  const tlen = []
  for (let i = 0; i < types.length; i++) {
    if (p + 2 > end) throw new BlendError('blend_corrupt', { stage: 'dna' })
    tlen.push(dv.getInt16(p, h.le))
    p += 2
  }
  align()
  need('STRC')
  const n = i32()
  if (n < 0 || n > 100000) throw new BlendError('blend_corrupt', { stage: 'dna' })
  const structs = new Map()
  for (let i = 0; i < n; i++) {
    if (p + 4 > end) throw new BlendError('blend_corrupt', { stage: 'dna' })
    const t = dv.getInt16(p, h.le)
    const nf = dv.getInt16(p + 2, h.le)
    p += 4
    if (t < 0 || t >= types.length || nf < 0 || p + nf * 4 > end) throw new BlendError('blend_corrupt', { stage: 'dna' })
    const fields = []
    for (let j = 0; j < nf; j++) {
      const ft = dv.getInt16(p, h.le)
      const fn = dv.getInt16(p + 2, h.le)
      p += 4
      if (ft < 0 || ft >= types.length || fn < 0 || fn >= names.length) throw new BlendError('blend_corrupt', { stage: 'dna' })
      fields.push({ type: types[ft], tlen: tlen[ft], raw: names[fn] })
    }
    structs.set(types[t], { size: tlen[t], fields, layout: null })
  }
  return { structs, tlenOf: new Map(types.map((t, i) => [t, tlen[i]])) }
}

// ---------- the reader ----------
class Blend {
  constructor(d, h, blocks, dna) {
    this.d = d
    this.dv = new DataView(d.buffer, d.byteOffset, d.byteLength)
    this.h = h
    this.blocks = blocks
    this.dna = dna
    this.byPtr = new Map()
    for (let i = 0; i < blocks.length; i++) if (blocks[i].old && !this.byPtr.has(blocks[i].old)) this.byPtr.set(blocks[i].old, blocks[i])
  }
  layout(sn) {
    const s = this.dna.structs.get(sn)
    if (!s) return null
    if (!s.layout) {
      const m = new Map()
      let off = 0
      for (const f of s.fields) {
        const raw = f.raw
        const isPtr = raw.startsWith('*') || raw.startsWith('(*')
        let count = 1
        for (const a of raw.matchAll(/\[(\d+)\]/g)) count *= Number(a[1])
        const size = (isPtr ? this.h.ptr : f.tlen) * count
        const name = raw.replace(/^\(?\*+/, '').replace(/\)?(\(\))?(\[\d+\])*$/, '').replace(/\)$/, '')
        if (!m.has(name)) m.set(name, { off, size, count, type: f.type, isPtr, unit: isPtr ? this.h.ptr : f.tlen })
        off += size
      }
      s.layout = m
    }
    return s.layout
  }
  has(sn, field) {
    const l = this.layout(sn)
    return !!(l && l.get(field))
  }
  f(sn, field) {
    const l = this.layout(sn)
    return l ? l.get(field) || null : null
  }
  structSize(sn) {
    const s = this.dna.structs.get(sn)
    return s ? s.size : 0
  }
  chk(off, n) {
    if (off < 0 || off + n > this.d.length) throw new BlendError('blend_corrupt', { stage: 'read' })
  }
  ptrAt(off) {
    this.chk(off, this.h.ptr)
    if (this.h.ptr === 8) return this.dv.getUint32(off, this.h.le) + this.dv.getUint32(off + 4, this.h.le) * 0x100000000
    return this.dv.getUint32(off, this.h.le)
  }
  ptr(base, sn, field) {
    const f = this.f(sn, field)
    return f ? this.ptrAt(base + f.off) : 0
  }
  int(base, sn, field, dflt = null) {
    const f = this.f(sn, field)
    if (!f) return dflt
    this.chk(base + f.off, f.unit)
    const o = base + f.off
    switch (f.type) {
      case 'short': return this.dv.getInt16(o, this.h.le)
      case 'ushort': return this.dv.getUint16(o, this.h.le)
      case 'char': return this.dv.getInt8(o)
      case 'uchar': return this.dv.getUint8(o)
      case 'uint': return this.dv.getUint32(o, this.h.le)
      default: return this.dv.getInt32(o, this.h.le)
    }
  }
  floats(base, sn, field, n, dflt = null) {
    const f = this.f(sn, field)
    if (!f || f.count < n) return dflt
    this.chk(base + f.off, n * 4)
    const out = []
    for (let i = 0; i < n; i++) out.push(this.dv.getFloat32(base + f.off + i * 4, this.h.le))
    return out
  }
  float(base, sn, field, dflt = null) {
    const r = this.floats(base, sn, field, 1)
    return r ? r[0] : dflt
  }
  str(base, sn, field) {
    const f = this.f(sn, field)
    if (!f) return ''
    this.chk(base + f.off, f.size)
    return cstr(this.d, base + f.off, f.size)
  }
  listFirst(base, sn, field) {
    const f = this.f(sn, field)
    return f ? this.ptrAt(base + f.off) : 0
  }
  /** The element of a linked list (every element starts with the "next" pointer), following next. Bounded. */
  *chain(first, limit = 100000) {
    let p = first
    const seen = new Set()
    while (p && seen.size < limit) {
      const b = this.byPtr.get(p)
      if (!b || seen.has(p)) return
      seen.add(p)
      yield b
      p = this.ptrAt(b.data)
    }
  }
  block(p) {
    return p ? this.byPtr.get(p) || null : null
  }
  idName(b, sn) {
    const n = this.str(b.data, sn || 'ID', 'name')
    return n ? n.slice(2) : '' // the first two characters are the ID code ("OB", "ME")
  }
}

// ---------- matrices (column-major, like three.js: element 12..14 is the translation) ----------
const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
function mul(a, b) {
  const o = new Array(16)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  return o
}
const rotAxis = (axis, a) => {
  const c = Math.cos(a)
  const s = Math.sin(a)
  const m = ident()
  const [i, j] = axis === 0 ? [1, 2] : axis === 1 ? [2, 0] : [0, 1]
  m[i * 4 + i] = c
  m[j * 4 + i] = -s
  m[i * 4 + j] = s
  m[j * 4 + j] = c
  return m
}
function quatMat(q) {
  const n = Math.hypot(q[0], q[1], q[2], q[3])
  if (!(n > 1e-12)) return ident()
  const [w, x, y, z] = q.map((v) => v / n)
  return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1]
}
function axisAngleMat(ax, ang) {
  const n = Math.hypot(ax[0], ax[1], ax[2])
  if (!(n > 1e-12)) return ident()
  const s = Math.sin(ang / 2) / n
  return quatMat([Math.cos(ang / 2), ax[0] * s, ax[1] * s, ax[2] * s])
}
const EULER_ORDERS = { 1: [0, 1, 2], 2: [0, 2, 1], 3: [1, 0, 2], 4: [1, 2, 0], 5: [2, 0, 1], 6: [2, 1, 0] } // rotation order: the first axis is applied first
function localMatrix(r, b) {
  const loc = r.floats(b.data, 'Object', 'loc', 3, [0, 0, 0])
  const dloc = r.floats(b.data, 'Object', 'dloc', 3, [0, 0, 0])
  const scl = r.floats(b.data, 'Object', 'size', 3) || r.floats(b.data, 'Object', 'scale', 3, [1, 1, 1])
  const dscl = r.floats(b.data, 'Object', 'dscale', 3, [1, 1, 1])
  const mode = r.int(b.data, 'Object', 'rotmode', 1)
  let rot
  if (mode > 0) {
    const e = r.floats(b.data, 'Object', 'rot', 3, [0, 0, 0])
    const de = r.floats(b.data, 'Object', 'drot', 3, [0, 0, 0])
    const ord = EULER_ORDERS[mode] || EULER_ORDERS[1]
    rot = ident()
    for (const ax of ord) rot = mul(rotAxis(ax, e[ax] + de[ax]), rot) // the first axis is applied first
  } else if (mode === 0) {
    rot = quatMat(r.floats(b.data, 'Object', 'quat', 4, [1, 0, 0, 0]))
    const dq = r.floats(b.data, 'Object', 'dquat', 4, [1, 0, 0, 0])
    rot = mul(quatMat(dq), rot)
  } else {
    rot = axisAngleMat(r.floats(b.data, 'Object', 'rotAxis', 3, [0, 1, 0]), r.float(b.data, 'Object', 'rotAngle', 0))
  }
  const sx = scl[0] * dscl[0]
  const sy = scl[1] * dscl[1]
  const sz = scl[2] * dscl[2]
  const m = rot.slice()
  for (let i = 0; i < 3; i++) m[i] *= sx
  for (let i = 4; i < 7; i++) m[i] *= sy
  for (let i = 8; i < 11; i++) m[i] *= sz
  m[12] = loc[0] + dloc[0]
  m[13] = loc[1] + dloc[1]
  m[14] = loc[2] + dloc[2]
  return m
}
// Blender is Z up, three.js is Y up: x stays, y becomes -z... (x, y, z) -> (x, z, -y)
const Z_UP_TO_Y_UP = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1]

// ---------- materials ----------
function readMaterial(r, ptr, cache, notes) {
  if (cache.has(ptr)) return cache.get(ptr)
  const b = r.block(ptr)
  let mat = null
  if (b && b.code === 'MA') {
    mat = { name: r.idName(b), color: null, alpha: 1, metalness: 0, roughness: 0.5, fromNodes: false }
    const viewport = r.floats(b.data, 'Material', 'r', 3)
    mat.color = viewport || [0.8, 0.8, 0.8]
    mat.metalness = r.float(b.data, 'Material', 'metallic', 0)
    mat.roughness = r.float(b.data, 'Material', 'roughness', 0.5)
    const a = r.float(b.data, 'Material', 'a', 1)
    mat.alpha = a
    const useNodes = r.int(b.data, 'Material', 'use_nodes', 0)
    const tree = r.block(r.ptr(b.data, 'Material', 'nodetree'))
    if (useNodes && tree) {
      const linked = new Set()
      for (const l of r.chain(r.listFirst(tree.data, 'bNodeTree', 'links'), 100000)) {
        const to = r.ptr(l.data, 'bNodeLink', 'tosock')
        if (to) linked.add(to)
      }
      for (const n of r.chain(r.listFirst(tree.data, 'bNodeTree', 'nodes'), 4000)) {
        if (r.str(n.data, 'bNode', 'idname') !== 'ShaderNodeBsdfPrincipled') continue
        const socks = new Map()
        for (const s of r.chain(r.listFirst(n.data, 'bNode', 'inputs'), 200)) {
          const id = r.str(s.data, 'bNodeSocket', 'identifier')
          const dv = r.block(r.ptr(s.data, 'bNodeSocket', 'default_value'))
          if (dv) socks.set(id, { dv, linked: linked.has(s.old) })
        }
        const col = socks.get('Base Color')
        if (col) {
          const v = r.floats(col.dv.data, 'bNodeSocketValueRGBA', 'value', 4)
          if (v) {
            mat.color = v.slice(0, 3)
            mat.fromNodes = true
            if (col.linked) notes.texturedMaterials++
          }
        }
        const num = (id) => {
          const s = socks.get(id)
          return s ? r.float(s.dv.data, 'bNodeSocketValueFloat', 'value') : null
        }
        const m = num('Metallic')
        if (m !== null) mat.metalness = m
        const ro = num('Roughness')
        if (ro !== null) mat.roughness = ro
        const al = num('Alpha')
        if (al !== null) mat.alpha = al
        break
      }
    }
    for (const k of [0, 1, 2]) if (!Number.isFinite(mat.color[k])) mat.color[k] = 0.8
    mat.metalness = clamp01(mat.metalness, 0)
    mat.roughness = clamp01(mat.roughness, 0.5)
    mat.alpha = clamp01(mat.alpha, 1)
  }
  cache.set(ptr, mat)
  return mat
}
const clamp01 = (v, d) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d)

// ---------- meshes ----------
function layersOf(r, meshBase, cd) {
  const l = r.f('Mesh', cd)
  if (!l) return []
  const base = meshBase + l.off
  const first = r.ptr(base, 'CustomData', 'layers')
  const total = r.int(base, 'CustomData', 'totlayer', 0)
  const lb = r.block(first)
  if (!lb || total <= 0) return []
  const size = r.structSize('CustomDataLayer')
  const out = []
  for (let i = 0; i < Math.min(total, 512); i++) {
    const o = lb.data + i * size
    if (o + size > lb.data + lb.len) break
    out.push({ type: r.int(o, 'CustomDataLayer', 'type'), name: r.str(o, 'CustomDataLayer', 'name'), data: r.block(r.ptr(o, 'CustomDataLayer', 'data')) })
  }
  return out
}

function readMeshData(r, b) {
  const nv = r.int(b.data, 'Mesh', 'totvert') ?? r.int(b.data, 'Mesh', 'verts_num', 0)
  const nf = r.int(b.data, 'Mesh', 'totpoly') ?? r.int(b.data, 'Mesh', 'faces_num', 0)
  const nc = r.int(b.data, 'Mesh', 'totloop') ?? r.int(b.data, 'Mesh', 'corners_num', 0)
  if (nv < 0 || nf < 0 || nc < 0 || nv > LIMITS.maxMeshVertices || nc > LIMITS.maxMeshVertices * 4) throw new BlendError('blend_too_large', { what: 'mesh' })
  const vl = layersOf(r, b.data, 'vdata')
  const cl = layersOf(r, b.data, 'ldata')
  const fl = layersOf(r, b.data, 'pdata')
  const dv = r.dv
  const le = r.h.le
  const out = { name: r.idName(b), nv, nf, nc }
  // positions
  let pos = null
  const pl = vl.find((l) => l.type === CD_PROP_FLOAT3 && l.name === 'position')
  if (pl && pl.data) {
    if (pl.data.len < nv * 12) throw new BlendError('blend_corrupt', { stage: 'positions' })
    pos = new Float32Array(nv * 3)
    for (let i = 0; i < nv * 3; i++) pos[i] = dv.getFloat32(pl.data.data + i * 4, le)
  } else {
    const mv = vl.find((l) => l.type === CD_MVERT && l.data)
    const sz = r.structSize('MVert')
    const co = r.f('MVert', 'co')
    if (mv && sz && co) {
      if (mv.data.len < nv * sz) throw new BlendError('blend_corrupt', { stage: 'positions' })
      pos = new Float32Array(nv * 3)
      for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = dv.getFloat32(mv.data.data + i * sz + co.off + k * 4, le)
    }
  }
  if (!pos) {
    if (nv === 0) return { ...out, pos: new Float32Array(0), faceStart: new Int32Array(1), cornerVert: new Int32Array(0), smooth: null, matIndex: null }
    throw new BlendError('blend_corrupt', { stage: 'positions-missing' })
  }
  for (let i = 0; i < pos.length; i++) if (!Number.isFinite(pos[i])) throw new BlendError('blend_corrupt', { stage: 'positions-nan' })
  // corner vertices
  let cornerVert = null
  const cv = cl.find((l) => l.type === CD_PROP_INT32 && l.name === '.corner_vert' && l.data)
  if (cv) {
    if (cv.data.len < nc * 4) throw new BlendError('blend_corrupt', { stage: 'corners' })
    cornerVert = new Int32Array(nc)
    for (let i = 0; i < nc; i++) cornerVert[i] = dv.getInt32(cv.data.data + i * 4, le)
  } else {
    const ml = cl.find((l) => l.type === CD_MLOOP && l.data)
    const sz = r.structSize('MLoop')
    const vf = r.f('MLoop', 'v')
    if (ml && sz && vf) {
      if (ml.data.len < nc * sz) throw new BlendError('blend_corrupt', { stage: 'corners' })
      cornerVert = new Int32Array(nc)
      for (let i = 0; i < nc; i++) cornerVert[i] = dv.getInt32(ml.data.data + i * sz + vf.off, le)
    }
  }
  if (!cornerVert) {
    if (nc === 0) cornerVert = new Int32Array(0)
    else throw new BlendError('blend_corrupt', { stage: 'corners-missing' })
  }
  for (let i = 0; i < nc; i++) if (cornerVert[i] < 0 || cornerVert[i] >= nv) throw new BlendError('blend_corrupt', { stage: 'corner-index' })
  // where each face starts
  const faceStart = new Int32Array(nf + 1)
  let smooth = null
  let matIndex = null
  const offPtr = r.ptr(b.data, 'Mesh', 'poly_offset_indices') || r.ptr(b.data, 'Mesh', 'face_offset_indices')
  const ob = r.block(offPtr)
  if (ob && (r.has('Mesh', 'poly_offset_indices') || r.has('Mesh', 'face_offset_indices'))) {
    if (ob.len < (nf + 1) * 4) throw new BlendError('blend_corrupt', { stage: 'face-offsets' })
    for (let i = 0; i <= nf; i++) faceStart[i] = dv.getInt32(ob.data + i * 4, le)
  } else {
    const mp = fl.find((l) => l.type === CD_MPOLY && l.data)
    const sz = r.structSize('MPoly')
    const ls = r.f('MPoly', 'loopstart')
    const tl = r.f('MPoly', 'totloop')
    if (mp && sz && ls && tl) {
      if (mp.data.len < nf * sz) throw new BlendError('blend_corrupt', { stage: 'faces' })
      const mn = r.f('MPoly', 'mat_nr')
      const fg = r.f('MPoly', 'flag')
      matIndex = mn ? new Int32Array(nf) : null
      smooth = fg ? new Uint8Array(nf) : null
      for (let i = 0; i < nf; i++) {
        const o = mp.data.data + i * sz
        faceStart[i] = dv.getInt32(o + ls.off, le)
        faceStart[i + 1] = faceStart[i] + dv.getInt32(o + tl.off, le)
        if (matIndex) matIndex[i] = dv.getInt16(o + mn.off, le)
        if (smooth) smooth[i] = dv.getInt8(o + fg.off) & 1 // ME_SMOOTH
      }
    } else if (nf > 0) throw new BlendError('blend_corrupt', { stage: 'faces-missing' })
  }
  if (faceStart[0] !== 0) throw new BlendError('blend_corrupt', { stage: 'face-range' })
  for (let i = 0; i < nf; i++) if (faceStart[i + 1] < faceStart[i] || faceStart[i + 1] > nc) throw new BlendError('blend_corrupt', { stage: 'face-range' })
  // smooth shading: "sharp_face" (3.6+; a face is smooth unless it is listed), else the flag read above, else flat
  const sf = fl.find((l) => l.type === CD_PROP_BOOL && l.name === 'sharp_face' && l.data)
  if (sf && sf.data.len >= nf) {
    smooth = new Uint8Array(nf)
    for (let i = 0; i < nf; i++) smooth[i] = r.d[sf.data.data + i] ? 0 : 1
  } else if (!smooth && (r.has('Mesh', 'poly_offset_indices') || r.has('Mesh', 'face_offset_indices'))) {
    smooth = new Uint8Array(nf).fill(1) // 3.6+ without the attribute: every face is smooth
  }
  const mi = fl.find((l) => l.type === CD_PROP_INT32 && l.name === 'material_index' && l.data)
  if (mi && mi.data.len >= nf * 4) {
    matIndex = new Int32Array(nf)
    for (let i = 0; i < nf; i++) matIndex[i] = dv.getInt32(mi.data.data + i * 4, le)
  }
  return { ...out, pos, faceStart, cornerVert, smooth, matIndex }
}

// Triangulates a polygon (corner positions in `pts`, n corners): fills `tri` with corner indices (0..n-1) and returns the count of triangles.
function triangulate(pos, cv, s, n, tri) {
  if (n < 3) return 0
  if (n === 3) {
    tri.length = 0
    tri.push(0, 1, 2)
    return 1
  }
  tri.length = 0
  if (n > 2000) {
    for (let i = 1; i < n - 1; i++) tri.push(0, i, i + 1)
    return n - 2
  }
  // Newell normal, project to the plane the face lies in best
  let nx = 0
  let ny = 0
  let nz = 0
  for (let i = 0; i < n; i++) {
    const a = cv[s + i] * 3
    const b = cv[s + ((i + 1) % n)] * 3
    nx += (pos[a + 1] - pos[b + 1]) * (pos[a + 2] + pos[b + 2])
    ny += (pos[a + 2] - pos[b + 2]) * (pos[a] + pos[b])
    nz += (pos[a] - pos[b]) * (pos[a + 1] + pos[b + 1])
  }
  const ax = Math.abs(nx)
  const ay = Math.abs(ny)
  const az = Math.abs(nz)
  const drop = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2
  // u,v = (y,z) / (x,z) / (x,y): only the (x,z) projection is mirrored against its axis, so +Y turns the sign
  const sign = (drop === 0 ? nx : drop === 1 ? -ny : nz) < 0 ? -1 : 1
  const u = (i) => pos[cv[s + i] * 3 + (drop === 0 ? 1 : 0)]
  const v = (i) => pos[cv[s + i] * 3 + (drop === 2 ? 1 : 2)]
  const area2 = (a, b, c) => sign * ((u(b) - u(a)) * (v(c) - v(a)) - (v(b) - v(a)) * (u(c) - u(a)))
  const idx = Array.from({ length: n }, (_, i) => i)
  let guard = n * n + 10
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length]
      const b = idx[k]
      const c = idx[(k + 1) % idx.length]
      if (area2(a, b, c) <= 0) continue // a reflex or flat corner is no ear
      let inside = false
      for (const p of idx) {
        if (p === a || p === b || p === c) continue
        if (area2(a, b, p) >= 0 && area2(b, c, p) >= 0 && area2(c, a, p) >= 0) {
          inside = true
          break
        }
      }
      if (inside) continue
      tri.push(a, b, c)
      idx.splice(k, 1)
      clipped = true
      break
    }
    if (!clipped) break
  }
  if (idx.length > 3) {
    for (let i = 1; i < idx.length - 1; i++) tri.push(idx[0], idx[i], idx[i + 1]) // not a clean polygon: a fan is the best left
  } else if (idx.length === 3) tri.push(idx[0], idx[1], idx[2])
  return tri.length / 3
}

/** Cuts a mesh into one triangle group per material slot. Returns [{ slot, pos, nor, idx }]. */
function buildGroups(m) {
  const { pos, faceStart, cornerVert, smooth, matIndex, nf } = m
  // vertex normals: the sum of the (area weighted) face normals around each vertex
  const vn = new Float32Array(pos.length)
  const fnorm = new Float32Array(nf * 3)
  for (let f = 0; f < nf; f++) {
    const s = faceStart[f]
    const n = faceStart[f + 1] - s
    let nx = 0
    let ny = 0
    let nz = 0
    for (let i = 0; i < n; i++) {
      const a = cornerVert[s + i] * 3
      const b = cornerVert[s + ((i + 1) % n)] * 3
      nx += (pos[a + 1] - pos[b + 1]) * (pos[a + 2] + pos[b + 2])
      ny += (pos[a + 2] - pos[b + 2]) * (pos[a] + pos[b])
      nz += (pos[a] - pos[b]) * (pos[a + 1] + pos[b + 1])
    }
    fnorm[f * 3] = nx
    fnorm[f * 3 + 1] = ny
    fnorm[f * 3 + 2] = nz
    for (let i = 0; i < n; i++) {
      const a = cornerVert[s + i] * 3
      vn[a] += nx
      vn[a + 1] += ny
      vn[a + 2] += nz
    }
  }
  const slotOf = (f) => {
    const s = matIndex ? matIndex[f] : 0
    return s < 0 ? 0 : Math.min(s, LIMITS.maxMaterialGroups - 1)
  }
  const groups = new Map()
  const group = (slot) => {
    let g = groups.get(slot)
    if (!g) {
      g = { slot, pos: [], nor: [], idx: [], shared: new Map() }
      groups.set(slot, g)
    }
    return g
  }
  const tri = []
  let triangles = 0
  const unit = (x, y, z) => {
    const l = Math.hypot(x, y, z)
    return l > 1e-20 ? [x / l, y / l, z / l] : [0, 0, 1]
  }
  for (let f = 0; f < nf; f++) {
    const s = faceStart[f]
    const n = faceStart[f + 1] - s
    if (n < 3) continue
    const nt = triangulate(pos, cornerVert, s, n, tri)
    if (!nt) continue
    triangles += nt
    if (triangles > LIMITS.maxTriangles) throw new BlendError('blend_too_large', { what: 'triangles' })
    const g = group(slotOf(f))
    const isSmooth = smooth ? smooth[f] === 1 : false
    const fn = unit(fnorm[f * 3], fnorm[f * 3 + 1], fnorm[f * 3 + 2])
    const local = new Map()
    for (let t = 0; t < tri.length; t++) {
      const ci = tri[t]
      const v = cornerVert[s + ci]
      let id
      if (isSmooth) id = g.shared.get(v)
      else id = local.get(ci)
      if (id === undefined) {
        id = g.pos.length / 3
        g.pos.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2])
        const nn = isSmooth ? unit(vn[v * 3], vn[v * 3 + 1], vn[v * 3 + 2]) : fn
        g.nor.push(nn[0], nn[1], nn[2])
        if (isSmooth) g.shared.set(v, id)
        else local.set(ci, id)
      }
      g.idx.push(id)
    }
  }
  return {
    triangles,
    groups: [...groups.values()]
      .sort((a, b) => a.slot - b.slot)
      .map((g) => ({ slot: g.slot, pos: new Float32Array(g.pos), nor: new Float32Array(g.nor), idx: Uint32Array.from(g.idx) }))
  }
}

// ---------- the file ----------
/** Reads a .blend file. `bytes` is a Uint8Array (plain, gzip or zstd). Throws BlendError. */
export function readBlend(bytes) {
  const { data, compression } = unpack(bytes)
  const h = parseHeader(data)
  const blocks = readBlocks(data, h)
  const dnaBlock = blocks.find((b) => b.code === 'DNA1')
  if (!dnaBlock) throw new BlendError('blend_corrupt', { stage: 'dna-missing' })
  const dna = readDna(data, h, dnaBlock)
  if (!dna.structs.get('Object') || !dna.structs.get('Mesh') || !dna.structs.get('ID')) throw new BlendError('blend_corrupt', { stage: 'dna-structs' })
  const r = new Blend(data, h, blocks, dna)
  const notes = { cameras: 0, lights: 0, other: 0, modifiers: 0, animated: 0, textured: 0, texturedMaterials: 0, instances: 0, parentKinds: 0, hiddenSkipped: 0, noMaterial: 0 }
  const objBlocks = blocks.filter((b) => b.code === 'OB')
  if (objBlocks.length > LIMITS.maxObjects) throw new BlendError('blend_too_large', { what: 'objects' })
  const index = new Map() // old pointer -> index in `objects`
  const objects = []
  const matCache = new Map()
  const meshCache = new Map() // mesh block pointer -> { triangles, groups, mesh }
  const meshes = new Map() // key -> { name, pos, nor, idx }
  let triangles = 0
  let vertices = 0
  for (const b of objBlocks) {
    const type = r.int(b.data, 'Object', 'type', -1)
    const o = { name: r.idName(b), ptr: b.old, kind: 'empty', parentPtr: r.ptr(b.data, 'Object', 'parent'), parent: -1, matrix: null, parts: [] }
    if (type === TYPE_CAMERA) {
      notes.cameras++
      continue
    }
    if (type === TYPE_LAMP) {
      notes.lights++
      continue
    }
    if (type === TYPE_MESH) o.kind = 'mesh'
    else if (type !== 0) {
      notes.other++
      continue
    }
    if (r.listFirst(b.data, 'Object', 'modifiers')) notes.modifiers++
    if (r.ptr(b.data, 'Object', 'adt')) notes.animated++
    if (r.ptr(b.data, 'Object', 'dup_group') || r.ptr(b.data, 'Object', 'instance_collection')) notes.instances++
    if (r.int(b.data, 'Object', 'partype', 0) & 15) notes.parentKinds++
    o.local = localMatrix(r, b)
    const pinv = r.floats(b.data, 'Object', 'parentinv', 16)
    o.parentinv = pinv && pinv.every(Number.isFinite) ? pinv : ident()
    if (!o.local.every(Number.isFinite)) o.local = ident()
    if (o.kind === 'mesh') {
      const meshPtr = r.ptr(b.data, 'Object', 'data')
      const mb = r.block(meshPtr)
      if (mb && mb.code === 'ME') {
        let built = meshCache.get(meshPtr)
        if (!built) {
          const md = readMeshData(r, mb)
          const g = buildGroups(md)
          vertices += md.nv
          triangles += g.triangles
          if (vertices > LIMITS.maxMeshVertices) throw new BlendError('blend_too_large', { what: 'vertices' })
          built = { name: md.name, ...g }
          meshCache.set(meshPtr, built)
        }
        // materials: a slot is linked to the object ("matbits") or to the mesh
        const totcol = Math.max(0, Math.min(r.int(b.data, 'Object', 'totcol', 0), 4096))
        const omat = r.block(r.ptr(b.data, 'Object', 'mat'))
        const mmat = r.block(r.ptr(mb.data, 'Mesh', 'mat'))
        const matbits = r.block(r.ptr(b.data, 'Object', 'matbits'))
        const slotPtr = (slot) => {
          const useObj = matbits && slot < matbits.len && r.d[matbits.data + slot] !== 0
          const arr = useObj ? omat : mmat
          if (!arr || (slot + 1) * r.h.ptr > arr.len) return 0
          return r.ptrAt(arr.data + slot * r.h.ptr)
        }
        for (const g of built.groups) {
          const key = `${meshPtr}|${g.slot}`
          if (!meshes.has(key)) meshes.set(key, { name: built.name, pos: g.pos, nor: g.nor, idx: g.idx })
          const mp = g.slot < totcol || mmat || omat ? slotPtr(g.slot) : 0
          const mat = mp ? readMaterial(r, mp, matCache, notes) : null
          if (!mat) notes.noMaterial++
          o.parts.push({ key, slot: g.slot, material: mat })
        }
      }
    }
    index.set(b.old, objects.length)
    objects.push(o)
  }
  // the tree: a parent that is not in the list (camera, light, other type, missing) makes the child a root; cycles are cut
  for (const o of objects) {
    const pi = o.parentPtr ? index.get(o.parentPtr) : undefined
    o.parent = pi === undefined ? -1 : pi
  }
  for (let i = 0; i < objects.length; i++) {
    let p = objects[i].parent
    let depth = 0
    const seen = new Set([i])
    while (p >= 0) {
      if (seen.has(p) || ++depth > LIMITS.maxParentDepth) {
        objects[i].parent = -1
        break
      }
      seen.add(p)
      p = objects[p].parent
    }
  }
  // keep only objects that are a mesh or have a mesh below them
  const keep = objects.map((o) => o.kind === 'mesh' && o.parts.length > 0)
  for (let i = 0; i < objects.length; i++) {
    if (!keep[i]) continue
    for (let p = objects[i].parent; p >= 0 && !keep[p]; p = objects[p].parent) keep[p] = true
  }
  const remap = new Map()
  const out = []
  objects.forEach((o, i) => {
    if (!keep[i]) return
    remap.set(i, out.length)
    out.push(o)
  })
  const result = out.map((o) => {
    const parent = o.parent >= 0 ? remap.get(o.parent) : -1
    let m = o.parent >= 0 ? mul(o.parentinv, o.local) : o.local
    if (parent < 0) m = mul(Z_UP_TO_Y_UP, m) // the roots turn the whole file from Z up to Y up
    return { name: o.name, kind: o.kind, parent: parent === undefined ? -1 : parent, matrix: m, parts: o.parts, backdrop: false }
  })
  markBackdrops(result, meshes)
  const materials = new Set()
  for (const o of result) for (const p of o.parts) if (p.material) materials.add(p.material.name)
  return {
    version: formatVersion(h.version),
    versionNumber: h.version,
    compression,
    pointerSize: h.ptr,
    bigEndian: !h.le,
    objects: result,
    meshes,
    notes,
    stats: { objects: result.length, meshObjects: result.filter((o) => o.kind === 'mesh').length, uniqueMeshes: meshCache.size, triangles, vertices, materials: materials.size, blocks: blocks.length }
  }
}

/** The flat meshes of the result for tools and tests: per object, its triangles (counted over instances). */
export function countDrawnTriangles(res) {
  let n = 0
  for (const o of res.objects) for (const p of o.parts) n += res.meshes.get(p.key).idx.length / 3
  return n
}

// A huge helper surface (a 200 m backdrop plane, a ground) makes the real model look tiny and wrecks the view. An object whose world size is more
// than BACKDROP_FACTOR times the median of all mesh objects (with at least 3 mesh objects, and some left over) gets `backdrop: true`: the viewer
// starts it hidden, keeps it out of the framing and says so. It stays in the file, in the part tree and in the export once switched on.
export const BACKDROP_FACTOR = 20
function markBackdrops(objs, meshes) {
  const boxes = new Map()
  const boxOf = (key) => {
    if (!boxes.has(key)) {
      const pos = meshes.get(key).pos
      const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
      for (let i = 0; i < pos.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          b[k] = Math.min(b[k], pos[i + k])
          b[3 + k] = Math.max(b[3 + k], pos[i + k])
        }
      }
      boxes.set(key, b)
    }
    return boxes.get(key)
  }
  const diags = []
  objs.forEach((o, i) => {
    if (!o.parts.length) return
    let m = o.matrix
    for (let p = o.parent, d = 0; p >= 0 && d < LIMITS.maxParentDepth; p = objs[p].parent, d++) m = mul(objs[p].matrix, m)
    const lo = [Infinity, Infinity, Infinity]
    const hi = [-Infinity, -Infinity, -Infinity]
    for (const part of o.parts) {
      const b = boxOf(part.key)
      if (!Number.isFinite(b[0])) continue
      for (let c = 0; c < 8; c++) {
        const v = [c & 1 ? b[3] : b[0], c & 2 ? b[4] : b[1], c & 4 ? b[5] : b[2]]
        for (let r = 0; r < 3; r++) {
          const x = m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]
          lo[r] = Math.min(lo[r], x)
          hi[r] = Math.max(hi[r], x)
        }
      }
    }
    if (Number.isFinite(lo[0])) diags.push({ i, d: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) })
  })
  if (diags.length < 3) return
  const sorted = diags.map((x) => x.d).sort((a, b) => a - b)
  const median = sorted[sorted.length >> 1]
  if (!(median > 0)) return
  const big = diags.filter((x) => x.d > median * BACKDROP_FACTOR)
  if (!big.length || big.length === diags.length) return
  for (const x of big) objs[x.i].backdrop = true
}
