// AI 辅助方案生成：AI 分析结果归一化、AI 大纲校验、AI 大纲 + 图片/地图 -> 完整 PPT 模板
// 设计原则：AI 负责“内容与逻辑”，本地负责“排版与兜底”；AI 输出任何异常都回退到规则引擎结果

import { DOMAINS, DOMAIN_PRESETS, SOLUTION_BY_TAG, classifyTag, analyzeDocument } from './analyze.js'
import { deriveValues, COMPANY_STATS } from './deckbuilder.js'
import { todayLabel } from './template.js'
import { aiChat, parseJsonLoose } from './ai.js'
import { buildAnalysisMessages, buildOutlineMessages } from './ai-prompts.js'
import { fetchKbContext, buildKbPromptBlock } from './kb.js'
import { buildSpeakerNotes } from './notes.js'

const PARAM_KEYS = {
  dailyArea: '作业面积',
  roadLength: '覆盖里程',
  fleetSize: '部署数量',
  servicePeriod: '服务期限',
  budget: '预算金额',
  staffCount: '现有人工',
  runsPerDay: '每日趟数',
  hoursPerDay: '每日作业时长',
}
const TAGS = Object.keys(SOLUTION_BY_TAG)
const PRIORITIES = new Set(['高', '中', '低'])
const AI_LAYOUTS = new Set(['bullets', 'cards', 'stats', 'compare', 'timeline', 'table', 'map', 'gallery', 'imageText', 'imageLeft'])

function str(v, max = 200) {
  let s = String(v === undefined || v === null ? '' : v)
    .replace(/\uFEFF/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
  if (max && s.length > max) s = `${s.slice(0, Math.max(1, max - 1))}…`
  return s
}

function toList(v) {
  if (Array.isArray(v)) return v
  if (v === undefined || v === null || v === '') return []
  return [v]
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

function stripExt(name) {
  return String(name || '')
    .replace(/^.*[\\/]/, '')
    .replace(/\.[a-z0-9]{1,6}$/i, '')
    .trim()
}

// ============ AI 分析结果归一化 ============

function buildStatsFromParams(params = []) {
  const map = Object.fromEntries(params.map((p) => [p.key, p.value]))
  const stats = []
  if (map.fleetSize) stats.push({ value: map.fleetSize, label: '部署设备', desc: '', key: 'fleetSize' })
  if (map.dailyArea) stats.push({ value: map.dailyArea, label: '作业面积', desc: '按文档提取', key: 'dailyArea' })
  if (map.roadLength) stats.push({ value: map.roadLength, label: '覆盖里程', desc: '按现场测线复核', key: 'roadLength' })
  if (map.servicePeriod) stats.push({ value: map.servicePeriod, label: '服务期限', desc: '按合同约定', key: 'servicePeriod' })
  if (map.runsPerDay) stats.push({ value: map.runsPerDay, label: '每日趟数', desc: '按排班执行', key: 'runsPerDay' })
  if (map.hoursPerDay) stats.push({ value: map.hoursPerDay, label: '每日作业时长', desc: '错峰安排', key: 'hoursPerDay' })
  if (map.staffCount) stats.push({ value: map.staffCount, label: '现有人工', desc: '现状数据', key: 'staffCount' })
  if (map.budget) stats.push({ value: map.budget, label: '预算金额', desc: '来自需求文档', key: 'budget' })
  return stats
}

function normItemList(list, max, titleMax = 18, descMax = 90) {
  const out = []
  const seen = new Set()
  for (const raw of toList(list)) {
    let title = ''
    let desc = ''
    if (typeof raw === 'string') {
      desc = str(raw, descMax)
      title = str(desc.split(/[，,；;：:。]/)[0], titleMax)
    } else if (raw && typeof raw === 'object') {
      title = str(raw.title || raw.name, titleMax)
      desc = str(raw.desc || raw.description || raw.detail || raw.content, descMax)
    }
    if (!title && desc) title = str(desc.split(/[，,；;：:。]/)[0], titleMax)
    if (!title) continue
    if (!desc) desc = title
    const key = title.replace(/\s+/g, '')
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ title, desc })
    if (out.length >= max) break
  }
  return out
}

