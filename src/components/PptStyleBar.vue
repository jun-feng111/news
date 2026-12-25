<template>
  <div class="card-base p-5 mb-8 style-bar">
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span class="text-sm font-semibold" style="color: var(--text-primary)">📚 PPT 模板（结构 · 逻辑 · 风格）</span>
      <span class="text-xs" style="color: var(--text-muted)">
        上传一份 .pptx 模板，拆解它的章节推进、逐页行文逻辑与重点，再按这套思路套写新方案
      </span>
      <span class="flex-1"></span>
      <button class="s-btn" :disabled="pptStyle.loading" @click="fileInput?.click()">
        {{ pptStyle.loading ? '正在拆解模板…' : pptStyle.loaded ? '更换模板' : '上传 .pptx 模板' }}
      </button>
      <input ref="fileInput" type="file" accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation" class="hidden" @change="onPick" />
    </div>

    <div
      v-if="!pptStyle.loaded"
      class="s-drop mt-3"
      :class="{ dragging }"
      @click="fileInput?.click()"
      @dragover.prevent="dragging = true"
      @dragleave.prevent="dragging = false"
      @drop.prevent="onDrop"
    >
      <div class="text-sm" style="color: var(--text-primary)">把 .pptx 模板拖到这里，或点击选择文件</div>
      <div class="text-xs mt-1" style="color: var(--text-muted)">
        支持 4:3 / 16:9、最大 500MB；自动拆解「章节怎么排、每页怎么论证、重点怎么强调」并完整保留页面结构 / 版式 / 图片 / 母版 / 配色。文件仅在本地浏览器处理，不上传服务器
      </div>
    </div>

    <template v-else>
      <div class="s-info mt-3">
        <div v-if="pptStyle.coverBg" class="s-cover">
          <img :src="pptStyle.coverBg" alt="模板封面底图" />
          <span>封面底图</span>
        </div>
        <div v-else-if="pptStyle.coverColor" class="s-cover s-cover-color" :style="{ background: '#' + pptStyle.coverColor }">
          <span>封面底色 #{{ pptStyle.coverColor }}</span>
        </div>

        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span class="text-sm font-semibold truncate" style="color: var(--text-primary)">{{ pptStyle.fileName }}</span>
            <span class="text-xs" style="color: var(--text-muted)">
              {{ pptStyle.slideCount }} 页 · {{ pptStyle.aspect }}<template v-if="pptStyle.theme?.font"> · 字体 {{ pptStyle.theme.font }}</template>
            </span>
            <span v-if="pptStyle.blueprint" class="s-tag">
              {{ pptStyle.blueprint.source === 'ai' ? 'AI 深度拆解写作思路' : '已拆解写作思路' }}
            </span>
          </div>
          <div class="s-swatches">
            <span v-for="s in swatches" :key="s.key" class="s-swatch" :title="`${s.label} #${s.hex}`">
              <i :style="{ background: '#' + s.hex }"></i>
              <em>{{ s.label }}</em>
            </span>
          </div>
          <div v-if="outlineHint" class="text-xs mt-1 truncate" style="color: var(--text-muted)" :title="outlineHint">
            章节脉络：{{ outlineHint }}
          </div>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-x-4 gap-y-2 mt-3">
        <label class="flex items-center gap-1.5 text-xs cursor-pointer" style="color: var(--text-secondary)">
          <input v-model="pptStyle.useBlueprint" type="checkbox" class="s-check" />
          <span>按模板写作思路套写新方案（论证逻辑、章节节奏、逐页行文）</span>
        </label>
        <label class="flex items-center gap-1.5 text-xs cursor-pointer" style="color: var(--text-secondary)">
          <input v-model="pptStyle.fullReuse" type="checkbox" class="s-check" />
          <span>完整复用模板（结构、版式、图片、母版，只换文字）</span>
        </label>
        <template v-if="!pptStyle.fullReuse">
          <label class="flex items-center gap-1.5 text-xs cursor-pointer" style="color: var(--text-secondary)">
            <input v-model="pptStyle.useTheme" type="checkbox" class="s-check" />
            套用模板配色与字体
          </label>
        </template>
        <span class="flex-1"></span>
        <button class="s-link" :disabled="pptStyle.blueprintLoading" @click="onRedecompose">
          {{ pptStyle.blueprintLoading ? '拆解中…' : '重新拆解逻辑' }}
        </button>
        <button class="s-link" @click="clearPptStyle">移除模板，用默认风格</button>
      </div>
      <p class="text-xs mt-2" style="color: var(--text-muted)">
        {{ pptStyle.fullReuse
          ? '完整复用：导出 PPT 与模板结构、图形、图片、配色、母版完全一致；正文内容按模板写作逻辑重新写，按页角色对齐填入对应版式。'
          : '仅提取模板的配色、字体与封面底图，正文按统一 16:9 版式重新排版，仍沿用模板写作思路。' }}
      </p>

      <!-- 写作思路拆解结果 -->
      <div v-if="pptStyle.blueprintLoading" class="s-blueprint mt-3 text-xs" style="color: var(--text-secondary)">
        正在拆解模板的内容逻辑与写作思路，请稍候…
      </div>
      <div v-else-if="pptStyle.blueprint" class="s-blueprint mt-3">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span class="text-xs font-semibold" style="color: var(--text-primary)">🧠 模板写作思路</span>
          <button class="s-link" @click="showBlueprint = !showBlueprint">
            {{ showBlueprint ? '收起详情' : '展开逐页写作逻辑' }}
          </button>
          <span v-if="pptStyle.blueprint.fallbackReason" class="text-xs" style="color: var(--text-muted)">
            （AI 拆解未成功，已用本地逻辑规则兜底）
          </span>
        </div>
        <div class="text-xs mt-1" style="color: var(--text-secondary)">{{ pptStyle.blueprint.narrative }}</div>
        <div v-if="showBlueprint" class="bp-body mt-3">
          <div v-if="pptStyle.blueprint.logicChain?.length" class="bp-block">
            <div class="bp-label">论证推进链</div>
            <div class="bp-line">{{ pptStyle.blueprint.logicChain.join(' → ') }}</div>
          </div>
          <div v-if="pptStyle.blueprint.chapters?.length" class="bp-block">
            <div class="bp-label">章节逻辑</div>
            <div v-for="(c, i) in pptStyle.blueprint.chapters" :key="i" class="bp-line">
              <strong>{{ c.title }}</strong>：{{ c.purpose || '围绕本章主题展开' }}<template v-if="c.pages?.length">（{{ c.pages.length }} 页）</template>
            </div>
          </div>
          <div class="bp-block">
            <div class="bp-label">逐页写作功能</div>
            <div v-for="p in pptStyle.blueprint.pageRoles" :key="p.no" class="bp-line">
              <span class="bp-no">P{{ p.no }}</span>
              <span class="bp-role">{{ p.roleLabel }}</span>
              <span>{{ p.writingLogic || p.pattern }}</span>
              <span v-if="p.focus" style="color: var(--text-muted)">｜重点：{{ p.focus }}</span>
            </div>
          </div>
          <div v-if="pptStyle.blueprint.priorities?.length" class="bp-block">
            <div class="bp-label">重点权重</div>
            <div class="bp-line">{{ pptStyle.blueprint.priorities.join('；') }}</div>
          </div>
          <div v-if="pptStyle.blueprint.writingRules?.length" class="bp-block">
            <div class="bp-label">套写规则</div>
            <div v-for="(r, i) in pptStyle.blueprint.writingRules" :key="i" class="bp-line">- {{ r }}</div>
          </div>
        </div>
      </div>

      <p v-if="pptStyle.blueprintError" class="text-xs mt-2 s-error">{{ pptStyle.blueprintError }}</p>
    </template>

    <p v-if="pptStyle.error" class="text-xs mt-2 s-error">{{ pptStyle.error }}</p>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { pptStyle, loadPptStyle, clearPptStyle, rebuildBlueprint } from '../pptx/template-style.js'
