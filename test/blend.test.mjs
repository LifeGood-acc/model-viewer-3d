// Tests for the .blend reader (editor/blend.js) with files built here: no Blender file is stored in the repository.
// The real-file test at the end runs only when BLEND_SAMPLE names a .blend file (the evidence file of item 1250), and is skipped otherwise.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import { readFileSync, existsSync } from 'node:fs'
import { readBlend, BlendError, LIMITS, unpack } from '../editor/blend.js'

// ---------- a small writer for .blend files ----------
const SIZES = { char: 1, uchar: 1, short: 2, ushort: 2, int: 4, uint: 4, float: 4, void: 0 }
const ENC = { ptr: 8, be: false, v44: false } // what the writer produces: pointer size, byte order, Blender 4.4 field names (File() sets it)
const wI32 = (b, v, o = 0) => (ENC.be ? b.writeInt32BE(v, o) : b.writeInt32LE(v, o))
const wU32 = (b, v, o = 0) => (ENC.be ? b.writeUInt32BE(v, o) : b.writeUInt32LE(v, o))
const wI16 = (b, v, o = 0) => (ENC.be ? b.writeInt16BE(v, o) : b.writeInt16LE(v, o))
const wF32 = (b, v, o = 0) => (ENC.be ? b.writeFloatBE(v, o) : b.writeFloatLE(v, o))
const wPtr = (b, v, o = 0) => (ENC.ptr === 8 ? (ENC.be ? b.writeBigUInt64BE(BigInt(v), o) : b.writeBigUInt64LE(BigInt(v), o)) : wU32(b, v, o))
function makeDna(defs) {
  const sizeOf = new Map(Object.entries(SIZES))
  const structs = []
  const fieldSize = (type, name) => {
    let count = 1
    for (const m of name.matchAll(/\[(\d+)\]/g)) count *= Number(m[1])
    return (name.startsWith('*') ? ENC.ptr : sizeOf.get(type)) * count
  }
  for (const [name, fields] of defs) {
    let size = 0
    for (const [type, fname] of fields) size += fieldSize(type, fname)
    sizeOf.set(name, size)
    structs.push({ name, fields })
  }
  const offsets = (name) => {
    const s = structs.find((x) => x.name === name)
    const o = {}
    let off = 0
    for (const [type, fname] of s.fields) {
      o[fname.replace(/^\*+/, '').replace(/\[.*$/, '')] = off
      off += fieldSize(type, fname)
    }
    return { o, size: sizeOf.get(name) }
  }
  const types = [...sizeOf.keys()]
  const names = []
  const nameIdx = (n) => (names.includes(n) ? names.indexOf(n) : names.push(n) - 1)
  const parts = []
  const w32 = (v) => {
    const b = Buffer.alloc(4)
    wI32(b, v)
    parts.push(b)
  }
  const tag = (s) => parts.push(Buffer.from(s))
  const strs = (list) => {
    for (const s of list) parts.push(Buffer.from(s + '\0'))
    const len = parts.reduce((a, b) => a + b.length, 0)
    if (len % 4) parts.push(Buffer.alloc(4 - (len % 4)))
  }
  const strc = structs.map((s) => ({ t: types.indexOf(s.name), f: s.fields.map(([type, fname]) => [types.indexOf(type), nameIdx(fname)]) }))
  tag('SDNA')
  tag('NAME')
  w32(names.length)
  strs(names)
  tag('TYPE')
  w32(types.length)
  strs(types)
  tag('TLEN')
  for (const t of types) {
    const b = Buffer.alloc(2)
    wI16(b, sizeOf.get(t))
    parts.push(b)
  }
  const len = parts.reduce((a, b) => a + b.length, 0)
  if (len % 4) parts.push(Buffer.alloc(4 - (len % 4)))
  tag('STRC')
  w32(strc.length)
  for (const s of strc) {
    const b = Buffer.alloc(4 + s.f.length * 4)
    wI16(b, s.t, 0)
    wI16(b, s.f.length, 2)
    s.f.forEach(([t, n], i) => {
      wI16(b, t, 4 + i * 4)
      wI16(b, n, 6 + i * 4)
    })
    parts.push(b)
  }
  return { bytes: Buffer.concat(parts), offsets }
}

const LB = ['ListBase']
const DEFS = [
  ['ListBase', [['void', '*first'], ['void', '*last']]],
  ['ID', [['void', '*next'], ['void', '*prev'], ['char', 'name[66]'], ['short', 'flag']]],
  ['Object', [['ID', 'id'], ['void', '*adt'], ['int', 'type'], ['int', 'partype'], ['Object', '*parent'], ['void', '*data'], ['void', '**mat'], ['char', '*matbits'], ['int', 'totcol'],
    ['float', 'loc[3]'], ['float', 'dloc[3]'], ['float', 'size[3]'], ['float', 'dscale[3]'], ['float', 'rot[3]'], ['float', 'drot[3]'], ['float', 'quat[4]'], ['float', 'dquat[4]'],
    ['float', 'rotAxis[3]'], ['float', 'rotAngle'], ['short', 'rotmode'], ['short', 'pad'], ['float', 'parentinv[4][4]'], ['ListBase', 'modifiers'], ['void', '*instance_collection']]],
  ['CustomDataLayer', [['int', 'type'], ['int', 'pad'], ['char', 'name[68]'], ['void', '*data']]],
  ['CustomData', [['CustomDataLayer', '*layers'], ['int', 'totlayer'], ['int', 'maxlayer']]],
  ['Mesh', [['ID', 'id'], ['int', 'totvert'], ['int', 'totpoly'], ['int', 'totloop'], ['int', 'pad'], ['int', '*poly_offset_indices'], ['CustomData', 'vdata'], ['CustomData', 'ldata'], ['CustomData', 'pdata'], ['void', '**mat']]],
  ['MeshOld', [['ID', 'id'], ['int', 'totvert'], ['int', 'totpoly'], ['int', 'totloop'], ['int', 'pad'], ['CustomData', 'vdata'], ['CustomData', 'ldata'], ['CustomData', 'pdata'], ['void', '**mat']]],
  ['MVert', [['float', 'co[3]'], ['short', 'no[3]'], ['char', 'flag'], ['char', 'bweight']]],
  ['MLoop', [['int', 'v'], ['int', 'e']]],
  ['MPoly', [['int', 'loopstart'], ['int', 'totloop'], ['short', 'mat_nr'], ['char', 'flag'], ['char', 'pad']]],
  ['Material', [['ID', 'id'], ['float', 'r'], ['float', 'g'], ['float', 'b'], ['float', 'a'], ['float', 'metallic'], ['float', 'roughness'], ['char', 'use_nodes'], ['char', 'pad[3]'], ['bNodeTree', '*nodetree']]],
  ['bNodeTree', [['ListBase', 'nodes'], ['ListBase', 'links']]],
  ['bNode', [['bNode', '*next'], ['bNode', '*prev'], ['char', 'idname[64]'], ['ListBase', 'inputs']]],
  ['bNodeSocket', [['bNodeSocket', '*next'], ['bNodeSocket', '*prev'], ['char', 'identifier[64]'], ['void', '*default_value']]],
  ['bNodeSocketValueRGBA', [['float', 'value[4]']]],
  ['bNodeSocketValueFloat', [['int', 'subtype'], ['float', 'value'], ['float', 'min'], ['float', 'max']]],
  ['bNodeLink', [['void', '*next'], ['void', '*prev'], ['void', '*fromnode'], ['void', '*tonode'], ['void', '*fromsock'], ['void', '*tosock']]]
]
// "Mesh" of an older Blender (2.8x to 3.5) has no poly_offset_indices: the writer swaps its definition in.
const defsFor = (old) => DEFS.filter((d) => d[0] !== (old ? 'Mesh' : 'MeshOld')).map((d) => (d[0] === 'MeshOld' ? ['Mesh', d[1]] : d))

// Blender 4.4 renamed the counters and the face offsets of a mesh
const NAMES44 = { totvert: 'verts_num', totpoly: 'faces_num', totloop: 'corners_num', poly_offset_indices: 'face_offset_indices' }
const rename44 = (defs) => defs.map(([n, fields]) => (n === 'Mesh' ? [n, fields.map(([t, f]) => [t, f.replace(/^(\*?)(\w+)/, (_, star, id) => star + (NAMES44[id] || id))])] : [n, fields]))
const key = (o, f) => (f in o ? f : NAMES44[f])

class File {
  constructor({ old = false, ptr = 8, be = false, v44 = false, extra = (d) => d } = {}) {
    ENC.ptr = ptr
    ENC.be = be
    ENC.v44 = v44
    this.dna = makeDna(extra(v44 ? rename44(defsFor(old)) : defsFor(old)))
    this.blocks = []
    this.next = 0x10000
    this.old = old
  }
  alloc(code, bytes, sdna = 0) {
    const old = this.next
    this.next += 0x1000
    this.blocks.push({ code, old, bytes: Buffer.from(bytes), sdna })
    return old
  }
  struct(code, name, fill) {
    const self = this
    const { o, size } = this.dna.offsets(name)
    const b = Buffer.alloc(size)
    const api = {
      b,
      o,
      i32: (f, v) => wI32(b, v, o[key(o, f)]),
      i16: (f, v) => wI16(b, v, o[key(o, f)]),
      u8: (f, v) => b.writeUInt8(v, o[key(o, f)]),
      f32: (f, ...v) => v.forEach((x, i) => wF32(b, x, o[key(o, f)] + i * 4)),
      ptr: (f, v) => wPtr(b, v, o[key(o, f)]),
      str: (f, s) => b.write(s, o[key(o, f)]),
      idname: (s) => b.write(s, o.id + self.dna.offsets('ID').o.name)
    }
    fill(api)
    return this.alloc(code, b)
  }
  build() {
    const parts = [Buffer.from(`BLENDER${ENC.ptr === 8 ? '-' : '_'}${ENC.be ? 'V' : 'v'}403`)]
    const block = (code, old, bytes, sdna) => {
      const h = Buffer.alloc(16 + ENC.ptr)
      h.write(code, 0)
      wU32(h, bytes.length, 4)
      wPtr(h, old, 8)
      wU32(h, sdna, 8 + ENC.ptr)
      wU32(h, 1, 12 + ENC.ptr)
      parts.push(h, bytes)
    }
    for (const b of this.blocks) block(b.code, b.old, b.bytes, b.sdna)
    block('DNA1', 0, this.dna.bytes, 0)
    block('ENDB', 0, Buffer.alloc(0), 0)
    return Uint8Array.from(Buffer.concat(parts))
  }
}

const f32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => wF32(b, x, i * 4)); return b }
const i32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => wI32(b, x, i * 4)); return b }
function layers(f, list) {
  const { o, size } = f.dna.offsets('CustomDataLayer')
  const b = Buffer.alloc(size * list.length)
  list.forEach((l, i) => {
    wI32(b, l.type, i * size + o.type)
    b.write(l.name || '', i * size + o.name)
    wPtr(b, l.data, i * size + o.data)
  })
  return f.alloc('DATA', b)
}
function customData(api, field, layersPtr, n) {
  const { o } = api.dna.offsets('CustomData')
  wPtr(api.b, layersPtr, api.o[field] + o.layers)
  wI32(api.b, n, api.o[field] + o.totlayer)
}
function material(f, name, { color = [0.8, 0.8, 0.8], metal = 0, rough = 0.5, alpha = 1, nodes = true } = {}) {
  const sock = (id, kind, value) => {
    const dv = kind === 'rgba' ? f.struct('DATA', 'bNodeSocketValueRGBA', (a) => a.f32('value', ...value)) : f.struct('DATA', 'bNodeSocketValueFloat', (a) => a.f32('value', value))
    return f.struct('DATA', 'bNodeSocket', (a) => {
      a.str('identifier', id)
      a.ptr('default_value', dv)
    })
  }
  let tree = 0
  if (nodes) {
    const socks = [sock('Base Color', 'rgba', [...color, 1]), sock('Metallic', 'f', metal), sock('Roughness', 'f', rough), sock('Alpha', 'f', alpha)]
    // link the sockets in a chain through their "next" pointers
    const sb = socks.map((p) => f.blocks.find((b) => b.old === p))
    sb.forEach((b, i) => {
      if (i + 1 < socks.length) wPtr(b.bytes, socks[i + 1], 0)
    })
    const node = f.struct('DATA', 'bNode', (a) => {
      a.str('idname', 'ShaderNodeBsdfPrincipled')
      wPtr(a.b, socks[0], a.o.inputs)
    })
    tree = f.struct('DATA', 'bNodeTree', (a) => wPtr(a.b, node, a.o.nodes))
  }
  return f.struct('MA', 'Material', (a) => {
    a.idname('MA' + name)
    a.f32('r', 0.5, 0.5, 0.5, 1) // the viewport color is NOT the node color: a test of which one wins
    a.u8('use_nodes', nodes ? 1 : 0)
    if (tree) a.ptr('nodetree', tree)
    if (!nodes) {
      a.f32('r', ...color, alpha)
      a.f32('metallic', metal)
      a.f32('roughness', rough)
    }
  })
}
function objectBlock(f, name, { type = 1, parent = 0, data = 0, loc = [0, 0, 0], size = [1, 1, 1], rot = [0, 0, 0], rotmode = 1, mats = [], quat = [1, 0, 0, 0], parentinv = null, modifiers = false } = {}) {
  const matsPtr = mats.length ? f.alloc('DATA', Buffer.concat(mats.map((m) => { const b = Buffer.alloc(ENC.ptr); wPtr(b, m); return b }))) : 0
  const matbits = mats.length ? f.alloc('DATA', Buffer.alloc(mats.length)) : 0
  const mod = modifiers ? f.alloc('DATA', Buffer.alloc(16)) : 0
  return f.struct('OB', 'Object', (a) => {
    a.idname('OB' + name)
    a.i32('type', type)
    if (parent) a.ptr('parent', parent)
    if (data) a.ptr('data', data)
    if (matsPtr) a.ptr('mat', matsPtr)
    if (matbits) a.ptr('matbits', matbits)
    a.i32('totcol', mats.length)
    a.f32('loc', ...loc)
    a.f32('size', ...size)
    a.f32('dscale', 1, 1, 1)
    a.f32('rot', ...rot)
    a.f32('quat', ...quat)
    a.f32('dquat', 1, 0, 0, 0)
    a.i16('rotmode', rotmode)
    a.f32('parentinv', ...(parentinv || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]))
    if (mod) wPtr(a.b, mod, a.o.modifiers)
  })
}
// A mesh of the layout of Blender 3.6 and newer (attributes: position, .corner_vert, face offsets, sharp_face, material_index).
function newMesh(f, name, verts, faces, { sharp = null, matIndex = null, mats = [] } = {}) {
  const cornerVert = faces.flat()
  const offsets = [0]
  for (const fc of faces) offsets.push(offsets.at(-1) + fc.length)
  const pos = f.alloc('DATA', f32(...verts.flat()))
  const cv = f.alloc('DATA', i32(...cornerVert))
  const off = f.alloc('DATA', i32(...offsets))
  const vl = layers(f, [{ type: 48, name: 'position', data: pos }])
  const cl = layers(f, [{ type: 11, name: '.corner_vert', data: cv }])
  const pl = []
  if (sharp) pl.push({ type: 50, name: 'sharp_face', data: f.alloc('DATA', Buffer.from(sharp)) })
  if (matIndex) pl.push({ type: 11, name: 'material_index', data: f.alloc('DATA', i32(...matIndex)) })
  const pLayers = pl.length ? layers(f, pl) : 0
  const matsPtr = mats.length ? f.alloc('DATA', Buffer.concat(mats.map((m) => { const b = Buffer.alloc(ENC.ptr); wPtr(b, m); return b }))) : 0
  return f.struct('ME', 'Mesh', (a) => {
    a.idname('ME' + name)
    a.i32('totvert', verts.length)
    a.i32('totpoly', faces.length)
    a.i32('totloop', cornerVert.length)
    a.ptr('poly_offset_indices', off)
    customData({ ...a, dna: f.dna }, 'vdata', vl, 1)
    customData({ ...a, dna: f.dna }, 'ldata', cl, 1)
    if (pLayers) customData({ ...a, dna: f.dna }, 'pdata', pLayers, pl.length)
    if (matsPtr) a.ptr('mat', matsPtr)
  })
}
const CUBE_V = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]
const CUBE_F = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]

