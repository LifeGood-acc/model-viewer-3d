// Runs in the existing Playwright Chromium CDP harness (e2e-compare2.mjs --deviation).
export async function runDeviationCases({ ev, open, check, waitFor, chooseFile, send }) {
  const el = (id) => `document.getElementById(${JSON.stringify(id)})`
  const press = (id) => ev(`${el(id)}.click()`)
  const visible = (id) => ev(`Boolean(${el(id)}.getClientRects().length)`)
  const text = (id) => ev(`${el(id)}.textContent`)
  const wait = (exp, label = exp) => waitFor(exp, 12000, label)
  const idle = () => wait("document.documentElement.dataset.tools === 'idle'")
  const keys = { Tab: 9, Enter: 13, Escape: 27, ArrowRight: 39, '2': 50, '-': 189, c: 67, m: 77, r: 82 }
  async function key(name) {
    const letter = /^[a-z]$/.test(name)
    const code = letter ? 'Key' + name.toUpperCase() : name === '2' ? 'Digit2' : name === '-' ? 'Minus' : name
    const event = { key: name, code, windowsVirtualKeyCode: keys[name] }
    const text = name === 'Enter' ? '\r' : letter || name === '-' ? name : ''
    await send('Input.dispatchKeyEvent', text ? { ...event, type: 'keyDown', text, unmodifiedText: text } : { ...event, type: 'rawKeyDown' })
    await send('Input.dispatchKeyEvent', { ...event, type: 'keyUp' })
  }
  async function selectUnitByKeyboard(id, unit) {
    await tabTo('#' + id)
    // Printable keys use the native select's typeahead without opening the OS popup.
    // Repeating m cycles between m and mm when the selection starts at m or the placeholder.
    const expected = JSON.stringify(unit)
    const matched = `${el(id)}.value === ${expected}`
    const before = await ev(`${el(id)}.value`)
    await ev(`(() => {
      const field = ${el(id)}
      const abort = new AbortController()
      window.__unitChoice = { changed: false, abort }
      field.addEventListener('change', (event) => {
        if (event.isTrusted && field.value === ${expected}) window.__unitChoice.changed = true
      }, { signal: abort.signal })
    })()`)
    try {
      await key(unit[0])
      if (unit === 'mm' && !await ev(matched)) await key('m')
      check(before !== unit && await ev(`${matched} && window.__unitChoice.changed`),
        `${await ev('document.documentElement.lang')}: ${id} selects ${unit} by keyboard`)
    } finally {
      await ev('(() => { window.__unitChoice.abort.abort(); delete window.__unitChoice })()')
    }
  }
  async function tabTo(selector) {
    for (let i = 0; i < 80; i++) {
      await key('Tab')
      if (await ev(`document.activeElement?.matches(${JSON.stringify(selector)})`)) return
    }
    throw new Error(`Tab did not reach ${selector}`)
  }
  async function assignMm(label) {
    await ev(`document.querySelector('#side-tabs [aria-selected="true"]').focus()`)
    for (let i = 0; i < 5; i++) {
      if (await ev("document.activeElement?.getAttribute('aria-controls') === 'tp-info'")) break
      await key('ArrowRight')
    }
    check(await ev("document.activeElement?.getAttribute('aria-controls') === 'tp-info'"), 'keyboard reaches Info tab')
    await selectUnitByKeyboard('tl-unit', 'mm')
    await tabTo('#tl-assign')
    check((await text('tl-assign')).trim() === label, `localized unit confirmation: ${label}`)
    await key('Enter')
    await idle()
  }
  async function startCompare() {
    await ev(`${el('file-input-b')}.click = () => {}`) // controlled picker fixture, no real file dialog in headless mode
    await press('b-compare')
  }
  async function loadB(name) {
    await chooseFile('file-input-b', name)
    await waitForBLoad(`B load settles for ${name}`)
    if (!await ev(`window.__h.compare.info()?.name === ${JSON.stringify(name)} && ${el('cmp-status')}.hidden`)) {
      throw new Error(`Expected B to show ${name}: ${await text('cmp-status')}`)
    }
  }
  // The replacement picker stays enabled during a read. The cancel action tracks the active load.
  const waitForBLoad = (label) => wait(`${el('cmp-cancel-b')}.hidden`, label)
  async function openMap() {
    await ev(`${el('cmp-map')}.querySelector('summary').focus()`)
    if (!await ev(`${el('cmp-map')}.open`)) await key('Enter')
    check(await ev(`${el('cmp-map')}.open`), 'keyboard opens deviation map')
  }
  async function measureWithBUnit(unit = 'mm') {
    await openMap()
    await selectUnitByKeyboard('dev-b-unit', unit)
    await tabTo('#dev-run')
    await key('Enter')
  }
  async function comparisonRows() {
    await ev(`${el('cmp-nums')}.querySelector('summary').focus()`)
    if (!await ev(`${el('cmp-nums')}.open`)) await key('Enter')
    await frame()
    return ev(`[...${el('cmp-nums-table')}.querySelectorAll('tr')].filter(row => row.getClientRects().length)
      .map(row => [...row.cells].map(cell => cell.textContent.trim()))`)
  }
  const done = () => wait(`!${el('dev-run')}.disabled`, 'deviation worker settles')
  const mapShown = () => visible('dev-results')
  const frame = () => ev('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
  const canvasHeight = () => ev(`${el('gl')}.clientHeight`)
  const zoomPercent = () => ev(`${el('status-zoom')}.querySelector('[data-src]')?.textContent`)
  const closeBUnobstructed = () => ev(`(() => {
    const close = ${el('cmp-close-b')}
    const button = close.getBoundingClientRect()
    const scale = ${el('scalebar')}.getBoundingClientRect()
    const separate = scale.bottom <= button.top || scale.top >= button.bottom ||
      scale.right <= button.left || scale.left >= button.right
    return scale.width > 0 && separate && [button.left + 2, button.right - 2].every(x =>
      close.contains(document.elementFromPoint(x, button.top + button.height / 2)))
  })()`)
  async function setViewport(width, height) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    await frame()
  }
  async function fitComparison() {
    await ev(`${el('gl')}.focus()`)
    await key('r')
    await frame()
    return modelsFit(ev)
  }
  const aBefore = 'window.__deviationA'
  const bBefore = 'window.__deviationB'

  async function checkPointAssignment(assigned) {
    const result = await text('tl-result')
    check(result.includes('mm') && !/Dreiecke|Triangles/.test(result), '78 points: unit-assignment receipt has no triangle count')
    check(await ev(`(() => {
      const row = document.querySelector('#file-row .fmeta + .fsub')
      return row?.textContent.includes(${JSON.stringify(assigned)}) && row.querySelector('[data-src="ui"]')?.textContent === 'mm'
    })()`), `point-cloud unit in Files: ${assigned}`)
  }

  await open('plate-points.ply', '&lang=de')
  check((await text('ply-unit-confirm')).includes('120 × 50 × 0'), 'DE PLY: unit assumption presents raw extents at assignment')
  check(await visible('point-controls'), 'PLY points: point size available in the viewport')
  await ev(`${el('pt')}.focus()`)
  await key('ArrowRight')
  check(await ev('window.__h.parts[0].obj.material.size === 2.5'), 'point size works by keyboard and updates point material')
  await assignMm('Festlegen')
  await checkPointAssignment('selbst festgelegt')
  check(await ev(`${el('ply-unit-confirm')}.hidden && /120\\s*mm/.test(${el('info-dims-row')}.textContent)`), 'raw 120 remains 120 mm after assignment')
  await tabTo('#tl-check-btn')
  await key('Enter')
  await idle()
  check(/Kein Netz/.test(await text('tl-check')) && !/Dreiecke|Volumen|geschlossen/.test(await text('tl-check')), 'point cloud check is not applicable and reports no mesh values')
  check(!/Wasserdicht|Volumen/.test(await text('stats')), 'point cloud Info has no mesh values')

  await startCompare()
  await loadB('plate-points.ply')
  check(await ev(`(() => {
    const labels = [...${el('cmp-nums-table')}.querySelectorAll('tr td:first-child')].map(e => e.textContent.trim())
    return labels.includes('Teile') && !labels.includes('Dreiecke')
  })()`), 'two point clouds keep the parts row and omit the triangle row')
  await openMap()
  await tabTo('#dev-run')
  await key('Enter')
  check(/Bestätige die Einheit/.test(await text('dev-status')), 'B unit needs confirmation')
  await measureWithBUnit()
  await done()
  check(await mapShown() && (await text('dev-values')).match(/Max\. 0 mm/g)?.length === 2, 'identical point clouds: zero in both directions')
  await loadB('plate-points-plus-5.ply')
  await measureWithBUnit()
  await done()
  check(await mapShown() && (await text('dev-values')).match(/Max\. 5 mm/g)?.length === 2, 'known 5 mm offset measured in both directions')
  if (await mapShown()) {
    check(await ev("document.activeElement?.id === 'dev-clear'"), 'keyboard confirmation transfers focus to the map action')
    await key('Escape')
    check(await ev(`${el('dev-results')}.hidden && document.activeElement.id === 'dev-run'`), 'Escape clears the map and returns keyboard focus')
  }
  await ev(`(() => { ${el('dev-run')}.focus(); ${el('dev-run')}.click(); ${el('dev-clear')}.click() })()`)
  check(await ev(`${el('dev-results')}.hidden && document.activeElement.id === 'dev-run' && ${el('dev-status')}.textContent.includes('abgebrochen')`), 'cancel terminates measurement and restores focus')

  await ev(`(() => { ${aBefore} = window.__h.parts[0].obj; ${bBefore} = window.__h.compare.model })()`)
  await ev(`(() => {
    const dt = new DataTransfer()
    dt.items.add(new File(['invalid'], 'cancelled.ply'))
    const input = ${el('file-input-b')}
    input.files = dt.files
    input.dispatchEvent(new Event('change'))
    ${el('cmp-cancel-b')}.click()
  })()`)
  await waitForBLoad('cancelled B replacement settles')
  check(await ev(`window.__h.compare.model === ${bBefore} && ${el('cmp-status')}.hidden`), 'cancelled replacement retains B')

  const sameModels = `window.__h.parts[0]?.obj === ${aBefore} && window.__h.compare.model === ${bBefore}`
  const errorShown = async (id, role) => {
    const selector = `#${id}[role="${role}"][data-kind="error"]:not([hidden])`
    return await visible(id) && await ev(`Boolean(document.querySelector(${JSON.stringify(selector)})?.textContent.trim())`)
  }
  for (const [name, diagnostic] of [
    ['invalid.ply', null],
    ['invalid-face.ply', /ungültigen Eckpunkt/],
    ['invalid-duplicate-face.ply', /doppelte oder widersprüchliche Felddefinitionen/],
    ['invalid-conflicting-face.ply', /doppelte oder widersprüchliche Felddefinitionen/],
  ]) {
    await chooseFile('file-input-b', name)
    // Wait for settlement, then assert failure separately so unexpected success cannot time out the rest.
    await waitForBLoad(`invalid B replacement settles: ${name}`)
    check(await errorShown('cmp-status', 'status') && await ev(sameModels), `B shows an error and both original models stay after ${name}`)
    await chooseFile('file-input', name)
    await wait("document.documentElement.dataset.state !== 'loading'", `invalid A replacement settles: ${name}`)
    check(await errorShown('drop-note', 'alert') && await ev(`${sameModels} && !${el('drop')}.hidden && ${el('ply-unit-confirm')}.hidden`), `A shows an error and both original models and the assigned unit stay after ${name}`)
    if (diagnostic) {
      check([await text('cmp-status'), await text('drop-note')].every((s) => diagnostic.test(s)), `A and B report the specific rejection of ${name}`)
    }
    if (await visible('drop-note')) {
      await key('Escape')
      check(await ev(`${el('drop-note')}.hidden && !${el('drop-note')}.dataset.kind`), 'Escape clears the A notice before the next replacement')
    }
  }

  await loadB('valid-colored-face.ply')
  check(await ev(`(() => {
    const { compare, parts } = window.__h
    const geo = compare.model?.children[0]?.geometry
    return compare.info()?.tris === 1 && compare.model !== ${bBefore} && parts[0]?.obj === ${aBefore} &&
      geo?.index === null && geo.getAttribute('position').count === 3 && geo.getAttribute('color').count === 3
  })()`), 'B recovers with an expanded face-color mesh using the legacy index name')
  await measureWithBUnit()
  check(/zwei statische Netze/.test(await text('dev-status')), 'mixed mesh/cloud explains unsupported comparison')

  await chooseFile('file-input', 'plate-mesh.ply')
  await wait("document.documentElement.dataset.state !== 'loading'", 'valid A replacement settles')
  check(await ev(`window.__h.parts[0]?.kind === 'mesh' && window.__h.parts[0].tris === 12 && window.__h.parts[0].obj.geometry.index?.count === 36 && window.__h.parts[0].obj !== ${aBefore} && window.__h.compare.info()?.name === 'valid-colored-face.ply' && ${el('drop-note')}.hidden`), 'A recovers with the indexed mesh and keeps the valid mesh in B')

  for (const [lang, label, assigned] of [['de', 'Festlegen', 'selbst festgelegt'], ['en', 'Set as', 'assigned by you']]) {
    if (lang === 'en') {
      await open('plate-points.ply', '&lang=en')
      await assignMm(label)
      await checkPointAssignment(assigned)
    }
    await open('local-flat.ply', '&lang=' + lang)
    await assignMm(label)
    check(await ev(`Boolean(document.querySelector('#file-row .fmeta + .fsub [data-src="ui"]'))`), `${lang}: assigned unit source in Files`)
    await tabTo('#tl-check-btn')
    await key('Enter')
    await idle()
    const triangleRow = lang === 'de' ? 'Dreiecke' : 'Triangles'
    const checkedMesh = await ev(`[...${el('tl-check')}.children].map(row => row.textContent.trim())`)
    check(await visible('tl-check') && checkedMesh.includes(triangleRow + ': 4'),
      `${lang}: Tab and Enter check the four-triangle PLY mesh`)
    await startCompare()
    await loadB('local-plus-2.ply')
    const rawB = await text('cmp-b')
    check(/Rohmaße|raw/.test(rawB) && !/ 50 × 2 m\b/.test(rawB) && await visible('cmp-units'), `${lang}: unconfirmed B uses raw dimensions`)
    const meshRows = await comparisonRows()
    check(meshRows.some(([name, a, b, delta]) => name === triangleRow && a === '4' && b === '4' && delta === '0'),
      `${lang}: visible A/B mesh table has 4 triangles in A, 4 in B and delta 0`)
    await key('Enter') // Close the figures before testing the map layout.
    const before = await ev("JSON.stringify(window.__h.compare.model.children[0].geometry.getAttribute('position').array)")
    await measureWithBUnit()
    await done()
    const local = await text('dev-values')
    const max = lang === 'de' ? /Max\. 2 mm/g : /max 2 mm/g
    const rms = lang === 'de' ? /RMS 1,4142 mm/g : /RMS 1\.4142 mm/g
    check(await mapShown() && local.match(max)?.length === 2 && local.match(rms)?.length === 2, `${lang}: local max 2 mm, RMS 1.4142 mm`)
    check((await text('dev-threshold')).includes(lang === 'de' ? '0,001 mm' : '0.001 mm') &&
      /A → B/.test(local) && /B → A/.test(local) &&
      (local.match(lang === 'de' ? /6 über Toleranz/g : /6 above tolerance/g)?.length === 2),
      `${lang}: shared legend shows tolerance and directed sample counts`)
    check((await text('cmp-b')).includes('mm') && (await text('cmp-b')).includes(assigned) && !await visible('cmp-units') &&
      (await text('dev-b')).includes(assigned), `${lang}: header and measurement show the confirmed millimeters without a conflicting warning`)
    check(before === await ev("JSON.stringify(window.__h.compare.model.children[0].geometry.getAttribute('position').array)"),
      `${lang}: unit confirmation leaves B geometry unchanged`)
    let savedMeasurement
    let chosenPose
    let chosenZoom
    const sameMap = async () => await mapShown() && (await text('dev-values')) === local
    async function checkLayoutState(step, compare = true) {
      const current = await readSurfaceMeasurement(ev)
      check(savedMeasurement?.id && JSON.stringify(current) === JSON.stringify(savedMeasurement) &&
        Math.abs(current.value - 70) < 1, `${lang}: ${step} keeps the saved points and 70 mm reading`)
      const poses = await comparisonPoses(ev)
      check(chosenPose && poses.length === (compare ? 2 : 1) &&
        poses.every((pose, i) => pose.every((v, j) => Math.abs(v - chosenPose[i][j]) < 1e-8)),
        `${lang}: ${step} keeps the chosen angle, target and zoom`)
      check(chosenZoom && await zoomPercent() === chosenZoom, `${lang}: ${step} keeps the displayed zoom percentage`)
    }
    try {
      await setViewport(1360, 890)
      check(await ev(`(() => {
        const scale = document.querySelector('.dev-scale')
        const css = getComputedStyle(scale).backgroundImage
        const legend = ${el('dev-results')}
        const box = legend.getBoundingClientRect()
        const stage = ${el('stage')}.getBoundingClientRect()
        const labels = [...${el('dev-range')}.children].map(e => e.textContent)
        return !legend.closest('#cmp-map') && box.width > 0 && box.height > 0 && box.top >= stage.top && box.bottom <= stage.bottom &&
          box.top >= 0 && box.bottom <= innerHeight && labels.join('|') === '0 mm|2 mm' &&
          css.includes('rgb(37, 99, 235)') && css.includes('rgb(239, 72, 35)')
      })()`), `${lang}: 0–2 mm color legend visible without scrolling at 1360 × 890`)
      check(await fitComparison(), `${lang}: Fit All shows all of A and B above the open dock at 1360 × 890`)
      check(await zoomPercent() === '100 %', `${lang}: fitting both models sets the comparison zoom reference to 100%`)
      const fittedPoses = await comparisonPoses(ev)
      check(await ev(`(() => {
        const panel = ${el('cmp-map')}
        return panel.open && panel.scrollTop === 0 &&
          ['dev-b-unit', 'dev-b-up', 'dev-align', 'dev-run', 'dev-clear'].every(id => {
            const control = document.getElementById(id)
            const r = control.getBoundingClientRect()
            return r.width > 0 && control.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
          })
      })()`), `${lang}: open map controls are reachable without scrolling`)
      if (await mapShown()) {
        await key('2')
        check(await seesBothRegions(ev), `${lang}: rendered pixels show blue and orange on A and B`)
      }
      await key('m')
      await frame()
      savedMeasurement = await measureVisibleSurface(ev, send)
      check(savedMeasurement !== null, `${lang}: pointer still measures 70 mm across the visible A surface`)
      await key('m')
      await frame()
      const frontPose = await comparisonPoses(ev)
      check(frontPose.length === 2 && frontPose.every((pose, i) => pose.slice(6, 10).some((v, j) =>
        Math.abs(v - fittedPoses[i][6 + j]) > 1e-8)), `${lang}: the user chooses a different camera angle`)
      await key('-')
      await frame()
      chosenPose = await comparisonPoses(ev)
      chosenZoom = await zoomPercent()
      check(chosenPose.length === 2 && chosenPose.every((pose, i) => {
        const distance = (p) => Math.hypot(p[0] - p[3], p[1] - p[4], p[2] - p[5])
        return distance(pose) > distance(frontPose[i])
      }), `${lang}: native Minus increases both camera distances`)
      check(await modelsFit(ev), `${lang}: deliberate front view and zoom form a fully visible starting view`)
      check(chosenZoom === '85 %', `${lang}: the zoom indicator follows the user's zoom from the comparison fit`)
      await checkLayoutState('starting view')

      const wideHeight = await canvasHeight()
      await setViewport(1100, 760)
      check(await modelsFit(ev) && await canvasHeight() < wideHeight && await sameMap(),
        `${lang}: both models and the measured map stay fully visible after resize with the dock open, without Fit All`)
      await checkLayoutState('resize to 1100 × 760')

      await setViewport(760, 890)
      check(await modelsFit(ev) && await sameMap(),
        `${lang}: both models and the same map stay visible in the narrower view, without Fit All`)
      await checkLayoutState('resize to 760 × 890')

      await setViewport(850, 720)
      check(await modelsFit(ev) && await sameMap(), `${lang}: both models and the measured map stay visible at 850 × 720`)
      check(await closeBUnobstructed(), `${lang}: the scale leaves Close B reachable edge to edge at 850 × 720 with settings open`)
      await checkLayoutState('resize to 850 × 720')

      const openHeight = await canvasHeight()
      await ev(`${el('cmp-map')}.querySelector('summary').focus()`)
      await key('Enter')
      await frame()
      check(!await ev(`${el('cmp-map')}.open`) && await canvasHeight() > openHeight && await modelsFit(ev) && await sameMap(),
        `${lang}: closing settings returns view space and keeps both models and the measured map visible without Fit All`)
      check(await seesBothRegions(ev), `${lang}: both map colors are still rendered after resize and closing settings`)
      check(await closeBUnobstructed(), `${lang}: the scale leaves Close B reachable edge to edge after closing settings at 850 × 720`)
      await checkLayoutState('closing settings')
    } finally {
      await setViewport(1180, 800)
    }
    check(await modelsFit(ev) && await sameMap(), `${lang}: both models and the measured map stay visible when the window is restored`)
    await checkLayoutState('restoring the window')
    await measureWithBUnit('cm')
    await done()
    const mixedRows = await comparisonRows()
    const note = await text('cmp-nums-note')
    const expectedNote = lang === 'de'
      ? 'Für den Vergleich von Größen und Volumen brauchen beide Modelle dieselbe bestätigte Einheit.'
      : 'Comparing dimensions and volume requires the same confirmed unit for both models.'
    check(await visible('cmp-nums-note') && note.startsWith(expectedNote) && (await text('cmp-b')).includes(`cm (${assigned})`) &&
      (await text('cmp-a')).includes('mm') && mixedRows.some(([name]) => name === triangleRow) &&
      !mixedRows.some(([name]) => /^(Größe [XYZ]|Volumen|Size [XYZ]|Volume)$/.test(name)),
      `${lang}: different manually assigned units leave counts and explain the missing dimensions and volume`)
    check(await modelsFit(ev), `${lang}: both models are fully visible immediately before ending comparison`)
    await checkLayoutState('before ending comparison')
    await press('b-compare')
    await frame()
    check(await ev(`${el('gl-b')}.hidden && ${el('gl')}.clientHeight === ${el('stage')}.clientHeight &&
      ${el('gl')}.clientWidth === ${el('stage')}.clientWidth`), `${lang}: closing comparison restores the full single view`)
    check(await modelsFit(ev, false), `${lang}: A stays fully visible after ending comparison without Fit All`)
    await checkLayoutState('after ending comparison', false)
  }

  await open('plate-mesh.ply')
  await press('tl-check-btn')
  await idle()
  check(/Triangles: 12/i.test(await text('tl-check')), 'closed triangular PLY control has 12 triangles')
  await open('plate-mm.3mf')
  const dims = await text('info-dims-row')
  check(/120\s*mm.*50\s*mm.*6\s*mm/s.test(dims), '3MF dimensions are 120 × 50 × 6 mm')
  const openInspection = () => ev(`(() => {
    if (${el('b-panel')}.getAttribute('aria-pressed') === 'false') ${el('b-panel')}.click()
    document.querySelector('#side-tabs [aria-controls="tp-info"]').click()
    ${el('print-inspection')}.open = true
  })()`)
  const choose = (id, value, event = 'change') => ev(`(() => {
    const input = ${el(id)}
    input.value = ${JSON.stringify(value)}
    input.dispatchEvent(new Event(${JSON.stringify(event)}))
  })()`)
  const inspect = async () => {
    await press('print-run')
    await wait(`!${el('print-run')}.hasAttribute('aria-busy')`, 'print inspection settles')
  }
  await openInspection()
  await choose('print-mm', '7', 'input')
  await inspect()
  check(/4 samples below/.test(await text('print-status')) && await visible('print-jump'), 'the 6 mm plate is marked at a 7 mm minimum')
  await press('print-jump')
  check(/6 mm/.test(await text('print-finding-detail')), 'jump shows the thin sample value')
  await choose('print-mm', '5', 'input')
  await inspect()
  check(/0 samples below/.test(await text('print-status')) && !await visible('print-jump'), 'the plate is above a 5 mm minimum')
  await ev(`${el('print-run')}.click(); ${el('print-clear')}.click()`)
  check(/cancelled/.test(await text('print-status')) && !await visible('print-jump'), 'cancel clears findings during a pending worker run')
  await startCompare()
  await loadB('plate-mm.3mf')
  await openMap()
  await tabTo('#dev-run')
  await key('Enter')
  await done()
  check(await mapShown() && (await text('dev-values')).match(/max 0 mm/g)?.length === 2, 'identical 3MF meshes: zero with their file units')
  await choose('dev-tolerance', '2', 'input')
  check(!await mapShown(), 'changing tolerance clears the old comparison')
  await press('dev-run')
  await done()
  check(await mapShown() && (await text('dev-threshold')).includes('2 mm') && (await text('dev-values')).includes('0 above tolerance'),
    'rerun uses the entered tolerance')

  await open('local-flat.ply', '&lang=de')
  await setViewport(700, 780)
  await openInspection()
  await choose('print-mode', 'print')
  await inspect()
  check(/8 offene Kanten/.test(await text('print-status')) && /Teilergebnis/.test(await text('print-status')) &&
    await visible('print-jump'), 'open geometry is localized and the German result reports incomplete coverage')
  await press('print-jump')
  check(/Offene Kanten/.test(await text('print-finding-detail')), 'jump locates the marked open edge')
  check(await ev(`${el('print-inspection')}.scrollWidth <= ${el('print-inspection')}.clientWidth`), 'print inspection fits the narrow sidebar')

  async function click(id) {
    const point = await ev(`(() => {
      const input = ${el(id)}
      input.scrollIntoView({ block: 'center', inline: 'nearest' })
      const r = input.getBoundingClientRect()
      const x = r.left + r.width / 2, y = r.top + r.height / 2
      return input.contains(document.elementFromPoint(x, y)) ? { x, y } : null
    })()`)
    if (!point) throw new Error(`Control is covered: ${id}`)
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 })
    }
  }
  async function enterNumber(id, value) {
    await click(id)
    await ev(`${el(id)}.select()`)
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'a', code: 'KeyA', commands: ['selectAll'] })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA' })
    await send('Input.insertText', { text: String(value) })
    if (!await ev(`${el(id)}.valueAsNumber === ${value}`)) throw new Error(`Number entry failed: ${id}`)
  }
  async function selectOption(id, value) {
    const selection = await ev(`(() => {
      const input = ${el(id)}
      input.focus()
      const options = Array.from(input.options)
      const target = options.find(({ value }) => value === ${JSON.stringify(value)})
      if (!target) return null
      const prefix = target.text.trim().charAt(0).toLocaleLowerCase()
      return { prefix, matches: options.filter((o) => o.text.trim().toLocaleLowerCase().startsWith(prefix)).length }
    })()`)
    if (!selection?.prefix) throw new Error(`No option ${value} in ${id}`)
    const { prefix, matches } = selection
    // Use native typeahead so the macOS selector does not open a system popup.
    const selected = () => ev(`${el(id)}.value === ${JSON.stringify(value)}`)
    for (let i = 0; i < matches && !await selected(); i++) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: prefix, text: prefix, unmodifiedText: prefix })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: prefix })
    }
    if (!await selected()) throw new Error(`Keyboard selection failed: ${id} → ${value}`)
  }
  const runPrint = async () => {
    await click('print-run')
    await wait(`!${el('print-run')}.hasAttribute('aria-busy')`, 'print inspection worker settles')
  }
  const focusMark = () => ev(`(() => {
    const { scene, controls } = window.__h
    const group = scene.getObjectByName('print-inspection-marks')
    const mark = group?.children.find((o) => o.renderOrder === 33)
    const pos = mark?.geometry.getAttribute('position')
    if (!pos) return null
    const local = controls.target.clone().fromBufferAttribute(pos, 0)
    if (pos.count === 2) local.lerp(controls.target.clone().fromBufferAttribute(pos, 1), 0.5)
    const world = mark.localToWorld(local)
    return { point: world.toArray(), atMarker: world.distanceTo(controls.target) < 1e-5, vertices: pos.count }
  })()`)

  // Only delayed delivery and the clock are simulated. The same browser controls exercise the real worker in the successful cases.
  async function checkWorkerLifecycle({ file, run, cancel, status, absent, lang }) {
    await ev(`(() => {
      const NativeWorker = window.Worker
      const timeout = window.setTimeout
      const state = window.__delayedInspection = { short: true, jobs: [] }
      window.Worker = class extends NativeWorker {
        constructor(url, options) {
          if (!String(url).endsWith(${JSON.stringify(file)})) return new NativeWorker(url, options)
          const job = { stopped: false, postMessage() {}, terminate() { this.stopped = true } }
          state.jobs.push(job)
          return job
        }
      }
      window.setTimeout = (fn, ms, ...args) => timeout(fn, state.short && ms === 30000 ? 500 : ms, ...args)
      state.restore = () => { window.Worker = NativeWorker; window.setTimeout = timeout; delete window.__delayedInspection }
    })()`)
    try {
      await click(run)
      const timeoutText = lang === 'de' ? 'Zeit' : 'time'
      await wait(`${el(status)}.textContent.includes(${JSON.stringify(timeoutText)}) && window.__delayedInspection.jobs[0]?.stopped`, 'worker times out and terminates')
      check(await ev(absent), `${lang}: ${run} shows no findings after the time limit`)
      await ev('window.__delayedInspection.short = false')
      await click(run)
      await click(cancel)
      const message = await text(status)
      await ev('window.__delayedInspection.jobs[1].onmessage({ data: { result: {} } })')
      const stopped = await ev('window.__delayedInspection.jobs[1].stopped')
      check(stopped && /cancelled|abgebrochen/.test(message) && (await text(status)) === message && await ev(absent),
        `${lang}: ${run} ignores a late worker reply after cancellation`)
    } finally {
      await ev('window.__delayedInspection.restore()')
    }
  }

  for (const lang of ['en', 'de']) {
    await open('plate-mm.3mf', '&lang=' + lang)
    await setViewport(700, 780)
    await openInspection()
    await enterNumber('print-mm', 7)
    await runPrint()
    await click('print-jump')
    check((await focusMark())?.atMarker && /6 mm/.test(await text('print-finding-detail')),
      `${lang}: narrow wall inspection finds the 6 mm sample and focuses its marker`)
    const noPrintMarks = "!window.__h.scene.getObjectByName('print-inspection-marks')"
    const printLifecycle = { file: 'print-inspection-worker.js', run: 'print-run', cancel: 'print-clear', status: 'print-status', absent: noPrintMarks, lang }
    await checkWorkerLifecycle(printLifecycle)

    await open('print-findings.3mf', '&lang=' + lang)
    await openInspection()
    await selectOption('print-mode', 'print')
    await selectOption('print-axis', 'z+')
    await enterNumber('print-angle', 90)
    await runPrint()
    check((await text('print-status')).startsWith(lang === 'de' ? '0 Überhangflächen' : '0 overhang faces'), `${lang}: 90° excludes the raised underside`)
    await enterNumber('print-angle', 45)
    await runPrint()
    check((await text('print-status')).startsWith(lang === 'de' ? '2 Überhangflächen' : '2 overhang faces'), `${lang}: +Z at 45° finds the raised underside`)
    await selectOption('print-finding', 'overhang')
    await click('print-jump')
    const plus = await focusMark()
    await enterNumber('print-finding-index', 2)
    await click('print-jump')
    const second = await focusMark()
    await selectOption('print-finding', 'nonmanifold')
    await click('print-jump')
    const edge = await focusMark()
    check(plus?.atMarker && second?.atMarker && plus.vertices === 1 && second.vertices === 1 &&
      JSON.stringify(plus.point) !== JSON.stringify(second.point) && edge?.atMarker && edge.vertices === 2,
      `${lang}: the camera follows two overhang markers and a non-manifold edge marker`)
    await selectOption('print-axis', 'z-')
    await runPrint()
    await selectOption('print-finding', 'overhang')
    await click('print-jump')
    const minus = await focusMark()
    check(minus?.atMarker && minus.vertices === 1 && plus && JSON.stringify(plus.point) !== JSON.stringify(minus.point),
      `${lang}: reversing the build axis moves the overhang and its camera target`)
    await checkWorkerLifecycle(printLifecycle)
    check(await ev(`${el('print-inspection')}.scrollWidth <= ${el('print-inspection')}.clientWidth`), `${lang}: both print modes fit the narrow panel`)

    await open('plate-points.ply', '&lang=' + lang)
    if (await ev(`${el('b-panel')}.getAttribute('aria-pressed') === 'false'`)) await click('b-panel')
    await assignMm(lang === 'de' ? 'Festlegen' : 'Set as')
    if (await ev(`${el('b-panel')}.getAttribute('aria-pressed') === 'true'`)) await click('b-panel')
    await startCompare()
    await loadB('plate-points-plus-5.ply')
    await measureWithBUnit()
    await done()
    await enterNumber('dev-tolerance', 2)
    await click('dev-run')
    await done()
    const marker = () => ev(`(() => {
      const scale = document.querySelector('.dev-scale')
      return scale.hasAttribute('data-threshold') ? scale.style.getPropertyValue('--dev-threshold') : ''
    })()`)
    const above = lang === 'de' ? /78 über Toleranz/g : /78 above tolerance/g
    check(await mapShown() && (await text('dev-values')).match(above)?.length === 2 && await marker() === '40%',
      `${lang}: 5 mm deviation, 78 above 2 mm in each direction and scale marker at 40%`)
    await enterNumber('dev-tolerance', 6)
    await click('dev-run')
    await done()
    const zero = lang === 'de' ? /0 über Toleranz/g : /0 above tolerance/g
    check(await mapShown() && (await text('dev-values')).match(zero)?.length === 2 && !await marker(),
      `${lang}: both counters drop to zero and the out-of-range scale marker disappears`)
    await checkWorkerLifecycle({ file: 'deviation-worker.js', run: 'dev-run', cancel: 'dev-clear', status: 'dev-status',
      absent: `${el('dev-results')}.hidden && !window.__h.scene.getObjectByName('deviation-map')`, lang })
  }
}

