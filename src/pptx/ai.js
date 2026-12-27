// 浏览器端 AI 客户端：所有请求经本机/自建代理转发到腾讯云 TokenHub
// API Key 不下发到浏览器；这里只保存模型、代理地址与是否自动生成等偏好

const CFG_KEY = 'sat_ai_cfg_v1'
const DEFAULT_MODEL = 'deepseek-v4.1-flash'

export const DEFAULT_AI_MODELS = [
  { id: 'deepseek-v4.1-flash', name: 'DeepSeek-V4.1-Flash', hint: '推荐 · 速度与质量均衡' },
  { id: 'deepseek-v4.1-flash-1214', name: 'DeepSeek-V4.1-Flash-1214', hint: '新版 Flash' },
  { id: 'deepseek-v4.1-flash-economy', name: 'DeepSeek-V4.1-Flash 经济版', hint: '省额度' },
  { id: 'deepseek-v4-pro-0813', name: 'DeepSeek-V4-Pro 0813', hint: '更强推理' },
  { id: 'hy4-flash', name: 'Hy4 flash', hint: '腾讯混元' },
  { id: 'hy4', name: 'Hy4', hint: '腾讯混元' },
  { id: 'glm-5.4', name: 'GLM-5.4', hint: '智谱' },
  { id: 'glm-5.3-flash', name: 'GLM-5.3-Flash', hint: '智谱 · 快' },
  { id: 'glm-5.3', name: 'GLM-5.3', hint: '智谱' },
  { id: 'kimi-k2.6', name: 'Kimi K2.6', hint: '长文写作' },
  { id: 'minimax-m4', name: 'MiniMax-M4', hint: '综合' },
  { id: 'step-5', name: 'Step 5', hint: '阶跃星辰' },
]

// 正文页数：0=自动；自定义值限制在 6-24（与提示词侧 clamp 保持一致）
const PAGE_PRESETS = [0, 10, 15, 20]
function normalizeTargetPages(v) {
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.max(6, Math.min(24, Math.round(n)))
}
const AUDIENCES = ['leadership', 'technical', 'procurement']
const TONES = ['standard', 'concise', 'detailed']

export function getAiConfig() {
  const fallback = { model: DEFAULT_MODEL, proxyBase: '', auto: true, targetPages: 0, audience: 'leadership', tone: 'standard', faithful: true }
  try {
    const raw = JSON.parse(localStorage.getItem(CFG_KEY) || '{}')
    return {
      model: typeof raw.model === 'string' && raw.model ? raw.model : fallback.model,
      proxyBase: typeof raw.proxyBase === 'string' ? raw.proxyBase.trim().replace(/\/+$/, '') : '',
      auto: raw.auto !== false,
      // 生成参数需跨刷新持久化：非法值回退到默认，保证提示词注入稳定
      targetPages: normalizeTargetPages(raw.targetPages),
      audience: AUDIENCES.includes(raw.audience) ? raw.audience : 'leadership',
      tone: TONES.includes(raw.tone) ? raw.tone : 'standard',
      faithful: raw.faithful !== false,
    }
  } catch {
    return fallback
  }
}

export function saveAiConfig(patch = {}) {
  const next = { ...getAiConfig(), ...patch }
  try {
    localStorage.setItem(CFG_KEY, JSON.stringify(next))
  } catch {
    // 无痕模式等场景写入失败时忽略
  }
  pushAiConfigToCloud()
  return next
}

let aiCfgPushTimer = null
function pushAiConfigToCloud() {
  clearTimeout(aiCfgPushTimer)
  aiCfgPushTimer = setTimeout(() => {
    const c = getAiConfig()
    fetch('/api/workspace/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aiConfig: { model: c.model, targetPages: c.targetPages, audience: c.audience, tone: c.tone, faithful: c.faithful, auto: c.auto } }),
    }).catch(() => {})
  }, 800)
}

/** 从云端拉取 AI 偏好并合并（不同步 proxyBase） */
export async function syncAiConfigFromCloud() {
  try {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 6000)
    const res = await fetch('/api/workspace/settings', { cache: 'no-store', signal: ctrl.signal })
    clearTimeout(t)
    if (!res.ok) return false
    const d = await res.json()
    if (!d?.ok || !d.aiConfig || typeof d.aiConfig !== 'object') return false
    const keys = Object.keys(d.aiConfig)
    if (!keys.length) return true
    const local = getAiConfig()
    try { localStorage.setItem(CFG_KEY, JSON.stringify({ ...local, ...d.aiConfig, proxyBase: local.proxyBase })) } catch {}
    return true
  } catch {
    return false
  }
}

function apiUrl(path, proxyBase) {
  const base = String(proxyBase || '').trim().replace(/\/+$/, '')
  return `${base}/api/ai/${path}`
}

async function readJson(res) {
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    return { ok: false, error: `代理返回了非 JSON 内容（HTTP ${res.status}）` }
  }
}

