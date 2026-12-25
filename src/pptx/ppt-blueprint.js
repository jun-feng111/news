// 模板「写作思路」拆解引擎
// 不只是看配色/字体/版式，而是拆解模板如何组织论证、每页承担什么写作功能、
// 行文套路、重点权重与术语口径，产出可复用的写作蓝图，供新方案「按逻辑套写」。

import { aiChat, parseJsonLoose } from './ai.js'

const ROLE_RULES = [
  { role: 'toc', pattern: /^(目录|目录页|contents|agenda|汇报提纲|内容提纲)$/i },
  { role: 'closing', pattern: /感谢|谢谢|敬请|交流|答疑|Q\s*&\s*A|结束页/i, atEnd: true },
  { role: 'section', pattern: /^第[一二三四五六七八九十\d]+(章|部分|篇)|^0?\d[\s.、]/ },
  { role: 'plan', pattern: /实施|计划|进度|排期|阶段|里程碑|工期|交付节奏|推进步骤|时间轴/ },
  { role: 'service', pattern: /运维|保障|服务|售后|培训|巡检|应急响应|管理体系|质量控制/ },
  { role: 'compare', pattern: /对比| versus |vs\.?|传统|优劣|优势分析|为什么选择|差异化/i },
  { role: 'data', pattern: /参数|配置|清单|预算|报价|指标|明细|一览表|统计|测算|验收标准|响应矩阵|^\d+(?:\.\d+)?[+万％%]?$/ },
  { role: 'cases', pattern: /案例|业绩|实力|资质|公司简介|企业介绍|成功项目|落地|荣誉|知识产权/ },
  { role: 'pain', pattern: /痛点|问题|挑战|难点|现状分析|现状与|现存|不足|风险|困局/ },
  { role: 'goal', pattern: /目标|价值|效益|收益|期望|建设意义|必要性|预期效果/ },
  { role: 'overview', pattern: /总体|架构|顶层|规划|蓝图|设计思路|总体方案|系统组成|建设内容|方案总览/ },
  { role: 'product', pattern: /产品|设备|功能|能力|模块|技术|系统介绍|核心特点|亮点|作业模式|智能/ },
  { role: 'background', pattern: /背景|概况|概述|项目简介|政策|行业|需求理解|项目介绍|建设范围|服务范围/ },
]

const ROLE_LABELS = {
  cover: '封面', toc: '目录', section: '章节过渡', background: '背景与概况',
  pain: '痛点与问题', goal: '目标与价值', overview: '总体方案与架构',
  product: '产品与能力', compare: '对比论证', data: '参数与清单',
  plan: '实施计划', service: '运维与保障', cases: '案例与实力', closing: '结尾致谢',
  other: '主体内容',
}

const STOP_WORDS = new Set([
  '我们', '可以', '通过', '实现', '进行', '以及', '相关', '主要', '包括', '提供', '采用',
  '建设', '项目', '方案', '系统', '服务', '管理', '工作', '内容', '方面', '情况', '一个',
  '客户', '本次', '目前', '因此', '同时', '并且', '基于', '针对', '满足', '提升', '确保',
  '高效', '智能', '全面', '专业', '安全', '稳定', '可靠', '先进', '统一', '标准', '规范',
  '一体化', '全过程', '全方位', '智能化', '信息化', '数字化', '现代化', '解决方案',
  '第', '页', '目录', '汇报', '公司', '有限', '科技', '日期', '编号',
])

