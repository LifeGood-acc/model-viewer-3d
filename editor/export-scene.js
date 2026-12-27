// A GLB of the whole scene through three.js' GLTFExporter: materials, textures and animations as the file had them. (The other copy
// formats are written by shared/export.js from plain arrays; the picture and the video are in shared/export-three.js.)
import * as THREE from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js'
import { exportRotation } from './shared/export.js'

// A copy of a material as the file had it: the viewer changes side, texture, opacity and clipping on the real one.
function pristine(m, cache) {
  if (!m) return m
  if (cache.has(m)) return cache.get(m)
  const u = m.userData || {}
  m.userData = {} // clone() serializes userData, and ours holds textures
  let c
  try { c = m.clone() } finally { m.userData = u }
  if (u.side0 !== undefined) c.side = u.side0
  if (u.map0 !== undefined) c.map = u.map0
  if (u.o) {
    c.transparent = u.o.transparent
    c.opacity = u.o.opacity
    c.depthWrite = u.o.depthWrite
  }
  if ('wireframe' in c) c.wireframe = false
  c.clippingPlanes = null
  cache.set(m, c)
  return c
}

const MiB = 1024 * 1024
const pause = () => new Promise((resolve) => setTimeout(resolve, 0))
const limit = () => new Error('the expanded geometry exceeds the copy memory limit')
const noRoom = () => new Error('the export exceeds the output memory limit')

// Bound cloning, accessor conversion, and the canvases retained during asynchronous encoding.
async function glbPreflight(model, parts, isIncluded, checkpoint) {
  const geometries = new Set()
  const materials = new Set()
  const images = new Set()
  const trackArrays = new Set()
  let bytes = 0
  let pixels = 0
  let nodes = 0
  const stack = [model]
  while (stack.length) {
    const node = stack.pop()
    if (++nodes > 50000 || node.name.length > 32768) throw limit()
    for (const child of node.children) stack.push(child)
    if (node.isInstancedMesh) bytes += node.instanceMatrix.array.byteLength + (node.instanceColor?.array.byteLength ?? 0)
    if (bytes > 96 * MiB) throw limit()
    if ((nodes & 511) === 0) await checkpoint()
  }
  for (const part of parts) {
    if (!isIncluded(part)) continue
    const g = part.obj.geometry
    if (!geometries.has(g)) {
      geometries.add(g)
      const attrs = [...Object.values(g.attributes), ...Object.values(g.morphAttributes).flat(), g.index].filter(Boolean)
      for (const attr of attrs) {
        const arrayBytes = (attr.array ?? attr.data?.array).byteLength
        if (arrayBytes > 24 * MiB) throw limit()
        bytes += arrayBytes
      }
    }
    for (const mat of Array.isArray(part.orig) ? part.orig : [part.orig]) {
      if (!mat || materials.has(mat)) continue
      materials.add(mat)
      for (const texture of [...Object.values(mat), mat.userData?.map0]) {
        const image = texture?.isTexture && (texture.userData?.full || texture.image)
        if (!image || images.has(image)) continue
        images.add(image)
        const area = (image.width || 0) * (image.height || 0)
        if (area > 16 * MiB) throw limit()
        pixels += area
      }
    }
    if (bytes > 96 * MiB || pixels * 4 > 128 * MiB) throw limit()
    await checkpoint()
  }
  for (const clip of model.userData?.animations || []) {
    for (const track of clip.tracks) {
      for (const data of [track.times, track.values]) {
        if (trackArrays.has(data)) continue
        trackArrays.add(data)
        if (data.byteLength > 24 * MiB) throw limit()
        bytes += data.byteLength
      }
      if (bytes > 96 * MiB) throw limit()
      await checkpoint()
    }
  }
}

