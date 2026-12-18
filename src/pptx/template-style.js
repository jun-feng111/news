// 上传的 PPT 模板风格：跨「文档智能生成 / 模板直出」共享的响应式状态
import { reactive } from 'vue'
import { analyzePptxTemplate, hexLum } from './ppttpl.js'
import { compressImage } from './assets.js'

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
})

export async function loadPptStyle(file) {
  if (!file) return
  const name = file.name || '模板.pptx'
  if (!/\.pptx$/i.test(name)) {
    pptStyle.error = '请上传 .pptx 格式的 PowerPoint 模板（旧版 .ppt 请先在 PowerPoint / WPS 中另存为 .pptx）'
    return
  }
  if (file.size > 60 * 1024 * 1024) {
    pptStyle.error = '模板文件超过 60MB，请压缩或精简后再上传'
    return
  }
  pptStyle.loading = true
  pptStyle.error = ''
  try {
    const buf = await file.arrayBuffer()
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
    })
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
  })
}

/** 传给 buildDeck / buildAiDeck / buildPresentation / exportPptx 的风格参数 */
export function pptStyleOptions() {
  if (!pptStyle.loaded || !pptStyle.theme) return {}
  const out = {}
  if (pptStyle.useTheme) out.templateTheme = { ...pptStyle.theme }
  if (pptStyle.useCover) {
    if (pptStyle.coverBg) out.coverBg = pptStyle.coverBg
    if (pptStyle.coverColor) out.coverBgColor = pptStyle.coverColor
  }
  return out
}

/** 模板页序标题（供 AI 借鉴章节组织） */
export function pptStyleTemplateOutline() {
  if (!pptStyle.loaded) return []
  return (pptStyle.slides || [])
    .map((s) => s.title)
    .filter((t) => t && t.length >= 2 && !/^[\d\s./-]+$/.test(t))
    .slice(0, 12)
}
