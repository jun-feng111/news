// SQLite 数据层（使用 Node 22 内置 node:sqlite，无需第三方原生编译）
// 数据库存放在静态目录之外（默认 <rootDir>/.data/news.db，服务器上由 NEWS_DB_PATH 指定到 /var/lib/news/news.db）
// 包含：文章元数据 + 全文检索（FTS5 中文 bigram）、政策日报索引、
//       收藏/偏好 KV、方案历史云端同步、AI 响应缓存与调用用量统计、售前知识库（RAG 文档/片段/检索）

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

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

    CREATE TABLE IF NOT EXISTS kb_docs (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT '',
      filename TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'general',
      tags TEXT NOT NULL DEFAULT '[]',
      char_count INTEGER NOT NULL DEFAULT 0,
      chunk_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_kb_docs_updated ON kb_docs(updated_at DESC);

    CREATE TABLE IF NOT EXISTS kb_chunks (
      cid INTEGER PRIMARY KEY AUTOINCREMENT,
      doc_id TEXT NOT NULL,
      seq INTEGER NOT NULL DEFAULT 0,
      content TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_kb_chunks_doc ON kb_chunks(doc_id, seq);

    CREATE VIRTUAL TABLE IF NOT EXISTS kb_fts USING fts5(
      title_bi, body_bi, tokenize='unicode61'
    );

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

/** 标题或摘要包含全部核心关键词的文章（主题最贴题，适合一键导入知识库） */
export function searchArticlesByTopic(rootDir, query, limit = 10) {
  getDb(rootDir)
  const kws = extractKbQueryTerms(query).slice(0, 3)
  if (!kws.length) return []
  const conds = []
  const args = []
  for (const k of kws) {
    conds.push('(a.title LIKE ? OR a.summary LIKE ?)')
    const like = `%${k.replace(/[%_]/g, '')}%`
    args.push(like, like)
  }
  const size = Math.max(1, Math.min(60, Number(limit) || 10))
  const rows = prep(`SELECT a.id,a.title,a.url,a.summary,a.source,a.category,a.published,a.score,a.tags,a.curated
    FROM articles a WHERE ${conds.join(' AND ')}
    ORDER BY a.curated DESC, CASE WHEN a.title LIKE ? THEN 0 ELSE 1 END, a.published DESC LIMIT ?`)
    .all(...args, `%${kws[0].replace(/[%_]/g, '')}%`, size)
  return rows.map(toRow)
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
  let kbDocCount = 0
  try { kbDocCount = prep('SELECT COUNT(*) AS c FROM kb_docs').get().c || 0 } catch {}
  const backups = listDbBackups(rootDir)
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
    kbDocCount,
    backups,
    lastBackupAt: backups.length ? backups[0].mtime : '',
  }
}

export function listDbBackups(rootDir) {
  getDb(rootDir)
  const dir = path.join(path.dirname(cached.file), 'backups')
  try {
    return fs.readdirSync(dir)
      .filter(n => n.endsWith('.db.gz'))
      .map(name => {
        const st = fs.statSync(path.join(dir, name))
        return { name, sizeMB: Math.round(st.size / 1048576 * 10) / 10, mtime: new Date(st.mtimeMs).toISOString() }
      })
      .sort((a, b) => String(b.mtime).localeCompare(String(a.mtime)))
      .slice(0, 8)
  } catch { return [] }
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

// ── 售前知识库（文档/分块/全文检索/RAG 上下文组装） ──────────────────────────

export const KB_KINDS = {
  product: '产品参数',
  company: '公司实力/资质',
  bid: '历史标书方案',
  competitor: '竞品资料',
  case: '成功案例',
  policy: '政策法规',
  news: '站内资讯',
  general: '通用资料',
}

function normalizeKbText(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function chunkKbText(text, chunkSize = 850, overlap = 100) {
  const clean = normalizeKbText(text)
  if (!clean) return []
  const out = []
  let i = 0
  while (i < clean.length && out.length < 2000) {
    let end = Math.min(clean.length, i + chunkSize)
    if (end < clean.length) {
      const minEnd = i + Math.floor(chunkSize * 0.6)
      const sliceEnd = clean.slice(minEnd, end)
      const br = Math.max(sliceEnd.lastIndexOf('\n'), sliceEnd.lastIndexOf('。'))
      if (br > 0) end = minEnd + br + 1
    }
    const part = clean.slice(i, end).trim()
    if (part) out.push(part)
    if (end >= clean.length) break
    const next = end - overlap
    i = next > i ? next : end
  }
  return out
}

export function saveKbDocument(rootDir, { id = '', title = '', filename = '', kind = 'general', tags = [], content = '' } = {}) {
  getDb(rootDir)
  const clean = normalizeKbText(content)
  if (clean.length < 20) throw new Error('资料内容太短（少于 20 字），无法入库')
  if (clean.length > 2 * 1024 * 1024) throw new Error('单份资料超过 2MB 文本上限，请拆分成多份后再导入')
  const safeKind = Object.prototype.hasOwnProperty.call(KB_KINDS, kind) ? kind : 'general'
  const docId = String(id || crypto.randomBytes(8).toString('hex')).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
  const docTitle = String(title || filename || '未命名资料').trim().slice(0, 200) || '未命名资料'
  const tagList = (Array.isArray(tags) ? tags : String(tags || '').split(/[,，\s]+/)).map(t => String(t).trim()).filter(Boolean).slice(0, 12)
  const pieces = chunkKbText(clean)
  const now = Date.now()
  const db = cached.db

  db.exec('BEGIN')
  try {
    // 先删该文档旧片段对应的 FTS 行（用整数 rowid 删除，O(log N)），再删片段表
    db.prepare('DELETE FROM kb_fts WHERE rowid IN (SELECT cid FROM kb_chunks WHERE doc_id = ?)').run(docId)
    db.prepare('DELETE FROM kb_chunks WHERE doc_id = ?').run(docId)
    const old = db.prepare('SELECT created_at FROM kb_docs WHERE id = ?').get(docId)
    db.prepare(`INSERT INTO kb_docs (id,title,filename,kind,tags,char_count,chunk_count,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET title=excluded.title, filename=excluded.filename, kind=excluded.kind,
        tags=excluded.tags, char_count=excluded.char_count, chunk_count=excluded.chunk_count, updated_at=excluded.updated_at`)
      .run(docId, docTitle, String(filename || '').slice(0, 255), safeKind, JSON.stringify(tagList), clean.length, pieces.length, old ? old.created_at : now, now)
    const insC = db.prepare('INSERT INTO kb_chunks (doc_id, seq, content) VALUES (?,?,?)')
    const insF = db.prepare('INSERT INTO kb_fts (rowid, title_bi, body_bi) VALUES (?,?,?)')
    const titleBi = cjkTokens(docTitle)
    pieces.forEach((piece, idx) => {
      const r = insC.run(docId, idx + 1, piece)
      insF.run(Number(r.lastInsertRowid), titleBi, cjkTokens(piece))
    })
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return {
    doc: { id: docId, title: docTitle, filename: String(filename || ''), kind: safeKind, kindLabel: KB_KINDS[safeKind], tags: tagList, charCount: clean.length, chunkCount: pieces.length, updatedAt: new Date(now).toISOString() },
  }
}

function mapKbDoc(r) {
  return {
    id: r.id, title: r.title, filename: r.filename, kind: r.kind, kindLabel: KB_KINDS[r.kind] || r.kind,
    tags: safeParse(r.tags, []), charCount: r.char_count, chunkCount: r.chunk_count,
    createdAt: new Date(Number(r.created_at)).toISOString(), updatedAt: new Date(Number(r.updated_at)).toISOString(),
  }
}

export function listKbDocuments(rootDir) {
  getDb(rootDir)
  return prep('SELECT * FROM kb_docs ORDER BY updated_at DESC LIMIT 500').all().map(mapKbDoc)
}

export function getKbDocument(rootDir, id) {
  getDb(rootDir)
  const r = prep('SELECT * FROM kb_docs WHERE id = ?').get(String(id))
  if (!r) return null
  const rows = prep('SELECT seq, content FROM kb_chunks WHERE doc_id = ? ORDER BY seq ASC').all(String(id))
  return { doc: mapKbDoc(r), content: rows.map(x => x.content).join('\n\n') }
}

export function deleteKbDocument(rootDir, id) {
  getDb(rootDir)
  const sid = String(id)
  const db = cached.db
  db.exec('BEGIN')
  try {
    db.prepare('DELETE FROM kb_fts WHERE rowid IN (SELECT cid FROM kb_chunks WHERE doc_id = ?)').run(sid)
    db.prepare('DELETE FROM kb_chunks WHERE doc_id = ?').run(sid)
    db.prepare('DELETE FROM kb_docs WHERE id = ?').run(sid)
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { ok: true }
}

function makeSnippet(content, query) {
  const toks = cjkTokens(query).split(' ').filter(Boolean)
  let idx = -1
  for (const t of toks) {
    const i = content.toLowerCase().indexOf(t.toLowerCase())
    if (i !== -1 && (idx === -1 || i < idx)) idx = i
  }
  if (idx === -1) return content.slice(0, 240) + (content.length > 240 ? '…' : '')
  const start = Math.max(0, idx - 50)
  const end = Math.min(content.length, idx + 240)
  return (start > 0 ? '…' : '') + content.slice(start, end) + (end < content.length ? '…' : '')
}

function runKbMatch(rootDir, matchExpr, kind, limit) {
  const kindSql = kind && Object.prototype.hasOwnProperty.call(KB_KINDS, kind) ? 'AND d.kind = ?' : ''
  const args = kindSql ? [matchExpr, kind, limit] : [matchExpr, limit]
  return prep(`SELECT c.cid, c.doc_id AS docId, c.seq, c.content, d.title, d.kind,
      bm25(kb_fts, 4.0, 1.0) AS rank
    FROM kb_fts
    JOIN kb_chunks c ON c.cid = kb_fts.rowid
    JOIN kb_docs d ON d.id = c.doc_id
    WHERE kb_fts MATCH ? ${kindSql}
    ORDER BY rank ASC LIMIT ?`).all(...args)
}

const KB_HOTWORDS = [
  '无人驾驶', '自动驾驶', '环卫机器人', '清扫机器人', '无人清扫', '无人环卫', '环卫', '清扫', '保洁', '洗扫', '扫地',
  '机器人', '无人车', '清扫车', '洗扫车', '环卫车', '垃圾', '转运', '压缩', '餐厨', '中转站', '分类', '公厕',
  '物业', '园区', '校园', '学校', '高校', '大学', '机场', '医院', '车站', '地铁', '高速', '景区', '公园', '广场',
  '市政', '道路', '街道', '路面', '人行道', '辅道', '城中村', '背街小巷', '社区', '农村', '乡镇',
  '续航', '里程', '电池', '充电', '换电', '激光雷达', '雷达', '视觉', '感知', '定位', '导航', '路径', '调度', '平台',
  '参数', '报价', '价格', '售价', '预算', '成本', '招标', '投标', '中标', '标书', '评分', '资质', '认证', '合同', '付款', '验收',
  '案例', '落地', '项目', '方案', '优势', '竞品', '城市之光', '玉禾田', '极目', '仙途', '酷哇', '坎德拉', '盈峰', '福龙马',
  '人工智能', '大模型', '智慧', '智慧城市', '解决方案', '运营模式', '全包', '租赁', '购买',
]

export function extractKbQueryTerms(query) {
  const raw = String(query || '').trim()
  if (!raw) return []
  // 型号、英文缩写、数字参数（如 S1、S320、L4、5G、8000）单独保留为整词
  const latin = (raw.match(/[a-zA-Z]+[a-zA-Z0-9-]{0,15}|\d{2,6}/g) || [])
  const lower = raw.toLowerCase()
  const hot = KB_HOTWORDS.filter(w => lower.includes(w.toLowerCase()))
  // 用户显式用空格分隔的短词也保留
  const explicit = raw.split(/\s+/).filter(w => w.length >= 2 && w.length <= 8 && /[一-龥]/.test(w))
  const seen = new Set()
  const out = []
  for (const t of [...explicit, ...latin, ...hot]) {
    const k = t.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(t)
    if (out.length >= 5) break
  }
  if (!out.length && raw.length >= 2) {
    // 未命中词典时，把连续中文切成 2~4 字短词片段兜底
    const cjk = (raw.match(/[一-龥]{2,}/g) || [])[0] || ''
    for (let i = 0; i < cjk.length && out.length < 4; i += 3) {
      const seg = cjk.slice(i, i + 3)
      if (seg.length >= 2) out.push(seg)
    }
  }
  return out
}

export function searchKb(rootDir, query, { limit = 6, kind = '' } = {}) {
  getDb(rootDir)
  const safeLimit = Math.max(1, Math.min(30, Number(limit) || 6))
  const terms = extractKbQueryTerms(query)
  let rows = []
  if (terms.length) {
    const exprs = terms.map(toMatchExpr).filter(Boolean)
    if (exprs.length) {
      // 先走全词 AND（精准），召回不足时再补 OR（避免多词提问漏掉相关资料）
      rows = runKbMatch(rootDir, exprs.map(e => `(${e})`).join(' AND '), kind, safeLimit)
      if (rows.length < safeLimit && exprs.length > 1) {
        const more = runKbMatch(rootDir, exprs.map(e => `(${e})`).join(' OR '), kind, safeLimit * 2)
        const seen = new Set(rows.map(r => r.cid))
        for (const r of more) {
          if (seen.has(r.cid)) continue
          seen.add(r.cid)
          rows.push(r)
          if (rows.length >= safeLimit) break
        }
      }
    } else {
      // 单字或特殊符号查询回退 LIKE
      rows = prep(`SELECT c.cid, c.doc_id AS docId, c.seq, c.content, d.title, d.kind, 0 AS rank
        FROM kb_chunks c JOIN kb_docs d ON d.id = c.doc_id
        WHERE c.content LIKE ? ${kind && KB_KINDS[kind] ? 'AND d.kind = ?' : ''} LIMIT ?`)
        .all(...(kind && KB_KINDS[kind] ? [`%${terms[0]}%`, kind, safeLimit] : [`%${terms[0]}%`, safeLimit]))
    }
  }
  const items = rows.map(r => ({
    cid: r.cid, docId: r.docId, title: r.title, kind: r.kind, kindLabel: KB_KINDS[r.kind] || r.kind,
    seq: r.seq, snippet: makeSnippet(r.content, query), content: r.content,
  }))
  return { ok: true, query: String(query || ''), total: items.length, items }
}

export function getKbContext(rootDir, query, { limit = 5, maxChars = 4200 } = {}) {
  const cap = Math.max(800, Math.min(12000, Number(maxChars) || 4200))
  const safeLimit = Math.max(1, Math.min(12, Number(limit) || 5))
  const { items } = searchKb(rootDir, query, { limit: Math.min(30, safeLimit * 4) })
  // 按文档轮流取样：优先覆盖不同资料，避免单一长文档霸占全部引用位
  const groups = new Map()
  for (const it of items) {
    if (!groups.has(it.docId)) groups.set(it.docId, [])
    groups.get(it.docId).push(it)
  }
  const ordered = []
  const groupList = [...groups.values()]
  for (let round = 0; ordered.length < safeLimit; round++) {
    let added = false
    for (const g of groupList) {
      if (g[round] && ordered.length < safeLimit) { ordered.push(g[round]); added = true }
    }
    if (!added) break
  }
  const blocks = []
  const sources = []
  let used = 0
  ordered.forEach((it, i) => {
    const piece = `[资料${i + 1}] 来源：${it.title}（${it.kindLabel}，第 ${it.seq} 段）\n${it.content}`
    if (used + piece.length > cap && blocks.length > 0) return
    const slice = piece.slice(0, cap - used)
    blocks.push(slice)
    used += slice.length
    sources.push({ ref: i + 1, docId: it.docId, title: it.title, kindLabel: it.kindLabel, seq: it.seq, snippet: it.snippet })
  })
  return { ok: true, query: String(query || ''), count: blocks.length, contextText: blocks.join('\n\n'), sources }
}

export function getKbStats(rootDir) {
  getDb(rootDir)
  const s = prep('SELECT COUNT(*) AS docs, COALESCE(SUM(char_count),0) AS chars, COALESCE(SUM(chunk_count),0) AS chunks FROM kb_docs').get()
  return {
    ok: true,
    docCount: Number(s.docs) || 0,
    charCount: Number(s.chars) || 0,
    chunkCount: Number(s.chunks) || 0,
    kinds: KB_KINDS,
  }
}
