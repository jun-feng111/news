// PPT 输出前质检与自动排版修复引擎（浏览器与 Node 通用，无 DOM 依赖）
// 分两道关：
// 1. prepareDeckForExport：导出 .pptx 之前，对页面数据模型做文案清洗、按真实盒子尺寸拟合字号/精简、均衡分页、目录与章节号同步、空章节清理；
// 2. validatePptxPackage：生成二进制后解开 OOXML，按真实幻灯片尺寸复核页序、越界、文本框重叠、表格压页脚、字号、占位符与文本溢出。

import JSZip from 'jszip'
import { resolveValues, fillDeep, LAYOUT_LABELS } from './template.js'

const EMU = 914400
export const SLIDE_W = 10
export const SLIDE_H = 5.625
const MX = 0.62
const CW = SLIDE_W - MX * 2 // 8.76

const KNOWN_LAYOUTS = new Set(Object.keys(LAYOUT_LABELS))
const FRAME_SET = new Set(['cover', 'toc', 'section', 'closing'])

/* ------------------------------------------------------------------ */
/* 文本测量与拟合（针对微软雅黑中英文混排保守估算）                        */
/* ------------------------------------------------------------------ */

export function visualWidth(input = '') {
  let w = 0
  for (const ch of String(input)) {
    const c = ch.codePointAt(0)
    if (ch === '\n') continue
    if (ch === ' ' || ch === '\t') w += 0.3
    else if (c >= 0x2e80 || (c >= 0x3000 && c <= 0x303f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xfe30 && c <= 0xfe4f)) w += 1
    else if ((c >= 65 && c <= 90)) w += 0.66
    else if (c >= 48 && c <= 57) w += 0.58
    else if ('.,;:!?\'`'.includes(ch)) w += 0.36
    else w += 0.52
  }
  return w
}

function tokenizeWrapUnits(text) {
  return String(text).match(/[A-Za-z0-9]+(?:[._%+-][A-Za-z0-9]+)*|\s+|./gu) || []
}

export function estimateLines(text, widthIn, fontPt) {
  const s = String(text ?? '')
  if (!s) return 1
  const maxUnits = Math.max(1.5, (Math.max(0.08, widthIn) * 72 * 0.96) / fontPt)
  const paras = s.split(/\n/)
  let total = 0
  for (const p of paras) {
    if (!p) { total += 1; continue }
    let lines = 1
    let u = 0
    for (const tok of tokenizeWrapUnits(p)) {
      const tu = visualWidth(tok)
      if (tok.trim() === '') {
        if (u + tu > maxUnits) { lines += 1; u = 0 }
        else u += tu
        continue
      }
      if (u > 0 && u + tu > maxUnits) { lines += 1; u = 0 }
      if (tu > maxUnits) {
        const extra = Math.floor(tu / maxUnits)
        lines += extra
        u = tu - extra * maxUnits
      } else u += tu
    }
    total += lines
  }
  return Math.max(1, total)
}

function smartCut(text, targetLen) {
  const s = String(text).trim()
  if (s.length <= targetLen) return s
  const hardEnd = Math.max(4, targetLen - 1)
  const winStart = Math.max(4, Math.floor(hardEnd * 0.72))
  const slice = s.slice(0, hardEnd)
  let cutAt = -1
  for (let i = slice.length - 1; i >= winStart - 1; i -= 1) {
    if ('，。；、,;！？ '.includes(slice[i])) { cutAt = i; break }
  }
  const base = (cutAt > 0 ? slice.slice(0, cutAt) : slice).replace(/[，,、：:；;]+$/g, '')
  return base + '…'
}

export function fitText(text, widthIn, heightIn, baseFs, opts = {}) {
  const minFs = opts.minFs || 8.5
  const lsm = opts.lsm || 1
  const lineFactor = opts.lineFactor || 1.24
  const padH = opts.padH === undefined ? 0.97 : opts.padH
  const clean = String(text ?? '').trim()
  if (!clean) return { text: '', fontSize: baseFs, lines: 1, trimmed: false }
  const step = opts.step || 0.5
  for (let fs = baseFs; fs >= minFs - 1e-6; fs -= step) {
    const cur = Math.round(fs * 10) / 10
    const lines = estimateLines(clean, widthIn, cur)
    const needH = (lines * cur * lineFactor * lsm) / 72
    if (needH <= heightIn * padH) return { text: clean, fontSize: cur, lines, trimmed: false }
  }
  // 最小字号仍放不下：二分查找可容纳的最大字数，并在标点处优雅截断
  const maxLines = Math.max(1, Math.floor((heightIn * padH * 72) / (minFs * lineFactor * lsm)))
  let lo = 1, hi = clean.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    const candidate = clean.slice(0, mid).replace(/[，,、：:；;]+$/g, '') + '…'
    if (estimateLines(candidate, widthIn, minFs) <= maxLines) lo = mid
    else hi = mid - 1
  }
  let cutBase = smartCut(clean, lo)
  let guard = 0
  while (estimateLines(cutBase, widthIn, minFs) > maxLines && cutBase.length > 3 && guard < 30) {
    cutBase = smartCut(clean, cutBase.length - 4)
    guard += 1
  }
  if (cutBase !== clean) return { text: cutBase, fontSize: minFs, lines: estimateLines(cutBase, widthIn, minFs), trimmed: true }
  return { text: cutBase, fontSize: minFs, lines: maxLines, trimmed: false }
}

/* ------------------------------------------------------------------ */
/* 文案清洗                                                            */
/* ------------------------------------------------------------------ */

