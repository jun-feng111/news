<template>
  <div class="card-base p-5 mb-8 style-bar">
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span class="text-sm font-semibold" style="color: var(--text-primary)">🎨 PPT 模板风格（可选）</span>
      <span class="text-xs" style="color: var(--text-muted)">
        上传一份 .pptx 模板，自动提取主题配色、字体与封面底图，生成的 PPT 跟随你的模板风格
      </span>
      <span class="flex-1"></span>
      <button class="s-btn" :disabled="pptStyle.loading" @click="fileInput?.click()">
        {{ pptStyle.loading ? '正在解析模板…' : pptStyle.loaded ? '更换模板' : '上传 .pptx 模板' }}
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
        支持 4:3 / 16:9、最大 500MB 模板；完整导入页面结构 / 版式 / 图片 / 母版 / 配色，只替换正文内容，其余保持与模板一致。文件仅在本地浏览器处理，不上传服务器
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
          </div>
          <div class="s-swatches">
            <span v-for="s in swatches" :key="s.key" class="s-swatch" :title="`${s.label} #${s.hex}`">
              <i :style="{ background: '#' + s.hex }"></i>
              <em>{{ s.label }}</em>
            </span>
          </div>
          <div v-if="outlineHint" class="text-xs mt-1 truncate" style="color: var(--text-muted)" :title="outlineHint">
            参考页序：{{ outlineHint }}
          </div>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-x-4 gap-y-2 mt-3">
        <label class="flex items-center gap-1.5 text-xs cursor-pointer" style="color: var(--text-secondary)">
          <input v-model="pptStyle.fullReuse" type="checkbox" class="s-check" />
          <span>完整复用模板（保留结构、版式、图片、母版，只换文字）</span>
        </label>
        <template v-if="!pptStyle.fullReuse">
          <label class="flex items-center gap-1.5 text-xs cursor-pointer" style="color: var(--text-secondary)">
            <input v-model="pptStyle.useTheme" type="checkbox" class="s-check" />
            套用模板配色与字体
          </label>
          <label
            v-if="pptStyle.coverBg || pptStyle.coverColor"
            class="flex items-center gap-1.5 text-xs cursor-pointer"
            style="color: var(--text-secondary)"
          >
            <input v-model="pptStyle.useCover" type="checkbox" class="s-check" />
            {{ pptStyle.coverBg ? '封面与结尾沿用模板底图' : '封面沿用模板底色' }}
          </label>
        </template>
        <span class="flex-1"></span>
        <button class="s-link" @click="clearPptStyle">移除模板，用默认风格</button>
      </div>
      <p class="text-xs mt-2" style="color: var(--text-muted)">
        {{ pptStyle.fullReuse
          ? '完整复用：输出 PPT 与模板的页面结构、图形、图片、配色、母版完全一致，仅把文字替换为本次方案内容；页数不足时自动复制模板版式页，多余页自动移除。'
          : '仅提取模板的配色、字体、封面底图与页序，正文按统一 16:9 版式重新排版。' }}
      </p>
    </template>

    <p v-if="pptStyle.error" class="text-xs mt-2 s-error">{{ pptStyle.error }}</p>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { pptStyle, loadPptStyle, clearPptStyle } from '../pptx/template-style.js'

const fileInput = ref(null)
const dragging = ref(false)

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
  (pptStyle.slides || [])
    .map((s) => s.title)
    .filter((t) => t && t.length >= 2 && !/^[\d\s./-]+$/.test(t))
    .slice(0, 6)
    .join(' → '),
)

async function onPick(e) {
  const f = e.target.files?.[0]
  e.target.value = ''
  if (f) await loadPptStyle(f)
}

async function onDrop(e) {
  dragging.value = false
  const files = [...(e.dataTransfer?.files || [])]
  const f = files.find((x) => /\.pptx$/i.test(x.name || ''))
  if (!f) {
    pptStyle.error = '拖入的文件不是 .pptx 模板，请重新选择'
    return
  }
  await loadPptStyle(f)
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
.s-error {
  color: #f87171;
}
.hidden {
  display: none;
}
</style>
