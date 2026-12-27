<template>
  <div class="max-w-8xl mx-auto px-6 py-8">
    <section class="hero card-base p-8 mb-8">
      <div class="section-tag">方案工坊</div>
      <h1 class="text-2xl md:text-3xl font-bold mt-3 mb-3" style="color: var(--text-primary)">
        {{ mode === 'doc' ? '导入需求文档，自动梳理逻辑并生成完整售前方案 PPT' : '把参考方案固化成模板，改几个参数就能导出 PPT' }}
      </h1>
      <p class="text-sm leading-relaxed max-w-3xl" style="color: var(--text-secondary)">
        {{
          mode === 'doc'
            ? '上传 Word、Excel 表格（.xlsx / .csv）、PPT（.pptx）或粘贴客户需求、参数说明，自动按页/按表提取标题、正文、设备清单、预算、点位与需求要点，并整理 PPT 备注、图表与图片，重构为「需求理解 → 总体方案 → 实施与保障」大纲；再配上现场照片和点位地图示意图，一键导出排版完整的 .pptx。本地解析与导出都在浏览器完成；开启 AI 辅助时，仅将文字发送至腾讯云 TokenHub 用于梳理与生成大纲，图片不上传。'
            : '选择一套模板，填写客户名称与关键参数，右侧实时看到整份 PPT 的大纲，点击导出即可得到可继续编辑的 .pptx。生成过程完全在本机浏览器完成，方案内容与客户信息不会上传。'
        }}
      </p>
      <div class="mode-tabs mt-5">
        <button class="mode-tab" :class="{ active: mode === 'doc' }" @click="mode = 'doc'">📄 文档智能生成</button>
        <button class="mode-tab" :class="{ active: mode === 'template' }" @click="mode = 'template'">🗂 模板直出（原功能）</button>
      </div>
    </section>

    <DocStudio v-show="mode === 'doc'" />

    <template v-if="mode === 'template'">
    <div class="mb-3">
      <h2 class="text-xl font-bold mb-1" style="color: var(--text-primary)">1. 选模板</h2>
      <p class="text-xs" style="color: var(--text-secondary)">模板提炼自真实参考方案，页序、版式与话术已固定，后续写方案只需填内容</p>
    </div>
    <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-8">
      <button
        v-for="t in templates"
        :key="t.id"
        class="tpl-card card-base p-5 text-left"
        :class="{ active: t.id === activeId }"
        @click="selectTemplate(t.id)"
      >
        <div class="flex items-center justify-between mb-2">
          <span class="tpl-badge">{{ t.badge }}</span>
          <span class="text-xs" style="color: var(--text-muted)">{{ t.pages.length }} 页</span>
        </div>
        <div class="text-base font-bold mb-1" style="color: var(--text-primary)">{{ t.name }}</div>
        <div class="text-xs leading-relaxed mb-3" style="color: var(--text-secondary)">{{ t.tagline }}</div>
        <div class="text-xs" style="color: var(--text-muted)">{{ t.sourceLabel }}</div>
      </button>
    </div>

    <PptStyleBar />

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <!-- 表单 -->
      <div class="lg:col-span-5">
        <div class="card-base p-6">
          <h2 class="text-xl font-bold mb-1" style="color: var(--text-primary)">2. 填写项目信息</h2>
          <p class="text-xs mb-4" style="color: var(--text-secondary)">改动会实时反映到右侧大纲；留空的字段使用默认占位</p>

          <div v-for="group in fieldGroups" :key="group.name" class="mb-5 last:mb-0">
            <div class="field-group-title">{{ group.name }}</div>
            <div class="grid grid-cols-1 xl:grid-cols-2 gap-3">
              <label v-for="f in group.fields" :key="f.key" class="field">
                <span class="field-label">{{ f.label }}</span>
                <input v-model="values[f.key]" class="field-input" :placeholder="f.placeholder || f.default || ''" />
              </label>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-3 mt-6">
            <button class="export-btn" :disabled="exporting" @click="onExport">
              {{ exporting ? '正在质检与导出…' : '质检并导出 .pptx' }}
            </button>
            <button class="reset-btn" :disabled="exporting" @click="resetValues">恢复默认</button>
          </div>
          <p v-if="status" class="text-xs mt-3 break-all" :class="statusError ? 'status-error' : 'status-ok'">{{ status }}</p>
          <div v-if="proposalQa" class="mt-2 text-xs leading-relaxed" style="color: var(--text-secondary)">
            输出前质检：<strong :style="{ color: proposalQa.passed ? '#16a34a' : '#ef4444' }">{{ proposalQa.passed ? '通过' : '未通过（已拦截下载）' }}</strong>
            · 评分 {{ proposalQa.report.score }}/100 · 成品 {{ proposalQa.slideCount }} 页 · 自动修正 {{ proposalQa.report.fixes.length }} 组排版项
            <template v-if="proposalQa.report.errors?.length">
              <div v-for="(e, i) in proposalQa.report.errors.slice(0, 5)" :key="i" style="color: #ef4444">· {{ e.message }}</div>
            </template>
          </div>
          <p class="text-xs mt-3 leading-relaxed" style="color: var(--text-muted)">
            页面为 16:9，导出后可在 PowerPoint / WPS 继续编辑；文中的 XX、X 等占位请按项目实际替换后再外发。
          </p>
        </div>
      </div>

      <!-- 大纲预览 -->
      <div class="lg:col-span-7">
        <div class="card-base p-6">
          <div class="flex items-center justify-between mb-4">
            <h2 class="text-xl font-bold" style="color: var(--text-primary)">3. 预览大纲</h2>
            <span class="text-xs" style="color: var(--text-muted)">{{ template.name }} · {{ outline.length }} 页 · 16:9</span>
          </div>
          <div class="outline-list">
            <div v-for="p in outline" :key="p.no" class="outline-item" :class="{ section: p.isSection }">
              <div class="outline-no">{{ String(p.no).padStart(2, '0') }}</div>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2 mb-1 flex-wrap">
                  <span class="layout-tag">{{ p.layoutLabel }}</span>
                  <span class="outline-title">{{ p.title }}</span>
                </div>
                <div class="outline-summary">{{ p.summary }}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    </template>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import DocStudio from '../components/DocStudio.vue'
