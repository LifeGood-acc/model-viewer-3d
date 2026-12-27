// Same CSV conventions as the STEP viewer: Excel-compatible UTF-8, localized separators and safe text cells.
function csvField(value) {
  let text = String(value ?? '')
  if (/^[\t\r\n]/.test(text) || /^\s*[=+\-@]/.test(text)) text = `'${text}`
  return /["\r\n,;\t]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function* csvRows(lines, { locale, header, unit }) {
  const german = locale === 'de'
  const separator = german ? ';' : ','
  const number = (value) => Number.isFinite(value) ? String(value).replace('.', german ? ',' : '.') : ''
  const row = (cells) => cells.map(csvField).join(separator) + '\r\n'
  yield '\uFEFF' + row(header)
  for (const line of lines) {
    const [length, width, height] = line.ext ?? []
    yield row([line.path, line.name, line.count, number(length), number(width), number(height), unit])
  }
}

export function partsListCsv(lines, options) {
  return new TextEncoder().encode([...csvRows(lines, options)].join(''))
}

export async function buildPartsListCsv(items, options, { check, pause, maxBytes, maxPlacements = 250000 }) {
  const grouped = new Map()
  let groupsBytes = 0
  let count = 0
  const encoder = new TextEncoder()
  for (const item of items) {
    check()
    if (++count > maxPlacements) throw new Error('csv_limit')
    const path = item.path
    // Bound a single group key before stringifying or encoding its fields.
    if (path.length + item.name.length > 32768) throw new Error('csv_limit')
    const ext = item.ext?.map((n) => Math.round(n * 1e4) / 1e4) ?? null
    const key = JSON.stringify([path, item.name, item.tris || 0, item.verts || 0, ext])
    const found = grouped.get(key)
    if (found) found.count++
    else {
      groupsBytes += 2 * key.length + 128
      if (groupsBytes > maxBytes) throw new Error('csv_limit')
      grouped.set(key, { path, name: item.name, ext, count: 1 })
    }
    if ((count & 511) === 0) await pause()
  }
  const chunks = []
  let length = 0
  let chunk = ''
  function flush() {
    if (!chunk) return
    const bytes = encoder.encode(chunk)
    length += bytes.length
    if (length > maxBytes) throw new Error('csv_limit')
    chunks.push(bytes)
    chunk = ''
  }
  for (const row of csvRows(grouped.values(), options)) {
    check()
    chunk += row
    if (chunk.length >= 16384) {
      flush()
      await pause()
    }
  }
  flush()
  grouped.clear()
  check()
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    check()
    bytes.set(chunk, offset)
    offset += chunk.length
    if ((offset % (512 * 1024)) < chunk.length) await pause()
  }
  check()
  return bytes
}
