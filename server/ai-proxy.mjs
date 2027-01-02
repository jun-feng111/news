// 腾讯云 TokenHub AI 代理（本地 Node 服务 / Vite 开发服务共用）
// 浏览器 -> /api/ai/* -> https://tokenhub.tencentmaas.com/v1
// API Key 只存在于服务端（环境变量 / .env / .env.local / .workbuddy/tencent-key.txt），不会返回给浏览器或进入构建产物

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import * as dbm from './db.mjs'

const DEFAULT_BASE = 'https://tokenhub.tencentmaas.com/v1'
const DEFAULT_MODEL = 'deepseek-v4.1-flash'
// 本地兜底模型（本机 Ollama 的 OpenAI 兼容接口）：云端额度不足/不可用时自动接管
const DEFAULT_LOCAL_BASE = 'http://127.0.0.1:11434/v1'
const DEFAULT_LOCAL_MODEL = 'qwen3.5:4b'
const LOCAL_MODEL_ID = 'local-qwen3.5-4b'
const LOCAL_TIMEOUT_MS = Number(process.env.LOCAL_AI_TIMEOUT_MS) || 170000
export const LOCAL_MODEL_ENTRY = {
  id: LOCAL_MODEL_ID,
  name: 'Qwen3.5-4B（本机 Ollama）',
  hint: '本地免费 · 云端额度不够时自动兜底',
}
const CACHE_TTL_MS = Number(process.env.AI_CACHE_TTL_MS) || 24 * 3600 * 1000
const MAX_CONCURRENCY = Number(process.env.AI_MAX_CONCURRENCY) || 4

// 简单并发信号量：2G 内存小机上避免多标签页同时打满上游限流
const semState = { active: 0, queue: [] }
async function runLimited(fn, maxConcurrent = MAX_CONCURRENCY) {
  if (semState.active >= maxConcurrent) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('AI 请求排队超时，请稍后重试')), 150000)
      semState.queue.push(() => { clearTimeout(timer); resolve() })
    })
  }
  semState.active++
  try {
    return await fn()
  } finally {
    semState.active--
    const next = semState.queue.shift()
    if (next) next()
  }
}

function safeDb(fn, fallback = null) {
  try { return fn() } catch { return fallback }
}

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
  const localBase = (process.env.LOCAL_AI_BASE_URL || envLocal.LOCAL_AI_BASE_URL || envFile.LOCAL_AI_BASE_URL || DEFAULT_LOCAL_BASE).replace(/\/+$/, '')
  const localModel = (process.env.LOCAL_AI_MODEL || envLocal.LOCAL_AI_MODEL || envFile.LOCAL_AI_MODEL || DEFAULT_LOCAL_MODEL).trim()
  const localFlag = String(process.env.LOCAL_AI_ENABLED || envLocal.LOCAL_AI_ENABLED || envFile.LOCAL_AI_ENABLED || '1').trim()
  const localEnabled = !/^(0|false|off|no)$/i.test(localFlag)
  return { key, base, defaultModel: DEFAULT_MODEL, localBase, localModel, localEnabled }
}

