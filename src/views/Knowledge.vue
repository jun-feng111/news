<template>
  <div class="max-w-7xl mx-auto px-4 sm:px-6 py-8">
    <!-- 页头 -->
    <div class="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div>
        <h1 class="text-3xl font-bold mb-2" style="color: var(--text-primary)">📚 知识库 · 内部资料库（RAG）</h1>
        <p class="text-sm m-0" style="color: var(--text-secondary)">
          把产品参数表、公司介绍、历史标书、竞品资料、成功案例存进专属知识库；支持全文片段检索、带引用来源的 AI 问答，并在「方案工坊」生成大纲时自动参考。
        </p>
      </div>
      <div class="flex items-center gap-2">
        <span class="kb-pill" :class="cloudOk ? 'ok' : 'muted'">{{ cloudOk ? '知识库服务已连接' : '服务未连接（纯静态模式）' }}</span>
        <el-button size="small" @click="reloadAll">刷新</el-button>
      </div>
    </div>

    <el-alert
      v-if="!cloudOk"
      type="warning"
      :closable="false"
      show-icon
      class="mb-5"
      title="当前未连接到服务器知识库接口"
      description="请在部署了 serve.mjs 的站点（阿里云服务器版）使用本功能。纯静态 GitHub Pages 模式下不会写入任何数据，原有功能不受影响。"
    />

    <!-- 统计 -->
    <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
      <div class="kb-stat"><div class="kb-stat-num">{{ stats.docCount || 0 }}</div><div class="kb-stat-label">已收录资料（份）</div></div>
      <div class="kb-stat"><div class="kb-stat-num">{{ stats.chunkCount || 0 }}</div><div class="kb-stat-label">检索片段数（块）</div></div>
      <div class="kb-stat"><div class="kb-stat-num">{{ formatWan(stats.charCount || 0) }}</div><div class="kb-stat-label">资料总字数</div></div>
      <div class="kb-stat"><div class="kb-stat-num">{{ aiReadyText }}</div><div class="kb-stat-label">RAG 问答 / 方案引用</div></div>
    </div>

    <div class="grid lg:grid-cols-2 gap-5 mb-5">
      <!-- ① 导入资料 -->
      <div class="card-base p-5">
        <h2 class="text-lg font-bold mb-3 mt-0" style="color: var(--text-primary)">① 导入内部资料</h2>
        <el-radio-group v-model="importTab" size="small" class="mb-4">
          <el-radio-button value="file">上传文件</el-radio-button>
          <el-radio-button value="text">粘贴文本</el-radio-button>
          <el-radio-button value="news">导入站内资讯</el-radio-button>
        </el-radio-group>

        <!-- 文件上传 -->
        <div v-if="importTab === 'file'">
          <p class="text-xs mb-3 mt-0" style="color: var(--text-muted)">
            支持 PDF / Word(.docx) / Excel(.xlsx,.csv) / PPT(.pptx) / TXT / Markdown。文件在你的浏览器里本地提取文字，仅上传文字入库。
          </p>
          <input ref="fileInput" type="file" multiple accept=".pdf,.docx,.txt,.md,.markdown,.xlsx,.csv,.pptx,.json" style="display:none" @change="onPickFiles" />
          <div class="flex flex-wrap items-center gap-2 mb-3">
            <el-button type="primary" size="small" :loading="parsingFiles" @click="fileInput?.click()">
              {{ parsingFiles ? '正在解析文件…' : '选择文件' }}
            </el-button>
            <span v-if="parseProgress" class="text-xs" style="color: var(--text-muted)">{{ parseProgress }}</span>
          </div>

          <div v-if="fileQueue.length" class="mb-3 kb-queue">
            <div v-for="(item, idx) in fileQueue" :key="idx" class="kb-queue-row">
              <div class="min-w-0 flex-1">
                <div class="text-xs font-semibold truncate" style="color: var(--text-primary)">{{ item.title }}</div>
                <div class="text-xs" :style="{ color: item.error ? '#dc2626' : 'var(--text-muted)' }">
                  {{ item.error || `${item.ext.toUpperCase()} · ${item.content.length.toLocaleString()} 字` }}
                </div>
              </div>
              <el-button link type="danger" size="small" @click="fileQueue.splice(idx, 1)">移除</el-button>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2 mb-2">
            <el-select v-model="uploadKind" size="small" style="width: 150px" placeholder="资料分类">
              <el-option v-for="(label, key) in KINDS" :key="key" :label="label" :value="key" />
            </el-select>
            <el-button size="small" type="success" :disabled="!validQueue.length || uploading" :loading="uploading" @click="submitFiles">
              入库 {{ validQueue.length }} 份资料
            </el-button>
            <el-button v-if="fileQueue.length" size="small" text :disabled="uploading" @click="fileQueue = []">清空列表</el-button>
          </div>
          <p class="text-xs m-0" style="color: var(--text-muted)">旧版 .doc/.xls/.ppt 请先另存为 .docx/.xlsx/.pptx；扫描件 PDF 若无法提取文字请先 OCR。</p>
        </div>

        <!-- 粘贴文本 -->
        <div v-else-if="importTab === 'text'">
          <div class="grid grid-cols-3 gap-2 mb-2">
            <el-input v-model="textForm.title" placeholder="资料标题（如：S1 产品参数白皮书）" class="col-span-2" />
            <el-select v-model="textForm.kind" placeholder="分类">
              <el-option v-for="(label, key) in KINDS" :key="key" :label="label" :value="key" />
            </el-select>
          </div>
          <el-input v-model="textForm.tags" placeholder="标签（可选，逗号分隔，如：S1,清扫,参数）" class="mb-2" />
          <el-input v-model="textForm.content" type="textarea" :rows="8" placeholder="粘贴标书条款、产品参数、方案文案、竞品调研笔记或网页正文…" />
          <div class="flex items-center justify-between mt-3">
            <span class="text-xs" style="color: var(--text-muted)">共 {{ textForm.content.trim().length }} 字（单份建议不超过 20 万字）</span>
            <el-button type="primary" size="small" :loading="uploading" @click="submitText">保存入库</el-button>
          </div>
        </div>

        <!-- 站内资讯导入 -->
        <div v-else>
          <p class="text-xs mb-3 mt-0" style="color: var(--text-muted)">
            直接从本站 3 万+ 篇行业资讯库里，把指定主题的文章正文抓进知识库，让 AI 写方案时能引用真实落地案例与政策动态。
          </p>
          <div class="flex flex-wrap gap-2 mb-3">
            <el-input v-model="newsForm.query" placeholder="输入关键词，如：无人环卫 中标 / 深圳 环卫" style="flex:1; min-width:200px" @keyup.enter="submitNews" />
            <el-select v-model="newsForm.limit" style="width: 110px">
              <el-option :value="3" label="前 3 篇" />
              <el-option :value="5" label="前 5 篇" />
              <el-option :value="10" label="前 10 篇" />
            </el-select>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <el-select v-model="newsForm.kind" size="small" style="width: 150px">
              <el-option v-for="(label, key) in KINDS" :key="key" :label="label" :value="key" />
            </el-select>
            <el-button type="primary" size="small" :loading="uploading" @click="submitNews">
              {{ uploading ? '正在导入正文…' : '检索并导入正文' }}
            </el-button>
          </div>
          <div v-if="newsImported.length" class="mt-3 text-xs" style="color: var(--text-secondary)">
            本次成功导入 {{ newsImported.length }} 篇：
            <ul class="mt-1 pl-4">
              <li v-for="d in newsImported" :key="d.id">{{ d.title }}（{{ d.chunkCount }} 段）</li>
            </ul>
          </div>
        </div>
      </div>

      <!-- ② 检索与 AI 问答 -->
      <div class="card-base p-5 flex flex-col">
        <h2 class="text-lg font-bold mb-3 mt-0" style="color: var(--text-primary)">② 资料检索与 AI 问答</h2>
        <el-radio-group v-model="queryTab" size="small" class="mb-3">
          <el-radio-button value="search">检索资料片段</el-radio-button>
          <el-radio-button value="qa">AI 基于知识库回答</el-radio-button>
        </el-radio-group>
        <div class="flex gap-2 mb-3">
          <el-input
            v-model="queryText"
            :placeholder="queryTab === 'qa' ? '例如：公司清扫机器人在校园场景有什么优势？' : '输入关键词，例如：续航 清扫面积'"
            clearable
            @keyup.enter="queryTab === 'qa' ? runQa() : runSearch()"
          />
          <el-button type="primary" :loading="queryTab === 'qa' ? qaLoading : searchLoading" @click="queryTab === 'qa' ? runQa() : runSearch()">
            {{ queryTab === 'qa' ? '提问' : '检索' }}
          </el-button>
        </div>
        <div class="flex flex-wrap gap-2 mb-3">
          <el-tag
            v-for="s in sampleQueries" :key="s"
            size="small" effect="plain" class="cursor-pointer"
            @click="queryText = s; queryTab === 'qa' ? runQa() : runSearch()"
          >{{ s }}</el-tag>
        </div>

        <!-- 片段检索结果 -->
        <div v-if="queryTab === 'search'" class="flex-1">
          <p v-if="searched && !results.length" class="text-xs py-6 text-center m-0" style="color: var(--text-muted)">
            没有匹配到资料片段。可先导入相关文件，或把问题里的一两个核心词（如「清扫」「续航」）单独搜一下。
          </p>
          <div v-else class="space-y-3 max-h-[520px] overflow-y-auto pr-1">
            <div v-for="it in results" :key="it.cid" class="kb-result">
              <div class="flex flex-wrap items-center gap-2 mb-1">
                <span class="font-semibold text-xs" style="color: var(--text-primary)">{{ it.title }}</span>
                <el-tag size="small" effect="plain">{{ it.kindLabel }}</el-tag>
                <span class="text-xs" style="color: var(--text-muted)">第 {{ it.seq }} 段</span>
              </div>
              <p class="text-xs leading-relaxed m-0 kb-snippet" v-html="highlight(it.snippet)"></p>
            </div>
          </div>
        </div>

        <!-- AI 问答结果 -->
        <div v-else class="flex-1">
          <p v-if="!qaAnswer && !qaLoading" class="text-xs leading-relaxed" style="color: var(--text-muted)">
            流程：先从知识库检索最相关的 5 段资料 → 连同问题一起交给大模型生成答案 → 严格标注参考资料来源。回答下方可点开核对原文。
          </p>
          <div v-if="qaLoading && !qaAnswer" class="text-xs py-6 text-center" style="color: var(--accent-blue)">
            {{ qaStage }}
          </div>
          <div v-if="qaAnswer" class="kb-answer" v-html="renderAnswer(qaAnswer)"></div>
          <div v-if="qaSources.length" class="mt-3">
            <div class="text-xs font-semibold mb-2" style="color: var(--text-primary)">参考来源（共 {{ qaSources.length }} 段）</div>
            <div class="space-y-2">
              <div v-for="s in qaSources" :key="s.ref" class="kb-result text-xs">
                <div class="font-semibold mb-1" style="color: var(--text-primary)">[资料{{ s.ref }}] {{ s.title }}（第 {{ s.seq }} 段）</div>
                <div style="color: var(--text-muted)">{{ s.snippet }}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ③ 已入库资料列表 -->
    <div class="card-base p-5">
      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 class="text-lg font-bold m-0" style="color: var(--text-primary)">③ 已入库资料（{{ docs.length }}）</h2>
        <div class="flex flex-wrap items-center gap-2">
          <el-select v-model="filterKind" placeholder="全部分类" clearable size="small" style="width: 150px">
            <el-option v-for="(label, key) in KINDS" :key="key" :label="label" :value="key" />
          </el-select>
          <el-input v-model="filterText" placeholder="按标题筛选…" clearable size="small" style="width: 200px" />
        </div>
      </div>
      <el-empty v-if="!filteredDocs.length" description="知识库还是空的，先在上方导入几份资料吧" :image-size="80" />
      <div v-else class="space-y-2">
        <div v-for="d in filteredDocs" :key="d.id" class="kb-doc-row">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-semibold text-sm" style="color: var(--text-primary)">{{ d.title }}</span>
              <el-tag size="small" type="info" effect="plain">{{ d.kindLabel }}</el-tag>
              <el-tag v-for="t in (d.tags || []).slice(0, 3)" :key="t" size="small" effect="plain" class="hidden sm:inline-flex">{{ t }}</el-tag>
            </div>
            <div class="text-xs mt-1" style="color: var(--text-muted)">
              {{ (d.charCount || 0).toLocaleString() }} 字 · {{ d.chunkCount }} 个检索片段 · 更新于 {{ formatTime(d.updatedAt) }}
            </div>
          </div>
          <div class="flex items-center gap-1">
            <el-button size="small" text type="primary" @click="previewDoc(d)">预览</el-button>
            <el-button size="small" text @click="downloadDoc(d)">导出TXT</el-button>
            <el-button size="small" text type="danger" @click="removeDoc(d)">删除</el-button>
          </div>
        </div>
      </div>
    </div>

    <!-- 预览弹窗 -->
    <el-dialog v-model="previewVisible" :title="previewTitle" width="min(860px, 92vw)">
      <pre class="kb-preview-body">{{ previewContent }}</pre>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { aiChat } from '../pptx/ai.js'

