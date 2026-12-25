// PPT 模板完整复用引擎
// 与 pptxgenjs「从零重画」不同：直接以用户上传的 .pptx 为骨架，
// 保留全部页面、形状、图片、母版、主题、背景与版式，只替换文字槽位。
// 浏览器与 Node 均可运行；全程不把媒体解码为 base64，适合大文件。

import JSZip from 'jszip'
import { classifyPageRole } from './ppt-blueprint.js'

const ROLE_GROUPS = {
  cover: 'frame', toc: 'frame', section: 'frame', closing: 'frame',
  background: 'need', pain: 'need', goal: 'need',
  overview: 'solution', product: 'solution', compare: 'solution',
  data: 'evidence', cases: 'evidence',
  plan: 'delivery', service: 'delivery',
  other: 'other',
}

const FRAME_ROLES = new Set(['cover', 'toc', 'section', 'closing'])
const roleScore = (a, b) => {
  if (a === b) return 5
  // 正文内容不应填进封面/目录/章节过渡/结尾这类结构页，避免把多要点塞进只有两三行字的版式
  if (FRAME_ROLES.has(a) !== FRAME_ROLES.has(b)) return -8
  if (FRAME_ROLES.has(a) && FRAME_ROLES.has(b)) return 0
  return ROLE_GROUPS[a] === ROLE_GROUPS[b] ? 2 : 0
}

/** 从单页 slide XML 提取用于角色判定的轻量摘要（不读媒体） */
function slideSummaryFromXml(xml = '') {
  const slots = parseTextSlots(xml)
  const titleSlot = slots.find((s) => s.isTitlePh && !s.isNumber) || slots.find((s) => s.sz >= 20 && !s.isNumber)
  const texts = slots.filter((s) => s.text && s.text.trim().length > 1).map((s) => s.text.trim())
  return {
    title: titleSlot ? titleSlot.text.trim() : (texts[0] || ''),
    paragraphs: texts.slice(0, 12).map((text) => ({ text })),
    tables: (xml.match(/<a:tbl>/g) || []).length,
    charts: 0,
    images: (xml.match(/<p:pic>/g) || []).length,
  }
}

/** 推断生成页的写作角色（可由 blueprint 显式标注） */
export function inferPageRole(page = {}, index = 0, total = 1) {
  if (page.blueprintRole) return page.blueprintRole
  switch (page.layout) {
    case 'cover': return 'cover'
    case 'toc': return 'toc'
    case 'section': return 'section'
    case 'closing': return 'closing'
    case 'timeline': return 'plan'
    case 'compare': return 'compare'
    case 'stats': return /公司实力|企业实力|案例|资质/.test(page.title || '') ? 'cases' : 'data'
    case 'table': return 'data'
    case 'map': return 'overview'
    case 'gallery': case 'imageText': case 'imageLeft': return 'product'
    default:
      return classifyPageRole({
        title: page.title || '',
        paragraphs: [...(page.items || []), ...(page.steps || [])].map((x) => ({ text: `${x?.title || ''} ${x?.desc || ''}` })),
      }, index, total)
  }
}

