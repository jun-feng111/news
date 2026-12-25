// 资料文档解析：支持 .docx / .txt / .md / .xlsx / .csv / .pptx，全程在浏览器本地完成
// .docx 通过 JSZip 读取 word/document.xml 与 word/media 下的内嵌图片
// .pptx 按页提取标题、正文、表格、备注、图表与图片信息

import JSZip from 'jszip'
import { parseSpreadsheetFile } from './xlssparse.js'
import { parsePptxContent } from './pptparse.js'

const TEXT_EXT = ['txt', 'md', 'markdown', 'text']
const SHEET_EXT = ['xlsx', 'xlsm', 'xls', 'csv']
const PPT_EXT = ['pptx', 'pptm']
const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
}

export function fileExt(name = '') {
  const m = /\.([a-z0-9]+)$/i.exec(String(name))
  return m ? m[1].toLowerCase() : ''
}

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

function paraText(xml = '') {
  const parts = []
  const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>/g
  let m
  while ((m = re.exec(xml))) {
    if (m[0].startsWith('<w:tab')) parts.push(' ')
    else if (m[0].startsWith('<w:br')) parts.push('\n')
    else parts.push(decodeXml(m[1]))
  }
  return parts.join('').replace(/\u00a0/g, ' ').trim()
}

function paraHeadingLevel(xml = '', style = '') {
  const lvl = /<w:outlineLvl\s+w:val="(\d)"/.exec(xml)
  if (lvl) return Math.min(Number(lvl[1]) + 1, 4)
  if (!style) return 0
  if (/^Heading\s*(\d)/i.test(style)) return Math.min(Number(RegExp.$1), 4)
  if (/^标题\s*(\d)/.test(style)) return Math.min(Number(RegExp.$1), 4)
  if (/^[1-6]$/.test(style)) return Number(style)
  return 0
}

function tableToLines(tblXml = '') {
  const lines = []
  const rowRe = /<w:tr[^>]*>([\s\S]*?)<\/w:tr>/g
  let rm
  while ((rm = rowRe.exec(tblXml))) {
    const cells = []
    const cellRe = /<w:tc[^>]*>([\s\S]*?)<\/w:tc>/g
    let cm
    while ((cm = cellRe.exec(rm[1]))) {
      const cell = paraText(cm[1]).replace(/\s*\n\s*/g, ' ').trim()
      cells.push(cell)
    }
    if (cells.some(Boolean)) lines.push(cells.join(' | '))
  }
  return lines
}

export function parseDocxXml(xml = '') {
  const lines = []
  const blockRe = /<w:tbl[^>]*>[\s\S]*?<\/w:tbl>|<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g
  let m
  while ((m = blockRe.exec(xml))) {
    const block = m[0]
    if (block.startsWith('<w:tbl')) {
      lines.push(...tableToLines(block))
      continue
    }
    const txt = paraText(block)
    if (!txt) continue
    const styleM = /<w:pStyle\s+w:val="([^"]+)"/.exec(block)
    const level = paraHeadingLevel(block, styleM ? styleM[1] : '')
    if (level) lines.push(`${'#'.repeat(level)} ${txt.replace(/\n/g, ' ')}`)
    else lines.push(txt)
  }
  return lines.join('\n')
}

async function parseDocx(file) {
  const buf = await file.arrayBuffer()
  const zip = await JSZip.loadAsync(buf)
  const docFile = zip.file('word/document.xml')
  if (!docFile) throw new Error('未找到 word/document.xml，文件可能已损坏或不是标准 .docx')
  const xml = await docFile.async('string')
  const text = parseDocxXml(xml)

  const images = []
  const media = Object.keys(zip.files)
    .filter((p) => /^word\/media\/[^/]+$/i.test(p) && MIME_BY_EXT[fileExt(p)])
    .sort()
  for (const path of media) {
    const base = path.split('/').pop()
    try {
      const b64 = await zip.file(path).async('base64')
      if (b64.length < 2048) continue // 跳过极小的图标/装饰图
      images.push({
        name: base,
        dataUrl: `data:${MIME_BY_EXT[fileExt(base)]};base64,${b64}`,
        source: 'docx',
      })
    } catch {
      // 忽略单张图片读取失败
    }
    if (images.length >= 30) break
  }
  return { text, images, warnings: images.length >= 30 ? ['文档内图片较多，仅提取了前 30 张。'] : [] }
}

function decodeTextBuffer(buf) {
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

/** 读取用户上传的文件，返回 { name, ext, text, images, warnings } */
export async function parseDocumentFile(file) {
  if (!file) throw new Error('未选择文件')
  const name = file.name || '未命名文档'
  const ext = fileExt(name)
  if (ext === 'doc') {
    throw new Error('暂不支持旧版 .doc 二进制格式，请在 Word/WPS 中“另存为 .docx”后再上传，或直接复制文本粘贴。')
  }
  if (ext === 'xls') {
    throw new Error('暂不支持旧版 .xls 二进制表格，请在 Excel/WPS 中“另存为 .xlsx”后再上传，或导出为 .csv。')
  }
  if (ext === 'ppt' || ext === 'pps') {
    throw new Error('暂不支持旧版 .ppt 二进制演示文稿，请在 PowerPoint/WPS 中“另存为 .pptx”后再上传。')
  }
  if (SHEET_EXT.includes(ext) || (!ext && /spreadsheet|excel|csv/.test(file.type || ''))) {
    const res = await parseSpreadsheetFile(file)
    return res
  }
  if (TEXT_EXT.includes(ext) || (!ext && /^text\//.test(file.type || ''))) {
    const buf = await file.arrayBuffer()
    const text = decodeTextBuffer(buf)
    return { name, ext: ext || 'txt', text, images: [], warnings: [] }
  }
  if (ext === 'docx' || ext === 'docm') {
    // 启用宏的文档按 docx 解析，宏不会执行
    const res = await parseDocx(file)
    return { name, ext: 'docx', ...res }
  }
  if (PPT_EXT.includes(ext) || (!ext && /presentation|powerpoint/.test(file.type || ''))) {
    const res = await parsePptxContent(file, name)
    return res
  }
  if (ext === 'pdf' || (!ext && /pdf/.test(file.type || ''))) {
    const { parsePdfFile } = await import('./pdfparse.js')
    return await parsePdfFile(file, name)
  }
  throw new Error(`不支持的文件类型：.${ext}，请上传 .docx / .txt / .md 文档、.xlsx / .csv 表格或 .pptx 演示文稿`)
}
