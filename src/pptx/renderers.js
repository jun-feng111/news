// PPT 版式渲染器：把模板里的“页数据”画成 pptxgenjs 幻灯片。
// 所有尺寸单位为英寸，页面为 16:9（10 x 5.625）。

const FONT = '微软雅黑'
const W = 10
const H = 5.625
const MX = 0.62
const CW = W - MX * 2 // 8.76

export const DEFAULT_THEME = {
  navy: '0A1B33',
  primary: '0B5FA5',
  sky: '00A9E8',
  cyan: '25B8C9',
  ink: '14213D',
  body: '44546A',
  muted: '7F8FA5',
  soft: 'EEF6FD',
  softAlt: 'F5F9FD',
  line: 'D8E5F2',
  white: 'FFFFFF',
}

function text(slide, value, opts = {}) {
  if (value === undefined || value === null || value === '') return
  slide.addText(String(value), {
    fontFace: FONT,
    margin: 0,
    valign: 'top',
    ...opts,
  })
}

function box(pptx, slide, x, y, w, h, fill, opts = {}) {
  slide.addShape(opts.round ? pptx.ShapeType.roundRect : pptx.ShapeType.rect, {
    x,
    y,
    w,
    h,
    fill: { color: fill },
    line: { color: opts.lineColor || fill, width: opts.lineWidth || 0.75 },
    ...(opts.round ? { rectRadius: opts.radius || 0.07 } : {}),
  })
}

function drawBase(pptx, slide, page, ctx) {
  const t = ctx.theme
  slide.background = { color: t.white }

  // 标题区
  box(pptx, slide, MX, 0.5, 0.085, 0.5, t.sky)
  text(slide, page.title, { x: MX + 0.24, y: 0.38, w: 7.1, h: 0.64, fontSize: 23, bold: true, color: t.ink, valign: 'middle', fit: 'shrink' })
  if (ctx.sectionLabel) {
    text(slide, ctx.sectionLabel, { x: 6.8, y: 0.48, w: 2.58, h: 0.3, fontSize: 9.5, color: t.muted, align: 'right', valign: 'middle', fit: 'shrink' })
  }
  if (page.lead) {
    text(slide, page.lead, { x: MX, y: 1.13, w: CW, h: 0.34, fontSize: 12, color: t.body, valign: 'middle', fit: 'shrink' })
  }

  // 页脚
  box(pptx, slide, MX, 5.19, CW, 0.012, t.line)
  text(slide, ctx.company || '', { x: MX, y: 5.27, w: 5.4, h: 0.22, fontSize: 8.5, color: t.muted, valign: 'middle' })
  text(slide, `${ctx.pageNo} / ${ctx.total}`, { x: 8.58, y: 5.27, w: 0.8, h: 0.22, fontSize: 8.5, color: t.muted, align: 'right', valign: 'middle' })
}

function renderCover(pptx, slide, page, ctx) {
  const t = ctx.theme
  slide.background = { color: t.navy }
  // 装饰几何
  slide.addShape(pptx.ShapeType.ellipse, { x: 7.1, y: -1.7, w: 4.6, h: 4.6, fill: { color: t.sky, transparency: 84 }, line: { color: t.sky, transparency: 100 } })
  slide.addShape(pptx.ShapeType.ellipse, { x: 8.3, y: 2.6, w: 3.2, h: 3.2, fill: { color: t.cyan, transparency: 88 }, line: { color: t.cyan, transparency: 100 } })
  box(pptx, slide, 0.86, 1.12, 0.06, 0.72, t.sky)

  if (page.tag) text(slide, page.tag, { x: 1.06, y: 1.02, w: 7.6, h: 0.32, fontSize: 12.5, bold: true, color: t.sky, valign: 'middle', fit: 'shrink' })
  text(slide, page.title, { x: 1.06, y: 1.38, w: 7.9, h: 1.32, fontSize: 32, bold: true, color: t.white, valign: 'middle', lineSpacingMultiple: 1.08, fit: 'shrink' })
  if (page.subtitle) text(slide, page.subtitle, { x: 1.06, y: 2.78, w: 7.9, h: 0.42, fontSize: 15, color: 'BFD4E6', valign: 'middle', fit: 'shrink' })

  const hs = (page.highlights || []).slice(0, 4)
  if (hs.length) {
    const gap = 0.2
    const w = (CW - gap * (hs.length - 1)) / hs.length
    hs.forEach((h, i) => {
      const x = MX + i * (w + gap)
      text(slide, h.value, { x, y: 3.55, w, h: 0.48, fontSize: 22, bold: true, color: t.sky, valign: 'middle', fit: 'shrink' })
      text(slide, h.label, { x, y: 4.05, w, h: 0.26, fontSize: 9.5, color: '9FB3C8', valign: 'middle', fit: 'shrink' })
    })
  }

  box(pptx, slide, 1.06, 4.62, 3.0, 0.014, t.sky)
  const meta = (page.meta || []).filter(Boolean).join('   |   ')
  if (meta) text(slide, meta, { x: 1.06, y: 4.78, w: 8.0, h: 0.3, fontSize: 10.5, color: 'A9BCD0', valign: 'middle', fit: 'shrink' })
}