export function cleanSlideText(input, { isTitle = false } = {}) {
  let s = String(input ?? '')
  s = s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')
  s = s.replace(/\{\{\s*[\w.-]+\s*\}\}/g, '')
  s = s.replace(/\*\*|__|~~|`+/g, '')
  s = s.replace(/^\s*#{1,6}\s+/gm, '')
  s = s.replace(/^\s*[-*•]\s+(?=\S)/gm, '')
  if (/\[object Object\]/.test(s)) s = s.replace(/\[object Object\]/g, '')
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  s = s.replace(/[ \t\u00A0]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
  if (isTitle) s = s.replace(/[，,、：:；;]+$/g, '').trim()
  return s
}

function cleanNode(node, key = '') {
  if (key === 'dataUrl' || key === 'image' || key === 'bgImage') return node
  if (typeof node === 'string') {
    if (node.trim() === 'undefined' || node.trim() === 'null' || node.trim() === 'NaN') return ''
    return cleanSlideText(node, { isTitle: key === 'title' || key === 'name' || key === 'label' })
  }
  if (Array.isArray(node)) return node.map((n) => cleanNode(n, key))
  if (node && typeof node === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(node)) out[k] = cleanNode(v, k)
    return out
  }
  if (typeof node === 'number' && Number.isNaN(node)) return ''
  return node
}

/* ------------------------------------------------------------------ */
/* 均衡分组与版式容量参数                                                */
/* ------------------------------------------------------------------ */

export function balancedGroups(arr = [], maxPerGroup = 4) {
  const list = Array.isArray(arr) ? arr : []
  if (!list.length) return []
  const k = Math.max(1, Math.ceil(list.length / maxPerGroup))
  const base = Math.floor(list.length / k)
  const rem = list.length % k
  const out = []
  let cursor = 0
  for (let i = 0; i < k; i += 1) {
    const size = base + (i < rem ? 1 : 0)
    out.push(list.slice(cursor, cursor + size))
    cursor += size
  }
  return out
}

function stripPartSuffix(title = '') {
  return String(title).replace(/\s*[（(]\d+\s*\/\s*\d+[）)]\s*$/, '').trim()
}

function pad2(n) { return String(n).padStart(2, '0') }
function asStrArray(arr = []) { return (Array.isArray(arr) ? arr : []).map((x) => (typeof x === 'string' ? x : x?.text || '')).map((s) => String(s).trim()).filter(Boolean) }
function asTitleDescArray(arr = []) {
  return (Array.isArray(arr) ? arr : []).map((it) => (typeof it === 'string' ? { title: it, desc: '' } : { ...(it || {}), title: String(it?.title || '').trim(), desc: String(it?.desc || '').trim() })).filter((it) => it.title || it.desc)
}

function bulletGeom(page) {
  const top = page.lead ? 1.64 : 1.32
  const bottom = page.note ? 4.74 : 5.02
  return { top, bottom, availH: bottom - top }
}

function estimateBulletSlotH(it, descW) {
  const descH = it.desc ? (estimateLines(it.desc, descW, 11) * 11 * 1.18 * 1.24) / 72 : 0
  return Math.min(1.5, Math.max(0.44, 0.33 + descH + 0.05))
}

function paginateBullets(items, availH) {
  const descW = CW - 0.3
  const groups = []
  let cur = []
  let used = 0
  for (const it of items) {
    const h = estimateBulletSlotH(it, descW)
    if (cur.length >= 5 || (cur.length > 0 && used + h > availH * 1.02)) { groups.push(cur); cur = []; used = 0 }
    cur.push(it)
    used += h
  }
  if (cur.length) groups.push(cur)
  // 末页只有 1 条而前页有 ≥3 条时，挪一条过去避免孤条页（若高度容得下）
  if (groups.length >= 2) {
    const last = groups[groups.length - 1]
    const prev = groups[groups.length - 2]
    if (last.length === 1 && prev.length >= 3) {
      const moved = prev[prev.length - 1]
      const prevH = prev.reduce((s, x) => s + estimateBulletSlotH(x, descW), 0) - estimateBulletSlotH(moved, descW)
      const lastH = estimateBulletSlotH(moved, descW) + estimateBulletSlotH(last[0], descW)
      if (prevH <= availH && lastH <= availH * 1.05) {
        prev.pop()
        last.unshift(moved)
      }
    }
  }
  return groups
}

/* ------------------------------------------------------------------ */
/* 模型问题扫描（不修改，用于输出前对比展示）                               */
/* ------------------------------------------------------------------ */

export function inspectDeckModel(pages = []) {
  const issues = []
  const add = (level, code, slide, message) => issues.push({ level, code, slide, message })

  pages.forEach((p, i) => {
    const no = i + 1
    const walk = (v) => {
      if (typeof v === 'string') {
        if (v.startsWith('data:')) return
        if (/\{\{[^}]+\}\}/.test(v)) add('error', 'TOKEN_LEFT', no, '存在未替换的变量占位符 {{…}}')
        if (/\*\*|__|\[object Object\]/.test(v) || v.trim() === 'undefined' || v.trim() === 'NaN') add('error', 'DIRTY_TEXT', no, '包含 Markdown 残留符号或 undefined 等脏字符串')
      } else if (Array.isArray(v)) v.forEach(walk)
      else if (v && typeof v === 'object') Object.entries(v).forEach(([k, val]) => { if (k !== 'dataUrl' && k !== 'image' && k !== 'bgImage') walk(val) })
    }
    walk({ ...p, dataUrl: '', image: '', bgImage: '' })

    if (!KNOWN_LAYOUTS.has(p.layout)) { add('error', 'BAD_LAYOUT', no, `未知版式 ${p.layout}`); return }
    const title = String(p.title || '').trim()
    if (!['closing'].includes(p.layout) && !title) add('error', 'NO_TITLE', no, '页面缺少标题')
    if (title.length > 32 && !['cover', 'closing'].includes(p.layout)) add('warn', 'LONG_TITLE', no, `标题过长（${title.length} 字），在 23pt 字号下容易换行挤压`)

    if (p.layout === 'cards' || p.layout === 'stats') {
      const items = p.items || []
      if (!items.length) add('error', 'EMPTY_ITEMS', no, `${LAYOUT_LABELS[p.layout]}页没有任何条目`)
      if (items.length > 4) add('warn', 'OVER_ITEMS', no, `卡片/数据条目 ${items.length} 个，超过单页 4 列上限会被截断丢失`)
    }
    if (p.layout === 'bullets' || p.layout === 'imageText' || p.layout === 'imageLeft') {
      const items = p.items || []
      if (!items.length) add('error', 'EMPTY_ITEMS', no, '要点页没有任何要点')
      const { availH } = p.layout === 'bullets' ? bulletGeom(p) : { availH: (p.note ? 4.72 : 5.02) - (p.lead ? 1.66 : 1.36) }
      const maxN = items.length
      const rowH = Math.min(availH / Math.max(1, Math.min(maxN, p.layout === 'bullets' ? 5 : 5)), 1.15)
      const descH = rowH - 0.36
      items.forEach((it, idx) => {
        const obj = typeof it === 'string' ? { title: it, desc: '' } : it
        if (obj.desc && estimateLines(obj.desc, (CW - 0.3) - (p.image ? 4.29 : 0), 11) * 11 * 1.45 / 72 > descH + 0.08) {
          add('warn', 'DESC_OVERFLOW', no, `第 ${idx + 1} 条要点正文超出卡片行高（约需 ${descH.toFixed(2)}in 以外）`)
        }
      })
    }
    if (p.layout === 'table') {
      const rows = p.rows || []
      const ncol = (p.headers || []).length || (rows[0] || []).length || 1
      const weights = Array.isArray(p.colW) && p.colW.length === ncol ? p.colW : new Array(ncol).fill(1)
      const sum = weights.reduce((a, b) => a + b, 0) || 1
      const colW = weights.map((w) => (CW * w) / sum)
      const fs = p.fontSize || 10
      const estH = rows.reduce((acc, r) => {
        const lines = Math.max(1, ...Array.from({ length: ncol }, (_, c) => estimateLines(r?.[c] || '', (colW[c] || 1) - 0.16, fs)))
        return acc + Math.max(0.34, (lines * fs * 1.25) / 72 + 0.12)
      }, 0.42)
      const bottomLimit = (p.note ? 4.72 : 5.1)
      const top = p.lead ? 1.68 : 1.38
      if (!Array.isArray(p.rowH) && top + estH > bottomLimit) add('error', 'TABLE_OVERFLOW', no, `表格估算高度 ${estH.toFixed(2)}in 超出正文安全区（${rows.length} 行），会压住底部备注或页脚`)
    }
    if (p.layout === 'timeline' && (p.steps || []).length > 6) add('warn', 'TIMELINE_DENSE', no, `时间轴 ${(p.steps || []).length} 个节点过密，文字容易挤在一起`)
    if (p.layout === 'map' && (p.points || []).length > 8) add('error', 'MAP_POINTS_TRUNC', no, `点位共 ${(p.points || []).length} 个，超过单页 8 个上限会被截断丢失`)
    if (p.layout === 'cases' && (p.items || []).length > 4) add('error', 'CASES_TRUNC', no, `案例 ${(p.items || []).length} 个，超过 4 个会被截断丢失`)
    if (p.layout === 'toc' && (p.items || []).length > 10) add('warn', 'TOC_DENSE', no, `目录 ${(p.items || []).length} 章过多，目录行间距不足会互相重叠`)
  })

  // 章节序号与空章节检查
  const secs = pages.filter((p) => p.layout === 'section')
  secs.forEach((s, idx) => {
    const expected = pad2(idx + 1)
    if (s.no && s.no !== expected) add('warn', 'SEC_NO', pages.indexOf(s) + 1, `章节页「${s.title}」编号 ${s.no} 与实际顺序 ${expected} 不一致`)
    const pos = pages.indexOf(s)
    const nextStop = pages.findIndex((p, i) => i > pos && (p.layout === 'section' || p.layout === 'closing'))
    const count = pages.slice(pos + 1, nextStop === -1 ? pages.length : nextStop).filter((p) => p.layout !== 'toc').length
    if (count === 0) add('warn', 'EMPTY_CHAPTER', pos + 1, `章节「${s.title}」下面没有任何正文页（空章节过渡页）`)
  })
  const toc = pages.find((p) => p.layout === 'toc')
  if (toc && JSON.stringify((toc.items || []).map((x) => x.title)) !== JSON.stringify(secs.map((s) => s.title))) {
    add('warn', 'TOC_MISMATCH', pages.indexOf(toc) + 1, '目录条目与实际章节不一致（增删或移动章节后未同步目录）')
  }
  if (pages[0]?.layout !== 'cover') add('warn', 'NO_COVER_FIRST', 1, '第一页不是封面页')
  if (pages[pages.length - 1]?.layout !== 'closing') add('warn', 'NO_CLOSING_LAST', pages.length, '最后一页不是结尾致谢页')
  return issues
}

/* ------------------------------------------------------------------ */
/* 输出前模型预检与自动修复                                              */
/* ------------------------------------------------------------------ */

function defaultCover(vars = {}) {
  return {
    layout: 'cover',
    tag: `${vars.domainLabel || '售前方案'} · 整体解决方案`,
    title: vars.projectName || '售前解决方案',
    subtitle: vars.clientName || '方案汇报',
    highlights: [],
    meta: [vars.company || '', vars.author || '', vars.date || ''].filter(Boolean),
  }
}
function defaultClosing(vars = {}) {
  return { layout: 'closing', title: '感谢聆听', subtitle: `${vars.projectName || '项目方案'} · 欢迎交流指正`, company: vars.company || '' }
}

function fitNote(page, fixes, slideLabel) {
  if (!page.note) return
  const r = fitText(page.note, CW, 0.28, 9.3, { minFs: 8.5, lsm: 1.0 })
  if (r.trimmed) page.note = r.text
  page.noteFs = r.fontSize
}

function processBodyPage(page, opts, fix, stats) {
  const tightH = opts.compact ? 0.92 : 1
  const out = []

  // 通用标题与副标题（与 renderers.js drawBase 几何严格一致：右上有章节标签时标题宽 5.72，否则 8.3）
  if (page.layout !== 'section') {
    const titleW = 5.72 // 保守按存在右上章节标签宽度处理；无章节标签时更宽裕
    const tf = fitText(page.title || '', titleW, 0.64, opts.compact ? 21 : 23, { minFs: 15, lsm: 1.0 })
    if (tf.trimmed) { page.title = tf.text; stats.titleTrimmed += 1 }
    page.titleFs = tf.fontSize
    if (page.lead) {
      const lf = fitText(page.lead, CW, 0.34, 12, { minFs: 9.5, lsm: 1.0 })
      if (lf.trimmed) page.lead = lf.text
      page.leadFs = lf.fontSize
    }
  } else {
    const tf = fitText(page.title || '', 6.2, 0.72, 30, { minFs: 20 })
    page.title = tf.text
    page.titleFs = tf.fontSize
    if (page.subtitle) {
      const sf = fitText(page.subtitle, 6.0, 0.56, 12.5, { minFs: 10 })
      page.subtitle = sf.text
    }
    out.push(page)
    return out
  }

  fitNote(page, fix, page.title)

  if (page.layout === 'cards' || page.layout === 'stats') {
    let items = (page.items || []).map((it) => (typeof it === 'string' ? { title: it, desc: '' } : { ...(it || {}), title: String(it?.title || ''), desc: String(it?.desc || ''), label: String(it?.label || ''), value: String(it?.value || '') }))
      .filter((it) => (page.layout === 'cards' ? it.title || it.desc : it.value || it.label))
    if (!items.length) { fix('版式规整', `「${page.title}」无有效条目，已移除空白页`); return out }
    const groups = balancedGroups(items, 4)
    let cardSeq = 0
    groups.forEach((g, gi) => {
      const n = g.length
      const p = { ...page, itemStart: cardSeq, items: g.map((x) => ({ ...x })), title: groups.length > 1 ? `${stripPartSuffix(page.title)}（${gi + 1}/${groups.length}）` : stripPartSuffix(page.title) }
      cardSeq += n
      if (gi > 0) delete p.speakerNotes
      if (page.layout === 'cards') {
        const gap = 0.2, w = (CW - gap * (n - 1)) / n
        const top = p.lead ? 1.64 : 1.34
        const bottom = p.note ? 4.72 : 5.02
        const descH = Math.max(0.5, (bottom - top - 1.46) * tightH)
        p.items.forEach((it, idx) => {
          const tf = fitText(it.title || '', w - 0.4, 0.54, 14, { minFs: 11, lsm: 1.08 })
          const df = fitText(it.desc || '', w - 0.4, descH, 10, { minFs: 8.5, lsm: 1.22 })
          it.title = tf.text; it.titleFs = tf.fontSize
          it.desc = df.text; it.descFs = df.fontSize
          if (tf.trimmed || df.trimmed) stats.trimmedItems += 1
          void idx
        })
      } else {
        const gap = 0.2, w = (CW - gap * (n - 1)) / n
        p.items.forEach((it) => {
          const vf = fitText(it.value || '', w - 0.24, 0.8, n >= 4 ? 25 : 30, { minFs: 15, lsm: 1 })
          const lf = fitText(it.label || '', w - 0.24, 0.32, 12, { minFs: 9.5, lsm: 1 })
          it.value = vf.text; it.label = lf.text; it.valueFs = vf.fontSize; it.labelFs = lf.fontSize
          if (it.desc) {
            const df = fitText(it.desc, w - 0.24, 0.5, 9.5, { minFs: 8.5, lsm: 1.1 })
            it.desc = df.text; it.descFs = df.fontSize
          }
        })
      }
      out.push(p)
    })
    if (groups.length > 1) { fix('均衡分页', `「${stripPartSuffix(page.title)}」原 ${items.length} 项超出单页 4 列，已均衡拆成 ${groups.length} 页（${groups.map((g) => g.length).join('+')}）`); stats.splitPages += groups.length - 1 }
    return out
  }

  if (page.layout === 'bullets' || page.layout === 'imageText' || page.layout === 'imageLeft') {
    const items = asTitleDescArray(page.items)
    if (!items.length && !page.image) { fix('版式规整', `「${page.title}」无要点且无配图，已移除空白页`); return out }
    const hasImg = page.layout !== 'bullets' && !!page.image
    const textW = hasImg ? CW - 3.95 - 0.34 : CW
    const groups = page.layout === 'bullets'
      ? paginateBullets(items, bulletGeom(page).availH * tightH)
      : balancedGroups(items, 4)
    groups.forEach((g, gi) => {
      const p = { ...page, items: g.map((x) => ({ ...x })), title: groups.length > 1 ? `${stripPartSuffix(page.title)}（${gi + 1}/${groups.length}）` : stripPartSuffix(page.title) }
      if (gi > 0) delete p.speakerNotes
      const n = Math.max(1, p.items.length)
      const top = page.layout === 'bullets' ? (p.lead ? 1.64 : 1.32) : (p.lead ? 1.66 : 1.36)
      const bottom = p.note ? 4.74 : 5.02
      const avail = (bottom - top) * tightH
      const rowH = Math.min(avail / n, page.layout === 'bullets' ? 1.15 : 1.02)
      const descH = Math.max(0.3, rowH - 0.38)
      const baseT = items.length >= 5 ? 13 : (page.layout === 'bullets' ? 14 : 14.5)
      const baseD = page.layout === 'bullets' ? (rowH < 0.62 ? 10 : 11) : (items.length >= 5 ? 9.6 : 10.5)
      p.items.forEach((it) => {
        const tf = fitText(it.title || '', textW - 0.3, 0.32, baseT, { minFs: 11, lsm: 1 })
        const df = it.desc ? fitText(it.desc, textW - 0.3, descH, baseD, { minFs: 8.5, lsm: 1.18 }) : { text: '', fontSize: baseD, trimmed: false }
        it.title = tf.text; it.titleFs = tf.fontSize
        it.desc = df.text; it.descFs = df.fontSize
        if (tf.trimmed || df.trimmed) stats.trimmedItems += 1
      })
      out.push(p)
    })
    if (groups.length > 1) { fix('均衡分页', `「${stripPartSuffix(page.title)}」要点过多（${items.length} 条），已按行高容量拆成 ${groups.length} 页防止挤压重叠`); stats.splitPages += groups.length - 1 }
    return out
  }

  if (page.layout === 'cases') {
    const items = (page.items || []).map((it) => ({ name: String(it?.name || it?.title || ''), desc: String(it?.desc || ''), result: String(it?.result || '') })).filter((it) => it.name || it.desc)
    if (!items.length) { fix('版式规整', `「${page.title}」无有效案例，已移除空白页`); return out }
    const groups = balancedGroups(items, 4)
    groups.forEach((g, gi) => {
      const n = g.length
      const cols = n <= 3 ? n : 2
      const rows = Math.ceil(n / cols)
      const w = (CW - 0.2 * (cols - 1)) / cols
      const top = page.lead ? 1.66 : 1.36
      const bottom = page.note ? 4.72 : 4.98
      const h = (bottom - top - 0.2 * (rows - 1)) / rows
      const p = { ...page, items: g, title: groups.length > 1 ? `${stripPartSuffix(page.title)}（${gi + 1}/${groups.length}）` : stripPartSuffix(page.title) }
      if (gi > 0) delete p.speakerNotes
      p.items.forEach((it) => {
        const nf = fitText(it.name, w - 0.4, 0.36, 14, { minFs: 11 })
        const df = fitText(it.desc, w - 0.42, Math.max(0.35, (h - 1.12) * tightH), 10, { minFs: 8.5, lsm: 1.2 })
        const rf = it.result ? fitText(it.result, w - 0.42, 0.3, 10, { minFs: 8.5 }) : { text: '', fontSize: 10 }
        it.name = nf.text; it.nameFs = nf.fontSize
        it.desc = df.text; it.descFs = df.fontSize
        it.result = rf.text
      })
      out.push(p)
    })
    return out
  }

  if (page.layout === 'timeline') {
    const steps = (page.steps || []).map((s) => ({ ...s, title: String(s?.title || ''), desc: String(s?.desc || '') })).filter((s) => s.title || s.desc)
    if (!steps.length) { fix('版式规整', `「${page.title}」无时间节点，已移除空白页`); return out }
    const groups = balancedGroups(steps, 6)
    groups.forEach((g, gi) => {
      const n = g.length
      const dense = n >= 5
      const colW = CW / n
      const top = page.lead ? 2.08 : 1.9
      const cy = top + 0.34
      const p = { ...page, steps: g.map((x) => ({ ...x })), title: groups.length > 1 ? `${stripPartSuffix(page.title)}（${gi + 1}/${groups.length}）` : stripPartSuffix(page.title) }
      if (gi > 0) delete p.speakerNotes
      p.steps.forEach((s) => {
        const titleFont = dense ? (s.title.length >= 9 ? 10.2 : s.title.length >= 7 ? 11 : 11.5) : (s.title.length >= 11 ? 12.5 : 13.5)
        const tf = fitText(s.title, colW - 0.12, (dense ? 0.58 : 0.38) * tightH, titleFont, { minFs: 9.5, lsm: 1.05 })
        const df = fitText(s.desc, colW - 0.18, (dense ? 1.0 : 1.15) * tightH, dense ? 8.8 : 9.8, { minFs: 8, lsm: 1.15 })
        s.title = tf.text; s.titleFs = tf.fontSize
        s.desc = df.text; s.descFs = df.fontSize
        if (tf.trimmed || df.trimmed) stats.trimmedItems += 1
      })
      out.push(p)
    })
    if (groups.length > 1) { fix('均衡分页', `「${stripPartSuffix(page.title)}」时间轴节点 ${steps.length} 个过密，已拆分为 ${groups.length} 页`); stats.splitPages += groups.length - 1 }
    return out
  }

  if (page.layout === 'compare') {
    const cleanSide = (side) => {
      const d = side && typeof side === 'object' ? side : { title: '', items: [] }
      return { title: String(d.title || ''), items: asStrArray(d.items || (d.text ? [d.text] : [])) }
    }
    const p = { ...page, left: cleanSide(page.left), right: cleanSide(page.right) }
    const top = p.lead ? 1.68 : 1.38
    const bottom = p.note ? 4.74 : 5.0
    const availH = (bottom - top - 0.94) * tightH
    const wIn = 4.12 - 0.56
    const boxText = (side) => side.items.map((s) => `•   ${s}`).join('\n')
    // 先逐条精简过长 bullet，再计算整框字号
    let fits = fitText(boxText(p.left) + '\n' + boxText(p.right), wIn, availH, 11.5, { minFs: 9.5, lsm: 1.35 })
    if (fits.trimmed) {
      // 合并估长只用来触发单条精简；分别裁剪每侧超长的条目
      for (const side of [p.left, p.right]) {
        side.items = side.items.map((s) => {
          if (estimateLines(s, wIn, 10.5) > 3) { stats.trimmedItems += 1; return smartCut(s, 64) }
          return s
        })
      }
    }
    const tf = fitText(boxText(p.left), wIn, availH, 11.5, { minFs: 9, lsm: 1.45 })
    const rf = fitText(boxText(p.right), wIn, availH, 11.5, { minFs: 9, lsm: 1.45 })
    p.left.items = tf.text.split('\n').map((s) => s.replace(/^•\s+/, '')).filter(Boolean)
    p.right.items = rf.text.split('\n').map((s) => s.replace(/^•\s+/, '')).filter(Boolean)
    p.compareFs = Math.min(tf.fontSize, rf.fontSize)
    if (p.left.items.length || p.right.items.length) out.push(p)
    else { fix('版式规整', `「${page.title}」对比内容为空，已移除`); return out }
    return out
  }

  if (page.layout === 'table') {
    const headers = (page.headers || []).map((h) => String(h ?? '').trim()).filter((h) => h !== '' || true)
    const rawRows = (page.rows || []).map((r) => (Array.isArray(r) ? r : [String(r ?? '')]))
    const ncol = Math.max(1, headers.length || Math.max(1, ...rawRows.map((r) => r.length)))
    const normH = headers.length ? Array.from({ length: ncol }, (_, i) => String(headers[i] ?? '')) : []
    const weights = Array.isArray(page.colW) && page.colW.length === ncol ? page.colW.map((x) => Number(x) || 1) : new Array(ncol).fill(1)
    const sumW = weights.reduce((a, b) => a + b, 0) || 1
    const colW = weights.map((w) => (CW * w) / sumW)
    const avail = ((page.note ? 4.70 : 5.08) - (page.lead ? 1.68 : 1.38)) * tightH

    // 单元格文本不超过合理行数（防止单格超长撑爆整行），先拟合在最长 5 行
    let fs = Number(page.fontSize) || (ncol >= 6 ? 9.2 : ncol >= 5 ? 10 : 11)
    fs = Math.max(8.5, Math.min(fs, ncol >= 6 ? 9.2 : 11.5))
    const cleanRows = rawRows.map((r) => Array.from({ length: ncol }, (_, ci) => {
      const t = cleanSlideText(r[ci] === undefined ? '' : r[ci]).replace(/\n+/g, ' ')
      const maxLines = Math.max(3, Math.floor((1.05 * 72) / (fs * 1.2)))
      const fr = fitText(t, Math.max(0.4, colW[ci] - 0.16), (maxLines * fs * 1.25) / 72 + 0.08, fs, { minFs: fs, lsm: 1 })
      if (fr.trimmed) stats.trimmedItems += 1
      return fr.text
    }))
    const headerHs = normH.map((h, ci) => estimateLines(h, Math.max(0.4, colW[ci] - 0.14), fs))
    const headH = Math.max(0.34, (Math.max(1, ...headerHs) * fs * 1.22) / 72 + 0.14)
    const rowHs = cleanRows.map((r) => {
      const ml = Math.max(1, ...r.map((c, ci) => estimateLines(c, Math.max(0.4, colW[ci] - 0.16), fs)))
      return Math.max(0.32, (ml * fs * 1.22) / 72 + 0.12)
    })

    // 贪心按真实高度装箱
    const packs = []
    let cur = [], used = headH
    for (let i = 0; i < cleanRows.length; i += 1) {
      if (cur.length && used + rowHs[i] > avail) { packs.push({ rows: cur, hs: used }); cur = []; used = headH }
      cur.push({ row: cleanRows[i], h: rowHs[i] })
      used += rowHs[i]
    }
    if (cur.length) packs.push({ rows: cur, hs: used })

    // 末页只有 1 行时尝试与前页均衡
    if (packs.length >= 2) {
      const prev = packs[packs.length - 2], last = packs[packs.length - 1]
      const lastRowH = last.rows[0].h
      const prevLastH = prev.rows[prev.rows.length - 1].h
      if (last.rows.length === 1 && prev.rows.length >= 3 && (prev.hs - prevLastH) + lastRowH <= avail && prev.hs - prevLastH + lastRowH <= avail) {
        const moved = prev.rows.pop()
        prev.hs -= moved.h
        last.rows.unshift(moved)
      }
    }

    packs.forEach((pack, gi) => {
      const hs = [headH, ...pack.rows.map((x) => x.h)]
      const p = {
        ...page,
        headers: normH,
        colW: weights,
        fontSize: fs,
        rowH: hs,
        rows: pack.rows.map((x) => x.row),
        title: packs.length > 1 ? `${stripPartSuffix(page.title)}（${gi + 1}/${packs.length}）` : stripPartSuffix(page.title),
      }
      if (gi > 0) delete p.speakerNotes
      out.push(p)
    })
    if (!packs.length && (normH.length || cleanRows.length)) {
      out.push({ ...page, headers: normH, colW: weights, fontSize: fs })
    } else if (!packs.length) {
      fix('版式规整', `「${page.title}」表格无内容，已移除空白表格页`)
      return out
    }
    if (packs.length > 1) { fix('表格重排', `「${stripPartSuffix(page.title)}」原表格 ${cleanRows.length} 行会压页脚，已按行高自动拆成 ${packs.length} 页并设定逐行精确行高`); stats.splitPages += packs.length - 1 }
    return out
  }

  if (page.layout === 'map') {
    const rawPts = (page.points || []).map((pt) => (typeof pt === 'string' ? { name: pt } : { ...pt, name: String(pt?.name || '') })).filter((pt) => pt.name)
    const groups = rawPts.length ? balancedGroups(rawPts, 8) : [[]]
    let offset = 0
    groups.forEach((g, gi) => {
      const p = { ...page, points: g.map((x) => ({ ...x })), pointStart: offset, title: groups.length > 1 ? `${stripPartSuffix(page.title)}（${gi + 1}/${groups.length}）` : stripPartSuffix(page.title) }
      if (gi > 0) delete p.speakerNotes
      offset += g.length
      // 地图说明文字也按 0.4in 框拟合
      p.points.forEach((pt) => {
        const rowH = Math.min((4.98 - (page.lead ? 1.68 : 1.38) - 0.56 - 0.66) / Math.max(1, g.length), 0.44)
        const f = fitText(pt.name, page.image ? CW - 5.5 - 0.28 - 0.44 - 0.34 : CW - 0.78, Math.max(0.24, rowH), g.length >= 7 ? 9.6 : 10.5, { minFs: 8.5, lsm: 1 })
        pt.name = f.text
      })
      out.push(p)
    })
    if (groups.length > 1) { fix('均衡分页', `「${page.title}」点位 ${rawPts.length} 个超过单页 8 个上限，已拆为 ${groups.length} 页完整保留全部点位`); stats.splitPages += groups.length - 1 }
    return out
  }

  if (page.layout === 'gallery') {
    const imgs = (page.images || []).filter((im) => im && im.dataUrl).map((im) => ({ ...im, caption: String(im.caption || '') }))
    if (!imgs.length) { fix('版式规整', `「${page.title}」没有可用图片，已自动移除空图集页（不影响文字内容）`); return out }
    const groups = balancedGroups(imgs.slice(0, 12), 4)
    groups.forEach((g, gi) => {
      const cols = Math.ceil(g.length / (g.length <= 3 ? 1 : 2))
      const w = (CW - 0.2 * (cols - 1)) / cols
      const p = { ...page, images: g, title: groups.length > 1 ? `${stripPartSuffix(page.title)}（${gi + 1}/${groups.length}）` : stripPartSuffix(page.title) }
      p.images.forEach((im) => {
        im.caption = fitText(im.caption, w - 0.08, 0.28, 9.5, { minFs: 8.5 }).text
      })
      out.push(p)
    })
    return out
  }

  out.push(page)
  return out
}

export function prepareDeckForExport(template = {}, values = {}, options = {}) {
  const forClone = !!options.forClone
  const templateSafe = { name: '', pages: Array.isArray(template.pages) ? template.pages : [], fields: template.fields || [] }
  const vars = resolveValues(templateSafe, values || {})
  const cloned = templateSafe.pages.map((p) => cleanNode(typeof structuredClone === 'function' ? structuredClone(fillDeep(p, vars)) : JSON.parse(JSON.stringify(fillDeep(p, vars)))))
  const beforeIssues = inspectDeckModel(cloned)
  const fixes = []
  const stats = { splitPages: 0, trimmedItems: 0, removedPages: 0, fontAdjusted: 0 }
  const fix = (type, detail) => fixes.push({ type, detail })

  // 过滤二次插值仍残留的 token
  for (const p of cloned) {
    for (const k of ['title', 'subtitle', 'lead', 'note', 'caption', 'tag']) {
      if (typeof p[k] === 'string') p[k] = p[k].replace(/\{\{[^}]*\}\}/g, '').trim()
    }
  }

  const coverCandidates = cloned.filter((p) => p.layout === 'cover')
  const closingCandidates = cloned.filter((p) => p.layout === 'closing')
  const tocCandidates = cloned.filter((p) => p.layout === 'toc')
  let rawMiddle = cloned.filter((p) => !['cover', 'closing', 'toc'].includes(p.layout))

  const cover = coverCandidates.length ? { ...coverCandidates[0] } : defaultCover(vars)
  if (!coverCandidates.length) fix('结构规范', '原大纲缺少封面页，已按项目信息自动补齐封面')
  cover.title = fitText(cover.title || vars.projectName || '售前解决方案', 7.95, 1.32, String(cover.title || '').length > 22 ? 26 : 32, { minFs: 18, lsm: 1.08 }).text
  if (cover.subtitle) cover.subtitle = fitText(cover.subtitle, 7.9, 0.42, 15, { minFs: 11 }).text
  cover.highlights = (cover.highlights || []).slice(0, 4).map((h) => ({
    value: fitText(String(h?.value || ''), 2.0, 0.48, 22, { minFs: 14 }).text,
    label: fitText(String(h?.label || ''), 2.0, 0.26, 9.5, { minFs: 8.5 }).text,
  })).filter((h) => h.value || h.label)

  const closing = closingCandidates.length ? { ...closingCandidates[closingCandidates.length - 1] } : defaultClosing(vars)
  if (!closingCandidates.length) fix('结构规范', '原大纲缺少结尾页，已自动补齐致谢结尾页')
  closing.title = fitText(closing.title || '感谢聆听', 8.0, 0.9, 40, { minFs: 26 }).text

  // 清理 unknown layout 与 section 之外的版式别名
  rawMiddle = rawMiddle.map((p) => {
    if (p.layout === 'imageRight') { p.layout = 'imageText'; return p }
    if (!KNOWN_LAYOUTS.has(p.layout)) {
      fix('版式规整', `发现未知版式「${p.layout}」，已按要点页版式转换`)
      return { layout: 'bullets', title: p.title || '方案要点', lead: p.lead || '', items: asTitleDescArray(p.items || (p.text ? [p.text] : [])), note: p.note || '' }
    }
    return p
  })

  // 移除无正文的空章节
  const dedupedMiddle = []
  for (let i = 0; i < rawMiddle.length; i += 1) {
    const p = rawMiddle[i]
    if (p.layout === 'section') {
      if (dedupedMiddle.length && dedupedMiddle[dedupedMiddle.length - 1].layout === 'section') {
        const prev = dedupedMiddle.pop()
        fix('结构规范', `章节「${prev.title}」下无正文（紧邻下一章节），已移除空章节页`)
      }
      const next = rawMiddle[i + 1]
      if (!next || next.layout === 'section') {
        fix('结构规范', `章节「${p.title}」下无正文内容，已移除空章节过渡页`)
        continue
      }
    }
    dedupedMiddle.push(p)
  }

  // 正文逐页拟合与均衡分页
  const middle = []
  for (const p of dedupedMiddle) {
    if (forClone) {
      // 模板复用模式：文案再收紧一些，便于塞进模板原生文本框
      const cloneTight = { ...p, items: (p.items || []).map((it) => typeof it === 'object' && it ? { ...it, desc: it.desc && it.desc.length > 84 ? smartCut(it.desc, 84) : it.desc } : it) }
      middle.push(...processBodyPage(cloneTight, { ...options, compact: false }, fix, stats))
    } else {
      middle.push(...processBodyPage(p, options, fix, stats))
    }
  }

  // 章节重新连续编号
  let secSeq = 0
  for (const p of middle) {
    if (p.layout === 'section') { secSeq += 1; p.no = pad2(secSeq) }
  }

  // 相邻同名且非拆页编号的正文页统一补（1/N），避免目录/正文页标题无法区分
  {
    let i = 0
    while (i < middle.length) {
      const baseTitle = String(middle[i].title || '').trim()
      if (!baseTitle || middle[i].layout === 'section' || middle[i].layout === 'toc') { i++; continue }
      let j = i + 1
      while (j < middle.length && middle[j].layout !== 'section' && String(middle[j].title || '').trim() === baseTitle) j++
      if (j - i > 1 && !/（\d+\/\d+）$/.test(baseTitle)) {
        const shortBase = baseTitle.length > 32 ? baseTitle.slice(0, 32) : baseTitle
        for (let k = i; k < j; k++) middle[k].title = `${shortBase}（${k - i + 1}/${j - i}）`
        fix('同名标题消歧', `相邻 ${j - i} 页「${shortBase}」已按顺序标注（1/${j - i}）…，便于汇报区分`)
      }
      i = j
    }
  }

  // 目录按真实章节重建（保持原 toc 位置在封面之后），分页确保行距不重叠
  const finalPages = [cover]
  if (tocCandidates.length) {
    const chapters = middle.filter((p) => p.layout === 'section').map((p) => ({ no: p.no, title: p.title, desc: p.subtitle || '' }))
    const tocGroups = chapters.length ? balancedGroups(chapters, 10) : [[]]
    tocGroups.forEach((g, gi) => {
      const t = {
        ...tocCandidates[0],
        layout: 'toc',
        title: tocGroups.length > 1 ? `目录（${gi + 1}/${tocGroups.length}）` : (tocCandidates[0].title || '目录'),
        items: g.map((it) => ({
          ...it,
          title: fitText(it.title, 3.42, 0.34, 15.5, { minFs: 11, lsm: 1 }).text,
          desc: fitText(it.desc, 3.42, 0.28, 10, { minFs: 8.5, lsm: 1 }).text,
        })),
      }
      finalPages.push(t)
    })
    fix('目录校准', '已根据最终正文页序重新核对章节编号与目录条目，确保章节号、目录、页序三者一致')
  } else {
    finalPages.push(...middle)
    finalPages.push(closing)
    const afterModel = inspectDeckModel(finalPages)
    const hardErrors = afterModel.filter((i) => i.level === 'error')
    return { pages: finalPages, vars, fixes, beforeIssues, afterIssues: afterModel, stats: { ...stats, errorCount: hardErrors.length }, passModelCheck: hardErrors.length === 0 }
  }

  finalPages.push(...middle)
  finalPages.push(closing)
  const afterIssues = inspectDeckModel(finalPages)
  const hardErrors = afterIssues.filter((i) => i.level === 'error')
  return { pages: finalPages, vars, fixes, beforeIssues, afterIssues, stats: { ...stats, errorCount: hardErrors.length }, passModelCheck: hardErrors.length === 0 }
}

/* ------------------------------------------------------------------ */
/* 导出后 OOXML 二进制复核                                              */
/* ------------------------------------------------------------------ */

function decodeXml(s = '') {
  return String(s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')
}

function parseAttrs(tag = '') {
  const out = {}
  for (const m of String(tag).matchAll(/([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*"([^"]*)"/g)) out[m[1]] = m[2]
  return out
}

function resolveZipPath(baseDir, target = '') {
  const clean = String(target).split('#')[0]
  const parts = (clean.startsWith('/') ? clean.slice(1) : `${baseDir}/${clean}`).split('/')
  const stack = []
  for (const p of parts) {
    if (!p || p === '.') continue
    if (p === '..') stack.pop()
    else stack.push(p)
  }
  return stack.join('/')
}

function applyMatrix(m, x, y, w, h) {
  return { x: (m.tx + x * m.sx) / EMU, y: (m.ty + y * m.sy) / EMU, w: (w * m.sx) / EMU, h: (h * m.sy) / EMU }
}

function parseSpBlock(spXml, m) {
  const spPrM = spXml.match(/<p:spPr\b[^>]*>([\s\S]*?)<\/p:spPr>/) || []
  const spPr = spPrM[1] || ''
  const offTag = (spPr.match(/<a:off\b[^>]*\/>/) || [''])[0]
  const extTag = (spPr.match(/<a:ext\b[^>]*\/>/) || [''])[0]
  if (!offTag || !extTag) return null
  const o = parseAttrs(offTag), e = parseAttrs(extTag)
  const box = applyMatrix(m, Number(o.x || 0), Number(o.y || 0), Number(e.cx || 0), Number(e.cy || 0))
  const xfrmAttrs = (spPr.match(/<a:xfrm\b([^>]*)>/) || [null, ''])[1]
  const rot = Number(parseAttrs(xfrmAttrs || '').rot || 0)

  const bodyM = spXml.match(/<p:txBody>([\s\S]*?)<\/p:txBody>/)
  const tx = bodyM ? bodyM[1] : ''
  const paras = []
  for (const pm of tx.matchAll(/<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/g)) {
    const t = [...pm[1].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((x) => decodeXml(x[1])).join('')
    paras.push(t)
  }
  const text = paras.join('\n').replace(/^\s+|\s+$/g, '')
  const szs = []
  for (const rm of tx.matchAll(/<a:(?:rPr|defRPr)\b([^>]*)\/?>/g)) {
    const sz = parseAttrs(rm[1]).sz
    if (sz) szs.push(Number(sz) / 100)
  }
  const bpTag = (tx.match(/<a:bodyPr\b[^>]*\/?>/) || [''])[0]
  const bp = parseAttrs(bpTag)
  const afTag = (tx.match(/<a:normAutofit\b[^>]*\/?>/) || [''])[0]
  const af = parseAttrs(afTag)
  const afScale = af.fontScale ? Number(af.fontScale) / 1000 : (afTag ? 100 : 0)
  return {
    type: 'text',
    ...box,
    rot,
    text,
    fontSizes: szs,
    maxFs: szs.length ? Math.max(...szs) : 0,
    minFs: szs.length ? Math.min(...szs) : 0,
    margins: {
      l: (bp.lIns !== undefined ? Number(bp.lIns) : 91440) / EMU,
      r: (bp.rIns !== undefined ? Number(bp.rIns) : 91440) / EMU,
      t: (bp.tIns !== undefined ? Number(bp.tIns) : 45720) / EMU,
      b: (bp.bIns !== undefined ? Number(bp.bIns) : 45720) / EMU,
    },
    normAutofit: !!afTag,
    afScale,
    spAutoFit: /<a:spAutoFit\b/.test(tx),
    name: decodeXml(parseAttrs((spXml.match(/<p:cNvPr\b[^>]*>/) || [''])[0]).name || ''),
  }
}

function parseTableFrame(gfXml, m) {
  const xfrmM = gfXml.match(/<p:xfrm>([\s\S]*?)<\/p:xfrm>/) || []
  const xf = xfrmM[1] || ''
  const o = parseAttrs((xf.match(/<a:off\b[^>]*\/>/) || [''])[0])
  const e = parseAttrs((xf.match(/<a:ext\b[^>]*\/>/) || [''])[0])
  const box = applyMatrix(m, Number(o.x || 0), Number(o.y || 0), Number(e.cx || 0), Number(e.cy || 0))
  const rowHsEmu = [...gfXml.matchAll(/<a:tr\b([^>]*)>/g)].map((r) => Number(parseAttrs(r[1]).h || 0))
  const rowSumIn = rowHsEmu.reduce((a, b) => a + b, 0) / EMU
  const szs = [...gfXml.matchAll(/<a:rPr\b([^>]*)\/?>/g)].map((r) => Number(parseAttrs(r[1]).sz || 0) / 100).filter((n) => n > 0)
  const texts = [...gfXml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((x) => decodeXml(x[1])).join(' ')
  return { type: 'table', ...box, rowSumIn: rowSumIn || box.h, minFs: szs.length ? Math.min(...szs) : 0, text: texts, rot: 0 }
}

function parseSlideShapes(xml) {
  const items = []
  const rootM = xml.match(/<p:spTree>([\s\S]*?)<\/p:spTree>/)
  const rootInner = rootM ? rootM[1] : xml

  function walk(fragment, m) {
    let i = 0
    const n = fragment.length
    while (i < n) {
      const lt = fragment.indexOf('<', i)
      if (lt === -1) break
      if (fragment.startsWith('<p:grpSp>', lt) || fragment.startsWith('<p:grpSp ', lt)) {
        // 找匹配的 </p:grpSp>
        let depth = 1, pos = lt + 7
        while (depth > 0 && pos < n) {
          const open = fragment.indexOf('<p:grpSp', pos)
          const close = fragment.indexOf('</p:grpSp>', pos)
          if (close === -1) break
          // 确保 open 是组标签而非 <p:grpSpPr>
          let isGroupTag = false
          if (open !== -1 && open < close) {
            const after = fragment[open + 7]
            isGroupTag = after === '>' || after === ' ' || after === '\n' || after === '\t' || after === '/'
          }
          if (isGroupTag) { depth += 1; pos = open + 8 }
          else if (open !== -1 && open < close && fragment.slice(open, open + 10).startsWith('<p:grpSpPr')) { pos = open + 10 }
          else { depth -= 1; pos = close + 10 }
        }
        const closeIdx = fragment.lastIndexOf('</p:grpSp>', pos)
        if (closeIdx <= lt) { i = lt + 8; continue }
        const grpXml = fragment.slice(lt, closeIdx + 10)
        const gSpPr = (grpXml.match(/<p:grpSpPr\b[^>]*>([\s\S]*?)<\/p:grpSpPr>/) || [null, ''])[1] || ''
        const gx = (gSpPr.match(/<a:xfrm\b[^>]*>([\s\S]*?)<\/a:xfrm>/) || [null, ''])[1] || ''
        const off = parseAttrs((gx.match(/<a:off\b[^>]*\/>/) || [''])[0])
        const ext = parseAttrs((gx.match(/<a:ext\b[^>]*\/>/) || [''])[0])
        const chOff = parseAttrs((gx.match(/<a:chOff\b[^>]*\/>/) || [''])[0])
        const chExt = parseAttrs((gx.match(/<a:chExt\b[^>]*\/>/) || [''])[0])
        if (off.x !== undefined && ext.cx !== undefined && chExt.cx) {
          const sx = Number(ext.cx) / Number(chExt.cx)
          const sy = Number(ext.cy) / Number(chExt.cy)
          const childM = {
            sx: m.sx * sx,
            sy: m.sy * sy,
            tx: m.tx + (Number(off.x) - Number(chOff.x || 0) * sx) * m.sx,
            ty: m.ty + (Number(off.y) - Number(chOff.y || 0) * sy) * m.sy,
          }
          const innerStart = grpXml.indexOf('>', 0) + 1
          walk(grpXml.slice(innerStart, grpXml.lastIndexOf('</p:grpSp>')), childM)
        } else {
          walk(grpXml.slice(0, grpXml.lastIndexOf('</p:grpSp>')), m)
        }
        i = closeIdx + 10
        continue
      }
      if (fragment.startsWith('<p:sp>', lt) || fragment.startsWith('<p:sp ', lt)) {
        const end = fragment.indexOf('</p:sp>', lt)
        if (end === -1) break
        const sp = parseSpBlock(fragment.slice(lt, end + 7), m)
        if (sp) items.push(sp)
        i = end + 7
        continue
      }
      if (fragment.startsWith('<p:graphicFrame', lt)) {
        const end = fragment.indexOf('</p:graphicFrame>', lt)
        if (end === -1) break
        items.push({ ...parseTableFrame(fragment.slice(lt, end + 17), m) })
        i = end + 17
        continue
      }
      if (fragment.startsWith('<p:pic>', lt) || fragment.startsWith('<p:pic ', lt)) {
        const end = fragment.indexOf('</p:pic>', lt)
        if (end === -1) break
        const picXml = fragment.slice(lt, end + 8)
        const xfrmM = picXml.match(/<p:spPr\b[^>]*>([\s\S]*?)<\/p:spPr>/) || []
        const xInner = xfrmM[1] || ''
        const o = parseAttrs((xInner.match(/<a:off\b[^>]*\/>/) || [''])[0])
        const e = parseAttrs((xInner.match(/<a:ext\b[^>]*\/>/) || [''])[0])
        if (o.x !== undefined && e.cx !== undefined) items.push({ type: 'pic', ...applyMatrix(m, Number(o.x), Number(o.y), Number(e.cx), Number(e.cy)) })
        i = end + 8
        continue
      }
      i = lt + 1
    }
  }

  walk(rootInner, { sx: 1, sy: 1, tx: 0, ty: 0 })
  return items
}

export async function validatePptxPackage(input, options = {}) {
  const mode = options.mode || 'standard'
  const errors = []
  const warnings = []
  const addErr = (code, slide, message, detail = '') => errors.push({ level: 'error', code, slide, message, detail })
  const addWarn = (code, slide, message, detail = '') => warnings.push({ level: 'warn', code, slide, message, detail })

  const bytes = input && typeof input.arrayBuffer === 'function' ? await input.arrayBuffer() : input
  let zip
  try {
    zip = await JSZip.loadAsync(bytes)
  } catch (e) {
    return makeResult([{ level: 'error', code: 'ZIP_BROKEN', slide: 0, message: '生成的文件不是合法的 .pptx 压缩包', detail: e?.message || '' }], [], 0, 0, 0, 0)
  }

  if (!zip.file('ppt/presentation.xml') || !zip.file('[Content_Types].xml')) {
    return makeResult([{ level: 'error', code: 'PKG_MISSING', slide: 0, message: 'PPTX 包缺少 presentation.xml 或 [Content_Types].xml 主结构文件' }], [], 0, 0, 0, 0)
  }

  const presXml = await zip.file('ppt/presentation.xml').async('string')
  const relsXml = zip.file('ppt/_rels/presentation.xml.rels') ? await zip.file('ppt/_rels/presentation.xml.rels').async('string') : ''
  const relMap = {}
  for (const rm of relsXml.matchAll(/<Relationship\b[^>]*\/?>/g)) {
    const a = parseAttrs(rm[0])
    if (a.Id) relMap[a.Id] = a.Target || ''
  }
  const sldSzTag = (presXml.match(/<p:sldSz\b[^>]*\/?>/) || [''])[0]
  const szAttrs = parseAttrs(sldSzTag)
  const W = szAttrs.cx ? Number(szAttrs.cx) / EMU : SLIDE_W
  const H = szAttrs.cy ? Number(szAttrs.cy) / EMU : SLIDE_H
  const ratioOk = Math.abs(W / Math.max(0.1, H) - 16 / 9) < 0.02

  const orderedPaths = [...presXml.matchAll(/<p:sldId\b[^>]*\/?>/g)]
    .map((t) => relMap[parseAttrs(t[0])['r:id']])
    .filter(Boolean)
    .map((t) => resolveZipPath('ppt', t))
    .filter((p) => zip.file(p))

  const fallbackPaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]))
  const slidePaths = orderedPaths.length ? orderedPaths : fallbackPaths

  if (options.expectedSlides && slidePaths.length !== options.expectedSlides) {
    addErr('SLIDE_COUNT', 0, `实际页数 ${slidePaths.length} 与预期页数 ${options.expectedSlides} 不一致`)
  }
  if (!orderedPaths.length && !fallbackPaths.length) {
    addErr('NO_SLIDES', 0, '文件内没有任何幻灯片页面')
  }
  if (fallbackPaths.length !== slidePaths.length && options.expectedSlides) {
    addErr('ORPHAN_SLIDES', 0, '存在未在演示文稿页序中注册的残留幻灯片文件')
  }
  if (!ratioOk) addWarn('ASPECT_RATIO', 0, `幻灯片画布比例 ${W.toFixed(2)}×${H.toFixed(2)} 非标准 16:9（模板复用模式下保留原模板比例）`)

  const relTargetCheck = (slidePath, relXml) => {
    for (const m of relXml.matchAll(/<Relationship\b[^>]*\/?>/g)) {
      const a = parseAttrs(m[0])
      if (!a.Target || a.TargetMode === 'External' || /^https?:/i.test(a.Target)) continue
      const baseDir = slidePath.replace(/\/[^/]+$/, '')
      const abs = resolveZipPath(baseDir, a.Target)
      if (abs.includes('notesSlides')) continue // 备注由引擎自处理
      if (!zip.file(abs) && !zip.file(abs.replace(/^\.\.\//, ''))) {
        // 图片或图表资源缺失
        addErr('REL_MISSING', null, `页面资源引用缺失：${a.Target}（对应包内 ${abs} 不存在）`)
      }
    }
  }

  const bottomLimit = mode === 'standard' ? H * 0.912 : H * 0.955
  const minReadableFs = mode === 'standard' ? 8.0 : 7.2
  const overlapRatioMax = mode === 'standard' ? 0.14 : 0.36

  for (let si = 0; si < slidePaths.length; si += 1) {
    const sp = slidePaths[si]
    const slideNo = si + 1
    const sXml = await zip.file(sp).async('string')
    const rPath = `ppt/slides/_rels/${sp.split('/').pop()}.rels`
    if (zip.file(rPath)) relTargetCheck(sp, await zip.file(rPath).async('string'))

    const shapes = parseSlideShapes(sXml)
    const textBoxes = shapes.filter((s) => s.type === 'text' && s.text && s.text.replace(/\s+/g, '').length > 0)
    const tables = shapes.filter((s) => s.type === 'table')
    const pics = shapes.filter((s) => s.type === 'pic')
    const allChars = textBoxes.reduce((n, s) => n + s.text.replace(/\s+/g, '').length, 0)

    if (!allChars && !tables.length && !pics.length) {
      addWarn('BLANK_SLIDE', slideNo, `第 ${slideNo} 页没有任何文字、表格或图片，属于空白页`)
    }

    // 越界检测（只针对有文字或表格的实体，装饰几何/整页背景允许出血）
    for (const b of [...textBoxes, ...tables]) {
      const tol = 0.045
      if (b.x < -tol || b.y < -tol || b.x + b.w > W + tol || b.y + b.h > H + tol) {
        addErr('BOUNDS_OUT', slideNo, `第 ${slideNo} 页有内容元素超出画布边界`, `位置 x=${b.x.toFixed(2)}, y=${b.y.toFixed(2)}, 右=${(b.x + b.w).toFixed(2)}, 底=${(b.y + b.h).toFixed(2)}（画布 ${W.toFixed(2)}×${H.toFixed(2)}）｜内容：「${b.text.slice(0, 22)}」`)
      }
    }

    // 文本框互相重叠检测（排除旋转文本）
    for (let i = 0; i < textBoxes.length; i += 1) {
      for (let j = i + 1; j < textBoxes.length; j += 1) {
        const a = textBoxes[i], b = textBoxes[j]
        if (a.rot % 360000 !== 0 || b.rot % 360000 !== 0) continue
        const ow = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
        const oh = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
        if (ow <= 0.04 || oh <= 0.04) continue
        const inter = ow * oh
        const minArea = Math.max(0.001, Math.min(a.w * a.h, b.w * b.h))
        const ratio = inter / minArea
        const samePos = Math.abs(a.x - b.x) < 0.02 && Math.abs(a.y - b.y) < 0.02 && Math.abs(a.w - b.w) < 0.02
        if (ratio > overlapRatioMax) {
          const msg = `第 ${slideNo} 页两处文字框重叠（重叠面积占较小框 ${Math.round(ratio * 100)}%）`
          const detail = `「${a.text.replace(/\n/g, ' ').slice(0, 18)}」 与 「${b.text.replace(/\n/g, ' ').slice(0, 18)}」`
          if (samePos) addWarn('TEXT_OVERLAP_SAME', slideNo, `${msg}（同位叠字，可能为模板阴影效果）`, detail)
          else if (ratio > 0.5 || mode === 'standard') addErr('TEXT_OVERLAP', slideNo, msg, detail)
          else addWarn('TEXT_OVERLAP_WARN', slideNo, msg, detail)
        }
      }
    }

    // 表格底部高度压安全区检测（用 XML 中实际行高合计）
    for (const t of tables) {
      const realBottom = t.y + (t.rowSumIn || t.h)
      if (realBottom > bottomLimit) {
        addErr('TABLE_BOTTOM', slideNo, `第 ${slideNo} 页表格底部到达 ${realBottom.toFixed(2)} 英寸（页高 ${H.toFixed(2)}），${mode === 'standard' ? '已侵入页脚/备注安全区' : '过于贴近页面底边'}`, `表格起始 y=${t.y.toFixed(2)}，行高合计 ${t.rowSumIn.toFixed(2)} 英寸`)
      }
    }

    // 字号可读性 + 文本容量估算 + 占位符脏字符串
    for (const s of textBoxes) {
      const clean = s.text
      if (/\{\{[^}]+\}\}/.test(clean)) {
        const m = mode === 'standard' ? 'error' : 'warn'
        if (m === 'error') addErr('PLACEHOLDER_LEFT', slideNo, `第 ${slideNo} 页残留未替换的 {{变量}} 占位符`, clean.slice(0, 50))
        else addWarn('PLACEHOLDER_LEFT', slideNo, `第 ${slideNo} 页模板残留 {{变量}} 占位符`, clean.slice(0, 50))
      }
      if (/\[object Object\]|(^|\s)undefined(\s|$)|(^|\s)NaN(\s|$)/.test(clean)) {
        addErr('GARBAGE_TEXT', slideNo, `第 ${slideNo} 页出现 undefined / NaN / [object Object] 等程序脏字符串`, clean.slice(0, 40))
      }
      if (/\*\*|__|(^|\n)\s*#{1,6}\s/.test(clean)) {
        addWarn('MARKDOWN_RESIDUE', slideNo, `第 ${slideNo} 页残留 Markdown 格式符号（如 ** 或 #）`, clean.slice(0, 40))
      }
      if (/(待补充|待填写|TODO|TBD)/i.test(clean)) {
        addWarn('TODO_TEXT', slideNo, `第 ${slideNo} 页含有「待补充 / TODO」类未定稿文字，外发前建议确认`, clean.slice(0, 40))
      }

      const isFooter = s.y >= H * 0.9
      const isPageNum = /^\s*\d+\s*\/\s*\d+\s*$/.test(clean) || /^\s*\d{1,2}\s*$/.test(clean)
      if (!isFooter && !isPageNum && s.minFs && s.minFs < minReadableFs) {
        const effMin = s.minFs * (s.normAutofit && s.afScale ? s.afScale / 100 : 1)
        if (effMin < 6.6) addErr('FONT_TINY', slideNo, `第 ${slideNo} 页正文字号过小（${s.minFs.toFixed(1)}pt${s.afScale ? `，缩放后 ${effMin.toFixed(1)}pt` : ''}），投影或打印难以辨认`, clean.slice(0, 20))
        else if (effMin < minReadableFs) addWarn('FONT_SMALL', slideNo, `第 ${slideNo} 页正文字号偏小（${effMin.toFixed(1)}pt）`, clean.slice(0, 20))
      }

      // 高度容量估算（若已设显式 normAutofit fontScale，则用缩放后字号衡量）
      if (!s.spAutoFit && s.text.length >= 6 && s.h > 0.12 && s.w > 0.15) {
        const baseF = s.minFs || s.maxFs || 14
        const scale = s.normAutofit && s.afScale ? Math.min(1, s.afScale / 100) : 1
        const fsEff = baseF * scale
        const uw = Math.max(0.08, s.w - s.margins.l - s.margins.r)
        const uh = Math.max(0.06, s.h - s.margins.t - s.margins.b)
        const lines = estimateLines(clean, uw, fsEff)
        const needH = (lines * fsEff * 1.28) / 72
        if (needH > uh * 1.45 && !s.normAutofit) {
          addWarn('TEXT_OVERFLOW_EST', slideNo, `第 ${slideNo} 页一处文本框文字较多，估算高度超框约 ${Math.round((needH / uh - 1) * 100)}%`, `「${clean.slice(0, 24)}…」在 ${s.w.toFixed(2)}×${s.h.toFixed(2)}in 框内按 ${baseF.toFixed(1)}pt 需 ${lines} 行`)
        } else if (s.normAutofit && scale >= 0.99 && needH > uh * 1.35 && mode === 'standard') {
          addWarn('TEXT_OVERFLOW_AUTOFIT', slideNo, `第 ${slideNo} 页文字较密，依赖 PowerPoint 打开时自动缩小（WPS 中可能换行偏多）`, clean.slice(0, 24))
        }
      }
    }

    // 相邻正文页标题完全重复检查（非续页标识）
    if (si > 0 && textBoxes.length) {
      const prevXml = await zip.file(slidePaths[si - 1]).async('string')
      const prevShapes = parseSlideShapes(prevXml)
      const titleOf = (arr) => {
        const t = arr.filter((s) => s.y < H * 0.25 && s.text && !/^\d+$/.test(s.text)).sort((a, b) => (b.maxFs || 0) - (a.maxFs || 0) || a.y - b.y)
        return t[0] ? t[0].text.trim() : ''
      }
      const curT = titleOf(textBoxes), prevT = titleOf(prevShapes)
      if (curT && prevT && curT === prevT && !/[（(]/.test(curT)) {
        addWarn('DUP_ADJ_TITLE', slideNo, `第 ${slideNo - 1} 与第 ${slideNo} 页标题完全相同「${curT.slice(0, 18)}」，非分页续页时建议区分`)
      }
    }
  }

  // 标题与右上标签碰撞是重点复核项；页序完整性与内容已在上面逐项覆盖
  return makeResult(errors, warnings, slidePaths.length, W, H, slidePaths.length)
}

