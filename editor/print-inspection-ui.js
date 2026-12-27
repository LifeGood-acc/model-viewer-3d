import * as THREE from 'three'
import { deviationGeometry } from './deviation-scene.js'
import { clipEdge } from './mesh-diagnostics.js'
import { lookAtSpot } from './shared/overlap-scene.js'
import { UNIT_METERS } from './shared/tools-scene.js'

const colors = { thin: 0xff416e, overhang: 0xe9aa16, open: 0xff7025, nonmanifold: 0xcc36ff, pinch: 0x87ed49, degenerate: 0x35ccff }

export function initPrintInspection({ host, t, fmt, fmtLen, getModel, snapshot, view, render }) {
  const node = (tag, props) => Object.assign(document.createElement(tag), props)
  const button = (key, id) => node('button', { type: 'button', textContent: t(key), id })
  const label = (key, input) => {
    const element = node('label', { className: 'row wrap' })
    element.append(node('span', { textContent: t(key) }), input)
    return element
  }
  const start = button('print_run', 'print-run')
  const clear = button('edge_clear', 'print-clear')
  start.dataset.needsModel = ''
  clear.hidden = true
  const mode = node('select', { id: 'print-mode' })
  mode.add(new Option(t('print_walls'), 'walls'))
  mode.add(new Option(t('print_geometry'), 'print'))
  const unitThreshold = node('input', { id: 'print-mm', type: 'number', min: '0.001', step: 'any', value: '1' })
  const direction = node('select', { id: 'print-axis' })
  direction.add(new Option(t('print_model_up'), 'up'))
  for (const axis of 'XYZ') {
    direction.add(new Option('+' + axis, axis.toLowerCase() + '+'))
    direction.add(new Option('−' + axis, axis.toLowerCase() + '-'))
  }
  const angle = node('input', { id: 'print-angle', type: 'number', min: '0', max: '90', step: 'any', value: '45' })
  const thresholdRow = label('print_threshold', unitThreshold)
  const axisRow = label('print_direction', direction)
  const angleRow = label('print_angle', angle)
  const controls = node('div', { className: 'row wrap' })
  controls.append(start, clear)
  const method = node('p', { className: 'hint' })
  const status = node('p', { id: 'print-status', className: 'hint' })
  status.setAttribute('role', 'status')
  const category = node('select', { id: 'print-finding' })
  category.setAttribute('aria-label', t('print_finding'))
  const index = node('input', { id: 'print-finding-index', type: 'number', min: '1', step: '1', value: '1' })
  index.setAttribute('aria-label', t('print_finding_number'))
  const jumpButton = button('edge_jump', 'print-jump')
  const navigation = node('div', { className: 'row wrap', hidden: true })
  navigation.append(category, index, jumpButton)
  const detail = node('p', { id: 'print-finding-detail', className: 'hint' })
  detail.setAttribute('role', 'status')
  const card = node('details', { id: 'print-inspection' })
  card.append(node('summary', { textContent: t('print_title') }), label('print_mode', mode), thresholdRow, axisRow, angleRow, controls, method, status, navigation, detail)
  host.replaceChildren(card)
  let worker = null
  let timer = null
  let clip = null
  let valid = null
  let overlay = null
  let focused = null
  let findings = null

  function dispose(object) {
    if (!object) return
    object.removeFromParent()
    object.traverse((child) => {
      child.geometry?.dispose()
      child.material?.dispose()
    })
  }
  function reset(message = '') {
    const focus = clear === document.activeElement || navigation.contains(document.activeElement)
    worker?.terminate()
    clearTimeout(timer)
    worker = timer = valid = null
    dispose(overlay)
    overlay = focused = findings = null
    category.replaceChildren()
    navigation.hidden = clear.hidden = true
    start.removeAttribute('aria-busy')
    status.textContent = message
    detail.textContent = ''
    if (focus) start.focus({ preventScroll: true })
    render()
  }
  function validate() {
    if (!valid || valid()) return true
    reset(t('print_changed'))
    return false
  }
  function updateMode() {
    const walls = mode.value === 'walls'
    thresholdRow.hidden = !walls
    axisRow.hidden = angleRow.hidden = walls
    method.textContent = t(walls ? 'print_wall_method' : 'print_geometry_method')
  }
  function mark(kind, points, active = false) {
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    const options = { color: active ? 0xffffe0 : colors[kind], clippingPlanes: clip ? [clip] : null, depthWrite: false, depthTest: false, toneMapped: false }
    const isEdge = kind === 'open' || kind === 'nonmanifold'
    const object = isEdge
      ? new THREE.LineSegments(geometry, new THREE.LineBasicMaterial(options))
      : new THREE.Points(geometry, new THREE.PointsMaterial({ ...options, size: active ? 12 : 6, sizeAttenuation: false }))
    object.renderOrder = active ? 33 : 32
    overlay.add(object)
    return object
  }
  function jump() {
    if (!validate()) return
    const list = findings?.[category.value]
    if (!list?.length) return
    const i = Math.max(1, Math.min(list.length, Math.trunc(index.valueAsNumber) || 1))
    index.max = String(list.length)
    index.value = String(i)
    const { points, value } = list[i - 1]
    dispose(focused)
    focused = null
    overlay.updateWorldMatrix(true, false)
    const a = new THREE.Vector3().fromArray(points).applyMatrix4(overlay.matrixWorld)
    const b = points.length === 6 ? new THREE.Vector3().fromArray(points, 3).applyMatrix4(overlay.matrixWorld) : a.clone()
    if (!clipEdge(a, b, clip)) {
      detail.textContent = t('edge_clipped')
      render()
      return
    }
    const unit = category.value === 'thin' ? 'mm' : '°'
    detail.textContent = value === undefined ? t('print_' + category.value) : t('print_value', { value: fmtLen(value), unit })
    focused = mark(category.value, points, true)
    const { camera, controls, diag } = view()
    lookAtSpot({ camera, controls }, new THREE.Box3().setFromPoints([a, b]), Math.max(diag * 0.02, camera.near * 32))
    render()
  }
  category.onchange = () => { index.value = '1'; jump() }
  index.onchange = jump
  jumpButton.onclick = jump
  clear.onclick = () => reset(worker ? t('dev_cancelled') : '')
  card.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && (worker || overlay)) {
      event.stopPropagation()
      clear.click()
    }
  })
  mode.onchange = () => { reset(); updateMode() }
  for (const input of [unitThreshold, direction, angle]) input.oninput = () => reset()
  updateMode()

  start.onclick = () => {
    if (worker) return
    reset()
    const source = getModel()
    if (!source.model) return
    if (source.playing || source.exploded) {
      status.textContent = t('print_assembled')
      return
    }
    const modeValue = mode.value
    const walls = modeValue === 'walls'
    const mm = !source.unit.assumed && Object.hasOwn(UNIT_METERS, source.unit.short) ? UNIT_METERS[source.unit.short] * 1000 : 0
    if (walls && !mm) {
      status.textContent = t('print_units')
      return
    }
    const input = walls ? unitThreshold : angle
    if (!input.value || !input.reportValidity()) return
    const axis = direction.value === 'up' ? (source.up === '-y' ? 'y-' : source.up + '+') : direction.value
    const fail = (why) => reset(t(['kind', 'coords', 'limit', 'budget'].includes(why) ? 'print_' + why : 'print_error'))
    try {
      const { parts, kind } = deviationGeometry(source.model, { respectMirroring: true })
      if (kind !== 'mesh') return fail('kind')
      const sameScene = snapshot()
      valid = () => {
        const now = getModel()
        return now.model === source.model && now.up === source.up && now.unit === source.unit && !now.playing && !now.exploded && sameScene()
      }
      const w = new Worker(new URL('./print-inspection-worker.js', import.meta.url), { type: 'module' })
      worker = w
      timer = setTimeout(() => fail('budget'), 30000)
      w.onerror = () => { if (worker === w) fail('error') }
      w.onmessage = ({ data }) => {
        if (worker !== w || !validate()) return
        if (!data.result) return fail(data.error)
        try {
          const { checked, unresolved, counts, marks } = data.result
          w.terminate()
          clearTimeout(timer)
          worker = timer = null
          findings = marks
          overlay = new THREE.Group()
          overlay.name = 'print-inspection-marks'
          source.model.parent.add(overlay)
          for (const [key, list] of Object.entries(marks)) {
            mark(key, list.flatMap(({ points }) => points))
            category.add(new Option(`${t('print_' + key)} (${fmt(list.length)} / ${fmt(counts[key])})`, key))
          }
          navigation.hidden = !category.options.length
          index.value = '1'
          if (!navigation.hidden) index.max = String(marks[category.value].length)
          const count = Object.fromEntries(Object.entries(counts).map(([key, n]) => [key, fmt(n)]))
          const coverage = t('print_coverage', { checked: fmt(checked), unresolved: fmt(unresolved) })
          const limited = Object.keys(colors).some((key) => (marks[key]?.length ?? 0) < counts[key])
          const notes = [t(walls ? 'print_wall_result' : 'print_geometry_result', count), coverage, limited ? t('print_display_limit') : '']
          if (unresolved) notes.push(t('print_partial'))
          status.textContent = notes.filter(Boolean).join(' ')
          start.removeAttribute('aria-busy')
          clear.textContent = t('edge_clear')
          render()
        } catch {
          fail('error')
        }
      }
      clear.hidden = false
      clear.textContent = t('cancel')
      start.setAttribute('aria-busy', 'true')
      status.textContent = t('print_running')
      const payload = { parts, mode: modeValue, mm, threshold: unitThreshold.valueAsNumber, axis, angle: angle.valueAsNumber }
      w.postMessage(payload, parts.flatMap(({ xyz, indices }) => [xyz.buffer, indices.buffer]))
    } catch (error) {
      fail(error.message)
    }
  }
  return {
    invalidate: () => reset(worker || overlay ? t('print_changed') : ''),
    validate,
    setClip(plane) {
      clip = plane
      for (const child of overlay?.children || []) {
        child.material.clippingPlanes = clip ? [clip] : null
        child.material.needsUpdate = true
      }
    },
  }
}
