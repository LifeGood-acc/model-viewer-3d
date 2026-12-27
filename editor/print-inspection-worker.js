import { inspectMesh } from './print-inspection.js'

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ result: inspectMesh(data) })
  } catch (error) {
    self.postMessage({ error: error.message })
  }
}
