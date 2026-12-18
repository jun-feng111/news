/**
 * 每日政策日报采集器
 *
 * 输出：public/data/policy-daily.json
 * 数据源：
 *   1) 中国政府网「最新政策」JSON（官方、稳定，已验证可访问）
 *   2) 既有 AI 流程产出的 articles-lite.json 中的「政策」类文章（Bing/部委目录发现层）
 *
 * 说明：本脚本不改写主资讯流，只生成独立的政策日报数据。
 */
import fs from 'node:fs'
import path from 'node:path'

const DATA_DIR = path.join(process.cwd(), 'public', 'data')
const OUTPUT_PATH = path.join(DATA_DIR, 'policy-daily.json')
const LITE_PATH = path.join(DATA_DIR, 'articles-lite.json')
const GOV_LATEST_JSON = 'https://www.gov.cn/zhengce/zuixin/ZUIXINZHENGCE.json'
const GOV_INTERPRET_JSON = 'https://www.gov.cn/zhengce/jiedu/ZCJD_QZ.json'

const GROUPS = ['医疗与医院', '机器人与人工智能', '环卫与低速无人车', '广东地方', '国家级']

const GROUP_RULES = [
  { name: '广东地方', re: /(广东|广州|深圳|粤港澳|珠三角|南沙|前海)/ },
  { name: '医疗与医院', re: /(医疗|卫生|医院|药|疾控|护理|院感|健康|医保|医用)/ },
  { name: '环卫与低速无人车', re: /(环卫|清扫|扫地|市容|低速|无人驾驶|自动驾驶|道路测试|车路云)/ },
  { name: '机器人与人工智能', re: /(机器人|人工智能|智能装备|具身|算法|算力|大模型|数据要素|数字化)/ },
]

const GROUP_NOTE = {
  '医疗与医院': '关注院内物流、药房/手术室智能管理、智能医疗装备与数据安全的表述，可用于医疗线技术交流。',
  '环卫与低速无人车': '关注道路测试、场景开放、城市智能设施与环卫作业要求，可用于环卫线选型与合规说明。',
  '机器人与人工智能': '关注应用场景清单、标准体系、安全治理与产业支持，适合放进客户高层汇报的趋势页。',
  '广东地方': '关注属地补贴、试点示范、场景开放与采购导向，适合区域售前跟进。',
  '国家级': '关注智能装备、场景应用、政府采购与安全合规相关条款，作为方案政策依据储备。',
}

function classify(text) {
  for (const rule of GROUP_RULES) {
    if (rule.re.test(text)) return rule.name
  }
  return '国家级'
}

function cleanTitle(s = '') {
  return String(s).replace(/\s+/g, ' ').trim()
}

function hashId(str) {
  let h = 0
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0
  }
  return `policy-${Math.abs(h).toString(36)}`
}

async function fetchJson(url, timeoutMs = 20000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 NewsHub/1.0 (policy-daily)', Accept: 'application/json' },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

function beijingDate(d = new Date()) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d).replaceAll('/', '-')
}

function withinDays(dateStr, days) {
  if (!dateStr) return false
  const t = Date.parse(dateStr)
  if (Number.isNaN(t)) return false
  return Date.now() - t <= days * 86400000 && t <= Date.now() + 86400000
}

function parseGovJson(raw, sourceName) {
  if (!Array.isArray(raw)) return []
  return raw.map((item) => {
    const title = cleanTitle(item.TITLE || item.title)
    const url = item.URL || item.url
    const published = item.DOCRELPUBTIME || item.published || ''
    if (!title || !url) return null
    const text = `${title} ${item.SUB_TITLE || ''}`
    const group = classify(text)
    return {
      id: hashId(url),
      title,
      url,
      source: sourceName,
      published,
      group,
      note: GROUP_NOTE[group],
      relevance: group === '国家级' ? '宏观政策' : '行业相关',
    }
  }).filter(Boolean)
}

// 解读文章数量大，只保留与行业/智能装备相关的政策解读，过滤纯经济、外交、人事类评论
function isRelevantInterpretation(item) {
  if (!(/(解读|规划|意见|方案|办法|条例|通知|政策|行动)/.test(item.title))) return false
  if (/(公安|检察|法院|外交|军事|信访|反腐|经济数据|国民经济|就业创业)/.test(item.title)) return false
  return item.group !== '国家级'
}

