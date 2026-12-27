// 方案 PPT 构建：模板 + 字段值 -> 输出前预检修复 -> pptxgenjs 生成 -> OOXML 二进制复核 -> 下载
import pptxgen from 'pptxgenjs'
import { renderSlide, DEFAULT_THEME } from './renderers.js'
import { resolveValues, fillDeep, LAYOUT_LABELS } from './template.js'
import { buildSpeakerNotes } from './notes.js'
import {
  prepareDeckForExport,
  validatePptxPackage,
  buildFullReport,
  formatQaReportText,
} from './ppt-qa.js'
import { cloneTemplateToPptx } from './ppt-clone.js'

/** 生成演示文稿对象（不落盘），供导出与测试复用 */
export function buildPresentation(template, values = {}, options = {}) {
  const vars = resolveValues(template, values)
  const theme = { ...DEFAULT_THEME, ...(template.theme || {}), ...(options.templateTheme || {}), ...(options.theme || {}) }
  const pptx = new pptxgen()
  pptx.layout = 'LAYOUT_16x9'
  pptx.title = vars.projectName || template.name
  pptx.subject = template.name
  pptx.author = vars.author || vars.company || ''
  pptx.company = vars.company || ''

  const pages = template.pages.map((p) => fillDeep(p, vars))
  // 上传的 PPT 模板：封面 / 结尾沿用模板底图或底色
  if (options.coverBg || options.coverBgColor) {
    for (const p of pages) {
      if (p.layout !== 'cover' && p.layout !== 'closing') continue
      if (options.coverBg && !p.bgImage) p.bgImage = options.coverBg
      if (options.coverBgColor && !p.bgColor) p.bgColor = options.coverBgColor
    }
  }
  let sectionLabel = ''
  pages.forEach((page, i) => {
    if (page.layout === 'section') sectionLabel = page.title || ''
    if (page.layout === 'cover' || page.layout === 'toc' || page.layout === 'closing') sectionLabel = ''
    const slide = pptx.addSlide()
    renderSlide(pptx, slide, page, {
      vars,
      theme,
      pageNo: i + 1,
      total: pages.length,
      sectionLabel,
      company: vars.company || '',
    })
    // 演讲备注：AI 大纲生成了 speakerNotes 时优先使用，否则按页面结构生成口播稿
    if (options.speakerNotes !== false) {
      const notes = buildSpeakerNotes(page, { vars, projectName: vars.projectName, clientName: vars.clientName, sectionLabel, pageNo: i + 1, total: pages.length })
      if (notes) slide.addNotes(notes)
    }
  })
  return { pptx, vars, pages }
}

function safeFileName(name) {
  return String(name || '售前方案')
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
}

function toBlob(raw) {
  if (typeof Blob !== 'undefined' && raw instanceof Blob) return raw
  return new Blob([raw])
}

export function downloadBlobInBrowser(blob, fileName) {
  if (typeof document === 'undefined') return false
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
  return true
}

async function renderBlobFromTemplate(template, prePages, values, options) {
  const { pptx, vars } = buildPresentation({ ...template, pages: prePages }, values, options)
  const raw = await pptx.write({ outputType: 'blob' })
  const projectName = vars.projectName || template.name || '售前方案'
  const clientName = vars.clientName || ''
  const prefix = clientName && !String(projectName).includes(clientName) ? `${clientName}-` : ''
  const fileName = `${safeFileName(prefix + projectName)}.pptx`
  return { blob: toBlob(raw), fileName, vars }
}

/**
 * 标准构建：先做模型级预检自动修复，再生成 PPTX，最后解开 XML 复核排版。
 * 若复核存在阻断错误，自动用更紧凑的字号与容量策略重排再检（最多 2 轮）。
 * 返回 Blob 而不直接下载，由调用方在确认质检通过后触发下载。
 */