import { checkAiStatus, getAiConfig } from '../pptx/ai.js'

const fileInput = ref(null)
const dragging = ref(false)
const showBlueprint = ref(false)

const swatches = computed(() => {
  const t = pptStyle.theme || {}
  return [
    { key: 'primary', label: '主色', hex: t.primary },
    { key: 'sky', label: '辅助', hex: t.sky },
    { key: 'cyan', label: '点缀', hex: t.cyan },
    { key: 'navy', label: '深色', hex: t.navy },
    { key: 'ink', label: '文字', hex: t.ink },
    { key: 'white', label: '底色', hex: t.white },
  ].filter((s) => s.hex)
})

const outlineHint = computed(() =>
  (pptStyle.blueprint?.chapters || [])
    .map((c) => c.title)
    .filter(Boolean)
    .join(' → ') ||
  (pptStyle.slides || [])
    .map((s) => s.title)
    .filter((t) => t && t.length >= 2 && !/^[\d\s./-]+$/.test(t))
    .slice(0, 6)
    .join(' → '),
)

async function aiOpts() {
  const cfg = getAiConfig()
  try {
    const st = await checkAiStatus(cfg.proxyBase)
    if (st.ok && st.hasKey) return { useAi: true, model: cfg.model, proxyBase: cfg.proxyBase }
  } catch {
    // 未连接 AI 时使用本地逻辑规则拆解
  }
  return { useAi: false }
}

