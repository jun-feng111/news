// 方案历史：本机浏览器缓存（秒开）+ 云端 SQLite 持久化（跨设备恢复、容量更大）
// 静态托管（如 GitHub Pages）无服务端时自动退化为纯 localStorage，行为与旧版完全一致

import { apiJson } from '../composables/useCloudSync.js'

const KEY = 'sat_decks_history_v1'
const MAX = 50 // 原 12 份 → 50 份；云端 SQLite 不受 localStorage 配额限制

function readLocal() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}

function compactForLocal(record) {
  return { ...record, rawText: String(record.rawText || '').slice(0, 20000) }
}

function persistLocal(items) {
  const trimmed = items.slice(0, MAX).map(compactForLocal)
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      localStorage.setItem(KEY, JSON.stringify(trimmed))
      return true
    } catch {
      for (const t of trimmed) t.rawText = String(t.rawText || '').slice(0, Math.floor(t.rawText.length / 2))
    }
  }
  return false
}

const cloudFull = new Map()
let cloudAvailable = null

export function listHistory() {
  return readLocal()
}

export function isHistoryCloud() {
  return cloudAvailable === true
}

/** 从云端拉取并与本机合并；本机离线保存的条目会自动补传 */
export async function syncHistoryFromCloud() {
  const r = await apiJson('/api/workspace/history', { timeoutMs: 10000 })
  if (!r || !Array.isArray(r.items)) { cloudAvailable = false; return readLocal() }
  cloudAvailable = true
  const merged = new Map()
  for (const h of r.items) {
    cloudFull.set(h.id, h)
    merged.set(h.id, h)
  }
  for (const h of readLocal()) {
    if (!merged.has(h.id)) {
      merged.set(h.id, h)
      apiJson('/api/workspace/history', { method: 'POST', body: h, timeoutMs: 15000 }).then(res => {
        if (res) cloudFull.set(h.id, h)
      })
    }
  }
  const list = [...merged.values()].sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || ''))).slice(0, MAX)
  persistLocal(list)
  return list
}

/** 取完整历史记录（优先云端完整原文，本机缓存兜底） */
export async function getHistoryRecord(id) {
  if (cloudFull.has(id)) return cloudFull.get(id)
  if (cloudAvailable !== false) {
    const r = await apiJson('/api/workspace/history', { timeoutMs: 10000 })
    if (r && Array.isArray(r.items)) {
      cloudAvailable = true
      for (const h of r.items) cloudFull.set(h.id, h)
      if (cloudFull.has(id)) return cloudFull.get(id)
    }
  }
  return readLocal().find(x => x.id === id) || null
}

export function saveHistory(item) {
  const plan = item?.plan || {}
  const meta = plan.meta || {}
  const record = {
    id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    savedAt: new Date().toISOString(),
    projectName: meta.projectName || '未命名方案',
    clientName: meta.clientName || '',
    domainLabel: meta.domainLabel || '',
    sourceName: item.sourceName || '',
    mode: item.mode || 'local',
    pageCount: item.pageCount || 0,
    imageCount: item.imageCount || 0,
    genParams: item.genParams ? JSON.parse(JSON.stringify(item.genParams)) : null,
    plan: JSON.parse(JSON.stringify(plan)),
    outline: item.outline ? JSON.parse(JSON.stringify(item.outline)) : null,
    rawText: String(item.rawText || '').slice(0, 120000),
  }
  const items = [record, ...listHistory().filter((x) => x.id !== record.id)].slice(0, MAX)
  cloudFull.set(record.id, record)
  if (cloudAvailable !== false) {
    apiJson('/api/workspace/history', { method: 'POST', body: record, timeoutMs: 20000 }).then(r => {
      if (r) cloudAvailable = true
    })
  }
  return { ok: persistLocal(items), record, items, synced: cloudAvailable !== false }
}

export function removeHistory(id) {
  cloudFull.delete(id)
  if (cloudAvailable !== false) {
    apiJson(`/api/workspace/history/${encodeURIComponent(id)}`, { method: 'DELETE' })
  }
  return persistLocal(listHistory().filter((x) => x.id !== id))
}

export function clearHistory() {
  cloudFull.clear()
  if (cloudAvailable !== false) {
    apiJson('/api/workspace/history', { method: 'DELETE' })
  }
  return persistLocal([])
}
