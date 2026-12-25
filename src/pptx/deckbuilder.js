// 方案大纲构建器：分析结果 + 配图 + 地图 -> 可直接导出的方案模板对象
// 页序：封面 / 目录 / 需求理解 / 总体方案 / 实施保障 / 结尾，按资料完整度自适应增删

import { SOLUTION_BY_TAG, DOMAIN_PRESETS } from './analyze.js'
import { todayLabel } from './template.js'

const COMPANY_STATS = [
  { value: '450+', label: '核心知识产权', desc: '专利与知识产权' },
  { value: '2 项', label: '标准起草', desc: '国家标准与两岸共通标准' },
  { value: '15+', label: '软件著作权', desc: '调度与管理系统' },
  { value: '100+', label: '落地城市', desc: '规模化应用案例' },
]

const TIMELINE_TITLE = {
  street: ['需求调研与踏勘', '方案设计与评审', '场地配套与路线', '设备部署与联调', '试运行与验收', '常态化运营'],
  park: ['现场踏勘与分区', '方案设计与评审', '场地配套与确认', '设备部署与联调', '试运行与验收', '常态化运营'],
  campus: ['需求调研踏勘', '方案设计与评审', '场地配套与确认', '设备部署与联调', '试运行与验收', '常态化运营'],
  medical: ['流程调研与梳理', '科室布点规划', '系统对接确认', '设备部署联调', '试点科室试运行', '全院推广运营'],
  patrol: ['需求调研踏勘', '路线点位规划', '方案设计评审', '设备部署联调', '试运行与验收', '常态化运营'],
}

const TIMELINE_DESC = {
  street: ['明确考核指标，完成现场踏勘与道路测线', '确定车型配置、作业路线与项目报价', '落实工作站、充电加水点与垃圾倾倒点', '设备进场，完成建图、调参与平台联调', '小范围试运行，持续优化路线与排班', '按考核口径验收，转入常态化运营'],
  park: ['明确保洁标准，完成园区分区与园路踏勘', '确定车型数量、作业时段与报价', '落实库房、充电加水点与垃圾倾倒点', '设备进场，完成建图、调参与平台联调', '节假日与日常场景试运行，优化路线', '按考核口径验收，转入常态化运营'],
  campus: ['明确保洁范围，完成园区道路与楼宇周边踏勘', '确定车型数量、排班方案与报价', '落实工作站、充电加水点与垃圾倾倒点', '设备进场，完成建图、调参与平台联调', '试运行并优化高峰时段作业安排', '按考核口径验收，转入常态化运营'],
  medical: ['梳理科室配送流程与高峰时段', '确定点位、楼层动线与设备配置', '完成电梯、门禁等院内系统对接确认', '设备进场，完成建图、调参与系统联调', '试点科室试运行，优化任务调度', '按流程验收，逐步推广至全院'],
  patrol: ['明确巡检区域、点位与告警要求', '确定路线、设备配置与项目报价', '落实充电点、网络覆盖与巡检点位', '设备进场，完成建图、调参与平台联调', '试运行并优化巡检路线与频次', '按考核口径验收，转入常态化运营'],
}

function firstClause(sentence, max = 22) {
  const parts = String(sentence || '').split(/[，,；;：:]/).map((s) => s.trim()).filter(Boolean)
  let t = parts[0] || String(sentence || '')
  if (t.length < 6 && parts[1]) t = `${t}，${parts[1]}`
  return t.length > max ? `${t.slice(0, max)}…` : t
}

function toItems(sentences = [], max = 4, titleMax = 22) {
  return sentences.slice(0, max).map((s) => ({ title: firstClause(s, titleMax), desc: s.length > 96 ? `${s.slice(0, 94)}…` : s }))
}

