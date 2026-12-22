// PPT 模板解析：从上传的 .pptx 中提取主题配色、字体、页面比例、封面底图与参考页序
// 纯 JS 实现（jszip + 正则解析 OOXML），浏览器与 Node 均可运行；只读取模板，不修改模板内容

import JSZip from 'jszip'

const EMU_PER_INCH = 914400
const LATIN_ONLY_FONT = /^(calibri|calibri light|arial|aptos|aptos display|segoe ui|helvetica|helvetica neue|times new roman|georgia|cambria|cambria math|verdana|tahoma|trebuchet ms|inter|roboto|montserrat|poppins|lato|open sans|consolas|courier new|franklin gothic|gill sans|century gothic)$/i

const SCHEME_ALIAS = {
  bg1: 'lt1',
  tx1: 'dk1',
  bg2: 'lt2',
  tx2: 'dk2',
}

export function normHex(v, fallback = '') {
  let s = String(v || '').trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{3}$/.test(s)) s = s.split('').map((c) => c + c).join('')
  s = s.toUpperCase()
  return /^[0-9A-F]{6}$/.test(s) ? s : fallback
}

export function hexLum(hex) {
  const c = normHex(hex, '000000')
  const lin = (x) => {
    const v = x / 255
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  }
  const r = lin(parseInt(c.slice(0, 2), 16))
  const g = lin(parseInt(c.slice(2, 4), 16))
  const b = lin(parseInt(c.slice(4, 6), 16))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** 颜色混合：wa 为 a 的权重（0-1） */
export function mixHex(a, b, wa = 0.5) {
  const ca = normHex(a, '000000')
  const cb = normHex(b, 'FFFFFF')
  const w = Math.min(1, Math.max(0, wa))
  const ch = (i) => {
    const va = parseInt(ca.slice(i, i + 2), 16)
    const vb = parseInt(cb.slice(i, i + 2), 16)
    return Math.round(va * w + vb * (1 - w))
      .toString(16)
      .padStart(2, '0')
  }
  return (ch(0) + ch(2) + ch(4)).toUpperCase()
}

function darkenTo(hex, maxLum) {
  let c = normHex(hex, '0B5FA5')
  let i = 0
  while (hexLum(c) > maxLum && i < 24) {
    c = mixHex(c, '000000', 0.88)
    i += 1
  }
  return c
}

function lightenTo(hex, minLum) {
  let c = normHex(hex, '0B5FA5')
  let i = 0
  while (hexLum(c) < minLum && i < 24) {
    c = mixHex(c, 'FFFFFF', 0.88)
    i += 1
  }
  return c
}

function clampLum(hex, min, max) {
  let c = normHex(hex, '0B5FA5')
  let i = 0
  while (hexLum(c) > max && i < 20) {
    c = mixHex(c, '000000', 0.85)
    i += 1
  }
  i = 0
  while (hexLum(c) < min && i < 20) {
    c = mixHex(c, 'FFFFFF', 0.85)
    i += 1
  }
  return c
}

function decodeXml(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
}

/** 解析 theme1.xml：配色方案 + 标题/正文字体 */
export function parseThemeXml(xml) {
  const colors = {}
  const scheme = (String(xml || '').match(/<a:clrScheme[\s\S]*?<\/a:clrScheme>/) || [''])[0]
  for (const name of ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink']) {
    const m = scheme.match(new RegExp(`<a:${name}>([\\s\\S]*?)<\\/a:${name}>`))
    if (!m) continue
    const srgb = m[1].match(/<a:srgbClr[^>]*val="([0-9A-Fa-f]{6})"/)
    const sys = m[1].match(/<a:sysClr[^>]*lastClr="([0-9A-Fa-f]{6})"/)
    const c = normHex(srgb?.[1] || sys?.[1])
    if (c) colors[name] = c
  }
  const fonts = {
    major: extractFontFamily(xml, 'majorFont'),
    minor: extractFontFamily(xml, 'minorFont'),
  }
  return { colors, fonts }
}

function extractFontFamily(xml, tag) {
  const block = (String(xml || '').match(new RegExp(`<a:${tag}>([\\s\\S]*?)<\\/a:${tag}>`)) || [])[1] || ''
  if (!block) return ''
  const attr = (seg, name) => {
    const m = String(seg || '').match(new RegExp(`${name}="([^"]*)"`))
    return m ? m[1].trim() : ''
  }
  const clean = (s) => (s && !s.startsWith('+') ? s : '')
  const latinTag = (block.match(/<a:latin[^>]*\/?>/) || [''])[0]
  const eaTag = (block.match(/<a:ea[^>]*\/?>/) || [''])[0]
  const latin = clean(attr(latinTag, 'typeface'))
  const ea = clean(attr(eaTag, 'typeface'))
  let hans = ''
  for (const m of block.matchAll(/<a:font\s+([^>]*?)\/?>/g)) {
    if (/script="Hans"/.test(m[1])) hans = clean(attr(m[1], 'typeface'))
  }
  let picked = ''
  if (ea) picked = ea
  else if (hans && (!latin || LATIN_ONLY_FONT.test(latin))) picked = hans
  else if (latin && !LATIN_ONLY_FONT.test(latin)) picked = latin
  else if (hans) picked = hans
  if (/^等线\s*Light$/i.test(picked)) picked = '等线'
  return picked
}

/**
 * 由模板配色与字体推导出方案渲染主题（与 renderers.js 的 DEFAULT_THEME 字段对齐）
 */
export function deriveTheme(colors = {}, fonts = {}) {
  const bg = normHex(colors.lt1, 'FFFFFF')
  const darkTpl = hexLum(bg) < 0.45
  const dk1 = normHex(colors.dk1, darkTpl ? 'FFFFFF' : '000000')
  const dk2 = normHex(colors.dk2, dk1)
  const acc = ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map((k) => normHex(colors[k], '')).filter(Boolean)

  const a1 = acc[0] || '0B5FA5'
  const primary = darkenTo(lightenTo(a1, 0.07), 0.28)
  // 跳过与主色重复或接近灰度的辅助色，保证辅助色/点缀色有区分度
  const isGray = (hex) => {
    const c = normHex(hex, '000000')
    const r = parseInt(c.slice(0, 2), 16)
    const g = parseInt(c.slice(2, 4), 16)
    const b = parseInt(c.slice(4, 6), 16)
    return Math.max(r, g, b) - Math.min(r, g, b) < 18
  }
  const pickAccent = (exclude, fallback) => acc.find((c) => !exclude.includes(c) && !isGray(c)) || fallback
  const skyRaw = pickAccent([a1], mixHex(a1, 'FFFFFF', 0.55))
  const sky = clampLum(skyRaw === primary ? mixHex(primary, 'FFFFFF', 0.55) : skyRaw, 0.24, 0.62)
  const cyanRaw = pickAccent([a1, skyRaw], mixHex(sky, primary, 0.5))
  const cyan = clampLum(cyanRaw === primary || cyanRaw === skyRaw ? mixHex(sky, 'FFFFFF', 0.35) : cyanRaw, 0.22, 0.66)

  const white = darkTpl ? 'FFFFFF' : bg
  let ink = darkTpl ? '14213D' : hexLum(dk2) > 0.02 && hexLum(dk2) < 0.38 ? dk2 : darkenTo(dk1, 0.18)
  if (hexLum(ink) > 0.38) ink = darkenTo(ink, 0.2)
  const body = mixHex(ink, white, 0.68)
  const muted = mixHex(ink, white, 0.48)
  const soft = mixHex(primary, white, 0.1)
  const softAlt = mixHex(primary, white, 0.05)
  const line = mixHex(primary, white, 0.22)

  const navyBase = darkTpl ? bg : hexLum(dk2) <= 0.3 ? dk2 : primary
  let navy = darkenTo(navyBase, 0.16)
  if (hexLum(navy) < 0.015) navy = mixHex(navy, primary, 0.86)

  const font = fonts.major || fonts.minor || '微软雅黑'
  return {
    navy,
    primary,
    sky,
    cyan,
    ink,
    body,
    muted,
    soft,
    softAlt,
    line,
    white,
    font,
    onDarkSub: mixHex('FFFFFF', navy, 0.74),
    onDarkDim: mixHex('FFFFFF', navy, 0.62),
    onDarkMeta: mixHex('FFFFFF', navy, 0.66),
    compareRight: mixHex(ink, white, 0.62),
  }
}

function parseRels(xml) {
  const map = {}
  for (const m of String(xml || '').matchAll(/<Relationship\s+([^>]*?)\/?>/g)) {
    const seg = m[1]
    const id = (seg.match(/Id="([^"]+)"/) || [])[1]
    const target = (seg.match(/Target="([^"]+)"/) || [])[1]
    if (id && target) map[id] = decodeXml(target)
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

const MAX_COVER_BYTES = 16 * 1024 * 1024 // 封面图超过 16MB 不做 base64 预览，避免大模板内存溢出

async function readMedia(zip, mediaPath) {
  if (!mediaPath) return ''
  const f = zip.file(mediaPath)
  if (!f) return ''
  const rawSize = f._data?.uncompressedSize || f._data?.compressedSize || 0
  if (rawSize > MAX_COVER_BYTES) return ''
  const ext = (mediaPath.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || ''
  const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' }[ext]
  if (!mime) return ''
  try {
    const b64 = await f.async('base64')
    return `data:${mime};base64,${b64}`
  } catch {
    return ''
  }
}

function extractSlideTitle(xml) {
  const textOf = (block) =>
    [...String(block || '').matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
      .map((m) => decodeXml(m[1]))
      .join('')
      .replace(/\s+/g, ' ')
      .trim()
  const shapes = [...String(xml || '').matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map((m) => m[0])
  for (const sp of shapes) {
    if (/<p:ph[^>]*type="(?:ctrTitle|title)"/.test(sp)) {
      const t = textOf(sp)
      if (t) return t.slice(0, 40)
    }
  }
  for (const m of String(xml || '').matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)) {
    const t = decodeXml(m[1]).replace(/\s+/g, ' ').trim()
    if (t) return t.slice(0, 40)
  }
  return ''
}

async function extractCover(zip, slideXml, rels, baseDir, slideCx, slideCy, colors) {
  const result = { coverBg: '', coverColor: '' }
  const bgBlock = (slideXml.match(/<p:bg>[\s\S]*?<\/p:bg>/) || [''])[0]
  if (bgBlock) {
    const blip = bgBlock.match(/<a:blip[^>]*r:embed="([^"]+)"/)
    if (blip) {
      const dataUrl = await readMedia(zip, resolveTarget(baseDir, rels[blip[1]]))
      if (dataUrl) result.coverBg = dataUrl
    }
    if (!result.coverBg) {
      const solid = bgBlock.match(/<a:solidFill>[\s\S]*?<a:(?:srgbClr|sysClr)[^>]*(?:val|lastClr)="([0-9A-Fa-f]{6})"/)
      if (solid) result.coverColor = normHex(solid[1])
      else {
        const scheme = bgBlock.match(/<a:schemeClr[^>]*val="([^"]+)"/)
        if (scheme) {
          const key = SCHEME_ALIAS[scheme[1]] || scheme[1]
          if (colors[key]) result.coverColor = colors[key]
        }
      }
    }
  }
  if (!result.coverBg && slideCx && slideCy) {
    const pics = [...slideXml.matchAll(/<p:pic>[\s\S]*?<\/p:pic>/g)].map((m) => m[0])
    for (const pic of pics) {
      const xfrm = (pic.match(/<a:xfrm[^>]*>[\s\S]*?<\/a:xfrm>/) || [''])[0]
      const off = xfrm.match(/<a:off x="(-?\d+)" y="(-?\d+)"/)
      const ext = xfrm.match(/<a:ext cx="(\d+)" cy="(\d+)"/)
      const embed = pic.match(/<a:blip[^>]*r:embed="([^"]+)"/)
      if (!off || !ext || !embed) continue
      const x = Number(off[1])
      const y = Number(off[2])
      const w = Number(ext[1])
      const h = Number(ext[2])
      if (!(w > 0 && h > 0)) continue
      const area = (w * h) / (slideCx * slideCy)
      const nearOrigin = Math.abs(x) <= slideCx * 0.06 && Math.abs(y) <= slideCy * 0.06
      if (area < 0.7 || !nearOrigin) continue
      const dataUrl = await readMedia(zip, resolveTarget(baseDir, rels[embed[1]]))
      if (dataUrl) {
        result.coverBg = dataUrl
        break
      }
    }
  }
  return result
}

async function toBuffer(input) {
  if (input instanceof ArrayBuffer) return input
  if (ArrayBuffer.isView(input)) return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength)
  if (input && typeof input.arrayBuffer === 'function') return input.arrayBuffer()
  throw new Error('无法读取模板文件')
}

/**
 * 解析上传的 .pptx 模板
 * @param {ArrayBuffer|Uint8Array|Blob|File} input
 * @param {string} fileName
 */
export async function analyzePptxTemplate(input, fileName = '模板.pptx') {
  const buf = await toBuffer(input)
  let zip
  try {
    zip = await JSZip.loadAsync(buf)
  } catch {
    throw new Error('无法解析该文件，请确认上传的是有效的 .pptx 模板')
  }
  const presFile = zip.file('ppt/presentation.xml')
  if (!presFile) throw new Error('该文件不是有效的 PowerPoint（.pptx）模板')
  const presXml = await presFile.async('string')

  const cxM = presXml.match(/<p:sldSz[^>]*cx="(\d+)"/)
  const cyM = presXml.match(/<p:sldSz[^>]*cy="(\d+)"/)
  const slideCx = cxM ? Number(cxM[1]) : 9144000
  const slideCy = cyM ? Number(cyM[1]) : 5143500
  const slideW = slideCx / EMU_PER_INCH
  const slideH = slideCy / EMU_PER_INCH
  const ratio = slideW / slideH
  const aspect = Math.abs(ratio - 16 / 9) < 0.03 ? '16:9' : Math.abs(ratio - 4 / 3) < 0.04 ? '4:3' : `${ratio.toFixed(2)}:1`

  const themePath =
    Object.keys(zip.files).find((p) => /^ppt\/theme\/theme1\.xml$/.test(p)) ||
    Object.keys(zip.files).filter((p) => /^ppt\/theme\/theme\d+\.xml$/.test(p)).sort()[0] ||
    ''
  let parsed = { colors: {}, fonts: {} }
  let themeName = ''
  if (themePath) {
    const themeXml = await zip.file(themePath).async('string')
    parsed = parseThemeXml(themeXml)
    themeName = (themeXml.match(/<a:theme[^>]*name="([^"]*)"/) || [])[1] || ''
  }
  const colors = parsed.colors
  const fonts = parsed.fonts
  const theme = deriveTheme(colors, fonts)

  const slidePaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
    .sort((a, b) => Number((a.match(/slide(\d+)\.xml$/) || [])[1] || 0) - Number((b.match(/slide(\d+)\.xml$/) || [])[1] || 0))

  const slides = []
  for (let i = 0; i < Math.min(slidePaths.length, 40); i++) {
    try {
      const xml = await zip.file(slidePaths[i]).async('string')
      slides.push({ no: i + 1, title: extractSlideTitle(xml) })
    } catch {
      slides.push({ no: i + 1, title: '' })
    }
  }

  let coverBg = ''
  let coverColor = ''
  if (slidePaths.length) {
    try {
      const slideXml = await zip.file(slidePaths[0]).async('string')
      const relsPath = `ppt/slides/_rels/${slidePaths[0].split('/').pop()}.rels`
      const relsXml = zip.file(relsPath) ? await zip.file(relsPath).async('string') : ''
      const cover = await extractCover(zip, slideXml, parseRels(relsXml), 'ppt/slides', slideCx, slideCy, colors)
      coverBg = cover.coverBg
      coverColor = cover.coverColor
    } catch {
      // 封面提取失败不影响主题解析
    }
  }

  return {
    fileName,
    slideCount: slidePaths.length,
    slideW,
    slideH,
    aspect,
    colors,
    fonts,
    theme,
    slides,
    coverBg,
    coverColor,
    themeName,
  }
}
