<template>
  <div class="doc-studio">
    <!-- ============ 1. 导入资料 ============ -->
    <div class="mb-3">
      <h2 class="text-xl font-bold mb-1" style="color: var(--text-primary)">1. 导入客户资料</h2>
      <p class="text-xs" style="color: var(--text-secondary)">
        上传 Word（.docx）/ 文本（.txt / .md），或直接粘贴需求文字；解析与分析全部在本机浏览器完成，资料不会上传
      </p>
    </div>

    <div v-if="!plan" class="card-base p-6 mb-8">
      <div
        class="dropzone"
        :class="{ dragging }"
        @click="docInput?.click()"
        @dragover.prevent="dragging = true"
        @dragleave.prevent="dragging = false"
        @drop.prevent="onDrop"
      >
        <div class="text-3xl mb-2">📥</div>
        <div class="text-sm font-semibold" style="color: var(--text-primary)">点击选择或把文件拖到这里</div>
        <div class="text-xs mt-1" style="color: var(--text-muted)">支持 .docx / .txt / .md 文档；也可以同时拖入现场照片、产品图、地图截图</div>
        <input ref="docInput" type="file" accept=".docx,.txt,.md,.markdown" class="hidden" @change="onDocPick" />
      </div>
      <p v-if="parsing" class="text-xs mt-3" style="color: var(--accent-blue)">正在解析文档并梳理需求逻辑…</p>
      <p v-if="error" class="text-xs mt-3 status-error">{{ error }}</p>

      <div class="flex items-center gap-3 my-5">
        <span class="flex-1 h-px" style="background: var(--border)"></span>
        <span class="text-xs" style="color: var(--text-muted)">或者直接粘贴文字</span>
        <span class="flex-1 h-px" style="background: var(--border)"></span>
      </div>

      <textarea
        v-model="rawText"
        class="paste-area"
        rows="8"
        placeholder="把客户需求、参数说明、招标要求等文字粘贴到这里，例如：某街道拟采购无人驾驶清扫车，服务面积约 16 万㎡，覆盖道路 9.1km，要求每日普扫不少于 2 趟……"
      ></textarea>
      <div class="flex flex-wrap items-center gap-3 mt-4">
        <button class="doc-btn" :disabled="parsing || rawText.trim().length < 20" @click="analyzePasted">
          {{ parsing ? '正在分析…' : '开始智能分析' }}
        </button>
        <button class="ghost-btn" :disabled="parsing" @click="useSample">载入示例需求</button>
        <span class="text-xs" style="color: var(--text-muted)">示例可帮助快速体验完整流程</span>
      </div>
    </div>

    <!-- ============ 已解析结果 ============ -->
    <template v-else>
      <div class="card-base px-5 py-4 mb-6 flex flex-wrap items-center gap-3">
        <span class="tpl-badge">已解析</span>
        <span class="text-sm font-semibold min-w-0 truncate" style="color: var(--text-primary)">{{ sourceName || '粘贴文本' }}</span>
        <span class="text-xs" style="color: var(--text-muted)">
          {{ plan.coverage.chars }} 字 · {{ plan.coverage.sections }} 个章节 · {{ plan.coverage.requirements }} 条需求 · {{ plan.coverage.params }} 项参数
        </span>
        <span class="flex-1"></span>
        <button class="ghost-btn small" @click="resetAll">重新导入</button>
      </div>

      <div v-if="plan.warnings?.length" class="warn-box mb-6">
        <div v-for="(w, i) in plan.warnings" :key="i">· {{ w }}</div>
      </div>

      <!-- 2. 确认分析结果 -->
      <div class="mb-3">
        <h2 class="text-xl font-bold mb-1" style="color: var(--text-primary)">2. 确认分析结果</h2>
        <p class="text-xs" style="color: var(--text-secondary)">自动识别的内容都可以直接改；改动会实时反映到右侧/下方的大纲预览</p>
      </div>

      <div class="card-base p-6 mb-6">
        <div class="field-group-title">项目信息</div>
        <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 mb-5">
          <label class="field">
            <span class="field-label">方案标题（封面主标题）</span>
            <input v-model="plan.meta.projectName" class="field-input" />
          </label>
          <label class="field">
            <span class="field-label">客户 / 项目单位</span>
            <input v-model="plan.meta.clientName" class="field-input" placeholder="例如：XX街道办事处" />
          </label>
          <label class="field">
            <span class="field-label">项目地点</span>
            <input v-model="plan.meta.location" class="field-input" placeholder="例如：深圳市龙岗区" />
          </label>
          <label class="field">
            <span class="field-label">业务方向</span>
            <select v-model="plan.meta.domainId" class="field-input" @change="onDomainChange">
              <option v-for="d in DOMAINS" :key="d.id" :value="d.id">{{ d.label }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">主力产品 / 车型</span>
            <input v-model="plan.meta.model" class="field-input" />
          </label>
          <label class="field">
            <span class="field-label">汇报日期</span>
            <input v-model="plan.meta.date" class="field-input" />
          </label>
        </div>

        <div v-if="plan.params.length || plan.extras.length" class="mb-5">
          <div class="field-group-title">关键参数（文档提取，可修改数值）</div>
          <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            <label v-for="p in plan.params" :key="p.key" class="field">
              <span class="field-label">{{ p.label }}<span class="src-tip" :title="p.source"> 来源</span></span>
              <input v-model="p.value" class="field-input" />
            </label>
            <label v-for="e in plan.extras" :key="e.key" class="field">
              <span class="field-label">{{ e.label }}</span>
              <input v-model="e.value" class="field-input" />
            </label>
          </div>
        </div>

        <div class="field-group-title">需求要点（{{ plan.requirements.length }} 条）</div>
        <div v-if="!plan.requirements.length" class="text-xs mb-3" style="color: var(--text-muted)">未识别到需求句，可点击下方按钮手动添加。</div>
        <div v-for="(r, i) in plan.requirements" :key="i" class="req-row">
          <div class="req-row-head">
            <span class="req-no">{{ String(i + 1).padStart(2, '0') }}</span>
            <select v-model="r.tag" class="mini-select">
              <option v-for="t in TAG_OPTIONS" :key="t" :value="t">{{ t }}</option>
            </select>
            <select v-model="r.priority" class="mini-select narrow">
              <option value="高">高</option>
              <option value="中">中</option>
              <option value="低">低</option>
            </select>
            <button class="icon-btn" title="删除该条" @click="plan.requirements.splice(i, 1)">✕</button>
          </div>
          <input v-model="r.title" class="field-input mb-2" placeholder="需求要点（用于表格标题）" />
          <textarea v-model="r.desc" class="field-input" rows="2" placeholder="需求原文 / 详细描述"></textarea>
        </div>
        <button class="ghost-btn small mt-2" @click="addRequirement">+ 添加需求要点</button>

        <details class="mt-5">
          <summary class="text-xs cursor-pointer" style="color: var(--accent-blue)">展开修改：痛点、建设目标（每行一条）</summary>
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-3">
            <label class="field">
              <span class="field-label">现状痛点与挑战</span>
              <textarea v-model="painText" class="field-input" rows="4" placeholder="每行一条痛点"></textarea>
            </label>
            <label class="field">
              <span class="field-label">建设目标</span>
              <textarea v-model="goalText" class="field-input" rows="4" placeholder="每行一条目标"></textarea>
            </label>
          </div>
        </details>
      </div>

      <!-- 3. 配图与地图 -->
      <div class="mb-3">
        <h2 class="text-xl font-bold mb-1" style="color: var(--text-primary)">3. 配图与点位地图</h2>
        <p class="text-xs" style="color: var(--text-secondary)">现场照片、产品图会按标签排入「现场与产品展示」；地图用于「点位规划与作业路线」页</p>
      </div>

      <div class="grid grid-cols-1 xl:grid-cols-12 gap-6 mb-6">
        <!-- 图片 -->
        <div class="xl:col-span-7 card-base p-6">
          <div class="flex items-center justify-between mb-4">
            <div class="field-group-title !mb-0">图片素材（{{ assets.length }}/10）</div>
            <button class="ghost-btn small" :disabled="assets.length >= 10" @click="imgInput?.click()">+ 上传图片</button>
            <input ref="imgInput" type="file" accept="image/*" multiple class="hidden" @change="onImgPick" />
          </div>
          <p v-if="!assets.length" class="text-xs leading-relaxed" style="color: var(--text-muted)">
            还没有图片。可上传现场踏勘照片、设备产品图、案例资质图；也可以把图片和文档一起拖进第 1 步的上传区。
            没有图片也不影响生成方案，只是不会出现图片展示页。
          </p>
          <div v-else class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div v-for="im in assets" :key="im.uid" class="thumb-card">
              <div class="thumb-img-wrap"><img :src="im.dataUrl" :alt="im.name" /></div>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2 mb-2">
                  <select v-model="im.tag" class="mini-select">
                    <option v-for="t in IMAGE_TAGS" :key="t" :value="t">{{ t }}</option>
                  </select>
                  <button class="icon-btn ml-auto" title="移除" @click="removeAsset(im.uid)">✕</button>
                </div>
                <input v-model="im.caption" class="field-input" placeholder="图片说明（可选，显示在图片下方）" />
                <div class="text-xs mt-1 truncate" style="color: var(--text-muted)">{{ im.name }}</div>
              </div>
            </div>
          </div>
        </div>

        <!-- 地图 -->
        <div class="xl:col-span-5 card-base p-6">
          <div class="field-group-title">点位地图</div>
          <div class="flex flex-wrap gap-2 mb-4">
            <button class="seg-btn" :class="{ active: mapMode === 'auto' }" @click="setMapMode('auto')">自动生成示意图</button>
            <button class="seg-btn" :class="{ active: mapMode === 'upload' }" @click="setMapMode('upload')">上传地图图片</button>
          </div>

          <template v-if="mapMode === 'auto'">
            <label class="field mb-3">
              <span class="field-label">点位 / 路段列表（每行一个，按顺序连线）</span>
              <textarea v-model="mapPointsText" class="field-input" rows="5" placeholder="例如：&#10;北段主干道&#10;上水径片区&#10;布龙路中段"></textarea>
            </label>
            <div class="flex flex-wrap items-center gap-2 mb-3">
              <button class="ghost-btn small" @click="regenMap">重新生成示意图</button>
              <span v-if="hasMapImageAsset" class="text-xs" style="color: var(--text-muted)">已有标记为「点位地图」的图片，
                <button class="link-btn" @click="useMapAsset">直接使用</button>
              </span>
            </div>
          </template>
          <template v-else>
            <div class="flex flex-wrap items-center gap-2 mb-3">
              <button class="ghost-btn small" @click="mapInput?.click()">选择地图图片</button>
              <input ref="mapInput" type="file" accept="image/*" class="hidden" @change="onMapPick" />
              <span class="text-xs" style="color: var(--text-muted)">建议使用测线图、卫星截图或点位规划图</span>
            </div>
          </template>

          <label class="field mb-3">
            <span class="field-label">地图标题 / 图注</span>
            <input v-model="mapCaption" class="field-input" placeholder="例如：XX街道作业点位与路线示意图" />
          </label>

          <div v-if="mapUsed" class="map-preview">
            <img :src="mapUsed" alt="点位地图预览" />
          </div>
          <div v-else class="map-empty">暂无地图：自动模式会生成示意图，上传模式请选择图片</div>
        </div>
      </div>

      <!-- 4. 大纲预览 -->
      <div class="mb-3">
        <h2 class="text-xl font-bold mb-1" style="color: var(--text-primary)">4. 预览大纲并导出</h2>
        <p class="text-xs" style="color: var(--text-secondary)">系统已按「需求理解 → 总体方案 → 实施与保障」重组页序与版式，共 {{ deck.pages.length }} 页（16:9）</p>
      </div>

      <div class="card-base p-6">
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

        <div class="flex flex-wrap items-center gap-3 mt-5 pt-5" style="border-top: 1px dashed var(--border)">
          <button class="doc-btn" :disabled="exporting" @click="onExport">
            {{ exporting ? '正在生成…' : '导出完整方案 .pptx' }}
          </button>
          <span class="text-xs" style="color: var(--text-muted)">共 {{ deck.pages.length }} 页 · 含 {{ deck.meta.imageCount }} 张配图{{ deck.meta.hasMap ? ' + 点位地图' : '' }}</span>
        </div>
        <p v-if="status" class="text-xs mt-3 break-all" :class="statusError ? 'status-error' : 'status-ok'">{{ status }}</p>
        <p class="text-xs mt-3 leading-relaxed" style="color: var(--text-muted)">
          导出后可在 PowerPoint / WPS 中继续编辑；示意地图、自动响应话术与效益数据请在正式外发前结合现场与报价复核。
        </p>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { parseDocumentFile } from '../pptx/docparse.js'
import { analyzeDocument, DOMAINS, SOLUTION_BY_TAG } from '../pptx/analyze.js'
import { fileToDataUrl, compressImage, autoTagImage, IMAGE_TAGS, buildSchematicMap } from '../pptx/assets.js'
import { buildDeck } from '../pptx/deckbuilder.js'
import { LAYOUT_LABELS, pageSummary } from '../pptx/template.js'

const TAG_OPTIONS = [...Object.keys(SOLUTION_BY_TAG).filter((t) => t !== '综合要求'), '综合要求']

const SAMPLE_DOC = `XX街道全域无人化环卫保洁项目需求说明

客户名称：深圳市龙岗区XX街道办事处
项目地点：深圳市龙岗区XX街道
编制日期：2026年12月

一、项目背景
目前街道环卫保洁主要依靠人工，现有环卫工人 28 人，负责道路清扫、垃圾清运和巡回保洁。近年来招工难、人员老龄化问题突出，人工成本逐年上涨，早晚高峰和落叶季节清扫不及时，市民投诉时有发生。为提升辖区环卫作业质量和管理水平，拟引入无人驾驶清扫车开展常态化作业。

二、服务范围
1、覆盖道路总长约 9.1 km，日作业面积约 16 万㎡，包括主干道辅道、人行道、非机动车道及城中村支路。
2、作业点位包括北段主干道、上水径片区、布龙路中段、下水径—长龙片区、西南居住片共 5 个作业组团。

三、作业要求
1、每日普扫不少于 2 趟，重点路段根据落叶情况增加巡扫频次。
2、路缘石周边、树池周边、人行道边角需贴边清扫，路面无明显积尘、无成片落叶和垃圾。
3、作业时间应避开早晚高峰，清晨 7 点前完成首轮普扫，夜间可安排巡回保洁。
4、建立作业质量考核机制，按月考核清扫覆盖率、出勤率和问题整改率，考核结果与服务费挂钩。

四、设备配置要求
1、拟配置无人驾驶清扫车 6 台，其中小型清扫车 4 台、中型清扫车 2 台，服务期限 3 年，项目预算 480 万元。
2、设备应具备 L4 级自动驾驶能力，支持自动规划路线、自动避障、贴边清扫和吹风归集功能。
3、单台设备续航不少于 6 小时，垃圾箱容积不小于 100L，支持自动回充、自动加水和垃圾自动倾倒。

五、场地配套要求
1、街道需协调提供不少于 2 处工作站，用于设备停放、充电和加水，每个工作站面积不小于 30㎡，需接入市电和水源。
2、每台设备配置 16A 专用充电插座，工作站附近设置 660L 标准垃圾桶或垃圾投放点，便于设备自动倾倒。
3、设备运行路线需具备良好网络覆盖，对电动车密集停放、施工围蔽、坡度过大的路段提前协调处理。

六、安全与运维要求
1、设备运行必须落实限速、避障、急停等安全措施，并购买足额保险，配合完成车辆备案和路权协调。
2、供应商需提供 7×24 小时远程监控，故障响应时间不超过 2 小时，一般故障 24 小时内解决。
3、供应商应提供操作培训和应急处置培训，交付作业手册和台账模板，每季度开展 1 次设备巡检保养。
4、作业数据需可追溯，按日、周、月输出作业里程、清扫面积、告警和出勤报表。

七、数据对接与验收要求
1、调度管理平台应支持接入街道现有智慧城管平台，提供标准数据接口，上报设备位置、作业状态和告警数据。
2、项目需在合同签订后 60 天内完成设备部署和联调，试运行 1 个月后组织验收，验收合格后转入常态化运营。`

const rawText = ref('')
const parsing = ref(false)
const dragging = ref(false)
const error = ref('')
const plan = ref(null)
const sourceName = ref('')
const assets = ref([])
const mapMode = ref('auto')
const mapPointsText = ref('')
const mapCaption = ref('')
const mapDataUrl = ref('')
const mapUploadDataUrl = ref('')
const exporting = ref(false)
const status = ref('')
const statusError = ref(false)

const docInput = ref(null)
const imgInput = ref(null)
const mapInput = ref(null)

let uidSeed = 0
const nextUid = () => `im_${Date.now()}_${++uidSeed}`

function firstClause(s, max = 20) {
  const parts = String(s || '').split(/[，,；;：:]/).map((x) => x.trim()).filter(Boolean)
  let t = parts[0] || String(s || '')
  if (t.length < 6 && parts[1]) t = `${t}，${parts[1]}`
  return t.length > max ? `${t.slice(0, max)}…` : t
}

const painText = computed({
  get: () => (plan.value?.painPoints || []).map((p) => p.desc || p.title).join('\n'),
  set: (v) => {
    if (!plan.value) return
    plan.value.painPoints = String(v).split('\n').map((s) => s.trim()).filter(Boolean).map((line) => ({ title: firstClause(line, 18), desc: line }))
  },
})
const goalText = computed({
  get: () => (plan.value?.goals || []).map((g) => g.desc || g.title).join('\n'),
  set: (v) => {
    if (!plan.value) return
    plan.value.goals = String(v).split('\n').map((s) => s.trim()).filter(Boolean).map((line) => ({ title: firstClause(line, 18), desc: line }))
  },
})

const mapPoints = () => mapPointsText.value.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 8)