async function onPick(e) {
  const f = e.target.files?.[0]
  e.target.value = ''
  if (f) await loadPptStyle(f, await aiOpts())
}

async function onDrop(e) {
  dragging.value = false
  const files = [...(e.dataTransfer?.files || [])]
  const f = files.find((x) => /\.pptx$/i.test(x.name || ''))
  if (!f) {
    pptStyle.error = '拖入的文件不是 .pptx 模板，请重新选择'
    return
  }
  await loadPptStyle(f, await aiOpts())
}

async function onRedecompose() {
  await rebuildBlueprint(await aiOpts())
}
</script>

<style scoped>
.style-bar {
  border-color: var(--border-strong);
}
.s-btn {
  font-size: 12px;
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  color: var(--text-secondary);
  background: transparent;
  cursor: pointer;
  transition: color 0.2s ease, border-color 0.2s ease;
}
.s-btn:hover:not(:disabled) {
  color: var(--text-primary);
  border-color: var(--accent-blue);
}
.s-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.s-drop {
  border: 1px dashed var(--border-strong);
  border-radius: 10px;
  padding: 16px 14px;
  text-align: center;
  cursor: pointer;
  background: var(--bg-hover);
  transition: border-color 0.2s ease, background 0.2s ease;
}
.s-drop:hover,
.s-drop.dragging {
  border-color: var(--accent-blue);
  background: rgba(91, 141, 239, 0.06);
}
.s-info {
  display: flex;
  gap: 14px;
  align-items: stretch;
}
.s-cover {
  width: 132px;
  height: 76px;
  flex-shrink: 0;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--border-strong);
  position: relative;
  background: var(--bg-hover);
}
.s-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.s-cover span {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  font-size: 10px;
  line-height: 1.6;
  text-align: center;
  color: #fff;
  background: rgba(0, 0, 0, 0.5);
}
.s-cover-color span {
  background: transparent;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.6);
}
.s-swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-top: 8px;
}
.s-swatch {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--text-secondary);
}
.s-swatch i {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  border: 1px solid rgba(127, 143, 165, 0.4);
  display: inline-block;
}
.s-swatch em {
  font-style: normal;
}
.s-tag {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  color: var(--accent-blue);
  border: 1px solid var(--accent-blue);
}
.s-check {
  accent-color: #5b8def;
}
.s-link {
  font-size: 12px;
  color: var(--accent-blue);
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  text-decoration: underline;
}
.s-link:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.s-blueprint {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--bg-hover);
}
.bp-body {
  max-height: 300px;
  overflow-y: auto;
  padding-right: 4px;
}
.bp-block + .bp-block {
  margin-top: 9px;
}
.bp-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  margin-bottom: 3px;
}
.bp-line {
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--text-secondary);
}
.bp-no {
  display: inline-block;
  min-width: 26px;
  font-weight: 600;
  color: var(--text-muted);
}
.bp-role {
  display: inline-block;
  margin-right: 6px;
  padding: 0 6px;
  border-radius: 4px;
  font-size: 10.5px;
  color: var(--accent-blue);
  background: rgba(91, 141, 239, 0.12);
}
.s-error {
  color: #f87171;
}
.hidden {
  display: none;
}
</style>