import { pptTemplates, getTemplate } from '../data/ppt-templates/index.js'
import { resolvedPages, pageSummary, LAYOUT_LABELS } from '../pptx/template.js'
import PptStyleBar from '../components/PptStyleBar.vue'
import { pptStyleOptions } from '../pptx/template-style.js'

const mode = ref('doc')
const templates = pptTemplates
const activeId = ref(templates[0].id)
const template = computed(() => getTemplate(activeId.value))
const values = ref({})
const exporting = ref(false)
const status = ref('')
const statusError = ref(false)
const proposalQa = ref(null)

const GROUP_ORDER = ['基础信息', '项目参数', '测算参数', '勘察信息']
const fieldGroups = computed(() => {
  const map = new Map()
  for (const f of template.value.fields) {
    const g = f.group || '项目参数'
    if (!map.has(g)) map.set(g, [])
    map.get(g).push(f)
  }
  return [...map.entries()]
    .sort((a, b) => GROUP_ORDER.indexOf(a[0]) - GROUP_ORDER.indexOf(b[0]))
    .map(([name, fields]) => ({ name, fields }))
})

const resetValues = () => {
  const next = {}
  for (const f of template.value.fields) next[f.key] = f.default || ''
  values.value = next
  status.value = ''
  statusError.value = false
}

const selectTemplate = (id) => {
  if (id === activeId.value) return
  activeId.value = id
  resetValues()
}

const outline = computed(() => {
  const pages = resolvedPages(template.value, values.value)
  return pages.map((p, i) => ({
    no: i + 1,
    layout: p.layout,
    layoutLabel: LAYOUT_LABELS[p.layout] || p.layout,
    title: p.title || '',
    summary: pageSummary(p),
    isSection: p.layout === 'section',
  }))
})

