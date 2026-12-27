// 本地 / 服务器一体化服务：静态站点（gzip + ETag + 分级缓存）+ /api/ai 代理 + /api/data 检索与云同步 API
// 启动：node serve.mjs （默认 http://127.0.0.1:3220，云端通过 PORT / HOST / NEWS_DB_PATH 环境变量配置）

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { createAiHandler } from './server/ai-proxy.mjs'
import { createDataApiHandler } from './server/data-api.mjs'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT) || 3220
// 云端由 systemd EnvironmentFile 显式指定 HOST=127.0.0.1，仅对 Nginx 暴露
const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.pdf': 'application/pdf',
}

const PUBLIC_MAP = [
  { prefix: '/public/', dir: path.join(ROOT, 'public') },
  { prefix: '/assets/', dir: path.join(ROOT, 'assets') },
]
const BLOCKED_DATA_FILES = new Set(['processed-articles.json', 'raw-articles.json'])
const GZIP_TYPES = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.md'])

// 小型 gzip 内存缓存（上限 30MB），避免重复压缩热点文件
const gzCache = new Map()
const GZIP_CACHE_MAX = 30 * 1024 * 1024
let gzCacheBytes = 0

function getGz(filePath, raw, mtimeMs) {
  const key = `${filePath}:${raw.length}:${Math.floor(mtimeMs)}`
  const hit = gzCache.get(key)
  if (hit) return hit.buf
  const buf = zlib.gzipSync(raw, { level: 6 })
  while (gzCacheBytes + buf.length > GZIP_CACHE_MAX && gzCache.size) {
    const firstKey = gzCache.keys().next().value
    const first = gzCache.get(firstKey)
    gzCacheBytes -= first ? first.buf.length : 0
    gzCache.delete(firstKey)
  }
  gzCache.set(key, { buf })
  gzCacheBytes += buf.length
  return buf
}

function resolveStatic(urlPath) {
  let p
  try { p = decodeURIComponent((urlPath || '/').split('?')[0]) } catch { return null }
  if (p === '/' || p === '') p = '/index.html'
  if (p === '/index.html' || p === '/favicon.ico') return { file: path.join(ROOT, p) }
  for (const m of PUBLIC_MAP) {
    if (!p.startsWith(m.prefix)) continue
    const baseName = path.basename(p)
    if (baseName.startsWith('.') || baseName.endsWith('.bak.json') || BLOCKED_DATA_FILES.has(baseName)) return null
    const file = path.resolve(ROOT, `.${p}`)
    if (!file.startsWith(m.dir + path.sep) && file !== m.dir) return null
    return { file }
  }
  return null
}

function cacheHeaderFor(p) {
  if (p === '/' || p.endsWith('.html')) return 'no-cache'
  if (p.startsWith('/assets/')) return 'public, max-age=604800, immutable'
  if (p.startsWith('/public/data/full/')) return 'public, max-age=86400'
  if (p.endsWith('.json')) return 'no-cache'
  return 'public, max-age=86400'
}

const handleAi = createAiHandler({ rootDir: ROOT })
const handleDataApi = createDataApiHandler({ rootDir: ROOT })

const server = http.createServer(async (req, res) => {
  try {
    const url = req.url || '/'
    if (url.startsWith('/api/data/') || url.startsWith('/api/state/') || url.startsWith('/api/workspace/') || url.startsWith('/api/kb/')) {
      await handleDataApi(req, res)
      return
    }
    if (url.startsWith('/api/ai/')) {
      await handleAi(req, res)
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Method Not Allowed')
      return
    }
    const resolved = resolveStatic(url)
    if (!resolved || !fs.existsSync(resolved.file) || !fs.statSync(resolved.file).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Not found')
      return
    }
    const { file } = resolved
    const st = fs.statSync(file)
    const ext = path.extname(file).toLowerCase()
    const etag = `W/"${st.size}-${Math.floor(st.mtimeMs)}"`
    const cacheControl = cacheHeaderFor(url.split('?')[0])
    const commonHeaders = { ETag: etag, 'Cache-Control': cacheControl, Vary: 'Accept-Encoding' }

    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, commonHeaders)
      res.end()
      return
    }

    const raw = fs.readFileSync(file)
    const acceptGz = /\bgzip\b/.test(req.headers['accept-encoding'] || '')
    if (acceptGz && GZIP_TYPES.has(ext) && raw.length > 1024) {
      const body = getGz(file, raw, st.mtimeMs)
      res.writeHead(200, { ...commonHeaders, 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Encoding': 'gzip', 'Content-Length': body.length })
      if (req.method === 'HEAD') res.end()
      else res.end(body)
      return
    }
    res.writeHead(200, { ...commonHeaders, 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': raw.length })
    if (req.method === 'HEAD') res.end()
    else res.end(raw)
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(`Server error: ${e?.message || e}`)
  }
})

server.listen(PORT, HOST, () => {
  console.log(`Site: http://${HOST}:${PORT}/  (AI: /api/ai, Data: /api/data, Sync: /api/workspace)`)
})