const hasMapImageAsset = computed(() => assets.value.some((a) => a.tag === '点位地图'))
const mapUsed = computed(() => (mapMode.value === 'upload' ? mapUploadDataUrl.value : mapDataUrl.value))

function regenMap() {
  if (!plan.value) return
  const meta = plan.value.meta || {}
  mapDataUrl.value = buildSchematicMap({
    title: `${meta.clientName || meta.projectName || '项目'} · 点位与作业路线示意`,
    subtitle: `${meta.domainLabel || '智慧作业'} · 方案阶段点位示意`,
    points: mapPoints().length ? mapPoints() : plan.value.points || [],
    company: '广州赛特智能科技有限公司',
  })
}

function setMapMode(mode) {
  mapMode.value = mode
  if (mode === 'auto') regenMap()
  else if (hasMapImageAsset.value) useMapAsset()
}

function useMapAsset() {
  const im = assets.value.find((a) => a.tag === '点位地图')
  if (im) {
    mapMode.value = 'upload'
    mapUploadDataUrl.value = im.dataUrl
  }
}

function onDomainChange() {
  const d = DOMAINS.find((x) => x.id === plan.value.meta.domainId)
  if (d) {
    plan.value.meta.domainLabel = d.label
    plan.value.meta.model = d.model
  }
  regenMap()
}