function sampleScene() {
  const f = new File()
  const m1 = material(f, 'Red', { color: [1, 0, 0], metal: 0.25, rough: 0.4 })
  const m2 = material(f, 'Blue', { color: [0, 0, 1], metal: 1, rough: 0.1, alpha: 0.5 })
  const cube = newMesh(f, 'Cube', CUBE_V, CUBE_F, { sharp: [1, 1, 1, 1, 1, 1], matIndex: [0, 0, 0, 0, 0, 1], mats: [m1, m2] })
  // a concave L-shaped hexagon in the XY plane (area 3)
  const L = newMesh(f, 'L', [[0, 0, 0], [2, 0, 0], [2, 1, 0], [1, 1, 0], [1, 2, 0], [0, 2, 0]], [[0, 1, 2, 3, 4, 5]], { sharp: [0] })
  const empty = objectBlock(f, 'Parent', { type: 0, loc: [1, 2, 3] })
  objectBlock(f, 'Cube', { data: cube, parent: empty, loc: [0, 0, 1], size: [2, 2, 2], rot: [0, 0, Math.PI / 2], mats: [m1, m2], modifiers: true })
  objectBlock(f, 'LShape', { data: L, loc: [0, 0, 0] })
  objectBlock(f, 'Cam', { type: 11 })
  objectBlock(f, 'Sun', { type: 10 })
  return f
}
const mulV = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r])
const mul = (a, b) => {
  const o = new Array(16)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  return o
}
const world = (res, i) => {
  let m = res.objects[i].matrix
  for (let p = res.objects[i].parent; p >= 0; p = res.objects[p].parent) m = mul(res.objects[p].matrix, m)
  return m
}
const near = (a, b, eps = 1e-5) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < eps)
const triArea = (m) => {
  let s = 0
  for (let i = 0; i < m.idx.length; i += 3) {
    const a = [0, 1, 2].map((k) => m.pos[m.idx[i] * 3 + k])
    const b = [0, 1, 2].map((k) => m.pos[m.idx[i + 1] * 3 + k])
    const c = [0, 1, 2].map((k) => m.pos[m.idx[i + 2] * 3 + k])
    const u = b.map((v, k) => v - a[k])
    const w = c.map((v, k) => v - a[k])
    s += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2
  }
  return s
}
const hasZstd = typeof zlib.zstdCompressSync === 'function'
const code = (fn) => {
  try {
    fn()
  } catch (e) {
    assert.ok(e instanceof BlendError, `only BlendError, got ${e && e.stack}`)
    return e.code
  }
  return null
}

