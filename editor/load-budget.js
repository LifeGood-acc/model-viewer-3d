// Saturate estimates so oversized declarations stay above every limit.
const MAX = Number.MAX_SAFE_INTEGER
export const budgetCount = (n) => typeof n === 'number' && n > 0 ? Math.min(MAX, Math.ceil(n)) : 0
export const budgetAdd = (a, b) => Math.min(MAX, a + b)
export const budgetMultiply = (a, b) => Math.min(MAX, a * b)

const MiB = 1024 * 1024
const geometryWarning = 256 * MiB
const geometryLimit = 1536 * MiB
const textureWarning = 1.5e9
const triangleWarning = 20e6
const pointWarning = 10e6

const fields = ['geometryBytes', 'textureBytes', 'tris', 'points', 'images']

// Each record describes one decoder or loaded model. Its input bytes and its
// estimated decoded allocation travel together through the load lifecycle.
export function assessLoad(candidate, residents) {
  const total = { bytes: 0 }
  for (const key of fields) total[key] = 0
  for (const { bytes, budget } of [...residents, candidate]) {
    total.bytes = budgetAdd(total.bytes, budgetCount(bytes))
    for (const key of fields) total[key] = budgetAdd(total[key], budgetCount(budget?.[key]))
  }
  const action = total.geometryBytes > geometryLimit ? 'refuse'
    : total.geometryBytes > geometryWarning || total.textureBytes > textureWarning ||
      total.tris > triangleWarning || total.points > pointWarning ? 'warn' : 'load'
  return { action, total, residentCount: residents.length, geometryLimit }
}

const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }
const widths = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }
const componentBytes = (type) => Object.hasOwn(widths, type) ? widths[type] : 4
const accessorWidth = (an) => (Object.hasOwn(components, an.type) ? components[an.type] : 1) * componentBytes(an.componentType)

// Mesh primitives share decoded buffer views. Sparse accessors can allocate a
// private dense array, and Draco generates independent arrays per stream.
export function gltfGeometryBytes(json) {
  const accessors = json.accessors || []
  const views = json.bufferViews || []
  const backing = new Map()
  const regular = new Set()
  const draco = new Set()
  let bytes = 0
  const reserve = (n) => { bytes = budgetAdd(bytes, n) }
  const view = (i, minimum = 0) => {
    const def = views[i]
    if (!def) return
    const meshopt = def.extensions?.KHR_meshopt_compression ?? def.extensions?.EXT_meshopt_compression
    const expanded = meshopt ? budgetMultiply(budgetCount(meshopt.count), budgetCount(meshopt.byteStride)) : 0
    backing.set(i, Math.max(backing.get(i) || 0, budgetCount(def.byteLength), expanded, minimum))
  }
  const dense = (an) => budgetMultiply(budgetCount(an.count), accessorWidth(an))
  for (const { primitives = [] } of json.meshes || []) {
    for (const primitive of primitives) {
      const source = primitive.extensions?.KHR_draco_mesh_compression
      if (source) {
        const key = JSON.stringify([source.bufferView, source.attributes, primitive.attributes, primitive.indices])
        if (!draco.has(key)) {
          draco.add(key)
          view(source.bufferView)
          for (const [name, i] of Object.entries(primitive.attributes || {})) {
            const an = accessors[i]
            if (an && Object.hasOwn(source.attributes || {}, name)) reserve(dense(an))
          }
          const index = accessors[primitive.indices]
          if (index) reserve(budgetMultiply(budgetCount(index.count), 4)) // DracoLoader returns Uint32 indices
        }
      }
      for (const [name, i] of Object.entries(primitive.attributes || {})) {
        if (!source || !Object.hasOwn(source.attributes || {}, name)) regular.add(i)
      }
      if (!source) regular.add(primitive.indices)
      for (const target of primitive.targets || []) for (const i of Object.values(target)) regular.add(i)
      if (primitive.mode === 5 || primitive.mode === 6) {
        const n = budgetCount(accessors[primitive.indices ?? primitive.attributes?.POSITION]?.count)
        reserve(budgetMultiply(Math.max(0, n - 2), 12))
      }
    }
  }
  for (const { inverseBindMatrices } of json.skins || []) regular.add(inverseBindMatrices)
  for (const { samplers = [] } of json.animations || []) {
    for (const { input, output } of samplers) {
      regular.add(input)
      regular.add(output)
    }
  }
  for (const node of json.nodes || []) {
    for (const id of Object.values(node.extensions?.EXT_mesh_gpu_instancing?.attributes || {})) regular.add(id)
  }
  for (const i of regular) {
    const an = accessors[i]
    if (!an) continue
    const stride = Math.max(budgetCount(views[an.bufferView]?.byteStride), accessorWidth(an))
    const span = budgetMultiply(budgetCount(an.count), stride)
    if (views[an.bufferView]) view(an.bufferView, span)
    else reserve(dense(an))
    if (an.sparse) {
      if (views[an.bufferView]) reserve(span)
      const n = budgetCount(an.sparse.count)
      view(an.sparse.indices?.bufferView, budgetMultiply(n, componentBytes(an.sparse.indices?.componentType)))
      view(an.sparse.values?.bufferView, budgetMultiply(n, accessorWidth(an)))
    }
  }
  for (const n of backing.values()) reserve(n)
  return bytes
}