function normTextList(list, max, maxLen = 90) {
  const out = []
  const seen = new Set()
  for (const raw of toList(list)) {
    const s = str(typeof raw === 'string' ? raw : raw?.title || raw?.desc || raw?.name, maxLen)
    if (s.length < 3) continue
    const key = s.replace(/\s+/g, '')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(s)
    if (out.length >= max) break
  }
  return out
}

/**
 * 把模型返回的分析 JSON 归一化为系统内部结构；缺失字段用本地规则结果补齐
 */
export function normalizeAiAnalysis(raw = {}, base = {}, opts = {}) {
  const ai = raw && typeof raw === 'object' ? raw : {}
  const aiMeta = ai.meta && typeof ai.meta === 'object' ? ai.meta : {}
  const baseMeta = base.meta || {}
  const domain = DOMAINS.find((d) => d.id === aiMeta.domainId) || DOMAINS.find((d) => d.id === baseMeta.domainId) || DOMAINS[DOMAINS.length - 1]
  const preset = DOMAIN_PRESETS[domain.id] || DOMAIN_PRESETS.street

  let model = str(aiMeta.model, 20) || baseMeta.model || domain.model
  if (!/净界|智赛拉|巡检|智赛洁/.test(model)) model = domain.model

  const meta = {
    ...baseMeta,
    projectName: str(aiMeta.projectName, 48) || baseMeta.projectName || `${domain.solutionTitle}`,
    clientName: str(aiMeta.clientName, 30) || baseMeta.clientName || '',
    location: str(aiMeta.location, 30) || baseMeta.location || '',
    date: str(aiMeta.date, 24) || baseMeta.date || todayLabel(),
    model,
    domainId: domain.id,
    domainLabel: domain.label,
    fileName: baseMeta.fileName || '',
    docTitle: baseMeta.docTitle || '',
  }

  // 参数
  const params = []
  const usedKeys = new Set()
  for (const p of toList(ai.params)) {
    if (!p || typeof p !== 'object') continue
    const key = String(p.key || '').trim()
    if (!PARAM_KEYS[key] || usedKeys.has(key)) continue
    const value = str(p.value, 24)
    if (!value) continue
    usedKeys.add(key)
    params.push({ key, label: PARAM_KEYS[key], value, source: str(p.source, 60) || 'AI 从文档提取' })
  }
  const finalParams = params.length ? params : base.params || []

  const extras = []
  const extraSeen = new Set()
  for (const e of toList(ai.extras)) {
    if (!e || typeof e !== 'object') continue
    const label = str(e.label, 16)
    const value = str(e.value, 30)
    if (!label || !value || extraSeen.has(label)) continue
    extraSeen.add(label)
    extras.push({ key: `extra_${extras.length + 1}`, label, value, source: str(e.source, 48) || 'AI 从文档提取' })
    if (extras.length >= 10) break
  }
  const finalExtras = extras.length ? extras : base.extras || []

  // 需求要点
  const requirements = []
  const reqSeen = new Set()
  const bannedReq = new Set(
    [baseMeta.docTitle, baseMeta.projectName, aiMeta.projectName, baseMeta.clientName, aiMeta.clientName]
      .map((s) => str(s, 60))
      .filter(Boolean),
  )
  const cueRe = /必须|需|应|须|支持|具备|提供|确保|保证|满足|实现|覆盖|配置|考核|接入|培训|购买|响应|落实|建立|实行|完成|不少于|不低于|不超过|不得|禁止|严禁|要求/
  for (const r of toList(ai.requirements)) {
    if (!r || typeof r !== 'object') continue
    let title = str(r.title, 22)
    let desc = str(r.desc, 96)
    if (!title && desc) title = str(desc.split(/[，,；;：:。]/)[0], 22)
    if (!desc && title) desc = title
    if (!title) continue
    // 过滤把文档标题/项目名称误当成需求条目的情况
    if (bannedReq.has(title) || bannedReq.has(desc)) continue
    if (desc === title && !cueRe.test(title)) continue
    const key = title.replace(/\s+/g, '')
    if (reqSeen.has(key)) continue
    reqSeen.add(key)
    const tag = TAGS.includes(r.tag) && r.tag !== '综合要求' ? r.tag : TAGS.includes(r.tag) ? r.tag : classifyTag(desc || title)
    const priority = PRIORITIES.has(r.priority) ? r.priority : '中'
    requirements.push({ title, desc, tag, priority, ...(r.source ? { source: str(r.source, 60) } : {}) })
    if (requirements.length >= 16) break
  }
  const finalReqs = requirements.length ? requirements : base.requirements || []

  const painPoints = normItemList(ai.painPoints, 4, 16, 70)
  const goals = normItemList(ai.goals, 4, 16, 64)
  const background = normTextList(ai.background, 4, 90)
  const scope = normTextList(ai.scope, 6, 80)

  const points = normTextList(ai.points, 8, 18).map((p) => p.replace(/[。；;]$/, ''))

  const highlights = []
  for (const h of toList(ai.highlights)) {
    if (!h || typeof h !== 'object') continue
    const value = str(h.value, 14)
    const label = str(h.label, 14)
    if (!value || !label) continue
    if (highlights.some((x) => x.label === label)) continue
    highlights.push({ value, label })
    if (highlights.length >= 4) break
  }

  const stats = buildStatsFromParams(finalParams)

  return {
    ...base,
    aiAssisted: true,
    meta,
    domain,
    preset,
    stats,
    params: finalParams,
    extras: finalExtras,
    requirements: finalReqs,
    painPoints: painPoints.length ? painPoints : base.painPoints || [],
    goals: goals.length ? goals : base.goals || [],
    scope: scope.length ? scope : base.scope || [],
    background: background.length ? background : base.background || [],
    points: points.length ? points : base.points || [],
    highlights,
    coverage: {
      chars: opts.chars || base.coverage?.chars || 0,
      sections: base.coverage?.sections ?? (base.sections || []).length,
      requirements: finalReqs.length,
      params: finalParams.length + finalExtras.length,
      painPoints: (painPoints.length ? painPoints : base.painPoints || []).length,
      goals: (goals.length ? goals : base.goals || []).length,
    },
    warnings: [],
  }
}