const onExport = async () => {
  if (exporting.value) return
  exporting.value = true
  status.value = ''
  statusError.value = false
  try {
    proposalQa.value = null
    // 导出前先预检自动修复，生成后解包 XML 复核，只有质检通过才触发浏览器下载
    const { buildValidatedPptx, downloadBlobInBrowser } = await import('../pptx/build.js')
    const res = await buildValidatedPptx(template.value, values.value, pptStyleOptions())
    proposalQa.value = res
    if (res.passed) {
      downloadBlobInBrowser(res.blob, res.fileName)
      status.value = `已生成并通过输出前质检：${res.fileName}（成品 ${res.slideCount} 页 · 评分 ${res.report.score} · 自动优化 ${res.report.fixes.length} 组排版项），请查看浏览器下载。`
    } else {
      statusError.value = true
      status.value = `输出前质检发现 ${res.report.errors.length} 项阻断问题，已拦截下载，请查看下方问题明细。`
    }
  } catch (e) {
    console.error('[proposal] export failed', e)
    statusError.value = true
    status.value = `导出失败：${e?.message || e}`
  } finally {
    exporting.value = false
  }
}

resetValues()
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
.mode-tabs {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  border-radius: 12px;
  background: var(--bg-hover);
  border: 1px solid var(--border);
}
.mode-tab {
  font-size: 13px;
  font-weight: 600;
  padding: 8px 16px;
  border-radius: 9px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.2s ease;
}
.mode-tab:hover {
  color: var(--text-primary);
}
.mode-tab.active {
  color: #fff;
  background: var(--gradient-1);
  box-shadow: 0 4px 14px rgba(91, 141, 239, 0.25);
}
.tpl-card {
  display: block;
  cursor: pointer;
  text-align: left;
  border: 1px solid var(--border);
  transition: border-color 0.2s ease, transform 0.2s ease;
}
.tpl-card:hover {
  border-color: var(--border-strong);
  transform: translateY(-2px);
}
.tpl-card.active {
  border-color: var(--accent-blue);
  box-shadow: 0 0 0 1px var(--accent-blue) inset;
}
.tpl-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  color: var(--accent-blue);
  background: rgba(91, 141, 239, 0.12);
}
.field-group-title {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--accent-blue);
  margin-bottom: 10px;
  padding-bottom: 6px;
  border-bottom: 1px dashed var(--border);
}
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.field-label {
  font-size: 12px;
  color: var(--text-secondary);
}
.field-input {
  width: 100%;
  font-size: 13px;
  line-height: 1.4;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: var(--bg-hover);
  color: var(--text-primary);
  outline: none;
  transition: border-color 0.2s ease;
}
.field-input:focus {
  border-color: var(--accent-blue);
}
.field-input::placeholder {
  color: var(--text-muted);
}
.export-btn {
  font-size: 14px;
  font-weight: 600;
  padding: 10px 22px;
  border-radius: 10px;
  border: none;
  color: #fff;
  background: var(--gradient-1);
  cursor: pointer;
  transition: opacity 0.2s ease, transform 0.2s ease;
}
.export-btn:hover:not(:disabled) {
  transform: translateY(-1px);
}
.export-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.reset-btn {
  font-size: 13px;
  padding: 9px 16px;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  color: var(--text-secondary);
  background: transparent;
  cursor: pointer;
}
.reset-btn:hover:not(:disabled) {
  color: var(--text-primary);
}
.status-ok {
  color: var(--accent-blue);
}
.status-error {
  color: #f87171;
}
.outline-list {
  max-height: 720px;
  overflow-y: auto;
  padding-right: 4px;
}
.outline-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 9px 10px;
  border-radius: 8px;
  border: 1px solid transparent;
}
.outline-item + .outline-item {
  margin-top: 2px;
}
.outline-item:hover {
  background: var(--bg-hover);
}
.outline-item.section {
  background: rgba(91, 141, 239, 0.08);
  border-color: rgba(91, 141, 239, 0.2);
}
.outline-no {
  flex-shrink: 0;
  width: 28px;
  font-size: 13px;
  font-weight: 700;
  color: var(--accent-blue);
  padding-top: 1px;
}
.layout-tag {
  flex-shrink: 0;
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 4px;
  color: var(--text-secondary);
  border: 1px solid var(--border);
}
.outline-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}
.outline-summary {
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
}
</style>