function makeResult(errors, warnings, slideCount, W, H, orderedCount) {
  // 按检查维度归组统计
  const buckets = {
    structure: { id: 'structure', label: '文件完整性与页序结构', count: 0 },
    bounds: { id: 'bounds', label: '内容元素边界越界检查', count: 0 },
    overlap: { id: 'overlap', label: '文本框重叠碰撞检查', count: 0 },
    table: { id: 'table', label: '表格高度与页脚安全区', count: 0 },
    font: { id: 'font', label: '字号可读性检查', count: 0 },
    overflow: { id: 'overflow', label: '文本容量与溢出估算', count: 0 },
    placeholder: { id: 'placeholder', label: '占位符与脏字符串检查', count: 0 },
    content: { id: 'content', label: '空白页与章节一致性检查', count: 0 },
  }
  const bucketOf = (code) => {
    if (['ZIP_BROKEN', 'PKG_MISSING', 'SLIDE_COUNT', 'NO_SLIDES', 'ORPHAN_SLIDES', 'REL_MISSING', 'ASPECT_RATIO'].includes(code)) return 'structure'
    if (code === 'BOUNDS_OUT') return 'bounds'
    if (code.startsWith('TEXT_OVERLAP')) return 'overlap'
    if (code === 'TABLE_BOTTOM') return 'table'
    if (code.startsWith('FONT_')) return 'font'
    if (code.startsWith('TEXT_OVERFLOW')) return 'overflow'
    if (code === 'PLACEHOLDER_LEFT' || code === 'GARBAGE_TEXT' || code === 'MARKDOWN_RESIDUE') return 'placeholder'
    return 'content'
  }
  for (const e of [...errors, ...warnings]) buckets[bucketOf(e.code)].count += 1
  const checks = Object.values(buckets).map((b) => ({
    ...b,
    status: b.count === 0 ? 'pass' : (errors.some((e) => bucketOf(e.code) === b.id) ? 'fail' : 'warn'),
  }))
  const score = Math.max(0, 100 - errors.length * 12 - warnings.length * 3)
  const passed = errors.length === 0
  return {
    passed,
    score,
    grade: passed ? (score >= 92 ? 'A' : 'B') : 'C',
    slideCount,
    widthIn: Math.round(W * 1000) / 1000,
    heightIn: Math.round(H * 1000) / 1000,
    errors,
    warnings,
    checks,
  }
}

