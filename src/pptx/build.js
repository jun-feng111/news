// 方案 PPT 构建：模板 + 字段值 -> pptxgenjs 演示文稿
import pptxgen from 'pptxgenjs'
import { renderSlide, DEFAULT_THEME } from './renderers.js'
import { resolveValues, fillDeep, LAYOUT_LABELS } from './template.js'
import { buildSpeakerNotes } from './notes.js'

/** 生成演示文稿对象（不落盘），供导出与测试复用 */
export function buildPresentation(template, values = {}, options = {}) {
  const vars = resolveValues(template, values)
  const theme = { ...DEFAULT_THEME, ...(template.theme || {}), ...(options.templateTheme || {}) }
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

/** 在浏览器（或 Node）中导出 .pptx 文件 */
export async function exportPptx(template, values = {}, options = {}) {
  const { pptx, vars } = buildPresentation(template, values, options)
  const projectName = vars.projectName || template.name
  const clientName = vars.clientName || ''
  const prefix = clientName && !String(projectName).includes(clientName) ? `${clientName}-` : ''
  const fileName = `${safeFileName(prefix + projectName)}.pptx`
  await pptx.writeFile({ fileName })
  return { fileName, slideCount: template.pages.length }
}

export { LAYOUT_LABELS }