export async function buildValidatedPptx(template, values = {}, options = {}) {
  const start = Date.now()
  const onProgress = options.onProgress || (() => {})
  let best = null
  let firstPostErrors = 0

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const compact = attempt === 2 || !!options.compact
    onProgress(attempt === 1 ? '正在进行第 1 轮文案预检与版式容量适配…' : '正在按更严格的安全间距进行二次紧凑重排…')
    const pre = prepareDeckForExport(template, values, { compact })
    const { blob, fileName } = await renderBlobFromTemplate(template, pre.pages, values, options)
    onProgress('正在解包 .pptx 复核边界、重叠、表格行高与占位符残留…')
    const post = await validatePptxPackage(blob, { expectedSlides: pre.pages.length, mode: 'standard' })
    if (attempt === 1) firstPostErrors = post.errors.length
    const mergedPre = attempt === 2
      ? { ...pre, fixes: [{ type: '二次重排', detail: `第 1 轮导出后 XML 复核发现 ${firstPostErrors} 项阻断问题，已自动按紧凑安全策略重新排版` }, ...pre.fixes] }
      : pre
    const report = buildFullReport(mergedPre, post, attempt)
    report.durationMs = Date.now() - start
    report.mode = 'standard'
    const candidate = { blob, fileName, slideCount: pre.pages.length, pages: pre.pages, vars: pre.vars, pre, post, report, attempts: attempt, passed: report.passed }
    if (!best || report.score > best.report.score || (candidate.passed && !best.passed)) best = candidate
    if (candidate.passed) return candidate
  }
  return best
}

/** 模板复用模式：同样先预检精简文案，套写模板后再做 OOXML 复核 */
export async function buildValidatedClone(cloneOptions, pages, vars = {}, options = {}) {
  const start = Date.now()
  const onProgress = options.onProgress || cloneOptions.onProgress || (() => {})
  let best = null

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    onProgress(attempt === 1 ? '正在对填入模板的内容做长度预检与分页适配…' : '正在进行第 2 轮收紧文案重排…')
    const pre = prepareDeckForExport({ name: vars.projectName || '', pages }, vars, { forClone: true, compact: attempt === 2 })
    const result = await cloneTemplateToPptx(cloneOptions.template, pre.pages, pre.vars, {
      ...cloneOptions,
      withNotes: cloneOptions.withNotes !== false,
      onProgress,
    })
    onProgress('模板套写完成，正在复核成品页面有无重叠、越界与旧文案残留…')
    const post = await validatePptxPackage(result.blob, { expectedSlides: result.slideCount, mode: 'clone' })
    const cs = result.cloneStats || {}
    const extraFixes = []
    if (cs.autofitShapes) extraFixes.push({ type: '模板防溢出', detail: `已为 ${cs.autofitShapes} 个文字较多模板文本框显式写入自适应缩放比例（PowerPoint 与 WPS 均生效）` })
    if (cs.clearedTemplateResidue) extraFixes.push({ type: '旧文案清理', detail: `已清除 ${cs.clearedTemplateResidue} 处原模板未覆盖的长句旧项目文案，避免混入新客户方案` })
    if (cs.clearedTableCells) extraFixes.push({ type: '旧数据清理', detail: `已清空 ${cs.clearedTableCells} 个原模板多余表格单元格旧数据` })
    if (cs.redistributedOverflow) extraFixes.push({ type: '槽位分配', detail: `模板槽位少于内容条数时，已将 ${cs.redistributedOverflow} 个超出片段均衡分配到大容量文本框（不再全部挤入末尾框）` })
    const preAll = { ...pre, afterIssues: (pre.afterIssues || []).filter((i) => i.code !== 'TABLE_OVERFLOW'), fixes: [...pre.fixes, ...extraFixes] }
    const report = buildFullReport(preAll, post, attempt)
    report.durationMs = Date.now() - start
    report.mode = 'clone'
    report.cloneStats = cs
    const fileName = `${safeFileName(`${vars.clientName || ''}${vars.clientName && !String(vars.projectName || '').includes(vars.clientName) ? '-' : ''}${vars.projectName || '方案'}（模板复用）`)}.pptx`
    const candidate = { blob: result.blob, fileName, slideCount: result.slideCount, pages: pre.pages, vars: pre.vars, pre, post, report, attempts: attempt, passed: report.passed, templateRoles: result.templateRoles, cloneStats: cs }
    if (!best || report.score > best.report.score || (candidate.passed && !best.passed)) best = candidate
    if (candidate.passed) return candidate
  }
  return best
}

/**
 * 兼容原调用方式：默认自动质检；passed（或 forceDownload）时才下载。
 * 返回结果带 report / passed / downloaded，供 Proposal.vue 等页面显示质检结果。
 */
export async function exportPptx(template, values = {}, options = {}) {
  const res = await buildValidatedPptx(template, values, options)
  let downloaded = false
  if (options.download !== false && (res.passed || options.forceDownload)) {
    downloaded = downloadBlobInBrowser(res.blob, res.fileName)
  }
  return {
    fileName: res.fileName,
    slideCount: res.slideCount,
    downloaded,
    passed: res.passed,
    report: res.report,
    fixes: res.pre.fixes,
  }
}

export { LAYOUT_LABELS, formatQaReportText }