function renderToc(pptx, slide, page, ctx) {
  const t = ctx.theme
  drawBase(pptx, slide, page, ctx)
  const items = page.items || []
  const rows = Math.ceil(items.length / 2)
  const top = 1.42
  const bottom = 4.98
  const rowH = (bottom - top) / Math.max(rows, 1)
  const colGap = 0.36
  const colW = (CW - colGap) / 2
  items.forEach((it, i) => {
    const c = Math.floor(i / rows)
    const r = i % rows
    const x = MX + c * (colW + colGap)
    const y = top + r * rowH
    text(slide, it.no || String(i + 1).padStart(2, '0'), { x, y, w: 0.72, h: 0.5, fontSize: 24, bold: true, color: t.sky, valign: 'middle' })
    text(slide, it.title, { x: x + 0.78, y: y, w: colW - 0.78, h: 0.34, fontSize: 15.5, bold: true, color: t.ink, valign: 'middle', fit: 'shrink' })
    if (it.desc) text(slide, it.desc, { x: x + 0.78, y: y + 0.35, w: colW - 0.78, h: 0.28, fontSize: 10, color: t.body, valign: 'middle', fit: 'shrink' })
  })
}

function renderSection(pptx, slide, page, ctx) {
  const t = ctx.theme
  slide.background = { color: t.navy }
  slide.addShape(pptx.ShapeType.ellipse, { x: 7.4, y: -1.5, w: 4.4, h: 4.4, fill: { color: t.sky, transparency: 86 }, line: { color: t.sky, transparency: 100 } })
  slide.addShape(pptx.ShapeType.ellipse, { x: -1.2, y: 3.7, w: 3.4, h: 3.4, fill: { color: t.cyan, transparency: 90 }, line: { color: t.cyan, transparency: 100 } })
  text(slide, page.no || '', { x: 0.78, y: 1.62, w: 2.0, h: 1.35, fontSize: 80, bold: true, color: t.sky, valign: 'middle' })
  box(pptx, slide, 2.78, 1.78, 0.03, 1.05, t.sky)
  text(slide, page.title, { x: 3.08, y: 1.66, w: 6.2, h: 0.72, fontSize: 30, bold: true, color: t.white, valign: 'middle', fit: 'shrink' })
  if (page.subtitle) text(slide, page.subtitle, { x: 3.1, y: 2.44, w: 6.0, h: 0.56, fontSize: 12.5, color: 'A9C2D8', valign: 'top', fit: 'shrink' })
  text(slide, page.pageNo || '', { x: 8.58, y: 5.27, w: 0.8, h: 0.22, fontSize: 8.5, color: '5E7A94', align: 'right', valign: 'middle' })
}

function renderBullets(pptx, slide, page, ctx) {
  const t = ctx.theme
  drawBase(pptx, slide, page, ctx)
  const items = page.items || []
  const n = items.length
  if (!n) return
  const top = page.lead ? 1.64 : 1.32
  const bottom = page.note ? 4.74 : 5.02
  const rowH = Math.min((bottom - top) / n, 1.15)
  items.forEach((it, i) => {
    const obj = typeof it === 'string' ? { title: it, desc: '' } : it
    const y = top + i * rowH
    box(pptx, slide, MX + 0.02, y + 0.07, 0.055, obj.desc ? 0.44 : 0.26, i % 2 ? t.cyan : t.sky)
    text(slide, obj.title, { x: MX + 0.24, y, w: CW - 0.3, h: 0.32, fontSize: obj.desc ? 14 : 13, bold: true, color: t.ink, valign: 'top', fit: 'shrink' })
    if (obj.desc) {
      text(slide, obj.desc, { x: MX + 0.24, y: y + 0.33, w: CW - 0.3, h: rowH - 0.36, fontSize: rowH < 0.62 ? 10 : 11, color: t.body, valign: 'top', lineSpacingMultiple: 1.18 })
    }
  })
  if (page.note) text(slide, page.note, { x: MX, y: 4.82, w: CW, h: 0.28, fontSize: 9.5, color: t.muted, valign: 'middle', fit: 'shrink' })
}