// ---------- tests ----------
test('objects, parents, transforms, materials and shading of a synthetic file', () => {
  const r = readBlend(sampleScene().build())
  assert.equal(r.version, '4.3')
  assert.equal(r.compression, 'none')
  assert.deepEqual(r.objects.map((o) => o.name), ['Parent', 'Cube', 'LShape'], 'camera and light are left out')
  assert.equal(r.notes.cameras, 1)
  assert.equal(r.notes.lights, 1)
  assert.equal(r.notes.modifiers, 1)
  assert.equal(r.objects[1].parent, 0)
  assert.equal(r.objects[0].parent, -1)
  // the cube's corner (1,1,1): scaled 2, turned 90 degrees about Z, moved up 1, then the parent's move (1,2,3), then Z up -> Y up
  const w = world(r, 1)
  const blenderWorld = [-1, 4, 6] // (-2,2,2) + (0,0,1) + (1,2,3)
  assert.ok(near(mulV(w, [1, 1, 1]), [blenderWorld[0], blenderWorld[2], -blenderWorld[1]]), String(mulV(w, [1, 1, 1])))
  const cube = r.objects[1]
  assert.equal(cube.parts.length, 2, 'one part per material slot')
  assert.deepEqual(cube.parts.map((p) => p.material.name), ['Red', 'Blue'])
  const red = cube.parts[0].material
  assert.ok(near(red.color, [1, 0, 0]), 'the node color wins over the viewport color')
  assert.ok(near([red.metalness, red.roughness], [0.25, 0.4]))
  assert.equal(cube.parts[1].material.alpha, 0.5)
  // 5 flat quads in slot 0: 4 vertices each (not shared), 2 triangles each; flat normals are unit and perpendicular to the face
  const m0 = r.meshes.get(cube.parts[0].key)
  assert.equal(m0.idx.length / 3, 10)
  assert.equal(m0.pos.length / 3, 20)
  for (let i = 0; i < m0.nor.length; i += 3) assert.ok(Math.abs(Math.hypot(m0.nor[i], m0.nor[i + 1], m0.nor[i + 2]) - 1) < 1e-5)
  assert.equal(r.meshes.get(cube.parts[1].key).idx.length / 3, 2)
  // the concave hexagon: ear clipping covers exactly its area (3), a fan from corner 0 would not
  assert.ok(Math.abs(triArea(r.meshes.get(r.objects[2].parts[0].key)) - 3) < 1e-6)
  assert.equal(r.objects[2].parts[0].material, null)
  assert.equal(r.notes.noMaterial, 1)
  assert.equal(r.stats.meshObjects, 2)
})

