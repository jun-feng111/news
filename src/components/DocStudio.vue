<template>
  <div class="doc-studio">
    <input ref="docInput" type="file" accept=".docx,.docm,.txt,.md,.markdown,.xlsx,.xlsm,.xls,.csv,.pptx,.pptm,.pdf" multiple class="hidden" @change="onDocPick" />
    <!-- ============ AI 助手状态与设置 ============ -->
    <div class="ai-bar card-base px-5 py-4 mb-6">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span class="ai-dot" :class="aiReady ? 'ok' : aiChecking ? 'checking' : 'off'"></span>
        <span class="text-sm font-semibold" style="color: var(--text-primary)">AI 辅助（腾讯云 TokenHub）</span>
        <span class="text-xs" :class="aiReady ? 'status-ok' : 'status-warn'">
          {{ aiChecking ? '正在检测 AI 服务…' : aiReady ? `已连接 · ${aiModelName}` : '未连接，当前仅使用本地规则分析' }}
        </span>
        <span class="flex-1"></span>
        <select v-if="aiReady" v-model="aiModel" class="mini-select" title="选择模型" @change="onModelChange">
          <option v-for="m in aiModels" :key="m.id" :value="m.id">{{ m.name }}{{ m.hint ? ` · ${m.hint}` : '' }}</option>
        </select>
        <label v-if="aiReady" class="flex items-center gap-1.5 text-xs cursor-pointer" style="color: var(--text-secondary)">
          <input v-model="aiAuto" type="checkbox" class="ai-check" @change="onAiAutoChange" />
          导入后自动用 AI 梳理并生成大纲
        </label>
        <button class="ghost-btn small" @click="showGenSettings = !showGenSettings">{{ showGenSettings ? '收起生成设置' : '生成设置' }}</button>
        <button class="ghost-btn small" @click="showAiSettings = !showAiSettings">{{ showAiSettings ? '收起设置' : 'AI 设置' }}</button>
      </div>
      <div v-if="showGenSettings" class="ai-settings mt-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <label class="field">
            <span class="field-label">正文页数</span>
            <select v-model="pageChoice" class="field-input" @change="onPageChoiceChange">
              <option value="0">自动（15-18 页）</option>
              <option value="10">精简（约 10 页）</option>
              <option value="15">标准（约 15 页）</option>
              <option value="20">详尽（约 20 页）</option>
              <option value="custom">自定义页数…</option>
            </select>
            <input v-if="pageChoice === 'custom'" v-model.number="customPages" @input="onCustomPagesInput" type="number" min="6" max="24" step="1" class="field-input mt-2" placeholder="输入 6-24 之间的页数" />
          </label>
          <label class="field">
            <span class="field-label">汇报受众</span>
            <select v-model="audience" class="field-input" @change="onGenChange">
              <option value="leadership">公司领导 / 决策层</option>
              <option value="technical">技术 / 业务负责人</option>
              <option value="procurement">采购 / 商务</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">表达详略</span>
            <select v-model="tone" class="field-input" @change="onGenChange">
              <option value="standard">标准</option>
              <option value="concise">精简（高层过会）</option>
              <option value="detailed">详尽（技术评审）</option>
            </select>
          </label>
          <label class="flex items-start gap-2 text-xs cursor-pointer" style="color: var(--text-secondary)">
            <input v-model="faithful" type="checkbox" class="ai-check mt-1" @change="onGenChange" />
            <span>忠实原文模式：数字、名称、单位逐字保留，禁止 AI 润色改写（售前校对推荐开启）</span>
          </label>
          <label v-if="kbDocCount > 0" class="flex items-start gap-2 text-xs cursor-pointer" style="color: var(--text-secondary)">
            <input v-model="useKb" type="checkbox" class="ai-check mt-1" />
            <span>引用知识库资料：自动检索内部知识库（已收录 {{ kbDocCount }} 份）中的产品参数、案例与标书要点辅助写大纲</span>
          </label>
        </div>
        <p class="text-xs mt-2 leading-relaxed" style="color: var(--text-muted)">
          生成参数会写入提示词影响 AI 大纲；导出的 PPT 每页都带有演讲备注（口播稿），可在 PowerPoint / WPS 的「备注」中查看和编辑。
        </p>
      </div>
      <div v-if="showAiSettings" class="ai-settings mt-3">
        <label class="field">
          <span class="field-label">AI 代理地址（留空 = 使用本机 /api/ai；线上静态部署可填写自建代理地址）</span>
          <input
            v-model="aiProxyBase"
            class="field-input"
            placeholder="例如 https://your-worker.workers.dev"
            @change="onProxyChange"
          />
        </label>
        <p class="text-xs mt-2 leading-relaxed" style="color: var(--text-muted)">
          API Key 只保存在本机代理服务端（<code class="ai-code">.workbuddy/tencent-key.txt</code> 或 <code class="ai-code">.env</code> 的 TOKENHUB_API_KEY），
          不会写进网页或上传仓库。本地使用时请通过 <code class="ai-code">node serve.mjs</code>（npm run serve）启动站点。
        </p>
      </div>
      <p v-if="aiInitError" class="text-xs mt-2 status-warn">{{ aiInitError }}</p>
      <p v-if="aiError" class="text-xs mt-2 status-error">{{ aiError }}</p>
    </div>

    <!-- ============ 1. 导入资料 ============ -->
    <div class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
      <div class="min-w-0 flex-1">
        <h2 class="text-xl font-bold mb-1" style="color: var(--text-primary)">1. 导入甲方资料与参考模板</h2>
        <p class="text-xs" style="color: var(--text-secondary)">
          一次可拖入多份招标书、需求表、报价单、现场照片与 PPT 模板：Word / PDF / Excel / PPT / 文本自动逐份解析并合并分析，地点、数字与点位全部可追溯。本地解析在浏览器完成；开启 AI 辅助时仅发送文字
        </p>
      </div>
      <button class="ghost-btn small" @click="jumpToTemplate">
        {{ pptStyle.loaded ? `📚 已选模板：${pptStyle.fileName.slice(0, 18)} · 更换` : '📚 上传 PPT 模板（结构 · 逻辑 · 风格）' }}
      </button>
    </div>

    <div ref="templateAnchor"><PptStyleBar /></div>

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
        <div class="text-sm font-semibold" style="color: var(--text-primary)">点击选择，或把甲方给的全部资料一起拖到这里</div>
        <div class="text-xs mt-1" style="color: var(--text-muted)">支持 .docx / .pdf / .txt / .md、.xlsx / .xlsm / .csv 表格、.pptx / .pptm 演示文稿与图片（单文件最大 500MB，数量不限）；已导入后可随时继续追加</div>
      </div>
      <p v-if="parsing" class="text-xs mt-3" style="color: var(--accent-blue)">{{ parseProgress || '正在解析文档并梳理需求逻辑…' }}</p>
      <p v-if="error" class="text-xs mt-3 status-error">{{ error }}</p>

      <div v-if="sourceFiles.length" class="source-basket mt-4">
        <div class="flex flex-wrap items-center gap-2 mb-2">
          <span class="text-xs font-semibold" style="color: var(--text-primary)">已导入资料（{{ sourceFiles.length }} 份）</span>
          <button class="ghost-btn small" :disabled="parsing" @click="docInput?.click()">+ 追加资料</button>
          <span class="text-xs" style="color: var(--text-muted)">可再拖入文件自动合并，或移除单份重新分析</span>
        </div>
        <div v-for="f in sourceFiles" :key="f.id" class="source-item">
          <span class="source-ext">{{ extTag(f.name) }}</span>
          <span class="text-xs font-semibold truncate min-w-0 flex-1" style="color: var(--text-primary)">{{ f.name }}</span>
          <span class="text-xs shrink-0" style="color: var(--text-muted)">{{ (f.text || '').length }} 字<template v-if="f.slides?.length"> · {{ f.slides.length }} 页 PPT</template><template v-if="f.tables?.length"> · {{ f.tables.length }} 表</template></span>
          <button class="icon-btn" title="移除这份资料" @click="removeSourceFile(f.id)">✕</button>
        </div>
      </div>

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

      <div class="history-block mt-6 pt-5" style="border-top: 1px dashed var(--border)">
        <div class="flex flex-wrap items-center gap-2 mb-3">
          <span class="field-group-title !mb-0">历史方案（{{ historyCloud ? '已开启云端同步，换电脑也能恢复' : '本机缓存' }}，最多 50 份）</span>
          <span class="flex-1"></span>
          <button v-if="historyList.length" class="ghost-btn small" @click="onClearHistory">清空历史</button>
        </div>
        <p v-if="!historyList.length" class="text-xs" style="color: var(--text-muted)">还没有历史方案。每次导出后会自动保存一份，下次打开页面可在这里恢复继续修改。</p>
        <div v-else class="history-list">
          <div v-for="h in historyList" :key="h.id" class="history-item">
            <div class="min-w-0 flex-1">
              <div class="text-sm font-semibold truncate" style="color: var(--text-primary)">{{ h.projectName }}</div>
              <div class="text-xs mt-0.5" style="color: var(--text-muted)">
                {{ h.clientName || '未填写客户' }} · {{ h.pageCount }} 页 · {{ h.mode === 'ai' ? 'AI 大纲' : '本地规则' }} · {{ h.imageCount }} 张图 · {{ h.savedAt?.slice(0, 16)?.replace('T', ' ') || '' }}
              </div>
            </div>
            <button class="ghost-btn small" @click="restoreHistory(h.id)">恢复</button>
            <button class="icon-btn" title="删除这条" @click="onRemoveHistory(h.id)">✕</button>
          </div>
        </div>
        <p class="text-xs mt-2" style="color: var(--text-muted)">历史只保存文字分析结果与大纲，不保存图片；恢复后请重新上传需要的现场照片。</p>
      </div>
    </div>

    <!-- ============ 已解析结果 ============ -->
    <template v-else>
      <div class="card-base px-5 py-4 mb-6 flex flex-wrap items-center gap-3">
        <span class="tpl-badge">已解析</span>
        <span v-if="aiAnalysisUsed" class="tpl-badge ai">AI 已梳理</span>
        <span v-if="sourceFiles.length > 1" class="tpl-badge">{{ sourceFiles.length }} 份资料已合并</span>
        <span class="text-sm font-semibold min-w-0 truncate" style="color: var(--text-primary)">{{ sourceName || '粘贴文本' }}</span>
        <span class="text-xs" style="color: var(--text-muted)">
          {{ plan.coverage.chars }} 字 · {{ plan.coverage.sections }} 个章节 · {{ plan.coverage.requirements }} 条需求 · {{ plan.coverage.params }} 项参数
        </span>
        <span v-if="aiBusy === 'analyze'" class="text-xs" style="color: var(--accent-blue)">AI 正在梳理需求逻辑…</span>
        <span v-if="parsing" class="text-xs" style="color: var(--accent-blue)">{{ parseProgress }}</span>
        <span class="flex-1"></span>
        <button class="ghost-btn small" :disabled="parsing || !!aiBusy" @click="docInput?.click()">+ 追加资料</button>
        <button v-if="aiAnalysisUsed && aiLocalBackup" class="ghost-btn small" :disabled="!!aiBusy" @click="restoreLocalAnalysis">恢复本地规则</button>
        <button class="ghost-btn small" :disabled="!!aiBusy" @click="resetAll">重新导入</button>
      </div>

      <!-- PPT 逐页提取预览 -->
      <div v-if="parsedSlides.length" class="card-base p-4 mb-6">
        <div class="flex flex-wrap items-center gap-2 mb-3">
          <span class="text-sm font-semibold" style="color: var(--text-primary)">📑 PPT 已按页提取</span>
          <span class="text-xs" style="color: var(--text-muted)">共 {{ parsedSlides.length }} 页，{{ parsedTables.length }} 个表格、{{ parsedCharts.length }} 个图表、{{ parsedSlides.reduce((n, s) => n + s.images, 0) }} 张图片；内容已并入需求分析与 PPT 生成</span>
        </div>
        <div class="ppt-slide-tabs">
          <button
            v-for="s in parsedSlides"
            :key="s.no"
            class="ghost-btn small"
            :class="{ active: activeSlide === s.no - 1 }"
            @click="activeSlide = s.no - 1"
          >{{ sourceFiles.length > 1 && s.fileName ? `${shortFileName(s.fileName)} · ` : '' }}第 {{ s.no }} 页</button>
        </div>
        <div v-if="currentSlide" class="ppt-slide-detail mt-3">
          <div class="text-sm font-semibold mb-2" style="color: var(--text-primary)">{{ currentSlide.title || '（本页未识别到标题）' }}</div>
          <div v-if="currentSlide.paragraphs.length" class="text-xs" style="color: var(--text-secondary); white-space: pre-line">{{ currentSlide.paragraphs.slice(0, 20).map((p) => `${'　'.repeat(p.level)}${p.text}`).join('\n') }}</div>
          <div class="flex flex-wrap gap-3 mt-3 text-xs" style="color: var(--text-muted)">
            <span>表格 {{ currentSlide.tables }} 个</span>
            <span>图表 {{ currentSlide.charts }} 个</span>
            <span>图片 {{ currentSlide.images }} 张</span>
            <span>正文 {{ currentSlide.paragraphs.length }} 段</span>
          </div>
          <div v-if="currentSlide.notes" class="text-xs mt-2" style="color: var(--text-muted); white-space: pre-line">演讲备注：{{ currentSlide.notes }}</div>
        </div>
        <p class="text-xs mt-2" style="color: var(--text-muted)">逐页预览仅显示前 20 段文字；完整内容已用于分析与生成。图片已加入下方素材库，可在导出时选用。</p>
      </div>

      <!-- 表格解析预览 -->
      <div v-if="parsedTables.length" class="card-base p-4 mb-6">
        <div class="flex flex-wrap items-center gap-2 mb-3">
          <span class="text-sm font-semibold" style="color: var(--text-primary)">📊 表格已提取</span>
          <span class="text-xs" style="color: var(--text-muted)">共 {{ parsedTables.length }} 个工作表，内容已并入需求分析与 PPT 生成</span>
        </div>
        <div class="flex flex-wrap gap-2 mb-3">
          <button
            v-for="(t, i) in parsedTables"
            :key="i"
            class="ghost-btn small"
            :class="{ active: activeSheet === i }"
            @click="activeSheet = i"
          >{{ sourceFiles.length > 1 && t.fileName ? `${shortFileName(t.fileName)} · ` : '' }}{{ t.sheet }}（{{ t.rowCount }} 行）</button>
        </div>
        <div v-if="activeTable" class="table-preview-wrap">
          <table class="table-preview">
            <thead><tr><th v-for="(h, i) in activeTable.header" :key="i">{{ h }}</th></tr></thead>
            <tbody>
              <tr v-for="(r, i) in activeTable.rows.slice(0, 8)" :key="i">
                <td v-for="(c, j) in r" :key="j">{{ c || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="text-xs mt-2" style="color: var(--text-muted)">
          仅预览前 8 行，完整表格内容已用于分析与生成；如列识别有误，可在下方“确认分析结果”中手工修改需求与参数。
        </p>
      </div>

      <div v-if="plan.warnings?.length" class="warn-box mb-6">
        <div v-for="(w, i) in plan.warnings" :key="i">· {{ w }}</div>
      </div>

      <!-- 2. 确认分析结果 -->
      <div class="mb-3">
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="text-xl font-bold" style="color: var(--text-primary)">2. 确认分析结果</h2>
          <span class="flex-1"></span>
          <button v-if="aiReady" class="ghost-btn small" :disabled="!!aiBusy" @click="rerunAiAnalyze">
            {{ aiBusy === 'analyze' ? 'AI 正在梳理…' : aiAnalysisUsed ? '✨ 用 AI 重新梳理' : '✨ 用 AI 深度梳理' }}
          </button>
        </div>
        <p class="text-xs mt-1" style="color: var(--text-secondary)">
          自动识别的内容都可以直接改；改动会实时反映到下方大纲预览。{{ aiAnalysisUsed ? '当前为 AI 梳理结果，可对照原文校对后使用。' : '当前为本地规则梳理结果。' }}
        </p>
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
          <label class="field">
            <span class="field-label">提案单位 / 公司名（封面与页脚）</span>
            <input v-model="plan.meta.company" class="field-input" placeholder="例如：广州赛特智能科技有限公司" />
          </label>
          <label class="field">
            <span class="field-label">汇报人 / 署名</span>
            <input v-model="plan.meta.author" class="field-input" placeholder="例如：售前解决方案工程师" />
          </label>
        </div>

        <div v-if="plan.params.length || plan.extras.length" class="mb-5">
          <div class="field-group-title">关键参数（文档提取，可修改数值）</div>
          <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            <label v-for="p in plan.params" :key="p.key" class="field">
              <span class="field-label">{{ p.label }}<span v-if="p.source" class="src-inline" :title="p.source"> · {{ String(p.source).slice(0, 16) }}</span></span>
              <input v-model="p.value" class="field-input" />
            </label>
            <label v-for="e in plan.extras" :key="e.key" class="field">
              <span class="field-label">{{ e.label }}<span v-if="e.source" class="src-inline" :title="e.source"> · {{ String(e.source).slice(0, 12) }}</span></span>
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
          <div v-if="r.source" class="req-source" :title="r.source">来源：{{ r.source }}</div>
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
            <div class="field-group-title !mb-0">图片素材（{{ assets.length }}/{{ MAX_ASSETS }}）</div>
            <button class="ghost-btn small" :disabled="assets.length >= MAX_ASSETS" @click="imgInput?.click()">+ 上传图片</button>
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
        <p class="text-xs" style="color: var(--text-secondary)">
          {{ aiOutline && pptStyle.useBlueprint && pptStyle.blueprint
            ? 'AI 已按模板写作思路逐页套写新方案，并自动合并点位地图与图片素材'
            : aiOutline ? 'AI 已按售前汇报逻辑生成逐页大纲，并自动合并点位地图与图片素材' : '系统已按「需求理解 → 总体方案 → 实施与保障」重组页序与版式' }}，共 {{ deck.pages.length }} 页（16:9）
        </p>
        <p v-if="pptStyle.loaded" class="text-xs mt-1" style="color: var(--accent-blue)">
          已套用上传模板：{{ pptStyle.fileName }}（{{ styleAppliedText }}）
        </p>
      </div>

      <div class="card-base p-6">
        <div class="flex flex-wrap items-center gap-2 mb-4">
          <button v-if="aiReady" class="ai-btn" :disabled="!!aiBusy" @click="rerunAiOutline">
            {{ aiBusy === 'outline' ? 'AI 正在生成大纲…' : aiOutline ? '✨ 用 AI 重新生成大纲' : '✨ 用 AI 生成方案大纲' }}
          </button>
          <span v-if="aiBusy === 'outline'" class="text-xs" style="color: var(--accent-blue)">正在结合需求分析、图片与点位重新排版，约需 20-40 秒…</span>
          <template v-else-if="aiOutline">
            <span class="tpl-badge ai">AI 大纲 · {{ aiOutlineInfo.sections }} 章 / {{ aiOutlineInfo.bodyPages }} 页正文</span>
            <span v-if="kbSources.length" class="tpl-badge" :title="kbSources.map(s => s.title).join('\n')" style="background: rgba(22,163,74,0.12); color: #16a34a">📚 参考知识库 {{ kbSources.length }} 份资料</span>
            <button class="ghost-btn small" @click="clearAiOutline">改用本地模板大纲</button>
            <span v-if="outlineStale" class="outline-stale">分析内容已修改，<button class="link-btn" @click="rerunAiOutline">按新内容重排</button></span>
          </template>
          <button v-if="templateChanged && aiReady" class="ai-btn small" :disabled="!!aiBusy" @click="applyNewTemplateLogic">✨ 按新模板逻辑重排</button>
          <span v-if="editedPages" class="tpl-badge">已手工微调</span>
          <span class="flex-1"></span>
          <button class="ghost-btn small" @click="toggleOutlineEdit">{{ outlineEditing ? '✓ 完成微调' : '✏️ 微调逐页内容与顺序' }}</button>
          <button v-if="editedPages" class="ghost-btn small" @click="discardOutlineEdits">恢复生成结果</button>
          <span v-else-if="aiChecking" class="text-xs" style="color: var(--text-muted)">正在检测 AI 服务…</span>
          <span v-else-if="aiReady" class="text-xs" style="color: var(--text-muted)">AI 已就绪：可用上方按钮按当前分析结果生成逐页大纲（本地模板大纲仍可随时使用）</span>
          <span v-else class="text-xs" style="color: var(--text-muted)">
            AI 未连接时仍可用本地模板大纲导出；启动本地服务并配置 Key 后即可启用 AI 大纲
          </span>
          <span v-if="!pptStyle.loaded" class="text-xs" style="color: var(--text-muted)">🎨 想套用自己的 PPT 模板？在页面底部「PPT 模板风格」上传 .pptx</span>
        </div>

        <div v-if="outlineEditing" class="outline-list edit-mode">
          <div v-for="(p, i) in editablePages" :key="i" class="outline-item" :class="{ section: p.layout === 'section' }">
            <div class="outline-no">{{ String(i + 1).padStart(2, '0') }}</div>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2 mb-1 flex-wrap">
                <span class="layout-tag">{{ LAYOUT_LABELS[p.layout] || p.layout }}</span>
                <input v-model="p.title" class="field-input outline-edit-title" placeholder="页面标题" />
              </div>
              <input v-if="p.layout === 'section'" v-model="p.subtitle" class="field-input outline-edit-sub" placeholder="章节导语" />
              <input v-else v-model="p.lead" class="field-input outline-edit-sub" placeholder="页面导语" />
              <textarea v-model="p.speakerNotes" class="field-input outline-edit-notes" rows="2" placeholder="演讲口播稿（写入导出 PPT 的备注）"></textarea>
            </div>
            <div class="outline-actions">
              <button class="icon-btn" title="上移" :disabled="!canMovePage(i, -1)" @click="movePage(i, -1)">↑</button>
              <button class="icon-btn" title="下移" :disabled="!canMovePage(i, 1)" @click="movePage(i, 1)">↓</button>
              <button v-if="isBodyPage(p)" class="icon-btn" title="删除该页" @click="removePage(i)">✕</button>
            </div>
          </div>
        </div>
        <div v-else class="outline-list">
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
          <button class="doc-btn" :disabled="exporting || !!aiBusy" @click="onExport">
            {{ exporting ? '正在质检与排版复核…' : '质检并导出 .pptx' }}
          </button>
          <button class="ghost-btn" :disabled="exporting || !!aiBusy" data-testid="ppt-qa-check-only" @click="onCheckOnly">
            仅质检排版（不下载）
          </button>
          <label class="flex items-center gap-1.5 text-xs cursor-pointer select-none" style="color: var(--text-secondary)" title="勾选后导出只生成质检报告，需手动确认无误才下载文件">
            <input v-model="qaManualConfirm" type="checkbox" />
            先确认报告再下载
          </label>
          <span class="text-xs" style="color: var(--text-muted)">预览 {{ deck.pages.length }} 页 · 输出前强制格式与排版质检</span>
        </div>
        <p v-if="status" class="text-xs mt-3 break-all" :class="statusError ? 'status-error' : 'status-ok'">{{ status }}</p>

        <div v-if="qaReport" ref="qaCardRef" class="qa-card" :class="qaReport.passed ? 'qa-pass' : 'qa-fail'" data-testid="ppt-qa-report">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2">
              <span class="qa-badge" :class="qaReport.passed ? 'ok' : 'bad'" data-testid="ppt-qa-verdict">
                {{ qaReport.passed ? '✓ 质检通过 · 格式与排版规范可输出' : '✕ 质检未通过 · 已拦截文件输出' }}
              </span>
              <span class="text-xs font-semibold" style="color: var(--text-primary)">综合评分 {{ qaReport.score }}/100（{{ qaReport.grade }} 级）</span>
            </div>
            <button class="icon-btn" title="收起质检报告" @click="qaReport = null">✕</button>
          </div>
          <div class="text-xs mt-2" style="color: var(--text-secondary)">
            成品页数 {{ qaReport.slideCount }} 页 · 方式：{{ qaReport.mode === 'clone' ? '完整复用模板' : '标准版式重绘' }} · 耗时 {{ ((qaReport.durationMs || 0) / 1000).toFixed(1) }}s · 复核 {{ qaReport.attempts }} 轮{{ qaDownloaded ? ' · 已下载文件' : '' }}
          </div>

          <div class="qa-grid">
            <div v-for="c in qaReport.checks" :key="c.id" class="qa-check-item">
              <span class="qa-check-icon" :class="c.status">{{ c.status === 'pass' ? '✓' : c.status === 'warn' ? '!' : '×' }}</span>
              <span class="qa-check-label">{{ c.label }}</span>
              <span v-if="c.count" class="text-[11px]" style="color: var(--text-muted)">{{ c.count }}</span>
            </div>
          </div>

          <div class="qa-summary-line">
            导出前预检发现 {{ qaReport.beforeIssueCount }} 处模型隐患，已自动完成分页/结构修正 {{ qaReport.fixes.length }} 组、超长文案精简适配 {{ qaReport.trimmedCount }} 处；生成 .pptx 后解包 XML 复核结果为 {{ qaReport.errors.length }} 个阻断错误、{{ qaReport.warnings.length }} 条提醒。
          </div>

          <div v-if="qaReport.fixes.length" class="mt-2">
            <button type="button" class="qa-link-btn" @click="qaShowFixes = !qaShowFixes">
              {{ qaShowFixes ? '收起自动修复明细' : `查看自动修复明细（${qaReport.fixes.length} 组）` }}
            </button>
            <div v-if="qaShowFixes" class="qa-detail-box">
              <div v-for="(g, gi) in qaReport.fixSummary" :key="gi" class="mb-2">
                <div class="text-xs font-semibold mb-1" style="color: var(--text-primary)">{{ g.type }}（{{ g.count }}）</div>
                <ul class="qa-list">
                  <li v-for="(d, di) in g.items" :key="di">{{ d }}</li>
                </ul>
              </div>
            </div>
          </div>

          <div v-if="qaReport.errors.length" class="qa-alert bad mt-3">
            <div class="text-xs font-semibold mb-1">以下问题阻断输出（修复通过前不会下载文件）：</div>
            <ul class="qa-list">
              <li v-for="(e, ei) in qaReport.errors.slice(0, 12)" :key="ei">{{ e.message }}<span v-if="e.detail" style="color: var(--text-muted)"> — {{ e.detail }}</span></li>
            </ul>
          </div>

          <div v-if="qaReport.warnings.length" class="qa-alert warn mt-3">
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold">外发前提醒（{{ qaReport.warnings.length }} 条，不影响导出）</span>
              <button v-if="qaReport.warnings.length > 4" type="button" class="qa-link-btn" @click="qaShowAllWarnings = !qaShowAllWarnings">{{ qaShowAllWarnings ? '收起' : '展开全部' }}</button>
            </div>
            <ul class="qa-list mt-1">
              <li v-for="(w, wi) in (qaShowAllWarnings ? qaReport.warnings : qaReport.warnings.slice(0, 4))" :key="wi">{{ w.message }}<span v-if="w.detail" style="color: var(--text-muted)"> — {{ w.detail }}</span></li>
            </ul>
          </div>

          <div class="flex flex-wrap items-center gap-2.5 mt-4">
            <button v-if="qaReport.passed && qaBlob" type="button" class="doc-btn" data-testid="ppt-qa-download" @click="downloadQaResult">
              {{ qaDownloaded ? '重新下载 .pptx' : '确认无误，下载 .pptx' }}
            </button>
            <button v-if="!qaReport.passed" type="button" class="doc-btn" :disabled="exporting" @click="onDeepFixAndExport">
              深度修复并重新质检导出
            </button>
            <button type="button" class="ghost-btn small" @click="downloadQaTextReport">下载质检报告 .txt</button>
            <button v-if="qaReport.passed && qaResultPages" type="button" class="ghost-btn small" @click="syncQaPagesToOutline">将质检后的页序与分页同步到大纲预览</button>
          </div>
        </div>
        <p class="text-xs mt-3 leading-relaxed" style="color: var(--text-muted)">
          导出后可在 PowerPoint / WPS 中继续编辑；示意地图、自动响应话术与效益数据请在正式外发前结合现场与报价复核。
        </p>
      </div>
    </template>

  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import { parseDocumentFile } from '../pptx/docparse.js'
import { analyzeDocument, DOMAINS, SOLUTION_BY_TAG } from '../pptx/analyze.js'
import { fileToDataUrl, compressImage, autoTagImage, IMAGE_TAGS, buildSchematicMap } from '../pptx/assets.js'
import { buildDeck } from '../pptx/deckbuilder.js'
import { LAYOUT_LABELS, pageSummary } from '../pptx/template.js'
import { checkAiStatus, fetchAiModels, getAiConfig, saveAiConfig, DEFAULT_AI_MODELS, syncAiConfigFromCloud } from '../pptx/ai.js'
import { aiAnalyzeDocument, aiGenerateOutline, buildAiDeck, outlineStats } from '../pptx/aideck.js'
import PptStyleBar from './PptStyleBar.vue'
import { pptStyle, pptStyleOptions, pptStyleTemplateOutline, pptCloneOptions, pptBlueprint } from '../pptx/template-style.js'
import { listHistory, saveHistory, removeHistory, clearHistory, syncHistoryFromCloud, getHistoryRecord, isHistoryCloud } from '../pptx/history.js'
import { getKbStatsCached } from '../pptx/kb.js'

const MAX_ASSETS = 30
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
const parseProgress = ref('')
const dragging = ref(false)
const error = ref('')
const plan = ref(null)
const sourceName = ref('')
const sourceFiles = ref([])
const assets = ref([])
const mapMode = ref('auto')
const mapPointsText = ref('')
const mapCaption = ref('')
const mapDataUrl = ref('')
const mapUploadDataUrl = ref('')
const exporting = ref(false)
const qaManualConfirm = ref(true)
const qaReport = ref(null)
const qaBlob = shallowRef(null)
const qaFileName = ref('')
const qaResultPages = shallowRef(null)
const qaDownloaded = ref(false)
const qaShowFixes = ref(false)
const qaShowAllWarnings = ref(false)
const qaCardRef = ref(null)
const status = ref('')
const statusError = ref(false)
const lastDocText = ref('')
const parsedTables = ref([])
const activeSheet = ref(0)
const activeTable = computed(() => parsedTables.value[activeSheet.value] || null)
const parsedSlides = ref([])
const parsedCharts = ref([])
const activeSlide = ref(0)
const currentSlide = computed(() => parsedSlides.value[activeSlide.value] || null)

// ---------- AI 状态 ----------
const aiCfg = getAiConfig()
const aiChecking = ref(true)
const aiReady = ref(false)
const aiInitError = ref('')
const aiError = ref('')
const aiModels = ref(DEFAULT_AI_MODELS)
const aiModel = ref(aiCfg.model)
const aiProxyBase = ref(aiCfg.proxyBase)
const aiAuto = ref(aiCfg.auto)
const showAiSettings = ref(false)
const showGenSettings = ref(false)
const PAGE_PRESETS = [0, 10, 15, 20]
function clampPages(n) {
  const v = Math.round(Number(n))
  if (!Number.isFinite(v) || v <= 0) return 12
  return Math.max(6, Math.min(24, v))
}
const targetPages = ref(aiCfg.targetPages ?? 0)
const pageChoice = ref(PAGE_PRESETS.includes(Number(aiCfg.targetPages)) ? String(aiCfg.targetPages) : 'custom')
const customPages = ref(PAGE_PRESETS.includes(Number(aiCfg.targetPages)) ? 12 : (Number(aiCfg.targetPages) || 12))
const audience = ref(aiCfg.audience || 'leadership')
const tone = ref(aiCfg.tone || 'standard')
const faithful = ref(aiCfg.faithful !== false)
const useKb = ref(true)
const kbDocCount = ref(0)
const kbSources = ref([])
getKbStatsCached().then(s => { if (s?.docCount) kbDocCount.value = s.docCount }).catch(() => {})
const historyList = ref(listHistory())
const historyCloud = ref(false)
onMounted(async () => {
  syncAiConfigFromCloud().catch(() => {})
  const items = await syncHistoryFromCloud()
  historyList.value = items
  historyCloud.value = isHistoryCloud()
})
const aiBusy = ref('')
const aiAnalysisUsed = ref(false)
const aiLocalBackup = ref(null)
const aiOutline = ref(null)
const outlineBasis = ref('')
const editedPages = ref(null)
const outlineEditing = ref(false)
const templateChanged = ref(false)
const templateAnchor = ref(null)
let aiRunToken = 0

const aiModelName = computed(() => aiModels.value.find((m) => m.id === aiModel.value)?.name || aiModel.value)
const aiOutlineInfo = computed(() => outlineStats(aiOutline.value))
const outlineStale = computed(() => !!aiOutline.value && outlineBasis.value !== '' && outlineBasis.value !== JSON.stringify(plan.value))
const styleAppliedText = computed(() => {
  const parts = []
  if (pptStyle.useBlueprint && pptStyle.blueprint) parts.push('写作思路套写')
  if (pptStyle.fullReuse) parts.push('完整复用结构版式')
  else {
    if (pptStyle.useTheme) parts.push('配色与字体')
    if (pptStyle.useCover && (pptStyle.coverBg || pptStyle.coverColor)) parts.push('封面底图')
  }
  return parts.length ? parts.join(' + ') : '未套用（已取消勾选）'
})

const docInput = ref(null)
const imgInput = ref(null)
const mapInput = ref(null)

let uidSeed = 0
let fileSeed = 0
const nextUid = () => `im_${Date.now()}_${++uidSeed}`
const nextFileId = () => `f_${Date.now()}_${++fileSeed}`
const isImageFile = (f) => /^image\//.test(f?.type || '') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f?.name || '')
const shortFileName = (name = '') => String(name).replace(/\.[a-z0-9]+$/i, '').slice(0, 10)
const extTag = (name = '') => (String(name).split('.').pop() || 'DOC').toUpperCase().slice(0, 5)
const jumpToTemplate = () => templateAnchor.value?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })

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
    company: plan.value?.meta?.company || '广州赛特智能科技有限公司',
  })
}

