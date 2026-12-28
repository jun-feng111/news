import fs from 'node:fs'
import path from 'node:path'

const DATA_DIR = path.join(process.cwd(), 'public', 'data')
const RAW_PATH = path.join(DATA_DIR, 'raw-articles.json')
const PROCESSED_PATH = path.join(DATA_DIR, 'processed-articles.json')
const ROOT_DIR = process.cwd()

// AI 配置优先级：AI_API_KEY（智谱 GLM） > TOKENHUB_API_KEY（腾讯 TokenHub，服务器默认已配置）
// 两者都没有时，仍会对全部文章执行启发式分类与非空摘要兜底，绝不输出空摘要或原样英文未处理字段。
function parseEnvFile(file) {
  const out = {}
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line)
      if (!m) continue
      let v = m[2].trim()
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
      out[m[1]] = v
    }
  } catch {}
  return out
}

const envLocal = parseEnvFile(path.join(ROOT_DIR, '.env.local'))
const envFile = parseEnvFile(path.join(ROOT_DIR, '.env'))
const pick = (k) => String(process.env[k] || envLocal[k] || envFile[k] || '').trim()

const ZHIPU_KEY = pick('AI_API_KEY')
const TOKENHUB_KEY = pick('TOKENHUB_API_KEY')
const PROVIDER = ZHIPU_KEY ? 'zhipu' : (TOKENHUB_KEY ? 'tokenhub' : 'none')
const API_KEY = ZHIPU_KEY || TOKENHUB_KEY || ''
const API_URL = PROVIDER === 'zhipu'
  ? (pick('AI_BASE_URL') || 'https://open.bigmodel.cn/api/paas/v4/chat/completions')
  : ((pick('TOKENHUB_BASE_URL') || 'https://tokenhub.tencentmaas.com/v1').replace(/\/+$/, '') + '/chat/completions')
const MODEL = PROVIDER === 'zhipu'
  ? (pick('AI_MODEL') || 'glm-4-flash')
  : (pick('TOKENHUB_MODEL') || 'deepseek-v4.1-flash-economy')

const AI_BUDGET_MS = Number(process.env.AI_BUDGET_MS) || 12 * 60 * 1000
const FRESH_WINDOW_MS = 48 * 3600 * 1000
const CONCURRENCY = Number(process.env.AI_CONCURRENCY) || 6
const MAX_AI_ITEMS = Number(process.env.AI_MAX_ITEMS) || 420
const MAX_BAD_CHUNKS = 3
const REQ_TIMEOUT_MS = 35000
const ALLOWED_CATS = new Set(['AI', '科技', '财经', '开发', '政策', '社会', '综合'])

function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }

function extractJsonObject(text) {
  const s = String(text || '').replace(/```json|```/gi, '').trim()
  try { return JSON.parse(s) } catch {}
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  if (start >= 0 && end > start) {
    const sub = s.slice(start, end + 1)
    try { return JSON.parse(sub) } catch {}
    // 容错：去掉尾逗号再试一次
    return JSON.parse(sub.replace(/,\s*([}\]])/g, '$1'))
  }
  throw new Error('AI 返回中未找到合法 JSON 对象')
}

async function callChat({ systemMsg, userMsg, maxTokens = 400, jsonMode = false }) {
  const body = {
    model: MODEL,
    messages: [
      { role: 'system', content: systemMsg },
      { role: 'user', content: userMsg },
    ],
    temperature: 0.3,
    // TokenHub 推理模型会先输出 reasoning_content，给足 token 防止 JSON 被截断
    max_tokens: jsonMode ? (PROVIDER === 'zhipu' ? 800 : 1000) : maxTokens,
  }
  if (jsonMode && PROVIDER === 'zhipu') body.response_format = { type: 'json_object' }

  const res = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${API_KEY}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQ_TIMEOUT_MS),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || data?.error) {
    const msg = data?.error?.message || data?.message || `HTTP ${res.status}`
    const err = new Error(msg)
    err.status = res.status
    throw err
  }
  return data?.choices?.[0]?.message?.content || ''
}

function callAI(prompt) {
  return callChat({
    systemMsg: '你是科技新闻分析助手，只返回合法 JSON 对象，不要输出 markdown 代码块或多余解释。',
    userMsg: prompt,
    jsonMode: true,
  })
}