/** 保序角色对齐：给每个生成页分配一个模板页索引，保证论证先后不被打乱 */
export function alignPagesToTemplate(templateRoles = [], pages = []) {
  const m = templateRoles.length
  const n = pages.length
  if (!m || !n) return []
  const roles = pages.map((p, i) => inferPageRole(p, i, n))
  const order = new Array(n).fill(-1)
  const fixed = new Map()
  if (roles[0] === 'cover') {
    const c = templateRoles.indexOf('cover')
    if (c >= 0) fixed.set(0, c)
  }
  if (roles[n - 1] === 'closing') {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (templateRoles[j] === 'closing') { fixed.set(n - 1, j); break }
    }
  }
  // 对未固定的连续区间做单调 DP：只允许跳过模板页，不允许打乱生成页顺序
  let segStart = 0
  while (segStart < n) {
    if (fixed.has(segStart)) { order[segStart] = fixed.get(segStart); segStart += 1; continue }
    let segEnd = segStart
    while (segEnd < n && !fixed.has(segEnd)) segEnd += 1
    const lo = segStart === 0 ? 0 : order[segStart - 1] + 1
    const hi = segEnd === n ? m : fixed.get(segEnd)
    const len = segEnd - segStart
    if (hi - lo < len) {
      // 模板可用页不足：按序取满，后续由调用方克隆原型页补足
      for (let i = 0; i < len; i += 1) order[segStart + i] = Math.min(lo + i, m - 1)
      segStart = segEnd
      continue
    }
    const dp = Array.from({ length: len + 1 }, () => new Array(hi + 1).fill(-1e9))
    const back = Array.from({ length: len + 1 }, () => new Array(hi + 1).fill(''))
    for (let j = lo; j <= hi; j += 1) dp[0][j] = 0
    for (let i = 1; i <= len; i += 1) {
      const r = roles[segStart + i - 1]
      for (let j = lo + i; j <= hi - (len - i); j += 1) {
        const skip = dp[i][j - 1]
        const take = dp[i - 1][j - 1] + roleScore(r, templateRoles[j - 1])
        if (take >= skip) { dp[i][j] = take; back[i][j] = 'take' }
        else { dp[i][j] = skip; back[i][j] = 'skip' }
      }
    }
    let bestJ = hi
    let bestVal = -1e9
    for (let j = lo + len - 1; j <= hi; j += 1) {
      if (dp[len][j] > bestVal) { bestVal = dp[len][j]; bestJ = j }
    }
    let j = bestJ
    for (let i = len; i >= 1;) {
      if (back[i][j] === 'take') { order[segStart + i - 1] = j - 1; i -= 1; j -= 1 }
      else if (back[i][j] === 'skip') j -= 1
      else { order[segStart + i - 1] = Math.max(lo, j - 1); i -= 1; j -= 1 }
    }
    segStart = segEnd
  }
  // 兜底：保证单调且合法
  let last = 0
  for (let i = 0; i < n; i += 1) {
    if (order[i] < 0 || order[i] < last) order[i] = last
    last = Math.min(order[i], m - 1)
  }
  return order
}

const decodeXml = (s) =>
  String(s || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')

const escapeXml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')

function toBuffer(input) {
  if (input instanceof ArrayBuffer) return input
  if (ArrayBuffer.isView(input)) return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength)
  if (input && typeof input.arrayBuffer === 'function') return input.arrayBuffer()
  throw new Error('无法读取模板文件')
}

function parseRels(xml) {
  const map = {}
  for (const m of String(xml || '').matchAll(/<Relationship\s+([^>]*?)\/?>/g)) {
    const seg = m[1]
    const id = (seg.match(/Id="([^"]+)"/) || [])[1]
    const type = (seg.match(/Type="([^"]+)"/) || [])[1] || ''
    const target = (seg.match(/Target="([^"]+)"/) || [])[1]
    if (id && target) map[id] = { target: decodeXml(target), type }
  }
  return map
}

function resolveTarget(baseDir, target) {
  if (!target) return ''
  if (/^(https?:|data:)/i.test(target)) return ''
  if (target.startsWith('/')) return target.slice(1)
  const out = []
  for (const p of `${baseDir}/${target}`.split('/')) {
    if (!p || p === '.') continue
    if (p === '..') out.pop()
    else out.push(p)
  }
  return out.join('/')
}

const SLIDE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide'
const NOTES_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide'

/** 按 presentation.xml 的页序返回 slide 路径（兼容按文件名排序的兜底） */
async function orderedSlidePaths(zip) {
  const pres = zip.file('ppt/presentation.xml')
  const presXml = pres ? await pres.async('string') : ''
  const relFile = zip.file('ppt/_rels/presentation.xml.rels')
  const rels = parseRels(relFile ? await relFile.async('string') : '')
  const ordered = [...presXml.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)]
    .map((m) => rels[m[1]]?.target)
    .map((t) => resolveTarget('ppt', t))
    .filter((p) => p && zip.file(p))
  if (ordered.length) return ordered
  return Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
    .sort((a, b) => Number((a.match(/slide(\d+)\.xml$/) || [])[1] || 0) - Number((b.match(/slide(\d+)\.xml$/) || [])[1] || 0))
}

