// 本地预览服务：静态站点 + /api/ai 代理（腾讯云 TokenHub）
// 启动：node serve.mjs  （默认 http://127.0.0.1:3220）

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createAiHandler } from './server/ai-proxy.mjs'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT) || 3220
// 云端发布时平台会注入 PORT，此时必须监听 0.0.0.0；本地直接运行时仍只监听 127.0.0.1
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
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
}

// 只暴露站点运行所需文件，避免把源码、密钥、工作目录暴露到浏览器
const PUBLIC_PREFIXES = ['/public/', '/assets/']

function resolveStatic(urlPath) {
  let p = decodeURIComponent(urlPath.split('?')[0])
  if (p === '/' || p === '') p = '/index.html'
  if (p === '/index.html' || p === '/favicon.ico') return path.join(ROOT, p)
  if (!PUBLIC_PREFIXES.some((pre) => p.startsWith(pre))) return null
  const file = path.resolve(ROOT, `.${p}`)
  if (!file.startsWith(path.resolve(ROOT, 'public'))) return null
  return file
}

const handleAi = createAiHandler({ rootDir: ROOT })

const server = http.createServer(async (req, res) => {
  try {
    if (req.url && req.url.startsWith('/api/ai/')) {
      await handleAi(req, res)
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Method Not Allowed')
      return
    }
    const filePath = resolveStatic(req.url || '/')
    if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Not found')
      return
    }
    const ext = path.extname(filePath).toLowerCase()
    const isHtml = ext === '.html'
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': isHtml ? 'no-cache, no-store, must-revalidate' : 'no-cache',
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    fs.createReadStream(filePath).pipe(res)
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(`Server error: ${e?.message || e}`)
  }
})

server.listen(PORT, HOST, () => {
  console.log(`Site: http://${HOST}:${PORT}/  (AI proxy: /api/ai)`)
})
