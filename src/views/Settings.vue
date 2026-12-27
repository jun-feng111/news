<template>
  <div class="max-w-4xl mx-auto px-6 py-8">
    <h1 class="text-3xl font-bold mb-8" style="color: var(--text-primary)">{{ t('settings.title') }}</h1>

    <!-- 云端数据库与全文检索状态（有服务器时展示，纯静态部署时提示离线模式） -->
    <div class="card-base p-6 mb-5">
      <div class="flex flex-wrap items-center gap-3 mb-3">
        <h2 class="text-lg font-bold !mb-0" style="color: var(--text-primary)">云端数据库与全文检索</h2>
        <span class="status-pill" :class="dbStats ? 'ok' : 'muted'">{{ dbStats ? '已连接' : '未连接（纯静态模式）' }}</span>
      </div>
      <div v-if="dbStats" class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <div class="stat-box"><div class="stat-num">{{ dbStats.articlesWithBody.toLocaleString() }}</div><div class="stat-label">可全文检索正文（篇）</div></div>
        <div class="stat-box"><div class="stat-num">{{ dbStats.policyCount }}</div><div class="stat-label">政策条目</div></div>
        <div class="stat-box"><div class="stat-num">{{ dbStats.historyCount }}</div><div class="stat-label">云端方案历史（份）</div></div>
        <div class="stat-box"><div class="stat-num">{{ dbStats.dbSizeMB }} MB</div><div class="stat-label">SQLite 数据库体积</div></div>
      </div>
      <p v-if="dbStats" class="text-xs mb-3" style="color: var(--text-muted)">
        引擎：{{ dbStats.engine }} · 云端方案历史已同步 {{ dbStats.historyCount }} 份 · 收藏 {{ dbStats.favoritesCount }} 个 · 知识库 {{ dbStats.kbDocCount || 0 }} 份<br>
        最近索引：{{ dbStats.lastIndexAt ? new Date(dbStats.lastIndexAt).toISOString().slice(0, 16).replace('T', ' ') : '尚未构建' }} · {{ dbStats.lastIndexText }}<br>
        最近备份：{{ dbStats.lastBackupAt ? new Date(dbStats.lastBackupAt).toLocaleString('zh-CN') : '尚未备份' }}
        <template v-if="dbStats.backups?.length">（最新备份 {{ dbStats.backups[0].sizeMB }} MB，本地保留最近 4 份，每日采集流水线结束后自动备份）</template>
      </p>
      <div class="flex flex-wrap gap-2">
        <el-button size="small" type="primary" :loading="reindexing" :disabled="!dbStats" @click="triggerReindex">
          {{ reindexing ? '正在后台重建索引…' : '重建全文索引' }}
        </el-button>
        <el-button size="small" type="success" :loading="backingUp" :disabled="!dbStats" @click="triggerBackup">
          {{ backingUp ? '正在后台压缩备份…' : '立即备份数据库' }}
        </el-button>
      </div>
    </div>

    <!-- AI 网关加速与 Token 用量 -->
    <div class="card-base p-6 mb-5">
      <div class="flex flex-wrap items-center gap-3 mb-3">
        <h2 class="text-lg font-bold !mb-0" style="color: var(--text-primary)">AI 网关加速与用量统计</h2>
        <span class="status-pill" :class="aiStats ? 'ok' : 'muted'">{{ aiStats ? '已接入 SQLite 缓存' : '未连接' }}</span>
      </div>
      <div v-if="aiStats" class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
        <div class="stat-box"><div class="stat-num">{{ aiStats.today.calls }}</div><div class="stat-label">今日 AI 请求（含缓存命中）</div></div>
        <div class="stat-box"><div class="stat-num">{{ aiStats.today.hitRate }}%</div><div class="stat-label">今日缓存命中率</div></div>
        <div class="stat-box"><div class="stat-num">{{ (aiStats.total.tokens / 10000).toFixed(1) }} 万</div><div class="stat-label">累计消耗 Token</div></div>
        <div class="stat-box"><div class="stat-num">{{ aiStats.today.avgMs }} ms</div><div class="stat-label">非缓存请求平均耗时</div></div>
      </div>
      <p v-if="aiStats" class="text-xs mb-3" style="color: var(--text-muted)">
        当前缓存池 {{ aiStats.cacheEntries }} 条结果（24h 内相同提问直接命中，秒回且不耗 Token）· 并发限流已开启
      </p>
      <el-button v-if="aiStats" size="small" @click="clearCache">清空 AI 缓存</el-button>
    </div>

    <div class="card-base p-6 mb-5">
      <h2 class="text-lg font-bold mb-3" style="color: var(--text-primary)">{{ t('settings.rss_management') }}</h2>
      <p class="text-sm mb-4" style="color: var(--text-secondary)">{{ t('settings.rss_desc') }}</p>
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr style="border-bottom: 1px solid var(--border)">
              <th class="text-left py-2 px-3 font-semibold" style="color: var(--text-secondary)">{{ t('settings.col_name') }}</th>
              <th class="text-left py-2 px-3 font-semibold" style="color: var(--text-secondary)">{{ t('settings.col_category') }}</th>
              <th class="text-left py-2 px-3 font-semibold" style="color: var(--text-secondary)">{{ t('settings.col_url') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="feed in feeds" :key="feed.url" style="border-bottom: 1px solid var(--border)">
              <td class="py-2 px-3" style="color: var(--text-primary)">{{ feed.name }}</td>
              <td class="py-2 px-3">
                <span class="inline-block w-2 h-2 rounded-full mr-1.5" :style="{ background: getCategoryStyle(feed.category).color }"></span>
                <span style="color: var(--text-secondary)">{{ feed.category }}</span>
              </td>
              <td class="py-2 px-3 truncate max-w-xs" style="color: var(--text-muted)">{{ feed.url }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="card-base p-6 mb-5">
      <h2 class="text-lg font-bold mb-3" style="color: var(--text-primary)">{{ t('settings.data_update') }}</h2>
      <p class="text-sm whitespace-pre-line" style="color: var(--text-secondary)">{{ t('settings.update_desc') }}</p>
    </div>

    <div class="card-base p-6">
      <h2 class="text-lg font-bold mb-3" style="color: var(--text-primary)">{{ t('settings.favorites_stat') }}</h2>
      <p style="color: var(--text-primary)">{{ t('settings.favorited_count', { count: favorites.length }) }}</p>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { useFavorites } from '../composables/useFavorites'
import { getCategoryStyle } from '../composables/useCategory'
import feedsData from '../data/feeds.json'

const { t } = useI18n()
const { favorites } = useFavorites()
const feeds = ref(feedsData || [])
const dbStats = ref(null)
const aiStats = ref(null)
const reindexing = ref(false)
const backingUp = ref(false)

async function triggerBackup() {
  backingUp.value = true
  try {
    const t0 = Date.now()
    const res = await fetch('/api/data/backup', { method: 'POST' })
    const d = await res.json()
    if (!res.ok || !d.ok) throw new Error(d.error || '触发备份失败')
    ElMessage.success('已开始后台压缩备份数据库（约需 20-60 秒）')
    const timer = setInterval(async () => {
      await loadStats()
      const job = dbStats.value?.backupJob
      if (job && job.done) {
        clearInterval(timer)
        backingUp.value = false
        if (job.code === 0) { ElMessage.success('数据库已备份完成'); loadStats() }
        else ElMessage.error('备份失败：' + (job.error || job.summary || '未知错误'))
      }
    }, 3000)
    setTimeout(() => { clearInterval(timer); backingUp.value = false }, 240000)
  } catch (e) {
    ElMessage.error(e.message)
    backingUp.value = false
  }
}

async function loadStats() {
  try {
    const [r1, r2] = await Promise.all([
      fetch('/api/data/stats', { cache: 'no-store' }),
      fetch('/api/ai/stats', { cache: 'no-store' }),
    ])
    if (r1.ok) { const d = await r1.json(); if (d.ok) dbStats.value = d }
    if (r2.ok) { const d = await r2.json(); if (d.ok) aiStats.value = d }
  } catch {}
}

async function triggerReindex() {
  reindexing.value = true
  try {
    const res = await fetch('/api/data/reindex', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    if (!res.ok) throw new Error('触发失败')
    ElMessage.success('已开始后台重建索引，完成后自动刷新统计')
    const timer = setInterval(async () => {
      await loadStats()
      if (!dbStats.value || dbStats.value.job?.done !== false) {
        clearInterval(timer)
        reindexing.value = false
        if (dbStats.value?.job?.done) ElMessage.success('全文索引已更新')
      }
    }, 4000)
    setTimeout(() => { clearInterval(timer); reindexing.value = false }, 180000)
  } catch (e) {
    ElMessage.error(e.message)
    reindexing.value = false
  }
}

async function clearCache() {
  await fetch('/api/ai/cache/clear', { method: 'POST' }).catch(() => {})
  await loadStats()
  ElMessage.success('AI 缓存已清空')
}

onMounted(loadStats)
</script>

<style scoped>
.status-pill { font-size: 12px; padding: 2px 10px; border-radius: 999px; }
.status-pill.ok { color: #16a34a; background: rgba(22, 163, 74, 0.12); }
.status-pill.muted { color: var(--text-muted); background: var(--bg-hover); }
.stat-box { padding: 12px; border-radius: 10px; background: var(--bg-hover); border: 1px solid var(--border); }
.stat-num { font-size: 20px; font-weight: 700; color: var(--text-primary); }
.stat-label { font-size: 12px; color: var(--text-muted); margin-top: 4px; }
</style>
