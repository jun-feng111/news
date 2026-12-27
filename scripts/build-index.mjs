// 构建 / 增量更新 SQLite 全文索引
// 数据源：
//   1. articles-lite.json（当前精选，curated=1）
//   2. processed-articles.json（AI 处理过的文章，含摘要评分）
//   3. public/data/full/*.json（历史正文，meta 里的正文 + 尚未进列表的历史正文，统一入 FTS5 索引）
//   4. policy-daily.json + policy-daily-history.json（政策日报独立表）
// --prune：把已被 SQLite 收录但不在精选列表中的孤儿 full/*.json 移到 ../.trash-full-<日期>/（静态目录减负，全文搜索不受影响）

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  upsertArticlesBatch, getArticleFileStateMap, markAllUncurated,
  replacePolicyItems, setMeta, getDb, getArticleBodyRow,
} from '../server/db.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function readJsonSafe(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}

function bodyOf(a) {
  const zh = String(a.contentZh || '').trim()
  return { text: zh || String(a.contentFull || a.content || a.summary || ''), isZh: !!zh }
}

function flattenPolicyHistory(hist) {
  const out = []
  const arr = Array.isArray(hist) ? hist : (Array.isArray(hist?.history) ? hist.history : (Array.isArray(hist?.items) ? hist.items : []))
  for (const entry of arr) {
    if (Array.isArray(entry?.items)) {
      for (const p of entry.items) out.push({ ...p, published: p.published || p.date || entry.date || entry.published || '' })
    } else if (entry && typeof entry === 'object') {
      out.push(entry)
    }
  }
  return out
}

