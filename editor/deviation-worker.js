import { measureDeviation } from './deviation.js'

self.onmessage = ({ data }) => {
  try {
    const result = measureDeviation(data)
    self.postMessage({ result }, [result.a.positions.buffer, result.a.distances.buffer, result.b.positions.buffer, result.b.distances.buffer])
  } catch (e) {
    self.postMessage({ error: e.message })
  }
}
