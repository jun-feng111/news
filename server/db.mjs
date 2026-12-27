// SQLite 数据层（使用 Node 22 内置 node:sqlite，无需第三方原生编译）
// 数据库存放在静态目录之外（默认 <rootDir>/.data/news.db，服务器上由 NEWS_DB_PATH 指定到 /var/lib/news/news.db）
// 包含：文章元数据 + 全文检索（FTS5 trigram，短词自动回退 LIKE）、政策日报索引、
//       收藏/偏好 KV、方案历史云端同步、AI 响应缓存与调用用量统计

import fs from 'node:fs'
import path from 'node:path'

let cached = null // { file, db, stmts }

export function resolveDbFile(rootDir = process.cwd()) {
  return process.env.NEWS_DB_PATH
    ? path.resolve(process.env.NEWS_DB_PATH)
    : path.join(rootDir, '.data', 'news.db')
}

export function getDb(rootDir = process.cwd()) {
  const file = resolveDbFile(rootDir)
  if (cached && cached.file === file) return cached
  if (cached) {
    try { cached.db.close() } catch {}
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const { DatabaseSync } = requireNodeSqlite()
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA synchronous = NORMAL;')
  db.exec('PRAGMA busy_timeout = 5000;')
  db.exec('PRAGMA foreign_keys = OFF;')
  initSchema(db)
  cached = { file, db, stmts: {} }
  return cached
}

// ESM 环境下同步 require 内置模块
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
function requireNodeSqlite() {
  return require('node:sqlite')
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS articles (
      rid INTEGER PRIMARY KEY,
      id TEXT UNIQUE,
      title TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '综合',
      published TEXT NOT NULL DEFAULT '',
      score REAL NOT NULL DEFAULT 50,
      tags TEXT NOT NULL DEFAULT '[]',
      body TEXT NOT NULL DEFAULT '',
      has_zh INTEGER NOT NULL DEFAULT 0,
      body_size INTEGER NOT NULL DEFAULT 0,
      body_mtime INTEGER NOT NULL DEFAULT 0,
      curated INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_articles_cat ON articles(category);
    CREATE INDEX IF NOT EXISTS idx_articles_pub ON articles(published DESC);
    CREATE INDEX IF NOT EXISTS idx_articles_score ON articles(score DESC);
    CREATE INDEX IF NOT EXISTS idx_articles_curated ON articles(curated);

    CREATE VIRTUAL TABLE IF NOT EXISTS articles_fts USING fts5(
      title_bi, body_bi, tokenize='unicode61'
    );

    CREATE TABLE IF NOT EXISTS policy_items (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      published TEXT NOT NULL DEFAULT '',
      relevance TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      raw TEXT NOT NULL DEFAULT '{}'
    );
    CREATE INDEX IF NOT EXISTS idx_policy_pub ON policy_items(published DESC);

    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS history (
      id TEXT PRIMARY KEY,
      saved_at TEXT NOT NULL DEFAULT '',
      project_name TEXT NOT NULL DEFAULT '',
      data TEXT NOT NULL DEFAULT '{}'
    );
    CREATE INDEX IF NOT EXISTS idx_history_saved ON history(saved_at DESC);

    CREATE TABLE IF NOT EXISTS ai_cache (
      k TEXT PRIMARY KEY,
      model TEXT NOT NULL DEFAULT '',
      response TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL DEFAULT 0,
      hits INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_ai_cache_time ON ai_cache(created_at);

    CREATE TABLE IF NOT EXISTS ai_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      model TEXT NOT NULL DEFAULT '',
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      cached INTEGER NOT NULL DEFAULT 0,
      ok INTEGER NOT NULL DEFAULT 1,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      error TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_ai_usage_ts ON ai_usage(ts);

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );
  `)
}

function prep(sql) {
  // 每次 prepare 开销很小，但缓存常用语句更稳
  const c = cached
  if (!c.stmts[sql]) c.stmts[sql] = c.db.prepare(sql)
  return c.stmts[sql]
}

function toRow(r) {
  return {
    id: r.id,
    title: r.title || '',
    url: r.url || '',
    summary: r.summary || '',
    source: r.source || '',
    category: r.category || '综合',
    published: r.published || '',
    score: r.score ?? 0,
    tags: safeParse(r.tags, []),
    curated: !!r.curated,
  }
}

function safeParse(s, fallback) {
  try { const v = JSON.parse(s); return v ?? fallback } catch { return fallback }
}

// ── 文章写入与索引 ───────────────────────────────────────────

export function upsertArticlesBatch(rootDir, items) {
  const { db } = getDb(rootDir)
  const now = Date.now()
  const stmtA = db.prepare(`INSERT INTO articles
    (id,title,summary,url,source,category,published,score,tags,body,has_zh,body_size,body_mtime,curated,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET
      title=excluded.title, summary=excluded.summary, url=excluded.url, source=excluded.source,
      category=excluded.category, published=excluded.published, score=excluded.score, tags=excluded.tags,
      body=excluded.body, has_zh=excluded.has_zh, body_size=excluded.body_size, body_mtime=excluded.body_mtime,
      curated=excluded.curated, updated_at=excluded.updated_at`)
  const stmtSelRid = db.prepare('SELECT rid FROM articles WHERE id = ?')
  const delFts = db.prepare('DELETE FROM articles_fts WHERE rowid = ?')
  const insFts = db.prepare('INSERT INTO articles_fts (rowid, title_bi, body_bi) VALUES (?,?,?)')

  db.exec('BEGIN')
  try {
    for (const a of items) {
      const tags = JSON.stringify(Array.isArray(a.tags) ? a.tags : [])
      const id = String(a.id)
      stmtA.run(
        id, String(a.title || ''), String(a.summary || ''), String(a.url || ''),
        String(a.source || ''), String(a.category || '综合'), String(a.published || ''),
        Number(a.score) || 50, tags, String(a.body || ''), a.hasZh ? 1 : 0,
        Number(a.bodySize) || 0, Number(a.bodyMtime) || 0, a.curated ? 1 : 0, now,
      )
      const rid = Number(stmtSelRid.get(id).rid)
      delFts.run(rid)
      insFts.run(rid, cjkTokens(`${a.title || ''} ${a.summary || ''}`), cjkTokens(a.body || ''))
    }
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

// 中文检索分词：中文连续段切重叠双字词（bigram），英文/数字按完整单词提取。
// 配合 FTS5 unicode61 短语查询，既支持「环卫」2 字精确匹配，也支持任意长度词组与英文单词，查询走倒排索引毫秒级。
export function cjkTokens(text) {
  const out = []
  const str = String(text || '').toLowerCase()
  const re = /[\u4e00-\u9fff]+|[a-z0-9]{2,}/g
  let m
  while ((m = re.exec(str))) {
    const seg = m[0]
    if (seg.charCodeAt(0) >= 0x4e00) {
      if (seg.length === 1) out.push(seg)
      for (let i = 0; i < seg.length - 1; i++) out.push(seg.slice(i, i + 2))
    } else out.push(seg)
  }
  return out.join(' ')
}

export function toMatchExpr(word) {
  const toks = cjkTokens(word).split(' ').filter(Boolean)
  return toks.length ? `"${toks.join(' ')}"` : ''
}

/** 增量判断用：已有记录的 body_mtime / body_size */
export function getArticleFileStateMap(rootDir) {
  const { db } = getDb(rootDir)
  const rows = db.prepare('SELECT id, body_size, body_mtime, curated FROM articles').all()
  const map = new Map()
  for (const r of rows) map.set(r.id, { size: r.body_size, mtime: r.body_mtime, curated: r.curated })
  return map
}

export function getArticleBodyRow(rootDir, id) {
  getDb(rootDir)
  return prep('SELECT body, has_zh FROM articles WHERE id = ?').get(String(id))
}

export function markAllUncurated(rootDir) {
  getDb(rootDir).db.exec('UPDATE articles SET curated = 0')
}

export function replacePolicyItems(rootDir, items) {
  const { db } = getDb(rootDir)
  const stmt = db.prepare(`INSERT OR REPLACE INTO policy_items
    (id,title,summary,url,source,published,relevance,tags,raw) VALUES (?,?,?,?,?,?,?,?,?)`)
  db.exec('BEGIN')
  try {
    for (const p of items) {
      stmt.run(String(p.id), String(p.title || ''), String(p.summary || ''), String(p.url || ''),
        String(p.source || ''), String(p.published || ''), String(p.relevance || ''),
        JSON.stringify(Array.isArray(p.tags) ? p.tags : []), JSON.stringify(p.raw || {}))
    }
    db.exec('COMMIT')
  } catch (e) { db.exec('ROLLBACK'); throw e }
}

export function setMeta(rootDir, key, value) {
  prep('INSERT INTO meta (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value))
}

export function getMeta(rootDir, key) {
  const r = prep('SELECT value FROM meta WHERE key = ?').get(key)
  return r ? r.value : ''
}

// ── 文章查询与混合检索 ───────────────────────────────────────

function buildWhere({ q = '', category = '' }) {
  const conds = []
  const args = []
  if (category && category !== '全部') {
    conds.push('a.category = ?')
    args.push(category)
  }
  const terms = String(q || '').trim().split(/\s+/).filter(Boolean).slice(0, 6)
  for (const term of terms) {
    const expr = toMatchExpr(term)
    if (expr) {
      conds.push('a.rid IN (SELECT rowid FROM articles_fts WHERE articles_fts MATCH ?)')
      args.push(expr)
    } else {
      conds.push('(a.title LIKE ? OR a.summary LIKE ?)')
      const like = `%${term.replace(/[%_]/g, '')}%`
      args.push(like, like)
    }
  }
  return { where: conds.length ? 'WHERE ' + conds.join(' AND ') : '', args, terms }
}

export function searchArticles(rootDir, { q = '', category = '', sort = 'score', page = 1, size = 18, curatedOnly = false } = {}) {
  getDb(rootDir)
  const { where, args, terms } = buildWhere({ q, category })
  const extra = curatedOnly ? (where ? ' AND a.curated = 1' : 'WHERE a.curated = 1') : ''
  const cond = where + extra
  const total = prep(`SELECT COUNT(*) AS c FROM articles a ${cond}`).get(...args).c
  const safeSize = Math.max(1, Math.min(60, Number(size) || 18))
  const safePage = Math.max(1, Number(page) || 1)
  let order = 'ORDER BY a.score DESC, a.published DESC'
  let orderArgs = []
  if (terms.length) {
    const like = `%${terms[0].replace(/[%_]/g, '')}%`
    order = `ORDER BY (CASE WHEN a.title LIKE ? THEN 0 WHEN a.summary LIKE ? THEN 1 ELSE 2 END) ASC, a.score DESC, a.published DESC`
    orderArgs = [like, like]
  } else if (sort === 'date') {
    order = "ORDER BY (a.published = '') ASC, a.published DESC, a.score DESC"
  }
  const offset = (safePage - 1) * safeSize
  const rows = prep(`SELECT a.id,a.title,a.url,a.summary,a.source,a.category,a.published,a.score,a.tags,a.curated
    FROM articles a ${cond} ${order} LIMIT ? OFFSET ?`).all(...args, ...orderArgs, safeSize, offset)
  return {
    ok: true,
    total,
    page: safePage,
    size: safeSize,
    items: rows.map(toRow),
    searchMode: q ? 'fts5-bigram' : 'list',
  }
}

export function getArticleDetail(rootDir, id) {
  getDb(rootDir)
  const r = prep('SELECT * FROM articles WHERE id = ?').get(String(id))
  if (r) {
    return { article: toRow(r), body: r.body || '', isZh: !!r.has_zh }
  }
  return null
}

export function listCategories(rootDir) {
  getDb(rootDir)
  return prep('SELECT category, COUNT(*) AS count, SUM(curated) AS curated FROM articles GROUP BY category ORDER BY count DESC').all()
}

export function getDataStats(rootDir) {
  getDb(rootDir)
  let pipelineStatus = null
  try {
    const psFile = path.join(path.dirname(cached.file), 'pipeline-status.json')
    if (fs.existsSync(psFile)) pipelineStatus = JSON.parse(fs.readFileSync(psFile, 'utf8'))
  } catch {}
  const a = prep(`SELECT COUNT(*) AS total, SUM(curated) AS curated, SUM(CASE WHEN body != '' THEN 1 ELSE 0 END) AS withBody,
    MAX(updated_at) AS lastUpdate, MAX(published) AS latestPublished FROM articles`).get()
  const p = prep('SELECT COUNT(*) AS c FROM policy_items').get()
  const h = prep('SELECT COUNT(*) AS c FROM history').get()
  const f = prep('SELECT COUNT(*) AS c FROM ai_cache').get()
  const kv = prep("SELECT value FROM kv WHERE key = 'favorites'").get()
  const favCount = kv ? safeParse(kv.value, []).length : 0
  let dbSize = 0
  try { dbSize = fs.statSync(cached.file).size } catch {}
  return {
    ok: true,
    engine: 'SQLite (node:sqlite, WAL) + FTS5 中文双字全文索引',
    totalArticles: a.total || 0,
    curatedArticles: a.curated || 0,
    articlesWithBody: a.withBody || 0,
    policyCount: p.c || 0,
    lastIndexAt: a.lastUpdate ? new Date(Number(a.lastUpdate)).toISOString() : '',
    lastIndexText: getMeta(rootDir, 'last_index_summary') || '',
    latestPublished: a.latestPublished || '',
    dbSizeMB: Math.round(dbSize / 1048576 * 10) / 10,
    dbPath: cached.file,
    favoritesCount: favCount,
    historyCount: h.c || 0,
    aiCacheEntries: f.c || 0,
    categories: listCategories(rootDir),
    pipeline: pipelineStatus,
  }
}

// ── KV / 收藏 ────────────────────────────────────────────────

export function getKv(rootDir, key, fallback = null) {
  getDb(rootDir)
  const r = prep('SELECT value FROM kv WHERE key = ?').get(String(key))
  return r ? safeParse(r.value, fallback) : fallback
}

export function setKv(rootDir, key, value) {
  getDb(rootDir)
  prep('INSERT INTO kv (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at')
    .run(String(key), JSON.stringify(value), Date.now())
  return value
}

// ── 方案历史云端同步 ─────────────────────────────────────────

const CLOUD_HISTORY_MAX = 50

export function listHistoryRecords(rootDir, limit = CLOUD_HISTORY_MAX) {
  getDb(rootDir)
  return prep('SELECT data FROM history ORDER BY saved_at DESC LIMIT ?').all(Math.min(100, Number(limit) || 50))
    .map(r => safeParse(r.data, null)).filter(Boolean)
}

export function saveHistoryRecord(rootDir, record) {
  if (!record || !record.id) throw new Error('历史记录缺少 id')
  const { db } = getDb(rootDir)
  const clean = {
    ...record,
    id: String(record.id).slice(0, 80),
    savedAt: record.savedAt || new Date().toISOString(),
    rawText: String(record.rawText || '').slice(0, 300000),
  }
  db.exec('BEGIN')
  try {
    prep(`INSERT INTO history (id,saved_at,project_name,data) VALUES (?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET saved_at=excluded.saved_at, project_name=excluded.project_name, data=excluded.data`)
      .run(clean.id, String(clean.savedAt), String(clean.projectName || ''), JSON.stringify(clean))
    db.exec(`DELETE FROM history WHERE id NOT IN (SELECT id FROM history ORDER BY saved_at DESC LIMIT ${CLOUD_HISTORY_MAX})`)
    db.exec('COMMIT')
  } catch (e) { db.exec('ROLLBACK'); throw e }
  return listHistoryRecords(rootDir)
}

export function deleteHistoryRecord(rootDir, id) {
  getDb(rootDir)
  prep('DELETE FROM history WHERE id = ?').run(String(id))
  return listHistoryRecords(rootDir)
}

export function clearHistoryRecords(rootDir) {
  getDb(rootDir).db.exec('DELETE FROM history')
  return []
}

// ── AI 缓存与用量统计 ────────────────────────────────────────

export function getAiCache(rootDir, key, ttlMs) {
  getDb(rootDir)
  const r = prep('SELECT model, response, created_at FROM ai_cache WHERE k = ?').get(key)
  if (!r) return null
  if (ttlMs > 0 && Date.now() - Number(r.created_at) > ttlMs) {
    prep('DELETE FROM ai_cache WHERE k = ?').run(key)
    return null
  }
  prep('UPDATE ai_cache SET hits = hits + 1 WHERE k = ?').run(key)
  const data = safeParse(r.response, null)
  return data ? { ...data, model: data.model || r.model, cached: true, cacheAgeSec: Math.round((Date.now() - Number(r.created_at)) / 1000) } : null
}

export function setAiCache(rootDir, key, model, response) {
  getDb(rootDir)
  prep('INSERT OR REPLACE INTO ai_cache (k,model,response,created_at,hits) VALUES (?,?,?,?,0)')
    .run(key, String(model || ''), JSON.stringify(response), Date.now())
  // 缓存容量上限：超出 5000 条时淘汰最旧
  const cnt = prep('SELECT COUNT(*) AS c FROM ai_cache').get().c
  if (cnt > 5000) {
    prep(`DELETE FROM ai_cache WHERE k IN (SELECT k FROM ai_cache ORDER BY created_at ASC LIMIT ${cnt - 4500})`).run()
  }
}

export function clearAiCache(rootDir) {
  getDb(rootDir)
  prep('DELETE FROM ai_cache').run()
  return getDataStats(rootDir).aiCacheEntries
}

export function recordAiUsage(rootDir, u) {
  try {
    getDb(rootDir)
    prep(`INSERT INTO ai_usage (ts,model,prompt_tokens,completion_tokens,total_tokens,cached,ok,duration_ms,error)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(
      Date.now(), String(u.model || '').slice(0, 80),
      Number(u.promptTokens) || 0, Number(u.completionTokens) || 0, Number(u.totalTokens) || 0,
      u.cached ? 1 : 0, u.ok === false ? 0 : 1, Number(u.durationMs) || 0, String(u.error || '').slice(0, 200),
    )
  } catch {
    // 统计失败不影响主请求
  }
}

export function getAiStats(rootDir) {
  getDb(rootDir)
  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0)
  const sinceDay = dayStart.getTime()
  const total = prep('SELECT COUNT(*) AS calls, SUM(total_tokens) AS tokens, SUM(cached) AS hits, AVG(CASE WHEN cached=0 AND ok=1 THEN duration_ms END) AS avgMs FROM ai_usage').get()
  const today = prep('SELECT COUNT(*) AS calls, SUM(total_tokens) AS tokens, SUM(cached) AS hits, AVG(CASE WHEN cached=0 AND ok=1 THEN duration_ms END) AS avgMs FROM ai_usage WHERE ts >= ?').get(sinceDay)
  const byModel = prep('SELECT model, COUNT(*) AS calls, SUM(total_tokens) AS tokens FROM ai_usage GROUP BY model ORDER BY calls DESC LIMIT 6').all()
  const cacheRows = prep('SELECT COUNT(*) AS entries, SUM(hits) AS savedHits FROM ai_cache').get()
  const tCalls = Number(total.calls) || 0
  const dCalls = Number(today.calls) || 0
  return {
    ok: true,
    today: {
      calls: dCalls,
      tokens: Number(today.tokens) || 0,
      cacheHits: Number(today.hits) || 0,
      hitRate: dCalls ? Math.round((Number(today.hits) || 0) / dCalls * 100) : 0,
      avgMs: Math.round(Number(today.avgMs) || 0),
    },
    total: {
      calls: tCalls,
      tokens: Number(total.tokens) || 0,
      cacheHits: Number(total.hits) || 0,
      hitRate: tCalls ? Math.round((Number(total.hits) || 0) / tCalls * 100) : 0,
      avgMs: Math.round(Number(total.avgMs) || 0),
    },
    cacheEntries: Number(cacheRows.entries) || 0,
    cacheSavedHits: Number(cacheRows.savedHits) || 0,
    topModels: byModel.map(m => ({ model: m.model, calls: m.calls, tokens: m.tokens || 0 })),
  }
}