/** 解析一个 slide 中的文字槽位；保留每个 <a:t> 的位置以便原位替换 */
function parseTextSlots(xml = '') {
  const slots = []
  // 逐个 <p:sp> 处理（sp 不嵌套），记录形状位置与其中所有 a:t
  for (const sm of String(xml).matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)) {
    const sp = sm[0]
    const body = (sp.match(/<p:txBody>[\s\S]*?<\/p:txBody>/) || [''])[0]
    if (!body) continue
    const bodyIndex = sp.indexOf(body)
    const off = sp.match(/<a:off x="(-?\d+)" y="(-?\d+)"/)
    const x = off ? Number(off[1]) : 0
    const y = off ? Number(off[2]) : 0
    const ph = (sp.match(/<p:ph\b([^>]*)\/?>/) || [])[1] || ''
    const isTitlePh = /type="(?:title|ctrTitle)"/.test(ph)
    for (const tm of body.matchAll(/(<a:t(?:\s[^>]*)?>)([\s\S]*?)(<\/a:t>)/g)) {
      const text = decodeXml(tm[2])
      // 字号：取所属 <a:rPr sz="...">，用于判定标题
      const before = body.slice(0, tm.index)
      const rpr = [...before.matchAll(/<a:rPr([^>]*)\/?>/g)].pop()
      const szM = rpr && rpr[1].match(/sz="(\d+)"/)
      const sz = szM ? Number(szM[1]) / 100 : 0
      slots.push({
        index: slots.length,
        open: tm[1],
        close: tm[3],
        text,
        x,
        y,
        sz,
        isTitlePh,
        isNumber: /^\s*[\d./\s\-—–]{1,12}\s*$/.test(text),
        span: [sm.index + bodyIndex + tm.index, sm.index + bodyIndex + tm.index + tm[0].length],
      })
    }
  }
  // 表格单元格文字（a:tbl 里的 a:t），同样作为可替换槽位
  for (const tm of String(xml).matchAll(/(<a:t(?:\s[^>]*)?>)([\s\S]*?)(<\/a:t>)/g)) {
    if (slots.some((s) => s.span[0] === tm.index)) continue
    slots.push({
      index: slots.length,
      open: tm[1],
      close: tm[3],
      text: decodeXml(tm[2]),
      x: 0,
      y: 0,
      sz: 0,
      isTitlePh: false,
      isNumber: /^\s*[\d./\s\-—–]{1,12}\s*$/.test(decodeXml(tm[2])),
      span: [tm.index, tm.index + tm[0].length],
    })
  }
  slots.sort((a, b) => a.span[0] - b.span[0])
  slots.forEach((s, i) => { s.index = i })
  return slots
}

/** 把一页生成内容摊平成文本片段，用于填充正文槽 */
function pageFragments(page = {}, vars = {}) {
  const out = []
  const push = (v) => {
    const s = String(v ?? '').replace(/\s+/g, ' ').trim()
    if (s) out.push(s)
  }
  if (page.layout === 'cover') {
    push(vars.clientName || '')
    push(page.title || vars.projectName || '')
    push(page.tag || page.lead || page.subtitle || vars.tagline || '')
    for (const h of page.highlights || []) {
      if (h?.value) push(h.value)
      if (h?.label) push(`${h.value || ''} ${h.label}`.trim())
    }
    for (const m of page.meta || []) push(m)
    push(vars.date || '')
    return out
  }
  if (page.layout === 'closing') {
    push(page.title || vars.projectName || '')
    push(page.lead || '')
    for (const m of page.meta || []) push(m)
    push(vars.company || '')
    return out
  }
  push(page.lead || '')
  for (const it of page.items || []) {
    push(it?.title || '')
    push(it?.desc || '')
  }
  for (const st of page.steps || []) {
    push(st?.title || '')
    push(st?.desc || '')
  }
  if (page.left) { push(page.left.title || ''); push(page.left.desc || '') }
  if (page.right) { push(page.right.title || ''); push(page.right.desc || '') }
  for (const h of page.headers || []) push(h)
  for (const row of page.rows || []) for (const cell of row || []) push(cell)
  if (page.note) push(page.note)
  return out
}

