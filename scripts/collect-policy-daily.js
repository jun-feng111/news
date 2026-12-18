/**
 * 每日政策日报采集器（国内 + 国际）
 *
 * 输出：
 *   public/data/policy-daily.json            当日快照（前端运行时读取）
 *   public/data/policy-daily-history.json    最近 14 天历史快照（页面可切换日期）
 *
 * 国内源：
 *   1) 中国政府网「最新政策」JSON
 *   2) 中国政府网「政策解读」JSON
 *   3) 广东省人民政府「省政府文件」页（HTML 解析）
 *   4) 工信部科技司「文件发布」（调用 MIIT build/unit 列表接口）
 *   5) 工信部装备工业发展中心「政策文件」页（静态列表）
 *   6) 广东省工业和信息化厅「通知公告」页
 *   7) 惠州市人民政府「部门规范性文件」页（覆盖功能型无人车管理细则）
 *   8) 既有 AI 流程产出的 articles-lite.json 中的「政策」类文章
 *
 * 国际源：
 *   1) 欧盟委员会 · 数字战略 RSS
 *   2) 欧盟委员会 · 新闻发布 RSS
 *   3) 英国政府 · 新闻公告 Atom（robotics / artificial intelligence 关键词）
 *   4) 世界卫生组织 · 新闻 RSS
 *   5) 美国 FDA · 新闻发布 RSS
 *   6) 美国联邦公报 Federal Register API（robotics / AI / autonomous vehicles / medical devices）
 *
 * 字段说明：
 *   region      国内 / 国际
 *   area        全国 / 广东 / 欧盟 / 英国 / 美国 / 国际组织
 *   tags        多标签：医疗与医院 / 机器人与人工智能 / 环卫与低速无人车 / 广东地方 / 国家级
 *   relevance   重点相关（命中核心场景）/ 行业相关（命中领域但非核心场景）/ 宏观政策
 *   topics      命中的售前主题（用于解释“为什么相关”）
 *   keywords    命中的领域关键词
 *   note        按命中主题动态生成的售前提示
 */
import fs from 'node:fs'
import path from 'node:path'

const DATA_DIR = path.join(process.cwd(), 'public', 'data')
const OUTPUT_PATH = path.join(DATA_DIR, 'policy-daily.json')
const HISTORY_PATH = path.join(DATA_DIR, 'policy-daily-history.json')
const LITE_PATH = path.join(DATA_DIR, 'articles-lite.json')

const GOV_LATEST_JSON = 'https://www.gov.cn/zhengce/zuixin/ZUIXINZHENGCE.json'
const GOV_INTERPRET_JSON = 'https://www.gov.cn/zhengce/jiedu/ZCJD_QZ.json'
const GD_POLICY_PAGE = 'https://www.gd.gov.cn/zwgk/wjk/qbwj/index.html'
// 工信部科技司「文件发布」列表由接口动态渲染，直接调用其 build/unit 接口拿 HTML 片段
const MIIT_KJS_URL =
  'https://www.miit.gov.cn/api-gateway/jpaas-publish-server/front/page/build/unit?' +
  new URLSearchParams({
    parseType: 'buildstatic',
    webId: '8d828e408d90447786ddbe128d495e9e',
    tplSetId: '209741b2109044b5b7695700b2bec37e',
    pageType: 'column',
    tagId: '当前栏目_list',
    editType: 'null',
    pageId: '7df23bf39e2d42b793ebfcc3319015b7',
  }).toString()
const MIIT_KJS_PAGE = 'https://www.miit.gov.cn/jgsj/kjs/wjfb/index.html'
const MIIT_EIDC_PAGE = 'https://www.miit-eidc.org.cn/col/col1730/index.html'
const GDII_TZGG_PAGE = 'https://gdii.gd.gov.cn/zwgk/tzgg1011/index.html'
const HUIZHOU_PAGE = 'https://www.huizhou.gov.cn/zwgk/fggw/bmgfxwj/index.html'

// 部委 / 地方官方源更新频率低，窗口放宽到 150 天，保证「十五五」规划、强制国标这类文件不会漏
const OFFICIAL_WINDOW_DAYS = 150

const GROUPS = ['医疗与医院', '机器人与人工智能', '环卫与低速无人车', '广东地方', '国家级']
const DOMAIN_TAGS = ['医疗与医院', '机器人与人工智能', '环卫与低速无人车']

