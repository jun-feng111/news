// 上传的 PPT 模板风格：跨「文档智能生成 / 模板直出」共享的响应式状态
import { reactive } from 'vue'
import { analyzePptxTemplate, hexLum } from './ppttpl.js'
import { compressImage } from './assets.js'
import { decomposeTemplateBlueprint } from './ppt-blueprint.js'

export const pptStyle = reactive({
  loaded: false,
  loading: false,
  error: '',
  fileName: '',
  slideCount: 0,
  aspect: '',
  themeName: '',
  colors: {},
  fonts: {},
  slides: [],
  theme: null,
  coverBg: '',
  coverColor: '',
  useTheme: true,
  useCover: true,
  // 完整复用模式：保留模板结构/图片/母版，只替换文字
  fullReuse: true,
  rawTemplate: null,
  // 写作思路：拆解模板的章节推进、每页论证功能、重点与行文口径
  blueprint: null,
  blueprintLoading: false,
  blueprintError: '',
  useBlueprint: true,
})

/** 拆解当前模板的写作思路（AI 可用时深度拆解，失败回退本地规则） */
export async function rebuildBlueprint(opts = {}) {
  if (!pptStyle.loaded || !pptStyle.slides?.length) return null
  pptStyle.blueprintLoading = true
  pptStyle.blueprintError = ''
  try {
    const parsed = { name: pptStyle.fileName, slides: pptStyle.slides }
    const bp = await decomposeTemplateBlueprint(parsed, {
      fileName: pptStyle.fileName,
      useAi: opts.useAi !== false,
      model: opts.model,
      proxyBase: opts.proxyBase,
    })
    pptStyle.blueprint = bp
    return bp
  } catch (e) {
    pptStyle.blueprintError = e?.message || String(e)
    return null
  } finally {
    pptStyle.blueprintLoading = false
  }
}

export async function loadPptStyle(file, opts = {}) {
  if (!file) return
  const name = file.name || '模板.pptx'
  if (!/\.pptx$/i.test(name)) {
    pptStyle.error = '请上传 .pptx 格式的 PowerPoint 模板（旧版 .ppt 请先在 PowerPoint / WPS 中另存为 .pptx）'
    return
  }
  if (file.size > 500 * 1024 * 1024) {
    pptStyle.error = '模板文件超过 500MB，请压缩或精简后再上传'
    return
  }
  pptStyle.loading = true
  pptStyle.error = ''
  try {
    const buf = await file.arrayBuffer()
    // 保留原始模板字节，供「完整复用结构与规划」导出时克隆；不解码媒体，内存友好
    pptStyle.rawTemplate = buf
    const res = await analyzePptxTemplate(buf, name)
    let coverBg = res.coverBg || ''
    if (coverBg && typeof document !== 'undefined') {
      try {
        coverBg = await compressImage(coverBg, { maxSide: 1600, quality: 0.84 })
      } catch {
        // 压缩失败时沿用原图
      }
    }
    Object.assign(pptStyle, {
      loaded: true,
      fileName: name,
      slideCount: res.slideCount,
      aspect: res.aspect,
      themeName: res.themeName || '',
      colors: res.colors || {},
      fonts: res.fonts || {},
      slides: res.slides || [],
      theme: res.theme,
      coverBg,
      // 仅当模板封面底色足够深（可承载白色标题）时才沿用
      coverColor: res.coverColor && hexLum(res.coverColor) < 0.4 ? res.coverColor : '',
      useTheme: true,
      useCover: !!coverBg || !!(res.coverColor && hexLum(res.coverColor) < 0.4),
      fullReuse: true,
      blueprint: null,
      useBlueprint: true,
    })
    await rebuildBlueprint(opts)
  } catch (e) {
    pptStyle.error = e?.message || String(e)
  } finally {
    pptStyle.loading = false
  }
}

export function clearPptStyle() {
  Object.assign(pptStyle, {
    loaded: false,
    loading: false,
    error: '',
    fileName: '',
    slideCount: 0,
    aspect: '',
    themeName: '',
    colors: {},
    fonts: {},
    slides: [],
    theme: null,
    coverBg: '',
    coverColor: '',
    useTheme: true,
    useCover: true,
    fullReuse: true,
    rawTemplate: null,
    blueprint: null,
    blueprintLoading: false,
    blueprintError: '',
    useBlueprint: true,
  })
}

/** 当前生效的写作思路（关闭套写开关时返回 null） */
export function pptBlueprint() {
  if (!pptStyle.loaded || !pptStyle.useBlueprint || !pptStyle.blueprint) return null
  return pptStyle.blueprint
}

/** 传给 buildDeck / buildAiDeck / buildPresentation / exportPptx 的风格参数 */
export function pptStyleOptions() {
  if (!pptStyle.loaded || !pptStyle.theme) return {}
  const out = {}
  // 完整复用模式由克隆引擎接管导出，pptxgenjs 的风格覆盖不再需要
  if (pptStyle.fullReuse && pptStyle.rawTemplate) return out
  if (pptStyle.useTheme) out.templateTheme = { ...pptStyle.theme }
  if (pptStyle.useCover) {
    if (pptStyle.coverBg) out.coverBg = pptStyle.coverBg
    if (pptStyle.coverColor) out.coverBgColor = pptStyle.coverColor
  }
  return out
}

/** 完整复用模式的导出参数 */
export function pptCloneOptions() {
  if (!pptStyle.loaded || !pptStyle.fullReuse || !pptStyle.rawTemplate) return null
  return {
    template: pptStyle.rawTemplate,
    fileName: pptStyle.fileName,
  }
}

/** 模板页序标题（供 AI 借鉴章节组织） */
export function pptStyleTemplateOutline() {
  if (!pptStyle.loaded) return []
  return (pptStyle.slides || [])
    .map((s) => s.title)
    .filter((t) => t && t.length >= 2 && !/^[\d\s./-]+$/.test(t))
    .slice(0, 12)
}