function addAssetRecord(dataUrl, name, tag) {
  if (assets.value.length >= 10) return false
  assets.value.push({
    uid: nextUid(),
    name,
    dataUrl,
    tag: tag || autoTagImage(name),
    caption: '',
  })
  return true
}

async function addImageFiles(files) {
  for (const f of files) {
    if (!/^image\//.test(f.type || '') && !/\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name || '')) continue
    if (assets.value.length >= 10) {
      error.value = '最多支持 10 张图片，多余的已忽略。'
      break
    }
    try {
      const raw = await fileToDataUrl(f)
      const dataUrl = await compressImage(raw, { maxSide: 1280, quality: 0.82 })
      addAssetRecord(dataUrl, f.name || '图片', null)
    } catch (e) {
      error.value = `图片「${f.name}」处理失败：${e?.message || e}`
    }
  }
}

function resetAll() {
  plan.value = null
  rawText.value = ''
  sourceName.value = ''
  assets.value = []
  mapMode.value = 'auto'
  mapPointsText.value = ''
  mapCaption.value = ''
  mapDataUrl.value = ''
  mapUploadDataUrl.value = ''
  error.value = ''
  status.value = ''
  statusError.value = false
}

function runAnalysis(text, name) {
  error.value = ''
  try {
    const res = analyzeDocument(text, { fileName: name || '' })
    plan.value = JSON.parse(JSON.stringify(res))
    sourceName.value = name || ''
    mapPointsText.value = (plan.value.points || []).join('\n')
    const meta = plan.value.meta
    mapCaption.value = `${meta.clientName || meta.projectName || '项目'}· 点位与作业路线示意图`
    mapMode.value = 'auto'
    regenMap()
  } catch (e) {
    error.value = e?.message || String(e)
    plan.value = null
  }
}

async function analyzePasted() {
  if (rawText.value.trim().length < 20) {
    error.value = '内容太短，至少输入 20 个字'
    return
  }
  rawText.value = rawText.value.replace(/\r\n?/g, '\n')
  runAnalysis(rawText.value, '粘贴文本')
}

function useSample() {
  rawText.value = SAMPLE_DOC
  runAnalysis(SAMPLE_DOC, '示例：XX街道无人化环卫需求说明')
}

async function handleDocFile(file) {
  parsing.value = true
  error.value = ''
  assets.value = []
  try {
    if (file.size > 20 * 1024 * 1024) throw new Error('文档超过 20MB，请精简后再上传')
    const res = await parseDocumentFile(file)
    if (!res.text || res.text.trim().length < 20) throw new Error('文档中没有读取到足够的文字内容，请检查文件是否为空或为扫描件')
    // 文档内嵌图片自动收入素材库
    for (const im of res.images || []) {
      if (assets.value.length >= 10) break
      try {
        const dataUrl = await compressImage(im.dataUrl, { maxSide: 1280, quality: 0.82 })
        addAssetRecord(dataUrl, im.name, null)
      } catch {
        // 单张失败忽略
      }
    }
    rawText.value = res.text
    runAnalysis(res.text, file.name)
    if (res.warnings?.length) error.value = res.warnings.join(' ')
  } catch (e) {
    error.value = e?.message || String(e)
  } finally {
    parsing.value = false
  }
}

async function onDocPick(e) {
  const f = e.target.files?.[0]
  e.target.value = ''
  if (f) await handleDocFile(f)
}

async function onDrop(e) {
  dragging.value = false
  const files = [...(e.dataTransfer?.files || [])]
  if (!files.length) return
  const imgs = files.filter((f) => /^image\//.test(f.type || '') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name || ''))
  const docs = files.filter((f) => !imgs.includes(f))
  if (imgs.length) await addImageFiles(imgs)
  if (plan.value && docs.length) {
    error.value = '已分析过文档，如需更换请先点击“重新导入”。图片已加入素材库。'
    return
  }
  if (docs.length) await handleDocFile(docs[0])
}

async function onImgPick(e) {
  const files = [...(e.target.files || [])]
  e.target.value = ''
  error.value = ''
  await addImageFiles(files)
}

async function onMapPick(e) {
  const f = e.target.files?.[0]
  e.target.value = ''
  if (!f) return
  try {
    error.value = ''
    const raw = await fileToDataUrl(f)
    mapUploadDataUrl.value = await compressImage(raw, { maxSide: 1600, quality: 0.86 })
  } catch (err) {
    error.value = `地图图片处理失败：${err?.message || err}`
  }
}

function addRequirement() {
  plan.value.requirements.push({ title: '', desc: '', tag: '综合要求', priority: '中' })
}

function removeAsset(uid) {
  assets.value = assets.value.filter((a) => a.uid !== uid)
}

const deck = computed(() => {
  if (!plan.value) return null
  return buildDeck(plan.value, {
    images: assets.value
      .filter((a) => a.tag !== '点位地图')
      .map((a) => ({ dataUrl: a.dataUrl, caption: a.caption || a.name.replace(/\.[a-z0-9]+$/i, ''), tag: a.tag })),
    map: {
      dataUrl: mapUsed.value,
      points: mapPoints(),
      caption: mapCaption.value,
      title: mapCaption.value,
    },
  })
})

const outline = computed(() => {
  if (!deck.value) return []
  return deck.value.pages.map((p, i) => ({
    no: i + 1,
    layout: p.layout,
    layoutLabel: LAYOUT_LABELS[p.layout] || p.layout,
    title: p.title || '',
    summary: pageSummary(p),
    isSection: p.layout === 'section',
  }))
})

async function onExport() {
  if (exporting.value || !deck.value) return
  exporting.value = true
  status.value = ''
  statusError.value = false
  try {
    if (mapMode.value === 'auto' && mapPoints().length) regenMap()
    const { exportPptx } = await import('../pptx/build.js')
    const tpl = buildDeck(plan.value, {
      images: assets.value
        .filter((a) => a.tag !== '点位地图')
        .map((a) => ({ dataUrl: a.dataUrl, caption: a.caption || a.name.replace(/\.[a-z0-9]+$/i, ''), tag: a.tag })),
      map: { dataUrl: mapUsed.value, points: mapPoints(), caption: mapCaption.value, title: mapCaption.value },
    })
    const res = await exportPptx(tpl, tpl.values)
    status.value = `已生成：${res.fileName}（共 ${res.slideCount} 页），请查看浏览器下载。`
  } catch (e) {
    console.error('[doc-studio] export failed', e)
    statusError.value = true
    status.value = `导出失败：${e?.message || e}`
  } finally {
    exporting.value = false
  }
}
</script>

<style scoped>
.doc-studio {
  margin-bottom: 2rem;
}
.dropzone {
  border: 1.5px dashed var(--border-strong);
  border-radius: 14px;
  padding: 28px 16px;
  text-align: center;
  cursor: pointer;
  background: var(--bg-hover);
  transition: border-color 0.2s ease, background 0.2s ease;
}
.dropzone:hover,
.dropzone.dragging {
  border-color: var(--accent-blue);
  background: rgba(91, 141, 239, 0.06);
}
.paste-area {
  width: 100%;
  font-size: 13px;
  line-height: 1.7;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  background: var(--bg-hover);
  color: var(--text-primary);
  outline: none;
  resize: vertical;
  font-family: inherit;
}
.paste-area:focus {
  border-color: var(--accent-blue);
}
.paste-area::placeholder {
  color: var(--text-muted);
}
.doc-btn {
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
.doc-btn:hover:not(:disabled) {
  transform: translateY(-1px);
}
.doc-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.ghost-btn {
  font-size: 13px;
  padding: 9px 16px;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  color: var(--text-secondary);
  background: transparent;
  cursor: pointer;
  transition: color 0.2s ease, border-color 0.2s ease;
}
.ghost-btn:hover:not(:disabled) {
  color: var(--text-primary);
  border-color: var(--accent-blue);
}
.ghost-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.ghost-btn.small {
  font-size: 12px;
  padding: 6px 12px;
  border-radius: 8px;
}
.link-btn {
  color: var(--accent-blue);
  text-decoration: underline;
  cursor: pointer;
  background: none;
  border: none;
  font-size: 12px;
  padding: 0;
}
.tpl-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  color: var(--accent-blue);
  background: rgba(91, 141, 239, 0.12);
}
.warn-box {
  font-size: 12px;
  line-height: 1.7;
  padding: 10px 14px;
  border-radius: 10px;
  color: #fbbf24;
  background: rgba(251, 191, 36, 0.08);
  border: 1px solid rgba(251, 191, 36, 0.25);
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
.src-tip {
  font-size: 10px;
  color: var(--text-muted);
  margin-left: 4px;
  cursor: help;
  text-decoration: underline dotted;
}
.field-input {
  width: 100%;
  font-size: 13px;
  line-height: 1.45;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: var(--bg-hover);
  color: var(--text-primary);
  outline: none;
  transition: border-color 0.2s ease;
  font-family: inherit;
  resize: vertical;
}
.field-input:focus {
  border-color: var(--accent-blue);
}
.field-input::placeholder {
  color: var(--text-muted);
}
.req-row {
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-hover);
  margin-bottom: 10px;
}
.req-row-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.req-no {
  font-size: 12px;
  font-weight: 700;
  color: var(--accent-blue);
}
.mini-select {
  font-size: 12px;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  background: var(--bg-card, var(--bg-hover));
  color: var(--text-primary);
  outline: none;
}
.mini-select.narrow {
  width: 58px;
}
.icon-btn {
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  cursor: pointer;
}
.icon-btn:hover {
  color: #f87171;
  border-color: rgba(248, 113, 113, 0.4);
}
.thumb-card {
  display: flex;
  gap: 10px;
  padding: 8px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-hover);
}
.thumb-img-wrap {
  width: 104px;
  height: 104px;
  flex-shrink: 0;
  border-radius: 8px;
  overflow: hidden;
  background: #0b1b33;
}
.thumb-img-wrap img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.seg-btn {
  font-size: 12px;
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  color: var(--text-secondary);
  background: transparent;
  cursor: pointer;
}
.seg-btn.active {
  color: #fff;
  border-color: var(--accent-blue);
  background: var(--accent-blue);
}
.map-preview {
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid var(--border);
  background: #eef4fa;
}
.map-preview img {
  width: 100%;
  display: block;
}
.map-empty {
  font-size: 12px;
  color: var(--text-muted);
  padding: 26px 12px;
  text-align: center;
  border: 1px dashed var(--border-strong);
  border-radius: 10px;
}
.outline-list {
  max-height: 560px;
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
.status-ok {
  color: var(--accent-blue);
}
.status-error {
  color: #f87171;
}
.hidden {
  display: none;
}
</style>
