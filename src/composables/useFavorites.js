import { ref, watch } from 'vue'
import { apiJson } from './useCloudSync.js'

const STORAGE_KEY = 'news-favorites'
const favorites = ref(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'))
let cloudEnabled = null
let syncPromise = null
let pushTimer = null

watch(favorites, (val) => {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(val)) } catch {}
}, { deep: true })

function pushToCloud() {
  if (cloudEnabled === false) return
  clearTimeout(pushTimer)
  pushTimer = setTimeout(async () => {
    const r = await apiJson('/api/state/favorites', { method: 'PUT', body: { ids: favorites.value } })
    if (r) cloudEnabled = true
  }, 500)
}

/** 与云端合并收藏：本机或云端任一端收藏的都会保留并回传，换设备不丢星标 */
export function syncFavorites(force = false) {
  if (syncPromise && !force) return syncPromise
  syncPromise = (async () => {
    const r = await apiJson('/api/state/favorites')
    if (!r || !Array.isArray(r.ids)) { cloudEnabled = false; return false }
    cloudEnabled = true
    const merged = [...new Set([...r.ids.map(String), ...favorites.value.map(String)])]
    favorites.value = merged
    if (merged.length !== r.ids.length) {
      await apiJson('/api/state/favorites', { method: 'PUT', body: { ids: merged } })
    }
    return true
  })().finally(() => { syncPromise = null })
  return syncPromise
}

export function useFavorites() {
  syncFavorites()
  const toggle = (id) => {
    const idx = favorites.value.indexOf(id)
    if (idx >= 0) {
      favorites.value.splice(idx, 1)
    } else {
      favorites.value.push(id)
    }
    pushToCloud()
  }

  return { favorites, toggle, syncFavorites, isCloudSync: () => cloudEnabled }
}