function callAIText(prompt, maxTokens = 2000) {
  return callChat({
    systemMsg: '你是一位专业的科技新闻翻译，将英文翻译成流畅的简体中文。技术术语保留英文在括号内，如：大语言模型(LLM)。保持段落结构。',
    userMsg: prompt,
    maxTokens,
  })
}

async function withRetry(fn, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      return await fn()
    } catch (e) {
      const msg = String(e.message || e)
      const retryable = /429|5\d{2}|timeout|aborted|fetch failed|rate/i.test(msg) || e.name === 'TimeoutError' || e.name === 'AbortError'
      if (retryable && i < tries - 1) {
        await sleep(1500 * (i + 1))
        continue
      }
      throw e
    }
  }
}

function isChinese(text) {
  if (!text) return true
  const s = String(text)
  const chineseChars = (s.match(/[一-龥]/g) || []).length
  const nonSpace = s.replace(/\s/g, '').length || 1
  return chineseChars / nonSpace >= 0.2
}

function splitLongText(text, maxLen = 3000) {
  if (text.length <= maxLen) return [text]
  const chunks = []
  const paragraphs = text.split(/\n\n+|\r\n\r\n+/)
  let current = ''
  for (const p of paragraphs) {
    if ((current + p).length > maxLen) {
      if (current) chunks.push(current)
      if (p.length > maxLen) {
        for (let i = 0; i < p.length; i += maxLen) chunks.push(p.slice(i, i + maxLen))
        current = ''
      } else {
        current = p
      }
    } else {
      current += (current ? '\n\n' : '') + p
    }
  }
  if (current) chunks.push(current)
  return chunks
}

