<template>
  <div class="max-w-8xl mx-auto px-6 py-8">
    <section class="hero card-base p-8 mb-8">
      <h1 class="text-3xl md:text-4xl font-bold mb-3" style="color: var(--text-primary)">{{ profile.tagline }}</h1>
      <p class="text-sm md:text-base leading-relaxed max-w-3xl mb-5" style="color: var(--text-secondary)">{{ profile.intro }}</p>
      <div class="flex flex-wrap items-center gap-3">
        <router-link to="/industry" class="cta primary">🏥 行业适配分析</router-link>
        <router-link to="/policy-daily" class="cta">📜 今日政策日报</router-link>
        <router-link to="/proposal" class="cta">📑 方案工坊</router-link>
        <span class="text-xs" style="color: var(--text-muted)">{{ profile.company }}</span>
      </div>
    </section>

    <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-8">
      <router-link to="/industry" class="card-base p-5 quick-card">
        <div class="text-2xl mb-2">🎯</div>
        <div class="text-base font-bold mb-1" style="color: var(--text-primary)">售前方案能力</div>
        <div class="text-xs" style="color: var(--text-secondary)">需求诊断 → 场景设计 → 技术答疑 → 标书支撑</div>
      </router-link>
      <router-link to="/proposal" class="card-base p-5 quick-card">
        <div class="text-2xl mb-2">📑</div>
        <div class="text-base font-bold mb-1" style="color: var(--text-primary)">方案工坊</div>
        <div class="text-xs" style="color: var(--text-secondary)">选模板 · 填参数 · 导出可编辑 PPT</div>
      </router-link>
      <router-link to="/policy-daily" class="card-base p-5 quick-card">
        <div class="text-2xl mb-2">📜</div>
        <div class="text-base font-bold mb-1" style="color: var(--text-primary)">每日政策情报</div>
        <div class="text-xs" style="color: var(--text-secondary)">国家级 · 医疗机器人 · 无人环卫 · 广东地方</div>
      </router-link>
      <router-link to="/articles" class="card-base p-5 quick-card">
        <div class="text-2xl mb-2">📰</div>
        <div class="text-base font-bold mb-1" style="color: var(--text-primary)">行业资讯流</div>
        <div class="text-xs" style="color: var(--text-secondary)">今日政策 {{ policyCount }} 条 · 全部资讯 {{ articles.length }} 篇</div>
      </router-link>
    </div>

    <div class="flex items-end justify-between mb-6">
      <div>
        <h2 class="text-2xl font-bold mb-1" style="color: var(--text-primary)">今日情报精选</h2>
        <p class="text-sm" style="color: var(--text-secondary)">{{ dateStr }} · 自动采集与筛选</p>
      </div>
    </div>

    <div v-if="loading" class="flex justify-center py-20">
      <el-icon class="is-loading" :size="40" style="color: var(--text-muted)"><Loading /></el-icon>
    </div>
    <div v-else-if="filteredTopArticles.length === 0 && focusArticles.length === 0 && policyHighlights.length === 0" class="text-center py-20" style="color: var(--text-muted)">
      {{ t('common.no_data') }}
    </div>
    <div v-else>
      <!-- 今日重点政策（直接来自政策日报） -->
      <div v-if="policyHighlights.length" class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <a
          v-for="p in policyHighlights"
          :key="p.id"
          :href="p.url"
          target="_blank"
          rel="noreferrer"
          class="card-base p-4 policy-highlight"
        >
          <div class="text-xs mb-2" style="color: var(--accent-orange)">重点政策 · {{ p.published || '日期未知' }}</div>
          <div class="text-sm font-semibold leading-snug mb-2" style="color: var(--text-primary)">{{ p.title }}</div>
          <div class="text-xs" style="color: var(--text-muted)">{{ p.source }} · {{ (p.tags || []).join(' / ') }}</div>
        </a>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-8">
        <div class="lg:col-span-2">
          <HeroCard v-if="heroArticle" :article="heroArticle" />
        </div>
        <div class="space-y-4">
          <ArticleCard v-for="article in sideArticles" :key="article.id" :article="article" />
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div class="lg:col-span-2">
          <div class="flex items-center justify-between mb-4">
            <h2 class="text-xl font-bold" style="color: var(--text-primary)">最新资讯</h2>
            <router-link to="/articles" class="text-sm" style="color: var(--accent-blue)">查看全部 →</router-link>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ArticleCard
              v-for="(article, i) in latestArticles"
              :key="article.id"
              :article="article"
              class="stagger-item"
              :style="{ animationDelay: `${i * 50}ms` }"
            />
          </div>
        </div>
        <div>
          <TopList :items="filteredTopArticles" />
          <router-link to="/policy-daily" class="card-base mt-4 p-4 flex items-center gap-3">
            <span class="text-2xl">📜</span>
            <div>
              <div class="text-sm font-bold" style="color: var(--text-primary)">今日政策日报</div>
              <div class="text-xs" style="color: var(--text-secondary)">国家政策 · 医疗机器人 · 无人环卫</div>
            </div>
            <span class="ml-auto" style="color: var(--text-muted)">→</span>
          </router-link>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { onMounted, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import HeroCard from '../components/HeroCard.vue'
import ArticleCard from '../components/ArticleCard.vue'
import TopList from '../components/TopList.vue'
import { useArticles } from '../composables/useArticles'
import { profile } from '../data/site-profile'

const { t, locale } = useI18n()
const { articles, topArticles, loading, loadData } = useArticles()
const policyCount = ref(0)
const policyHighlights = ref([])

// 售前个人站只展示与行业/政策相关的资讯，过滤掉就业、社会、开发等无关板块
const FOCUS_CATEGORIES = ['政策', 'AI', '科技', '财经']
const focusArticles = computed(() => articles.value.filter(a => FOCUS_CATEGORIES.includes(a.category)))
const filteredTopArticles = computed(() => topArticles.value.filter(a => FOCUS_CATEGORIES.includes(a.category)))

const dateStr = computed(() => new Date().toLocaleDateString(locale.value === 'zh' ? 'zh-CN' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' }))

const heroArticle = computed(() => filteredTopArticles.value[0] || focusArticles.value[0] || null)
const sideArticles = computed(() => filteredTopArticles.value.slice(1, 4))
const latestArticles = computed(() => {
  const topIds = new Set(filteredTopArticles.value.map(a => a.id))
  return focusArticles.value
    .filter(a => !topIds.has(a.id))
    .sort((a, b) => new Date(b.published || 0) - new Date(a.published || 0))
    .slice(0, 8)
})

const loadPolicyCount = async () => {
  try {
    const res = await fetch('./public/data/policy-daily.json', { cache: 'no-store' })
    if (!res.ok) return
    const data = await res.json()
    policyCount.value = (data.items || []).length
    policyHighlights.value = (data.items || [])
      .filter(i => i.relevance === '重点相关')
      .slice(0, 3)
  } catch {
    policyCount.value = 0
  }
}

onMounted(() => {
  loadData()
  loadPolicyCount()
})
</script>

<style scoped>
.hero {
  background: linear-gradient(135deg, rgba(91, 141, 239, 0.08), rgba(167, 139, 250, 0.06));
  border-color: var(--border-strong);
}
.section-tag {
  display: inline-block;
  font-size: 11px;
  letter-spacing: 0.12em;
  color: var(--accent-blue);
  background: rgba(91, 141, 239, 0.1);
  padding: 4px 10px;
  border-radius: 999px;
}
.cta {
  font-size: 14px;
  font-weight: 600;
  padding: 9px 16px;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  color: var(--text-primary);
  background: var(--bg-hover);
}
.cta.primary {
  color: #fff;
  border-color: transparent;
  background: var(--gradient-1);
}
.cta:hover { transform: translateY(-1px); }
.quick-card { display: block; }
.policy-highlight { display: block; transition: border-color 0.2s ease, transform 0.2s ease; }
.policy-highlight:hover { border-color: var(--accent-blue); transform: translateY(-2px); }
</style>
