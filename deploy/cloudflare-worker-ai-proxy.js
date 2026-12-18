// 可选：把 AI 代理部署到 Cloudflare Workers，让 GitHub Pages 线上站点也能用 AI
// 部署步骤见同目录 README-AI-PROXY.md
// 环境变量（在 Worker 设置中配置）：
//   TOKENHUB_API_KEY   腾讯云 TokenHub 的 API Key（Secret）
//   ALLOWED_ORIGINS    允许访问的站点来源，逗号分隔，例如 https://jun-feng111.github.io
// 部署后，在网站「方案工坊 → 文档智能生成 → AI 设置」里填写 Worker 地址即可

const DEFAULT_BASE = 'https://tokenhub.tencentmaas.com/v1'
const CURATED_MODELS = [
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
  { id: 'kimi-k2.7-code', name: 'Kimi K2.7 Code', hint: '代码/结构化' },
  { id: 'minimax-m4', name: 'MiniMax-M4', hint: '综合' },
  { id: 'step-5', name: 'Step 5', hint: '阶跃星辰' },
  { id: 'mimo-v2.6-flash', name: 'MiMo-V2.6-Flash', hint: '小米 · 快' },
]

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Request-ID',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(origin ? corsHeaders(origin) : {}),
    },
  })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/ai/')) {
      return new Response('AI proxy is running. Use /api/ai/status', { status: 200 })
    }
    const allowed = String(env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const origin = request.headers.get('Origin') || ''
    const originOk = !allowed.length || !origin || allowed.includes('*') || allowed.includes(origin)
    const allowOrigin = originOk ? origin || (allowed[0] || '') : ''

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: originOk ? 204 : 403, headers: originOk && allowOrigin ? corsHeaders(allowOrigin) : {} })
    }
    if (!originOk) return json({ ok: false, error: '当前来源未被允许访问该 AI 代理' }, 403, '')

    const route = url.pathname.slice('/api/ai/'.length)
    const key = String(env.TOKENHUB_API_KEY || '').trim()
    const base = String(env.TOKENHUB_BASE_URL || DEFAULT_BASE).replace(/\/+$/, '')

    if (route === 'status') {
      return json(
        {
          ok: true,
          hasKey: !!key,
          provider: 'tencent-tokenhub',
          defaultModel: 'deepseek-v4.1-flash',
          models: CURATED_MODELS,
          error: key ? '' : 'Worker 尚未配置 TOKENHUB_API_KEY',
        },
        200,
        allowOrigin,
      )
    }

    if (!key) return json({ ok: false, error: 'Worker 尚未配置 TOKENHUB_API_KEY' }, 503, allowOrigin)

    if (route === 'models') {
      try {
        const res = await fetch(`${base}/models`, { headers: { Authorization: `Bearer ${key}` } })
        const data = await res.json()
        const online = new Map((data?.data || []).filter((m) => m.status !== 'offline').map((m) => [m.id, m]))
        const models = CURATED_MODELS.filter((m) => online.has(m.id)).map((m) => ({ ...m, contextLength: online.get(m.id)?.context_length || 0 }))
        return json({ ok: true, models: models.length ? models : CURATED_MODELS, source: 'live' }, 200, allowOrigin)
      } catch (e) {
        return json({ ok: true, models: CURATED_MODELS, source: 'builtin', warning: String(e?.message || e) }, 200, allowOrigin)
      }
    }

    if (route === 'chat' && request.method === 'POST') {
      let body
      try {
        body = await request.json()
      } catch {
        return json({ ok: false, error: '请求体不是合法 JSON' }, 400, allowOrigin)
      }
      const messages = Array.isArray(body.messages) ? body.messages.filter((m) => m && m.role && typeof m.content === 'string') : []
      if (!messages.length) return json({ ok: false, error: 'messages 不能为空' }, 400, allowOrigin)
      const model = String(body.model || 'deepseek-v4.1-flash').trim()
      if (!CURATED_MODELS.some((m) => m.id === model)) return json({ ok: false, error: `不支持的模型：${model}` }, 400, allowOrigin)
      const payload = {
        model,
        messages: messages.map((m) => ({ role: m.role, content: String(m.content) })),
        max_tokens: Math.max(64, Math.min(Number(body.max_tokens) || 4096, 12000)),
        temperature: typeof body.temperature === 'number' ? Math.max(0, Math.min(body.temperature, 1.2)) : 0.2,
        stream: false,
        thinking: { type: 'disabled' },
      }
      if (body.json) payload.response_format = { type: 'json_object' }
      try {
        const res = await fetch(`${base}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const data = await res.json().catch(() => null)
        if (!res.ok) {
          const msg = data?.error?.message || data?.message || `TokenHub 返回 ${res.status}`
          return json({ ok: false, error: res.status === 401 ? 'TokenHub API Key 无效或未配置' : String(msg).slice(0, 200) }, res.status === 401 ? 401 : 502, allowOrigin)
        }
        const choice = data?.choices?.[0]
        if (!choice?.message) return json({ ok: false, error: '模型未返回有效内容' }, 502, allowOrigin)
        return json(
          {
            ok: true,
            content: choice.message.content || '',
            reasoning: choice.message.reasoning_content || '',
            finishReason: choice.finish_reason || '',
            usage: data.usage || null,
            model: data.model || model,
          },
          200,
          allowOrigin,
        )
      } catch (e) {
        return json({ ok: false, error: `调用 TokenHub 失败：${String(e?.message || e).slice(0, 160)}` }, 502, allowOrigin)
      }
    }

    return json({ ok: false, error: `未知接口：/api/ai/${route}` }, 404, allowOrigin)
  },
}