function cleanText(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function simpleScore(article) {
  let score = 50
  const titleLen = (article.title || '').length
  if (titleLen > 12 && titleLen < 80) score += 10
  const hotKeywords = ['AI', '人工智能', 'GPT', '大模型', 'Agent', '突破', '发布', '融资', '开源', 'launch', 'release', 'breakthrough']
  for (const kw of hotKeywords) {
    if ((article.title || '').toLowerCase().includes(kw.toLowerCase())) score += 5
  }
  const hoursAgo = (Date.now() - new Date(article.published).getTime()) / 3600000
  if (hoursAgo < 6) score += 15
  else if (hoursAgo < 24) score += 10
  else if (hoursAgo < 48) score += 5
  else score -= 5
  return Math.max(0, Math.min(100, score))
}

function simpleCategory(article) {
  if (article.category === '政策') return '政策'
  const text = `${article.title || ''} ${article.content || ''}`
  // 注意英文缩写必须带 \b 词边界：避免 said / available 里的 "ai" 误判为人工智能
  if (/\bai\b|人工智能|大模型|\bllm\b|\bgpt\b|chatgpt|openai|claude|gemini|deepseek|sora|智能体|多模态|生成式ai|agent\b|machine learning|deep learning|neural network/i.test(text)) return 'AI'
  if (/股市|基金|融资|经济|金融|投资|利率|财报|\bipo\b|stock|finance|revenue|earnings/i.test(text)) return '财经'
  if (/代码|编程|框架|开源项目|编译器|数据库|操作系统|内核|github|api\b|programming|developer|rust\b|python|javascript|typescript|kubernetes|linux/i.test(text)) return '开发'
  if (/科技|芯片|半导体|手机|硬件|消费电子|机器人|新能源|电池|汽车|卫星|apple|iphone|huawei|tesla|nvidia|samsung|tech/i.test(text)) return '科技'
  if (/就业|招聘|求职|春招|秋招|毕业生/i.test(text)) return '社会'
  if (/社会|民生|事故|灾害|救援|天气|交通|教育|医疗/i.test(text)) return '社会'
  return ALLOWED_CATS.has(article.category) ? article.category : '综合'
}

function simpleSummary(article) {
  const text = cleanText(article.content) || ''
  if (text && text !== article.title) return text.slice(0, 100)
  return String(article.title || '').slice(0, 100)
}

function normalizeAiCategory(cat, article) {
  const c = String(cat || '').trim()
  if (c === '就业') return '社会'
  if (ALLOWED_CATS.has(c)) return c
  return article.category === '政策' ? '政策' : simpleCategory(article)
}

async function processWithAI(article) {
  const content = cleanText(article.content) || '(无正文，根据标题分析)'
  const prompt = `请分析下面这篇新闻，返回 JSON：
{"title_zh":"中文标题（英文必须翻译成通顺地道的中文，知名公司/产品如 OpenAI、NVIDIA、iPhone 可保留英文；中文标题保持原意精炼至40字内）","summary":"50-80字中文摘要，提炼核心事实、数据或看点，不要照抄标题","category":"AI/科技/财经/开发/政策/社会/综合 七选一","score":0到100整数评分,"tags":["2到4个中文标签"]}

分类规则（严格遵守）：
1. "AI"：人工智能、大模型、生成式AI、智能体(Agent)、AI芯片/算力、AI应用落地、具身智能。海外科技媒体中的 AI 新闻必须归 "AI" 而不是 "科技"。
2. "政策"：仅限政府/部委正式发布的通知/办法/条例/规定/意见/方案等文件。普通时政新闻、灾害、外交、体育、会议报道禁止归政策。
3. "开发"：编程语言、开源框架、软件工程、架构、数据库、DevOps 等开发者技术。
4. "科技"：消费电子、手机数码、半导体硬件、汽车新能源、航天、互联网产品动态（非AI主题、非开发者技术）。
5. "财经"：金融市场、宏观经济、企业财报与投融资。 "社会"：民生、社会事件、就业招聘、教育、医疗健康。 "综合"：其他国内国际时事要闻。
6. 分类只能是上述七个值之一，禁止返回 "就业"。

标题: ${article.title}
来源: ${article.source}
原始分类: ${article.category || '未标'}
内容: ${content.slice(0, 500)}`

  const raw = await withRetry(() => callAI(prompt))
  const parsed = extractJsonObject(raw)
  const titleZh = cleanText(parsed.title_zh || '').slice(0, 80)
  return {
    title: titleZh || article.title,
    summary: cleanText(parsed.summary || '').slice(0, 160) || simpleSummary(article),
    category: normalizeAiCategory(parsed.category, article),
    score: typeof parsed.score === 'number' ? Math.max(0, Math.min(100, Math.round(parsed.score))) : simpleScore(article),
    tags: Array.isArray(parsed.tags) ? parsed.tags.map(t => cleanText(t)).filter(Boolean).slice(0, 4) : [],
  }
}

async function translateFullContent(article) {
  if (!article.contentFull) return ''
  if (isChinese(article.contentFull)) return article.contentFull
  const chunks = splitLongText(article.contentFull, 3000)
  const results = []
  for (const chunk of chunks.slice(0, 3)) {
    try {
      results.push(await withRetry(() => callAIText(`将以下英文翻译成中文，保持段落结构：\n\n${chunk}`, 2000)))
    } catch {
      results.push(chunk)
    }
    await sleep(300)
  }
  return results.join('\n\n')
}

async function processArticle(article) {
  const stat = { ok: true, ai: 0, trans: 0, fail: 0 }
  const needMeta = !article.summary || !article.score || !article.tags?.length || !isChinese(article.title)
  const needTrans = !article.contentZh && article.contentFull && !isChinese(article.contentFull)

  if (needMeta) {
    try {
      const result = await processWithAI(article)
      article.summary = result.summary
      article.category = result.category
      article.score = result.score
      article.tags = result.tags
      article.title = result.title
      stat.ai = 1
    } catch (e) {
      article.summary = simpleSummary(article)
      article.category = simpleCategory(article)
      article.score = simpleScore(article)
      article.tags = []
      stat.fail = 1
      stat.ok = false
    }
  }

  if (needTrans) {
    try {
      article.contentZh = await translateFullContent(article)
      stat.trans = 1
    } catch {
      article.contentZh = article.contentFull || ''
    }
  } else if (!article.contentZh && article.contentFull) {
    article.contentZh = article.contentFull
  }

  if (!article.summary) article.summary = simpleSummary(article)
  if (!ALLOWED_CATS.has(article.category)) article.category = simpleCategory(article)
  return stat
}

function applyHeuristicFallback(a, { forceCategory = true } = {}) {
  if (!a.summary) a.summary = simpleSummary(a)
  if (!a.score) a.score = simpleScore(a)
  if (!Array.isArray(a.tags)) a.tags = []
  if (forceCategory || !ALLOWED_CATS.has(a.category)) {
    a.category = simpleCategory(a)
  }
}

async function main() {
  if (!fs.existsSync(RAW_PATH)) {
    console.log('无原始数据，请先运行 collect-rss.js')
    return
  }

  const articles = JSON.parse(fs.readFileSync(RAW_PATH, 'utf8'))
  console.log(`读取 ${articles.length} 篇文章，AI 提供商=${PROVIDER}，模型=${MODEL}`)
  const now = Date.now()

  if (!API_KEY) {
    console.warn('⚠️ 未设置 AI_API_KEY / TOKENHUB_API_KEY，全部文章采用启发式分类与摘要兜底')
    for (const a of articles) applyHeuristicFallback(a)
    fs.writeFileSync(PROCESSED_PATH, JSON.stringify(articles, null, 2))
    console.log('启发式处理完成（摘要与分类已补齐）')
    return
  }

  // 缺摘要、纯英文标题或 48h 内的新文章都交给 AI；最多处理 MAX_AI_ITEMS 篇控制时长
  const queue = articles.filter(a => {
    const pub = a.published ? new Date(a.published).getTime() : NaN
    const isFresh = isNaN(pub) ? true : (now - pub <= FRESH_WINDOW_MS)
    return isFresh || !a.summary || !isChinese(a.title) || ['AI', '科技'].includes(a.category)
  })
  queue.sort((a, b) => {
    const aNeed = (!a.summary || !isChinese(a.title)) ? 0 : 1
    const bNeed = (!b.summary || !isChinese(b.title)) ? 0 : 1
    if (aNeed !== bNeed) return aNeed - bNeed
    return String(b.published || '').localeCompare(String(a.published || ''))
  })

  // 断点续跑：复用上次已 AI 处理成功（有摘要且有标签）的同 id 文章，避免重启后重复调用
  let resumed = 0
  if (fs.existsSync(PROCESSED_PATH)) {
    try {
      const prevMap = new Map(JSON.parse(fs.readFileSync(PROCESSED_PATH, 'utf8')).map(x => [String(x.id), x]))
      for (const a of articles) {
        const p = prevMap.get(String(a.id))
        if (p && p.summary && Array.isArray(p.tags) && p.tags.length >= 1 && p.score) {
          a.title = p.title
          a.summary = p.summary
          a.category = p.category || a.category
          a.score = p.score
          a.tags = p.tags
          resumed++
        }
      }
    } catch {}
  }
  const targetSet = new Set(queue.filter(a => !(a.summary && Array.isArray(a.tags) && a.tags.length >= 1)).slice(0, MAX_AI_ITEMS))
  const todo = articles.filter(a => targetSet.has(a))
  console.log(`已复用上次 AI 结果 ${resumed} 篇`)
  console.log(`将调 AI 处理 ${todo.length} 篇；其余 ${articles.length - todo.length} 篇用启发式补齐`)

  let aiCount = 0, failCount = 0, transCount = 0
  const start = Date.now()
  let badChunks = 0

  for (let i = 0; i < todo.length; i += CONCURRENCY) {
    if (Date.now() - start > AI_BUDGET_MS) {
      console.log(`\n[AI] 已达时间预算(${AI_BUDGET_MS / 60000}分钟)，剩余 ${todo.length - i} 篇改用启发式`)
      break
    }
    const chunk = todo.slice(i, i + CONCURRENCY)
    const results = await Promise.all(chunk.map(a => processArticle(a)))

    let chunkFails = 0
    for (const r of results) {
      aiCount += r.ai
      transCount += r.trans
      failCount += r.fail
      if (!r.ok) chunkFails++
    }

    if (chunkFails === chunk.length) {
      badChunks++
      if (badChunks >= MAX_BAD_CHUNKS) {
        console.log(`\n[AI] 连续 ${MAX_BAD_CHUNKS} 块调用全部失败，提前结束 AI 步骤并走启发式兜底`)
        break
      }
    } else {
      badChunks = 0
    }

    if ((i / CONCURRENCY) % 3 === 0 || i + CONCURRENCY >= todo.length) {
      for (const a of articles) applyHeuristicFallback(a, { forceCategory: false })
      fs.writeFileSync(PROCESSED_PATH, JSON.stringify(articles, null, 2))
      console.log(`已处理 ${Math.min(i + CONCURRENCY, todo.length)}/${todo.length}（成功AI ${aiCount}，失败回退 ${failCount}）`)
    }
  }

  for (const a of articles) applyHeuristicFallback(a, { forceCategory: false })
  fs.writeFileSync(PROCESSED_PATH, JSON.stringify(articles, null, 2))
  console.log(`\nAI处理完成: ${aiCount}篇元数据, ${transCount}篇全文翻译, ${failCount}篇回退启发式`)
}

main().catch((e) => { console.error(e); process.exitCode = 1 })
