// 腾讯云 TokenHub AI 代理（本地 Node 服务 / Vite 开发服务共用）
// 浏览器 -> /api/ai/* -> https://tokenhub.tencentmaas.com/v1
// API Key 只存在于服务端（环境变量 / .env / .env.local / .workbuddy/tencent-key.txt），不会返回给浏览器或进入构建产物

import fs from 'node:fs'
import path from 'node:path'

const DEFAULT_BASE = 'https://tokenhub.tencentmaas.com/v1'
const DEFAULT_MODEL = 'deepseek-v4.1-flash'

// 与「20 款模型免费体验包」对应的常用对话模型（界面下拉展示顺序）
export const CURATED_MODELS = [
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

function parseEnvFile(file) {
  const out = {}
  try {
    const text = fs.readFileSync(file, 'utf8')
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line)
      if (!m) continue
      let v = m[2].trim()
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
      out[m[1]] = v
    }
  } catch {
    // 文件不存在忽略
  }
  return out
}

/** 读取服务端配置：环境变量 > .env.local > .env > .workbuddy/tencent-key.txt */
export function loadAiServerConfig(rootDir = process.cwd()) {
  const envLocal = parseEnvFile(path.join(rootDir, '.env.local'))
  const envFile = parseEnvFile(path.join(rootDir, '.env'))
  let fileKey = ''
  for (const f of ['ai-key.txt', path.join('.workbuddy', 'tencent-key.txt')]) {
    try {
      const v = fs.readFileSync(path.join(rootDir, f), 'utf8').trim()
      if (v) {
        fileKey = v
        break
      }
    } catch {
      // 忽略
    }
  }
  const key = (process.env.TOKENHUB_API_KEY || envLocal.TOKENHUB_API_KEY || envFile.TOKENHUB_API_KEY || fileKey || '').trim()
  const base = (process.env.TOKENHUB_BASE_URL || envLocal.TOKENHUB_BASE_URL || envFile.TOKENHUB_BASE_URL || DEFAULT_BASE).replace(/\/+$/, '')
  return { key, base, defaultModel: DEFAULT_MODEL }
}

function sendJson(res, status, data, origin = '') {
  const body = JSON.stringify(data)
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  }
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-Request-ID'
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
    headers['Vary'] = 'Origin'
  }
  res.writeHead(status, headers)
  res.end(body)
}

async function readBody(req, limit = 3 * 1024 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('请求体过大（上限 3MB）')
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw) return {}
  try {
    return JSON.parse(raw)
  } catch {
    throw new Error('请求体不是合法 JSON')
  }
}

function friendlyUpstreamError(status, data) {
  const msg = data?.error?.message || data?.message || data?.error || ''
  if (status === 401 || data?.error?.code === '401002') return 'TokenHub API Key 无效或未配置，请检查服务端 Key'
  if (/quota|balance|insufficient|欠费|额度/i.test(String(msg))) return `模型额度不足或未开通：${msg}`.slice(0, 160)
  if (status === 404) return `模型不存在或不可用：${msg || 'not found'}`.slice(0, 160)
  if (status === 429) return '请求过于频繁或额度已用尽，请稍后再试'
  return `TokenHub 返回 ${status}：${String(msg || '未知错误').slice(0, 160)}`
}

/**
 * 创建 /api/ai/* 处理函数
 * @param {{ rootDir?: string, allowedOrigins?: string[] | null }} options allowedOrigins 为 null 时不校验来源（本地 127.0.0.1 服务）
 */
