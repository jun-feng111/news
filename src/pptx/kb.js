// 前端知识库（RAG）辅助：与服务器 /api/kb 通信；纯静态托管或服务端不可用时静默返回 null，不影响原有功能

let statsCache = { at: 0, data: null }

export async function getKbStatsCached(force = false) {
  if (!force && statsCache.data && Date.now() - statsCache.at < 60000) return statsCache.data
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 2500)
    const resp = await fetch('/api/kb/stats', { signal: ctrl.signal })
    clearTimeout(timer)
    if (!resp.ok) return null
    const data = await resp.json()
    if (data && data.ok) {
      statsCache = { at: Date.now(), data }
      return data
    }
  } catch {}
  return null
}

/** 检索知识库，返回组装好的上下文文本与来源列表；无命中或后端不可用返回 null */
export async function fetchKbContext(query, { limit = 5, maxChars = 3800, timeoutMs = 4000 } = {}) {
  const q = String(query || '').trim()
  if (!q) return null
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    const resp = await fetch('/api/kb/context', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, limit, maxChars }),
      signal: ctrl.signal,
    })
    clearTimeout(timer)
    if (!resp.ok) return null
    const data = await resp.json()
    if (data?.ok && data.contextText && data.count > 0) return data
  } catch {}
  return null
}

export function buildKbPromptBlock(kbContext) {
  if (!kbContext?.contextText) return ''
  return [
    '',
    '────────────',
    '【知识库参考资料（RAG 检索自公司资料库）】',
    '以下是从公司知识库中检索到的相关资料，包含产品参数、公司实力、历史方案、竞品信息与落地案例：',
    kbContext.contextText,
    '使用规则：',
    '1) 若资料中包含与项目相关的产品参数、性能指标、真实案例数据或资质信息，优先在对应章节文案要点中采用；',
    '2) 引用了资料中的具体参数/案例时，在该条要点末尾用「（据：资料标题）」简短标注来源，便于售前核对；',
    '3) 知识库与甲方本次需求冲突时，以甲方本次需求和分析内容为准；知识库没有的信息绝不编造；',
    '4) 输出仍必须是严格合法的 JSON 大纲结构，来源标注直接写在 text 文本字段内即可。',
  ].join('\n')
}
