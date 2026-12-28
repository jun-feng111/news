<template>
  <div class="max-w-8xl mx-auto px-6 py-8">
    <div class="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-5">
      <div>
        <div class="section-tag">DAILY POLICY BRIEF · {{ snapshot.date || '加载中' }}</div>
        <h1 class="text-3xl font-bold mt-3 mb-2" style="color: var(--text-primary)">每日政策日报</h1>
        <p class="text-sm" style="color: var(--text-secondary)">
          汇集国内与海外政策、监管与标准动态，按售前关注方向分类。更新时间：{{ updatedAt }}
        </p>
      </div>
      <router-link to="/category/政策" class="text-sm" style="color: var(--accent-blue)">查看全部政策资讯 →</router-link>
    </div>

    <!-- 历史日期 -->
    <div v-if="dates.length > 1" class="flex flex-wrap items-center gap-2 mb-4">
      <span class="text-xs" style="color: var(--text-muted)">历史：</span>
      <button
        v-for="d in dates"
        :key="d"
        class="date-chip"
        :class="{ active: selectedDate === d }"
        @click="selectedDate = d"
      >{{ d }}</button>
    </div>

    <!-- 地区切换 + 搜索 -->
    <div class="flex flex-col md:flex-row md:items-center gap-3 mb-5">
      <div class="flex flex-wrap gap-2">
        <button
          v-for="r in regionOptions"
          :key="r"
          class="region-btn"
          :class="{ active: activeRegion === r }"
          @click="activeRegion = r"
        >{{ r }} <span class="opacity-70">{{ regionCount[r] || 0 }}</span></button>
      </div>
      <button
        v-if="macroCount > 0"
        class="region-btn"
        :class="{ active: showMacro }"
        @click="showMacro = !showMacro"
      >{{ showMacro ? '隐藏宏观政策' : `显示宏观政策 ${macroCount}` }}</button>
      <input v-model.trim="keyword" class="search-input md:ml-auto" placeholder="搜索标题、来源、主题、关键词…" />
    </div>

    <!-- 领域统计 -->
    <div class="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
      <button
        v-for="g in groupNames"
        :key="g"
        class="stat-card"
        :class="{ active: activeGroup === g }"
        @click="selectGroup(g)"
      >
        <div class="text-xs mb-1" style="color: var(--text-secondary)">{{ g }}</div>
        <div class="flex items-baseline gap-2">
          <span class="text-2xl font-bold" style="color: var(--text-primary)">{{ tagCount[g] || 0 }}</span>
          <span v-if="!showMacro && macroInGroupCount[g] > 0" class="text-[11px]" style="color: var(--text-muted)">含宏观 {{ macroInGroupCount[g] }}</span>
        </div>
      </button>
    </div>

    <div v-if="loading" class="flex justify-center py-20">
      <el-icon class="is-loading" :size="40" style="color: var(--text-muted)"><Loading /></el-icon>
    </div>
    <div v-else-if="visibleItems.length === 0" class="card-base p-10 text-center">
      <div class="text-4xl mb-3">📭</div>
      <div style="color: var(--text-primary)">当前筛选下暂无政策</div>
      <p class="text-sm mt-2" style="color: var(--text-secondary)">{{ emptyReason }}</p>
      <div class="flex flex-wrap justify-center gap-3 mt-4">
        <button v-if="!showMacro && macroCount > 0" class="region-btn active" @click="showMacro = true">显示宏观政策（{{ macroCount }}）</button>
        <button v-if="activeGroup !== '全部' || activeRegion !== '全部' || keyword" class="region-btn" @click="resetFilters">重置筛选条件</button>
      </div>
    </div>
    <div v-else class="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-8">
      <article v-for="item in visibleItems" :key="item.id" class="card-base p-5 policy-card">
        <div class="flex flex-wrap items-center gap-2 mb-3">
          <span class="area-chip">{{ item.region }} · {{ item.area || '综合' }}</span>
          <span v-for="t in item.tags || []" :key="t" class="group-chip">{{ t }}</span>
          <span class="rel-chip" :class="relClass(item.relevance)">{{ item.relevance }}</span>
          <span class="text-xs ml-auto" style="color: var(--text-muted)">{{ item.published || '日期未知' }}</span>
        </div>
        <a :href="item.url" target="_blank" rel="noreferrer" class="text-base font-semibold leading-snug block mb-2" style="color: var(--text-primary)">
          {{ item.title }} ↗
        </a>
        <p class="text-xs leading-relaxed mb-2" style="color: var(--text-secondary)">{{ item.note }}</p>
        <p v-if="item.summary" class="text-xs leading-relaxed mb-3" style="color: var(--text-muted)">摘要：{{ item.summary }}</p>
        <div v-if="item.topics?.length" class="flex flex-wrap gap-1.5 mb-3">
          <span v-for="tp in item.topics" :key="tp" class="topic-chip">命中：{{ tp }}</span>
        </div>
        <div class="text-xs" style="color: var(--text-muted)">
          来源：{{ item.source }}<span v-if="item.sourceType"> · {{ item.sourceType }}</span>
        </div>
      </article>
    </div>

    <!-- 长期基线 -->
    <div class="card-base p-6">
      <h2 class="text-xl font-bold mb-1" style="color: var(--text-primary)">长期政策基线</h2>
      <p class="text-sm mb-5" style="color: var(--text-secondary)">这些政策 / 法规长期有效，适合放进方案模板与客户汇报材料；每日新增见上方列表。</p>

      <h3 class="baseline-heading">国内政策基线</h3>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3 mb-6">
        <a
          v-for="p in baselineDomestic"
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

      <h3 class="baseline-heading">国际法规与标准基线</h3>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <a
          v-for="p in baselineIntl"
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

