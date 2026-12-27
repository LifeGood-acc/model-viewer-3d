import { Matrix4, Vector3 } from './vendor/three.module.js'
import { cleanPart, rotateInPlace, triangleCount, vertexCount, write3MF, writePLY } from './shared/export.js'

const writers = { ply: writePLY, '3mf': write3MF }

export function serializeCopy(format, parts, unit) {
  return writers[format](parts, { unit })
}

export function placeCopy(entries, rotation) {
  const parts = []
  const base = new Matrix4()
  const matrix = new Matrix4()
  const point = new Vector3()
  for (const { source, matrices, count, base: transform, name, kind, color } of entries) {
    base.fromArray(transform)
    for (let copy = 0; copy < count; copy++) {
      if (matrices) matrix.fromArray(matrices, copy * 16).premultiply(base)
      else matrix.copy(base)
      const positions = new Float32Array(source.positions.length)
      for (let i = 0; i < positions.length; i += 3) point.fromArray(source.positions, i).applyMatrix4(matrix).toArray(positions, i)
      rotateInPlace(positions, rotation)
      const flipped = kind === 'mesh' && matrix.determinant() < 0
      let indices = kind === 'mesh' ? source.indices : null
      if (flipped) {
        indices = indices?.slice() ?? Uint32Array.from({ length: positions.length / 3 }, (_, i) => i)
        for (let i = 0; i + 2 < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]]
      }
      parts.push({ name, kind, positions, indices, colors: source.colors, color })
    }
  }
  return parts
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({ data: { format, entries, rotation, unit, maxBytes } }) => {
    try {
      let parts = placeCopy(entries, rotation)
      if (format === 'ply') {
        parts = parts.map((p) => p.kind === 'mesh' ? cleanPart(p) : p).filter((p) => p.kind === 'points' || triangleCount(p) > 0)
        const width = parts.some((p) => p.colors || p.color) ? 15 : 12
        const body = parts.reduce((n, p) => n + vertexCount(p) * width + (p.kind === 'mesh' ? triangleCount(p) * 13 : 0), 0)
        if (body >= maxBytes) throw new Error('the export exceeds the output memory limit')
      }
      const bytes = await serializeCopy(format, parts, unit)
      if (bytes.byteLength > maxBytes) throw new Error('the export exceeds the output memory limit')
      self.postMessage({ bytes }, [bytes.buffer])
    } catch (error) {
      self.postMessage({ error: String(error?.message || error) })
    }
  }
  self.postMessage({ ready: true })
}
