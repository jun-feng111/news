// 数据与云端同步 API（挂载到 /api/data/*、/api/state/*、/api/workspace/*）
// 全部基于 Node 内置 node:sqlite，零第三方服务；静态目录之外存库，重部署不丢数据

import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  searchArticles, getArticleDetail, getDataStats, listCategories,
  getKv, setKv, listHistoryRecords, saveHistoryRecord, deleteHistoryRecord, clearHistoryRecords,
} from './db.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDefault = path.resolve(__dirname, '..')

function sendJson(res, status, data, cacheControl = 'no-store') {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheControl,
  })
  res.end(body)
}

async function readJsonBody(req, limit = 4 * 1024 * 1024) {
  const chunks = []
  let size = 0
  for await (const c of req) {
    size += c.length
    if (size > limit) throw new Error('请求体过大')
    chunks.push(c)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw) return {}
  return JSON.parse(raw)
}

export function createDataApiHandler(options = {}) {
  const rootDir = options.rootDir || rootDefault
  let reindexJob = null // { pid, startedAt, done, code, summary, error }

  function startReindex({ prune = false } = {}) {
    if (reindexJob && !reindexJob.done) return { alreadyRunning: true, job: publicJob(reindexJob) }
    const script = path.join(rootDir, 'scripts', 'build-index.mjs')
    const args = [script]
    if (prune) args.push('--prune')
    const child = spawn(process.execPath, args, { cwd: rootDir, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] })
    const job = { pid: child.pid, startedAt: Date.now(), done: false, code: null, summary: '', error: '' }
    reindexJob = job
    child.stdout.on('data', d => { job.summary = (job.summary + d.toString('utf8')).slice(-2000) })
    child.stderr.on('data', d => { job.error = (job.error + d.toString('utf8')).slice(-1000) })
    child.on('close', code => { job.done = true; job.code = code; job.finishedAt = Date.now() })
    return { alreadyRunning: false, job: publicJob(job) }
  }

  function publicJob(j) {
    return { running: !j.done, startedAt: new Date(j.startedAt).toISOString(), done: j.done, code: j.code, summary: j.summary.trim().slice(-400), error: j.error.slice(-300) }
  }

  return async function handleDataApi(req, res) {
    const url = new URL(req.url || '/', 'http://localhost')
    const p = url.pathname
    const isTarget = p.startsWith('/api/data/') || p.startsWith('/api/state/') || p.startsWith('/api/workspace/')
    if (!isTarget) return false

    if (req.method === 'OPTIONS') {
      res.writeHead(204, { Allow: 'GET, POST, PUT, DELETE, OPTIONS' })
      res.end()
      return true
    }

    try {
      // ── 数据统计与检索 ──
      if (p === '/api/data/stats' && req.method === 'GET') {
        const stats = getDataStats(rootDir)
        const job = reindexJob ? { job: publicJob(reindexJob) } : {}
        sendJson(res, 200, { ...stats, ...job }, 'no-store')
        return true
      }

      if (p === '/api/data/categories' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, categories: listCategories(rootDir) }, 'no-cache')
        return true
      }

      if (p === '/api/data/articles' && req.method === 'GET') {
        const r = searchArticles(rootDir, {
          q: url.searchParams.get('q') || '',
          category: url.searchParams.get('category') || '',
          sort: url.searchParams.get('sort') || 'score',
          page: Number(url.searchParams.get('page')) || 1,
          size: Number(url.searchParams.get('size')) || 18,
          curatedOnly: url.searchParams.get('curated') === '1',
        })
        sendJson(res, 200, r, 'no-cache')
        return true
      }

      if (p.startsWith('/api/data/articles/') && req.method === 'GET') {
        const id = decodeURIComponent(p.slice('/api/data/articles/'.length)).replace(/[^a-zA-Z0-9_-]/g, '')
        if (!id) { sendJson(res, 400, { ok: false, error: '缺少 id' }); return true }
        const found = getArticleDetail(rootDir, id)
        if (found) {
          sendJson(res, 200, { ok: true, ...found, source: 'sqlite' }, 'public, max-age=60')
          return true
        }
        // 库里还没有（例如刚采集完未重建索引）：回退读磁盘 JSON
        const fullFile = path.join(rootDir, 'public', 'data', 'full', `${id}.json`)
        if (fs.existsSync(fullFile)) {
          const d = JSON.parse(fs.readFileSync(fullFile, 'utf8'))
          const zh = (d.contentZh || '').trim()
          sendJson(res, 200, {
            ok: true, source: 'file',
            article: { id, title: d.title || '', url: d.url || '' },
            body: zh || d.contentFull || '', isZh: !!zh,
          }, 'public, max-age=60')
          return true
        }
        sendJson(res, 404, { ok: false, error: '未找到该文章正文' })
        return true
      }

      if (p === '/api/data/policy' && req.method === 'GET') {
        const q = String(url.searchParams.get('q') || '').trim().slice(0, 60)
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 50))
        const items = q
          ? (await import('./db.mjs')).getDb(rootDir).db
              .prepare('SELECT raw FROM policy_items WHERE title LIKE ? OR summary LIKE ? ORDER BY published DESC LIMIT ?')
              .all(`%${q}%`, `%${q}%`, limit).map(r => JSON.parse(r.raw))
          : []
        sendJson(res, 200, { ok: true, count: items.length, items }, 'no-cache')
        return true
      }

      if (p === '/api/data/reindex' && req.method === 'POST') {
        const body = await readJsonBody(req)
        const r = startReindex({ prune: !!body.prune })
        sendJson(res, r.alreadyRunning ? 202 : 202, { ok: true, ...r })
        return true
      }

      // ── 收藏同步 ──
      if (p === '/api/state/favorites') {
        if (req.method === 'GET') {
          const ids = getKv(rootDir, 'favorites', [])
          sendJson(res, 200, { ok: true, ids: Array.isArray(ids) ? ids : [] })
          return true
        }
        if (req.method === 'PUT' || req.method === 'POST') {
          const body = await readJsonBody(req)
          let ids = getKv(rootDir, 'favorites', [])
          if (!Array.isArray(ids)) ids = []
          if (Array.isArray(body.ids)) {
            if (body.merge === true) {
              const set = new Set([...ids, ...body.ids.map(String)])
              ids = [...set].slice(-2000)
            } else {
              ids = body.ids.map(String).slice(0, 2000)
            }
          }
          setKv(rootDir, 'favorites', ids)
          sendJson(res, 200, { ok: true, ids })
          return true
        }
      }

      // ── 通用 KV（仅存非敏感偏好） ──
      if (p === '/api/state/kv') {
        const key = String(url.searchParams.get('key') || '')
        const allowed = ['theme', 'ui_pref']
        if (!allowed.includes(key)) { sendJson(res, 400, { ok: false, error: '不允许的 key' }); return true }
        if (req.method === 'GET') {
          sendJson(res, 200, { ok: true, key, value: getKv(rootDir, key, null) })
          return true
        }
        if (req.method === 'PUT') {
          const body = await readJsonBody(req)
          setKv(rootDir, key, body.value)
          sendJson(res, 200, { ok: true })
          return true
        }
      }

      // ── 方案历史云端同步（跨设备恢复） ──
      if (p === '/api/workspace/history') {
        if (req.method === 'GET') {
          const items = listHistoryRecords(rootDir)
          sendJson(res, 200, { ok: true, items })
          return true
        }
        if (req.method === 'POST') {
          const record = await readJsonBody(req, 6 * 1024 * 1024)
          if (!record || !record.id) { sendJson(res, 400, { ok: false, error: '缺少 id' }); return true }
          const items = saveHistoryRecord(rootDir, record)
          sendJson(res, 200, { ok: true, items })
          return true
        }
        if (req.method === 'DELETE') {
          const items = clearHistoryRecords(rootDir)
          sendJson(res, 200, { ok: true, items })
          return true
        }
      }

      if (p.startsWith('/api/workspace/history/') && req.method === 'DELETE') {
        const id = decodeURIComponent(p.slice('/api/workspace/history/'.length)).slice(0, 80)
        const items = deleteHistoryRecord(rootDir, id)
        sendJson(res, 200, { ok: true, items })
        return true
      }

      // ── AI 参数偏好同步（白名单字段，不同步 proxyBase 以免串环境） ──
      if (p === '/api/workspace/settings') {
        const pick = (s) => {
          if (!s || typeof s !== 'object') return {}
          const out = {}
          if (typeof s.model === 'string') out.model = s.model
          if (Number.isFinite(Number(s.targetPages))) out.targetPages = Number(s.targetPages)
          if (['leadership', 'technical', 'procurement'].includes(s.audience)) out.audience = s.audience
          if (['standard', 'concise', 'detailed'].includes(s.tone)) out.tone = s.tone
          if (typeof s.faithful === 'boolean') out.faithful = s.faithful
          if (typeof s.auto === 'boolean') out.auto = s.auto
          return out
        }
        if (req.method === 'GET') {
          sendJson(res, 200, { ok: true, aiConfig: getKv(rootDir, 'ai_settings', {}) })
          return true
        }
        if (req.method === 'PUT' || req.method === 'POST') {
          const body = await readJsonBody(req)
          const merged = { ...getKv(rootDir, 'ai_settings', {}), ...pick(body.aiConfig || body) }
          setKv(rootDir, 'ai_settings', merged)
          sendJson(res, 200, { ok: true, aiConfig: merged })
          return true
        }
      }

      // 一次拉全云端状态（启动同步用）
      if (p === '/api/workspace/sync' && req.method === 'GET') {
        const fav = getKv(rootDir, 'favorites', [])
        sendJson(res, 200, {
          ok: true,
          favorites: Array.isArray(fav) ? fav : [],
          history: listHistoryRecords(rootDir),
          aiConfig: getKv(rootDir, 'ai_settings', {}),
        })
        return true
      }

      sendJson(res, 404, { ok: false, error: '未知数据接口' })
      return true
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e?.message || String(e) })
      return true
    }
  }
}