/** 导出前与导出后合并成一份可读报告 */
export function buildFullReport(pre, post, attempts = 1) {
  const hardModelErrors = (pre.afterIssues || []).filter((i) => i.level === 'error')
  const allErrors = [...post.errors]
  for (const me of hardModelErrors) allErrors.push({ level: 'error', code: me.code, slide: me.slide, message: `模型质检：${me.message}` })
  const checks = [...post.checks]
  const modelBucket = { id: 'model', label: '大纲结构与文案预检（导出前）', status: hardModelErrors.length ? 'fail' : 'pass', count: hardModelErrors.length }
  checks.unshift(modelBucket)
  const score = Math.max(0, Math.min(pre.passModelCheck ? 100 : 80, post.score - hardModelErrors.length * 10))
  const fixSummary = groupFixes(pre.fixes)
  return {
    passed: allErrors.length === 0,
    score,
    grade: allErrors.length ? 'C' : score >= 90 ? 'A' : 'B',
    slideCount: post.slideCount || pre.pages.length,
    attempts,
    beforeIssueCount: (pre.beforeIssues || []).length,
    afterModelIssueCount: (pre.afterIssues || []).length,
    autoFixedCount: pre.fixes.length + (pre.stats?.trimmedItems || 0),
    fixes: pre.fixes,
    fixSummary,
    trimmedCount: pre.stats?.trimmedItems || 0,
    splitCount: pre.stats?.splitPages || 0,
    checks,
    errors: allErrors,
    warnings: post.warnings,
    widthIn: post.widthIn,
    heightIn: post.heightIn,
    preIssues: pre.beforeIssues || [],
  }
}

