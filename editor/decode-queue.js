// The consumer can stop waiting even when the physical operation cannot stop itself.
export function abortable(promise, signal) {
  if (!signal) return promise
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

export function createDecodeQueue(dispose, { allowRetiring = false } = {}) {
  let active = null
  let retiring = null
  let wake
  let changed = new Promise((resolve) => { wake = resolve })
  const notify = () => {
    wake()
    changed = new Promise((resolve) => { wake = resolve })
  }
  async function wait(signal, onWait) {
    if (active) onWait?.()
    while (active) await abortable(changed, signal)
    signal.throwIfAborted()
  }
  return {
    wait,
    get retainedCosts() {
      return [active?.cost, retiring?.cost].filter(Boolean)
    },
    async run(decode, signal, onWait, cost = {}) {
      // Recheck synchronously before taking the slot so two waiters cannot
      // both acquire it after a single decode releases it.
      while (active) await wait(signal, onWait)
      signal.throwIfAborted()
      const current = { cost, signal }
      const detach = () => {
        if (allowRetiring && !retiring && active === current) {
          retiring = current
          active = null
          notify()
        }
      }
      active = current
      signal.addEventListener('abort', detach, { once: true })
      const task = Promise.resolve().then(() => {
        signal.throwIfAborted()
        return decode()
      }).then((result) => {
        if (signal.aborted) {
          dispose(result)
          signal.throwIfAborted()
        }
        return result
      })
      const release = () => {
        signal.removeEventListener('abort', detach)
        if (retiring === current) {
          retiring = null
          // A second cancelled decode can retire once the earlier one drains.
          if (active?.signal.aborted) {
            retiring = active
            active = null
          }
        }
        if (active === current) active = null
        notify()
      }
      void task.then(release, release)
      return abortable(task, signal)
    },
  }
}