export function buildIndex(rootDir = process.cwd(), { prune = false } = {}) {
  const t0 = Date.now()
  const dataDir = path.join(rootDir, 'public', 'data')
  const fullDir = path.join(dataDir, 'full')

  const lite = readJsonSafe(path.join(dataDir, 'articles-lite.json'), [])
  const processed = readJsonSafe(path.join(dataDir, 'processed-articles.json'), [])
  const liteList = Array.isArray(lite) ? lite : []
  const procList = Array.isArray(processed) ? processed : []

  const curatedIds = new Set(liteList.map(a => String(a.id)))
  const procMap = new Map()
  for (const a of procList) procMap.set(String(a.id), a)
  const metaMap = new Map()
  for (const a of liteList) metaMap.set(String(a.id), a)

  markAllUncurated(rootDir)
  const stateMap = getArticleFileStateMap(rootDir)

  const pending = []
  const queueUpsert = (row) => { pending.push(row) }
  const flush = () => {
    for (let i = 0; i < pending.length; i += 400) upsertArticlesBatch(rootDir, pending.slice(i, i + 400))
    pending.length = 0
  }

  // 1) 精选 + processed 元数据优先写库（正文读对应 full 文件，增量复用已入库正文）
  const filesOnDisk = new Set()
  if (fs.existsSync(fullDir)) {
    for (const f of fs.readdirSync(fullDir)) {
      if (f.endsWith('.json')) filesOnDisk.add(f.slice(0, -5))
    }
  }

  for (const a of procList) {
    const id = String(a.id)
    if (!metaMap.has(id)) metaMap.set(id, a)
  }

  let scanned = 0
  for (const [id, m] of metaMap) {
    const fullPath = path.join(fullDir, `${id}.json`)
    let bodyText = ''
    let isZh = 0
    let bSize = 0
    let bMtime = 0
    const prev = stateMap.get(id)
    if (fs.existsSync(fullPath)) {
      const st = fs.statSync(fullPath)
      bSize = st.size
      bMtime = Math.floor(st.mtimeMs)
      const cachedOk = prev && prev.size === bSize && prev.mtime === bMtime
      if (cachedOk) {
        // 正文未变，只更新元数据字段：直接保留旧 body（查一次库）
        const row = getArticleBodyRow(rootDir, id)
        if (row) { bodyText = row.body; isZh = row.has_zh }
      }
      if (!bodyText) {
        const fd = readJsonSafe(fullPath, {})
        const b = bodyOf({ ...m, ...fd })
        bodyText = b.text
        isZh = b.isZh ? 1 : 0
      }
    } else {
      const b = bodyOf(m)
      bodyText = b.text
      isZh = b.isZh ? 1 : 0
    }
    queueUpsert({
      id, title: m.title || '', summary: m.summary || '', url: m.url || '',
      source: m.source || '', category: m.category || '综合', published: m.published || '',
      score: Number(m.score) || 50, tags: m.tags || [],
      body: bodyText, hasZh: isZh, bodySize: bSize, bodyMtime: bMtime, curated: curatedIds.has(id),
    })
    scanned++
  }
  flush()

  // 2) 其余历史正文文件（metaMap 中没有的）：增量入库，保证 2.8 万篇正文都能搜到
  let histAdded = 0
  for (const id of filesOnDisk) {
    if (metaMap.has(id)) continue
    const fullPath = path.join(fullDir, `${id}.json`)
    const st = fs.statSync(fullPath)
    const bSize = st.size
    const bMtime = Math.floor(st.mtimeMs)
    const prev = stateMap.get(id)
    if (prev && prev.size === bSize && prev.mtime === bMtime) continue
    const d = readJsonSafe(fullPath, null)
    if (!d || !d.title) continue
    const b = bodyOf(d)
    queueUpsert({
      id, title: d.title || '', summary: (d.contentZh || d.contentFull || '').slice(0, 180).trim(),
      url: d.url || '', source: '历史收录', category: '历史', published: '',
      score: 50, tags: [], body: b.text, hasZh: b.isZh, bodySize: bSize, bodyMtime: bMtime, curated: false,
    })
    histAdded++
    if (pending.length >= 800) flush()
  }
  flush()

  // 3) 政策日报索引
  const pd = readJsonSafe(path.join(dataDir, 'policy-daily.json'), { items: [] })
  const histRaw = readJsonSafe(path.join(dataDir, 'policy-daily-history.json'), [])
  const pItems = []
  const seenP = new Set()
  const pushPolicy = (p, fallbackDate = '') => {
    if (!p || !p.title) return
    const id = String(p.id || p.url || ('p_' + Buffer.from(String(p.title)).toString('base64url').slice(0, 24)))
    if (seenP.has(id)) return
    seenP.add(id)
    pItems.push({
      id, title: p.title, summary: p.summary || p.digest || '', url: p.url || '',
      source: p.source || p.agency || '', published: p.published || p.date || fallbackDate || '',
      relevance: p.relevance || p.category || '', tags: p.tags || (p.category ? [p.category] : []), raw: p,
    })
  }
  for (const p of (pd.items || [])) pushPolicy(p, pd.date || pd.updated || '')
  for (const p of flattenPolicyHistory(histRaw)) pushPolicy(p)
  replacePolicyItems(rootDir, pItems)

  // 4) 孤儿正文移出静态目录（已存于 SQLite，不影响全文检索与详情查看）
  let pruned = 0
  if (prune && fs.existsSync(fullDir)) {
    const keepIds = new Set(metaMap.keys())
    const trashDir = path.join(rootDir, '.data', `trash-full-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`)
    for (const id of filesOnDisk) {
      if (keepIds.has(id)) continue
      // 已确认在 SQLite 有正文才移动
      const has = getDb(rootDir).db.prepare("SELECT 1 FROM articles WHERE id = ? AND body != ''").get(id)
      if (!has) continue
      fs.mkdirSync(trashDir, { recursive: true })
      fs.renameSync(path.join(fullDir, `${id}.json`), path.join(trashDir, `${id}.json`))
      pruned++
    }
    if (pruned) fs.chmodSync(trashDir, 0o700)
  }

  const ms = Date.now() - t0
  const summary = `扫描 ${scanned} 篇精选/元数据 + 新增历史正文 ${histAdded} 篇，政策 ${pItems.length} 条，孤儿归档 ${pruned} 个，耗时 ${(ms / 1000).toFixed(1)}s`
  setMeta(rootDir, 'last_index_summary', summary)
  setMeta(rootDir, 'last_index_at', new Date().toISOString())
  return { ok: true, metaCount: scanned, historyAdded: histAdded, policyCount: pItems.length, pruned, durationMs: ms, summary }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rootDir = process.cwd()
  const prune = process.argv.includes('--prune')
  const res = buildIndex(rootDir, { prune })
  console.log('[build-index]', res.summary)
  console.log(JSON.stringify({ ok: res.ok, metaCount: res.metaCount, historyAdded: res.historyAdded, policyCount: res.policyCount, pruned: res.pruned }))
}