const EMPTY = { date: '', generatedAt: '', total: 0, items: [] }

const report = ref(EMPTY)
const history = ref([])
const selectedDate = ref('')
const loading = ref(true)
const activeGroup = ref('全部')
const activeRegion = ref('全部')
const keyword = ref('')
const showMacro = ref(false)

const groupNames = ['医疗与医院', '机器人与人工智能', '环卫与低速无人车', '广东地方', '国家级']
const regionOptions = ['全部', '国内', '国际']

const baselineDomestic = computed(() => policyBaseline.filter((p) => (p.scope || '国内') === '国内'))
const baselineIntl = computed(() => policyBaseline.filter((p) => p.scope === '国际'))

const dates = computed(() => {
  if (history.value.length) return history.value.map((h) => h.date)
  return report.value.date ? [report.value.date] : []
})

const snapshot = computed(() => {
  if (selectedDate.value) {
    const found = history.value.find((h) => h.date === selectedDate.value)
    if (found) return found
    if (report.value.date === selectedDate.value) return report.value
  }
  if (report.value.date) return report.value
  return history.value[0] || EMPTY
})

const updatedAt = computed(() => {
  if (!snapshot.value.generatedAt) return '尚未生成'
  const d = new Date(snapshot.value.generatedAt)
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(d)
})

const baseItems = computed(() => {
  const items = snapshot.value.items || []
  if (activeRegion.value === '全部') return items
  return items.filter((i) => i.region === activeRegion.value)
})

// 地区按钮、领域卡片数字与实际列表统一口径（均随“显示宏观政策”开关同步）
const regionCount = computed(() => {
  const items = macroFilteredItems.value
  return {
    全部: items.length,
    国内: items.filter((i) => i.region === '国内').length,
    国际: items.filter((i) => i.region === '国际').length,
  }
})

const macroFilteredItems = computed(() => {
  if (showMacro.value) return baseItems.value
  return baseItems.value.filter((i) => i.relevance !== '宏观政策')
})

const tagCount = computed(() => {
  const items = macroFilteredItems.value
  return Object.fromEntries(groupNames.map((g) => [g, items.filter((i) => (i.tags || []).includes(g)).length]))
})

const macroInGroupCount = computed(() => {
  const macroItems = baseItems.value.filter((i) => i.relevance === '宏观政策')
  return Object.fromEntries(groupNames.map((g) => [g, macroItems.filter((i) => (i.tags || []).includes(g)).length]))
})

const macroCount = computed(() => baseItems.value.filter((i) => i.relevance === '宏观政策').length)