export function createAiHandler(options = {}) {
  const rootDir = options.rootDir || process.cwd()
  const allowedOrigins = options.allowedOrigins === undefined ? null : options.allowedOrigins
  const modelCache = { at: 0, models: null }

  function resolveCors(req) {
    const origin = req.headers.origin || ''
    if (!allowedOrigins) return { origin: origin || '', ok: true }
    if (!origin) return { origin: '', ok: true }
    if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) return { origin, ok: true }
    return { origin: '', ok: false }
  }

  async function upstream(pathname, init = {}) {
    const cfg = loadAiServerConfig(rootDir)
    if (!cfg.key) {
      const err = new Error('服务端未配置 TOKENHUB_API_KEY（.env / .env.local / .workbuddy/tencent-key.txt）')
      err.code = 'NO_KEY'
      throw err
    }
    const url = `${cfg.base}${pathname}`
    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${cfg.key}`,
        ...(init.headers || {}),
      },
      signal: init.signal || AbortSignal.timeout(150000),
    })
    let data = null
    try {
      data = await res.json()
    } catch {
      data = null
    }
    if (!res.ok) {
      const err = new Error(friendlyUpstreamError(res.status, data))
      err.status = res.status
      err.upstream = data
      throw err
    }
    return data
  }

  return async function handleAiRequest(req, res) {
    const url = new URL(req.url || '/', 'http://localhost')
    if (!url.pathname.startsWith('/api/ai/')) return false
    const route = url.pathname.slice('/api/ai/'.length)
    const cors = resolveCors(req)

    if (req.method === 'OPTIONS') {
      const headers = {
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Request-ID',
        'Access-Control-Max-Age': '86400',
      }
      if (cors.origin) headers['Access-Control-Allow-Origin'] = cors.origin
      res.writeHead(cors.ok ? 204 : 403, headers)
      res.end()
      return true
    }
    if (!cors.ok) {
      sendJson(res, 403, { ok: false, error: '当前来源未被允许访问该 AI 代理' })
      return true
    }

    try {
      if (route === 'status' && req.method === 'GET') {
        const cfg = loadAiServerConfig(rootDir)
        sendJson(
          res,
          200,
          {
            ok: true,
            hasKey: !!cfg.key,
            provider: 'tencent-tokenhub',
            defaultModel: cfg.defaultModel,
            models: CURATED_MODELS,
            error: cfg.key ? '' : '服务端尚未配置 TOKENHUB_API_KEY',
          },
          cors.origin,
        )
        return true
      }

      if (route === 'models' && req.method === 'GET') {
        if (modelCache.models && Date.now() - modelCache.at < 10 * 60 * 1000) {
          sendJson(res, 200, { ok: true, models: modelCache.models, source: 'cache' }, cors.origin)
          return true
        }
        try {
          const data = await upstream('/models', { method: 'GET', signal: AbortSignal.timeout(20000) })
          const online = new Map((data?.data || []).filter((m) => m.status !== 'offline').map((m) => [m.id, m]))
          const models = CURATED_MODELS.filter((m) => online.has(m.id)).map((m) => ({
            ...m,
            contextLength: online.get(m.id)?.context_length || 0,
          }))
          const list = models.length ? models : CURATED_MODELS
          modelCache.models = list
          modelCache.at = Date.now()
          sendJson(res, 200, { ok: true, models: list, source: 'live' }, cors.origin)
        } catch (e) {
          // 上游列表失败不影响使用内置清单
          sendJson(res, 200, { ok: true, models: CURATED_MODELS, source: 'builtin', warning: e.message }, cors.origin)
        }
        return true
      }

      if (route === 'chat' && req.method === 'POST') {
        const body = await readBody(req)
        const messages = Array.isArray(body.messages) ? body.messages.filter((m) => m && m.role && typeof m.content === 'string') : []
        if (!messages.length) {
          sendJson(res, 400, { ok: false, error: 'messages 不能为空' }, cors.origin)
          return true
        }
        const model = String(body.model || DEFAULT_MODEL).trim().slice(0, 80)
        const known = new Set(CURATED_MODELS.map((m) => m.id))
        if (!known.has(model)) {
          sendJson(res, 400, { ok: false, error: `不支持的模型：${model}` }, cors.origin)
          return true
        }
        const maxTokens = Math.max(64, Math.min(Number(body.max_tokens) || 4096, 12000))
        const temperature = typeof body.temperature === 'number' ? Math.max(0, Math.min(body.temperature, 1.2)) : 0.2
        const basePayload = {
          model,
          messages: messages.map((m) => ({ role: m.role, content: String(m.content) })),
          max_tokens: maxTokens,
          temperature,
          stream: false,
        }
        if (body.thinking === true) basePayload.thinking = { type: 'enabled' }
        if (body.json) basePayload.response_format = { type: 'json_object' }

        // 不同模型对 thinking / response_format 的支持不一致：先按最优参数请求，被上游拒绝时逐项降级重试
        const attempts = []
        if (body.thinking === true) {
          attempts.push(basePayload)
        } else {
          attempts.push({ ...basePayload, thinking: { type: 'disabled' } })
          attempts.push(basePayload)
        }
        if (body.json) attempts.push({ ...basePayload, response_format: undefined })

        let data = null
        let lastErr = null
        let idx = 0
        while (idx < attempts.length) {
          const payload = { ...attempts[idx++] }
          if (payload.response_format === undefined) delete payload.response_format
          try {
            data = await upstream('/chat/completions', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            })
            lastErr = null
            break
          } catch (e) {
            lastErr = e
            // 仅 400/422 参数类错误才降级重试；鉴权、额度、超时等直接抛出
            if (!(e.status === 400 || e.status === 422)) throw e
            const msg = String(e.message || '')
            if (/temperature/i.test(msg) && payload.temperature !== 1) {
              // 个别模型（如 Kimi 系列）只接受 temperature=1
              attempts.push({ ...payload, temperature: 1 })
              continue
            }
            const paramIssue = /thinking|response_format|json|reasoning|parameter|invalid|rejected|request/i.test(msg)
            if (!paramIssue) throw e
          }
        }
        if (lastErr) throw lastErr
        const choice = data?.choices?.[0]
        if (!choice?.message) {
          sendJson(res, 502, { ok: false, error: '模型未返回有效内容' }, cors.origin)
          return true
        }
        sendJson(
          res,
          200,
          {
            ok: true,
            content: choice.message.content || '',
            reasoning: choice.message.reasoning_content || '',
            finishReason: choice.finish_reason || '',
            usage: data.usage || null,
            model: data.model || model,
          },
          cors.origin,
        )
        return true
      }

      sendJson(res, 404, { ok: false, error: `未知接口：/api/ai/${route}` }, cors.origin)
      return true
    } catch (e) {
      const status = e.code === 'NO_KEY' ? 503 : e.status === 401 ? 401 : 502
      const msg = e.name === 'TimeoutError' || e.name === 'AbortError' ? '请求模型超时，请稍后重试或换更快的模型' : e.message || String(e)
      sendJson(res, status, { ok: false, error: msg }, cors.origin)
      return true
    }
  }
}