const KINDS = {
  product: '产品参数',
  company: '公司实力/资质',
  bid: '历史标书方案',
  competitor: '竞品资料',
  case: '成功案例',
  policy: '政策法规',
  news: '站内资讯',
  general: '通用资料',
}

const cloudOk = ref(true)
const stats = ref({ docCount: 0, chunkCount: 0, charCount: 0 })
const docs = ref([])
const aiReady = ref(false)
const aiReadyText = computed(() => (aiReady.value ? '可用' : '未连接'))

const importTab = ref('file')
const queryTab = ref('search')
const fileInput = ref(null)
const fileQueue = ref([])
const parsingFiles = ref(false)
const parseProgress = ref('')
const uploading = ref(false)
const uploadKind = ref('product')
const validQueue = computed(() => fileQueue.value.filter(i => !i.error && i.content.trim().length >= 20))

const textForm = ref({ title: '', kind: 'product', tags: '', content: '' })
const newsForm = ref({ query: '', limit: 5, kind: 'case' })
const newsImported = ref([])

const queryText = ref('')
const sampleQueries = ['清扫机器人 参数', '校园 清扫 案例', '竞品 报价', 'S1 续航']
const searchLoading = ref(false)
const searched = ref(false)
const results = ref([])
const qaLoading = ref(false)
const qaStage = ref('')
const qaAnswer = ref('')
const qaSources = ref([])

