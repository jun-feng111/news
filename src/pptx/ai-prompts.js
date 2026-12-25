// AI 提示词：把需求文档 -> 结构化分析 -> 逐页大纲

const ANALYSIS_SYSTEM = `你是广州赛特智能科技有限公司的资深售前解决方案工程师。你的任务是把客户需求/招标/参数说明文档提炼为结构化 JSON，供售前方案 PPT 生成使用。
规则：
1. 只输出一个合法 JSON 对象，不要输出 Markdown 代码块、解释或注释。
2. 事实必须忠于原文；数字、面积、里程、台数、期限、预算等只能来自原文，原文没有就不要写，禁止编造。
3. 文案用专业、简洁的书面中文，适合直接放进 PPT，不要出现“本文档”“根据需求文档描述如下”等套话。
4. 需求要点要覆盖文档中所有实质要求，合并重复项，通常 10-16 条。
5. 输入可能含从 Excel 提取的「工作表：名称」与 Markdown 表格（| 分隔）。表格中的设备名称、数量、单价、周期、点位等必须如实提取到 params/extras/requirements；表头和「工作表：」行本身不是需求，不要当需求条目；表格单元格里含“需/应/必须/支持/具备”等约束词的内容要合并为 requirements。
6. 输入也可能含从 PPT 逐页提取的内容，带「（PPT 第 N 页）」「## 页标题」「【表格 …】」「【图表…】」「【备注】」「【图片】」标记。页标记与图片数量说明本身不是需求；页标题、正文、表格、图表数据与演讲备注里的客户名称、数字、点位、产品与约束要求必须如实提取，备注中的补充口径也应纳入 requirements。
7. 输入可能由多份资料合并而成，带「【资料：文件名】」「【PDF 第 N 页】」来源标记。这些标记本身不是需求；每条 params、extras、requirements 尽量在 source 字段标注其所属文件与页码，便于人工核对。`

const OUTLINE_SYSTEM = `你是广州赛特智能科技有限公司的资深售前解决方案工程师兼 PPT 架构师。你负责根据结构化需求分析结果，设计一份可直接用于客户汇报的售前方案 PPT 正文大纲（JSON）。你深谙售前汇报逻辑与版式容量控制，文案专业、凝练、有说服力。
只输出一个合法 JSON 对象，不要输出 Markdown 代码块或解释。`

export function clipDocument(text = '', max = 16000) {
  const s = String(text || '')
  if (s.length <= max) return s
  const head = s.slice(0, max - 2500)
  const tail = s.slice(-2200)
  return `${head}\n\n……（中间内容较长已省略）……\n\n${tail}`
}

export function buildAnalysisMessages(docText, opts = {}) {
  const faithful = opts.faithful === true
  const faithfulRule = faithful
    ? '\n【忠实原文模式已开启】所有数字、单位、客户名称、项目名称、点位名称、产品型号、时间期限必须与原文逐字一致，禁止润色、四舍五入、改写或补充；原文没有的信息一律不填。'
    : ''
  const user = `请阅读文档并输出如下结构的 JSON：
{
  "meta": {
    "projectName": "方案标题（把“需求说明/采购需求”改写为“建设方案/解决方案”口吻，如“XX街道全域无人化环卫保洁建设方案”）",
    "clientName": "客户/采购人名称，没有则空字符串",
    "location": "项目所在地，没有则空字符串",
    "domainId": "street | park | campus | medical | patrol 五选一",
    "model": "主力产品，如 净界 S5、净界 S6、智赛拉、巡检机器人",
    "date": "汇报日期，如 2026年12月"
  },
  "background": ["3-4 条项目背景，每条 20-45 字"],
  "painPoints": [{"title": "不超过14字", "desc": "不超过55字"}],
  "goals": [{"title": "不超过14字", "desc": "不超过50字"}],
  "scope": ["3-6 条服务/作业范围，每条不超过45字"],
  "params": [{"key": "dailyArea", "label": "作业面积", "value": "16 万㎡", "source": "资料名/页码 + 原文片段"}],
  "extras": [{"label": "其他参数名", "value": "参数值", "source": "资料名/页码"}],
  "requirements": [{"title": "不超过20字", "desc": "不超过80字", "tag": "作业标准|设备配置|智能管控|安全合规|运维服务|数据对接|场地配套|进度验收|综合要求", "priority": "高|中|低", "source": "资料名/页码"}],
  "points": ["3-8 个作业点位/路段/科室名称，只取原文"],
  "highlights": [{"value": "量化亮点，如 16 万㎡", "label": "亮点说明，如 日作业面积"}]
}
约束：
- painPoints 3-4 条，只来自文档现状；goals 3-4 条，来自文档目标或合理提炼。
- params 的 key 只能从以下选：dailyArea 作业面积、roadLength 覆盖里程、fleetSize 部署数量、servicePeriod 服务期限、budget 预算金额、staffCount 现有人工、runsPerDay 每日趟数、hoursPerDay 每日作业时长。value 必须保留单位；同一 key 只出现一次。
- points 没有明确点位时给空数组 []；原文用“包括/涵盖/分别为/重点区域有”等列举的点位，必须逐个拆成独立条目、按原文顺序全部保留（最多 8 个，不得合并或省略，如“东门、西门、A座、B座”应输出 4 条）；highlights 给 2-4 个。
- 不要输出需求之外的虚构案例、报价。${faithfulRule}
<文档>
${clipDocument(docText)}
</文档>`
  return [
    { role: 'system', content: ANALYSIS_SYSTEM },
    { role: 'user', content: user },
  ]
}

