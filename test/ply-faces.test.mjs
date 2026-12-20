import test from 'node:test'
import assert from 'node:assert/strict'
import { validatePlyFaces } from '../editor/ply-faces.js'

const encode = (text) => new TextEncoder().encode(text)
const vertices = 'element vertex 3\nproperty float x\nproperty float y\nproperty float z\n'
const xyz = '0 0 0\n1 0 0\n0 1 0\n'
const face = (type = 'int', name = 'vertex_indices') => `element face 1\nproperty list uchar ${type} ${name}\nproperty uchar red\n`
const ascii = (refs, type) => encode(`ply\nformat ascii 1.0\n${vertices}${face(type)}end_header\n${xyz}${refs} 255\n`).buffer

test('PLY: finite points do not excuse invalid raw indices, including overflowing integers', () => {
  assert.equal(validatePlyFaces(ascii('3 0 1 2')), true)
  for (const refs of ['3 0 1 3', '3 0 -1 2', '3 0 1e0 2', '3 0 1 4294967296', '3 1 2', '3 0 NaN 2']) {
    assert.throws(() => validatePlyFaces(ascii(refs)), /ply_bad_face/, refs)
  }
  assert.throws(() => validatePlyFaces(ascii('3 0 0.5 2', 'float')), /ply_bad_face/)
  assert.equal(validatePlyFaces(encode(`ply\nformat ascii 1.0\n${vertices}end_header\n${xyz}`).buffer), false)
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
    assert.equal(validatePlyFaces(bytes.buffer), true)
    body.setInt32(9, 3, little)
    assert.throws(() => validatePlyFaces(bytes.buffer), /ply_bad_face/)
    body.setInt32(9, 2, little)
    assert.throws(() => validatePlyFaces(bytes.slice(0, -1).buffer), /ply_bad_face/)
  })
}