const filterKind = ref('')
const filterText = ref('')
const previewVisible = ref(false)
const previewTitle = ref('')
const previewContent = ref('')

const filteredDocs = computed(() => docs.value.filter(d => {
  if (filterKind.value && d.kind !== filterKind.value) return false
  if (filterText.value && !d.title.toLowerCase().includes(filterText.value.toLowerCase())) return false
  return true
}))

function formatWan(n) {
  return n >= 10000 ? (n / 10000).toFixed(1) + ' 万' : String(n)
}
function formatTime(iso) {
  try { return new Date(iso).toLocaleString('zh-CN', { hour12: false }) } catch { return iso || '' }
}
function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}
function renderAnswer(text) {
  return escapeHtml(text)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\n{2,}/g, '<br><br>')
}
function highlight(text) {
  let html = escapeHtml(text)
  const words = [...new Set(queryText.value.trim().split(/[\s,，]+/).filter(w => w.length >= 2))].slice(0, 5)
  for (const w of words) {
    const safe = escapeHtml(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    html = html.replace(new RegExp(safe, 'gi'), m => `<mark class="kb-mark">${m}</mark>`)
  }
  return html
}

async function apiJson(url, opts = {}) {
  const resp = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } })
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok || data.ok === false) throw new Error(data.error || `请求失败 HTTP ${resp.status}`)
  return data
}