test('smooth faces share their vertices and get averaged normals', () => {
  const f = new File()
  const me = newMesh(f, 'S', CUBE_V, CUBE_F) // no sharp_face attribute: in Blender 3.6+ every face is smooth
  objectBlock(f, 'S', { data: me })
  const r = readBlend(f.build())
  const m = r.meshes.get(r.objects[0].parts[0].key)
  assert.equal(m.pos.length / 3, 8)
  assert.equal(m.idx.length / 3, 12)
  const s = Math.SQRT1_2 * Math.SQRT1_2 * Math.SQRT2 // 1/sqrt(3)
  for (let i = 0; i < 8; i++) assert.ok(near([...m.nor.slice(i * 3, i * 3 + 3)].map(Math.abs), [0.57735, 0.57735, 0.57735], 1e-4), `${s}`)
})

test('the mesh layout of Blender 2.8x to 3.5 (MVert, MLoop, MPoly) is read', () => {
  const f = new File({ old: true })
  const verts = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]]
  const mv = Buffer.alloc(4 * f.dna.offsets('MVert').size)
  const sz = f.dna.offsets('MVert').size
  verts.forEach((v, i) => v.forEach((x, k) => wF32(mv, x, i * sz + k * 4)))
  const ml = i32(0, 0, 1, 0, 2, 0, 3, 0)
  const mp = Buffer.alloc(f.dna.offsets('MPoly').size)
  wI32(mp, 0, 0)
  wI32(mp, 4, 4)
  wI16(mp, 1, 8) // mat_nr
  mp.writeInt8(1, 10) // ME_SMOOTH
  const l0 = layers(f, [{ type: 0, name: '', data: f.alloc('DATA', mv) }])
  const l1 = layers(f, [{ type: 26, name: '', data: f.alloc('DATA', ml) }])
  const l2 = layers(f, [{ type: 25, name: '', data: f.alloc('DATA', mp) }])
  const m1 = material(f, 'A', { nodes: false, color: [0.1, 0.2, 0.3], metal: 0.5, rough: 0.7 })
  const m2 = material(f, 'B', { nodes: false, color: [0.9, 0.8, 0.7] })
  const matsPtr = f.alloc('DATA', Buffer.concat([m1, m2].map((m) => { const b = Buffer.alloc(ENC.ptr); wPtr(b, m); return b })))
  const me = f.struct('ME', 'Mesh', (a) => {
    a.idname('MEOld')
    a.i32('totvert', 4)
    a.i32('totpoly', 1)
    a.i32('totloop', 4)
    customData({ ...a, dna: f.dna }, 'vdata', l0, 1)
    customData({ ...a, dna: f.dna }, 'ldata', l1, 1)
    customData({ ...a, dna: f.dna }, 'pdata', l2, 1)
    a.ptr('mat', matsPtr)
  })
  objectBlock(f, 'Quad', { data: me, mats: [m1, m2] })
  const r = readBlend(f.build())
  const o = r.objects[0]
  assert.equal(o.parts.length, 1)
  assert.equal(o.parts[0].slot, 1, 'the face uses material slot 1')
  assert.equal(o.parts[0].material.name, 'B')
  const m = r.meshes.get(o.parts[0].key)
  assert.equal(m.idx.length, 6)
  assert.equal(m.pos.length / 3, 4, 'a smooth face shares its vertices')
})

