import { glbBudget, gltfExternalUris, gltfNeeds, gltfSceneBudget, gltfToGlb, readGlbJson, stripBasisu } from './gltf-pack.js'

self.onmessage = ({ data }) => {
  try {
    let json = data.json
    if (!json && (data.stage === 'inspect' || data.type === 'gltf')) {
      try {
        json = JSON.parse((data.text ?? new TextDecoder().decode(data.buffer)).replace(/^\uFEFF/, ''))
      } catch {
        throw new Error('gltf_bad_json')
      }
    }
    if (data.stage === 'inspect') {
      if (gltfSceneBudget(json).tooLarge) throw new Error('gltf_scene_limit')
      self.postMessage({ uris: gltfExternalUris(json) })
      return
    }
    let glb = data.buffer
    let missingImages = []
    if (json) ({ glb, missingImages } = gltfToGlb(json, (uri) => data.files.get(uri), data.maxBytes))
    const budget = glbBudget(glb)
    if (budget?.tooLarge) throw new Error('gltf_scene_limit')
    const needs = gltfNeeds(readGlbJson(glb))
    let dropped = 0
    if (needs.ktx2) ({ glb, dropped } = stripBasisu(glb))
    self.postMessage({ glb, budget, needs, missingImages, dropped }, [glb])
  } catch (error) {
    self.postMessage({ error: {
      message: String(error?.message || error), missing: error.missing, uri: error.uri, bytes: error.bytes,
    } })
  }
}