function renderCards(pptx, slide, page, ctx) {
  const t = ctx.theme
  drawBase(pptx, slide, page, ctx)
  const items = (page.items || []).slice(0, 4)
  const n = items.length
  if (!n) return
  const gap = 0.2
  const w = (CW - gap * (n - 1)) / n
  const top = page.lead ? 1.64 : 1.34
  const bottom = page.note ? 4.72 : 5.02
  const h = bottom - top
  items.forEach((it, i) => {
    const x = MX + i * (w + gap)
    box(pptx, slide, x, top, w, h, t.softAlt, { round: true, radius: 0.08, lineColor: t.line })
    box(pptx, slide, x + 0.02, top, w - 0.04, 0.07, i % 2 === 0 ? t.sky : t.cyan)
    text(slide, it.no || String(i + 1).padStart(2, '0'), { x: x + 0.2, y: top + 0.24, w: w - 0.4, h: 0.34, fontSize: 18, bold: true, color: t.sky, valign: 'middle' })
    text(slide, it.title, { x: x + 0.2, y: top + 0.66, w: w - 0.4, h: 0.54, fontSize: 14, bold: true, color: t.ink, valign: 'top', fit: 'shrink' })
    text(slide, it.desc, { x: x + 0.2, y: top + 1.3, w: w - 0.4, h: h - 1.46, fontSize: 10, color: t.body, valign: 'top', lineSpacingMultiple: 1.22 })
  })
  if (page.note) text(slide, page.note, { x: MX, y: 4.82, w: CW, h: 0.28, fontSize: 9.5, color: t.muted, valign: 'middle', fit: 'shrink' })
}

function renderStats(pptx, slide, page, ctx) {
  const t = ctx.theme
  drawBase(pptx, slide, page, ctx)
  const items = (page.items || []).slice(0, 4)
  const n = items.length
  if (!n) return
  const gap = 0.2
  const w = (CW - gap * (n - 1)) / n
  const top = page.lead ? 1.86 : 1.52
  const bottom = page.note ? 4.46 : 4.72
  const h = bottom - top
  items.forEach((it, i) => {
    const x = MX + i * (w + gap)
    box(pptx, slide, x, top, w, h, t.soft, { round: true, radius: 0.08, lineColor: t.line })
    text(slide, it.value, { x: x + 0.12, y: top + 0.28, w: w - 0.24, h: 0.8, fontSize: n >= 4 ? 25 : 30, bold: true, color: t.primary, align: 'center', valign: 'middle', fit: 'shrink' })
    text(slide, it.label, { x: x + 0.12, y: top + 1.14, w: w - 0.24, h: 0.32, fontSize: 12, bold: true, color: t.ink, align: 'center', valign: 'middle', fit: 'shrink' })
    if (it.desc) text(slide, it.desc, { x: x + 0.12, y: top + 1.5, w: w - 0.24, h: 0.5, fontSize: 9.5, color: t.body, align: 'center', valign: 'top' })
  })
  if (page.note) text(slide, page.note, { x: MX, y: 4.6, w: CW, h: 0.32, fontSize: 9.3, color: t.muted, valign: 'middle', fit: 'shrink' })
}