/** 用槽位原文与新片段做分配：标题槽吃标题，其余按序；片段不足时保留模板原文 */
function assignTexts(slots, page, vars) {
  const frags = pageFragments(page, vars)
  const titleText = String(page.title || vars.projectName || '').replace(/\s+/g, ' ').trim()
  const titleSlot = slots.find((s) => s.isTitlePh && !s.isNumber) || slots.find((s) => s.sz >= 20 && !s.isNumber) || null
  const assigned = new Map()
  if (titleSlot) assigned.set(titleSlot.index, titleText)
  const bodySlots = slots.filter((s) => s !== titleSlot && !s.isNumber && s.text.trim().length >= 2)
  // 封面/结尾属于项目信息页：模板里的旧项目名、旧日期必须被覆盖，不能残留
  const isIdentityPage = page.layout === 'cover' || page.layout === 'closing'
  const fillers = isIdentityPage
    ? [vars.clientName || '', vars.projectName || '', vars.tagline || '', vars.company || '', vars.date || '', page.lead || '', (vars.highlights || []).join(' · ')]
    : []
  let fi = 0
  for (const s of bodySlots) {
    let value = null
    if (fi < frags.length) {
      value = frags[fi]
      fi += 1
    } else if (isIdentityPage) {
      // 用生成信息补齐，优先于模板原文
      const filler = fillers.find((v) => v && v !== titleText && v !== assigned.get(titleSlot?.index))
      if (filler) {
        value = filler
        fillers.splice(fillers.indexOf(filler), 1)
      }
    }
    if (value != null) assigned.set(s.index, value)
    // 非身份页片段用尽时保留模板原文字，避免把规划性文字清空
  }
  // 片段多于槽位：多余的并入最后一个正文槽（用分隔空格，避免破坏 XML 结构）
  if (fi < frags.length && bodySlots.length) {
    const last = bodySlots[bodySlots.length - 1]
    assigned.set(last.index, `${assigned.get(last.index) || ''} ${frags.slice(fi).join(' ')}`.trim())
  }
  return assigned
}

/** 在 slide XML 中替换文字，保持 <a:rPr> 等样式不变 */
function replaceTexts(xml, slots, assigned) {
  if (!assigned.size) return xml
  // 从后往前替换，避免下标偏移
  const ordered = [...slots].sort((a, b) => b.span[0] - a.span[0])
  let out = xml
  for (const s of ordered) {
    if (!assigned.has(s.index)) continue
    const val = assigned.get(s.index)
    const full = `${s.open}${s.text}${s.close}`
    const replacement = `${s.open}${escapeXml(val)}${s.close}`
    out = out.slice(0, s.span[0]) + replacement + out.slice(s.span[1])
  }
  return out
}

/** 克隆一页 slide（复制 XML 与 rels，不复制媒体本身），返回新文件路径 */
async function cloneSlideZip(zip, srcPath, newNo) {
  const src = zip.file(srcPath)
  if (!src) return null
  const xml = await src.async('string')
  const newPath = `ppt/slides/slide${newNo}.xml`
  zip.file(newPath, xml)
  const relsPath = `ppt/slides/_rels/${srcPath.split('/').pop()}.rels`
  const relFile = zip.file(relsPath)
  if (relFile) {
    const relsXml = await relFile.async('string')
    zip.file(`ppt/slides/_rels/slide${newNo}.xml.rels`, relsXml)
  }
  return newPath
}