// ============ AI 大纲校验与清洗 ============

function cleanItems(arr, { min = 2, max = 4, titleMax = 18, descMax = 60 } = {}) {
  const out = []
  for (const raw of toList(arr)) {
    let title = ''
    let desc = ''
    if (typeof raw === 'string') {
      title = str(raw, titleMax)
    } else if (raw && typeof raw === 'object') {
      title = str(raw.title || raw.name || raw.label || raw.value, titleMax)
      desc = str(raw.desc || raw.description || raw.detail || raw.content, descMax)
    }
    if (!title) continue
    out.push({ title, desc })
    if (out.length >= max) break
  }
  return out.length >= min ? out : []
}

function normSide(side) {
  const s = side && typeof side === 'object' ? side : {}
  const items = toList(s.items)
    .map((x) => str(typeof x === 'string' ? x : x?.title || x?.desc || x?.name, 26))
    .filter(Boolean)
    .slice(0, 4)
  if (items.length < 2) return null
  return { title: str(s.title, 16) || '对比项', items }
}

function splitTable(page, title, lead) {
  const headers = toList(page.headers).map((h) => str(h, 12)).filter(Boolean).slice(0, 6)
  if (headers.length < 2) return []
  const ncol = headers.length
  let rows = toList(page.rows)
    .map((r) => toList(r).slice(0, ncol).map((c) => str(c, 26)))
    .filter((r) => r.some((c) => c.length > 0))
  if (!rows.length) return []
  rows = rows.map((r) => {
    const row = r.slice()
    while (row.length < ncol) row.push('')
    return row
  })
  let weights = toList(page.colW).map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
  if (weights.length !== ncol) {
    weights = headers.map((h, i) => {
      if (i === 0) return 1.7
      if (/优先级|等级|序号|数量|台数|编号/.test(h)) return 0.7
      if (/策略|响应|说明|措施|内容|描述|指标|配置/.test(h)) return 2.6
      return 1.1
    })
  }
  const fontSize = Math.max(8.5, Math.min(Number(page.fontSize) || 9.5, 11.5))
  const cleanTitle = str(title, 24).replace(/（?\d+\s*\/\s*\d+）?$/, '').trim() || '需求响应'

  const chunks = []
  for (let i = 0; i < rows.length; i += 6) chunks.push(rows.slice(i, i + 6))
  return chunks.map((chunk, ci) => {
    const n = chunk.length
    return {
      layout: 'table',
      title: chunks.length > 1 ? `${cleanTitle}（${ci + 1}/${chunks.length}）` : cleanTitle,
      lead: ci === 0 ? lead : '',
      headers,
      rows: chunk,
      colW: weights,
      rowH: n <= 4 ? 0.46 : n === 5 ? 0.42 : 0.4,
      fontSize,
      note: ci === chunks.length - 1 ? str(page.note, 60) : '',
      // 口播稿只放在第一页，避免表格分页后每页重复
      ...(ci === 0 && page.speakerNotes ? { speakerNotes: str(page.speakerNotes, 400) } : {}),
    }
  })
}