async function comparisonPoses(ev) {
  return ev(`(() => {
    const a = window.__h
    const views = a.compare.hasModel ? [a, a.compare] : [a]
    return views.map(({ camera, controls }) => [
      ...camera.position.toArray(), ...controls.target.toArray(), ...camera.quaternion.toArray(), camera.zoom
    ])
  })()`)
}

async function modelsFit(ev, compare = true) {
  return ev(`(() => {
    const a = window.__h
    const b = a.compare
    const models = [[a, a.parts[0].obj]]
    const dockTop = ${compare} ? document.getElementById('cmp-dock').getBoundingClientRect().top : Infinity
    const cubeBottom = ${compare} ? document.getElementById('viewcube').getBoundingClientRect().bottom : -Infinity
    if (${compare}) models.push([b, b.model.children[0]])
    return models.every(([view, obj]) => {
      const canvas = view.renderer.domElement
      const r = canvas.getBoundingClientRect()
      const pixelRatio = view.renderer.getPixelRatio()
      if (r.top < cubeBottom || r.bottom > dockTop || Math.abs(canvas.height / pixelRatio - r.height) > 1 ||
          Math.abs(view.camera.aspect * r.height - r.width) > 1) return false
      const pos = obj.geometry.getAttribute('position')
      const p = obj.position.clone()
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld).project(view.camera)
        const x = r.left + r.width * (1 + p.x) / 2
        const y = r.top + r.height * (1 - p.y) / 2
        if (Math.abs(p.z) > 1 || x <= r.left || x >= r.right || y <= r.top || y >= r.bottom ||
            document.elementFromPoint(x, y) !== canvas) return false
      }
      return true
    })
  })()`)
}

