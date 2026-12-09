// Shared by 3D Model Viewer and STEP Viewer 3D (canonical copy: plugins/_shared; do not edit the copies in editor/shared).
// The parts table (search, sort, a click selects the parts of the line) and the small-parts filter (a slider) on the page (G-S1).
// The logic is in part-bom-core.js (tested without a page); what a part is, which are selected and what a click does stay with the viewer (callbacks).
import { el } from './chrome-ui.js'
import { ROW_H, SMALL_MAX, SMALL_STEP, lineState, matchLines, meshesOfLines, smallSet, sortOrder, windowOf } from './part-bom-core.js'

const COLS = ['path', 'name', 'count', 'size']

/**
 * opts:
 *   t, fmt            the translator and the number format
 *   host              the element the table is built in
 *   getLines()        [{ path, name, count, ext, meshes }]
 *   sizeText(line)    the size of a line as text ('' when it is not known yet)
 *   selected()        Set of the selected part indices
 *   onSelect(meshes, mode: 'replace' | 'toggle')
 * Returns { render(), updateSelection(), setBusy(on) }.
 */
export function createBomTable({ t, fmt, host, getLines, sizeText, selected, onSelect }) {
  let sortKey = null
  let sortDir = 1
  let view = [] // line indices on screen (searched, sorted)
  let active = -1 // position in `view` of the row the keyboard is on
  let raf = 0
  let lines = []

  const search = el('input', { type: 'search', id: 'bom-search', placeholder: t('ch_bom_search_ph') })
  search.setAttribute('aria-label', t('ch_bom_search'))
  const count = el('span', { className: 'bom-tally muted', id: 'bom-count' })
  count.setAttribute('role', 'status')
  count.dataset.src = 'derived'
  const pick = el('button', { type: 'button', id: 'bom-pick', textContent: t('ch_bom_pick') })
  pick.title = t('ch_bom_pick_tip')
  const bar = el('div', { className: 'row wrap bom-bar' }, count, pick)
  const head = el('div', { className: 'bom-row bom-head', role: 'row' })
  const heads = {}
  for (const c of COLS) {
    const cell = el('div', { role: 'columnheader', className: `bom-c bom-${c}` })
    const b = el('button', { type: 'button', className: 'bom-sort', textContent: t(`ch_bom_col_${c}`) })
    b.title = t('ch_bom_sort_tip')
    b.onclick = () => {
      if (sortKey === c) {
        if (sortDir === 1) sortDir = -1
        else sortKey = null
      } else {
        sortKey = c
        sortDir = 1
      }
      render()
    }
    cell.append(b)
    heads[c] = cell
    head.append(cell)
  }
  const spacerTop = el('div', { className: 'bom-spacer', 'aria-hidden': 'true' })
  const spacerBottom = el('div', { className: 'bom-spacer', 'aria-hidden': 'true' })
  const body = el('div', { className: 'bom-body', role: 'rowgroup' })
  const none = el('p', { className: 'hint bom-none', hidden: true, textContent: t('ch_bom_none') })
  const table = el('div', { className: 'bom-table', role: 'table', id: 'bom-table' }, head, spacerTop, body, spacerBottom)
  table.setAttribute('aria-label', t('ch_bom_table'))
  const scroll = el('div', { className: 'bom-scroll', id: 'bom-scroll', tabIndex: 0 }, table)
  scroll.setAttribute('aria-label', t('ch_bom_table'))
  host.replaceChildren(search, bar, scroll, none)

  const rowId = (p) => `bom-r-${p}`
  function drawRows() {
    raf = 0
    const w = windowOf(view.length, scroll.scrollTop, scroll.clientHeight || 320)
    spacerTop.style.height = `${w.top}px`
    spacerBottom.style.height = `${w.bottom}px`
    const sel = selected()
    const frag = document.createDocumentFragment()
    for (let p = w.from; p < w.to; p++) {
      const l = lines[view[p]]
      const on = lineState(l, sel)
      const row = el('div', { className: 'bom-row' + (on === 2 ? ' sel' : on === 1 ? ' some' : '') + (p === active ? ' cur' : ''), id: rowId(p), role: 'row' })
      row.dataset.p = String(p)
      row.setAttribute('aria-selected', String(on === 2))
      row.setAttribute('aria-rowindex', String(p + 2)) // the header is row 1
      const path = el('div', { role: 'cell', className: 'bom-c bom-path', textContent: l.path || '–', title: l.path })
      const name = el('div', { role: 'cell', className: 'bom-c bom-name', textContent: l.name, title: l.name })
      const n = el('div', { role: 'cell', className: 'bom-c bom-count', textContent: fmt(l.count) })
      n.dataset.src = 'derived'
      const sz = sizeText(l)
      const size = el('div', { role: 'cell', className: 'bom-c bom-size', textContent: sz || '–' })
      size.dataset.src = 'derived'
      row.append(path, name, n, size)
      frag.append(row)
    }
    body.replaceChildren(frag)
  }
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(drawRows)
  }

  function render() {
    lines = getLines()
    const idx = sortOrder(lines, matchLines(lines, search.value), sortKey, sortDir)
    view = idx
    if (active >= view.length) active = view.length - 1
    for (const c of COLS) {
      const b = heads[c].firstChild
      heads[c].setAttribute('aria-sort', sortKey === c ? (sortDir === 1 ? 'ascending' : 'descending') : 'none')
      b.textContent = t(`ch_bom_col_${c}`) + (sortKey === c ? (sortDir === 1 ? ' ▲' : ' ▼') : '')
    }
    const parts = lines.reduce((a, l) => a + l.count, 0)
    const shownParts = view.reduce((a, i) => a + lines[i].count, 0)
    count.textContent = search.value.trim() ? t('ch_bom_count_match', { l: fmt(view.length), n: fmt(lines.length), p: fmt(shownParts) }) : t('ch_bom_count', { l: fmt(lines.length), p: fmt(parts) })
    pick.disabled = view.length === 0
    none.hidden = view.length > 0 || !lines.length
    table.setAttribute('aria-rowcount', String(view.length + 1))
    drawRows()
  }

  scroll.addEventListener('scroll', schedule)
  let timer = 0
  search.addEventListener('input', () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      scroll.scrollTop = 0
      render()
    }, 60)
  })
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && search.value) {
      e.stopPropagation() // the first Escape empties the search
      search.value = ''
      render()
    }
  })
  pick.onclick = () => onSelect(meshesOfLines(lines, view), 'replace')
  const choose = (p, e) => {
    const l = lines[view[p]]
    if (!l) return
    active = p
    onSelect(l.meshes.slice(), e && (e.metaKey || e.ctrlKey || e.shiftKey) ? 'toggle' : 'replace')
  }
  body.addEventListener('click', (e) => {
    const r = e.target.closest('.bom-row')
    if (!r) return
    scroll.focus({ preventScroll: true })
    choose(Number(r.dataset.p), e)
  })
  scroll.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const last = view.length - 1
    let next = null
    if (e.key === 'ArrowDown') next = Math.min(last, active + 1)
    else if (e.key === 'ArrowUp') next = Math.max(0, active - 1)
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = last
    else if (e.key === 'PageDown') next = Math.min(last, active + 8)
    else if (e.key === 'PageUp') next = Math.max(0, active - 8)
    else if ((e.key === 'Enter' || e.key === ' ') && active >= 0) {
      e.preventDefault()
      choose(active, e)
      return
    } else return
    e.preventDefault()
    if (next < 0) return
    active = next
    const top = active * ROW_H
    if (top < scroll.scrollTop) scroll.scrollTop = top
    else if (top + ROW_H * 2 > scroll.scrollTop + scroll.clientHeight) scroll.scrollTop = top + ROW_H * 2 - scroll.clientHeight
    drawRows()
    scroll.setAttribute('aria-activedescendant', rowId(active))
  })

  return {
    render,
    /** The selection changed (not the lines): only the marks of the drawn rows. */
    updateSelection() {
      const sel = selected()
      for (const r of body.children) {
        const l = lines[view[Number(r.dataset.p)]]
        if (!l) continue
        const on = lineState(l, sel)
        r.classList.toggle('sel', on === 2)
        r.classList.toggle('some', on === 1)
        r.setAttribute('aria-selected', String(on === 2))
      }
    },
    /** How many lines the table holds on screen and in the window (for tests and the honesty of the note). */
    stats: () => ({ lines: lines.length, shown: view.length, drawn: body.childElementCount }),
    reset() {
      search.value = ''
      sortKey = null
      sortDir = 1
      active = -1
      scroll.scrollTop = 0
    }
  }
}