function parseLiteArticles() {
  if (!fs.existsSync(LITE_PATH)) return []
  try {
    const list = JSON.parse(fs.readFileSync(LITE_PATH, 'utf8'))
    if (!Array.isArray(list)) return []
    return list
      .filter((a) => a.category === '政策' && withinDays(a.published, 10))
      .map((a) => {
        const title = cleanTitle(a.title)
        const group = classify(`${title} ${a.summary || ''} ${(a.tags || []).join(' ')}`)
        return {
          id: a.id || hashId(a.url || title),
          title,
          url: a.url,
          source: a.source || '政策资讯',
          published: a.published || '',
          group,
          note: GROUP_NOTE[group],
          relevance: '媒体/部委动态',
        }
      })
      .filter((a) => a.url)
  } catch (e) {
    console.warn(`读取 articles-lite.json 失败，跳过：${e.message}`)
    return []
  }
}

function dedupe(items) {
  const seenUrl = new Map()
  const seenTitle = new Map()
  const out = []
  for (const item of items) {
    const urlKey = (item.url || '').split('?')[0].replace(/\/$/, '')
    const titleKey = cleanTitle(item.title).replace(/[\s，。、“”《》]/g, '')
    if (seenUrl.has(urlKey) || seenTitle.has(titleKey)) continue
    seenUrl.set(urlKey, true)
    seenTitle.set(titleKey, true)
    out.push(item)
  }
  return out
}

function sortItems(a, b) {
  const rank = (x) => (x.relevance === '行业相关' ? 0 : x.group === '广东地方' ? 1 : 2)
  if (rank(a) !== rank(b)) return rank(a) - rank(b)
  return String(b.published || '').localeCompare(String(a.published || ''))
}

async function main() {
  console.log('开始生成每日政策日报 ...')

  let govItems = []
  try {
    const raw = await fetchJson(GOV_LATEST_JSON)
    govItems = parseGovJson(raw, '中国政府网·最新政策')
      .filter((a) => withinDays(a.published, 30))
      // 国家政策全部保留；行业相关的优先展示，宏观政策作为兜底
      .filter((a) => a.group === '国家级' || GROUP_RULES.some((r) => r.re.test(a.title)))
    console.log(`  中国政府网·最新政策：${govItems.length} 条（近 30 天）`)
  } catch (e) {
    console.warn(`  中国政府网最新政策抓取失败，跳过：${e.message}`)
  }

  try {
    const raw = await fetchJson(GOV_INTERPRET_JSON, 30000)
    const interpretations = parseGovJson(raw, '中国政府网·政策解读')
      .filter((a) => withinDays(a.published, 30))
      .filter(isRelevantInterpretation)
    govItems.push(...interpretations)
    console.log(`  中国政府网·政策解读：${interpretations.length} 条（近 30 天，行业相关）`)
  } catch (e) {
    console.warn(`  中国政府网政策解读抓取失败，跳过：${e.message}`)
  }

  const liteItems = parseLiteArticles()
  console.log(`  既有政策资讯：${liteItems.length} 条（近 10 天）`)

  let items = dedupe([...govItems, ...liteItems])
  // 优先近 10 天；若不足 6 条则放宽到近 30 天
  const recent = items.filter((a) => withinDays(a.published, 10))
  if (recent.length >= 6) items = recent
  items = items.sort(sortItems).slice(0, 40)

  const groups = Object.fromEntries(GROUPS.map((g) => [g, items.filter((a) => a.group === g)]))
  const now = new Date()
  const payload = {
    date: beijingDate(now),
    generatedAt: now.toISOString(),
    total: items.length,
    sources: [
      { name: '中国政府网·最新政策', url: GOV_LATEST_JSON },
      { name: '中国政府网·政策解读', url: GOV_INTERPRET_JSON },
      { name: '既有政策资讯（AI 流程）', url: './public/data/articles-lite.json' },
    ],
    groups,
    items,
  }

  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(payload, null, 2))
  console.log(`✓ 已写入 ${OUTPUT_PATH}：${items.length} 条政策（${payload.date}）`)
}

main().catch((e) => {
  console.error('政策日报生成失败：', e)
  process.exit(1)
})