async function reloadAll() {
  try {
    const [s, l] = await Promise.all([apiJson('/api/kb/stats'), apiJson('/api/kb/docs')])
    stats.value = s
    docs.value = l.docs || []
    cloudOk.value = true
  } catch {
    cloudOk.value = false
  }
  try {
    const r = await fetch('/api/ai/models')
    aiReady.value = r.ok
  } catch { aiReady.value = false }
}

async function onPickFiles(e) {
  const files = Array.from(e.target.files || [])
  e.target.value = ''
  if (!files.length) return
  parsingFiles.value = true
  const { parseDocumentFile } = await import('../pptx/docparse.js')
  for (let i = 0; i < files.length; i++) {
    const f = files[i]
    parseProgress.value = `正在解析 ${i + 1}/${files.length}：${f.name}`
    const ext = (f.name.split('.').pop() || '').toLowerCase()
    try {
      const parsed = await parseDocumentFile(f)
      fileQueue.value.push({
        name: f.name,
        ext,
        title: f.name.replace(/\.[^.]+$/, ''),
        content: parsed.text || '',
        error: '',
      })
    } catch (err) {
      fileQueue.value.push({ name: f.name, ext, title: f.name, content: '', error: err?.message || String(err) })
    }
  }
  parseProgress.value = ''
  parsingFiles.value = false
}

