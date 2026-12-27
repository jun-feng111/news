// PPT 输出前质检与自动排版回归测试：node scripts/test-ppt-qa.mjs
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import JSZip from 'jszip'
import { analyzeDocument } from '../src/pptx/analyze.js'
import { buildDeck } from '../src/pptx/deckbuilder.js'
import { buildValidatedPptx, buildValidatedClone } from '../src/pptx/build.js'
import { validatePptxPackage } from '../src/pptx/ppt-qa.js'

const outDir = process.argv[2] || path.join(os.tmpdir(), 'news-ppt-qa')
await fs.mkdir(outDir, { recursive: true })

const sampleDoc = `
项目名称：某街道全域无人驾驶环卫清扫项目
采购单位：某市城市管理和综合执法局
项目面积：道路清扫面积约 28.6 万平方米，总长 15.2 公里，日均作业 2 班次。
建设目标：部署 S1 无人清扫车 12 台，配合云端调度平台实现全流程无人化作业，降低人工成本 35%，作业效率提升至传统人工的 3 倍。
预算金额：项目总投资约 1280 万元，服务期 3 年，按季度考核支付服务费。
实施周期：2027 年 3 月启动，4 月完成车辆部署调试，5 月正式试运营，6 月验收交付。
系统安全：支持 4G/5G 双链路通信、本地边缘计算冗余、紧急避障制动距离小于 0.8 米。
售后服务：7×24 小时运维保障，重大故障 2 小时到场处置，每月开展设备巡检与安全培训。
`

const analysis = analyzeDocument(sampleDoc, { projectName: '某街道全域无人驾驶环卫清扫项目' })
const localDeck = buildDeck(analysis, {})

let failures = 0
function assert(cond, msg) {
  if (cond) console.log('  ✓', msg)
  else { failures += 1; console.error('  ✗ FAIL:', msg) }
}

console.log('\n=== 用例 1：正常本地规则大纲 → 预检 + 导出 + OOXML 复核 ===')
const r1 = await buildValidatedPptx(localDeck, localDeck.values, {})
if (!r1.passed) console.log('  case1 errors:', JSON.stringify(r1.report.errors.slice(0, 5)))
assert(r1.passed, `正常大纲通过质检（评分 ${r1.report.score}，${r1.report.grade} 级，共 ${r1.slideCount} 页）`)
assert(r1.report.errors.length === 0, `0 个阻断错误（警告 ${r1.report.warnings.length} 条）`)
await fs.writeFile(path.join(outDir, 'case1-clean.pptx'), new Uint8Array(await r1.blob.arrayBuffer()))