// 领域标签：可多标签命中
const TAG_RULES = [
  {
    name: '医疗与医院',
    re: /(医疗|卫生|医院|药房|药品|医药|疾控|护理|院感|健康|医保|医用|器械|临床|诊所|health|hospital|medical|medic|clinic|pharma|patient|nurse|fda|who|disease|nhs|mhra)/i,
  },
  {
    name: '机器人与人工智能',
    re: /(机器人|人工智能|智能装备|具身|算法|算力|大模型|数字化|数智|数字广东|数字经济|数据要素|智能体|robot|robotic|artificial intelligence|\bai\b|automation|machine learning|autonomous|digital)/i,
  },
  {
    name: '环卫与低速无人车',
    re: /(环卫|清扫|扫地|市容|城管|垃圾|低速|无人驾驶|自动驾驶|道路测试|车路云|智能网联|sanitation|street clean|street sweep|cleaning|waste|self-driving|driverless|autonomous vehicle|autonomous driving|low-speed|municipal|drone)/i,
  },
  {
    name: '广东地方',
    re: /(广东|广州|深圳|粤港澳|珠三角|南沙|前海|横琴)/,
  },
]

// 售前主题：用于相关性分级与动态提示
const TOPIC_RULES = [
  {
    label: '院内物流/配送',
    core: true,
    re: /(院内物流|医院物流|物流配送|药品配送|输液配送|标本|静配|耗材配送|物资流转|hospital logistics|medical logistics)/i,
    note: '对应院内物资 / 药品 / 标本配送场景，可用于医疗线方案引用。',
  },
  {
    label: '院感/消杀',
    core: true,
    re: /(院感|消杀|消毒|感染控制|感染防控|洁净|disinfect|steriliz)/i,
    note: '涉及院感与消杀要求，适合回应消毒效果与交叉感染问题。',
  },
  {
    label: '智慧医院/药房/手术室',
    core: true,
    re: /(智慧医院|智慧医疗|智慧服务|药房|手术室|静配中心|医院管理|smart hospital)/i,
    note: '涉及医院智慧化 / 药房 / 手术室管理，直接对应智赛拉场景。',
  },
  {
    label: '智能医疗装备/器械',
    core: true,
    re: /(医疗装备|医疗设备|医疗器械|首台.?套|创新医疗|medical device|medical equipment|medtech)/i,
    note: '涉及医疗装备与首台（套）政策，可支撑设备选型与采购依据。',
  },
  {
    label: '道路测试/自动驾驶',
    core: true,
    re: /(道路测试|自动驾驶|无人驾驶|智能网联|车路云|低速无人|无人车|autonomous vehicle|self-driving|road test|driverless)/i,
    note: '涉及自动驾驶 / 道路测试与智能网联，适合环卫线合规与牌照说明。',
  },
  {
    label: '环卫/城市管理',
    core: true,
    re: /(环卫|清扫|扫地|市容|城管|垃圾分类|城市管理|sanitation|street clean|waste management)/i,
    note: '涉及环卫作业与城市管理，对应智赛洁清扫场景。',
  },
  {
    label: '机器人产业',
    core: true,
    re: /(机器人|具身智能|人形机器人|robot|robotic)/i,
    note: '机器人产业政策，可作为行业趋势与公司定位背书。',
  },
  {
    label: '人工智能+',
    core: false,
    re: /(人工智能|大模型|生成式|\bai\b|artificial intelligence|machine learning)/i,
    note: '人工智能应用政策，用于高层汇报的趋势页与技术路线说明。',
  },
  {
    label: '数据安全/伦理合规',
    core: false,
    re: /(数据安全|个人信息|伦理|网络安全|算法备案|数据要素|隐私|privacy|data protection|data act|ethics|cybersecurity)/i,
    note: '数据安全与伦理合规要求，技术交流中主动准备合规与责任边界说明。',
  },
  {
    label: '标准/认证/法规',
    core: false,
    re: /(标准|认证|规范|iso|iec|standard|certification|regulation|directive|act\b)/i,
    note: '标准 / 法规进展，可用于标书资质与合规材料引用。',
  },
  {
    label: '政府采购/示范/补贴',
    core: false,
    re: /(政府采购|示范应用|试点|补贴|专项债|设备更新|首台套|以旧换新|procurement|subsid)/i,
    note: '涉及采购 / 试点 / 补贴导向，适合区域售前跟进与商机判断。',
  },
  {
    label: '数字健康/信息化',
    core: false,
    re: /(数字健康|健康信息化|医疗信息化|互联网医院|电子病历|digital health|ehealth|health data|health technology)/i,
    note: '数字健康与医院信息化方向，关注接口集成与数据安全要求。',
  },
]