/** Preserve GLB hierarchy, materials, animation and instancing while writing a bounded copy. */
export async function exportGlb({ model, parts, visible, visibleOnly, fileUp, target, scale = 1, check = () => {}, maxBytes = Infinity }) {
  let last = performance.now()
  const checkpoint = async () => {
    if (performance.now() - last >= 12) {
      await pause()
      last = performance.now()
    }
    check()
  }
  const isIncluded = (p) => (!p.obj.isInstancedMesh || p.obj.count > 0) && (!visibleOnly || visible(p))
  await pause()
  await glbPreflight(model, parts, isIncluded, checkpoint)
  check()
  // The animation clips are passed separately. Avoid cloning their full attribute arrays as JSON.
  const data = model.userData
  let clone
  try {
    model.userData = {}
    clone = SkeletonUtils.clone(model)
  } finally {
    model.userData = data
  }
  const list = []
  clone.traverse((o) => {
    o.visible = true // per-part visibility below also accounts for the original's parent groups
    if (o.geometry && o.geometry.getAttribute('position') && (o.isMesh || o.isPoints || o.isLine)) list.push(o)
  })
  if (list.length !== parts.length) throw new Error('the scene changed while it was copied')
  const cache = new Map()
  const geometries = new Map()
  const fullTextures = new Map()
  const fullTexture = (tx) => {
    if (fullTextures.has(tx)) return fullTextures.get(tx)
    const full = tx.userData?.full
    if (!full || full === tx.image) return tx
    const source = tx.userData
    let copy
    try { tx.userData = {}; copy = tx.clone() } finally { tx.userData = source }
    copy.source = new THREE.Source(full)
    fullTextures.set(tx, copy)
    return copy
  }
  const wrap = new THREE.Group()
  wrap.name = clone.name || 'Scene'
  const rot = exportRotation(fileUp, target)
  if (rot || scale !== 1) {
    // position, rotation and scale rather than a matrix: with animations the exporter writes each node's TRS and ignores `matrix`
    const m = rot ? new THREE.Matrix4().set(rot[0], rot[1], rot[2], 0, rot[3], rot[4], rot[5], 0, rot[6], rot[7], rot[8], 0, 0, 0, 0, 1) : new THREE.Matrix4()
    new THREE.Matrix4().makeScale(scale, scale, scale).multiply(m).decompose(wrap.position, wrap.quaternion, wrap.scale)
  }
  wrap.add(clone)
  let writer
  try {
    for (const [i, o] of list.entries()) {
      const part = parts[i]
      o.visible = isIncluded(part)
      if (!o.visible) continue
      if (!geometries.has(o.geometry)) geometries.set(o.geometry, o.geometry.clone())
      o.geometry = geometries.get(o.geometry)
      const { orig } = part
      o.material = Array.isArray(orig) ? orig.map((m) => pristine(m, cache)) : pristine(orig, cache)
      await checkpoint()
    }
    for (const material of cache.values()) {
      for (const key of Object.keys(material)) if (material[key]?.isTexture) material[key] = fullTexture(material[key])
    }
    const exporter = new GLTFExporter().register((instance) => {
      writer = instance
      // These methods belong to the vendored writer instance. Yield between
      // nodes, meshes and textures, including a model with a single scene root.
      for (const key of ['processNodeAsync', 'processMeshAsync', 'processTextureAsync']) {
        const write = writer[key].bind(writer)
        writer[key] = async (...args) => { await checkpoint(); return write(...args) }
      }
      const buffer = writer.processBufferView.bind(writer)
      writer.processBufferView = (...args) => {
        check()
        const [attr, type, , count, target] = args
        const componentBytes = [5120, 5121].includes(type) ? 1 : [5122, 5123].includes(type) ? 2 : 4
        const stride = attr.itemSize * componentBytes
        const aligned = target === 34962 ? Math.ceil(stride / 4) * 4 : stride
        if (writer.byteOffset + Math.ceil(count * aligned / 4) * 4 > maxBytes) throw noRoom()
        const view = buffer(...args)
        if (writer.byteOffset > maxBytes) throw noRoom()
        return view
      }
      const image = writer.processImage.bind(writer)
      writer.processImage = (...args) => {
        check()
        const index = image(...args)
        writer.pending.at(-1)?.catch(() => {})
        return index
      }
      const pack = writer.processBufferViewImage.bind(writer)
      let imagesPendingBytes = 0
      writer.processBufferViewImage = async (blob) => {
        check()
        const size = Math.ceil(blob.size / 4) * 4
        if (writer.byteOffset + imagesPendingBytes + size > maxBytes) throw noRoom()
        imagesPendingBytes += size
        try { return await pack(blob) } finally { imagesPendingBytes -= size }
      }
      return { afterParse: check }
    })
    const result = await exporter.parseAsync(wrap, { binary: true, onlyVisible: true, animations: data?.animations || [], maxTextureSize: Infinity })
    check()
    if (result.byteLength > maxBytes) throw noRoom()
    return new Uint8Array(result)
  } finally {
    // Canvas encodes already submitted to the browser can still complete.
    if (writer) await Promise.allSettled(writer.pending)
    for (const tx of fullTextures.values()) tx.dispose()
    for (const g of geometries.values()) g.dispose()
    for (const m of cache.values()) m.dispose()
  }
}