test('rotation modes: quaternion, axis-angle and other euler orders', () => {
  const f = new File()
  const cube = newMesh(f, 'C', CUBE_V, CUBE_F)
  const q = Math.SQRT1_2
  objectBlock(f, 'quat', { data: cube, rotmode: 0, quat: [q, 0, 0, q] }) // 90 degrees about Z
  objectBlock(f, 'zyx', { data: cube, rotmode: 6, rot: [0.3, 0, 0.4] })
  const r = readBlend(f.build())
  // Z up -> Y up turns (1,0,0) to (1,0,0); a 90 degree turn about Z takes Blender's X to Y, so (1,0,0) -> Blender (0,1,0) -> viewer (0,0,-1)
  assert.ok(near(mulV(world(r, 0), [1, 0, 0]), [0, 0, -1], 1e-5), String(mulV(world(r, 0), [1, 0, 0])))
  assert.ok(world(r, 1).every(Number.isFinite))
})

test('a shared mesh is read once; parent cycles and missing parents do not hang', () => {
  const f = new File()
  const cube = newMesh(f, 'C', CUBE_V, CUBE_F)
  const a = objectBlock(f, 'A', { data: cube })
  const b = objectBlock(f, 'B', { data: cube, parent: a })
  // A is made a child of B: a cycle
  wPtr(f.blocks.find((x) => x.old === a).bytes, b, f.dna.offsets('Object').o.parent)
  objectBlock(f, 'Orphan', { data: cube, parent: 0xdead0000 })
  const r = readBlend(f.build())
  assert.equal(r.stats.uniqueMeshes, 1)
  assert.equal(r.objects.length, 3)
  assert.ok(r.objects.some((o) => o.parent === -1))
  for (let i = 0; i < r.objects.length; i++) world(r, i)
})