/** 保留页面备注字段：note 用于页面脚注，speakerNotes 用于 PPT 演讲备注 */
function notesOf(p) {
  const out = {}
  if (p.note) out.note = str(p.note, 60)
  if (p.speakerNotes) out.speakerNotes = str(p.speakerNotes, 400)
  return out
}

export function sanitizeOutline(raw, opts = {}) {
  if (raw && raw.__validated) return raw
  const obj = typeof raw === 'string' ? parseJsonLoose(raw) : raw || {}
  const sections = []
  let totalPages = 0

  for (const sec of toList(obj.sections)) {
    if (!sec || typeof sec !== 'object') continue
    const secTitle = str(sec.title, 26)
    if (!secTitle) continue
    const pages = []
    for (const p of toList(sec.pages)) {
      if (!p || typeof p !== 'object') continue
      let layout = String(p.layout || '').trim()
      if (layout === 'imageRight') layout = 'imageText'
      if (!AI_LAYOUTS.has(layout)) continue
      const title = str(p.title, 24)
      const lead = str(p.lead, 48)
      if (!title) continue

      if (layout === 'bullets') {
        const items = cleanItems(p.items, { min: 2, max: 6, titleMax: 22, descMax: 72 })
        if (items.length) pages.push({ layout, title, lead, items, ...notesOf(p) })
      } else if (layout === 'cards') {
        const items = cleanItems(p.items, { min: 2, max: 4, titleMax: 16, descMax: 62 })
        if (items.length) pages.push({ layout, title, lead, items, ...notesOf(p) })
      } else if (layout === 'stats') {
        const items = toList(p.items)
          .map((it) => ({ value: str(it?.value, 14), label: str(it?.label, 16), desc: str(it?.desc, 44) }))
          .filter((it) => it.value && it.label)
          .slice(0, 4)
        if (items.length >= 2) pages.push({ layout, title, lead, items, ...notesOf(p) })
      } else if (layout === 'compare') {
        const left = normSide(p.left)
        const right = normSide(p.right)
        if (left && right) pages.push({ layout, title, lead, left, right, ...notesOf(p) })
      } else if (layout === 'timeline') {
        const steps = toList(p.steps)
          .map((s, i) => ({ no: pad2(i + 1), title: str(s?.title, 16), desc: str(s?.desc, 34) }))
          .filter((s) => s.title)
          .slice(0, 6)
        if (steps.length >= 3) pages.push({ layout, title, lead, steps, ...notesOf(p) })
      } else if (layout === 'table') {
        pages.push(...splitTable(p, title, lead))
      } else if (layout === 'map') {
        pages.push({ layout: 'map', title, lead, ...notesOf(p) })
      } else if (layout === 'gallery') {
        if (opts.hasImages) pages.push({ layout: 'gallery', title, lead, ...notesOf(p) })
      } else if (layout === 'imageText' || layout === 'imageLeft') {
        const items = cleanItems(p.items, { min: 2, max: 5, titleMax: 20, descMax: 58 })
        if (items.length) pages.push({ layout, title, lead, items, caption: str(p.caption, 18), ...notesOf(p) })
      }
      totalPages += 1
      if (totalPages >= 26) break
    }
    if (pages.length) sections.push({ title: secTitle, subtitle: str(sec.subtitle, 48), pages })
    if (sections.length >= 4) break
  }

  if (!sections.length) throw new Error('AI 返回的大纲没有可用页面，请重试或改用本地模板大纲')

  // 同一章节内基础标题相同的多页表格，统一页码为（1/n）…（n/n），避免 AI 自带页码错乱或漏标
  const tableGroups = new Map()
  for (const sec of sections) {
    for (const p of sec.pages) {
      if (p.layout !== 'table') continue
      const base = p.title.replace(/[（(]\s*\d+\s*\/\s*\d+\s*[）)]\s*$/, '').trim() || p.title
      const key = `${sec.title}||${base}`
      if (!tableGroups.has(key)) tableGroups.set(key, [])
      tableGroups.get(key).push({ page: p, base })
    }
  }
  for (const group of tableGroups.values()) {
    if (group.length < 2) continue
    group.forEach(({ page, base }, i) => {
      page.title = `${base}（${i + 1}/${group.length}）`
    })
  }

  // AI 未返回 speakerNotes 时，按页面结构生成规则口播稿，保证每页都有演讲备注
  for (const sec of sections) {
    for (const p of sec.pages) {
      if (p.speakerNotes) continue
      const note = buildSpeakerNotes(p, { projectName: str(obj.tagline, 24) })
      if (note) p.speakerNotes = note
    }
  }

  return { __validated: true, tagline: str(obj.tagline, 30), sections }
}