/**
 * The small-parts filter: a slider "hide parts smaller than x % of the model's diagonal". The viewer keeps the real state
 * (`sizeHidden` per part, apart from the user's own visibility); this widget only chooses the set.
 * opts: t, fmt, host, sizes() (size per part index, null = unknown), diagonal() (of the whole model), limitText(limit) (the limit with its unit), apply(Set of part indices, percent),
 *   exportNote: the key of the sentence that says what keeps the hidden parts (the STEP viewer names its CSV, the Model Viewer has none)
 * Returns { refresh(), reset(), percent() }.
 */
export function createSmallFilter({ t, fmt, host, sizes, diagonal, limitText, apply, exportNote = 'ch_small_export' }) {
  const slider = el('input', { type: 'range', id: 'small-range', min: '0', max: String(SMALL_MAX), step: String(SMALL_STEP), value: '0' })
  slider.setAttribute('aria-label', t('ch_small_label'))
  const out = el('output', { id: 'small-out', className: 'muted' })
  out.htmlFor = 'small-range'
  const label = el('label', { className: 'row small-row' }, el('span', { className: 'grow', textContent: t('ch_small_label') }), out)
  label.title = t('ch_small_tip')
  const note = el('p', { className: 'hint small-note', id: 'small-note', hidden: true })
  note.setAttribute('role', 'status')
  host.replaceChildren(label, slider, note)
  let hidden = new Set()

  function refresh() {
    const pct = Number(slider.value)
    const s = sizes()
    const known = s.filter((x) => x !== null && x !== undefined).length
    hidden = smallSet(s, diagonal(), pct)
    apply(hidden, pct)
    const limit = (pct / 100) * diagonal()
    out.textContent = pct > 0 ? `${fmt(pct)} % ${limit > 0 ? `(${limitText(limit)})` : ''}` : t('ch_small_off')
    slider.setAttribute('aria-valuetext', out.textContent)
    const parts = []
    if (pct > 0) parts.push(t('ch_small_hidden', { n: fmt(hidden.size), total: fmt(s.length) }), t(exportNote))
    if (pct > 0 && known < s.length) parts.push(t('ch_small_unknown', { n: fmt(s.length - known) }))
    note.textContent = parts.join(' ')
    note.hidden = !parts.length
    note.dataset.src = 'derived'
  }
  slider.addEventListener('input', refresh)
  return {
    refresh,
    percent: () => Number(slider.value),
    hiddenCount: () => hidden.size,
    reset() {
      slider.value = '0'
      refresh()
    }
  }
}

