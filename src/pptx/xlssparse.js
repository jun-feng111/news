// Excel / CSV 本地解析：.xlsx / .xlsm 用 JSZip 直接解 OOXML，.csv 直接解码，全程不上传
// 输出 { name, ext, text, tables, images, warnings }，text 可直接进入现有文档分析流水线

import JSZip from 'jszip'

const MAX_SHEETS = 8
const MAX_ROWS = 300
const MAX_COLS = 40
const MAX_CELL = 300

function decodeXml(s = '') {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
}

function tagTexts(xml = '') {
  const out = []
  const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g
  let m
  while ((m = re.exec(xml))) out.push(decodeXml(m[1]))
  return out.join('')
}

function colIndex(ref = '') {
  const m = /^([A-Z]+)/i.exec(ref)
  if (!m) return -1
  let n = 0
  for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

function excelDate(serial, date1904 = false) {
  const n = Number(serial)
  if (!Number.isFinite(n) || n <= 0) return ''
  const days = n - (date1904 ? 24107 : 25569)
  const d = new Date(Math.round(days * 86400000))
  if (Number.isNaN(d.getTime())) return ''
  const p = (x) => String(x).padStart(2, '0')
  const base = `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`
  if (Math.abs(n - Math.floor(n)) < 1e-6) return base
  return `${base} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`
}

function isDateFormat(code = '') {
  return /yyyy|yy|mmm|mm|dd|hh|ss|d\/m|m\/d|\b日\b/i.test(code)
}

function buildStyleFormats(stylesXml = '') {
  const custom = new Map()
  const fmtRe = /<numFmt\b([^>]*)>/g
  let fm
  while ((fm = fmtRe.exec(stylesXml))) {
    const id = /\bnumFmtId="(\d+)"/.exec(fm[1])?.[1]
    const code = /\bformatCode="([^"]*)"/.exec(fm[1])?.[1]
    if (id && code) custom.set(Number(id), decodeXml(code))
  }
  const out = []
  const xfBlock = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] || ''
  const xfRe = /<xf\b([^>]*)>/g
  let xm
  while ((xm = xfRe.exec(xfBlock))) {
    const id = Number(/\bnumFmtId="(\d+)"/.exec(xm[1])?.[1] || 0)
    out.push(custom.get(id) || (id >= 14 && id <= 22) || (id >= 45 && id <= 47) ? custom.get(id) || `@date${id}` : '')
  }
  return out
}

function cellValue(rawAttrs = '', body = '', shared, formats, date1904) {
  const t = /\bt="([^"]+)"/.exec(rawAttrs)?.[1] || ''
  const s = Number(/\bs="(\d+)"/.exec(rawAttrs)?.[1] || 0)
  const vMatch = /<v>([\s\S]*?)<\/v>/.exec(body)
  const vRaw = vMatch ? decodeXml(vMatch[1]) : ''
  let value = ''
  if (t === 's') value = shared[Number(vRaw)] ?? ''
  else if (t === 'inlineStr') value = tagTexts(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] || '')
  else if (t === 'str') value = vRaw
  else if (t === 'b') value = vRaw === '1' ? '是' : vRaw === '0' ? '否' : vRaw
  else {
    value = vRaw
    const fmt = formats[s] || ''
    if (fmt.startsWith('@date') || isDateFormat(fmt)) value = excelDate(vRaw, date1904)
    else if (fmt.includes('%') && vRaw !== '' && Number.isFinite(Number(vRaw))) value = `${(Number(vRaw) * 100).toFixed(1).replace(/\.0$/, '')}%`
  }
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .slice(0, MAX_CELL)
    .trim()
}

function rowsToTable(rows, sheetName) {
  const cleaned = rows
    .map((r) => {
      const arr = [...r]
      while (arr.length && !String(arr[arr.length - 1] || '').trim()) arr.pop()
      return arr
    })
    .filter((r) => r.some((c) => String(c || '').trim()))
  if (!cleaned.length) return null

  const sep = /^\|?[\s|:-]+\|?$/
  const isKeyValue = cleaned.length >= 2 && cleaned.every((r) => r.filter((c) => String(c || '').trim()).length <= 2) && cleaned.every((r) => !r[0] || String(r[0]).length <= 20)
  const firstData = cleaned.findIndex((r, i) => i > 0 && r.filter((c) => String(c || '').trim()).length >= 2 && !sep.test(r.join('|')))
  const headerRow = isKeyValue ? ['字段', '值'] : firstData > 0 ? cleaned[firstData - 1] : cleaned[0]
  const dataRows = isKeyValue ? cleaned : firstData > 0 ? cleaned.slice(firstData) : cleaned.slice(1)
  const colCount = isKeyValue ? 2 : Math.min(MAX_COLS, Math.max(headerRow.length, ...dataRows.map((r) => r.length), 1))
  const columns = Array.from({ length: colCount }, (_, i) => {
    const raw = String(headerRow[i] || '').trim()
    return raw && !/^列?\d+$/.test(raw) ? raw.slice(0, 40) : `列${i + 1}`
  })

  return {
    sheet: sheetName,
    header: columns,
    rows: dataRows.slice(0, MAX_ROWS).map((r) => columns.map((_, i) => String(r[i] || '').trim())),
    rowCount: dataRows.length,
    colCount,
    isKeyValue,
    truncated: dataRows.length > MAX_ROWS,
  }
}