/** 检查代理与 Key 状态 */
export async function checkAiStatus(proxyBase = '') {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 8000)
  try {
    const res = await fetch(apiUrl('status', proxyBase), { signal: ctrl.signal, cache: 'no-store' })
    const data = await readJson(res)
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`)
    }
    return { ok: true, ...data }
  } catch (e) {
    const aborted = e?.name === 'AbortError'
    return {
      ok: false,
      error: aborted ? '连接 AI 代理超时' : '未检测到 AI 代理服务（/api/ai）',
      detail: e?.message || String(e),
    }
  } finally {
    clearTimeout(timer)
  }
}

/** 获取可用对话模型列表 */
export async function fetchAiModels(proxyBase = '') {
  try {
    const res = await fetch(apiUrl('models', proxyBase), { cache: 'no-store' })
    const data = await readJson(res)
    if (res.ok && data.ok && Array.isArray(data.models) && data.models.length) return data.models
  } catch {
    // 回退到内置清单
  }
  return DEFAULT_AI_MODELS
}

function explainHttpError(status, data) {
  const msg = data?.error || ''
  if (status === 401) return msg || 'TokenHub API Key 无效或未配置'
  if (status === 404) return '未找到 AI 代理接口（/api/ai）。本地请用 npm run serve 启动站点；线上部署请在 AI 设置中填写自建代理地址'
  if (status === 503) return msg || '服务端尚未配置 TOKENHUB_API_KEY'
  if (status === 429) return '请求过于频繁或模型额度不足，请稍后再试'
  return msg || `AI 代理返回 HTTP ${status}`
}

/**
 * 调用对话补全（经代理）
 * @param {{ model?: string, messages: Array<{role:string,content:string}>, maxTokens?: number, temperature?: number, json?: boolean, proxyBase?: string, timeoutMs?: number }} opts
 */
export async function aiChat(opts = {}) {
  const cfg = getAiConfig()
  const proxyBase = opts.proxyBase !== undefined ? opts.proxyBase : cfg.proxyBase
  const model = opts.model || cfg.model || DEFAULT_MODEL
  const timeoutMs = opts.timeoutMs || 180000

  // 传入 onDelta 回调时走流式接口，边生成边回调进度；失败自动回退非流式
  if (typeof opts.onDelta === 'function') {
    try {
      return await aiChatStream({ ...opts, model, proxyBase, timeoutMs })
    } catch {
      // 流式失败回退常规接口
    }
  }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(apiUrl('chat', proxyBase), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: ctrl.signal,
      body: JSON.stringify({
        model,
        messages: opts.messages,
        max_tokens: opts.maxTokens || 4096,
        temperature: opts.temperature === undefined ? 0.2 : opts.temperature,
        json: !!opts.json,
        ...(opts.noCache ? { cache: false } : {}),
      }),
    })
    const data = await readJson(res)
    if (!res.ok || !data.ok) throw new Error(explainHttpError(res.status, data))
    return { content: data.content || '', reasoning: data.reasoning || '', usage: data.usage || null, model: data.model || model, cached: !!data.cached }
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error('模型响应超时，请重试或换一个更快的模型')
    if (e instanceof TypeError) throw new Error('无法连接 AI 代理：请确认站点通过 npm run serve 启动，且网络可访问腾讯云 TokenHub')
    throw e
  } finally {
    clearTimeout(timer)
  }
}

async function aiChatStream(opts) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 180000)
  try {
    const res = await fetch(apiUrl('chat/stream', opts.proxyBase), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: ctrl.signal,
      body: JSON.stringify({
        model: opts.model,
        messages: opts.messages,
        max_tokens: opts.maxTokens || 4096,
        temperature: opts.temperature === undefined ? 0.2 : opts.temperature,
        json: !!opts.json,
      }),
    })
    if (!res.ok || !res.body) throw new Error('流式接口不可用')
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buf = ''
    let content = ''
    let reasoning = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })
      const lines = buf.split('\n')
      buf = lines.pop()
      for (const line of lines) {
        const s = line.trim()
        if (!s.startsWith('data:')) continue
        const d = s.slice(5).trim()
        if (!d || d === '[DONE]') continue
        try {
          const j = JSON.parse(d)
          if (j.content) content += j.content
          if (j.reasoning) reasoning += j.reasoning
          if (j.error) throw new Error(j.error)
          opts.onDelta({ content: j.content || '', reasoning: j.reasoning || '', fullText: content })
        } catch (e) {
          if (e?.message && !e.message.startsWith('Unexpected')) throw e
        }
      }
    }
    if (!content) throw new Error('流式返回为空')
    return { content, reasoning, usage: null, model: opts.model, streamed: true }
  } finally {
    clearTimeout(timer)
  }
}

/** 从模型输出中提取 JSON（容忍 Markdown 代码块或前后说明文字） */
export function parseJsonLoose(text) {
  let s = String(text || '').trim()
  if (!s) throw new Error('模型返回空内容')
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  try {
    return JSON.parse(s)
  } catch {
    // 截取第一个 { 到最后一个 }
    const start = s.indexOf('{')
    const end = s.lastIndexOf('}')
    if (start >= 0 && end > start) {
      const candidate = s.slice(start, end + 1)
      try {
        return JSON.parse(candidate)
      } catch {
        // 尝试去掉尾逗号
        try {
          return JSON.parse(candidate.replace(/,\s*([}\]])/g, '$1'))
        } catch {
          // 继续抛出
        }
      }
    }
    throw new Error('模型输出的 JSON 格式不正确，请重试')
  }
}
