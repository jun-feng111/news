// 浏览器端 PDF 文字解析：按页提取文本并标注页码，供需求分析与来源溯源
// pdfjs worker 以内联 Blob 方式加载，兼容 vite-plugin-singlefile 单文件构建

import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/build/pdf.mjs'
import workerRaw from 'pdfjs-dist/build/pdf.worker.min.mjs?raw'

let workerReady = false
function ensureWorker() {
  if (workerReady || typeof window === 'undefined' || typeof Blob === 'undefined') return
  try {
    const url = URL.createObjectURL(new Blob([workerRaw], { type: 'text/javascript' }))
    GlobalWorkerOptions.workerSrc = url
    workerReady = true
  } catch {
    // 部分受限环境无法创建 Blob worker，交由 pdfjs 自行降级
  }
}

function itemsToLines(items = []) {
  const rows = []
  for (const it of items) {
    const s = String(it?.str ?? '')
    if (!s.trim()) continue
    const y = Number(it?.transform?.[5] ?? 0)
    const x = Number(it?.transform?.[4] ?? 0)
    const row = rows.find((r) => Math.abs(r.y - y) <= 3)
    if (row) {
      row.cells.push({ x, s })
    } else {
      rows.push({ y, cells: [{ x, s }] })
    }
  }
  rows.sort((a, b) => b.y - a.y)
  return rows
    .map((r) => {
      r.cells.sort((a, b) => a.x - b.x)
      let line = ''
      for (const c of r.cells) {
        if (line && !/[\s，,、：:]$/.test(line) && !/^\s/.test(c.s) && /[A-Za-z0-9]/.test(line.slice(-1)) && /[A-Za-z0-9]/.test(c.s)) line += ' '
        line += c.s
      }
      return line.replace(/\s{2,}/g, ' ').trim()
    })
    .filter(Boolean)
}

/** 读取 PDF 文件，返回 { name, ext, text, pages, images, warnings } */
export async function parsePdfFile(file, name = '') {
  ensureWorker()
  const fileName = name || file?.name || '文档.pdf'
  const buf = await file.arrayBuffer()
  let pdf
  try {
    const task = getDocument({ data: new Uint8Array(buf), useSystemFonts: true, isEvalSupported: false })
    pdf = await task.promise
    const pages = []
    const maxPages = Math.min(pdf.numPages, 400)
    for (let i = 1; i <= maxPages; i += 1) {
      const pg = await pdf.getPage(i)
      const content = await pg.getTextContent()
      const lines = itemsToLines(content.items)
      pages.push({ no: i, text: lines.join('\n') })
      pg.cleanup?.()
    }
    const pageText = pages
      .filter((p) => p.text)
      .map((p) => `【PDF 第 ${p.no} 页】\n${p.text}`)
      .join('\n\n')
    const warnings = []
    if (pdf.numPages > maxPages) warnings.push(`PDF 共 ${pdf.numPages} 页，仅提取前 ${maxPages} 页文字。`)
    if (pageText.trim().length < 20) {
      throw new Error('这份 PDF 没有可复制的文字（可能是扫描件或图片版），请先在 PDF 阅读器中 OCR 识别，或将 Word 源文件另存为 .docx 上传。')
    }
    return {
      name: fileName,
      ext: 'pdf',
      text: pageText,
      pages,
      images: [],
      warnings,
    }
  } finally {
    try { await pdf?.destroy() } catch { /* 忽略清理异常 */ }
  }
}