// 国际条目必须先命中这些行业词，避免外交/人事/经济类噪声
const INTL_RELEVANT_RE =
  /(robot|robotic|artificial intelligence|\bai\b|autonomous|self-driving|driverless|medical device|digital health|health data|medtech|health technology|machine learning|assistive|smart hospital|automation|drone)/i

// 地方文件页条数多、噪声大，命中这些词的直接丢弃（与售前场景无关的民生/执法/财政类）
const LOCAL_NOISE_RE =
  /(胎儿|性别鉴定|举报奖励|租住|租赁住房|水利|文化广电|旅游体育|行政处罚|裁量|电动自行车|医疗保障局|医保局|公积金|体育赛事|人口|计划生育|粮食|林业|畜牧|消防|养老机构登记)/

const INTL_FEEDS = [
  { name: '欧盟委员会 · 数字战略', area: '欧盟', url: 'https://digital-strategy.ec.europa.eu/en/rss.xml' },
  { name: '欧盟委员会 · 新闻发布', area: '欧盟', url: 'https://ec.europa.eu/commission/presscorner/api/rss?language=en' },
  { name: '英国政府 · 机器人/AI 公告', area: '英国', url: 'https://www.gov.uk/search/news-and-communications.atom?keywords=robotics' },
  { name: '英国政府 · 人工智能公告', area: '英国', url: 'https://www.gov.uk/search/news-and-communications.atom?keywords=artificial+intelligence' },
  { name: '世界卫生组织 · 新闻', area: '国际组织', url: 'https://www.who.int/rss-feeds/news-english.xml' },
  { name: '美国 FDA · 新闻发布', area: '美国', url: 'https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/press-releases/rss.xml' },
]

const RELEVANCE_RANK = { 重点相关: 0, 行业相关: 1, 宏观政策: 2 }

// ---------- 基础工具 ----------

function cleanTitle(s = '') {
  return String(s).replace(/\s+/g, ' ').trim()
}

function cleanSummary(s = '') {
  return String(s).replace(/\s+/g, ' ').trim().slice(0, 220)
}

function hashId(str) {
  let h = 0
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0
  }
  return `policy-${Math.abs(h).toString(36)}`
}

function decodeXml(input = '') {
  let s = String(input).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  s = s.replace(/<[^>]+>/g, ' ')
  s = s
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
  return s.replace(/\s+/g, ' ').trim()
}

function normalizeDate(str) {
  if (!str) return ''
  const s = String(str).trim()
  const t = Date.parse(s)
  if (!Number.isNaN(t)) return new Date(t).toISOString().slice(0, 10)
  const m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : ''
}

function beijingDate(d = new Date()) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(d)
    .replaceAll('/', '-')
}

function withinDays(dateStr, days) {
  if (!dateStr) return false
  const t = Date.parse(dateStr)
  if (Number.isNaN(t)) return false
  return Date.now() - t <= days * 86400000 && t <= Date.now() + 86400000
}

async function fetchWithTimeout(url, { timeoutMs = 20000, accept = '*/*' } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 NewsHub/1.0 (policy-daily)',
        Accept: accept,
      },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.text()
  } finally {
    clearTimeout(timer)
  }
}

async function fetchJson(url, timeoutMs = 20000) {
  const text = await fetchWithTimeout(url, { timeoutMs, accept: 'application/json' })
  return JSON.parse(text)
}

// ---------- 分类 / 评分 ----------

function matchTags(text, { guangdong = false } = {}) {
  const tags = []
  const keywords = []
  for (const rule of TAG_RULES) {
    const m = text.match(rule.re)
    if (m) {
      tags.push(rule.name)
      const all = text.match(new RegExp(rule.re.source, `${rule.re.flags}g`)) || []
      all.slice(0, 2).forEach((w) => keywords.push(w.trim()))
    }
  }
  if (guangdong && !tags.includes('广东地方')) tags.push('广东地方')
  if (tags.length === 0) tags.push('国家级')
  return { tags: [...new Set(tags)], keywords: [...new Set(keywords)].filter(Boolean).slice(0, 6) }
}

function matchTopics(text) {
  return TOPIC_RULES.filter((t) => t.re.test(text))
}

function fallbackNote(tags) {
  const parts = []
  if (tags.includes('医疗与医院')) parts.push('卫生健康领域政策，可作行业背景；重点关注医院管理、信息化与医疗装备相关表述。')
  if (tags.includes('环卫与低速无人车')) parts.push('城市管理与环卫相关，关注作业标准、场景开放与采购安排。')
  if (tags.includes('机器人与人工智能')) parts.push('数字 / 智能技术政策，关注与机器人、AI 应用落地相关的条款。')
  if (tags.includes('广东地方')) parts.push('属地政策，适合广东区域售前跟进与商机判断。')
  return parts.length ? parts.join(' ') : '宏观政策，可作为方案政策背景储备。'
}