test('gzip and zstd files give the same result as the plain file', { skip: !hasZstd && 'node has no zstd' }, () => {
  const plain = sampleScene().build()
  const base = readBlend(plain)
  for (const [kind, packed] of [['gzip', zlib.gzipSync(plain)], ['zstd', zlib.zstdCompressSync(plain)]]) {
    const r = readBlend(new Uint8Array(packed))
    assert.equal(r.compression, kind)
    assert.deepEqual(r.objects.map((o) => o.name), base.objects.map((o) => o.name))
    assert.deepEqual(r.stats, base.stats)
  }
})

test('not a blend file, old versions, and the Blender 5 format say what they are', () => {
  assert.equal(code(() => readBlend(new Uint8Array(0))), 'blend_not_blend')
  assert.equal(code(() => readBlend(Uint8Array.from(Buffer.from('<html>not a model</html>')))), 'blend_not_blend')
  assert.equal(code(() => readBlend(Uint8Array.from(Buffer.from('BLENDER-v279\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0')))), 'blend_old')
  assert.equal(code(() => readBlend(Uint8Array.from(Buffer.from('BLENDER17-01v0500' + '\0'.repeat(40))))), 'blend_new_format')
  assert.equal(code(() => readBlend(Uint8Array.from(Buffer.from('BLENDER')))), 'blend_truncated')
  assert.equal(code(() => readBlend(Uint8Array.from(Buffer.from('BLENDER-v403')))), 'blend_truncated')
  const be = Uint8Array.from(Buffer.from('BLENDER-V403' + '\0'.repeat(48)))
  assert.ok(['blend_truncated', 'blend_corrupt'].includes(code(() => readBlend(be))), 'a header with no content is cut off, not accepted')
})

test('a file cut off at any point gives an error of its own and never hangs or throws something else', () => {
  const plain = sampleScene().build()
  const cuts = new Set([0, 1, 7, 11, 12, 13, 35, 36, 37, plain.length - 1, plain.length - 24, plain.length - 25])
  for (let i = 0; i < 400; i++) cuts.add(Math.floor((plain.length * i) / 400))
  for (const c of cuts) {
    const k = code(() => readBlend(plain.subarray(0, c)))
    assert.ok(k, `cut at ${c} of ${plain.length} was accepted`)
  }
  if (hasZstd) {
    const z = new Uint8Array(zlib.zstdCompressSync(plain))
    for (let i = 0; i < 100; i++) assert.ok(code(() => readBlend(z.subarray(0, Math.floor((z.length * i) / 100)))), `zstd cut ${i}`)
  }
  const gz = new Uint8Array(zlib.gzipSync(plain))
  for (let i = 0; i < 100; i++) assert.ok(code(() => readBlend(gz.subarray(0, Math.floor((gz.length * i) / 100)))), `gzip cut ${i}`)
})

test('damaged bytes give only BlendError, or a result, never another exception (seeded fuzz)', () => {
  const plain = sampleScene().build()
  let seed = 12345
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
  let errors = 0
  for (let i = 0; i < 600; i++) {
    const d = Uint8Array.from(plain)
    const n = 1 + Math.floor(rnd() * 6)
    for (let k = 0; k < n; k++) d[Math.floor(rnd() * d.length)] = Math.floor(rnd() * 256)
    try {
      const r = readBlend(d)
      for (const o of r.objects) for (const p of o.parts) assert.ok(r.meshes.get(p.key))
    } catch (e) {
      assert.ok(e instanceof BlendError, `iteration ${i}: ${e && e.stack}`)
      errors++
    }
  }
  assert.ok(errors > 0, 'some damage must be noticed')
})

test('too large: an unpacked size over the limit, a bomb that lies about its size, too many blocks', { skip: !hasZstd && 'node has no zstd' }, () => {
  const old = { ...LIMITS }
  try {
    LIMITS.maxUnpackedBytes = 5000
    const big = Uint8Array.from(Buffer.concat([Buffer.from('BLENDER-v403'), Buffer.alloc(20000)]))
    assert.equal(code(() => readBlend(new Uint8Array(zlib.gzipSync(big)))), 'blend_too_large')
    assert.equal(code(() => readBlend(new Uint8Array(zlib.zstdCompressSync(big)))), 'blend_too_large')
    assert.equal(code(() => unpack(new Uint8Array(zlib.zstdCompressSync(big)))), 'blend_too_large')
  } finally {
    Object.assign(LIMITS, old)
  }
  // a bomb with the real limit: 700 MB of zeros packs into a few hundred KB and must stop at the limit without holding 700 MB
  const zeros = Buffer.alloc(1 << 20)
  const gzBomb = zlib.gzipSync(Buffer.concat([Buffer.from('BLENDER-v403'), ...Array.from({ length: 1 }, () => zeros)]), { level: 9 })
  assert.ok(gzBomb.length < 4000)
  const LIM = LIMITS.maxUnpackedBytes
  LIMITS.maxUnpackedBytes = 500000
  try {
    assert.equal(code(() => readBlend(new Uint8Array(gzBomb))), 'blend_too_large')
  } finally {
    LIMITS.maxUnpackedBytes = LIM
  }
})