function sheetToText(table) {
  const head = `工作表：${table.sheet}（${table.rowCount} 行 × ${table.colCount} 列）`
  if (table.isKeyValue) {
    const lines = table.rows.map((r) => `${r[0]}：${r[1]}`).filter((l) => l.split('：')[1])
    return [head, ...lines].join('\n')
  }
  const safe = (v) => String(v || '').replace(/\|/g, '｜').replace(/\n/g, ' ')
  const lines = [
    head,
    `| ${table.header.map(safe).join(' | ')} |`,
    `| ${table.header.map(() => '---').join(' | ')} |`,
    ...table.rows.map((r) => `| ${r.map(safe).join(' | ')} |`),
  ]
  return lines.join('\n')
}

async function parseXlsx(buffer, fileName) {
  const zip = await JSZip.loadAsync(buffer)
  const wbXml = (await zip.file('xl/workbook.xml')?.async('string')) || ''
  const relXml = (await zip.file('xl/_rels/workbook.xml.rels')?.async('string')) || ''
  if (!wbXml) throw new Error('未找到 xl/workbook.xml，文件可能不是标准 .xlsx')

  const rels = new Map()
  const relRe = /<Relationship\b([^>]*)>/g
  let rm
  while ((rm = relRe.exec(relXml))) {
    const id = /\bId="([^"]+)"/.exec(rm[1])?.[1]
    const target = /\bTarget="([^"]+)"/.exec(rm[1])?.[1]
    if (id && target) rels.set(id, target.replace(/^\//, ''))
  }

  let shared = []
  const sharedXml = await zip.file('xl/sharedStrings.xml')?.async('string')
  if (sharedXml) {
    shared = [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => tagTexts(m[1]))
  }
  const stylesXml = (await zip.file('xl/styles.xml')?.async('string')) || ''
  const formats = buildStyleFormats(stylesXml)
  const date1904 = /date1904="(?:1|true)"/i.test(wbXml)

  const sheets = [...wbXml.matchAll(/<sheet\b([^>]*)\/?>/g)].slice(0, MAX_SHEETS)
  const tables = []
  const warnings = []
  if (/\/<sheet\b/.test(wbXml.replace(/<sheet\b[^>]*\/?>/g, '')) || (wbXml.match(/<sheet\b/g) || []).length > MAX_SHEETS) {
    warnings.push(`工作表较多，仅读取前 ${MAX_SHEETS} 个。`)
  }

  for (const sh of sheets) {
    const name = decodeXml(/\bname="([^"]*)"/.exec(sh[1])?.[1] || `工作表${tables.length + 1}`)
    const rid = /\br:id="([^"]+)"/.exec(sh[1])?.[1]
    let target = rels.get(rid) || `worksheets/sheet${tables.length + 1}.xml`
    if (!target.startsWith('xl/')) target = `xl/${target.replace(/^\.\//, '')}`
    const zipFile = zip.file(target)
    if (!zipFile) continue
    const xml = await zipFile.async('string')
    const rows = []
    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>|<row\b[^>]*\/?>/g
    let rowMatch
    let autoRow = 0
    while ((rowMatch = rowRe.exec(xml))) {
      autoRow += 1
      const rowAttrs = rowMatch[0].startsWith('<row') ? /<row\b([^>]*)>/.exec(rowMatch[0])?.[1] || '' : ''
      const declared = Number(/\br="(\d+)"/.exec(rowAttrs)?.[1] || autoRow)
      const cells = []
      const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>|<c\b([^>]*)\/?>/g
      let cm
      while ((cm = cellRe.exec(rowMatch[1] || ''))) {
        const attrs = cm[1] ?? cm[3] ?? ''
        const body = cm[2] || ''
        const idx = colIndex(/\br="([A-Z]+\d+)"/i.exec(attrs)?.[1] || '')
        const at = idx >= 0 ? idx : cells.length
        if (at >= MAX_COLS) continue
        cells[at] = cellValue(attrs, body, shared, formats, date1904)
      }
      rows[declared - 1] = cells
      if (rows.length >= MAX_ROWS + 12) break
    }
    const table = rowsToTable(rows, name)
    if (table) tables.push(table)
  }
  if (!tables.length) throw new Error('表格中没有读取到有效数据，请确认工作表非空')
  return { tables, warnings }
}

function decodeBuffer(buf) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, '')
  } catch {
    try {
      return new TextDecoder('gbk').decode(buf)
    } catch {
      return new TextDecoder('utf-8').decode(buf).replace(/\uFFFD/g, '')
    }
  }
}

function parseCsv(text, name) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(cell.trim()); cell = '' }
    else if (ch === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = '' }
    else if (ch !== '\r') cell += ch
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row) }
  const table = rowsToTable(rows, name)
  if (!table) throw new Error('CSV 中没有读取到有效数据')
  return { tables: [table], warnings: [] }
}

/** 解析表格文件，返回与 parseDocumentFile 一致的结构 */
export async function parseSpreadsheetFile(file) {
  if (!file) throw new Error('未选择文件')
  const name = file.name || '未命名表格'
  const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] || '').toLowerCase()
  const buf = await file.arrayBuffer()
  let result
  if (ext === 'csv') result = parseCsv(decodeBuffer(buf), name.replace(/\.csv$/i, ''))
  else result = await parseXlsx(buf, name)
  const text = result.tables.map(sheetToText).join('\n\n')
  const warnings = [...result.warnings]
  if (result.tables.some((t) => t.truncated)) warnings.push(`单个工作表行数较多，已截取前 ${MAX_ROWS} 行用于分析。`)
  if (text.length < 20) throw new Error('表格内容太少，无法用于生成方案，请补充数据后再导入')
  return { name, ext, text, tables: result.tables, images: [], warnings }
}