function makeItem({
  title,
  url,
  source,
  region,
  area,
  sourceType,
  published,
  summary = '',
  guangdong = false,
}) {
  const clean = cleanTitle(title)
  const text = `${clean} ${summary}`
  const { tags, keywords } = matchTags(text, { guangdong })
  const topics = matchTopics(text)
  const coreHits = topics.filter((t) => t.core).length
  const otherHits = topics.length - coreHits

  let relevance = '宏观政策'
  const hasDomainTag = tags.some((t) => DOMAIN_TAGS.includes(t))
  if (coreHits > 0) relevance = '重点相关'
  else if (hasDomainTag) relevance = '行业相关'

  const notes = topics.slice(0, 2).map((t) => t.note)
  const note = relevance === '宏观政策' ? '宏观政策，可作为方案政策背景储备。' : notes.length ? notes.join(' ') : fallbackNote(tags)

  return {
    id: hashId(url || clean),
    title: clean,
    url,
    source,
    region,
    area,
    sourceType,
    published: normalizeDate(published),
    tags,
    relevance,
    topics: topics.map((t) => t.label),
    keywords,
    note,
    summary: cleanSummary(summary),
  }
}

function dedupe(items) {
  const seenUrl = new Map()
  const seenTitle = new Map()
  const out = []
  for (const item of items) {
    const urlKey = (item.url || '').split('?')[0].replace(/\/+$/, '').toLowerCase()
    const titleKey = cleanTitle(item.title)
      .toLowerCase()
      .replace(/[\s，。、“”"'《》〈〉()（）:：\-—]/g, '')
    if (!urlKey && !titleKey) continue
    if (seenUrl.has(urlKey) || seenTitle.has(titleKey)) continue
    seenUrl.set(urlKey, true)
    seenTitle.set(titleKey, true)
    out.push(item)
  }
  return out
}

function sortItems(a, b) {
  const rankA = RELEVANCE_RANK[a.relevance] ?? 3
  const rankB = RELEVANCE_RANK[b.relevance] ?? 3
  if (rankA !== rankB) return rankA - rankB
  return String(b.published || '').localeCompare(String(a.published || ''))
}

// ---------- 国内源 ----------

// 工信部科技司列表接口：返回 { data: { html } }
function parseMiitUnitApi(raw) {
  let html = ''
  try {
    const json = typeof raw === 'string' ? JSON.parse(raw) : raw
    html = json?.data?.html || ''
  } catch {
    return []
  }
  const rows = []
  const re =
    /<a[^>]+href=["']([^"']+)["'][^>]*title=["']([^"']*)["'][^>]*>[\s\S]*?<\/a>\s*<span[^>]*>(\d{4}-\d{2}-\d{2})<\/span>/g
  let m
  while ((m = re.exec(html))) {
    const href = m[1]
    if (!href || /^(#|javascript:)/.test(href)) continue
    rows.push({
      url: href.startsWith('http') ? href : `https://www.miit.gov.cn${href}`,
      title: decodeXml(m[2]),
      published: m[3],
    })
  }
  return rows
}

// 工信部装备工业发展中心「政策文件」静态列表
function parseMiitEidc(html) {
  const rows = []
  const re =
    /<a href='([^']+)'[^>]*title='([^']*)'[^>]*>[\s\S]*?<\/a>\s*<span class="art_time">\[(\d{4}-\d{2}-\d{2})\]/g
  let m
  while ((m = re.exec(html))) {
    rows.push({ url: m[1], title: decodeXml(m[2]), published: m[3] })
  }
  return rows
}

// 广东省工信厅 通知公告列表
function parseGdiiList(html) {
  const rows = []
  const re =
    /<a href="(https?:\/\/gdii\.gd\.gov\.cn\/[^"]*\/content\/post_\d+\.html|https?:\/\/gdii\.gd\.gov\.cn\/hdjlpt\/[^"]+)"[^>]*title="([^"]*)"[^>]*>[\s\S]*?<\/a>\s*<span class="date">(\d{4}-\d{2}-\d{2})<\/span>/g
  let m
  while ((m = re.exec(html))) {
    rows.push({ url: m[1], title: decodeXml(m[2]), published: m[3] })
  }
  return rows
}

// 惠州市政府「部门规范性文件」列表
function parseHuizhouList(html) {
  const rows = []
  const blocks = html.match(/<ul class="ul_art_row">[\s\S]*?<\/ul>/g) || []
  for (const block of blocks) {
    const url = (block.match(/href="([^"]+)"/) || [])[1]
    const title = decodeXml((block.match(/title="([^"]*)"/) || [])[1] || '')
    const published = (block.match(/li_art_date">\s*([\d-]+)/) || [])[1] || ''
    if (url && title && published) rows.push({ url, title, published })
  }
  return rows
}

// 把官方列表统一转成条目，并按「政策日报」口径过滤：行业相关 + 时间窗口
function buildOfficialItems(rows, { source, area, sourceType, guangdong = false }) {
  return dedupe(
    rows
      .filter((r) => r.title && r.url && withinDays(normalizeDate(r.published), OFFICIAL_WINDOW_DAYS))
      .filter((r) => !LOCAL_NOISE_RE.test(r.title))
      .map((r) =>
        makeItem({
          title: r.title,
          url: r.url,
          source,
          region: '国内',
          area,
          sourceType,
          published: r.published,
          guangdong,
        }),
      )
      // 部委/地方官方源必须命中领域标签（医疗 / 机器人AI / 环卫低速无人车），或命中核心售前场景（如首台套、智能医疗装备）
      .filter(
        (a) => a.tags.some((t) => DOMAIN_TAGS.includes(t)) || a.topics.some((tp) => /首台|装备|物流|消杀|智慧医院|药房|道路测试|环卫/.test(tp)),
      ),
  )
}

function parseGovJson(raw, { source, sourceType }) {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item) => {
      const title = cleanTitle(item.TITLE || item.title)
      const url = item.URL || item.url
      const published = item.DOCRELPUBTIME || item.published || ''
      if (!title || !url) return null
      return makeItem({
        title,
        url,
        source,
        region: '国内',
        area: '全国',
        sourceType,
        published,
        summary: ` ${item.SUB_TITLE || ''}`,
      })
    })
    .filter(Boolean)
}

function isRelevantInterpretation(item) {
  if (!/(解读|规划|意见|方案|办法|条例|通知|政策|行动)/.test(item.title)) return false
  if (/(公安|检察|法院|外交|军事|信访|反腐|经济数据|国民经济|就业创业)/.test(item.title)) return false
  return item.tags.some((t) => DOMAIN_TAGS.includes(t)) || item.topics.length > 0
}

function parseGuangdongPage(html) {
  const blocks = html.match(/<li[\s>][\s\S]*?<\/li>/g) || []
  const rows = []
  for (const block of blocks) {
    const href = (block.match(/href="(https?:\/\/[^"]*gd\.gov\.cn[^"]*\/post_\d+\.html)"/) ||
      block.match(/href="(\/zwgk\/[^"]*\/post_\d+\.html)"/) || [])[1]
    const title = decodeXml((block.match(/<a[^>]*>([\s\S]*?)<\/a>/) || [])[1] || '')
    const date = (block.match(/class="date">\s*([\d-]+)/) || [])[1] || ''
    if (!href || !title || !date) continue
    rows.push({
      url: href.startsWith('http') ? href : `https://www.gd.gov.cn${href}`,
      title,
      published: date,
    })
  }
  return rows
}

function parseLiteArticles() {
  if (!fs.existsSync(LITE_PATH)) return []
  try {
    const list = JSON.parse(fs.readFileSync(LITE_PATH, 'utf8'))
    if (!Array.isArray(list)) return []
    return list
      .filter((a) => a.category === '政策' && withinDays(a.published, 10))
      .map((a) => {
        if (!a.url) return null
        return makeItem({
          title: a.title,
          url: a.url,
          source: a.source || '政策资讯',
          region: '国内',
          area: '全国',
          sourceType: '媒体/聚合',
          published: a.published,
          summary: `${a.summary || ''} ${(a.tags || []).join(' ')}`,
        })
      })
      .filter((a) => a && a.relevance !== '宏观政策')
  } catch (e) {
    console.warn(`  读取 articles-lite.json 失败，跳过：${e.message}`)
    return []
  }
}

// ---------- 国际源 ----------

function parseFeedItems(xml) {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/g) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/g) || []
  return blocks
    .map((block) => {
      const title = decodeXml((block.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1] || '')
      let link = ''
      const linkTag = block.match(/<link[^>]*>([\s\S]*?)<\/link>/)
      if (linkTag) {
        const candidate = decodeXml(linkTag[1])
        if (/^https?:\/\//i.test(candidate)) link = candidate
      }
      if (!link) {
        const attr = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/)
        if (attr) link = decodeXml(attr[1])
      }
      const dateRaw =
        (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/) ||
          block.match(/<(?:published|updated|dc:date)[^>]*>([\s\S]*?)<\/(?:published|updated|dc:date)>/) ||
          [])[1] || ''
      const descRaw =
        (block.match(/<description>([\s\S]*?)<\/description>/) ||
          block.match(/<(?:summary|content)[^>]*>([\s\S]*?)<\/(?:summary|content)>/) ||
          [])[1] || ''
      return {
        title,
        link,
        dateRaw: String(dateRaw).trim(),
        summary: decodeXml(descRaw).slice(0, 400),
      }
    })
    .filter((x) => x.title && x.link)
}