const emptyReason = computed(() => {
  if (!showMacro.value && macroCount.value > 0) {
    return `有 ${macroCount.value} 条「宏观政策」当前被隐藏，其中可能包含国家级政策。点击下方按钮即可展开查看。`
  }
  if (keyword.value) return `关键词「${keyword.value}」在当前筛选范围内没有匹配结果，可尝试清空关键词。`
  return '当前日期、地区或领域组合下没有匹配的政策条目，可切换其他条件试试。'
})

const visibleItems = computed(() => {
  let items = baseItems.value
  if (!showMacro.value) items = items.filter((i) => i.relevance !== '宏观政策')
  if (activeGroup.value !== '全部') items = items.filter((i) => (i.tags || []).includes(activeGroup.value))
  const kw = keyword.value.toLowerCase()
  if (kw) {
    items = items.filter((i) =>
      `${i.title || ''} ${i.source || ''} ${(i.topics || []).join(' ')} ${(i.tags || []).join(' ')} ${(i.keywords || []).join(' ')} ${i.summary || ''}`
        .toLowerCase()
        .includes(kw),
    )
  }
  return items
})

function selectGroup(g) {
  const next = activeGroup.value === g ? '全部' : g
  activeGroup.value = next
  // 若该领域非宏观条目为空、但包含宏观政策（如“国家级”），点击时自动展开宏观政策避免空列表
  if (next !== '全部' && !showMacro.value) {
    const pool = baseItems.value.filter((i) => (i.tags || []).includes(next))
    const nonMacro = pool.filter((i) => i.relevance !== '宏观政策').length
    const macro = pool.length - nonMacro
    if (nonMacro === 0 && macro > 0) showMacro.value = true
  }
}

function resetFilters() {
  activeGroup.value = '全部'
  activeRegion.value = '全部'
  keyword.value = ''
}

function relClass(rel) {
  if (rel === '重点相关') return 'rel-hit'
  if (rel === '行业相关') return 'rel-industry'
  return 'rel-macro'
}

onMounted(async () => {
  try {
    const [curRes, hisRes] = await Promise.all([
      fetch('./public/data/policy-daily.json', { cache: 'no-store' }),
      fetch('./public/data/policy-daily-history.json', { cache: 'no-store' }).catch(() => null),
    ])
    if (curRes.ok) report.value = await curRes.json()
    if (hisRes && hisRes.ok) {
      const h = await hisRes.json()
      if (Array.isArray(h) && h.length) history.value = h
    }
  } catch (e) {
    console.error('政策日报加载失败:', e)
  } finally {
    selectedDate.value = report.value.date || (history.value[0]?.date || '')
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
.date-chip {
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.2s ease;
}
.date-chip:hover, .date-chip.active {
  border-color: var(--accent-blue);
  color: var(--text-primary);
  background: var(--bg-hover);
}
.region-btn {
  font-size: 13px;
  padding: 6px 14px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.2s ease;
}
.region-btn:hover, .region-btn.active {
  border-color: var(--accent-blue);
  color: var(--text-primary);
  background: var(--bg-hover);
}
.search-input {
  width: 100%;
  max-width: 280px;
  height: 36px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: 13px;
  outline: none;
}
.search-input:focus { border-color: var(--accent-blue); }
.search-input::placeholder { color: var(--text-muted); }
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
.area-chip {
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 999px;
  color: var(--text-secondary);
  background: var(--bg-hover);
  border: 1px solid var(--border);
}
.group-chip {
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 999px;
  color: var(--accent-blue);
  background: rgba(91, 141, 239, 0.12);
}
.rel-chip {
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 999px;
}
.rel-hit {
  color: var(--accent-orange);
  background: rgba(251, 146, 60, 0.12);
}
.rel-industry {
  color: var(--accent-blue);
  background: rgba(91, 141, 239, 0.12);
}
.rel-macro {
  color: var(--text-muted);
  background: var(--bg-hover);
}
.topic-chip {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 6px;
  color: var(--accent-cyan);
  background: rgba(34, 211, 238, 0.08);
}
.policy-card a:hover { color: var(--accent-blue) !important; }
.baseline-heading {
  font-size: 13px;
  font-weight: 700;
  margin-bottom: 12px;
  color: var(--text-secondary);
}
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
