import { Color, Matrix4, SRGBColorSpace } from 'three'
import { exportRotation, SAVE_MAX_BYTES } from './shared/export.js'

const MiB = 1024 * 1024
const maxPlacements = 100000
const pause = () => new Promise((resolve) => setTimeout(resolve, 0))

export async function collectCopy(format, parts, root, options, check) {
  const plan = []
  const seen = new Set()
  let copies = 0
  let inputBytes = 0
  let sourceBytes = 0
  let xmlBytes = 0
  let counter = 0
  for (const part of parts) {
    check()
    if (part.kind !== 'mesh' && (part.kind !== 'points' || format === '3mf')) continue
    const obj = part.obj
    const geometry = obj.geometry
    const position = geometry.getAttribute('position')
    const vertices = position.count
    const vertexColor = geometry.getAttribute('color')
    const indices = part.kind === 'mesh' ? (geometry.index?.count ?? vertices) : 0
    const count = obj.isInstancedMesh ? obj.count : 1
    if (!vertices || !count || (part.kind === 'mesh' && indices < 3)) continue
    const name = part.name || part.label || ''
    if (name.length > 4096) throw new Error('a part name exceeds the export limit')
    const coordsBytes = 15 * vertices + 4 * indices
    copies += count
    inputBytes += coordsBytes * count
    if (!seen.has(geometry)) {
      seen.add(geometry)
      sourceBytes += 24 * vertices + (vertexColor?.count === vertices ? 3 * vertices : 0) + (geometry.index?.count ?? 0) * 4
    }
    if (obj.isInstancedMesh) sourceBytes += count * 16 * Float32Array.BYTES_PER_ELEMENT
    if (format === '3mf') xmlBytes += (240 + 6 * name.length + vertices * 96 + Math.floor(indices / 3) * 70) * count
    if (copies > maxPlacements || sourceBytes > 96 * MiB || inputBytes > 112 * MiB || xmlBytes > 112 * MiB) {
      throw new Error('the expanded geometry exceeds the copy memory limit')
    }
    plan.push({ part, count, name })
    if ((++counter & 1023) === 0) await pause()
  }
  if (!plan.length) throw new Error('none')
  const sources = new Map()
  const entries = []
  const transfer = []
  root.updateWorldMatrix(true, false)
  const inverse = new Matrix4().copy(root.matrixWorld).invert()
  const color = new Color()
  const srgbByte = (c) => Math.round(255 * Math.max(0, Math.min(1, c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)))
  let last = performance.now()
  async function checkpoint() {
    if (performance.now() - last >= 12) {
      await pause()
      last = performance.now()
    }
    check()
  }
  async function copyArray(source, Type, length) {
    const copy = new Type(length)
    for (let i = 0; i < length; i += 32768) {
      copy.set(source.subarray(i, Math.min(length, i + 32768)), i)
      await checkpoint()
    }
    transfer.push(copy.buffer)
    return copy
  }
  for (const { part, count, name } of plan) {
    const obj = part.obj
    const geometry = obj.geometry
    if (!sources.has(geometry)) {
      const position = geometry.getAttribute('position')
      const vertexColor = geometry.getAttribute('color')
      const positions = new Float64Array(position.count * 3)
      const colors = vertexColor?.count === position.count ? new Uint8Array(positions.length) : null
      for (let i = 0; i < position.count; i++) {
        positions[3 * i] = position.getX(i)
        positions[3 * i + 1] = position.getY(i)
        positions[3 * i + 2] = position.getZ(i)
        if (colors) {
          colors[3 * i] = srgbByte(vertexColor.getX(i))
          colors[3 * i + 1] = srgbByte(vertexColor.getY(i))
          colors[3 * i + 2] = srgbByte(vertexColor.getZ(i))
        }
        if ((i & 8191) === 8191) await checkpoint()
      }
      const indices = geometry.index ? await copyArray(geometry.index.array, Uint32Array, geometry.index.count) : null
      transfer.push(positions.buffer)
      if (colors) transfer.push(colors.buffer)
      sources.set(geometry, { positions, indices, colors })
    }
    obj.updateWorldMatrix(true, false)
    const base = new Matrix4().multiplyMatrices(inverse, obj.matrixWorld).toArray()
    const matrices = obj.isInstancedMesh ? await copyArray(obj.instanceMatrix.array, Float32Array, count * 16) : null
    const source = sources.get(geometry)
    const m = Array.isArray(part.orig) ? part.orig[0] : part.orig
    const solidColor = !source.colors && m?.color && !m.userData?.generic ? m.color.getRGB(color, SRGBColorSpace).toArray().map((c) => Math.round(255 * c)) : null
    entries.push({ name, kind: part.kind, count, base, matrices, source, color: solidColor })
    await checkpoint()
  }
  check()
  return { entries, rotation: exportRotation(options.fileUp, options.target), transfer }
}

export async function writeCopyInWorker(format, copy, unit, signal, failed) {
  signal.throwIfAborted()
  let worker
  let timer
  let abort
  try {
    try {
      worker = new Worker(new URL('./export-worker.js', import.meta.url), { type: 'module' })
    } catch (error) {
      throw new Error(failed, { cause: error })
    }
    return await new Promise((resolve, reject) => {
      abort = () => {
        worker.terminate()
        reject(signal.reason)
      }
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) return abort()
      timer = setTimeout(() => reject(new Error(failed)), 8000)
      worker.onmessage = ({ data }) => {
        if (signal.aborted) return abort()
        if (data.ready) {
          clearTimeout(timer)
          try {
            worker.postMessage({ format, entries: copy.entries, rotation: copy.rotation, unit, maxBytes: SAVE_MAX_BYTES }, copy.transfer)
          } catch (error) {
            reject(new Error(failed, { cause: error }))
          }
        } else if (data.error) reject(new Error(data.error))
        else resolve(data.bytes)
      }
      worker.onerror = () => reject(new Error(failed))
      worker.onmessageerror = worker.onerror
    })
  } finally {
    clearTimeout(timer)
    if (abort) signal.removeEventListener('abort', abort)
    worker?.terminate()
  }
}