async function collectIntlFeeds() {
  const results = await Promise.allSettled(
    INTL_FEEDS.map(async (feed) => {
      const xml = await fetchWithTimeout(feed.url, {
        timeoutMs: 15000,
        accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
      })
      const rows = parseFeedItems(xml)
      const items = []
      for (const row of rows) {
        const published = normalizeDate(row.dateRaw)
        if (!published || !withinDays(published, 90)) continue
        const text = `${row.title} ${row.summary}`
        if (!INTL_RELEVANT_RE.test(text)) continue
        const item = makeItem({
          title: row.title,
          url: row.link,
          source: feed.name,
          region: '国际',
          area: feed.area,
          sourceType: '国际官方',
          published,
          summary: row.summary,
        })
        if (!item.tags.some((t) => DOMAIN_TAGS.includes(t)) && item.topics.length === 0) continue
        items.push(item)
      }
      return { feed, rows: rows.length, items }
    }),
  )

  const items = []
  const stats = []
  for (const r of results) {
    if (r.status === 'fulfilled') {
      items.push(...r.value.items)
      stats.push({ source: r.value.feed.name, area: r.value.feed.area, feedCount: r.value.rows, kept: r.value.items.length })
    } else {
      console.warn(`  国际源抓取失败，跳过：${r.reason?.message || r.reason}`)
    }
  }
  return { items, stats }
}