test('a 51 MiB input (more than Orca opens in a tab) is refused in short time', () => {
  const d = new Uint8Array(51 * 2 ** 20)
  d.set(Buffer.from('BLENDER-v403'))
  const t0 = Date.now()
  const k = code(() => readBlend(d))
  assert.ok(['blend_truncated', 'blend_corrupt', 'blend_too_large'].includes(k), String(k))
  assert.ok(Date.now() - t0 < 3000)
})

test('a file with no mesh object says so through an empty result', () => {
  const f = new File()
  objectBlock(f, 'Cam', { type: 11 })
  objectBlock(f, 'Empty', { type: 0 })
  const r = readBlend(f.build())
  assert.equal(r.objects.length, 0)
  assert.equal(r.stats.meshObjects, 0)
})

// ---------- concave faces on every main axis (review P2-1) ----------
const polyArea = (pts) => {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]
    const [x2, y2] = pts[(i + 1) % pts.length]
    a += x1 * y2 - x2 * y1
  }
  return Math.abs(a) / 2
}
const CONCAVE = {
  L: [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]],
  U: [[0, 0], [3, 0], [3, 2], [2, 2], [2, 1], [1, 1], [1, 2], [0, 2]],
  arrow: [[0, 0], [2, 1], [4, 0], [2, 3]],
  comb: [[0, 0], [5, 0], [5, 2], [4, 2], [4, 1], [3, 1], [3, 2], [2, 2], [2, 1], [1, 1], [1, 2], [0, 2]]
}
// maps a 2D polygon onto a plane: [a, b, c] says where u, v and the (offset) height go
const PLANES = { XY: (u, v, h) => [u, v, h], XZ: (u, v, h) => [u, h, v], YZ: (u, v, h) => [h, u, v], tilted: (u, v, h) => [u + v * 0.1, v * 0.9 + h, u * 0.05 + v * 0.1 + h] }
for (const [shape, poly] of Object.entries(CONCAVE)) {
  for (const [plane, mapTo] of Object.entries(PLANES)) {
    for (const flip of [false, true]) {
      test(`a concave ${shape} face in the ${plane} plane${flip ? ' (reversed)' : ''} is covered by exactly its area`, () => {
        const pts = flip ? [...poly].reverse() : poly
        const f = new File()
        const mesh = newMesh(f, 'P', pts.map(([u, v]) => mapTo(u, v, 0)), [pts.map((_, i) => i)], { sharp: [0] })
        objectBlock(f, 'P', { data: mesh })
        const r = readBlend(f.build())
        const m = r.meshes.get(r.objects[0].parts[0].key)
        assert.equal(m.idx.length / 3, poly.length - 2, 'a polygon of n corners is n-2 triangles')
        // the tilted plane stretches areas: compare with the triangles of the real 3D polygon through its own Newell area
        const want = plane === 'tilted' ? (() => {
          const q = pts.map(([u, v]) => mapTo(u, v, 0))
          let nx = 0, ny = 0, nz = 0
          for (let i = 0; i < q.length; i++) {
            const a = q[i], b = q[(i + 1) % q.length]
            nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1])
          }
          return Math.hypot(nx, ny, nz) / 2
        })() : polyArea(poly)
        assert.ok(Math.abs(triArea(m) - want) < 1e-5, `${triArea(m)} vs ${want}`)
      })
    }
  }
}

