// 模板数据工具（纯函数，不依赖 pptxgenjs）：变量替换、页面解析与大纲摘要

const TOKEN_RE = /\{\{\s*(\w+)\s*\}\}/g

export const LAYOUT_LABELS = {
  cover: '封面',
  toc: '目录',
  section: '章节页',
  bullets: '要点',
  cards: '卡片',
  stats: '数据',
  table: '表格',
  compare: '对比',
  timeline: '流程',
  cases: '案例',
  imageText: '图文',
  imageLeft: '图文',
  gallery: '图集',
  map: '点位示意',
  closing: '结尾',
}

export function todayLabel() {
  const d = new Date()
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}

export function resolveValues(template, values = {}) {
  const out = {}
  for (const f of template.fields || []) {
    const v = values[f.key]
    out[f.key] = v !== undefined && v !== '' ? v : f.default || ''
  }
  for (const [k, v] of Object.entries(values || {})) {
    if (out[k] === undefined) out[k] = v
  }
  if (!out.date) out.date = todayLabel()
  return out
}

export function interpolate(value, vars) {
  if (typeof value !== 'string') return value
  return value.replace(TOKEN_RE, (_, key) => (vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : ''))
}

export function fillDeep(node, vars) {
  if (typeof node === 'string') return interpolate(node, vars)
  if (Array.isArray(node)) return node.map((n) => fillDeep(n, vars))
  if (node && typeof node === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(node)) out[k] = fillDeep(v, vars)
    return out
  }
  return node
}

export function resolvedPages(template, values = {}) {
  const vars = resolveValues(template, values)
  return template.pages.map((p) => fillDeep(p, vars))
}

/** 页面摘要，用于界面上的大纲预览 */
export function pageSummary(page) {
  switch (page.layout) {
    case 'cover':
      return [page.tag, page.subtitle, (page.highlights || []).map((h) => `${h.value} ${h.label}`).join(' · ')].filter(Boolean).join(' — ')
    case 'toc':
      return (page.items || []).map((i) => i.title).join(' · ')
    case 'section':
      return page.subtitle || ''
    case 'bullets':
      return (page.items || []).map((i) => (typeof i === 'string' ? i : i.title)).join(' · ')
    case 'cards':
      return (page.items || []).map((i) => i.title).join(' · ')
    case 'stats':
      return (page.items || []).map((i) => `${i.value} ${i.label}`).join(' · ')
    case 'table':
      return `${(page.headers || []).join(' / ')}（${(page.rows || []).length} 行）`
    case 'compare':
      return `${page.left?.title || '左'}  VS  ${page.right?.title || '右'}`
    case 'timeline':
      return (page.steps || []).map((s) => s.title).join(' → ')
    case 'cases':
      return (page.items || []).map((i) => i.name).join(' · ')
    case 'imageText':
    case 'imageLeft':
      return [...(page.items || []).map((i) => (typeof i === 'string' ? i : i.title)), page.caption || ''].filter(Boolean).join(' · ')
    case 'gallery':
      return (page.images || []).map((i) => i.caption || '图片').join(' · ')
    case 'map':
      return `点位 ${(page.points || []).length} 个${page.caption ? ` · ${page.caption}` : ''}`
    case 'closing':
      return page.subtitle || ''
    default:
      return page.title || ''
  }
}
