<template>
  <div class="max-w-8xl mx-auto px-6 py-8">
    <div class="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-6">
      <div>
        <div class="section-tag">DAILY POLICY BRIEF · {{ report.date || '加载中' }}</div>
        <h1 class="text-3xl font-bold mt-3 mb-2" style="color: var(--text-primary)">每日政策日报</h1>
        <p class="text-sm" style="color: var(--text-secondary)">
          自动汇集国家与行业政策，按售前关注方向分类。更新时间：{{ updatedAt }}
        </p>
      </div>
      <router-link to="/category/政策" class="text-sm" style="color: var(--accent-blue)">查看全部政策资讯 →</router-link>
    </div>

    <div class="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
      <button
        v-for="g in groupNames"
        :key="g"
        class="stat-card"
        :class="{ active: activeGroup === g }"
        @click="activeGroup = activeGroup === g ? '全部' : g"
      >
        <div class="text-xs mb-1" style="color: var(--text-secondary)">{{ g }}</div>
        <div class="text-2xl font-bold" style="color: var(--text-primary)">{{ (report.groups || {})[g]?.length || 0 }}</div>
      </button>
    </div>

    <div v-if="loading" class="flex justify-center py-20">
      <el-icon class="is-loading" :size="40" style="color: var(--text-muted)"><Loading /></el-icon>
    </div>
    <div v-else-if="visibleItems.length === 0" class="card-base p-10 text-center">
      <div class="text-4xl mb-3">📭</div>
      <div style="color: var(--text-primary)">今日暂无匹配政策</div>
      <p class="text-sm mt-2" style="color: var(--text-secondary)">
        可运行 <code>npm run policy:daily</code> 重新生成，或在 GitHub Actions 手动触发。
      </p>
    </div>
    <div v-else class="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-8">
      <article v-for="item in visibleItems" :key="item.id" class="card-base p-5 policy-card">
        <div class="flex flex-wrap items-center gap-2 mb-3">
          <span class="group-chip">{{ item.group }}</span>
          <span v-if="item.relevance === '行业相关'" class="hit-chip">重点相关</span>
          <span class="text-xs ml-auto" style="color: var(--text-muted)">{{ item.published || '日期未知' }}</span>
        </div>
        <a :href="item.url" target="_blank" rel="noreferrer" class="text-base font-semibold leading-snug block mb-2" style="color: var(--text-primary)">
          {{ item.title }} ↗
        </a>
        <p class="text-xs leading-relaxed mb-3" style="color: var(--text-secondary)">{{ item.note }}</p>
        <div class="text-xs" style="color: var(--text-muted)">来源：{{ item.source }}</div>
      </article>
    </div>

    <div class="card-base p-6">
      <h2 class="text-xl font-bold mb-1" style="color: var(--text-primary)">长期政策基线</h2>
      <p class="text-sm mb-5" style="color: var(--text-secondary)">这些政策长期有效，适合放进方案模板与客户汇报材料；每日新增见上方列表。</p>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <a
          v-for="p in policyBaseline"
          :key="p.title"
          :href="p.url"
          target="_blank"
          rel="noreferrer"
          class="baseline-item"
        >
          <div class="text-xs mb-1" style="color: var(--text-muted)">{{ p.date }} · {{ p.org }}</div>
          <div class="text-sm font-semibold mb-1" style="color: var(--text-primary)">{{ p.title }}</div>
          <div class="text-xs" style="color: var(--text-secondary)">{{ p.impact }}</div>
        </a>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { policyBaseline } from '../data/site-profile'

const report = ref({ date: '', generatedAt: '', total: 0, groups: {}, items: [] })
const loading = ref(true)
const activeGroup = ref('全部')
const groupNames = ['医疗与医院', '机器人与人工智能', '环卫与低速无人车', '广东地方', '国家级']

const updatedAt = computed(() => {
  if (!report.value.generatedAt) return '尚未生成'
  const d = new Date(report.value.generatedAt)
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(d)
})

const visibleItems = computed(() => {
  const items = report.value.items || []
  if (activeGroup.value === '全部') return items
  return items.filter((i) => i.group === activeGroup.value)
})

onMounted(async () => {
  try {
    const res = await fetch('./public/data/policy-daily.json')
    if (res.ok) report.value = await res.json()
  } catch (e) {
    console.error('政策日报加载失败:', e)
  } finally {
    loading.value = false
  }
})
</script>

<style scoped>
.section-tag {
  display: inline-block;
  font-size: 11px;
  letter-spacing: 0.12em;
  color: var(--accent-orange);
  background: rgba(251, 146, 60, 0.1);
  padding: 4px 10px;
  border-radius: 999px;
}
.stat-card {
  text-align: left;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-card);
  cursor: pointer;
  transition: all 0.2s ease;
}
.stat-card:hover, .stat-card.active {
  border-color: var(--accent-blue);
  background: var(--bg-hover);
}
.group-chip {
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 999px;
  color: var(--accent-blue);
  background: rgba(91, 141, 239, 0.12);
}
.hit-chip {
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 999px;
  color: var(--accent-orange);
  background: rgba(251, 146, 60, 0.12);
}
.policy-card a:hover { color: var(--accent-blue) !important; }
.baseline-item {
  display: block;
  padding: 14px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-hover);
}
.baseline-item:hover { border-color: var(--border-strong); }
code {
  font-family: monospace;
  color: var(--accent-cyan);
}
</style>