async function collectFederalRegister() {
  const gte = beijingDate(new Date(Date.now() - 90 * 86400000))
  const terms = ['robotics', 'artificial intelligence', 'autonomous vehicles', 'medical devices']
  const out = []
  for (const term of terms) {
    try {
      const url =
        `https://www.federalregister.gov/api/v1/documents.json?conditions%5Bterm%5D=${encodeURIComponent(term)}` +
        `&conditions%5Bpublication_date%5D%5Bgte%5D=${gte}&per_page=10&order=newest` +
        `&fields%5B%5D=title&fields%5B%5D=html_url&fields%5B%5D=publication_date&fields%5B%5D=abstract`
      const data = await fetchJson(url, 20000)
      for (const doc of data.results || []) {
        const summary = decodeXml(doc.abstract || '').slice(0, 400)
        // 标题必须直接命中行业词，过滤联邦公报里松散的语义匹配噪声
        if (!INTL_RELEVANT_RE.test(doc.title || '')) continue
        const item = makeItem({
          title: doc.title || '',
          url: doc.html_url,
          source: '美国联邦公报 · Federal Register',
          region: '国际',
          area: '美国',
          sourceType: '官方文件',
          published: doc.publication_date,
          summary,
        })
        if (!item.tags.some((t) => DOMAIN_TAGS.includes(t)) && item.topics.length === 0) continue
        out.push(item)
      }
    } catch (e) {
      console.warn(`  美国联邦公报（${term}）抓取失败，跳过：${e.message}`)
    }
  }
  return dedupe(out)
}

// ---------- 历史快照 ----------

function loadHistory() {
  try {
    if (!fs.existsSync(HISTORY_PATH)) return []
    const raw = JSON.parse(fs.readFileSync(HISTORY_PATH, 'utf8'))
    const list = Array.isArray(raw) ? raw : raw.days || []
    return list.filter((d) => d && d.date && Array.isArray(d.items))
  } catch {
    return []
  }
}

// ---------- 主流程 ----------

