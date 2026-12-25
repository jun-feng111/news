// PPT 资料解析：从上传的 .pptx 中按页提取标题、正文、表格、演讲备注、图表与图片
// 纯 JS 实现（jszip + OOXML 正则），浏览器与 Node 均可运行；只读取内容，不修改文件
// 与 ppttpl.js 的区别：ppttpl 提取「模板风格」，本模块提取「客户资料内容」

import JSZip from 'jszip'

const MAX_SLIDES = 200
const MAX_IMAGES = 12
const MAX_IMAGE_BYTES = 12 * 1024 * 1024 // 单张超过 12MB 的媒体不转 base64，避免大文件内存溢出
const MAX_TEXT_PER_SLIDE = 2400
const MAX_TABLE_ROWS = 300

const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
}

const PLACEHOLDER_RE = /^(单击此处添加[^\n]{0,12}|点击此处添加[^\n]{0,12}|click to (?:add|edit)[^\n]{0,30}|lorem ipsum[^\n]{0,30}|待补充|todo|tbd|\d{1,3}|\d{1,3}\s*\/\s*\d{1,3})$/i

function decodeXml(s = '') {
  return String(s || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
}

function parseRels(xml = '') {
  const map = {}
  for (const m of String(xml).matchAll(/<Relationship\s+([^>]*?)\/?>/g)) {
    const seg = m[1]
    const id = (seg.match(/Id="([^"]*)"/) || [])[1]
    const type = (seg.match(/Type="([^"]*)"/) || [])[1] || ''
    const target = (seg.match(/Target="([^"]*)"/) || [])[1]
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

function cleanText(s = '') {
  return decodeXml(s).replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim()
}

/** 提取形状/单元格内的文字，保留段落层级 */
function shapeParagraphs(xml = '') {
  const out = []
  for (const pm of String(xml).matchAll(/<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/g)) {
    const block = pm[1]
    const lvlM = /<a:pPr[^>]*\blvl="(\d+)"/.exec(block)
    const level = Math.min(Number(lvlM?.[1] || 0), 4)
    let text = ''
    for (const tm of block.matchAll(/<a:t>([\s\S]*?)<\/a:t>|<a:br\s*\/?>/g)) {
      text += tm[0].startsWith('<a:br') ? '\n' : decodeXml(tm[1])
    }
    text = text.replace(/\s+/g, ' ').trim()
    if (!text || PLACEHOLDER_RE.test(text)) continue
    if (out.length && out[out.length - 1].text === text) continue
    out.push({ level, text })
  }
  return out
}

/** 表格单元格专用：保留纯数字等短文本，不套用占位符过滤 */
function cellText(xml = '') {
  let text = ''
  for (const tm of String(xml).matchAll(/<a:t>([\s\S]*?)<\/a:t>|<a:br\s*\/?>/g)) {
    text += tm[0].startsWith('<a:br') ? ' ' : decodeXml(tm[1])
  }
  return text.replace(/\s+/g, ' ').trim()
}

function shapeTitle(xml = '') {
  const shapes = [...String(xml).matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map((m) => m[0])
  // 优先使用真正的标题占位符
  for (const sp of shapes) {
    if (!/<p:ph[^>]*type="(?:ctrTitle|title)"/.test(sp)) continue
    const t = shapeParagraphs(sp).map((p) => p.text).join(' ').trim()
    if (t) return t.slice(0, 80)
  }
  // 多数工具导出的 PPT 使用普通文本框：按字号最大、位置最靠上推断标题
  let best = null
  for (const sp of shapes) {
    const text = shapeParagraphs(sp).map((p) => p.text).join(' ').trim()
    if (!text || text.length > 60 || /[。；;]/.test(text)) continue
    if (/^\d{1,3}\s*\/\s*\d{1,3}$/.test(text)) continue
    const sizes = [...sp.matchAll(/\bsz="(\d+)"/g)].map((m) => Number(m[1]))
    const size = Math.max(0, ...sizes)
    const y = Number((sp.match(/<a:off[^>]*\by="(-?\d+)"/) || [])[1] || 99999999)
    if (!best || size > best.size || (size === best.size && y < best.y)) best = { text, size, y }
  }
  return best ? best.text.slice(0, 80) : ''
}

function tablesInSlide(xml = '', slideNo = 1) {
  const tables = []
  let ti = 0
  for (const tm of String(xml).matchAll(/<a:tbl>[\s\S]*?<\/a:tbl>/g)) {
    ti += 1
    const rows = []
    for (const rm of tm[0].matchAll(/<a:tr(?:\s[^>]*)?>([\s\S]*?)<\/a:tr>/g)) {
      const cells = []
      for (const cm of rm[1].matchAll(/<a:tc(?:\s[^>]*)?>([\s\S]*?)<\/a:tc>/g)) {
        cells.push(cellText(cm[1]))
      }
      if (cells.some(Boolean)) rows.push(cells)
    }
    if (!rows.length) continue
    const colCount = Math.min(40, Math.max(...rows.map((r) => r.length)))
    const header = Array.from({ length: colCount }, (_, i) => {
      const v = String(rows[0][i] || '').trim()
      return v && !/^\d+$/.test(v) ? v.slice(0, 40) : `列${i + 1}`
    })
    const dataRows = rows.slice(1)
    tables.push({
      sheet: `PPT 第 ${slideNo} 页 · 表 ${ti}`,
      header,
      rows: dataRows.slice(0, MAX_TABLE_ROWS).map((r) => Array.from({ length: colCount }, (_, i) => String(r[i] || '').trim())),
      rowCount: dataRows.length,
      colCount,
      isKeyValue: false,
      truncated: dataRows.length > MAX_TABLE_ROWS,
    })
  }
  return tables
}

/** 读取图表缓存数据（标题 / 分类 / 数值），不依赖外部图表渲染 */
function chartFromXml(xml = '', name = '') {
  const titleTexts = [...String(xml).matchAll(/<c:title>[\s\S]*?<\/c:title>/g)]
    .flatMap((m) => [...m[0].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((t) => cleanText(t[1])))
    .filter(Boolean)
  const cacheValues = (block) => {
    if (!block) return []
    return [...block.matchAll(/<c:pt\b[^>]*\bidx="(\d+)"[^>]*>[\s\S]*?<c:v>([\s\S]*?)<\/c:v>[\s\S]*?<\/c:pt>/g)]
      .sort((a, b) => Number(a[1]) - Number(b[1]))
      .map((m) => cleanText(m[2]))
      .filter(Boolean)
  }
  const series = []
  for (const sm of String(xml).matchAll(/<c:ser>[\s\S]*?<\/c:ser>/g)) {
    const seg = sm[0]
    const nameVals = cacheValues((seg.match(/<c:tx>[\s\S]*?<\/c:tx>/) || [''])[0])
    const cats = cacheValues((seg.match(/<c:cat>[\s\S]*?<\/c:cat>/) || [''])[0])
    const vals = cacheValues((seg.match(/<c:val>[\s\S]*?<\/c:val>/) || [''])[0])
    if (!cats.length && !vals.length) continue
    series.push({ name: nameVals.join(' '), categories: cats, values: vals })
  }
  return { name, title: titleTexts.join(' ').slice(0, 80), series }
}

function notesText(xml = '') {
  const shapes = [...String(xml).matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)]
  const lines = []
  for (const sp of shapes) {
    if (/<p:ph[^>]*type="(?:sldNum|ftr|hdr|dt)"/.test(sp)) continue
    const t = shapeParagraphs(sp).map((p) => p.text).join(' ').trim()
    if (t && !/^(幻灯片图像|图片 \d+|slide image)/i.test(t)) lines.push(t)
  }
  return lines.join('\n').slice(0, 1200)
}

async function toBuffer(input) {
  if (input instanceof ArrayBuffer) return input
  if (ArrayBuffer.isView(input)) return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength)
  if (input && typeof input.arrayBuffer === 'function') return input.arrayBuffer()
  throw new Error('无法读取 PPT 文件')
}

/** 按 presentation.xml 中的页序读取幻灯片路径 */
async function orderedSlidePaths(zip) {
  const presXml = zip.file('ppt/presentation.xml') ? await zip.file('ppt/presentation.xml').async('string') : ''
  const relsXml = zip.file('ppt/_rels/presentation.xml.rels') ? await zip.file('ppt/_rels/presentation.xml.rels').async('string') : ''
  const rels = parseRels(relsXml)
  const ordered = [...presXml.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)]
    .map((m) => rels[m[1]]?.target)
    .map((t) => resolveTarget('ppt', t))
    .filter((p) => p && zip.file(p))
  const fallback = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
    .sort((a, b) => Number((a.match(/slide(\d+)\.xml$/) || [])[1] || 0) - Number((b.match(/slide(\d+)\.xml$/) || [])[1] || 0))
  return ordered.length ? ordered : fallback
}

/**
 * 解析上传的 .pptx 资料，返回 { slides, tables, charts, images, text, warnings }
 * @param {ArrayBuffer|Uint8Array|Blob|File} input
 * @param {string} fileName
 * @param {{ zip?: object, noImages?: boolean, maxSlides?: number }} opts 可复用已加载的 zip，跳过大图解码
 */
export async function parsePptxContent(input, fileName = '资料.pptx', opts = {}) {
  let zip = opts.zip
  if (!zip) {
    const buf = await toBuffer(input)
    try {
      zip = await JSZip.loadAsync(buf)
    } catch {
      throw new Error('无法解析该文件，请确认上传的是有效的 .pptx 文件')
    }
  }
  if (!zip.file('ppt/presentation.xml')) throw new Error('该文件不是有效的 PowerPoint（.pptx）资料')

  const allPaths = await orderedSlidePaths(zip)
  if (!allPaths.length) throw new Error('PPT 中没有读取到任何幻灯片')
  const maxSlides = Math.max(1, Math.min(200, Number(opts.maxSlides) || MAX_SLIDES))
  const paths = allPaths.slice(0, maxSlides)

  const slides = []
  const tables = []
  const charts = []
  const images = []
  const seenMedia = new Set()
  const warnings = []

  for (let i = 0; i < paths.length; i++) {
    const slidePath = paths[i]
    const slideNo = i + 1
    let xml = ''
    try {
      xml = await zip.file(slidePath).async('string')
    } catch {
      slides.push({ no: slideNo, title: '', paragraphs: [], notes: '', tables: 0, charts: 0, images: 0 })
      continue
    }

    const title = shapeTitle(xml)
    const paragraphs = shapeParagraphs(xml).filter((p) => p.text !== title).slice(0, 120)
    const slideTables = tablesInSlide(xml, slideNo)
    tables.push(...slideTables)

    const relPath = `ppt/slides/_rels/${slidePath.split('/').pop()}.rels`
    const relsXml = zip.file(relPath) ? await zip.file(relPath).async('string') : ''
    const rels = parseRels(relsXml)

    const slideCharts = []
    for (const rel of Object.values(rels)) {
      if (!/\/chart$/.test(rel.type)) continue
      const chartPath = resolveTarget('ppt/slides', rel.target)
      const cf = zip.file(chartPath)
      if (!cf) continue
      try {
        const chart = chartFromXml(await cf.async('string'), chartPath.split('/').pop())
        if (chart.series.length) {
          slideCharts.push(chart)
          charts.push({ slide: slideNo, ...chart })
        }
      } catch {
        // 单个图表解析失败不影响正文
      }
    }

    let notes = ''
    const noteRel = Object.values(rels).find((r) => /\/notesSlide$/.test(r.type))
    if (noteRel) {
      const notePath = resolveTarget('ppt/slides', noteRel.target)
      const nf = zip.file(notePath)
      if (nf) {
        try {
          notes = notesText(await nf.async('string'))
        } catch {
          // 备注读取失败不影响正文
        }
      }
    }

    let imageCount = 0
    for (const rel of Object.values(rels)) {
      if (!/\/image$/.test(rel.type)) continue
      imageCount += 1
      const mediaPath = resolveTarget('ppt/slides', rel.target)
      if (seenMedia.has(mediaPath)) continue
      seenMedia.add(mediaPath)
      const mf = zip.file(mediaPath)
      if (!mf) continue
      // 大文件保护：先看未压缩字节数，超大媒体只计入数量、不解码
      const rawSize = mf._data?.uncompressedSize || mf._data?.compressedSize || 0
      if (rawSize > MAX_IMAGE_BYTES) continue
      const ext = (mediaPath.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || ''
      const mime = MIME_BY_EXT[ext]
      if (!mime) continue
      try {
        const b64 = await mf.async('base64')
        if (b64.length < 2048) continue
        if (!opts.noImages && images.length < MAX_IMAGES) {
          images.push({
            name: mediaPath.split('/').pop(),
            dataUrl: `data:${mime};base64,${b64}`,
            source: 'pptx',
            slide: slideNo,
          })
        }
      } catch {
        // 单张图片读取失败忽略
      }
    }

    slides.push({
      no: slideNo,
      title,
      paragraphs,
      notes,
      tables: slideTables.length,
      charts: slideCharts.length,
      images: imageCount,
    })
  }

  if (allPaths.length > MAX_SLIDES) warnings.push(`PPT 共 ${allPaths.length} 页，已提取前 ${MAX_SLIDES} 页的内容。`)
  if (images.length >= MAX_IMAGES) warnings.push(`图片较多，已将前 ${MAX_IMAGES} 张加入素材库；其余仅统计数量。`)

  // 组织为可继续分析的文本：页标记不干扰章节识别，真正标题作为 markdown 小标题
  // text 为完整版（供 AI 使用，含备注）；analyzeText 为本地规则版（剔除备注/图片数量/目录页等噪声）
  const textParts = []
  const analyzeParts = []
  for (const s of slides) {
    const lines = [`（PPT 第 ${s.no} 页）`]
    if (s.title) lines.push(`## ${s.title}`)
    for (const p of s.paragraphs) {
      const prefix = p.level > 0 ? `${'  '.repeat(p.level)}- ` : ''
      lines.push(`${prefix}${p.text}`)
      if (lines.join('\n').length > MAX_TEXT_PER_SLIDE) break
    }
    for (const t of tables.filter((t) => t.sheet.includes(`第 ${s.no} 页`))) {
      lines.push(`【表格 ${t.sheet}】`)
      lines.push(`| ${t.header.join(' | ')} |`)
      for (const r of t.rows.slice(0, 60)) lines.push(`| ${r.join(' | ')} |`)
    }
    for (const c of charts.filter((c) => c.slide === s.no)) {
      const desc = c.series.map((ser) => `${ser.name || '系列'}：${ser.categories.join('、')} → ${ser.values.join('、')}`).join('；')
      lines.push(`【图表${c.title ? `：${c.title}` : ''}】${desc}`.slice(0, 600))
    }
    if (s.notes) lines.push(`【备注】${s.notes}`)
    if (s.images) lines.push(`【图片】本页含 ${s.images} 张图片`)
    textParts.push(lines.join('\n'))

    // 目录页与纯备注/图片说明本地规则容易误判为需求，单独生成精简文本
    if (/^(目录|目录页|agenda|contents)$/i.test(s.title.trim())) continue
    analyzeParts.push(lines.filter((l) => !/^【备注】|^【图片】/.test(l)).join('\n'))
  }
  const text = textParts.join('\n\n').slice(0, 60000)
  const analyzeText = analyzeParts.join('\n\n').slice(0, 60000)

  return { name: fileName, ext: 'pptx', slides, tables, charts, images, text, analyzeText, warnings }
}

export default parsePptxContent