async function submitFiles() {
  const list = validQueue.value
  if (!list.length) return
  uploading.value = true
  let ok = 0
  for (let i = 0; i < list.length; i++) {
    try {
      await apiJson('/api/kb/docs', {
        method: 'POST',
        body: JSON.stringify({ title: list[i].title, filename: list[i].name, kind: uploadKind.value, content: list[i].content }),
      })
      ok++
    } catch (err) {
      ElMessage.error(`《${list[i].title}》入库失败：${err.message}`)
    }
  }
  uploading.value = false
  fileQueue.value = []
  ElMessage.success(`成功入库 ${ok}/${list.length} 份资料`)
  await reloadAll()
}

async function submitText() {
  if (textForm.value.content.trim().length < 20) { ElMessage.warning('请至少输入 20 个字的资料正文'); return }
  uploading.value = true
  try {
    await apiJson('/api/kb/docs', {
      method: 'POST',
      body: JSON.stringify({
        title: textForm.value.title || '未命名资料',
        kind: textForm.value.kind,
        tags: textForm.value.tags,
        content: textForm.value.content,
      }),
    })
    ElMessage.success('资料已入库')
    textForm.value = { title: '', kind: textForm.value.kind, tags: '', content: '' }
    await reloadAll()
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    uploading.value = false
  }
}

async function submitNews() {
  if (!newsForm.value.query.trim()) { ElMessage.warning('请输入检索关键词'); return }
  uploading.value = true
  newsImported.value = []
  try {
    const res = await apiJson('/api/kb/import-articles', {
      method: 'POST',
      body: JSON.stringify(newsForm.value),
    })
    newsImported.value = res.imported || []
    if (res.imported?.length) ElMessage.success(`成功导入 ${res.imported.length} 篇正文到知识库`)
    else ElMessage.warning('命中的文章没有可用正文，可换个关键词重试')
    await reloadAll()
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    uploading.value = false
  }
}

async function runSearch() {
  if (!queryText.value.trim()) return
  searchLoading.value = true
  try {
    const res = await apiJson(`/api/kb/search?q=${encodeURIComponent(queryText.value)}&limit=10`)
    results.value = res.items || []
    searched.value = true
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    searchLoading.value = false
  }
}