export function outlineStats(outline) {
  if (!outline || !outline.sections) return { sections: 0, bodyPages: 0 }
  return {
    sections: outline.sections.length,
    bodyPages: outline.sections.reduce((sum, s) => sum + s.pages.length, 0),
  }
}

// ============ 大纲 + 素材 -> PPT 模板 ============

function makeCover(analysis, outline, options = {}) {
  const meta = analysis.meta || {}
  const values = deriveValues(analysis)
  const preset = DOMAIN_PRESETS[meta.domainId] || DOMAIN_PRESETS.street
  const highlights = []
  const seen = new Set()
  for (const s of [...(analysis.highlights || []), ...(analysis.stats || []), ...(preset.highlights || [])]) {
    if (highlights.length >= 4) break
    if (!s || !s.value || !s.label || seen.has(s.label)) continue
    seen.add(s.label)
    highlights.push({ value: s.value, label: s.label })
  }
  const { projectName, clientName, location, model } = values
  const company = options.company || values.company
  const author = options.author || values.author
  const date = options.date || values.date
  const fallbackSub = [clientName, model ? `以 ${model} 为核心` : '需求理解与方案建议'].filter(Boolean).join(' · ')
  return {
    layout: 'cover',
    tag: `${meta.domainLabel || '售前方案'} · 整体解决方案`,
    title: projectName,
    subtitle: (outline && outline.tagline) || fallbackSub || location || '',
    highlights: highlights.slice(0, 4),
    meta: [company, author, date],
    bgImage: options.coverBg || '',
    bgColor: options.coverBgColor || '',
  }
}

function makeMapPage(p, mapOpt, mapPoints, routeNote, clientName) {
  return {
    layout: 'map',
    title: p?.title || '点位规划与作业路线',
    lead: p?.lead || mapOpt.title || `${clientName || '项目'}点位与路线示意`,
    image: mapOpt.dataUrl || '',
    caption: mapOpt.caption || `${clientName || '项目'} · 点位与作业路线示意图`,
    points: mapPoints,
    note: p?.note || routeNote,
    ...(p?.speakerNotes ? { speakerNotes: p.speakerNotes } : {}),
    routeNote,
  }
}

function makeGalleryPage(title, lead, group) {
  return {
    layout: 'gallery',
    title: title || '现场与产品展示',
    lead: lead || '',
    images: group.map((im) => ({
      dataUrl: im.dataUrl,
      caption: im.caption || stripExt(im.name),
    })),
  }
}

/**
 * 用 AI 大纲 + 当前分析结果 + 图片 + 地图，组装完整方案模板
 */