console.log('\n=== 用例 2：极端脏大纲压力测试（超长、超量、未解析占位符、空章节、错目录、非法版式） ===')
const longDesc = '本系统采用激光雷达与视觉融合感知方案并搭载高算力边缘计算平台，可实现复杂道路环境下的厘米级定位与全天候稳定作业，同时具备自动回充、自动倾倒垃圾以及远程 OTA 升级能力。'
const stressPages = [
  { layout: 'cover', tag: '智慧环卫 · 整体解决方案', title: '某某区某某街道超级无敌长的全域无人驾驶环卫一体化清扫服务项目建设方案汇报（超长测试）', subtitle: '采购人：{{clientName}} 某局', highlights: [{ value: '35%', label: '综合人力成本降低比例大幅缩减测试文字' }], meta: ['测试公司'] },
  { layout: 'toc', title: '目录', items: [{ no: '99', title: '错误目录项', desc: '旧章节' }] },
  { layout: 'section', no: '99', title: '项目背景与现状分析、', subtitle: '道路保洁现状与机械化短板' },
  // 空章节：下面紧挨着另一个 section，没有任何正文页
  { layout: 'section', no: '99', title: '这是一个没有任何正文的空章节', subtitle: '应被自动清理' },
  {
    layout: 'cards', title: '核心产品与技术优势详解、', lead: '多型号无人清扫机器人协同作业**加粗残留**', note: '注：以上为标配参数，不同选配版本具体参数以最终供货清单和双方确认的技术规格书为准请勿作为唯一依据',
    items: Array.from({ length: 11 }, (_, i) => ({ title: `产品型号 ${i + 1} 超长命名标题文字测试会不会溢出卡片`, desc: longDesc })),
  },
  {
    layout: 'bullets', title: '系统功能与安全保障体系',
    items: Array.from({ length: 9 }, (_, i) => ({ title: `安全子系统 ${i + 1}`, desc: longDesc + '{{missingVar}}<br>换行标签测试' })),
  },
  {
    layout: 'table', title: '设备配置与预算明细', note: '以上报价含税含运费',
    headers: ['序号', '设备名称', '核心配置参数说明', '单位', '数量', '备注'],
    colW: [1, 2, 5, 1, 1, 2],
    rows: Array.from({ length: 26 }, (_, i) => [String(i + 1), `无人清扫车 S${(i % 4) + 1}`, longDesc.slice(0, 70), '台', String(i + 2), '含三年质保与云端平台接入费用']),
  },
  {
    layout: 'timeline', title: '项目实施里程碑计划',
    steps: Array.from({ length: 9 }, (_, i) => ({ title: `第 ${i + 1} 阶段现场踏勘部署与联调测试`, desc: '现场勘察测绘、高精地图采集、路径规划标定、安全员培训与试运行验收' })),
  },
  {
    layout: 'map', title: '作业片区点位分布', image: '',
    points: Array.from({ length: 14 }, (_, i) => ({ name: `第 ${i + 1} 号重点保洁网格路段（含辅道与人行道交界区域）` })),
  },
  {
    layout: 'compare', title: '传统人工与无人清扫对比',
    left: { title: '传统人工清扫模式', items: Array.from({ length: 8 }, (_, i) => `痛点 ${i + 1}：人员流动大、夜间作业视线差存在交通安全隐患，且高温暴雨天气作业效率明显下降`) },
    right: { title: '无人智能清扫模式', items: Array.from({ length: 8 }, (_, i) => `优势 ${i + 1}：全天候自主作业自动避障并实时回传轨迹数据至监管平台，综合成本逐年递减`) },
  },
  { layout: 'gallery', title: '现场照片', images: [] },
  { layout: 'unknownLayoutXYZ', title: '异常版式兜底', items: [{ title: '兜底要点', desc: '不应崩溃丢失' }] },
  { layout: 'section', no: '88', title: '结尾前真正无正文的空章节', subtitle: '应被清除' },
  { layout: 'closing', title: '感谢聆听，欢迎指导交流！' },
]