function setMapMode(mode) {
  mapMode.value = mode
  if (mode === 'auto') regenMap()
  else if (hasMapImageAsset.value) useMapAsset()
  syncEditedMap()
}

function useMapAsset() {
  const im = assets.value.find((a) => a.tag === '点位地图')
  if (im) {
    mapMode.value = 'upload'
    mapUploadDataUrl.value = im.dataUrl
    syncEditedMap()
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
  if (assets.value.length >= MAX_ASSETS) return false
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
    if (assets.value.length >= MAX_ASSETS) {
      error.value = `最多支持 ${MAX_ASSETS} 张图片，多余的已忽略。`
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
  sourceFiles.value = []
  parseProgress.value = ''
  editedPages.value = null
  outlineEditing.value = false
  templateChanged.value = false
  lastDocText.value = ''
  parsedTables.value = []
  activeSheet.value = 0
  parsedSlides.value = []
  parsedCharts.value = []
  activeSlide.value = 0
  assets.value = []
  mapMode.value = 'auto'
  mapPointsText.value = ''
  mapCaption.value = ''
  mapDataUrl.value = ''
  mapUploadDataUrl.value = ''
  error.value = ''
  status.value = ''
  statusError.value = false
  aiRunToken += 1
  aiBusy.value = ''
  aiError.value = ''
  aiAnalysisUsed.value = false
  aiLocalBackup.value = null
  aiOutline.value = null
  outlineBasis.value = ''
}

function clonePlan(obj) {
  return JSON.parse(JSON.stringify(obj))
}

function buildImageInfoForAi() {
  return assets.value
    .filter((a) => a.tag !== '点位地图')
    .map((a) => ({ dataUrl: a.dataUrl, name: a.name, tag: a.tag, caption: a.caption || '' }))
}

function applyPlanToUi(nextPlan) {
  plan.value = nextPlan
  const meta = nextPlan.meta || {}
  mapPointsText.value = (nextPlan.points || []).join('\n')
  mapCaption.value = `${meta.clientName || meta.projectName || '项目'}· 点位与作业路线示意图`
  if (mapMode.value === 'auto') regenMap()
}

/** AI 流水线：可选先深度梳理需求，再结合素材生成逐页大纲；任一步失败都保留本地结果 */
async function executeAiPipeline(text, { withAnalyze = true } = {}) {
  if (!aiReady.value || aiBusy.value) return
  const token = ++aiRunToken
  aiError.value = ''

  if (withAnalyze) {
    if (!text || text.trim().length < 20) return
    // 第一次用 AI 覆盖前，先备份本地规则结果，便于一键恢复
    if (!aiAnalysisUsed.value && plan.value) aiLocalBackup.value = clonePlan(plan.value)
    aiBusy.value = 'analyze'
    try {
      const { analysis } = await aiAnalyzeDocument(text, {
        model: aiModel.value,
        fileName: sourceName.value,
        base: plan.value ? clonePlan(plan.value) : undefined,
        proxyBase: aiProxyBase.value,
        faithful: faithful.value,
      })
      if (token !== aiRunToken) return
      applyPlanToUi(analysis)
      aiAnalysisUsed.value = true
      aiOutline.value = null
      outlineBasis.value = ''
      editedPages.value = null
      outlineEditing.value = false
    } catch (e) {
      if (token !== aiRunToken) return
      aiError.value = `AI 梳理失败，已保留本地规则结果：${e?.message || e}`
      aiBusy.value = ''
      return
    }
  }

  if (!plan.value) {
    aiBusy.value = ''
    return
  }
  aiBusy.value = 'outline'
  try {
    const { outline, kbSources: refs = [] } = await aiGenerateOutline(plan.value, {
      model: aiModel.value,
      images: buildImageInfoForAi(),
      proxyBase: aiProxyBase.value,
      templateOutline: pptStyleTemplateOutline(),
      blueprint: pptBlueprint(),
      faithful: faithful.value,
      targetPages: targetPages.value,
      audience: audience.value,
      tone: tone.value,
      useKb: useKb.value,
    })
    if (token !== aiRunToken) return
    aiOutline.value = outline
    kbSources.value = refs
    outlineBasis.value = JSON.stringify(plan.value)
    templateChanged.value = false
    editedPages.value = null
    outlineEditing.value = false
  } catch (e) {
    if (token !== aiRunToken) return
    aiError.value = `AI 大纲生成失败，已使用本地模板大纲：${e?.message || e}`
  } finally {
    if (token === aiRunToken) aiBusy.value = ''
  }
}

function rerunAiAnalyze() {
  if (aiBusy.value) return
  executeAiPipeline(lastDocText.value || rawText.value, { withAnalyze: true })
}

function rerunAiOutline() {
  if (aiBusy.value || !plan.value) return
  executeAiPipeline('', { withAnalyze: false })
}

function clearAiOutline() {
  aiOutline.value = null
  outlineBasis.value = ''
  aiError.value = ''
  editedPages.value = null
  outlineEditing.value = false
}

function restoreLocalAnalysis() {
  if (!aiLocalBackup.value) return
  aiRunToken += 1
  aiBusy.value = ''
  applyPlanToUi(clonePlan(aiLocalBackup.value))
  aiAnalysisUsed.value = false
  aiOutline.value = null
  outlineBasis.value = ''
  aiError.value = ''
  editedPages.value = null
  outlineEditing.value = false
}

function applyNewTemplateLogic() {
  templateChanged.value = false
  editedPages.value = null
  outlineEditing.value = false
  rerunAiOutline()
}

function onModelChange() {
  saveAiConfig({ model: aiModel.value })
}

function onPageChoiceChange() {
  if (pageChoice.value === 'custom') {
    targetPages.value = clampPages(customPages.value)
  } else {
    targetPages.value = Number(pageChoice.value) || 0
  }
  onGenChange()
}

function onCustomPagesInput() {
  targetPages.value = clampPages(customPages.value)
  onGenChange()
}

function onGenChange() {
  saveAiConfig({
    targetPages: Number(targetPages.value) || 0,
    audience: audience.value,
    tone: tone.value,
    faithful: faithful.value,
  })
}

async function restoreHistory(id) {
  const h = await getHistoryRecord(id)
  if (!h) return
  error.value = ''
  historyList.value = listHistory()
  resetAll()
  sourceName.value = h.sourceName || '历史方案'
  rawText.value = h.rawText || ''
  lastDocText.value = h.rawText || ''
  sourceFiles.value = h.rawText
    ? [{ id: nextFileId(), name: h.sourceName || '历史资料', size: 0, text: h.rawText, analyzeText: h.rawText, tables: [], slides: [], charts: [], images: [], warnings: [] }]
    : []
  applyPlanToUi(clonePlan(h.plan))
  if (h.outline) {
    aiOutline.value = h.outline
    outlineBasis.value = JSON.stringify(plan.value)
    aiAnalysisUsed.value = h.mode === 'ai'
  }
  // 还原生成参数，保证「继续编辑」沿用原方案口径
  if (h.genParams) {
    const gp = h.genParams
    const restoredPages = Number(gp.targetPages) || 0
    targetPages.value = restoredPages
    pageChoice.value = PAGE_PRESETS.includes(restoredPages) ? String(restoredPages) : 'custom'
    customPages.value = PAGE_PRESETS.includes(restoredPages) ? 12 : (restoredPages || 12)
    audience.value = gp.audience || 'leadership'
    tone.value = gp.tone || 'standard'
    faithful.value = gp.faithful !== false
    if (gp.aiModel) aiModel.value = gp.aiModel
    onGenChange()
    if (gp.aiModel) onModelChange()
  }
  status.value = `已恢复历史方案「${h.projectName}」${h.outline ? '（含 AI 大纲）' : ''}，请重新上传图片素材后导出。`
}

function onRemoveHistory(id) {
  removeHistory(id)
  historyList.value = listHistory()
}

function onClearHistory() {
  clearHistory()
  historyList.value = []
}

function onAiAutoChange() {
  saveAiConfig({ auto: aiAuto.value })
}

async function onProxyChange() {
  const v = String(aiProxyBase.value || '').trim().replace(/\/+$/, '')
  aiProxyBase.value = v
  saveAiConfig({ proxyBase: v })
  await initAi()
}

async function initAi() {
  aiChecking.value = true
  aiInitError.value = ''
  try {
    const st = await checkAiStatus(aiProxyBase.value)
    if (!st.ok) {
      aiReady.value = false
      aiInitError.value =
        st.error === '未检测到 AI 代理服务（/api/ai）'
          ? '未检测到 AI 代理服务：本地请用 node serve.mjs（npm run serve）启动站点；线上静态部署可在「AI 设置」中填写自建代理地址。当前仍可使用本地规则生成方案。'
          : `AI 服务不可用（${st.error}），当前仍可使用本地规则生成方案。`
      return
    }
    if (!st.hasKey) {
      aiReady.value = false
      aiInitError.value = 'AI 代理已连接，但服务端尚未配置 TOKENHUB_API_KEY，当前仍可使用本地规则生成方案。'
      return
    }
    aiReady.value = true
    const models = await fetchAiModels(aiProxyBase.value)
    if (Array.isArray(models) && models.length) aiModels.value = models
    if (!aiModels.value.some((m) => m.id === aiModel.value)) aiModel.value = aiModels.value[0].id
  } catch (e) {
    aiReady.value = false
    aiInitError.value = `AI 服务检测失败：${e?.message || e}`
  } finally {
    aiChecking.value = false
  }
}

onMounted(initAi)

// 模板或写作思路变化时，旧大纲失效，提供一键按新逻辑重排
watch(() => pptStyle.blueprint?.outlineGuide, (guide, prev) => {
  if (guide && guide !== prev) {
    const hadOutline = !!aiOutline.value
    aiOutline.value = null
    outlineBasis.value = ''
    editedPages.value = null
    outlineEditing.value = false
    templateChanged.value = true
    if (hadOutline) status.value = '模板写作思路已更新，可点击「按新模板逻辑重排」按新逻辑套写。'
  }
})

function runAnalysis(text, name, fullText = '') {
  error.value = ''
  const docText = fullText || text
  try {
    const res = analyzeDocument(text, { fileName: name || '' })
    plan.value = JSON.parse(JSON.stringify(res))
    if (!plan.value.meta.company) plan.value.meta.company = '广州赛特智能科技有限公司'
    if (!plan.value.meta.author) plan.value.meta.author = '售前解决方案工程师'
    sourceName.value = name || ''
    lastDocText.value = docText
    aiAnalysisUsed.value = false
    aiLocalBackup.value = null
    aiOutline.value = null
    outlineBasis.value = ''
    editedPages.value = null
    outlineEditing.value = false
    templateChanged.value = false
    aiError.value = ''
    parsedTables.value = []
    parsedSlides.value = []
    parsedCharts.value = []
    activeSlide.value = 0
    mapPointsText.value = (plan.value.points || []).join('\n')
    const meta = plan.value.meta
    mapCaption.value = `${meta.clientName || meta.projectName || '项目'}· 点位与作业路线示意图`
    mapMode.value = 'auto'
    regenMap()
    // 已连接 AI 且开启自动模式时，自动完成「AI 深度梳理 + AI 生成大纲」
    if (aiReady.value && aiAuto.value && docText.trim().length >= 20) {
      executeAiPipeline(docText, { withAnalyze: true })
    }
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

async function parseOneDoc(file) {
  if (file.size > 500 * 1024 * 1024) throw new Error('文档超过 500MB，请精简后再上传')
  if (file.size > 80 * 1024 * 1024) status.value = `文件较大（${(file.size / 1024 / 1024).toFixed(0)}MB），正在本地解析，请稍候…`
  const res = await parseDocumentFile(file)
  if (!res.text || res.text.trim().length < 20) throw new Error('文档中没有读取到足够的文字内容，请检查文件是否为空或为扫描件')
  // 文档内嵌图片自动收入素材库
  for (const im of res.images || []) {
    if (assets.value.length >= MAX_ASSETS) break
    try {
      const dataUrl = await compressImage(im.dataUrl, { maxSide: 1280, quality: 0.82 })
      addAssetRecord(dataUrl, im.name, null)
    } catch {
      // 单张失败忽略
    }
  }
  return {
    id: nextFileId(),
    name: file.name || '未命名资料',
    size: file.size,
    text: res.text,
    analyzeText: res.analyzeText || res.text,
    tables: res.tables || [],
    slides: res.slides || [],
    charts: res.charts || [],
    images: res.images || [],
    warnings: res.warnings || [],
  }
}

function mergeSourceFiles() {
  const docs = sourceFiles.value
  const tag = (f) => `【资料：${f.name}】`
  const text = docs.map((f) => `${tag(f)}\n${f.text}`).join('\n\n')
  const analyzeText = docs.map((f) => `${tag(f)}\n${f.analyzeText || f.text}`).join('\n\n')
  return {
    text,
    analyzeText,
    tables: docs.flatMap((f) => (f.tables || []).map((t) => ({ ...t, fileName: f.name }))),
    slides: docs.flatMap((f) => (f.slides || []).map((s) => ({ ...s, fileName: f.name }))),
    charts: docs.flatMap((f) => (f.charts || []).map((c) => ({ ...c, fileName: f.name }))),
    warnings: docs.flatMap((f) => (f.warnings || []).map((w) => `${f.name}：${w}`)),
  }
}

function sourceDisplayName() {
  const n = sourceFiles.value.length
  if (n <= 1) return sourceFiles.value[0]?.name || ''
  const names = sourceFiles.value.slice(0, 3).map((f) => f.name).join('、')
  return `共 ${n} 份资料（${names}${n > 3 ? ' 等' : ''}）`
}

function applyMergedSources() {
  if (!sourceFiles.value.length) {
    resetAll()
    return
  }
  const merged = mergeSourceFiles()
  rawText.value = merged.text
  sourceName.value = sourceDisplayName()
  runAnalysis(merged.analyzeText, sourceName.value, merged.text)
  parsedTables.value = merged.tables
  activeSheet.value = 0
  parsedSlides.value = merged.slides
  parsedCharts.value = merged.charts
  activeSlide.value = 0
  if (merged.warnings.length) error.value = merged.warnings.join(' ')
}

async function handleDocFiles(files) {
  if (!files.length) return
  parsing.value = true
  error.value = ''
  const errs = []
  for (let i = 0; i < files.length; i += 1) {
    const f = files[i]
    parseProgress.value = `正在解析 ${i + 1}/${files.length}：${f.name}`
    try {
      const rec = await parseOneDoc(f)
      sourceFiles.value.push(rec)
    } catch (e) {
      errs.push(`${f.name}：${e?.message || e}`)
    }
  }
  parseProgress.value = ''
  parsing.value = false
  if (sourceFiles.value.length) applyMergedSources()
  if (errs.length) error.value = [error.value, ...errs].filter(Boolean).join(' ')
}

function removeSourceFile(id) {
  sourceFiles.value = sourceFiles.value.filter((f) => f.id !== id)
  error.value = ''
  applyMergedSources()
}

async function onDocPick(e) {
  const files = [...(e.target.files || [])]
  e.target.value = ''
  await handleDocFiles(files)
}

async function onDrop(e) {
  dragging.value = false
  const files = [...(e.dataTransfer?.files || [])]
  if (!files.length) return
  const imgs = files.filter(isImageFile)
  const docs = files.filter((f) => !imgs.includes(f))
  if (imgs.length) await addImageFiles(imgs)
  if (docs.length) await handleDocFiles(docs)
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
    syncEditedMap()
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

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

const deckOptions = computed(() => ({
  ...pptStyleOptions(),
  images: assets.value
    .filter((a) => a.tag !== '点位地图')
    .map((a) => ({
      dataUrl: a.dataUrl,
      caption: a.caption || a.name.replace(/\.[a-z0-9]+$/i, ''),
      name: a.name,
      tag: a.tag,
    })),
  company: plan.value?.meta?.company || '广州赛特智能科技有限公司',
  author: plan.value?.meta?.author || '售前解决方案工程师',
  date: plan.value?.meta?.date || '',
  map: {
    dataUrl: mapUsed.value,
    points: mapPoints(),
    caption: mapCaption.value,
    title: mapCaption.value,
  },
}))

const baseDeck = computed(() => {
  if (!plan.value) return null
  const opts = deckOptions.value
  if (aiOutline.value) {
    try {
      return buildAiDeck(plan.value, opts, aiOutline.value)
    } catch (e) {
      console.warn('[doc-studio] AI 大纲组装失败，回退到本地模板', e)
    }
  }
  return buildDeck(plan.value, opts)
})

const editablePages = computed(() => editedPages.value || baseDeck.value?.pages || [])
const deck = computed(() => {
  if (!baseDeck.value) return null
  return editedPages.value ? { ...baseDeck.value, pages: editedPages.value } : baseDeck.value
})

const FRAME_LAYOUTS = new Set(['cover', 'toc', 'section', 'closing'])
const isBodyPage = (p) => p && !FRAME_LAYOUTS.has(p.layout)
const canMovePage = (i, dir) => {
  const pages = editablePages.value
  const j = i + dir
  return j >= 0 && j < pages.length && isBodyPage(pages[i]) && isBodyPage(pages[j])
}
function movePage(i, dir) {
  if (!editedPages.value || !canMovePage(i, dir)) return
  const j = i + dir
  ;[editedPages.value[i], editedPages.value[j]] = [editedPages.value[j], editedPages.value[i]]
}
function removePage(i) {
  if (!editedPages.value || !isBodyPage(editedPages.value[i])) return
  editedPages.value.splice(i, 1)
}
function toggleOutlineEdit() {
  if (outlineEditing.value) {
    outlineEditing.value = false
    return
  }
  if (!editedPages.value && deck.value) editedPages.value = clonePlan(deck.value.pages)
  outlineEditing.value = true
}
function discardOutlineEdits() {
  editedPages.value = null
  outlineEditing.value = false
}
function syncEditedMap() {
  if (!editedPages.value) return
  for (const p of editedPages.value) {
    if (p.layout === 'map') {
      p.image = mapUsed.value
      p.caption = mapCaption.value
    }
  }
}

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

function recordExportHistory(pageCount) {
  const tpl = deck.value || {}
  const saved = saveHistory({
    plan: plan.value,
    outline: aiOutline.value,
    sourceName: sourceName.value,
    rawText: lastDocText.value || rawText.value,
    pageCount,
    imageCount: (tpl.meta?.imageCount ?? assets.value.length),
    mode: aiOutline.value ? 'ai' : 'local',
    genParams: {
      targetPages: Number(targetPages.value) || 0,
      audience: audience.value,
      tone: tone.value,
      faithful: faithful.value,
      aiModel: aiModel.value,
    },
  })
  historyList.value = listHistory()
  return saved
}

async function runQaPipeline({ downloadMode = 'auto', forceCompact = false } = {}) {
  if (exporting.value || !deck.value) return
  exporting.value = true
  status.value = '正在执行输出前格式与内容排版质检…'
  statusError.value = false
  qaReport.value = null
  qaBlob.value = null
  qaResultPages.value = null
  qaDownloaded.value = false
  qaShowFixes.value = false
  qaShowAllWarnings.value = false
  try {
    if (mapMode.value === 'auto' && mapPoints().length) regenMap()
    syncEditedMap()
    const { buildValidatedPptx, buildValidatedClone } = await import('../pptx/build.js')
    const tpl = deck.value
    const onProgress = (msg) => { status.value = `[输出前质检] ${msg}` }
    const cloneOpts = pptCloneOptions()

    const res = cloneOpts
      ? await buildValidatedClone(
          { ...cloneOpts, withNotes: true, blueprint: pptBlueprint() },
          tpl.pages || [],
          tpl.values || {},
          { onProgress, compact: forceCompact },
        )
      : await buildValidatedPptx(tpl, tpl.values, { ...pptStyleOptions(), compact: forceCompact, onProgress })

    qaBlob.value = res.blob
    qaFileName.value = res.fileName
    qaResultPages.value = res.pages || res.pre?.pages || null
    qaReport.value = res.report

    if (res.passed) {
      statusError.value = false
      const autoDownload = downloadMode === 'auto' && !qaManualConfirm.value
      if (autoDownload) {
        downloadBlob(res.blob, res.fileName)
        qaDownloaded.value = true
        const saved = recordExportHistory(res.slideCount)
        status.value = `已通过输出前质检并自动下载：${res.fileName}（成品 ${res.slideCount} 页 · 评分 ${res.report.score} · 自动修正 ${res.report.fixes.length} 组排版项${saved?.ok ? ' · 已存入历史' : ''}）`
      } else {
        status.value = downloadMode === 'manual'
          ? '已完成排版质检（本次未触发下载）。确认下方报告无误后，点击「确认无误，下载 .pptx」输出文件。'
          : '输出前质检已通过！请点击下方「确认无误，下载 .pptx」按钮正式输出文件。'
      }
    } else {
      statusError.value = true
      status.value = `输出前质检发现 ${res.report.errors.length} 个阻断问题，已按规则拦截下载。请查看下方报告明细或使用「深度修复并重新质检导出」。`
    }
    await nextTick()
    qaCardRef.value?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
  } catch (e) {
    console.error('[doc-studio] qa/export failed', e)
    statusError.value = true
    status.value = `PPT 质检/导出失败：${e?.message || e}`
  } finally {
    exporting.value = false
  }
}

async function onExport() {
  await runQaPipeline({ downloadMode: 'auto' })
}

async function onCheckOnly() {
  await runQaPipeline({ downloadMode: 'manual' })
}

async function onDeepFixAndExport() {
  await runQaPipeline({ downloadMode: 'auto', forceCompact: true })
}

function downloadQaResult() {
  if (!qaBlob.value || !qaReport.value?.passed) return
  downloadBlob(qaBlob.value, qaFileName.value)
  if (!qaDownloaded.value) {
    qaDownloaded.value = true
    recordExportHistory(qaReport.value.slideCount)
  }
  statusError.value = false
  status.value = `已下载质检通过的方案 PPT：${qaFileName.value}（共 ${qaReport.value.slideCount} 页）`
}

async function downloadQaTextReport() {
  if (!qaReport.value) return
  const { formatQaReportText } = await import('../pptx/build.js')
  const txt = formatQaReportText(qaFileName.value || '售前方案.pptx', qaReport.value)
  const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' })
  downloadBlob(blob, (qaFileName.value || '售前方案').replace(/\.pptx$/i, '') + '-质检报告.txt')
}

function syncQaPagesToOutline() {
  if (!qaResultPages.value) return
  editedPages.value = clonePlan(qaResultPages.value)
  statusError.value = false
  status.value = '已把质检后的页序与分页结果同步到上方大纲预览，再次导出时也会保持这一结构。'
}
</script>

<style scoped>
.qa-card {
  margin-top: 14px;
  border-radius: 14px;
  border: 1px solid var(--border);
  background: var(--bg-card, rgba(127, 143, 165, 0.06));
  padding: 16px 18px;
}
.qa-card.qa-pass { border-color: rgba(34, 197, 94, 0.45); }
.qa-card.qa-fail { border-color: rgba(239, 68, 68, 0.5); }
.qa-badge {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
}
.qa-badge.ok { color: #16a34a; background: rgba(34, 197, 94, 0.14); }
.qa-badge.bad { color: #ef4444; background: rgba(239, 68, 68, 0.14); }
.qa-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 6px 14px;
  margin-top: 12px;
}
.qa-check-item {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  padding: 5px 8px;
  border-radius: 8px;
  background: var(--bg-hover);
  color: var(--text-secondary);
}
.qa-check-label { color: var(--text-primary); }
.qa-check-icon {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 700;
  flex-shrink: 0;
}
.qa-check-icon.pass { color: #16a34a; background: rgba(34, 197, 94, 0.14); }
.qa-check-icon.warn { color: #d97706; background: rgba(245, 158, 11, 0.16); }
.qa-check-icon.fail { color: #ef4444; background: rgba(239, 68, 68, 0.14); }
.qa-summary-line {
  margin-top: 10px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-secondary);
}
.qa-link-btn {
  border: none;
  background: transparent;
  color: var(--accent-blue);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  padding: 0;
}
.qa-detail-box {
  margin-top: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-hover);
  max-height: 260px;
  overflow-y: auto;
}
.qa-list {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-secondary);
}
.qa-alert {
  padding: 10px 12px;
  border-radius: 10px;
}
.qa-alert.bad { background: rgba(239, 68, 68, 0.09); border: 1px solid rgba(239, 68, 68, 0.25); color: #ef4444; }
.qa-alert.warn { background: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.25); color: #d97706; }
.doc-studio {
  margin-bottom: 2rem;
}
.ai-bar {
  border: 1px solid rgba(91, 141, 239, 0.28);
  background: linear-gradient(135deg, rgba(91, 141, 239, 0.07), rgba(37, 184, 201, 0.04));
}
.ai-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background: #7f8fa5;
}
.ai-dot.ok {
  background: #34d399;
  box-shadow: 0 0 0 3px rgba(52, 211, 153, 0.16);
}
.ai-dot.checking {
  background: #fbbf24;
  animation: ai-pulse 1.2s ease-in-out infinite;
}
.ai-dot.off {
  background: #f87171;
}
@keyframes ai-pulse {
  0%,
  100% {
    opacity: 0.4;
  }
  50% {
    opacity: 1;
  }
}
.ai-settings {
  padding-top: 12px;
  border-top: 1px dashed var(--border);
}
.ai-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--bg-hover);
  color: var(--text-secondary);
}
.ai-check {
  accent-color: #5b8def;
}
.tpl-badge.ai {
  color: #a78bfa;
  background: rgba(167, 139, 250, 0.14);
}
.ai-btn {
  font-size: 13px;
  font-weight: 600;
  padding: 8px 16px;
  border-radius: 10px;
  border: 1px solid rgba(139, 92, 246, 0.45);
  color: #c4b5fd;
  background: linear-gradient(135deg, rgba(124, 58, 237, 0.22), rgba(37, 184, 201, 0.14));
  cursor: pointer;
  transition: transform 0.2s ease, border-color 0.2s ease, opacity 0.2s ease;
}
.ai-btn:hover:not(:disabled) {
  transform: translateY(-1px);
  border-color: #a78bfa;
}
.ai-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.ai-btn.small {
  font-size: 12px;
  padding: 6px 12px;
  border-radius: 8px;
}
.source-basket {
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-hover);
}
.source-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--bg-card, transparent);
  margin-top: 6px;
}
.source-ext {
  font-size: 10px;
  font-weight: 600;
  padding: 2px 5px;
  border-radius: 4px;
  color: var(--accent-blue);
  border: 1px solid var(--border-strong);
  flex-shrink: 0;
}
.src-inline {
  font-size: 10px;
  color: var(--text-muted);
  font-weight: 400;
  cursor: help;
}
.req-source {
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-muted);
  margin-top: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.outline-edit-title {
  font-size: 13px !important;
  font-weight: 600 !important;
  padding: 5px 8px !important;
}
.outline-edit-sub {
  font-size: 12px !important;
  padding: 5px 8px !important;
}
.outline-edit-notes {
  font-size: 11.5px !important;
  padding: 5px 8px !important;
  margin-top: 5px;
}
.outline-actions {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex-shrink: 0;
}
.outline-actions .icon-btn {
  width: 26px;
  height: 26px;
  color: var(--text-secondary);
}
.outline-actions .icon-btn:hover:not(:disabled) {
  color: var(--accent-blue);
  border-color: var(--border-strong);
}
.outline-actions .icon-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}
.status-warn {
  color: #fbbf24;
}
.outline-stale {
  font-size: 11px;
  color: #fbbf24;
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
.ghost-btn.small.active {
  color: var(--accent-blue);
  border-color: var(--accent-blue);
  background: rgba(11, 95, 165, 0.1);
}
.history-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 10px;
}
.history-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 13px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-card, rgba(20, 20, 28, 0.6));
}
.ppt-slide-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 116px;
  overflow-y: auto;
}
.ppt-slide-detail {
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-hover, rgba(127, 143, 165, 0.06));
  line-height: 1.6;
}
.table-preview-wrap {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: 10px;
}
.table-preview {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
.table-preview th,
.table-preview td {
  padding: 7px 10px;
  text-align: left;
  border-bottom: 1px solid var(--border);
  color: var(--text-secondary);
  white-space: nowrap;
}
.table-preview th {
  background: var(--bg-secondary, rgba(127, 143, 165, 0.1));
  color: var(--text-primary);
  font-weight: 600;
}
.table-preview tr:last-child td {
  border-bottom: none;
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