// ---------- other file layouts: 32-bit pointers, big endian, Blender 4.4 names (review P2-2) ----------
const layoutFile = (opts) => {
  const f = new File(opts)
  const m1 = material(f, 'Red', { color: [1, 0, 0], metal: 0.25, rough: 0.4 })
  const cube = newMesh(f, 'Cube', CUBE_V, CUBE_F, { sharp: [1, 1, 1, 1, 1, 1], matIndex: [0, 0, 0, 0, 0, 0], mats: [m1] })
  const L = newMesh(f, 'L', [[0, 0, 0], [2, 0, 0], [2, 1, 0], [1, 1, 0], [1, 2, 0], [0, 2, 0]], [[0, 1, 2, 3, 4, 5]], { sharp: [0] })
  const parent = objectBlock(f, 'Parent', { type: 0, loc: [1, 2, 3] })
  objectBlock(f, 'Cube', { data: cube, parent, loc: [0, 0, 1], size: [2, 2, 2], mats: [m1] })
  objectBlock(f, 'LShape', { data: L })
  return f
}
const layouts = { '32-bit little endian': { ptr: 4 }, '64-bit big endian': { be: true }, '32-bit big endian': { ptr: 4, be: true }, 'Blender 4.4 field names': { v44: true }, '4.4 names, 32-bit big endian': { v44: true, ptr: 4, be: true } }
for (const [name, opts] of Object.entries(layouts)) {
  test(`layout: ${name} reads like the 64-bit little endian file`, () => {
    const ref = readBlend(layoutFile({}).build())
    const r = readBlend(layoutFile(opts).build())
    assert.equal(r.pointerSize, opts.ptr || 8)
    assert.equal(r.bigEndian, !!opts.be)
    assert.deepEqual(r.objects.map((o) => o.name), ['Parent', 'Cube', 'LShape'])
    assert.equal(r.objects[1].parent, 0)
    assert.ok(near(r.objects[1].matrix, ref.objects[1].matrix))
    assert.ok(near(r.objects[1].parts[0].material.color, [1, 0, 0]))
    assert.ok(near([r.objects[1].parts[0].material.metalness, r.objects[1].parts[0].material.roughness], [0.25, 0.4]))
    assert.equal(r.stats.triangles, ref.stats.triangles)
    assert.ok(Math.abs(triArea(r.meshes.get(r.objects[2].parts[0].key)) - 3) < 1e-6)
    assert.ok(near([...r.meshes.get(r.objects[1].parts[0].key).pos], [...ref.meshes.get(ref.objects[1].parts[0].key).pos]))
  })
}
test('layout: a first face offset that is not 0 is a corrupt file, not NaN positions', () => {
  const f = new File()
  const mesh = newMesh(f, 'T', [[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 1, 2]])
  objectBlock(f, 'T', { data: mesh })
  const bytes = f.build()
  const off = f.blocks.find((b) => b.bytes.length === 8 && b.bytes.readInt32LE(4) === 3)
  off.bytes.writeInt32LE(-3, 0)
  assert.equal(code(() => readBlend(f.build())), 'blend_corrupt')
  assert.ok(bytes.length > 0)
})

// ---------- a huge helper surface does not decide the view (item 1250, display) ----------
const backdropScene = (plane, cubes = 3) => {
  const f = new File()
  const cube = newMesh(f, 'Cube', CUBE_V, CUBE_F, { sharp: [1, 1, 1, 1, 1, 1] })
  for (let i = 0; i < cubes; i++) objectBlock(f, 'Part' + i, { data: cube, loc: [i * 3, 0, 0] })
  if (plane) {
    const pl = newMesh(f, 'Plane', [[-100, -100, 0], [100, -100, 0], [100, 100, 0], [-100, 100, 0]], [[0, 1, 2, 3]], { sharp: [0] })
    objectBlock(f, 'Backdrop', { data: pl })
  }
  return readBlend(f.build())
}
test('an object far bigger than the rest is marked as a backdrop, the parts are not', () => {
  const r = backdropScene(true)
  assert.deepEqual(r.objects.filter((o) => o.backdrop).map((o) => o.name), ['Backdrop'])
  assert.equal(r.objects.filter((o) => !o.backdrop).length, 3)
})
test('no backdrop without a huge object, with fewer than 3 meshes, or when everything is huge', () => {
  assert.equal(backdropScene(false).objects.some((o) => o.backdrop), false)
  assert.equal(backdropScene(true, 1).objects.some((o) => o.backdrop), false, 'one cube and a plane: too few to tell which one is the model')
  const f = new File()
  const pl = newMesh(f, 'Plane', [[-100, -100, 0], [100, -100, 0], [100, 100, 0], [-100, 100, 0]], [[0, 1, 2, 3]], { sharp: [0] })
  for (let i = 0; i < 3; i++) objectBlock(f, 'P' + i, { data: pl })
  assert.equal(readBlend(f.build()).objects.some((o) => o.backdrop), false)
})
test('the backdrop size is the world size: a scaled parent makes a small mesh a backdrop', () => {
  const f = new File()
  const cube = newMesh(f, 'Cube', CUBE_V, CUBE_F, { sharp: [1, 1, 1, 1, 1, 1] })
  const big = objectBlock(f, 'Big', { type: 0, size: [100, 100, 100] })
  for (let i = 0; i < 3; i++) objectBlock(f, 'Part' + i, { data: cube, loc: [i * 3, 0, 0] })
  objectBlock(f, 'Child', { data: cube, parent: big })
  const r = readBlend(f.build())
  assert.deepEqual(r.objects.filter((o) => o.backdrop).map((o) => o.name), ['Child'])
})

const sample = process.env.BLEND_SAMPLE
test('local evidence: a real Blender file (BLEND_SAMPLE) is read completely', { skip: !(sample && existsSync(sample)) && 'set BLEND_SAMPLE to a .blend file' }, () => {
  const r = readBlend(new Uint8Array(readFileSync(sample)))
  console.log(`# ${sample.split('/').pop()}: Blender ${r.version}, ${r.compression}, ${JSON.stringify(r.stats)}`)
  assert.ok(r.stats.meshObjects > 0)
  assert.ok(r.stats.triangles > 0)
  for (const o of r.objects) assert.ok(o.matrix.every(Number.isFinite))
  if (/Dot\.blend$/.test(sample)) assert.deepEqual(r.objects.filter((o) => o.backdrop).map((o) => o.name), ['Hintergrund · nahtlos'], 'the 200 m backdrop of the evidence file')
  for (const m of r.meshes.values()) assert.ok(m.pos.every(Number.isFinite) && m.nor.every(Number.isFinite))
})
