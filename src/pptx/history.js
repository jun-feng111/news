// 本地方案历史：只保存在浏览器 localStorage，不上传任何数据 / 图片 / 文档原文
// 最多保留 12 条；图片体积较大，历史只保留文本分析结果与大纲，恢复后需要重新上传图片素材。

const KEY = 'sat_decks_history_v1'
const MAX = 12

export function listHistory() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}

function persist(items) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items))
    return true
  } catch {
    return false
  }
}

/**
 * 保存一份方案快照
 * @param {{ plan: object, outline: object|null, sourceName: string, rawText: string, imageCount: number, mode: string, genParams?: object }} item
 */
export function saveHistory(item) {
  const plan = item?.plan || {}
  const meta = plan.meta || {}
  const record = {
    id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    savedAt: new Date().toISOString(),
    projectName: meta.projectName || '未命名方案',
    clientName: meta.clientName || '',
    domainLabel: meta.domainLabel || '',
    sourceName: item.sourceName || '',
    mode: item.mode || 'local',
    pageCount: item.pageCount || 0,
    imageCount: item.imageCount || 0,
    // 生成参数随方案一起保存，恢复后继续编辑时保持同一套口径
    genParams: item.genParams ? JSON.parse(JSON.stringify(item.genParams)) : null,
    // 完整分析结果与大纲，恢复后可继续编辑/重新导出；rawText 截断避免 localStorage 超限
    plan: JSON.parse(JSON.stringify(plan)),
    outline: item.outline ? JSON.parse(JSON.stringify(item.outline)) : null,
    rawText: String(item.rawText || '').slice(0, 24000),
  }
  const items = [record, ...listHistory().filter((x) => x.id !== record.id)].slice(0, MAX)
  return { ok: persist(items), record, items }
}

export function removeHistory(id) {
  const items = listHistory().filter((x) => x.id !== id)
  return persist(items)
}

export function clearHistory() {
  return persist([])
}