function renderCompare(pptx, slide, page, ctx) {
  const t = ctx.theme
  drawBase(pptx, slide, page, ctx)
  const top = page.lead ? 1.68 : 1.38
  const bottom = page.note ? 4.74 : 5.0
  const h = bottom - top
  const pw = 4.12
  const panels = [
    { data: page.left || {}, x: MX, head: t.primary, bg: t.soft },
    { data: page.right || {}, x: MX + CW - pw, head: '7C8DA3', bg: t.softAlt },
  ]
  panels.forEach((p) => {
    box(pptx, slide, p.x, top, pw, h, p.bg, { round: true, radius: 0.07, lineColor: t.line })
    box(pptx, slide, p.x + 0.02, top, pw - 0.04, 0.58, p.head)
    text(slide, p.data.title, { x: p.x + 0.2, y: top + 0.08, w: pw - 0.4, h: 0.42, fontSize: 15.5, bold: true, color: t.white, align: 'center', valign: 'middle', fit: 'shrink' })
    const lines = (p.data.items || []).map((s) => `•   ${s}`).join('\n')
    text(slide, lines, { x: p.x + 0.28, y: top + 0.78, w: pw - 0.56, h: h - 0.94, fontSize: 11.5, color: t.ink, valign: 'top', lineSpacingMultiple: 1.55, fit: 'shrink' })
  })
  const cx = MX + CW / 2
  const cy = top + h / 2
  slide.addShape(pptx.ShapeType.ellipse, { x: cx - 0.3, y: cy - 0.3, w: 0.6, h: 0.6, fill: { color: t.navy }, line: { color: t.white, width: 2 } })
  text(slide, 'VS', { x: cx - 0.3, y: cy - 0.3, w: 0.6, h: 0.6, fontSize: 12, bold: true, color: t.white, align: 'center', valign: 'middle' })
  if (page.note) text(slide, page.note, { x: MX, y: 4.82, w: CW, h: 0.28, fontSize: 9.3, color: t.muted, valign: 'middle', fit: 'shrink' })
}

function renderTimeline(pptx, slide, page, ctx) {
  const t = ctx.theme
  drawBase(pptx, slide, page, ctx)
  const steps = page.steps || []
  const n = steps.length
  if (!n) return
  const top = page.lead ? 2.08 : 1.9
  const colW = CW / n
  const cy = top + 0.34
  if (n > 1) {
    slide.addShape(pptx.ShapeType.line, { x: MX + colW / 2, y: cy, w: CW - colW, h: 0, line: { color: t.line, width: 2 } })
  }
  steps.forEach((s, i) => {
    const cx = MX + i * colW + colW / 2
    slide.addShape(pptx.ShapeType.ellipse, { x: cx - 0.29, y: cy - 0.29, w: 0.58, h: 0.58, fill: { color: i === 0 ? t.primary : t.sky }, line: { color: i === 0 ? t.primary : t.sky } })
    text(slide, s.no || String(i + 1).padStart(2, '0'), { x: cx - 0.29, y: cy - 0.29, w: 0.58, h: 0.58, fontSize: 12.5, bold: true, color: t.white, align: 'center', valign: 'middle' })
    text(slide, s.title, { x: cx - colW / 2 + 0.05, y: cy + 0.42, w: colW - 0.1, h: 0.36, fontSize: n >= 6 ? 12 : 13.5, bold: true, color: t.ink, align: 'center', valign: 'top', fit: 'shrink' })
    if (s.desc) text(slide, s.desc, { x: cx - colW / 2 + 0.08, y: cy + 0.8, w: colW - 0.16, h: 1.15, fontSize: n >= 6 ? 9 : 9.8, color: t.body, align: 'center', valign: 'top', lineSpacingMultiple: 1.15 })
  })
  if (page.note) text(slide, page.note, { x: MX, y: 4.82, w: CW, h: 0.28, fontSize: 9.3, color: t.muted, valign: 'middle', fit: 'shrink' })
}

function renderTable(pptx, slide, page, ctx) {
  const t = ctx.theme
  drawBase(pptx, slide, page, ctx)
  const headers = page.headers || []
  const rows = page.rows || []
  const ncol = headers.length || Math.max(...rows.map((r) => r.length), 1)
  const weights = page.colW && page.colW.length === ncol ? page.colW : new Array(ncol).fill(1)
  const sum = weights.reduce((a, b) => a + b, 0) || 1
  const colW = weights.map((w) => (CW * w) / sum)
  const fs = page.fontSize || (ncol >= 6 ? 9.2 : ncol >= 5 ? 10 : 11)
  if (!headers.length && !rows.length) return

  const data = []
  if (headers.length) {
    data.push(headers.map((h) => ({ text: String(h), options: { bold: true, color: t.white, fill: { color: t.primary }, align: 'center', valign: 'middle' } })))
  }
  rows.forEach((r, ri) => {
    const row = []
    for (let ci = 0; ci < ncol; ci++) {
      const cell = r[ci] === undefined ? '' : String(r[ci])
      row.push({ text: cell, options: { color: t.ink, bold: ci === 0, fill: { color: ri % 2 ? t.softAlt : t.white }, valign: 'middle', align: ci === 0 ? 'left' : 'center' } })
    }
    data.push(row)
  })

  slide.addTable(data, {
    x: MX,
    y: page.lead ? 1.68 : 1.38,
    w: CW,
    colW,
    rowH: page.rowH || 0.36,
    fontSize: fs,
    fontFace: FONT,
    color: t.ink,
    border: { type: 'solid', pt: 0.5, color: t.line },
    margin: 0.06,
    autoPage: false,
    valign: 'middle',
  })
  if (page.note) text(slide, page.note, { x: MX, y: 4.82, w: CW, h: 0.28, fontSize: 9.3, color: t.muted, valign: 'middle', fit: 'shrink' })
}