/** 在 OOXML 中注册新增 slide（presentation.xml / rels / Content_Types） */
async function registerSlide(zip, newPath) {
  let presXml = await zip.file('ppt/presentation.xml').async('string')
  const relsPath = 'ppt/_rels/presentation.xml.rels'
  let relsXml = zip.file(relsPath) ? await zip.file(relsPath).async('string') : ''
  let ctXml = zip.file('[Content_Types].xml') ? await zip.file('[Content_Types].xml').async('string') : ''

  const relIds = [...relsXml.matchAll(/Id="(rId\d+)"/g)].map((m) => Number(m[1].slice(3)))
  const newRid = `rId${Math.max(0, ...relIds) + 1}`
  const sldIds = [...presXml.matchAll(/<p:sldId\b[^>]*\bid="(\d+)"/g)].map((m) => Number(m[1]))
  const newSldId = Math.max(256, ...sldIds) + 1

  if (relsXml) {
    relsXml = relsXml.replace(/<\/Relationships>/, `<Relationship Id="${newRid}" Type="${SLIDE_REL}" Target="slides/${newPath.split('/').pop()}"/></Relationships>`)
    zip.file(relsPath, relsXml)
  }
  presXml = presXml.replace(/<\/p:sldIdLst>/, `<p:sldId id="${newSldId}" r:id="${newRid}"/></p:sldIdLst>`)
  zip.file('ppt/presentation.xml', presXml)
  if (ctXml && !ctXml.includes(`PartName="/${newPath}"`)) {
    ctXml = ctXml.replace(/<\/Types>/, `<Override PartName="/${newPath}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`)
    zip.file('[Content_Types].xml', ctXml)
  }
}

/** 从 presentation.xml 的 sldIdLst 中移除多余的 slide 引用 */
async function unregisterSlides(zip, removePaths) {
  if (!removePaths.length) return
  const relsPath = 'ppt/_rels/presentation.xml.rels'
  let relsXml = zip.file(relsPath) ? await zip.file(relsPath).async('string') : ''
  const removeNames = new Set(removePaths.map((p) => p.split('/').pop()))
  const ridToRemove = new Set()
  for (const m of relsXml.matchAll(/<Relationship\s+([^>]*?)\/?>/g)) {
    const seg = m[1]
    const target = (seg.match(/Target="([^"]+)"/) || [])[1] || ''
    if ([...removeNames].some((n) => target.endsWith(n))) {
      const id = (seg.match(/Id="([^"]+)"/) || [])[1]
      if (id) ridToRemove.add(id)
    }
  }
  let presXml = await zip.file('ppt/presentation.xml').async('string')
  for (const rid of ridToRemove) {
    presXml = presXml.replace(new RegExp(`<p:sldId\\b[^>]*\\br:id="${rid}"[^>]*\\/?>`, 'g'), '')
    relsXml = relsXml.replace(new RegExp(`<Relationship\\s+[^>]*Id="${rid}"[^>]*\\/?>`, 'g'), '')
  }
  zip.file('ppt/presentation.xml', presXml)
  zip.file(relsPath, relsXml)
  const ctPath = '[Content_Types].xml'
  let ctXml = zip.file(ctPath) ? await zip.file(ctPath).async('string') : ''
  for (const p of removePaths) {
    ctXml = ctXml.replace(new RegExp(`<Override\\s+PartName="/${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*\\/?>`, 'g'), '')
    zip.remove(p)
    const rels = `ppt/slides/_rels/${p.split('/').pop()}.rels`
    if (zip.file(rels)) zip.remove(rels)
  }
  if (ctXml) zip.file(ctPath, ctXml)
}

