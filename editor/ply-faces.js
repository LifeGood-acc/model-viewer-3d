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

function invalid(reason = 'ply_bad_face') {
  throw new Error(reason)
}

function readHeader(bytes) {
  const decoder = new TextDecoder()
  const elements = []
  const names = new Set()
  let format
  let offset = 0
  let crlf = false
  let earlierTerminator = false
  while (offset < bytes.length) {
    const start = offset
    while (offset < bytes.length && bytes[offset] !== 10 && bytes[offset] !== 13) offset++
    const raw = decoder.decode(bytes.subarray(start, offset))
    const line = raw.trim()
    const firstNewline = offset
    const hasCRLF = bytes[offset] === 13 && bytes[offset + 1] === 10
    offset += hasCRLF ? 2 : 1
    if (start === 0) {
      if (line !== 'ply') return null
      crlf = raw === 'ply' && hasCRLF
    }
    if (line === 'end_header') {
      // PLYLoader locates the ASCII body with a regex and uses the first line's newline convention for binary offsets.
      const badBoundary = format === 'ascii' ? earlierTerminator : offset !== firstNewline + (crlf ? 2 : 1)
      if (!format || raw !== 'end_header' || firstNewline >= bytes.length || badBoundary) invalid()
      return { format, elements, offset }
    }
    earlierTerminator ||= /end_header(?:\s|$)/.test(raw)
    const [key, a, b, c, d] = line.split(/\s+/)
    if (key === 'format') {
      if (format !== undefined) invalid('ply_ambiguous')
      if (!['ascii', 'binary_little_endian', 'binary_big_endian'].includes(a)) invalid()
      format = a
    }
    if (key === 'element') {
      if (names.has(a)) invalid('ply_ambiguous')
      names.add(a)
      elements.push({ name: a, count: decimalInt.test(b) ? Number(b) : NaN, properties: new Map() })
    }
    if (key === 'property') {
      const current = elements.at(-1)
      if (!current) invalid()
      const name = a === 'list' ? d : b
      if (current.properties.has(name)) invalid('ply_ambiguous')
      current.properties.set(name, a === 'list' ? { count: b, type: c } : { type: a })
    }
  }
  return null
}

const isSpace = (byte) => byte === 32 || (byte >= 9 && byte <= 13)

// Count corners before PLYLoader can coerce or expand them. A quad becomes two triangles.
export function validatePlyFaces(buffer) {
  const bytes = new Uint8Array(buffer)
  const header = readHeader(bytes)
  if (!header) return { vertices: 0, corners: 0 }
  const faceBlock = header.elements.findIndex((e) => e.name === 'face')
  const vertexBlock = header.elements.findIndex((e) => e.name === 'vertex')
  const face = header.elements[faceBlock]
  const vertexCount = header.elements[vertexBlock]?.count ?? 0
  const indices = face?.properties.get('vertex_indices')
  const index = face?.properties.get('vertex_index')
  if (indices && index) invalid('ply_ambiguous')
  if (!face || face.count === 0) return { vertices: vertexCount, corners: 0 }
  const references = indices || index
  if (!references?.count || !Number.isSafeInteger(vertexCount) || vertexCount <= 0) invalid()
  // Verify records through both blocks even if a binary file places faces before vertices.
  const last = Math.max(vertexBlock, faceBlock)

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
        while (offset < bytes.length && isSpace(bytes[offset])) offset++
        const start = offset
        while (offset < bytes.length && !isSpace(bytes[offset])) {
          if (bytes[offset] < 33 || bytes[offset] > 126) invalid()
          offset++
        }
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

  let corners = 0
  for (let i = 0; i <= last; i++) {
    const { count, properties: fields } = header.elements[i]
    const properties = [...fields.values()]
    if (!Number.isSafeInteger(count) || count < 0 || (count > 0 && !properties.length)) invalid()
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
          if (length === 3) corners += 3
          if (length === 4) corners += 6
        } else read(p.type, length)
      }
    }
  }
  return { vertices: vertexCount, corners }
}

// Check the actual geometry too, before either viewer publishes it or computes normals and volume.
export function validateLoadedPlyFaces(geometry, { vertices, corners }) {
  const index = geometry.getIndex()
  if (!corners) {
    if (index) invalid()
    return
  }
  const position = geometry.getAttribute('position')
  if (!position || position.itemSize !== 3 || !position.array.every(Number.isFinite)) invalid()
  if (!index) {
    // The loader expands indexed vertices when it adds per-face UVs or colors.
    if (position.count !== corners) invalid()
    return
  }
  if (index.count !== corners || index.itemSize !== 1 || position.count !== vertices) invalid()
  for (const vertex of index.array) {
    if (!Number.isSafeInteger(vertex) || vertex < 0 || vertex >= position.count) invalid()
  }
}