export function buildAiDeck(analysis = {}, options = {}, rawOutline) {
  const images = (options.images || []).filter((im) => im && im.dataUrl)
  const outline = sanitizeOutline(rawOutline, { hasImages: images.length > 0 })
  const meta = analysis.meta || {}
  const preset = DOMAIN_PRESETS[meta.domainId] || DOMAIN_PRESETS.street
  const values = {
    ...deriveValues(analysis),
    company: options.company || '广州赛特智能科技有限公司',
    author: options.author || '售前解决方案工程师',
    date: options.date || meta.date || todayLabel(),
  }
  const { company, author, date, projectName, clientName, location, model } = values
  const mapOpt = options.map || {}
  const mapPoints = (mapOpt.points || analysis.points || []).map((p, i) => (typeof p === 'string' ? { no: i + 1, name: p } : p))
  const routeNote = mapOpt.routeNote || `${clientName || '项目'}点位与路线为方案阶段示意，最终以现场踏勘与实测为准。`

  const pages = [makeCover(analysis, outline, options)]
  const body = []
  let sectionNo = 0
  let imgIdx = 0
  let mapAdded = false
  const secEnd = []

  // 选一个“总体方案”章节作为补齐地图/图片的落点
  let targetIdx = outline.sections.findIndex((sec) => sec.pages.some((p) => ['map', 'gallery', 'imageText', 'imageLeft'].includes(p.layout)))
  if (targetIdx < 0) targetIdx = outline.sections.findIndex((sec) => /总体|方案|设计|建设内容/.test(sec.title))
  if (targetIdx < 0) targetIdx = Math.min(1, outline.sections.length - 1)

  outline.sections.forEach((sec, si) => {
    sectionNo += 1
    body.push({ layout: 'section', no: pad2(sectionNo), title: sec.title, subtitle: sec.subtitle || '' })

    for (const p of sec.pages) {
      if (p.layout === 'map') {
        if (mapAdded) continue
        mapAdded = true
        body.push(makeMapPage(p, mapOpt, mapPoints, routeNote, clientName))
        continue
      }
      if (p.layout === 'gallery') {
        if (!images.length) continue
        const group = images.slice(imgIdx, imgIdx + 4)
        if (!group.length) continue
        imgIdx += group.length
        body.push({ ...makeGalleryPage(p.title, p.lead, group), ...(p.speakerNotes ? { speakerNotes: p.speakerNotes } : {}) })
        continue
      }
      if (p.layout === 'imageText' || p.layout === 'imageLeft') {
        const im = images[imgIdx]
        if (im) {
          imgIdx += 1
          body.push({
            layout: p.layout,
            title: p.title,
            lead: p.lead,
            items: p.items,
            image: im.dataUrl,
            caption: p.caption || im.caption || stripExt(im.name),
            ...(p.speakerNotes ? { speakerNotes: p.speakerNotes } : {}),
          })
        } else if (p.items && p.items.length >= 2) {
          // 没有可用图片时退化为纯文字要点页
          body.push({ layout: 'bullets', title: p.title, lead: p.lead, items: p.items, ...(p.speakerNotes ? { speakerNotes: p.speakerNotes } : {}) })
        }
        continue
      }
      body.push(p)
    }
    secEnd[si] = body.length
  })

  // 地图兜底：AI 未安排地图页时插入“总体方案”章节末尾
  const insertAt = secEnd[targetIdx] ?? body.length
  let extraShift = 0
  if (!mapAdded) {
    body.splice(insertAt, 0, makeMapPage(null, mapOpt, mapPoints, routeNote, clientName))
    extraShift += 1
    mapAdded = true
  }

  // 剩余图片兜底：保证所有上传图片都进入 PPT（每页最多 4 张）
  const leftovers = images.slice(imgIdx)
  if (leftovers.length) {
    const extra = []
    for (let i = 0; i < leftovers.length; i += 4) {
      const group = leftovers.slice(i, i + 4)
      extra.push(makeGalleryPage(leftovers.length > 4 || i > 0 ? `现场与产品展示（${Math.floor(i / 4) + 1}）` : '现场与产品展示', '项目现场、设备与相关案例资料', group))
    }
    body.splice(insertAt + extraShift, 0, ...extra)
    extraShift += extra.length
    imgIdx = images.length
  }

  // 公司实力页：AI 已写则沿用，否则自动补充
  const hasCompany = outline.sections.some((sec) => sec.pages.some((p) => /公司实力|企业实力|公司简介|企业简介|资质实力|公司介绍/.test(p.title || '')))
  if (!hasCompany) {
    body.push({
      layout: 'stats',
      title: '公司实力与服务保障',
      lead: '专注低速无人驾驶与医疗机器人，规模化落地验证',
      items: COMPANY_STATS,
    })
  }

  const chapters = body.filter((p) => p.layout === 'section').map((p, i) => ({ no: p.no || pad2(i + 1), title: p.title, desc: p.subtitle || '' }))
  pages.push({ layout: 'toc', title: '目录', lead: `${projectName} · 方案汇报大纲`, items: chapters })
  pages.push(...body)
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
    tagline: outline.tagline || '由需求文档与 AI 共同生成',
    badge: 'AI 生成',
    sourceLabel: `来源：${meta.fileName || '需求文档'} · AI 辅助`,
    generated: true,
    aiGenerated: true,
    theme: options.templateTheme || {},
    fields: [],
    pages,
    values,
    meta: {
      slideCount: pages.length,
      imageCount: imgIdx,
      hasMap: !!mapOpt.dataUrl,
      requirementCount: (analysis.requirements || []).length,
      aiGenerated: true,
    },
  }
}