function compactAnalysis(analysis = {}) {
  const meta = analysis.meta || {}
  return {
    meta: {
      projectName: meta.projectName,
      clientName: meta.clientName,
      location: meta.location,
      domainId: meta.domainId,
      domainLabel: meta.domainLabel,
      model: meta.model,
      date: meta.date,
    },
    highlights: analysis.highlights || [],
    background: analysis.background || [],
    painPoints: (analysis.painPoints || []).map((p) => ({ title: p.title, desc: p.desc })),
    goals: (analysis.goals || []).map((g) => ({ title: g.title, desc: g.desc })),
    scope: analysis.scope || [],
    params: Object.fromEntries((analysis.params || []).map((p) => [p.label, p.value])),
    extras: Object.fromEntries((analysis.extras || []).slice(0, 10).map((p) => [p.label, p.value])),
    requirements: (analysis.requirements || []).map((r) => `${r.title}（${r.tag}/${r.priority}）：${r.desc}`),
    points: analysis.points || [],
  }
}

/**
 * @param {object} analysis 当前分析结果（可在界面编辑）
 * @param {{ images?: Array<{name?:string, tag?:string, caption?:string}>, hasMap?: boolean }} opts
 */
export function buildOutlineMessages(analysis, opts = {}) {
  const images = (opts.images || []).filter(Boolean)
  const faithful = opts.faithful === true
  // 0 = 自动模式（提示词走默认 15-18 页），不能被 clamp 成 6 页
  const rawPages = Number(opts.targetPages) || 0
  const targetPages = rawPages > 0 ? Math.max(6, Math.min(24, rawPages)) : 0
  const audienceMap = { leadership: '公司领导/决策层：突出投资回报、风险可控、整体进度与效益', technical: '技术/业务负责人：突出技术路线、接口边界、参数响应与实施细节', procurement: '采购/商务：突出配置清单、服务承诺、报价边界与验收标准' }
  const audience = audienceMap[opts.audience] || ''
  const toneMap = { concise: '精简：每页只讲一个核心观点，文案尽量短，适合高层快速过会', detailed: '详尽：保留更多技术细节与响应条目，适合技术评审与标书支撑' }
  const tone = toneMap[opts.tone] || ''
  const hasImages = images.length > 0
  const imgLines = hasImages
    ? images
        .slice(0, 10)
        .map((im, i) => `${i + 1}. ${im.name || '图片'}（${im.tag || '现场照片'}${im.caption ? '，说明：' + im.caption : ''}）`)
        .join('\n')
    : ''
  const imgInfo = hasImages
    ? `已上传图片 ${images.length} 张（按上传顺序，系统会自动排入 gallery/imageText 页面）：\n${imgLines}`
    : '未上传图片。'
  const tplOutline = (opts.templateOutline || []).filter(Boolean).slice(0, 12)
  const blueprintGuide = typeof opts.blueprint === 'string'
    ? opts.blueprint.trim()
    : (opts.blueprint?.outlineGuide || '').trim()
  const roleSequence = Array.isArray(opts.blueprint?.roleSequence) ? opts.blueprint.roleSequence : []
  const usingBlueprint = blueprintGuide.length > 0
  const tplInfo = usingBlueprint
    ? `\n【模板写作思路（本次套写的核心骨架，必须严格遵循）】\n${blueprintGuide.slice(0, 6000)}\n（以上为从用户模板拆解出的论证逻辑、行文套路与重点权重。新方案必须按这套逻辑逐页套写：角色对应、论证顺序对应、行文方式对应；但所有项目名、客户名、数字、点位、产品与结论全部来自下方「项目分析」，严禁照抄模板原文或旧项目信息。）`
    : tplOutline.length
      ? `\n【用户模板页序参考】${tplOutline.join(' → ')}\n（仅借鉴其章节组织与叙事节奏，正文内容必须按本次客户需求重新组织，不要照抄模板标题）`
      : ''

  const chapterRule = usingBlueprint
    ? '1. 严格按「模板写作思路」里的章节推进与各章论证顺序组织章节与页面，章节数与章节定位与模板一致，不要退回通用的「需求理解 → 总体方案 → 实施与保障」套路；章节标题应套用模板的命名口吻并结合本次项目专业化改写。'
    : '1. 章节 3-4 个，遵循「需求理解 → 总体方案 → 实施与保障」的售前逻辑；章节标题可结合项目特点专业化命名（如“需求理解与建设目标”“总体方案设计”“实施计划与服务保障”）。'
  const blueprintRoleRule = usingBlueprint && roleSequence.length
    ? `\n3.2 逐页角色对齐：模板正文共有 ${roleSequence.length} 个写作角色，依次为 ${roleSequence.join(' → ')}。新方案正文页应按此角色序列一一对应产出（页数需伸缩时保持角色顺序与比例，不颠倒论证先后）；每一页都要复刻对应模板页的写作功能与行文方式，例如模板用「问题→对策」就先讲现状症结再给方案，模板用「数据先行」就先摆核心指标，模板用「清单枚举」就用表格逐条响应。`
    : ''

  const user = `请为以下项目设计 PPT 正文大纲 JSON，结构：
{"tagline":"一句话方案定位（不超过24字）","sections":[{"title":"章节名","subtitle":"章节导语（不超过32字）","pages":[页面对象...]}]}

【项目分析】
${JSON.stringify(compactAnalysis(analysis), null, 1)}
【素材情况】
${imgInfo}
点位地图：系统自动生成，共 ${(analysis.points || []).length || 0} 个点位：${(analysis.points || []).join('、') || '项目片区'}${tplInfo}
【全局要求】
${chapterRule}
2. 正文页总数${targetPages ? `约 ${targetPages} 页（允许 ±2 页）` : usingBlueprint && roleSequence.length ? `与模板正文角色数相当（约 ${Math.max(10, Math.min(22, roleSequence.length))} 页，允许 ±2 页）` : '15-18 页'}，各章节页数均衡，不要重复或凑页。${audience ? `\n   汇报受众：${audience}。` : ''}${tone ? `\n   表达详略：${tone}。` : ''}
3. 所有数字、面积、里程、台数、期限、点位必须来自项目分析；可引用公司实力：450+ 核心知识产权、2 项标准起草、15+ 软件著作权、100+ 落地城市。不编造具体客户案例、报价、承诺指标。${faithful ? '\n   【忠实原文模式已开启】所有数字、单位、客户名称、项目名称、点位名称与型号必须逐字保留，禁止润色、概括、改写或补充。' : ''}
3.1 每个页面对象都要带 "speakerNotes" 字段：60-120 字的现场口播讲稿，用自然口语，讲清本页要传达的核心结论和一句过渡语；不要写“这一页介绍了”等机械句式，不要复述标题。${blueprintRoleRule}
4. 标题不超过18字，lead 导语不超过38字，各 desc 不超过52字，表格单元格不超过20字，note 不超过45字。不要出现“待补充”“待完善”等占位词，不要写“本文”“如下”。
5. 只从以下 layout 中选择，并严格遵守字段与数量：
   - "bullets"：{layout, title, lead, items:[{title, desc}]}，4-5 项。适合项目背景、服务范围、核心价值等。
   - "cards"：{layout, title, lead, items:[{title, desc}]}，3-4 项（尽量 4 项）。适合痛点、目标、方案架构、保障措施等。
   - "stats"：{layout, title, lead, items:[{value, label, desc}]}，3-4 项。适合关键指标、项目亮点。
   - "compare"：{layout, title, lead, left:{title, items:[4条，每条不超过16字]}, right:{title, items:[4条，每条不超过16字]}, note}。适合传统模式 VS 无人化方案。
   - "timeline"：{layout, title, lead, steps:[{title, desc}]}，5-6 步。适合实施计划，必含。
   - "table"：{layout, title, lead, headers:[列名], rows:[[单元格...]], colW:[列宽权重], fontSize:9.5, note}。4-5 列，每页 rows 不超过 6 行。适合需求响应矩阵、参数清单、配置清单、效益测算等。colW 与 headers 数量一致。
   - "map"：{layout:"map", title, lead, note}。系统自动填入点位地图与点位清单；只保留 1 页，标题如“点位规划与作业路线”，必含。
   - "gallery"：{layout:"gallery", title, lead}。系统自动填入上传图片（每页最多 4 张，按上传顺序）；${hasImages ? '已上传图片，必含 1 页（超过 4 张时可 2 页，系统会自动补齐剩余图片）。' : '无图片，禁止使用。'}
   - "imageText" 或 "imageLeft"：{layout, title, lead, items:[{title, desc}]（3-4 项）, caption:"配图说明，不超过14字"}。系统自动选配一张上传图片；${hasImages ? '可用 1-2 页，用于产品介绍、作业模式或现场踏勘。' : '无图片，禁止使用。'}
6. 必须包含 1 页 "table" 需求响应矩阵：将分析中的 requirements 归纳为 6 行左右，列为「需求要点 / 需求分类 / 响应策略 / 优先级」，响应策略要具体、可落地，与对应需求一一对应；条目更多时拆成多页（标题依次加“（1/2）”“（2/2）”）。可再按需增加参数对比或配置清单表。
7. 不要生成封面、目录、章节分隔页、结尾、公司实力页——系统会自动补充。
8. 输出前自查：JSON 合法、无尾逗号、字段名正确、页数与 layout 数量限制符合要求。`

  return [
    { role: 'system', content: OUTLINE_SYSTEM },
    { role: 'user', content: user },
  ]
}
