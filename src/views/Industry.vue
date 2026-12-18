<template>
  <div class="max-w-8xl mx-auto px-6 py-8">
    <div class="mb-8">
      <div class="section-tag">INDUSTRY FIT · 售前视角</div>
      <h1 class="text-3xl font-bold mt-3 mb-2" style="color: var(--text-primary)">行业适配分析</h1>
      <p class="text-sm max-w-3xl leading-relaxed" style="color: var(--text-secondary)">
        围绕 {{ profile.company }} 的两条业务线，把“政策 → 场景 → 客户关注点 → 售前动作”串成一条线。
        文中公司数据均为公开口径，实际项目请以招标文件、检测报告与合同边界为准。
      </p>
      <router-link to="/proposal" class="source-link" style="display: inline-block; margin-top: 12px">📑 去「方案工坊」按模板生成方案 PPT →</router-link>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-8">
      <div v-for="line in businessLines" :key="line.id" class="card-base p-6">
        <div class="flex items-center gap-3 mb-3">
          <span class="text-3xl">{{ line.icon }}</span>
          <h2 class="text-xl font-bold" style="color: var(--text-primary)">{{ line.name }}</h2>
        </div>
        <p class="text-sm leading-relaxed mb-4" style="color: var(--text-secondary)">{{ line.summary }}</p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
          <div>
            <div class="mini-title">典型场景</div>
            <ul class="mini-list">
              <li v-for="s in line.scenes" :key="s">· {{ s }}</li>
            </ul>
          </div>
          <div>
            <div class="mini-title">客户价值</div>
            <ul class="mini-list">
              <li v-for="v in line.value" :key="v">· {{ v }}</li>
            </ul>
          </div>
        </div>
        <div class="proof">{{ line.proof }}</div>
        <a :href="line.source" target="_blank" rel="noreferrer" class="source-link">查看来源：{{ line.sourceLabel }} ↗</a>
      </div>
    </div>

    <div class="card-base p-6 mb-8">
      <h2 class="text-xl font-bold mb-1" style="color: var(--text-primary)">售前五步法</h2>
      <p class="text-sm mb-5" style="color: var(--text-secondary)">从“讲产品”切换成“解问题”，每一步都留下可交付的文档。</p>
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
        <div v-for="item in presalesSteps" :key="item.step" class="step-card">
          <div class="step-num">{{ item.step }}</div>
          <div class="text-sm font-bold mb-2" style="color: var(--text-primary)">{{ item.title }}</div>
          <p class="text-xs leading-relaxed" style="color: var(--text-secondary)">{{ item.desc }}</p>
        </div>
      </div>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-8">
      <div class="card-base p-6">
        <h2 class="text-xl font-bold mb-4" style="color: var(--text-primary)">客户在问什么</h2>
        <div v-for="q in customerQuestions" :key="q.role" class="qa-item">
          <div class="qa-role">{{ q.role }}</div>
          <div class="text-sm mb-1" style="color: var(--text-primary)">“{{ q.care }}”</div>
          <div class="text-xs leading-relaxed" style="color: var(--text-secondary)">→ {{ q.answer }}</div>
        </div>
      </div>
      <div class="card-base p-6">
        <h2 class="text-xl font-bold mb-1" style="color: var(--text-primary)">政策—方案映射</h2>
        <p class="text-sm mb-4" style="color: var(--text-secondary)">每日新增政策见「政策日报」，这里是长期有效的政策基线。</p>
        <div class="flex flex-wrap gap-2">
          <a
            v-for="p in policyBaseline"
            :key="p.title"
            :href="p.url"
            target="_blank"
            rel="noreferrer"
            class="policy-chip"
          >{{ p.scope || '国内' }} · {{ p.date }} · {{ p.org }}</a>
        </div>
        <div class="mt-5 text-xs leading-relaxed" style="color: var(--text-muted)">
          国家卫健委官网链接在部分网络环境可能触发访问验证，可在浏览器中直接打开；政策原文以发布机构网站为准。
        </div>
      </div>
    </div>

    <div class="card-base p-6">
      <h2 class="text-xl font-bold mb-4" style="color: var(--text-primary)">政策脉络与售前动作</h2>
      <div class="timeline">
        <div v-for="p in policyBaseline" :key="p.title" class="timeline-item">
          <div class="timeline-date">{{ p.date }}</div>
          <div class="timeline-body">
            <a :href="p.url" target="_blank" rel="noreferrer" class="timeline-title">{{ p.title }} ↗</a>
            <div class="text-xs mb-2" style="color: var(--text-muted)">{{ p.scope || '国内' }} · {{ p.org }}</div>
            <div class="text-sm mb-1" style="color: var(--text-secondary)">{{ p.impact }}</div>
            <div class="text-xs" style="color: var(--accent-blue)">售前动作：{{ p.action }}</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { profile, businessLines, presalesSteps, customerQuestions, policyBaseline } from '../data/site-profile'
</script>

<style scoped>
.section-tag {
  display: inline-block;
  font-size: 11px;
  letter-spacing: 0.14em;
  color: var(--accent-blue);
  background: rgba(91, 141, 239, 0.1);
  padding: 4px 10px;
  border-radius: 999px;
}
.mini-title {
  font-size: 12px;
  font-weight: 700;
  margin-bottom: 6px;
  color: var(--text-primary);
}
.mini-list {
  font-size: 13px;
  line-height: 1.9;
  color: var(--text-secondary);
}
.proof {
  font-size: 12px;
  line-height: 1.7;
  color: var(--text-secondary);
  background: var(--bg-hover);
  border-left: 2px solid var(--accent-green);
  padding: 8px 10px;
  border-radius: 0 6px 6px 0;
}
.source-link {
  display: inline-block;
  margin-top: 10px;
  font-size: 12px;
  color: var(--accent-blue);
}
.source-link:hover { text-decoration: underline; }
.step-card {
  background: var(--bg-hover);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px;
}
.step-num {
  font-size: 22px;
  font-weight: 800;
  color: var(--accent-purple);
  margin-bottom: 10px;
}
.qa-item {
  padding: 12px 0;
  border-bottom: 1px solid var(--border);
}
.qa-item:last-child { border-bottom: none; }
.qa-role {
  font-size: 12px;
  color: var(--accent-orange);
  margin-bottom: 4px;
}
.policy-chip {
  font-size: 12px;
  padding: 6px 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  color: var(--text-secondary);
  background: var(--bg-hover);
}
.policy-chip:hover { color: var(--text-primary); border-color: var(--border-strong); }
.timeline { border-left: 1px solid var(--border-strong); padding-left: 20px; }
.timeline-item { position: relative; padding-bottom: 22px; }
.timeline-item:last-child { padding-bottom: 0; }
.timeline-item::before {
  content: '';
  position: absolute;
  left: -25px;
  top: 5px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--accent-blue);
}
.timeline-date { font-size: 12px; color: var(--text-muted); margin-bottom: 4px; }
.timeline-title { font-size: 15px; font-weight: 600; color: var(--text-primary); }
.timeline-title:hover { color: var(--accent-blue); }
</style>
