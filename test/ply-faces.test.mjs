import test from 'node:test'
import assert from 'node:assert/strict'
import { BufferGeometry, Float32BufferAttribute } from '../editor/vendor/three.core.js'
import { validateLoadedPlyFaces, validatePlyFaces } from '../editor/ply-faces.js'

const encode = (text) => new TextEncoder().encode(text)
const vertices = 'element vertex 3\nproperty float x\nproperty float y\nproperty float z\n'
const xyz = '0 0 0\n1 0 0\n0 1 0\n'
const face = (type = 'int', name = 'vertex_indices') => `element face 1\nproperty list uchar ${type} ${name}\nproperty uchar red\n`
const ascii = (refs, type) => encode(`ply\nformat ascii 1.0\n${vertices}${face(type)}end_header\n${xyz}${refs} 255\n`).buffer

test('PLY: finite points do not excuse invalid raw indices, including overflowing integers', () => {
  assert.deepEqual(validatePlyFaces(ascii('3 0 1 2')), { vertices: 3, corners: 3 })
  for (const refs of ['3 0 1 3', '3 0 -1 2', '3 0 1e0 2', '3 0 1 4294967296', '3 1 2', '3 0 NaN 2']) {
    assert.throws(() => validatePlyFaces(ascii(refs)), /ply_bad_face/, refs)
  }
  assert.throws(() => validatePlyFaces(ascii('3 0 0.5 2', 'float')), /ply_bad_face/)
  assert.deepEqual(validatePlyFaces(encode(`ply\nformat ascii 1.0\n${vertices}end_header\n${xyz}`).buffer), { vertices: 3, corners: 0 })
})

for (const little of [true, false]) {
  test(`PLY: raw binary references before colors or UVs are expanded (${little ? 'little' : 'big'} endian)`, () => {
    const endian = little ? 'little' : 'big'
    const header = encode(`ply\r\nformat binary_${endian}_endian 1.0\n${face('int', 'vertex_index')}${vertices}end_header\r\n`.replace(/\r?\n/g, '\r\n'))
    const bytes = new Uint8Array(header.length + 14 + 36)
    bytes.set(header)
    const body = new DataView(bytes.buffer, header.length)
    body.setUint8(0, 3)
    body.setInt32(1, 0, little)
    body.setInt32(5, 1, little)
    body.setInt32(9, 2, little)
    body.setUint8(13, 255)
    body.setFloat32(26, 1, little)
    body.setFloat32(42, 1, little)
    assert.deepEqual(validatePlyFaces(bytes.buffer), { vertices: 3, corners: 3 })
    body.setInt32(9, 3, little)
    assert.throws(() => validatePlyFaces(bytes.buffer), /ply_bad_face/)
    body.setInt32(9, 2, little)
    assert.throws(() => validatePlyFaces(bytes.slice(0, -1).buffer), /ply_bad_face/)
  })
}

test('PLY: reject duplicate face fields before the loader can overwrite a valid list', () => {
  const mesh = (fields, row) => encode(`ply\nformat ascii 1.0\n${vertices}element face 1\n${fields}end_header\n${xyz}${row}\n`).buffer
  const indices = 'property list uchar int vertex_indices\n'
  const legacy = 'property list uchar int vertex_index\n'
  assert.deepEqual(validatePlyFaces(mesh(legacy, '3 0 1 2')), { vertices: 3, corners: 3 })
  assert.throws(() => validatePlyFaces(mesh(indices + indices, '3 0 1 2 3 0 1 3')), /ply_ambiguous/)
  assert.throws(() => validatePlyFaces(mesh(legacy + legacy, '3 0 1 2 3 0 1 3')), /ply_ambiguous/)
  assert.throws(() => validatePlyFaces(mesh(indices + legacy, '3 0 1 2 3 0 1 2')), /ply_ambiguous/)
  assert.throws(() => validatePlyFaces(mesh(indices + 'property int vertex_indices\n', '3 0 1 2 0')), /ply_ambiguous/)
})

test('PLY: reject duplicate binary face fields before reading any records', () => {
  const input = encode(`ply\nformat binary_little_endian 1.0\n${vertices}element face 1\nproperty list uchar int vertex_indices\nproperty list uchar int vertex_indices\nend_header\n`)
  assert.throws(() => validatePlyFaces(input.buffer), /ply_ambiguous/)
})

test('PLY: validate the loaded index buffer or the expanded face corners against the checked input', () => {
  const geometry = new BufferGeometry()
  const faces = { vertices: 4, corners: 3 }
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], 3))
  geometry.setIndex([0, 1, 2])
  assert.doesNotThrow(() => validateLoadedPlyFaces(geometry, faces))
  assert.doesNotThrow(() => validateLoadedPlyFaces(geometry.toNonIndexed(), faces))
  geometry.setIndex([0, 1, 4])
  assert.throws(() => validateLoadedPlyFaces(geometry, faces), /ply_bad_face/)
  geometry.setIndex([0, 1, 2, 1, 2, 3])
  assert.throws(() => validateLoadedPlyFaces(geometry, faces), /ply_bad_face/)
  assert.throws(() => validateLoadedPlyFaces(geometry, { vertices: 4, corners: 0 }), /ply_bad_face/)
  geometry.setIndex(null)
  assert.throws(() => validateLoadedPlyFaces(geometry, faces), /ply_bad_face/)
  assert.doesNotThrow(() => validateLoadedPlyFaces(geometry, { vertices: 4, corners: 0 }))
})

test('PLY: a quad has six loaded corners', () => {
  const quad = ascii('4 0 1 2 3')
  const withFourVertices = new TextDecoder().decode(quad).replace('element vertex 3', 'element vertex 4').replace(xyz, xyz + '1 1 0\n')
  assert.deepEqual(validatePlyFaces(encode(withFourVertices).buffer), { vertices: 4, corners: 6 })
})

test('PLY: reject ambiguous body boundaries that the loader could interpret differently', () => {
  const mesh = new TextDecoder().decode(ascii('3 0 1 2'))
  const earlierMarker = mesh.replace('format ascii 1.0\n', 'format ascii 1.0\ncomment end_header here\n')
  assert.throws(() => validatePlyFaces(encode(earlierMarker).buffer), /ply_bad_face/)
  const mismatchedNewline = mesh.replace('format ascii', 'format binary_little_endian').replace('end_header\n', 'end_header\r\n')
  assert.throws(() => validatePlyFaces(encode(mismatchedNewline).buffer), /ply_bad_face/)
  assert.deepEqual(validatePlyFaces(encode(mesh.replaceAll('\n', '\r\n')).buffer), { vertices: 3, corners: 3 })
})