function cleanText(s = '') {
  return String(s || '')
    .replace(/^【[^】]+】/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function slideBody(slide = {}) {
  return cleanText((slide.paragraphs || []).map((p) => p?.text || '').join(' '))
}

/** 识别章节过渡页：短标题 + 一句话导语 + 无表格图表，通常位于一组正文页之前 */
function isSectionSlide(slide = {}, index = 0, total = 1) {
  if (total < 5 || index <= 0 || index >= total - 1) return false
  const title = cleanText(slide.title || '')
  const body = slideBody(slide)
  if (title.length < 3 || title.length > 22 || /^(目录|感谢|谢谢|结束)/.test(title)) return false
  if ((slide.tables || 0) > 0 || (slide.charts || 0) > 0 || (slide.images || 0) > 0) return false
  if (body.length < 8 || body.length > 90 || /清单|矩阵|一览表|预算|参数/.test(title)) return false
  return true
}

/** 判定模板某一页的写作角色（供拆解与克隆对齐共用） */
export function classifyPageRole(slide = {}, index = 0, total = 1) {
  const title = cleanText(slide.title || '')
  const body = slideBody(slide)
  const hay = `${title} ${body.slice(0, 160)}`
  const t = title.length ? title : body.slice(0, 24)
  if (index === 0) return 'cover'
  if (index === total - 1 && /感谢|谢谢|敬请|交流|答疑/i.test(hay)) return 'closing'
  if (/^(目录|目录页|contents|agenda|汇报提纲|内容提纲)$/i.test(t)) return 'toc'
  if (isSectionSlide(slide, index, total)) return 'section'
  if ((slide.tables || 0) > 0 || (slide.charts || 0) > 0) return 'data'
  // 指标页：标题是纯数字或数量短语，正文在讲关键指标/公司实力
  if (/^\d+(?:\.\d+)?\s*(?:[+﹪%㎡]|万㎡|万台|台|个|项|年|天|小时)?$/.test(title)) {
    return /公司实力|企业实力|案例|资质/.test(body.slice(0, 120)) ? 'cases' : 'data'
  }
  for (const r of ROLE_RULES) {
    if (r.at && !r.at.includes(index)) continue
    if (r.atEnd && index < total - 2) continue
    if (r.pattern.test(t)) return r.role
  }
  if (/^\d+(\.\d+)?\s*(万|亿|%|台|个|㎡|公里|km|天|年)/.test(body)) return 'data'
  for (const r of ROLE_RULES) {
    if (r.at && !r.at.includes(index)) continue
    if (r.atEnd) continue
    if (r.pattern.test(hay)) return r.role
  }
  return 'other'
}

/** 识别该页的行文套路 */
function detectWritingPattern(slide = {}, role = 'other') {
  const title = cleanText(slide.title || '')
  const body = slideBody(slide)
  if (role === 'cover' || role === 'closing' || role === 'section' || role === 'toc') return '点题式：一句定位，不展开论证'
  if ((slide.tables || 0) > 0) return '清单枚举：用表格逐条列明条目与口径'
  if ((slide.charts || 0) > 0) return '数据驱动：用图表量化呈现对比或趋势'
  if (/对比|VS|versus|优劣|差异化/i.test(title) || /\bVS\.?\b|versus/i.test(body.slice(0, 120))) return '对比论证：先立参照，再逐项凸显差异'
  if (/^\s*(\d+[.、)]|[一二三四五六][、.])/m.test(body) || (slide.paragraphs || []).filter((p) => p?.level > 0).length >= 3) {
    return '分条支撑：先给结论，再按并列要点展开'
  }
  if (/步骤|阶段|第一|第二|随后|最后|周期|工期|周|月/.test(body)) return '阶段递进：按时间或流程顺序推进'
  if (/问题|痛点|难|不足|风险/.test(title)) return '问题—对策：先陈述现状症结，再引出应对'
  if (/\d/.test(body)) return '指标先行：以量化数字建立说服力'
  if ((slide.images || 0) > 0) return '图文解说：配图定位场景，文字提炼要点'
  return '观点陈述：标题给判断，正文做简要解释'
}

function longestCommonSubstr(a = '', b = '') {
  let best = 0
  for (let i = 0; i < a.length; i += 1) {
    for (let j = 0; j < b.length; j += 1) {
      let k = 0
      while (i + k < a.length && j + k < b.length && a[i + k] === b[j + k]) k += 1
      if (k > best) best = k
    }
  }
  return best
}

/** 抽取高频业务术语，作为套写时的用词口径（去掉公司名与滑动窗口碎片） */
function extractVocabulary(slides = [], excludePhrases = []) {
  const freq = new Map()
  const excludes = excludePhrases.filter((x) => x && x.length >= 3)
  for (const s of slides) {
    // 去掉公司全称、页眉公司名与反复出现的章节导航，避免切成滑动窗口碎片
    let src = `${cleanText(s.title || '')} ${slideBody(s).slice(0, 400)}`
      .replace(/[\u4e00-\u9fa5A-Za-z]{0,12}(?:有限公司|股份有限公司|集团)/g, ' ')
    for (const ex of excludes) src = src.split(ex).join(' ')
    const chunks = src.match(/[\u4e00-\u9fa5]{2,10}/g) || []
    const seen = new Set()
    for (const c of chunks) {
      for (let n = 2; n <= Math.min(6, c.length); n += 1) {
        for (let i = 0; i + n <= c.length; i += 1) {
          const w = c.slice(i, i + n)
          if (STOP_WORDS.has(w) || seen.has(w)) continue
          seen.add(w)
          freq.set(w, (freq.get(w) || 0) + 1)
        }
      }
    }
  }
  const candidates = [...freq.entries()]
    .filter(([w, n]) => n >= 2 && w.length >= 3 && !/有限公司|科技有限/.test(w))
    .sort((a, b) => (b[1] * (1 + b[0].length * 0.12)) - (a[1] * (1 + a[0].length * 0.12)))
  const picked = []
  for (const [w] of candidates) {
    // 剔除互为子串，或高度重叠的滑窗碎片
    if (picked.some((p) => {
      if (p.includes(w) || w.includes(p)) return true
      const lcs = longestCommonSubstr(p, w)
      return lcs >= Math.min(p.length, w.length) - 1 && Math.abs(p.length - w.length) <= 2
    })) continue
    picked.push(w)
    if (picked.length >= 14) break
  }
  return picked
}

/** 抽取模板重点：高频量化表述 + 反复出现的主题 */
function extractPriorities(slides = []) {
  const out = []
  const nums = new Map()
  for (const s of slides) {
    const hay = `${cleanText(s.title || '')} ${slideBody(s).slice(0, 300)}`
    for (const m of hay.matchAll(/[^\s，。；、]{0,10}\d+(?:\.\d+)?\s*(?:万㎡|㎡|公里|km|台|个|项|年|月|天|小时|%|倍|余人|套)[^\s，。；、]{0,8}/g)) {
      const v = m[0].trim()
      if (v.length <= 30) nums.set(v, (nums.get(v) || 0) + 1)
    }
  }
  for (const [v] of [...nums.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) out.push(v)
  const roleCount = {}
  for (const s of slides) {
    const r = classifyPageRole(s, s.no - 1, slides.length)
    if (['cover', 'toc', 'section', 'closing', 'other'].includes(r)) continue
    roleCount[r] = (roleCount[r] || 0) + 1
  }
  for (const [r, n] of Object.entries(roleCount).sort((a, b) => b[1] - a[1]).slice(0, 4)) {
    if (n >= 2 && ROLE_LABELS[r]) out.push(`「${ROLE_LABELS[r]}」占 ${n} 页，是模板重点展开的板块`)
  }
  return out.slice(0, 8)
}

/** 本地规则拆解：无需 AI 也能得到可用的写作逻辑 */
export function localBlueprint(parsed = {}, fileName = '') {
  const slides = (parsed.slides || []).map((s, i) => ({ ...s, no: s.no || i + 1 }))
  const total = slides.length
  const pageRoles = slides.map((s, i) => {
    const role = classifyPageRole(s, i, total)
    return {
      no: s.no || i + 1,
      title: cleanText(s.title || '').slice(0, 40),
      role,
      roleLabel: ROLE_LABELS[role] || ROLE_LABELS.other,
      pattern: detectWritingPattern(s, role),
      keyPoints: (s.paragraphs || []).map((p) => cleanText(p.text)).filter((x) => x.length >= 4).slice(0, 3),
      evidence: [s.tables ? `${s.tables} 张表格` : '', s.charts ? `${s.charts} 个图表` : '', s.images ? `${s.images} 张图片` : '', s.notes ? '含演讲备注' : ''].filter(Boolean),
    }
  })

  // 章节识别：以章节过渡页为界；每页再按正文导航文字归入所属章节
  const sectionTitles = pageRoles.filter((p) => p.role === 'section').map((p) => p.title)
  let currentChapter = ''
  const bodyPages = pageRoles.filter((p) => !['cover', 'toc', 'closing'].includes(p.role))
  for (const p of bodyPages) {
    if (p.role === 'section') {
      currentChapter = p.title
      p.chapter = p.title
      continue
    }
    const nav = (p.keyPoints || []).find((k) => sectionTitles.some((t) => t && k.includes(t)))
    if (nav) currentChapter = sectionTitles.find((t) => t && nav.includes(t)) || currentChapter
    p.chapter = currentChapter || '开篇导入'
  }

  const chapters = []
  for (const p of bodyPages) {
    if (p.role === 'section') {
      const intro = (p.keyPoints || []).find((k) => k.length >= 10 && k.length <= 60 && !/有限公司/.test(k)) || ''
      chapters.push({ title: p.title || `第${chapters.length + 1}章`, purpose: intro, pages: [] })
      continue
    }
    if (!chapters.length) chapters.push({ title: '开篇导入', purpose: '', pages: [] })
    chapters[chapters.length - 1].pages.push({ no: p.no, role: p.role, title: p.title })
  }
  for (const c of chapters) {
    if (!c.purpose) {
      const labels = [...new Set(c.pages.map((p) => ROLE_LABELS[p.role] || ROLE_LABELS.other))]
      c.purpose = labels.length ? `依次展开${labels.join('、')}，完成本章论证` : '围绕本章主题展开'
    }
  }

  // 论证推进链：优先按「章名（章内论证动作）」表达，避免角色来回震荡
  const dedup = (arr) => arr.filter((v, i) => i === 0 || v !== arr[i - 1])
  const logicChain = chapters.length
    ? chapters.map((c) => {
        const acts = dedup(c.pages.map((p) => ROLE_LABELS[p.role] || ROLE_LABELS.other))
        return acts.length ? `${c.title}：${acts.join(' → ')}` : c.title
      })
    : dedup(bodyPages.map((p) => ROLE_LABELS[p.role] || ROLE_LABELS.other))

  const vocabulary = extractVocabulary(slides, [...sectionTitles, ...chapters.map((c) => c.title)])
  const priorities = extractPriorities(slides)
  const contentRoles = dedup(bodyPages.filter((p) => p.role !== 'section').map((p) => ROLE_LABELS[p.role] || ROLE_LABELS.other))
  const narrative = logicChain.length
    ? `按「${chapters.length ? chapters.map((c) => c.title).join(' → ') : logicChain.join(' → ')}」分章推进，每章依「${contentRoles.slice(0, 5).join(' → ') || '背景 → 方案 → 保障'}」组织论证`
    : '按封面 → 需求背景 → 方案展开 → 实施保障 → 结尾的汇报顺序推进'
  const toneStyle = slides.some((s) => s.notes) || /【备注】|演讲/.test(parsed.text || '')
    ? '正式汇报口吻，正文凝练、备注补充讲解口径，偏好结论先行的书面表达'
    : '正式书面汇报口吻，标题概括判断，正文分条列证'

  const writingRules = [
    `保持「${chapters.length ? chapters.map((c) => c.title).join(' → ') : logicChain.slice(0, 6).join(' → ') || '背景 → 方案 → 保障'}」的章节推进与各章论证顺序，不要打乱模板逻辑`,
    '每页先给清晰结论或定位，再展开要点，避免堆砌无序描述',
    priorities.length ? `突出模板反复强调的重点：${priorities.slice(0, 3).join('；')}` : '重点围绕客户关心的问题、方案能力与落地保障展开',
    vocabulary.length ? `沿用模板业务口径与术语：${vocabulary.slice(0, 8).join('、')}` : '沿用行业规范术语，保持表达一致',
  ]

  return {
    version: 1,
    fileName,
    slideCount: total,
    source: 'local',
    narrative,
    logicChain,
    chapters,
    pageRoles,
    priorities,
    vocabulary,
    toneStyle,
    writingRules,
    roleSequence: pageRoles.filter((p) => !['cover', 'toc', 'section', 'closing'].includes(p.role)).map((p) => p.role),
    outlineGuide: '',
  }
}

/** 组装 AI 拆解提示词：让模型读模板内容并抽象出写作方法 */
export function buildBlueprintMessages(parsed = {}, fileName = '') {
  const slides = (parsed.slides || []).slice(0, 60)
  const digest = slides.map((s) => {
    const lines = [`第 ${s.no} 页｜标题：${cleanText(s.title || '（无标题）').slice(0, 60)}`]
    const ps = (s.paragraphs || []).map((p) => cleanText(p.text)).filter((x) => x.length >= 3).slice(0, 8)
    if (ps.length) lines.push(`正文：${ps.join('；').slice(0, 420)}`)
    if (s.tables) lines.push(`含 ${s.tables} 张表格`)
    if (s.charts) lines.push(`含 ${s.charts} 个图表`)
    if (s.notes) lines.push(`备注口径：${cleanText(s.notes).slice(0, 180)}`)
    return lines.join('\n')
  }).join('\n\n').slice(0, 18000)

  const system = `你是资深售前方案架构师与 PPT 写作方法论专家。你的任务不是评价配色排版，而是拆解一份已有 PPT 的「内容逻辑与行文思路」，让另一份全新项目方案能够按同样的论证逻辑、章节节奏、每页写作功能与表达口径来套写。
只输出一个合法 JSON 对象，不要输出 Markdown 代码块、解释或注释。所有结论必须来自模板原文，不要臆造。`

  const user = `请拆解以下 PPT 模板（${fileName || '未命名'}，共 ${parsed.slides?.length || 0} 页）的写作逻辑，输出 JSON：
{
  "narrative": "一句话概括整份 PPT 的叙事主线与说服路径（不超过70字）",
  "logicChain": ["按顺序列出 4-8 个论证环节，如 背景与政策驱动 → 现状痛点 → 建设目标 → 总体架构 → 分项能力 → 实施计划 → 服务保障"],
  "chapterPlans": [{"title":"章节名或阶段名","purpose":"这一章要说服听众什么（不超过40字）","pageRoles":["该章内每页的写作功能"]}],
  "pageWriting": [{"no":1,"role":"封面|目录|章节过渡|背景与概况|痛点与问题|目标与价值|总体方案与架构|产品与能力|对比论证|参数与清单|实施计划|运维与保障|案例与实力|结尾致谢|主体内容","writingLogic":"这一页是怎么把观点讲清楚的（不超过45字）","focus":"这页最想让听众记住的重点（不超过35字）","expression":"行文方式与证据类型，如 先结论后分条/表格列证/数据对比"}],
  "priorities": ["模板反复强调的 3-6 个重点或核心卖点"],
  "toneStyle": "语气、句式、用词与信息密度特征（不超过60字）",
  "writingRules": ["3-5 条可直接指导套写的规则，例如 每页标题先给判断、先讲痛点再给对策、关键参数必须列表对照"]
}
拆解要点：
1. 重点看「为什么这样排页」「每页承担什么论证任务」「前后怎么过渡」「靠什么证据说服人」，不要写配色、字体、版式。
2. pageWriting 必须与输入页序一一对应，no 从 1 开始，不要缺页。
3. 若模板含演讲备注，备注里的讲解口径要纳入该页 writingLogic。
4. 不要照抄模板里的旧项目名、旧客户名作为规则，要抽象成可复用的写作方法。
<模板逐页内容>
${digest}
</模板逐页内容>`
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}

const VALID_ROLES = new Set(Object.keys(ROLE_LABELS))

/** 将 AI 结果与本地拆解融合，保证页数对齐、字段完整 */
export function normalizeBlueprint(raw = {}, local = {}) {
  const localPages = local.pageRoles || []
  const aiPages = Array.isArray(raw.pageWriting) ? raw.pageWriting : []
  const pageRoles = localPages.map((lp, i) => {
    const ap = aiPages[i] || {}
    const role = VALID_ROLES.has(ap.role) ? ap.role : lp.role
    return {
      ...lp,
      role,
      roleLabel: ROLE_LABELS[role] || ROLE_LABELS.other,
      writingLogic: cleanText(ap.writingLogic || '').slice(0, 120) || lp.pattern,
      focus: cleanText(ap.focus || '').slice(0, 90),
      expression: cleanText(ap.expression || '').slice(0, 90) || lp.pattern,
    }
  })
  const strList = (v, max = 8, len = 90) =>
    (Array.isArray(v) ? v : []).map((x) => cleanText(typeof x === 'string' ? x : x?.title || x?.purpose || '').slice(0, len)).filter(Boolean).slice(0, max)
  const logicChain = strList(raw.logicChain, 10, 40)
  const chapters = (Array.isArray(raw.chapterPlans) ? raw.chapterPlans : []).slice(0, 8).map((c) => ({
    title: cleanText(c?.title || '').slice(0, 40),
    purpose: cleanText(c?.purpose || '').slice(0, 90),
    pages: strList(c?.pageRoles, 12, 40),
  })).filter((c) => c.title)

  return {
    ...local,
    source: 'ai',
    narrative: cleanText(raw.narrative || '').slice(0, 160) || local.narrative,
    logicChain: logicChain.length ? logicChain : local.logicChain,
    chapters: chapters.length ? chapters : local.chapters,
    pageRoles,
    priorities: strList(raw.priorities, 8, 90).length ? strList(raw.priorities, 8, 90) : local.priorities,
    toneStyle: cleanText(raw.toneStyle || '').slice(0, 160) || local.toneStyle,
    writingRules: strList(raw.writingRules, 6, 140).length ? strList(raw.writingRules, 6, 140) : local.writingRules,
    roleSequence: pageRoles.filter((p) => !['cover', 'toc', 'section', 'closing'].includes(p.role)).map((p) => p.role),
    outlineGuide: '',
  }
}

/** 生成注入提示词的紧凑「写作思路」文本 */
export function blueprintToGuide(bp = {}) {
  if (!bp || !bp.pageRoles?.length) return ''
  const lines = []
  lines.push(`【模板叙事主线】${bp.narrative || ''}`)
  if (bp.logicChain?.length) lines.push(`【论证推进链】${bp.logicChain.join(' → ')}`)
  if (bp.chapters?.length) {
    lines.push('【章节逻辑】')
    for (const c of bp.chapters.slice(0, 6)) lines.push(`- ${c.title}：${c.purpose || '围绕本章主题展开'}`)
  }
  const roles = (bp.pageRoles || []).filter((p) => !['cover', 'toc', 'section', 'closing'].includes(p.role))
  if (roles.length) {
    lines.push('【逐页写作功能（新方案必须按此角色顺序一一对应套写）】')
    for (const p of roles.slice(0, 24)) {
      const desc = [p.roleLabel, p.writingLogic || p.pattern, p.focus ? `重点：${p.focus}` : ''].filter(Boolean).join('｜')
      lines.push(`${p.no}. ${desc}`)
    }
  }
  if (bp.priorities?.length) lines.push(`【模板重点权重】${bp.priorities.join('；')}`)
  if (bp.toneStyle) lines.push(`【行文语气】${bp.toneStyle}`)
  if (bp.vocabulary?.length) lines.push(`【业务口径】${bp.vocabulary.slice(0, 12).join('、')}`)
  if (bp.writingRules?.length) {
    lines.push('【套写规则】')
    for (const r of bp.writingRules.slice(0, 6)) lines.push(`- ${r}`)
  }
  return lines.join('\n')
}

/** 一键拆解：AI 可用时深度拆解，失败自动回退本地规则 */
export async function decomposeTemplateBlueprint(parsed, opts = {}) {
  const local = localBlueprint(parsed, opts.fileName || parsed?.name || '')
  if (opts.useAi === false || (parsed.slides?.length || 0) < 2) {
    return { ...local, outlineGuide: blueprintToGuide(local) }
  }
  try {
    const messages = buildBlueprintMessages(parsed, opts.fileName || parsed?.name || '')
    const res = await aiChat({
      model: opts.model,
      messages,
      maxTokens: 5000,
      temperature: 0.2,
      json: true,
      timeoutMs: opts.timeoutMs || 120000,
      proxyBase: opts.proxyBase,
    })
    const bp = normalizeBlueprint(parseJsonLoose(res.content), local)
    return { ...bp, outlineGuide: blueprintToGuide(bp) }
  } catch (e) {
    return { ...local, outlineGuide: blueprintToGuide(local), fallbackReason: e?.message || String(e) }
  }
}

export { ROLE_LABELS }
