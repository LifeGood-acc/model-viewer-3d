// Shared by 3D Model Viewer and STEP Viewer 3D (canonical copy: plugins/_shared; do not edit the copies in editor/shared).
// The card "Fit" of the Parts tab: a button that looks for overlaps between the visible parts, the progress with Cancel, and the pairs that were found.
// A click on a pair shows the place in the view.
import { el } from './chrome-ui.js'
import { createOverlapMark, lookAtSpot, overlapTask } from './overlap-scene.js'
import { invalidateSceneChecks } from './scene-revision.js'

const SHOWN = 200 // rows of a list; the largest overlaps come first
const NAMES = 5 // names of parts that could not be checked

/**
 * ctx: { t, fmt(n), host, A (the tools adapter), hasModel(), nameOf(i), select([i, j]), fmtVol(v, unit), fmtLen(v),
 *        view() -> { camera, controls, diag }, requestRender() }
 * Returns { invalidate(), clearMark(), running(), result() }.
 */
export function createOverlapCard(ctx) {
  const { t, A } = ctx
  const mark = createOverlapMark(A.modelRoot)
  let task = null
  let run = 0
  let result = null
  let active = null // the row that is shown in the view

  const go = el('button', { type: 'button', id: 'ov-go', textContent: t('ch_ov_go') })
  go.title = t('ch_ov_go_tip')
  const stop = el('button', { type: 'button', id: 'ov-stop', textContent: t('ch_ov_stop'), hidden: true })
  const status = el('p', { className: 'ov-status', id: 'ov-status', hidden: true })
  status.setAttribute('role', 'status')
  status.dataset.src = 'derived'
  const out = el('div', { id: 'ov-out' })
  ctx.host.replaceChildren(el('div', { className: 'row wrap' }, go, stop), status, out)

  const say = (text) => {
    status.textContent = text
    status.hidden = !text
  }
  function unmark() {
    mark.clear()
    if (active) active.setAttribute('aria-pressed', 'false')
    active = null
    ctx.requestRender()
  }
  function show(row, pair, mine) {
    if (mine !== run) return
    if (active === row) return unmark()
    unmark()
    if (A.assemble) A.assemble() // the place is where the parts belong, not where they were pulled to
    if (mine !== run) return // an adapter can invalidate the result while assembling
    ctx.select([...new Set([pair.a, pair.b])])
    if (mine !== run) return
    const { camera, controls, diag } = ctx.view()
    lookAtSpot({ camera, controls }, mark.show(pair), diag)
    active = row
    row.setAttribute('aria-pressed', 'true')
    ctx.requestRender()
  }
  function list(pairs) {
    const mine = run
    const unit = A.getUnit().short
    const box = el('div', { className: 'ov-list' })
    for (const pair of pairs.slice(0, SHOWN)) {
      const names = el('span', { className: 'ov-names', textContent: t('ch_ov_pair', { a: ctx.nameOf(pair.a), b: ctx.nameOf(pair.b) }) })
      const size = el('span', { className: 'ov-size', textContent: t('ch_ov_size', { v: ctx.fmtVol(pair.volume, unit), d: `${ctx.fmtLen(pair.depth)} ${unit}` }) })
      size.dataset.src = 'derived'
      const row = el('button', { type: 'button', className: 'ov-row' }, names, size)
      row.setAttribute('aria-pressed', 'false')
      row.onclick = () => show(row, pair, mine)
      box.append(row)
    }
    if (pairs.length > SHOWN) box.append(note(t('ch_ov_more', { n: ctx.fmt(pairs.length - SHOWN) })))
    return box
  }
  const note = (text) => {
    const p = el('p', { className: 'hint', textContent: text })
    p.dataset.src = 'derived'
    return p
  }
  function draw() {
    const sure = result.pairs.filter((p) => p.sure)
    const unsure = result.pairs.filter((p) => !p.sure)
    const n = ctx.fmt(result.checked)
    say(result.checked < 2 && !result.pairs.length ? t('ch_ov_few') : sure.length ? t(sure.length === 1 ? 'ch_ov_found_1' : 'ch_ov_found', { k: ctx.fmt(sure.length), n }) : t('ch_ov_none', { n }))
    out.replaceChildren()
    if (sure.length) out.append(list(sure))
    if (unsure.length) out.append(el('details', { className: 'ov-unsure', id: 'ov-unsure' }, el('summary', { textContent: t('ch_ov_unsure', { k: ctx.fmt(unsure.length) }) }), el('p', { className: 'hint', textContent: t('ch_ov_unsure_why') }), list(unsure)))
    if (result.open.length) {
      const names = result.open.slice(0, NAMES).map((i) => ctx.nameOf(i)).join(', ')
      out.append(note(t('ch_ov_open', { k: ctx.fmt(result.open.length), list: result.open.length > NAMES ? `${names} …` : names })))
    }
    if (result.others) out.append(note(t('ch_ov_others', { k: ctx.fmt(result.others) })))
  }
  function busy(on) {
    go.disabled = on
    stop.hidden = !on
    document.documentElement.dataset.overlaps = on ? 'busy' : 'idle' // lets tests wait for the answer
  }
  function forget() {
    run++
    if (task) task.cancel()
    task = null
    result = null
    unmark()
    out.replaceChildren()
    say('')
    busy(false)
  }

  go.onclick = async () => {
    if (!ctx.hasModel() || task) return
    forget()
    const mine = run
    const hadFocus = document.activeElement === go
    busy(true)
    say(t('ch_ov_busy', { pct: 0 }))
    if (hadFocus) stop.focus({ preventScroll: true })
    let pct = 0
    try {
      task = overlapTask(A, {
        onProgress: (f) => {
          const now = Math.floor(f * 10) * 10 // steps of ten: the line is a live region
          if (mine !== run || now === pct) return
          pct = now
          say(t('ch_ov_busy', { pct }))
        }
      })
      const r = await task.promise
      if (mine !== run) return // another file or a changed model meanwhile
      result = r
      draw()
    } catch (e) {
      if (mine !== run) return
      say(e && e.message === 'cancelled' ? t('ch_ov_stopped') : t('ch_ov_error', { why: String((e && e.message) || e).slice(0, 160) }))
    }
    task = null
    const back = document.activeElement === stop
    busy(false)
    if (back) go.focus({ preventScroll: true })
  }
  stop.onclick = () => task && task.cancel()

  return {
    /** Another model, or the parts were changed by a tool: the answer does not hold any more. */
    invalidate() {
      invalidateSceneChecks(A)
      forget()
    },
    /** The parts were pulled apart: the red body would hang in the air. */
    clearMark: () => active && unmark(),
    running: () => !!task,
    result: () => result
  }
}