function chunk(arr = [], size = 5) {
  const out = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

export function deriveValues(analysis = {}) {
  const meta = analysis.meta || {}
  const paramMap = Object.fromEntries((analysis.params || []).map((p) => [p.key, p.value]))
  return {
    projectName: meta.projectName || '售前解决方案',
    clientName: meta.clientName || '',
    location: meta.location || '',
    model: meta.model || '',
    domainLabel: meta.domainLabel || '',
    date: meta.date || todayLabel(),
    company: meta.company || '广州赛特智能科技有限公司',
    author: meta.author || '售前解决方案工程师',
    ...paramMap,
  }
}

/**
 * @param {object} analysis 分析结果（可在界面编辑）
 * @param {object} options { company, author, date, images, map }
 */
export function buildDeck(analysis = {}, options = {}) {
  const meta = analysis.meta || {}
  const preset = DOMAIN_PRESETS[meta.domainId] || DOMAIN_PRESETS.street
  const values = {
    ...deriveValues(analysis),
    company: options.company || '广州赛特智能科技有限公司',
    author: options.author || '售前解决方案工程师',
    date: options.date || meta.date || todayLabel(),
  }
  const { company, author, date, projectName, clientName, location, model } = values
  const images = (options.images || []).filter((im) => im && im.dataUrl)
  const mapOpt = options.map || {}
  const mapPoints = (mapOpt.points || analysis.points || []).map((p, i) => (typeof p === 'string' ? { no: i + 1, name: p } : p))
  const routeNote = mapOpt.routeNote || `${clientName || '项目'}点位与路线为方案阶段示意，最终以现场踏勘与实测为准。`

  const reqs = analysis.requirements || []
  const pains = analysis.painPoints || []
  const goals = analysis.goals || []
  const scope = analysis.scope || []
  const background = analysis.background || []
  const params = analysis.params || []
  const extras = analysis.extras || []
  const stats = analysis.stats || []

  const pages = []

  // ---------- 封面 ----------
  const highlights = []
  const labelSeen = new Set()
  for (const s of [...(analysis.highlights || []), ...stats]) {
    if (highlights.length >= 4) break
    if (!s.value || !s.label || labelSeen.has(s.label)) continue
    labelSeen.add(s.label)
    highlights.push({ value: s.value, label: s.label })
  }
  for (const h of preset.highlights) {
    if (highlights.length >= 4) break
    if (labelSeen.has(h.label)) continue
    labelSeen.add(h.label)
    highlights.push(h)
  }
  pages.push({
    layout: 'cover',
    tag: `${meta.domainLabel || '售前方案'} · 整体解决方案`,
    title: projectName,
    subtitle: [clientName, model ? `以 ${model} 为核心` : '需求理解与方案建议'].filter(Boolean).join(' · '),
    highlights: highlights.slice(0, 4),
    meta: [company, author, date],
    bgImage: options.coverBg || '',
    bgColor: options.coverBgColor || '',
  })

  // 章节结构（先组装正文页，最后插入目录）
  const body = []
  let sectionNo = 0
  const addSection = (title, subtitle) => {
    sectionNo += 1
    body.push({ layout: 'section', no: String(sectionNo).padStart(2, '0'), title, subtitle })
  }

  // ========== 01 需求理解 ==========
  addSection('需求理解', '基于客户需求文档梳理项目背景、痛点与需求要点')

  // 项目背景
  let bgItems = toItems(background, 4, 22)
  if (!bgItems.length) {
    const fallback = []
    if (clientName || location) fallback.push(`${clientName || location}拟推进${meta.domainLabel || '智能化'}项目建设，提升作业效率与管理水平。`)
    for (const r of reqs.slice(0, 3)) fallback.push(r.desc)
    bgItems = toItems(fallback, 4, 22)
  }
  if (!bgItems.length && analysis.scope?.length) bgItems = toItems(scope, 4, 22)
  if (bgItems.length) {
    body.push({
      layout: 'bullets',
      title: '项目背景与需求理解',
      lead: `${clientName || '客户'} · ${location || '项目所在地'} · 围绕${meta.domainLabel || '智能化建设'}目标提出以下需求`,
      items: bgItems,
    })
  }

  // 现状痛点
  let painItems = pains.slice(0, 4).map((p) => ({ title: p.title || firstClause(p.desc, 18), desc: p.desc }))
  let painLead = '来自需求文档描述的现状与核心挑战'
  if (!painItems.length) {
    painItems = preset.compare.left.map((s) => ({ title: firstClause(s, 16), desc: s }))
    painLead = '结合行业常见现状梳理，待现场调研进一步确认'
  } else if (painItems.length < 4) {
    // 文档描述较少时，用行业常见痛点补齐四张卡片，并注明待调研确认
    for (const s of preset.compare.left) {
      if (painItems.length >= 4) break
      const title = firstClause(s, 16)
      if (painItems.some((p) => p.title === title)) continue
      painItems.push({ title, desc: s })
    }
    painLead = '来自需求文档描述，并参考行业常见现状补充，待现场调研确认'
  }
  if (painItems.length) {
    body.push({ layout: 'cards', title: '现状痛点与核心挑战', lead: painLead, items: painItems })
  }

  // 建设目标
  if (goals.length) {
    body.push({
      layout: 'cards',
      title: '建设目标',
      lead: '以可量化、可考核、可持续运营为目标',
      items: goals.slice(0, 4).map((g, i) => ({ no: String(i + 1).padStart(2, '0'), title: g.title || firstClause(g.desc, 18), desc: g.desc })),
    })
  }

  // 服务范围（文档有明确范围时）
  if (scope.length >= 3) {
    body.push({
      layout: 'bullets',
      title: '服务范围与作业内容',
      lead: '依据文档列明的服务范围整理，最终以合同约定为准',
      items: toItems(scope, 5, 20),
    })
  }

  // 需求响应矩阵（每页最多 6 条）
  if (reqs.length) {
    const groups = chunk(reqs, 6)
    groups.forEach((group, gi) => {
      body.push({
        layout: 'table',
        title: groups.length > 1 ? `需求要点与响应矩阵（${gi + 1}/${groups.length}）` : '需求要点与响应矩阵',
        lead: '逐条理解客户需求，并给出对应响应策略',
        headers: ['需求要点', '需求分类', '响应策略', '优先级'],
        colW: [2.2, 0.95, 4.9, 0.7],
        rowH: 0.42,
        fontSize: 9,
        rows: group.map((r) => [
          r.title,
          r.tag || '综合要求',
          SOLUTION_BY_TAG[r.tag] || SOLUTION_BY_TAG['综合要求'],
          r.priority || '中',
        ]),
        note: `共识别 ${reqs.length} 条需求要点，详细条款可在方案正文中逐条展开。`,
      })
    })
  }

  // 项目关键参数
  const paramRows = []
  for (const p of params) paramRows.push([p.label, p.value, (p.source || '客户需求文档').slice(0, 26)])
  for (const e of extras) paramRows.push([e.label, e.value, '客户需求文档'])
  if (paramRows.length >= 2) {
    body.push({
      layout: 'table',
      title: '项目关键参数提取',
      lead: '以下参数由需求文档自动提取，请与客户确认后再定稿',
      headers: ['参数项', '数值', '来源'],
      colW: [1.7, 2.1, 4.95],
      rowH: 0.4,
      fontSize: 9.8,
      rows: paramRows.slice(0, 6),
      note: '参数为文档自动识别结果，如与合同/招标文件不一致，以正式文件为准。',
    })
  }

  // ========== 02 总体方案 ==========
  addSection('总体方案', '总体架构、产品参数、点位路线与现场展示')

  body.push({
    layout: 'cards',
    title: '方案总体架构',
    lead: `围绕「${meta.domainLabel || '智能化'}」构建作业、调度、配套与运营四层能力`,
    items: preset.layers.map((l, i) => ({ no: String(i + 1).padStart(2, '0'), title: l.title, desc: l.desc })),
  })

  // 产品与核心参数
  body.push({
    layout: 'table',
    title: '核心产品与关键参数',
    lead: `${model || '主力设备'} 关键指标与适用场景`,
    headers: ['参数项', '指标 / 配置', '说明'],
    colW: [1.6, 2.3, 4.86],
    rowH: 0.42,
    fontSize: 10,
    rows: preset.productSpecs,
    note: '以上为产品标准参数，具体配置以项目选型与合同清单为准。',
  })

  // 点位与路线（示意图/上传地图）
  const mapPage = {
    layout: 'map',
    title: meta.domainId === 'medical' ? '科室布点与配送路线' : '点位规划与作业路线',
    lead: mapOpt.title || `${clientName || '项目'}点位与路线示意`,
    image: mapOpt.dataUrl || '',
    caption: mapOpt.caption || `${clientName || '项目'}· 点位与作业路线示意图`,
    points: mapPoints,
    routeNote,
    note: routeNote,
  }
  body.push(mapPage)

  // 现场与产品图片
  const galleryImages = images.slice(0, 8)
  if (galleryImages.length) {
    const groups = chunk(galleryImages, 4)
    groups.forEach((group, gi) => {
      body.push({
        layout: 'gallery',
        title: groups.length > 1 ? `现场与产品展示（${gi + 1}/${groups.length}）` : '现场与产品展示',
        lead: group.length >= 3 ? '项目现场、设备与相关案例资料' : '',
        images: group.map((im) => ({ dataUrl: im.dataUrl, caption: im.caption || '' })),
      })
    })
  }

  // ========== 03 实施与保障 ==========
  addSection('实施与保障', '实施计划、运维保障与效益分析')

  const tlDesc = TIMELINE_DESC[meta.domainId] || TIMELINE_DESC.street
  const tlTitle = TIMELINE_TITLE[meta.domainId] || TIMELINE_TITLE.street
  body.push({
    layout: 'timeline',
    title: '实施计划与推进节点',
    lead: '分阶段推进，节点清晰、交付物明确',
    steps: preset.timeline.map((title, i) => ({ no: String(i + 1).padStart(2, '0'), title: tlTitle[i] || title, desc: tlDesc[i] || '' })),
    note: '总工期与各阶段时间以合同约定及现场条件为准。',
  })

  body.push({
    layout: 'cards',
    title: '运维保障与服务承诺',
    lead: '交付不是终点：远程监控 + 现场响应 + 培训移交 + 数据考核',
    items: preset.ops.map((o, i) => ({ no: String(i + 1).padStart(2, '0'), title: o.title, desc: o.desc })),
  })

  body.push({
    layout: 'compare',
    title: '效益分析：传统模式 VS 无人化方案',
    lead: '效率、质量与管理可追溯性全面提升',
    left: { title: preset.compare.leftTitle, items: preset.compare.left },
    right: { title: preset.compare.rightTitle, items: preset.compare.right },
    note: '效益数据为同类项目参考值，实际效果受现场工况、作业频次与管理方式影响。',
  })

  body.push({
    layout: 'stats',
    title: '公司实力与服务保障',
    lead: '专注低速无人驾驶与医疗机器人，规模化落地验证',
    items: COMPANY_STATS,
  })

  // ---------- 目录 ----------
  const chapters = body.filter((p) => p.layout === 'section').map((p, i) => ({
    no: p.no || String(i + 1).padStart(2, '0'),
    title: p.title,
    desc: p.subtitle,
  }))
  pages.push({
    layout: 'toc',
    title: '目录',
    lead: `${projectName} · 方案汇报大纲`,
    items: chapters,
  })

  pages.push(...body)

  // ---------- 结尾 ----------
  pages.push({
    layout: 'closing',
    title: '感谢聆听',
    subtitle: `${projectName} · 欢迎交流指正`,
    company,
    bgImage: options.coverBg || '',
    bgColor: options.coverBgColor || '',
  })

  return {
    id: 'generated',
    name: projectName,
    tagline: '由需求文档自动生成',
    badge: '文档生成',
    sourceLabel: `来源：${meta.fileName || '粘贴文本'}`,
    generated: true,
    theme: options.templateTheme || {},
    fields: [],
    pages,
    values,
    meta: {
      slideCount: pages.length,
      imageCount: galleryImages.length,
      hasMap: !!mapOpt.dataUrl,
      requirementCount: reqs.length,
    },
  }
}

export { COMPANY_STATS }
