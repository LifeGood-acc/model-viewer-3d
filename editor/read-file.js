import { abortable } from './decode-queue.js'

// Stream large files so cancelling a replacement releases its reader promptly.
export async function readFile(file, signal, onProgress = () => {}) {
  signal.throwIfAborted()
  if (file.size < 4 * 1024 * 1024 || typeof file.stream !== 'function') {
    const bytes = await abortable(file.arrayBuffer(), signal)
    signal.throwIfAborted()
    return bytes
  }
  const out = new Uint8Array(file.size)
  const reader = file.stream().getReader()
  const cancel = () => { void reader.cancel().catch(() => {}) }
  signal.addEventListener('abort', cancel, { once: true })
  let got = 0
  try {
    onProgress(0)
    for (;;) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) break
      out.set(value, got)
      got += value.length
      onProgress(got / file.size)
    }
    if (got !== file.size) throw new Error(`the file ended after ${got} of ${file.size} bytes`)
    return out.buffer
  } finally {
    cancel()
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}