async function runQa() {
  const q = queryText.value.trim()
  if (!q || qaLoading.value) return
  qaLoading.value = true
  qaAnswer.value = ''
  qaSources.value = []
  try {
    qaStage.value = '正在检索知识库相关资料…'
    const ctx = await apiJson('/api/kb/context', {
      method: 'POST',
      body: JSON.stringify({ query: q, limit: 5, maxChars: 4500 }),
    })
    if (!ctx.count) {
      ElMessage.warning('知识库未检索到相关资料，请先导入资料或换个关键词')
      return
    }
    qaSources.value = ctx.sources || []
    qaStage.value = `已找到 ${ctx.count} 段相关资料，AI 正在生成回答…`
    const res = await aiChat({
      model: undefined,
      temperature: 0.2,
      maxTokens: 1800,
      timeoutMs: 120000,
      noCache: true,
      onDelta: (info) => { qaAnswer.value = info.fullText || '' },
      messages: [
        {
          role: 'system',
          content: [
            '你是专业的无人环卫/智慧城市售前方案顾问。请严格基于下面给出的【知识库资料】回答用户问题。',
            '要求：1) 结构清晰，先给一句话结论，再分要点展开；2) 资料中的参数、数字、案例事实必须忠实引用，不得编造；',
            '3) 引用某份资料观点时在对应要点末尾标注（资料N）；4) 若资料不足以完全回答，请明确指出“现有资料未提及X”，再补充一般性建议并说明非来自资料。',
            '', '【知识库资料】', ctx.contextText,
          ].join('\n'),
        },
        { role: 'user', content: q },
      ],
    })
    qaAnswer.value = res.content || qaAnswer.value
  } catch (e) {
    ElMessage.error(e.message || String(e))
  } finally {
    qaLoading.value = false
  }
}

async function previewDoc(d) {
  try {
    const res = await apiJson(`/api/kb/docs/${encodeURIComponent(d.id)}`)
    previewTitle.value = res.doc?.title || d.title
    previewContent.value = res.content || ''
    previewVisible.value = true
  } catch (e) { ElMessage.error(e.message) }
}

async function downloadDoc(d) {
  try {
    const res = await apiJson(`/api/kb/docs/${encodeURIComponent(d.id)}`)
    const blob = new Blob([res.content || ''], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${(res.doc?.title || d.title).replace(/[\\/:*?"<>|]/g, '_')}.txt`
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) { ElMessage.error(e.message) }
}

async function removeDoc(d) {
  try {
    await ElMessageBox.confirm(`确定从知识库删除《${d.title}》吗？删除后方案生成与检索将不再引用它。`, '删除确认', { type: 'warning' })
  } catch { return }
  try {
    await apiJson(`/api/kb/docs/${encodeURIComponent(d.id)}`, { method: 'DELETE' })
    ElMessage.success('已删除')
    await reloadAll()
  } catch (e) { ElMessage.error(e.message) }
}

onMounted(reloadAll)
</script>

<style scoped>
.kb-pill { font-size: 12px; padding: 3px 10px; border-radius: 999px; }
.kb-pill.ok { color: #16a34a; background: rgba(22, 163, 74, 0.12); }
.kb-pill.muted { color: var(--text-muted); background: var(--bg-hover); }
.kb-stat { padding: 14px; border-radius: 12px; background: var(--bg-card); border: 1px solid var(--border); }
.kb-stat-num { font-size: 22px; font-weight: 700; color: var(--text-primary); }
.kb-stat-label { font-size: 12px; color: var(--text-muted); margin-top: 4px; }
.kb-queue { max-height: 190px; overflow-y: auto; border: 1px solid var(--border); border-radius: 8px; padding: 4px 8px; }
.kb-queue-row { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px dashed var(--border); }
.kb-queue-row:last-child { border-bottom: none; }
.kb-result { padding: 10px 12px; border-radius: 10px; background: var(--bg-hover); border: 1px solid var(--border); }
.kb-snippet { color: var(--text-secondary); }
.kb-mark { background: rgba(250, 204, 21, 0.45); color: inherit; padding: 0 2px; border-radius: 2px; }
.kb-answer { white-space: pre-wrap; line-height: 1.75; font-size: 13px; color: var(--text-primary); padding: 12px 14px; border-radius: 10px; background: rgba(59, 130, 246, 0.06); border: 1px solid rgba(59, 130, 246, 0.2); max-height: 380px; overflow-y: auto; }
.kb-doc-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 14px; border-radius: 10px; border: 1px solid var(--border); background: var(--bg-card); }
.kb-preview-body { white-space: pre-wrap; word-break: break-word; max-height: 62vh; overflow-y: auto; font-size: 13px; line-height: 1.7; margin: 0; font-family: inherit; color: var(--text-primary); }
</style>