function renderCases(pptx, slide, page, ctx) {
  const t = ctx.theme
  drawBase(pptx, slide, page, ctx)
  const items = (page.items || []).slice(0, 4)
  const n = items.length
  if (!n) return
  const cols = n <= 3 ? n : 2
  const rows = Math.ceil(n / cols)
  const gap = 0.2
  const w = (CW - gap * (cols - 1)) / cols
  const top = page.lead ? 1.66 : 1.36
  const bottom = page.note ? 4.72 : 4.98
  const h = (bottom - top - gap * (rows - 1)) / rows
  items.forEach((it, i) => {
    const r = Math.floor(i / cols)
    const c = i % cols
    const x = MX + c * (w + gap)
    const y = top + r * (h + gap)
    box(pptx, slide, x, y, w, h, t.softAlt, { round: true, radius: 0.07, lineColor: t.line })
    box(pptx, slide, x + 0.02, y + 0.2, 0.055, 0.32, t.sky)
    text(slide, it.name, { x: x + 0.22, y: y + 0.15, w: w - 0.4, h: 0.36, fontSize: 14, bold: true, color: t.ink, valign: 'middle', fit: 'shrink' })
    text(slide, it.desc, { x: x + 0.22, y: y + 0.56, w: w - 0.42, h: h - 1.12, fontSize: 10, color: t.body, valign: 'top', lineSpacingMultiple: 1.2 })
    if (it.result) text(slide, `成果：${it.result}`, { x: x + 0.22, y: y + h - 0.46, w: w - 0.42, h: 0.3, fontSize: 10, bold: true, color: t.primary, valign: 'middle', fit: 'shrink' })
  })
  if (page.note) text(slide, page.note, { x: MX, y: 4.82, w: CW, h: 0.28, fontSize: 9.3, color: t.muted, valign: 'middle', fit: 'shrink' })
}

function renderClosing(pptx, slide, page, ctx) {
  const t = ctx.theme
  slide.background = { color: t.navy }
  slide.addShape(pptx.ShapeType.ellipse, { x: 6.8, y: -1.9, w: 5.0, h: 5.0, fill: { color: t.sky, transparency: 86 }, line: { color: t.sky, transparency: 100 } })
  slide.addShape(pptx.ShapeType.ellipse, { x: -1.5, y: 3.2, w: 3.6, h: 3.6, fill: { color: t.cyan, transparency: 90 }, line: { color: t.cyan, transparency: 100 } })
  text(slide, page.title || '感谢聆听', { x: 1.0, y: 1.85, w: 8.0, h: 0.9, fontSize: 40, bold: true, color: t.white, align: 'center', valign: 'middle', fit: 'shrink' })
  if (page.subtitle) text(slide, page.subtitle, { x: 1.0, y: 2.92, w: 8.0, h: 0.44, fontSize: 16, color: t.sky, align: 'center', valign: 'middle', fit: 'shrink' })
  box(pptx, slide, 4.4, 3.62, 1.2, 0.03, t.sky)
  if (page.company) text(slide, page.company, { x: 1.0, y: 4.66, w: 8.0, h: 0.3, fontSize: 10.5, color: '8FA6BC', align: 'center', valign: 'middle', fit: 'shrink' })
}

const RENDERERS = {
  cover: renderCover,
  toc: renderToc,
  section: renderSection,
  bullets: renderBullets,
  cards: renderCards,
  stats: renderStats,
  compare: renderCompare,
  timeline: renderTimeline,
  table: renderTable,
  cases: renderCases,
  closing: renderClosing,
}

export function renderSlide(pptx, slide, page, ctx) {
  const fn = RENDERERS[page.layout] || renderBullets
  fn(pptx, slide, page, ctx)
}

export { W, H }
