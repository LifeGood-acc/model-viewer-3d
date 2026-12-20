// Validate the face references before PLYLoader coerces them to unsigned indices or expands per-face colors and UVs.
const types = Object.create(null)
const decimalInt = /^[+-]?\d+$/
const decimalFloat = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
for (const [names, size, read] of [
  ['char int8', 1, 'getInt8'], ['uchar uint8', 1, 'getUint8'],
  ['short int16', 2, 'getInt16'], ['ushort uint16', 2, 'getUint16'],
  ['int int32', 4, 'getInt32'], ['uint uint32', 4, 'getUint32'],
  ['float float32', 4, 'getFloat32'], ['double float64', 8, 'getFloat64'],
]) {
  for (const name of names.split(' ')) types[name] = { size, read }
}

function readHeader(bytes) {
  const decoder = new TextDecoder()
  const elements = []
  let format
  let offset = 0
  while (offset < bytes.length) {
    const start = offset
    while (offset < bytes.length && bytes[offset] !== 10 && bytes[offset] !== 13) offset++
    const line = decoder.decode(bytes.subarray(start, offset)).trim()
    if (start === 0 && line !== 'ply') return null
    if (bytes[offset++] === 13 && bytes[offset] === 10) offset++
    if (line === 'end_header') return { format, elements, offset }
    const [key, a, b, c, d] = line.split(/\s+/)
    if (key === 'format') format = a
    if (key === 'element') elements.push({ name: a, count: decimalInt.test(b) ? Number(b) : NaN, properties: [] })
    if (key === 'property') {
      elements.at(-1)?.properties.push(a === 'list' ? { name: d, count: b, type: c } : { name: b, type: a })
    }
  }
  return null
}

// Returns whether the file contains a triangle or quad recognized by the loader. Point-only files need no body scan.
export function validatePlyFaces(buffer) {
  const bytes = new Uint8Array(buffer)
  const header = readHeader(bytes)
  if (!header) return false
  let last = -1
  let vertexCount = 0
  for (const [i, element] of header.elements.entries()) {
    if (element.name === 'vertex') vertexCount += element.count
    if (element.name === 'vertex' || (element.name === 'face' && element.count !== 0)) last = i
  }
  if (!header.elements.some((e) => e.name === 'face' && e.count !== 0)) return false
  const invalid = () => { throw new Error('ply_bad_face') }
  if (!Number.isSafeInteger(vertexCount) || vertexCount <= 0) invalid()

  let offset = header.offset
  const ascii = header.format === 'ascii'
  const littleEndian = header.format === 'binary_little_endian'
  const view = new DataView(buffer)
  const decoder = new TextDecoder()

  function read(type, count, consume) {
    if (!types[type] || !Number.isSafeInteger(count) || count < 0) invalid()
    if (ascii) {
      // Consume in place without materializing the loader's full token array a second time.
      for (let i = 0; i < count; i++) {
        while (offset < bytes.length && bytes[offset] <= 32) offset++
        const start = offset
        while (offset < bytes.length && bytes[offset] > 32) offset++
        if (start === offset) invalid()
        if (consume) {
          const value = decoder.decode(bytes.subarray(start, offset))
          const pattern = types[type].read.startsWith('getFloat') ? decimalFloat : decimalInt
          if (!pattern.test(value)) invalid()
          consume(Number(value))
        }
      }
    } else {
      const { size, read: getter } = types[type]
      if (count > Math.floor((bytes.length - offset) / size)) invalid()
      if (consume) for (let i = 0; i < count; i++) consume(view[getter](offset + i * size, littleEndian))
      offset += count * size
    }
  }

  let hasTriangles = false
  for (let i = 0; i <= last; i++) {
    const { name, count, properties } = header.elements[i]
    if (!Number.isSafeInteger(count) || count < 0 || (count > 0 && !properties.length)) invalid()
    const references = name === 'face' && (properties.find((p) => p.name === 'vertex_indices') || properties.find((p) => p.name === 'vertex_index'))
    if (name === 'face' && count && !references?.count) invalid()
    if (!ascii && properties.every((p) => !p.count)) {
      let stride = 0
      for (const p of properties) {
        if (!types[p.type]) invalid()
        stride += types[p.type].size
      }
      if (stride && count > Math.floor((bytes.length - offset) / stride)) invalid()
      offset += count * stride
      continue
    }
    for (let row = 0; row < count; row++) {
      for (const p of properties) {
        if (!p.count) {
          read(p.type, 1)
          continue
        }
        let length
        read(p.count, 1, (n) => { length = n })
        if (p === references) {
          read(p.type, length, (n) => {
            if (!Number.isSafeInteger(n) || n < 0 || n >= vertexCount) invalid()
          })
          hasTriangles ||= length === 3 || length === 4
        } else read(p.type, length)
      }
    }
  }
  return hasTriangles
}