async function main() {
  console.log('开始生成每日政策日报（国内 + 国际）...')

  const domestic = []
  const activeSources = []

  // 1. 中国政府网 · 最新政策
  try {
    const raw = await fetchJson(GOV_LATEST_JSON)
    const items = parseGovJson(raw, { source: '中国政府网 · 最新政策', sourceType: '官方文件' })
      .filter((a) => withinDays(a.published, 30))
      .filter((a) => {
        if (a.relevance !== '宏观政策') return true
        if (!withinDays(a.published, 10)) return false
        if (/(表彰|任免|人事|创业|防洪|安全生产|事故|退役|文旅|农业|农村|体育|生态|自然保护|铁路|合格证|要素市场化|碰撞后安全)/.test(a.title)) return false
        return /(国务院|规划|条例|意见|方案|办法|通知|决定|部署|政策)/.test(a.title)
      })
    domestic.push(...items)
    activeSources.push({ name: '中国政府网 · 最新政策', url: GOV_LATEST_JSON, region: '国内' })
    console.log(`  中国政府网 · 最新政策：${items.length} 条（近 30 天）`)
  } catch (e) {
    console.warn(`  中国政府网最新政策抓取失败，跳过：${e.message}`)
  }

  // 2. 中国政府网 · 政策解读
  try {
    const raw = await fetchJson(GOV_INTERPRET_JSON, 30000)
    const items = parseGovJson(raw, { source: '中国政府网 · 政策解读', sourceType: '官方解读' })
      .filter((a) => withinDays(a.published, 30))
      .filter(isRelevantInterpretation)
    domestic.push(...items)
    activeSources.push({ name: '中国政府网 · 政策解读', url: GOV_INTERPRET_JSON, region: '国内' })
    console.log(`  中国政府网 · 政策解读：${items.length} 条（近 30 天，行业相关）`)
  } catch (e) {
    console.warn(`  中国政府网政策解读抓取失败，跳过：${e.message}`)
  }

  // 3. 广东省人民政府 · 省政府文件
  try {
    const html = await fetchWithTimeout(GD_POLICY_PAGE, { timeoutMs: 20000, accept: 'text/html' })
    const rows = parseGuangdongPage(html)
    const items = rows
      .filter((r) => withinDays(r.published, 30))
      .map((r) =>
        makeItem({
          title: r.title,
          url: r.url,
          source: '广东省人民政府 · 省政府文件',
          region: '国内',
          area: '广东',
          sourceType: '地方政府',
          published: r.published,
          guangdong: true,
        }),
      )
      .filter((a) => a.tags.some((t) => DOMAIN_TAGS.includes(t)) || a.topics.length > 0)
    domestic.push(...items)
    activeSources.push({ name: '广东省人民政府 · 省政府文件', url: GD_POLICY_PAGE, region: '国内' })
    console.log(`  广东省政府文件：${items.length} 条（近 30 天，行业相关）`)
  } catch (e) {
    console.warn(`  广东省政府文件抓取失败，跳过：${e.message}`)
  }

  // 4. 工信部科技司 · 文件发布
  try {
    const raw = await fetchWithTimeout(MIIT_KJS_URL, { timeoutMs: 20000, accept: 'application/json' })
    const rows = parseMiitUnitApi(raw)
    const items = buildOfficialItems(rows, {
      source: '工业和信息化部 · 科技司文件发布',
      area: '全国',
      sourceType: '官方文件',
    })
    domestic.push(...items)
    activeSources.push({ name: '工业和信息化部 · 科技司文件发布', url: MIIT_KJS_PAGE, region: '国内' })
    console.log(`  工信部科技司文件：列表 ${rows.length} 条，保留 ${items.length} 条（近 ${OFFICIAL_WINDOW_DAYS} 天，行业相关）`)
  } catch (e) {
    console.warn(`  工信部科技司抓取失败，跳过：${e.message}`)
  }

  // 5. 工信部装备工业发展中心 · 政策文件
  try {
    const html = await fetchWithTimeout(MIIT_EIDC_PAGE, { timeoutMs: 20000, accept: 'text/html' })
    const rows = parseMiitEidc(html)
    const items = buildOfficialItems(rows, {
      source: '工业和信息化部 · 装备工业发展中心政策文件',
      area: '全国',
      sourceType: '官方文件',
    })
    domestic.push(...items)
    activeSources.push({ name: '工业和信息化部 · 装备工业发展中心政策文件', url: MIIT_EIDC_PAGE, region: '国内' })
    console.log(`  工信部装备中心政策：列表 ${rows.length} 条，保留 ${items.length} 条（近 ${OFFICIAL_WINDOW_DAYS} 天，行业相关）`)
  } catch (e) {
    console.warn(`  工信部装备中心抓取失败，跳过：${e.message}`)
  }

  // 6. 广东省工业和信息化厅 · 通知公告
  try {
    const html = await fetchWithTimeout(GDII_TZGG_PAGE, { timeoutMs: 20000, accept: 'text/html' })
    const rows = parseGdiiList(html)
    const items = buildOfficialItems(rows, {
      source: '广东省工业和信息化厅 · 通知公告',
      area: '广东',
      sourceType: '地方政府',
      guangdong: true,
    })
    domestic.push(...items)
    activeSources.push({ name: '广东省工业和信息化厅 · 通知公告', url: GDII_TZGG_PAGE, region: '国内' })
    console.log(`  广东省工信厅通知公告：列表 ${rows.length} 条，保留 ${items.length} 条（近 ${OFFICIAL_WINDOW_DAYS} 天，行业相关）`)
  } catch (e) {
    console.warn(`  广东省工信厅抓取失败，跳过：${e.message}`)
  }

  // 7. 惠州市政府 · 部门规范性文件（含功能型无人车 / 低速无人车管理细则）
  try {
    const html = await fetchWithTimeout(HUIZHOU_PAGE, { timeoutMs: 20000, accept: 'text/html' })
    const rows = parseHuizhouList(html)
    const items = buildOfficialItems(rows, {
      source: '惠州市人民政府 · 部门规范性文件',
      area: '惠州',
      sourceType: '地方政府',
      guangdong: true,
    })
    domestic.push(...items)
    activeSources.push({ name: '惠州市人民政府 · 部门规范性文件', url: HUIZHOU_PAGE, region: '国内' })
    console.log(`  惠州市规范性文件：列表 ${rows.length} 条，保留 ${items.length} 条（近 ${OFFICIAL_WINDOW_DAYS} 天，行业相关）`)
  } catch (e) {
    console.warn(`  惠州市规范性文件抓取失败，跳过：${e.message}`)
  }

  // 8. 既有政策资讯（AI 流程）
  const liteItems = parseLiteArticles()
  domestic.push(...liteItems)
  console.log(`  既有政策资讯：${liteItems.length} 条（近 10 天）`)

  // 5. 国际源
  const { items: feedItems, stats: feedStats } = await collectIntlFeeds()
  const fedItems = await collectFederalRegister()
  const international = dedupe([...feedItems, ...fedItems])
  console.log(`  国际 RSS/Atom 源：${feedItems.length} 条；美国联邦公报：${fedItems.length} 条`)
  feedStats.forEach((s) => console.log(`    - ${s.source}：抓取 ${s.feedCount} 条，保留 ${s.kept} 条`))
  INTL_FEEDS.forEach((f) => {
    activeSources.push({ name: f.name, url: f.url, region: '国际' })
  })
  activeSources.push({
    name: '美国联邦公报 · Federal Register',
    url: 'https://www.federalregister.gov/api/v1/documents.json?conditions%5Bterm%5D=robotics',
    region: '国际',
  })

  // 6. 合并、去重、截断
  const domesticItems = dedupe(domestic).sort(sortItems).slice(0, 45)
  const internationalItems = dedupe(international).sort(sortItems).slice(0, 25)
  const items = [...domesticItems, ...internationalItems]

  const now = new Date()
  const date = beijingDate(now)
  const regionCounts = {
    国内: items.filter((i) => i.region === '国内').length,
    国际: items.filter((i) => i.region === '国际').length,
  }
  const tagCounts = Object.fromEntries(GROUPS.map((g) => [g, items.filter((i) => i.tags.includes(g)).length]))

  const payload = {
    date,
    generatedAt: now.toISOString(),
    total: items.length,
    regionCounts,
    groups: tagCounts,
    tagCounts,
    sources: activeSources,
    items,
  }

  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(payload, null, 2))

  // 7. 历史快照（保留最近 14 天）
  const snapshot = {
    date,
    generatedAt: payload.generatedAt,
    total: items.length,
    regionCounts,
    tagCounts,
    items,
  }
  const history = loadHistory()
    .filter((d) => d.date !== date)
    .concat(snapshot)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 14)
  fs.writeFileSync(HISTORY_PATH, JSON.stringify(history, null, 2))

  const gdCount = items.filter((i) => i.tags.includes('广东地方')).length
  console.log(
    `✓ 已写入：${items.length} 条（国内 ${regionCounts.国内} / 国际 ${regionCounts.国际}；广东 ${gdCount}；重点 ${items.filter((i) => i.relevance === '重点相关').length}）`,
  )
  console.log(`  标签计数：${GROUPS.map((g) => `${g}=${tagCounts[g]}`).join(' / ')}`)
  console.log(`✓ 历史快照：${history.length} 天 → ${HISTORY_PATH}`)
}

main().catch((e) => {
  console.error('政策日报生成失败：', e)
  process.exit(1)
})