// ============ 高层调用 ============

/** AI 深度分析需求文档；失败时抛错，由调用方回退到本地规则结果 */
export async function aiAnalyzeDocument(rawText, opts = {}) {
  const base = opts.base || analyzeDocument(rawText, { fileName: opts.fileName || '' })
  const messages = buildAnalysisMessages(rawText, { faithful: opts.faithful })
  const res = await aiChat({
    model: opts.model,
    messages,
    maxTokens: 5000,
    temperature: 0.2,
    json: true,
    timeoutMs: opts.timeoutMs || 100000,
    proxyBase: opts.proxyBase,
  })
  const raw = parseJsonLoose(res.content)
  const analysis = normalizeAiAnalysis(raw, base, { chars: String(rawText || '').length })
  return { analysis, usage: res.usage, model: res.model }
}

/** AI 生成逐页大纲（需结合分析结果与图片素材） */
export async function aiGenerateOutline(analysis, opts = {}) {
  const images = opts.images || []
  const messages = buildOutlineMessages(analysis, {
    images,
    hasMap: true,
    templateOutline: opts.templateOutline || [],
    blueprint: opts.blueprint || null,
    faithful: opts.faithful,
    targetPages: opts.targetPages,
    audience: opts.audience,
    tone: opts.tone,
  })
  // 知识库 RAG：默认开启（可在界面关闭）。自动用项目领域、项目名、作业范围与核心需求检索内部资料
  let kb = null
  if (opts.useKb !== false) {
    const scopeText = (analysis?.scope || []).slice(0, 3).map(s => (typeof s === 'string' ? s : s?.title || '')).join(' ')
    const reqText = (analysis?.requirements || []).slice(0, 4).map(r => r?.title || '').join(' ')
    const kbQuery = [analysis?.meta?.domainLabel, analysis?.meta?.projectName, scopeText, reqText].filter(Boolean).join(' ')
    kb = await fetchKbContext(kbQuery, { limit: 5, maxChars: 3600 }).catch(() => null)
  }
  if (kb?.contextText) {
    messages.push({ role: 'user', content: `请结合以下补充参考信息，继续严格按 JSON 格式输出大纲。\n${buildKbPromptBlock(kb)}` })
  }
  const res = await aiChat({
    model: opts.model,
    messages,
    maxTokens: 9000,
    temperature: 0.35,
    json: true,
    timeoutMs: opts.timeoutMs || 160000,
    proxyBase: opts.proxyBase,
  })
  const raw = parseJsonLoose(res.content)
  const outline = sanitizeOutline(raw, { hasImages: images.length > 0 })
  return { outline, usage: res.usage, model: res.model, kbSources: kb?.sources || [] }
}