/** 写入/更新每页演讲备注 */
async function writeNotes(zip, slidePath, noteText, noteIndex) {
  const relsPath = `ppt/slides/_rels/${slidePath.split('/').pop()}.rels`
  let relsXml = zip.file(relsPath) ? await zip.file(relsPath).async('string') : ''
  let target = ''
  for (const m of relsXml.matchAll(/<Relationship\s+([^>]*?)\/?>/g)) {
    const seg = m[1]
    if (/notesSlide/.test(seg)) {
      target = (seg.match(/Target="([^"]+)"/) || [])[1] || ''
      break
    }
  }
  let notesPath = target ? resolveTarget('ppt/slides', target) : ''
  const noteXmlTemplate = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr><p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes Placeholder"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr/><a:r><a:rPr lang="zh-CN"/><a:t>__NOTE__</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`
  if (!notesPath) {
    notesPath = `ppt/notesSlides/notesSlide${noteIndex + 1}.xml`
    zip.file(notesPath, noteXmlTemplate.replace('__NOTE__', escapeXml(noteText)))
    const newRid = `rId${Date.now() % 100000}`
    relsXml = relsXml.replace(/<\/Relationships>/, `<Relationship Id="${newRid}" Type="${NOTES_REL}" Target="../notesSlides/${notesPath.split('/').pop()}"/></Relationships>`)
    zip.file(relsPath, relsXml)
    let ctXml = zip.file('[Content_Types].xml') ? await zip.file('[Content_Types].xml').async('string') : ''
    if (ctXml && !ctXml.includes(`PartName="/${notesPath}"`)) {
      ctXml = ctXml.replace(/<\/Types>/, `<Override PartName="/${notesPath}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/></Types>`)
      zip.file('[Content_Types].xml', ctXml)
    }
    return
  }
  const nf = zip.file(notesPath)
  if (nf) {
    let nx = await nf.async('string')
    const tms = [...nx.matchAll(/<a:t>[\s\S]*?<\/a:t>/g)]
    if (tms.length) {
      const first = tms[0]
      nx = nx.slice(0, first.index) + `<a:t>${escapeXml(noteText)}</a:t>` + nx.slice(first.index + first[0].length)
      for (let i = tms.length - 1; i >= 1; i -= 1) {
        const t = tms[i]
        nx = nx.slice(0, t.index) + '<a:t></a:t>' + nx.slice(t.index + t[0].length)
      }
    }
    zip.file(notesPath, nx)
  }
}

/**
 * 以模板为骨架生成新 PPT：保留结构/图片/母版，只替换文字
 * @param {ArrayBuffer|Uint8Array|Blob|File} templateInput 原始模板
 * @param {object[]} pages 生成页数组（deck.pages）
 * @param {object} vars 字段值（projectName/clientName/company/date...）
 * @param {object} opts { onProgress, withNotes }
 */