/** 探测本机 Ollama 是否在线且已安装目标模型（云端服务器访问不到本机 11434 时会快速返回 false） */
async function probeLocal(cfg, timeoutMs = 900) {
  if (!cfg?.localEnabled || !cfg.localModel) return false
  try {
    const res = await fetch(`${cfg.localBase}/models`, { signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) return false
    const data = await res.json().catch(() => null)
    const ids = (data?.data || []).map((m) => String(m.id || m.name || ''))
    const want = String(cfg.localModel)
    return ids.some((id) => id === want || id.split(':')[0] === want.split(':')[0])
  } catch {
    return false
  }
}

/** 判断云端失败是否属于「额度不够 / 限流 / 鉴权 / 服务异常 / 网络故障」——这些情况都值得切本地兜底 */
function isFallbackError(e) {
  if (!e) return false
  if (e.code === 'NO_KEY') return true
  const status = Number(e.status) || 0
  if (status === 401 || status === 402 || status === 403 || status === 429 || status >= 500) return true
  if (e.name === 'AbortError' || e.name === 'TimeoutError' || e instanceof TypeError) return true
  return /quota|balance|insufficient|欠费|额度|余额|用尽|rate.?limit|too many requests|overload/i.test(String(e.message || ''))
}

function buildLocalPayload(cfg, { messages, maxTokens, temperature, json, thinking, stream }) {
  const payload = {
    model: cfg.localModel,
    messages: messages.map((m) => ({ role: m.role, content: String(m.content) })),
    max_tokens: maxTokens,
    temperature,
    stream: !!stream,
  }
  // 本地 4B 默认关闭思考链（reasoning_effort=none）：响应更快，不把 token 耗在 Thinking 上
  if (!thinking) payload.reasoning_effort = 'none'
  if (json) payload.response_format = { type: 'json_object' }
  return payload
}

async function fetchLocal(cfg, payload) {
  let res
  try {
    res = await fetch(`${cfg.localBase}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(LOCAL_TIMEOUT_MS),
    })
  } catch (e) {
    const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError'
    const err = new Error(timedOut
      ? '本地模型响应超时，请缩短任务或稍后重试'
      : `无法连接本地 Ollama（${cfg.localBase}）：请确认 Ollama 已启动且已安装 ${cfg.localModel}`)
    err.localDown = true
    throw err
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    const msg = data?.error?.message || data?.message || data?.error || ''
    const err = new Error(`本地模型返回 ${res.status}：${String(msg || '未知错误').slice(0, 160)}`)
    err.status = res.status
    throw err
  }
  return res
}

/** 本地模型非流式对话；个别版本不认 response_format 时去掉重试一次 */
async function localChatJson(cfg, payload) {
  try {
    const res = await fetchLocal(cfg, payload)
    const data = await res.json().catch(() => null)
    if (!data) throw new Error('本地模型返回了非 JSON 内容')
    return data
  } catch (e) {
    if (e.status === 400 && payload.response_format && /format|json/i.test(String(e.message || ''))) {
      const retry = { ...payload }
      delete retry.response_format
      const res = await fetchLocal(cfg, retry)
      const data = await res.json().catch(() => null)
      if (!data) throw new Error('本地模型返回了非 JSON 内容')
      return data
    }
    throw e
  }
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

/** 模型清单末尾追加本机兜底模型（仅当本机 Ollama 在线且已安装该模型时出现） */
async function withLocalEntry(list, cfg) {
  const out = Array.isArray(list) ? list.slice() : []
  if (await probeLocal(cfg)) out.push(LOCAL_MODEL_ENTRY)
  return out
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
    const maxRetry = pathname === '/chat/completions' ? 2 : 0
    let lastErr = null
    for (let attempt = 0; attempt <= maxRetry; attempt++) {
      if (attempt > 0) await new Promise(r => setTimeout(r, attempt === 1 ? 1800 : 4500))
      const isStream = init.stream === true
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(new Error('timeout')), init.timeoutMs || 180000)
      try {
        const res = await fetch(url, {
          ...init,
          headers: {
            Authorization: `Bearer ${cfg.key}`,
            ...(init.headers || {}),
          },
          signal: init.signal || ctrl.signal,
        })
        if (isStream) {
          clearTimeout(timer)
          if (!res.ok) {
            const errData = await res.json().catch(() => null)
            const err = new Error(friendlyUpstreamError(res.status, errData))
            err.status = res.status
            if ((res.status === 429 || res.status >= 500) && attempt < maxRetry) { lastErr = err; continue }
            throw err
          }
          return res
        }
        let data = null
        try { data = await res.json() } catch { data = null }
        clearTimeout(timer)
        if (!res.ok) {
          const err = new Error(friendlyUpstreamError(res.status, data))
          err.status = res.status
          err.upstream = data
          if ((res.status === 429 || res.status >= 500) && attempt < maxRetry) { lastErr = err; continue }
          throw err
        }
        return data
      } catch (e) {
        clearTimeout(timer)
        lastErr = e
        const retryable = e.status === 429 || (e.status >= 500) || e.name === 'AbortError' || e.name === 'TimeoutError' || e instanceof TypeError
        if (!retryable || attempt >= maxRetry) throw e
      }
    }
    throw lastErr || new Error('上游请求失败')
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
        const localAvailable = await probeLocal(cfg)
        sendJson(
          res,
          200,
          {
            ok: true,
            hasKey: !!cfg.key,
            provider: 'tencent-tokenhub',
            defaultModel: cfg.defaultModel,
            models: CURATED_MODELS,
            local: { id: LOCAL_MODEL_ID, enabled: !!cfg.localEnabled, available: localAvailable, model: cfg.localModel },
            error: cfg.key ? '' : '服务端尚未配置 TOKENHUB_API_KEY',
          },
          cors.origin,
        )
        return true
      }

      if (route === 'models' && req.method === 'GET') {
        const cfg = loadAiServerConfig(rootDir)
        let list
        if (modelCache.models && Date.now() - modelCache.at < 10 * 60 * 1000) {
          list = modelCache.models
        } else {
          try {
            const data = await upstream('/models', { method: 'GET', signal: AbortSignal.timeout(20000) })
            const online = new Map((data?.data || []).filter((m) => m.status !== 'offline').map((m) => [m.id, m]))
            const models = CURATED_MODELS.filter((m) => online.has(m.id)).map((m) => ({
              ...m,
              contextLength: online.get(m.id)?.context_length || 0,
            }))
            list = models.length ? models : CURATED_MODELS
            modelCache.models = list
            modelCache.at = Date.now()
          } catch (e) {
            // 上游列表失败不影响使用内置清单
            list = CURATED_MODELS
            sendJson(res, 200, { ok: true, models: await withLocalEntry(list, cfg), source: 'builtin', warning: e.message }, cors.origin)
            return true
          }
        }
        sendJson(res, 200, { ok: true, models: await withLocalEntry(list, cfg), source: 'live' }, cors.origin)
        return true
      }

      if (route === 'stats' && req.method === 'GET') {
        const s = safeDb(() => dbm.getAiStats(rootDir), { ok: false, error: '数据库统计暂不可用' })
        sendJson(res, 200, s, cors.origin)
        return true
      }

      if (route === 'cache/clear' && req.method === 'POST') {
        safeDb(() => dbm.clearAiCache(rootDir))
        sendJson(res, 200, { ok: true }, cors.origin)
        return true
      }

      if ((route === 'chat' || route === 'chat/stream') && req.method === 'POST') {
        const body = await readBody(req)
        const messages = Array.isArray(body.messages) ? body.messages.filter((m) => m && m.role && typeof m.content === 'string') : []
        if (!messages.length) {
          sendJson(res, 400, { ok: false, error: 'messages 不能为空' }, cors.origin)
          return true
        }
        const model = String(body.model || DEFAULT_MODEL).trim().slice(0, 80)
        const known = new Set([...CURATED_MODELS.map((m) => m.id), LOCAL_MODEL_ID])
        if (!known.has(model)) {
          sendJson(res, 400, { ok: false, error: `不支持的模型：${model}` }, cors.origin)
          return true
        }
        const maxTokens = Math.max(64, Math.min(Number(body.max_tokens) || 4096, 12000))
        const temperature = typeof body.temperature === 'number' ? Math.max(0, Math.min(body.temperature, 1.2)) : 0.2
        const isStream = route === 'chat/stream' || body.stream === true
        const thinking = body.thinking === true
        const wantJson = !!body.json
        const useCache = !isStream && !thinking && body.cache !== false

        const cacheKey = crypto.createHash('sha256').update(JSON.stringify({
          model, messages: messages.map((m) => ({ role: m.role, content: String(m.content) })),
          maxTokens, temperature, json: wantJson, thinking,
        })).digest('hex')

        // 命中缓存：毫秒返回，不消耗上游 Token
        if (useCache) {
          const hit = safeDb(() => dbm.getAiCache(rootDir, cacheKey, CACHE_TTL_MS))
          if (hit) {
            safeDb(() => dbm.recordAiUsage(rootDir, {
              model, promptTokens: hit.usage?.prompt_tokens || 0, completionTokens: hit.usage?.completion_tokens || 0,
              totalTokens: hit.usage?.total_tokens || 0, cached: true, ok: true, durationMs: 5,
            }))
            sendJson(res, 200, hit, cors.origin)
            return true
          }
        }

        const t0 = Date.now()
        const basePayload = {
          model,
          messages: messages.map((m) => ({ role: m.role, content: String(m.content) })),
          max_tokens: maxTokens,
          temperature,
          stream: isStream,
        }
        if (thinking) basePayload.thinking = { type: 'enabled' }
        if (wantJson) basePayload.response_format = { type: 'json_object' }

        const attempts = []
        if (thinking) {
          attempts.push(basePayload)
        } else {
          attempts.push({ ...basePayload, thinking: { type: 'disabled' } })
          attempts.push(basePayload)
        }
        if (wantJson) attempts.push({ ...basePayload, response_format: undefined })

        const isLocalRequest = model === LOCAL_MODEL_ID
        const cfg = loadAiServerConfig(rootDir)
        if (isLocalRequest && !cfg.localEnabled) {
          sendJson(res, 400, { ok: false, error: '本地模型已在服务端关闭（LOCAL_AI_ENABLED）' }, cors.origin)
          return true
        }

        // 流式 SSE：直接把 TokenHub（或本机兜底模型）的增量转成简洁 JSON 事件流，边生成边显示
        if (isStream) {
          let lastErr = null
          let upRes = null
          let fallbackUsed = false
          let actualModel = model
          if (isLocalRequest) {
            // 手动选了本地模型：直接走 Ollama，不消耗云端额度
            actualModel = cfg.localModel
            upRes = await fetchLocal(cfg, buildLocalPayload(cfg, { messages, maxTokens, temperature, json: wantJson, thinking, stream: true }))
          } else {
            for (let idx = 0; idx < attempts.length; idx++) {
              const payload = { ...attempts[idx] }
              if (payload.response_format === undefined) delete payload.response_format
              try {
                upRes = await upstream('/chat/completions', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(payload),
                  stream: true,
                })
                lastErr = null
                break
              } catch (e) {
                lastErr = e
                if (!(e.status === 400 || e.status === 422)) break
                const msg = String(e.message || '')
                if (/temperature/i.test(msg) && payload.temperature !== 1) {
                  attempts.push({ ...payload, temperature: 1 })
                  continue
                }
                if (!/thinking|response_format|json|reasoning|parameter|invalid|rejected|request/i.test(msg)) break
              }
            }
            // 云端额度不足 / 限流 / 鉴权失败 / 超时：自动切到本机 Ollama 兜底
            if (!upRes && isFallbackError(lastErr) && cfg.localEnabled) {
              try {
                upRes = await fetchLocal(cfg, buildLocalPayload(cfg, { messages, maxTokens, temperature, json: wantJson, thinking, stream: true }))
                fallbackUsed = true
                actualModel = cfg.localModel
                lastErr = null
              } catch (le) {
                const err = new Error(`${lastErr?.message || '云端模型不可用'}；本地兜底也失败：${le.message}`)
                err.status = lastErr?.status
                err.code = lastErr?.code
                lastErr = err
              }
            }
          }
          if (!upRes || lastErr) throw (lastErr || new Error('模型未返回流式内容'))

          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            'Connection': 'keep-alive',
            ...(cors.origin ? { 'Access-Control-Allow-Origin': cors.origin } : {}),
          })
          if (fallbackUsed) res.write(`data: ${JSON.stringify({ fallback: true, model: actualModel })}\n\n`)
          let content = ''
          let usage = null
          let buf = ''
          const decoder = new TextDecoder()
          try {
            for await (const chunk of upRes.body) {
              buf += decoder.decode(chunk, { stream: true })
              const lines = buf.split('\n')
              buf = lines.pop()
              for (const line of lines) {
                const s = line.trim()
                if (!s.startsWith('data:')) continue
                const dataStr = s.slice(5).trim()
                if (!dataStr || dataStr === '[DONE]') continue
                try {
                  const j = JSON.parse(dataStr)
                  const delta = j.choices?.[0]?.delta || {}
                  const piece = delta.content || ''
                  const reason = delta.reasoning_content || delta.reasoning || ''
                  if (piece || reason) {
                    content += piece
                    res.write(`data: ${JSON.stringify({ content: piece, reasoning: reason })}\n\n`)
                  }
                  if (j.usage) usage = j.usage
                } catch {}
              }
            }
          } catch (e) {
            res.write(`data: ${JSON.stringify({ error: e.message || '流中断' })}\n\n`)
          }
          res.write('data: [DONE]\n\n')
          res.end()
          safeDb(() => dbm.recordAiUsage(rootDir, {
            model: actualModel, promptTokens: usage?.prompt_tokens || 0, completionTokens: usage?.completion_tokens || 0,
            totalTokens: usage?.total_tokens || (content ? Math.round(content.length / 2) : 0),
            cached: false, ok: !!content, durationMs: Date.now() - t0,
          }))
          return true
        }

        let data = null
        let lastErr = null
        let fallbackUsed = false
        let actualModel = model
        if (isLocalRequest) {
          // 手动选了本地模型：直接走 Ollama，不消耗云端额度
          actualModel = cfg.localModel
          data = await localChatJson(cfg, buildLocalPayload(cfg, { messages, maxTokens, temperature, json: wantJson, thinking, stream: false }))
        } else {
          try {
            let idx = 0
            while (idx < attempts.length) {
              const payload = { ...attempts[idx++] }
              if (payload.response_format === undefined) delete payload.response_format
              try {
                data = await runLimited(() => upstream('/chat/completions', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(payload),
                }))
                lastErr = null
                break
              } catch (e) {
                lastErr = e
                // 仅 400/422 参数类错误才降级重试；鉴权、额度、超时等交给外层本地兜底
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
          } catch (e) {
            lastErr = e
          }
          if (!data) {
            // 云端额度不足 / 限流 / 鉴权失败 / 超时：自动切到本机 Ollama 兜底
            if (lastErr && isFallbackError(lastErr) && cfg.localEnabled) {
              try {
                data = await localChatJson(cfg, buildLocalPayload(cfg, { messages, maxTokens, temperature, json: wantJson, thinking, stream: false }))
                fallbackUsed = true
                actualModel = cfg.localModel
                lastErr = null
              } catch (le) {
                const err = new Error(`${lastErr?.message || '云端模型不可用'}；本地兜底也失败：${le.message}`)
                err.status = lastErr?.status
                err.code = lastErr?.code
                lastErr = err
              }
            }
            if (lastErr) throw lastErr
          }
        }
        const choice = data?.choices?.[0]
        if (!choice?.message) {
          sendJson(res, 502, { ok: false, error: '模型未返回有效内容' }, cors.origin)
          return true
        }
        const out = {
          ok: true,
          content: choice.message.content || '',
          reasoning: choice.message.reasoning_content || choice.message.reasoning || '',
          finishReason: choice.finish_reason || '',
          usage: data.usage || null,
          model: actualModel || data.model || model,
          cached: false,
        }
        if (fallbackUsed) {
          out.fallback = true
          out.fallbackFrom = model
        }
        if (useCache && out.content && !fallbackUsed) safeDb(() => dbm.setAiCache(rootDir, cacheKey, out.model, out))
        safeDb(() => dbm.recordAiUsage(rootDir, {
          model: out.model,
          promptTokens: data.usage?.prompt_tokens || 0,
          completionTokens: data.usage?.completion_tokens || 0,
          totalTokens: data.usage?.total_tokens || 0,
          cached: false, ok: true, durationMs: Date.now() - t0,
        }))
        sendJson(res, 200, out, cors.origin)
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
