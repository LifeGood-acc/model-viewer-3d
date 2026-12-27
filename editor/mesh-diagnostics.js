import * as THREE from 'three'
import { lookAtSpot } from './shared/overlap-scene.js'

const colors = { 1: 0xff9d24, 2: 0xcc36ff }

export function clipEdge(a, b, plane) {
  if (!plane) return true
  const da = plane.distanceToPoint(a)
  const db = plane.distanceToPoint(b)
  if (da < 0 && db < 0) return false
  if (da < 0) a.lerp(b, da / (da - db))
  else if (db < 0) b.lerp(a, db / (db - da))
  return true
}

export function initMeshDiagnostics({ host, t, fmt, root, visibleParts, isPlaying, assemble, snapshot, analyze, view, render }) {
  const button = (text) => Object.assign(document.createElement('button'), { type: 'button', textContent: t(text) })
  const start = button('edge_check')
  const clear = button('edge_clear')
  start.dataset.needsModel = ''
  const status = Object.assign(document.createElement('p'), { className: 'hint' })
  status.setAttribute('role', 'status')
  status.dataset.src = 'derived'
  const group = document.createElement('select')
  group.setAttribute('aria-label', t('edge_group'))
  const edge = Object.assign(document.createElement('input'), { type: 'number', min: '1', step: '1', value: '1' })
  edge.setAttribute('aria-label', t('edge_number'))
  edge.dataset.src = 'ui'
  edge.className = 'edge-index'
  const go = button('edge_jump')
  const actions = Object.assign(document.createElement('div'), { className: 'row wrap' })
  actions.append(start, clear)
  const choices = Object.assign(document.createElement('div'), { className: 'row wrap', hidden: true })
  choices.append(group, edge, go)
  host.replaceChildren(actions, status, choices)
  clear.hidden = true
  let serial = 0
  let cancel = null
  let mark = null
  let focusMark = null
  let groups = []
  let valid = null
  let clip = null
  let clippedJump = false

  function dispose(object) {
    if (!object) return
    object.removeFromParent()
    object.traverse((node) => {
      node.geometry?.dispose()
      node.material?.dispose()
    })
  }

  function reset() {
    const restoreFocus = clear === document.activeElement || choices.contains(document.activeElement)
    serial++
    cancel?.()
    cancel = null
    dispose(mark)
    mark = focusMark = null
    groups = []
    valid = null
    clippedJump = false
    group.replaceChildren()
    choices.hidden = true
    clear.hidden = true
    clear.textContent = t('edge_clear')
    status.textContent = ''
    start.removeAttribute('aria-busy')
    if (restoreFocus) start.focus({ preventScroll: true })
    render()
  }

  function line(points, color, order) {
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(points, 3))
    const material = new THREE.LineBasicMaterial({ color, depthTest: false, depthWrite: false, toneMapped: false, clippingPlanes: clip ? [clip] : null })
    const object = new THREE.LineSegments(geometry, material)
    object.renderOrder = order
    mark.add(object)
    return object
  }

  function jump() {
    if (!validate()) return
    const current = groups[Number(group.value)]
    if (!current) return
    const index = Math.min(current.count, Math.max(1, Math.trunc(edge.valueAsNumber) || 1))
    edge.value = String(index)
    const offset = (index - 1) * 6
    const points = current.points.slice(offset, offset + 6)
    dispose(focusMark)
    focusMark = null
    root.updateWorldMatrix(true, false)
    const a = new THREE.Vector3().fromArray(points, 0).applyMatrix4(root.matrixWorld)
    const b = new THREE.Vector3().fromArray(points, 3).applyMatrix4(root.matrixWorld)
    clippedJump = !clipEdge(a, b, clip)
    if (clippedJump) {
      status.textContent = t('edge_clipped')
      render()
      return
    }
    status.textContent = resultText
    focusMark = line(points, 0xffffe0, 31)
    const box = new THREE.Box3().setFromPoints([a, b])
    const { camera, controls, diag } = view()
    lookAtSpot({ camera, controls }, box, Math.max(diag * 0.02, camera.near * 32))
    render()
  }

  function validate() {
    if (!valid || valid()) return true
    reset()
    return false
  }

  function updateChoice() {
    edge.max = String(groups[Number(group.value)].count)
    edge.value = '1'
  }

  group.onchange = () => { updateChoice(); jump() }
  edge.onchange = jump
  go.onclick = jump
  clear.onclick = reset
  start.onclick = async () => {
    if (start.hasAttribute('aria-busy')) return
    reset()
    if (isPlaying()) {
      status.textContent = t('edge_pause_animation')
      return
    }
    assemble()
    const shown = visibleParts()
    const picked = shown.filter((p) => p.kind === 'mesh' && !p.obj.isSkinnedMesh && !Object.keys(p.obj.geometry.morphAttributes || {}).length)
    if (!picked.length) {
      status.textContent = t('edge_no_mesh')
      return
    }
    const id = serial
    valid = snapshot()
    start.setAttribute('aria-busy', 'true')
    clear.hidden = false
    clear.textContent = t('cancel')
    status.textContent = t('edge_running')
    try {
      const { results, total, issuesComplete } = await analyze({
        parts: picked, issueEdges: true,
        onProgress: () => { if (id === serial && valid && !valid()) reset() },
        setCancel: (fn) => { if (id === serial) cancel = fn; else fn() },
      })
      if (id !== serial) return
      if (!valid()) return reset()
      mark = new THREE.Group()
      mark.name = 'mesh-issue-edges'
      results.forEach((result, i) => {
        const { issueEdges, issueTypes } = result
        if (!issueEdges || !issueTypes) return
        for (const [type, word] of [[1, 'edge_open'], [2, 'edge_nonmanifold']]) {
          const count = issueTypes.reduce((n, k) => n + Number(k === type), 0)
          if (!count) continue
          const points = new Float32Array(count * 6)
          let out = 0
          issueTypes.forEach((k, j) => {
            if (k !== type) return
            points.set(issueEdges.subarray(j * 6, j * 6 + 6), out)
            out += 6
          })
          line(points, colors[type], 30)
          group.add(new Option(`${picked[i].label} · ${t(word)} (${fmt(count)})`, String(groups.length)))
          groups.push({ points, count })
        }
      })
      if (groups.length) {
        root.add(mark)
        choices.hidden = false
        updateChoice()
      }
      resultText = [
        t('edge_counts', { open: fmt(total.boundaryEdges), nonmanifold: fmt(total.nonManifoldEdges) }),
        groups.length ? t('edge_shown', { n: fmt(groups.reduce((sum, item) => sum + item.count, 0)) }) : '',
        groups.length ? t('edge_colors') : '',
        shown.length !== picked.length ? t('edge_skipped', { n: fmt(shown.length - picked.length) }) : '',
        issuesComplete !== true ? t('edge_incomplete') : '',
      ].filter(Boolean).join(' ')
      status.textContent = resultText
      render()
    } catch (error) {
      if (id !== serial) return
      reset()
      if (error?.message !== 'cancelled') status.textContent = t('edge_error', { why: String(error?.message || error).slice(0, 160) })
    } finally {
      if (id === serial) {
        cancel = null
        start.removeAttribute('aria-busy')
        clear.textContent = t('edge_clear')
      }
    }
  }
  let resultText = ''
  function setClip(plane) {
    clip = plane
    // The clipping plane is in world coordinates, including when a PNG is rendered.
    for (const object of mark?.children || []) {
      object.material.clippingPlanes = clip ? [clip] : null
      object.material.needsUpdate = true
    }
    dispose(focusMark)
    focusMark = null
    if (clippedJump) {
      clippedJump = false
      status.textContent = resultText
    }
  }
  return { invalidate: reset, validate, setClip }
}