const r2 = await buildValidatedPptx({ name: '压力测试', pages: stressPages, fields: [{ key: 'projectName', default: '某街道环卫项目' }] }, {}, {})
assert(r2.passed, `压力大纲复核通过（评分 ${r2.report.score}，共 ${r2.slideCount} 页，尝试 ${r2.attempts} 轮）`)
if (!r2.passed || r2.report.warnings.length) {
  console.log('  errors:', JSON.stringify(r2.report.errors, null, 2))
  console.log('  warnings (前5):', JSON.stringify(r2.report.warnings.slice(0, 5), null, 2))
}
assert(r2.pages[0].layout === 'cover' && r2.pages[r2.pages.length - 1].layout === 'closing', '封面在最前、结尾在最后')
assert(!r2.pages.some((p) => p.title.includes('结尾前真正无正文的空章节')), '结尾前无正文的空章节页已清除')
assert(r2.pages.filter((p) => p.layout === 'cards').every((p) => p.items.length <= 4), '卡片分页后每页 ≤ 4 项（不截断）')
const allCardTitles = r2.pages.filter((p) => p.layout === 'cards').flatMap((p) => p.items.map((i) => i.title))
assert(allCardTitles.length === 11, `11 张卡片全部保留（实际 ${allCardTitles.length}）`)
assert(r2.pages.filter((p) => p.layout === 'table').every((p) => Array.isArray(p.rowH)), '表格每页均写入逐行精确 rowH 数组')
const mapPoints = r2.pages.filter((p) => p.layout === 'map').flatMap((p) => p.points)
assert(mapPoints.length === 14, `14 个地图点位全部分页保留（实际 ${mapPoints.length}）`)
const jsonStr = JSON.stringify(r2.pages)
assert(!/\{\{|\*\*|<br|\[object Object\]/.test(jsonStr), '无 {{占位符}} / **Markdown** / <br> / [object Object] 残留')
await fs.writeFile(path.join(outDir, 'case2-stress.pptx'), new Uint8Array(await r2.blob.arrayBuffer()))

console.log('\n=== 用例 3：完整复用真实模板（模板风格-园区巡逻方案.pptx） ===')
const tplPath = path.resolve('E:/news/.workbuddy/tpltest/模板风格-园区巡逻方案.pptx')
const tplBuf = await fs.readFile(tplPath)
const r3 = await buildValidatedClone({ template: tplBuf }, stressPages, { projectName: '某街道无人清扫项目', clientName: '某街道城管办', company: '测试科技公司' }, { onProgress: () => {} })
assert(r3.slideCount === r3.pages.length, `复用页数与大纲一致（${r3.slideCount}）`)
console.log(`  复用模式评分 ${r3.report.score}，passed=${r3.report.passed}，cloneStats=${JSON.stringify(r3.cloneStats)}`)
if (r3.report.errors.length) console.log('  clone errors:', JSON.stringify(r3.report.errors.slice(0, 6), null, 2))
await fs.writeFile(path.join(outDir, 'case3-clone.pptx'), new Uint8Array(await r3.blob.arrayBuffer()))

// 验证 presentation.xml 中的真实播放页序与大钢顺序一致（封面在最前、各非续页标题出现顺序单调递增）
{
  const czip = await JSZip.loadAsync(await r3.blob.arrayBuffer())
  const presXml = await czip.file('ppt/presentation.xml').async('string')
  const relsXml = await czip.file('ppt/_rels/presentation.xml.rels').async('string')
  const relMap = {}
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*\/?>/g)) {
    const id = (m[0].match(/Id="([^"]+)"/) || [])[1]
    const tg = (m[0].match(/Target="([^"]+)"/) || [])[1]
    if (id && tg && /slides\/slide\d+\.xml$/.test(tg)) relMap[id] = 'ppt/' + tg.replace(/^\.\.\//, '')
  }
  const pathsInOrder = [...presXml.matchAll(/<p:sldId\b[^>]*\/?>/g)].map((m) => (m[0].match(/r:id="([^"]+)"/) || [])[1]).map((id) => relMap[id]).filter(Boolean)
  const slideTexts = []
  for (const sp of pathsInOrder) {
    const xml = await czip.file(sp).async('string')
    slideTexts.push([...xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)].map((x) => x[1]).join(' ').replace(/\s+/g, ''))
  }
  const firstKey = r3.pages[0].title.replace(/\s+/g, '').slice(0, 6)
  assert(slideTexts[0].includes(firstKey), `第 1 页就是封面标题「${firstKey}」（未发生原页靠前/克隆页沉底乱序）`)
  const bodyKeys = r3.pages.filter((p) => !['cover', 'toc', 'closing'].includes(p.layout)).map((p) => p.title.replace(/[（(]\d+\/\d+[）)]/g, '').replace(/\s+/g, '').slice(0, 6)).filter((k) => k.length >= 4)
  const positions = bodyKeys.map((k) => slideTexts.findIndex((t) => t.includes(k))).filter((x) => x >= 0)
  const monotonic = positions.every((v, i) => i === 0 || v >= positions[i - 1])
  assert(monotonic, `正文各页标题在最终播放序列中单调递增（匹配到 ${positions.length} 个页标题，位置序列：${positions.join(',')}）`)
}

console.log('\n=== 用例 4：反向验证——故意注入越界坐标，验证复核器确实拦截 ===')
const zip = await JSZip.loadAsync(await r1.blob.arrayBuffer())
const s1Path = 'ppt/slides/slide3.xml'
let sXml = await zip.file(s1Path).async('string')
// 找到含正文的第一个 <p:sp>，把它的 x 坐标改为 15,000,000 EMU（超出 10 英寸画布右边界）
sXml = sXml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g, (spBlock) => {
  if (!/<a:t[^>]*>.{2,}/.test(spBlock)) return spBlock
  return spBlock.replace(/<a:off x="-?\d+" y="-?\d+"\/>/, '<a:off x="15000000" y="914400"/>')
})
zip.file(s1Path, sXml)
const badBlob = await zip.generateAsync({ type: 'blob' })
const badPost = await validatePptxPackage(badBlob, { expectedSlides: r1.slideCount, mode: 'standard' })
assert(!badPost.passed && badPost.errors.some((e) => e.code === 'BOUNDS_OUT'), `成功拦截注入的越界错误：${badPost.errors.map((e) => e.code).join(',')}`)

console.log(`\n结果：${failures === 0 ? '全部通过 ✅' : `${failures} 项失败 ❌`}，输出目录：${outDir}`)
process.exit(failures ? 1 : 0)