async function readSurfaceMeasurement(ev) {
  return ev(`(() => {
    const { measure } = window.__h
    const [item] = measure.store.list()
    return item?.kind === 'distance' ? { id: item.id, points: item.pts, value: measure.compute(item).value } : null
  })()`)
}

async function measureVisibleSurface(ev, send) {
  const targets = await ev(`(() => {
    const { camera, modelRoot, parts, renderer } = window.__h
    const obj = parts[0].obj
    const r = renderer.domElement.getBoundingClientRect()
    return [20, 90].map(x => {
      const world = obj.position.clone().set(x, 32, 0).applyMatrix4(obj.matrixWorld)
      const local = modelRoot.worldToLocal(world.clone()).toArray()
      const p = world.project(camera)
      return { x: r.left + r.width * (1 + p.x) / 2, y: r.top + r.height * (1 - p.y) / 2, local }
    })
  })()`)
  for (const { x, y } of targets) {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
  }
  const measurement = await readSurfaceMeasurement(ev)
  return measurement && Math.abs(measurement.value - 70) < 1 &&
    measurement.points.every((p, i) => Math.hypot(...p.map((x, axis) => x - targets[i].local[axis])) < 1) ? measurement : null
}

async function seesBothRegions(ev) {
  return ev(`(async () => {
    const { Vector3 } = await import('/h/vendor/three.core.js')
    const a = window.__h
    const b = a.compare
    for (const view of [a, b]) {
      const dots = view.scene.getObjectByName('deviation-map')
      if (!dots) return false
      view.renderer.render(view.scene, view.camera)
      const canvas = view.renderer.domElement
      const copy = new OffscreenCanvas(canvas.width, canvas.height)
      const ctx = copy.getContext('2d')
      ctx.drawImage(canvas, 0, 0)
      const frame = ctx.getImageData(0, 0, copy.width, copy.height)
      const pos = dots.geometry.getAttribute('position')
      const matches = (i, rgb) => {
        const p = new Vector3().fromBufferAttribute(pos, i).applyMatrix4(dots.matrixWorld).project(view.camera)
        const x = Math.round((p.x + 1) * copy.width / 2)
        const y = Math.round((1 - p.y) * copy.height / 2)
        for (let cy = Math.max(y - 3, 0); cy <= Math.min(y + 3, copy.height - 1); cy++) {
          for (let cx = Math.max(x - 3, 0); cx <= Math.min(x + 3, copy.width - 1); cx++) {
            const offset = (cy * copy.width + cx) * 4
            if (frame.data[offset + 3] > 240 && rgb.every((value, c) => Math.abs(value - frame.data[offset + c]) <= 12)) return true
          }
        }
        return false
      }
      const found = [false, false]
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i)
        if (x > 0 && x < 50) found[0] ||= matches(i, [37, 99, 235])
        if (x > 70 && x < 120) found[1] ||= matches(i, [239, 72, 35])
      }
      if (!found.every(Boolean)) return false
    }
    return true
  })()`)
}