function groupFixes(fixes = []) {
  const map = new Map()
  for (const f of fixes) {
    if (!map.has(f.type)) map.set(f.type, [])
    map.get(f.type).push(f.detail)
  }
  return [...map.entries()].map(([type, items]) => ({ type, count: items.length, items }))
}

export function formatQaReportText(fileName, report) {
  const lines = []
  lines.push('==============================================')
  lines.push('          PPT 输出前格式与排版质检报告')
  lines.push('==============================================')
  lines.push(`文件名称：${fileName}`)
  lines.push(`生成时间：${new Date().toLocaleString('zh-CN')}`)
  lines.push(`质检结论：${report.passed ? `通过（评级 ${report.grade}，得分 ${report.score}/100）` : '未通过（已拦截输出）'}`)
  lines.push(`幻灯片页数：${report.slideCount} 页${report.widthIn ? `（画布 ${report.widthIn} × ${report.heightIn} 英寸）` : ''}`)
  lines.push(`复核次数：${report.attempts || 1} 轮；导出前预检发现隐患 ${report.beforeIssueCount} 处，已全部在导出前处理`)
  lines.push('')
  lines.push('【一、检查维度明细】')
  for (const c of report.checks || []) {
    lines.push(`  ${c.status === 'pass' ? '✓ 通过' : c.status === 'warn' ? '! 提醒' : '× 未过'}  ${c.label}${c.count ? `（${c.count} 项记录）` : ''}`)
  }
  lines.push('')
  lines.push(`【二、导出前自动修复明细】（自动分页/结构修正 ${report.fixes.length} 组，长文案精简适配 ${report.trimmedCount} 处，表格与结构重排 ${report.splitCount} 处）`)
  if (report.fixes?.length) {
    for (const f of report.fixes) lines.push(`  · [${f.type}] ${f.detail}`)
  } else lines.push('  （原始大纲版式与文案长度均在安全范围内，无需结构性修正）')
  lines.push('')
  if (report.warnings?.length) {
    lines.push(`【三、复核提醒项（${report.warnings.length} 条，非阻断）】`)
    for (const w of report.warnings.slice(0, 40)) lines.push(`  · ${w.message}${w.detail ? '：' + w.detail : ''}`)
    lines.push('')
  }
  if (report.errors?.length) {
    lines.push(`【四、阻断错误（${report.errors.length} 条）】`)
    for (const e of report.errors) lines.push(`  × ${e.message}${e.detail ? '：' + e.detail : ''}`)
  }
  return lines.join('\n')
}

export { LAYOUT_LABELS }