export async function cloneTemplateToPptx(templateInput, pages = [], vars = {}, opts = {}) {
  const buf = toBuffer(templateInput)
  const zip = await JSZip.loadAsync(buf)
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {}
  const paths = await orderedSlidePaths(zip)
  if (!paths.length) throw new Error('模板中没有可用的幻灯片')

  // 预读模板每页的 XML 与 rels（仅文本，不解码媒体），用于按写作角色对齐
  const sources = []
  for (const p of paths) {
    const f = zip.file(p)
    const relsPath = `ppt/slides/_rels/${p.split('/').pop()}.rels`
    const rf = zip.file(relsPath)
    sources.push({
      path: p,
      xml: f ? await f.async('string') : '',
      rels: rf ? await rf.async('string') : '',
    })
  }
  const bpRoles = opts.blueprint?.pageRoles || []
  const templateRoles = sources.map((s, i) =>
    bpRoles.length === sources.length && bpRoles[i]?.role ? bpRoles[i].role : classifyPageRole(slideSummaryFromXml(s.xml), i, sources.length),
  )
  const total = Math.max(1, pages.length)
  // 若写作思路给出了正文角色序列，优先按该序列标注生成页，使套写逻辑与版式对齐
  const seq = opts.blueprint?.roleSequence || []
  const bodyIdxs = pages.map((p, i) => (['cover', 'toc', 'section', 'closing'].includes(inferPageRole(p, i, total)) ? -1 : i)).filter((i) => i >= 0)
  const annotatedPages = pages.map((p, i) => ({ ...p }))
  if (seq.length === bodyIdxs.length) {
    bodyIdxs.forEach((pageIdx, k) => { annotatedPages[pageIdx].blueprintRole = seq[k] })
  }
  let order = Array.isArray(opts.slideOrder) && opts.slideOrder.length === total
    ? opts.slideOrder.map((v) => Math.max(0, Math.min(sources.length - 1, Number(v) || 0)))
    : opts.alignByRole === false
      ? annotatedPages.map((_, i) => Math.min(i, sources.length - 1))
      : alignPagesToTemplate(templateRoles, annotatedPages)
  if (!order.length) order = annotatedPages.map(() => 0)
  const prototypeIdx = Math.max(0, templateRoles.findIndex((r) => r === 'other' || r === 'background' || r === 'overview'))
  let maxNo = Math.max(0, ...Object.keys(zip.files).map((p) => Number((p.match(/ppt\/slides\/slide(\d+)\.xml$/) || [])[1] || 0)))
  const noteBase = Math.max(0, ...Object.keys(zip.files).map((p) => Number((p.match(/notesSlide(\d+)\.xml$/) || [])[1] || 0)))

  // 按对齐顺序构建输出页：首次使用取原页，重复或不足时克隆原型页并注册到 presentation
  const claimed = new Set()
  const finalPaths = []
  for (let i = 0; i < total; i += 1) {
    const srcIdx = order[i] ?? prototypeIdx
    const src = sources[srcIdx] || sources[prototypeIdx] || sources[0]
    let targetPath = src.path
    let relsXml = src.rels
    if (claimed.has(targetPath)) {
      maxNo += 1
      targetPath = `ppt/slides/slide${maxNo}.xml`
      zip.file(targetPath, src.xml)
      // 复制关系但不沿用备注关系，避免多页共用同一个 notesSlide 文件
      relsXml = relsXml.replace(/<Relationship\s+[^>]*notesSlide[^>]*\/?>/g, '')
      if (relsXml) zip.file(`ppt/slides/_rels/slide${maxNo}.xml.rels`, relsXml)
      await registerSlide(zip, targetPath)
    }
    claimed.add(targetPath)
    const slots = parseTextSlots(src.xml)
    const assigned = assignTexts(slots, pages[i] || {}, vars)
    zip.file(targetPath, replaceTexts(src.xml, slots, assigned))
    if (opts.withNotes !== false && pages[i]?.speakerNotes) {
      try { await writeNotes(zip, targetPath, pages[i].speakerNotes, noteBase + i) } catch { /* 备注写入失败不影响正文 */ }
    }
    finalPaths.push(targetPath)
    onProgress(`已按模板逻辑填充第 ${i + 1}/${total} 页`)
  }
  const removed = paths.filter((p) => !claimed.has(p))
  await unregisterSlides(zip, removed)

  onProgress('正在打包 PPT…')
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 4 } })
  return { blob, slideCount: total, slideOrder: order, templateRoles }
}

/** 供 UI 预览：读取模板每页文字槽位数量，判断复用可行性 */
export async function inspectTemplate(templateInput) {
  const buf = toBuffer(templateInput)
  const zip = await JSZip.loadAsync(buf)
  const paths = await orderedSlidePaths(zip)
  const pages = []
  for (let i = 0; i < Math.min(paths.length, 40); i += 1) {
    const f = zip.file(paths[i])
    if (!f) continue
    const xml = await f.async('string')
    const slots = parseTextSlots(xml)
    const title = slots.find((s) => s.isTitlePh && !s.isNumber) || slots.find((s) => s.sz >= 20 && !s.isNumber)
    pages.push({ no: i + 1, title: title ? title.text.slice(0, 40) : '', slots: slots.length })
  }
  return { slideCount: paths.length, pages }
}

export { parseTextSlots, pageFragments }
