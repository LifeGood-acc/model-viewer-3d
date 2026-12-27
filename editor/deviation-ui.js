import { UNIT_METERS } from './shared/tools-scene.js'
import { MAX_FACES, MAX_VERTICES, ZERO_MM } from './deviation.js'
import { deviationGeometry, deviationMarkers, MAP_HIGH, MAP_LOW } from './deviation-scene.js'

export function initDeviation({ t, locale, getA, getB, leaveOverlay, confirmBUnit, render, fmtLen }) {
  const $ = (id) => document.getElementById(id)
  const map = $('cmp-map')
  const run = $('dev-run')
  const clear = $('dev-clear')
  const unitB = $('dev-b-unit')
  const upB = $('dev-b-up')
  const align = $('dev-align')
  const tolerance = $('dev-tolerance')
  const status = $('dev-status')
  const results = $('dev-results')
  const scale = results.querySelector('.dev-scale')
  const num = new Intl.NumberFormat(locale, { maximumSignificantDigits: 5 })
  let lastB = null
  let worker = null
  let timer = null
  let markers = []
  unitB.append(...Object.keys(UNIT_METERS).map((u) => new Option(u, u)))
  $('dev-method').textContent = t('dev_scope', { tol: num.format(ZERO_MM) })
  const known = (u) => !u.assumed && Object.hasOwn(UNIT_METERS, u.short) ? u.short : ''
  const fileUnit = (u) => u.assigned ? '' : known(u)

  function reset(message = '') {
    worker?.terminate()
    clearTimeout(timer)
    worker = null
    for (const o of markers) {
      o.removeFromParent()
      o.geometry.dispose()
      o.material.dispose()
    }
    const restoreFocus = document.activeElement === clear
    markers = []
    results.hidden = true
    clear.hidden = true
    run.disabled = false
    status.classList.remove('dev-announcement')
    status.textContent = message
    if (restoreFocus && !map.hidden) run.focus({ preventScroll: true })
    render()
  }

  function refresh() {
    const a = getA()
    const b = getB()
    map.hidden = !a || !b
    if (b?.model !== lastB) {
      lastB = b?.model
      unitB.value = b?.unit.assigned ? known(b.unit) : ''
      upB.value = b?.up || 'y'
      reset()
    }
    if (!a || !b) return
    const unitA = known(a.unit)
    const bFileUnit = fileUnit(b.unit)
    $('dev-b-unit-row').hidden = !!bFileUnit
    const text = (side, size, u, up) => t(u ? 'dev_side' : 'dev_side_unknown', { side, size: size.map(fmtLen).join(' × '), unit: u, up: up === '-y' ? '−Y' : '+' + up.toUpperCase() })
    $('dev-a').textContent = text('A', a.size, unitA, a.up)
    const confirmedB = known(b.unit)
    const bText = text('B', b.size, confirmedB, upB.value)
    $('dev-b').textContent = b.unit.assigned ? `${bText} (${t('unit_assigned')})` : bText
  }

  for (const control of [unitB, upB, align]) control.onchange = () => { reset(); refresh() }
  tolerance.oninput = () => reset()
  clear.onclick = () => reset(worker ? t('dev_cancelled') : '')
  map.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && (worker || markers.length)) {
      event.stopPropagation()
      clear.click()
    }
  })
  run.onclick = () => {
    if (worker) return
    const a = getA()
    const b = getB()
    if (!a || !b) return
    reset()
    if (!tolerance.reportValidity()) return
    const threshold = tolerance.valueAsNumber
    const ua = known(a.unit)
    const fromB = fileUnit(b.unit)
    const ub = fromB || unitB.value
    if (!ua || !ub) {
      status.textContent = t('dev_unit')
      if (ua) unitB.focus()
      return
    }
    if (a.exploded) {
      status.textContent = t('dev_exploded')
      return
    }
    const error = (key) => reset(t(['kind', 'degenerate', 'coords', 'limit', 'budget', 'timeout'].includes(key) ? 'dev_' + key : 'dev_failed', { verts: num.format(MAX_VERTICES), faces: num.format(MAX_FACES) }))
    try {
      const ga = deviationGeometry(a.model)
      const gb = deviationGeometry(b.model)
      if (ga.kind !== gb.kind) return error('kind')
      leaveOverlay()
      if (!fromB && ub !== known(b.unit)) confirmBUnit(ub)
      const mode = align.value
      const w = new Worker(new URL('./deviation-worker.js', import.meta.url), { type: 'module' })
      worker = w
      timer = setTimeout(() => error('timeout'), 30000)
      w.onmessage = ({ data }) => {
        if (worker !== w) return
        if (!data.result) return error(data.error)
        try {
          const { a: ra, b: rb, offset } = data.result
          const max = Math.max(ra.max, rb.max)
          for (const [model, r] of [[a.model, ra], [b.model, rb]]) {
            const o = deviationMarkers(r, max)
            model.parent.add(o)
            markers.push(o)
          }
          scale.style.background = max ? `linear-gradient(90deg in srgb-linear, ${MAP_LOW}, ${MAP_HIGH})` : MAP_LOW
          scale.toggleAttribute('data-threshold', max > 0 && threshold <= max)
          scale.style.setProperty('--dev-threshold', `${max ? Math.min(1, threshold / max) * 100 : 0}%`)
          $('dev-threshold').textContent = t('dev_threshold', { tol: num.format(threshold) })
          $('dev-range').replaceChildren(...(max ? ['0 mm', `${num.format(max)} mm`] : ['0 mm']).map((v) => Object.assign(document.createElement('span'), { textContent: v })))
          const stats = (dir, r) => {
            const over = r.distances.reduce((count, distance) => count + Number(distance > threshold), 0)
            return t('dev_stats', { dir, n: num.format(r.distances.length), rms: num.format(r.rms), max: num.format(r.max), over: num.format(over) })
          }
          const lines = [stats('A → B', ra), stats('B → A', rb)]
          if (mode === 'floor') lines.push(t('dev_offset', { offset: offset.map((n) => num.format(n)).join(' / ') }))
          $('dev-values').replaceChildren(...lines.map((textContent) => Object.assign(document.createElement('div'), { textContent })))
          results.hidden = false
          status.textContent = lines.slice(0, 2).join(' · ')
          status.classList.add('dev-announcement')
          clear.textContent = t('dev_clear')
          run.disabled = false
          clearTimeout(timer)
          w.terminate()
          worker = null
          render()
        } catch {
          error('failed')
        }
      }
      w.onerror = () => { if (worker === w) error('failed') }
      clear.hidden = false
      clear.textContent = t('cancel')
      if (document.activeElement === run) clear.focus({ preventScroll: true })
      run.disabled = true
      status.classList.remove('dev-announcement')
      status.textContent = t('dev_busy')
      const payload = { a: { parts: ga.parts, up: a.up, mm: UNIT_METERS[ua] * 1000 }, b: { parts: gb.parts, up: upB.value, mm: UNIT_METERS[ub] * 1000 }, align: mode }
      w.postMessage(payload, [...ga.parts, ...gb.parts].flatMap(({ xyz, indices }) => indices ? [xyz.buffer, indices.buffer] : [xyz.buffer]))
    } catch (e) {
      error(e.message)
    }
  }

  return { refresh, reset, clip: (planes) => { for (const o of markers) { o.material.clippingPlanes = planes; o.material.needsUpdate = true } } }
}
