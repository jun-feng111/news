// 需求文档分析引擎（纯规则、离线）：把客户需求/参数说明文字梳理成结构化方案要素
// 输出：项目信息、需求要点、痛点、目标、参数、范围、章节、点位建议

import { todayLabel } from './template.js'

export const DOMAINS = [
  {
    id: 'medical',
    label: '医疗机器人',
    model: '智赛拉',
    solutionTitle: '智慧医院医疗机器人整体解决方案',
    keywords: ['医院', '医疗', '病房', '药房', '手术室', '物资配送', '配送机器人', '智赛拉', '医用', '院区', '门诊', '检验科', '护士站', '静配中心', '被服', '标本'],
  },
  {
    id: 'park',
    label: '公园景区智慧清洁',
    model: '净界 S5',
    solutionTitle: '公园景区智慧清洁服务方案',
    keywords: ['公园', '景区', '绿道', '游园', '广场', '绿化带', '游客', '步道', '景观'],
  },
  {
    id: 'campus',
    label: '科技园区智慧保洁',
    model: '净界 S6',
    solutionTitle: '科技园区智慧保洁服务方案',
    keywords: ['科技园', '产业园', '工业园', '厂区', '园区', '写字楼', '办公楼', '物业', '楼宇', '校区', '校园'],
  },
  {
    id: 'patrol',
    label: '智能巡检',
    model: '巡检机器人',
    solutionTitle: '智能巡检与安防解决方案',
    keywords: ['巡检', '安防', '巡逻', '周界', '配电房', '设备房', '变电站'],
  },
  {
    id: 'street',
    label: '环卫清扫',
    model: '净界 S5',
    solutionTitle: '全域无人化环卫保洁建设方案',
    keywords: ['环卫', '清扫', '保洁', '扫路', '垃圾', '落叶', '路面', '道路清扫', '智赛洁', '清扫车', '普扫', '生活垃圾', '冲洗', '城中村', '城管'],
  },
]

// 各业务线通用参数与产品亮点（来自现有产品资料与模板）
export const DOMAIN_PRESETS = {
  street: {
    highlights: [
      { value: '1.3m', label: '最大作业宽度' },
      { value: '≥4700㎡/h', label: '清扫效率' },
      { value: '6h', label: '单次续航' },
      { value: '100L', label: '垃圾箱容积' },
    ],
    productSpecs: [
      ['作业宽度', '最大 1.3 m', '贴边清扫，适配人行道与非机动车道'],
      ['清扫效率', '≥4700 ㎡/h', '吹风归集 + 贴边清扫组合'],
      ['续航能力', '单次 6 h', '支持自动回充、自动加水'],
      ['垃圾箱容积', '100 L', '满溢自动倾倒至 660L 标准垃圾桶'],
      ['通行能力', '最小通过宽度约 1.1 m', '按现场路宽与坡度复核'],
      ['作业模式', 'L4 自主作业', '远程监控 + 异常接管'],
    ],
    compare: {
      leftTitle: '传统人工环卫',
      left: ['招工难、老龄化，人员流动大', '有效作业时间有限，边角易积尘', '作业质量依赖个人经验，难追溯', '高温、雨雪天气作业风险高'],
      rightTitle: '无人化作业部署',
      right: ['单车效率 ≥4700 ㎡/h，可 24h 轮班', '贴边 + 吹风归集，边角可控', '作业数据可追溯，便于考核', '人只负责监管与应急处置'],
    },
    layers: [
      { title: '无人作业层', desc: '无人驾驶清扫车按网格与路线自主普扫、巡扫、贴边，自动补给与倾倒。' },
      { title: '智能调度层', desc: '调度平台统一排班、任务下发、实时监控、告警处置与作业报表。' },
      { title: '基础设施层', desc: '工作站、充电加水点、垃圾倾倒点与网络覆盖按现场条件配套。' },
      { title: '运营保障层', desc: '现场踏勘、路线优化、人员培训、备件响应与常态化运营考核。' },
    ],
    timeline: ['需求调研与现场踏勘', '方案设计与评审', '场地配套与路线备案', '设备部署与联调', '试运行与验收', '常态化运营与优化'],
    ops: [
      { title: '7×24 远程监控', desc: '后台实时查看设备状态、位置与视频，异常自动告警并远程接管。' },
      { title: '快速响应机制', desc: '故障分级响应，常用备件常备，重大异常限时到场处置。' },
      { title: '培训与移交', desc: '提供操作、监管与应急处置培训，交付作业手册与台账模板。' },
      { title: '数据化考核', desc: '按日/周/月输出里程、面积、告警与出勤报表，支撑考核结算。' },
    ],
  },
  park: {
    highlights: [
      { value: '5000㎡/h+', label: '单机清洁效率' },
      { value: '24h', label: '全天候待命作业' },
      { value: '2~3 人', label: '单台等效替代人工' },
      { value: '7×24h', label: '可调度作业时长' },
    ],
    productSpecs: [
      ['清洁效率', '≥5000 ㎡/h', '园路、广场与步道清扫'],
      ['作业宽度', '最大 1.3 m', '贴边清扫，适配园路'],
      ['续航能力', '单次 6 h', '自动回充、自动加水'],
      ['垃圾箱容积', '100 L', '满溢自动倾倒'],
      ['作业模式', 'L4 自主作业', '远程监控 + 异常接管'],
      ['适用场景', '园路 / 广场 / 步道', '按园区分区布点'],
    ],
    compare: {
      leftTitle: '传统人工保洁',
      left: ['节假日客流高峰人力紧张', '清晨开园前清扫时间窗口短', '园路、广场边角易遗留落叶', '保洁质量难以量化考核'],
      rightTitle: '无人化智慧清洁',
      right: ['可 24h 待命，夜间错峰作业', '贴边 + 吹风归集，提升洁净度', '作业数据可追溯，便于考核', '人员转向游客服务与精细保洁'],
    },
    layers: [
      { title: '无人作业层', desc: '清扫车按园路、广场、步道分区作业，夜间与开园前错峰普扫。' },
      { title: '智能调度层', desc: '调度平台统一任务下发、实时监控、告警处置与作业报表。' },
      { title: '基础设施层', desc: '库房、充电加水点、垃圾倾倒点与网络覆盖按园区条件配套。' },
      { title: '运营保障层', desc: '路线优化、人员培训、备件响应与节假日保障方案。' },
    ],
    timeline: ['现场踏勘与分区规划', '方案设计与评审', '场地配套与路线确认', '设备部署与联调', '试运行与验收', '常态化运营与优化'],
    ops: [
      { title: '7×24 远程监控', desc: '后台实时查看设备状态与视频，异常自动告警。' },
      { title: '节假日保障', desc: '客流高峰前调整作业频次与时段，重点区域加扫。' },
      { title: '培训与移交', desc: '提供操作与应急处置培训，交付作业手册与台账模板。' },
      { title: '数据化考核', desc: '按日/周/月输出作业报表，支撑保洁考核。' },
    ],
  },
  campus: {
    highlights: [
      { value: '5000㎡/h+', label: '单机清洁效率' },
      { value: '24h', label: '可调度作业时长' },
      { value: '450+', label: '核心知识产权' },
      { value: '100+', label: '落地城市' },
    ],
    productSpecs: [
      ['清洁效率', '≥5000 ㎡/h', '园区道路、广场与楼宇周边'],
      ['作业宽度', '最大 1.3 m', '贴边清扫，适配园区步道'],
      ['续航能力', '单次 6 h', '自动回充、自动加水'],
      ['垃圾箱容积', '100 L', '满溢自动倾倒'],
      ['作业模式', 'L4 自主作业', '远程监控 + 异常接管'],
      ['适用场景', '园区道路 / 广场 / 楼宇周边', '按网格分区作业'],
    ],
    compare: {
      leftTitle: '传统物业保洁',
      left: ['保洁人力成本逐年上涨', '室外大面积区域清扫频次不足', '上下班高峰与垃圾清运时段冲突', '质量依赖人工巡检，难量化'],
      rightTitle: '无人化智慧保洁',
      right: ['室外区域全天候循环作业', '错峰清扫，减少人车混行', '作业数据可追溯，便于考核', '人员转向室内与精细保洁'],
    },
    layers: [
      { title: '无人作业层', desc: '清扫车按园区网格作业，覆盖道路、广场与楼宇周边。' },
      { title: '智能调度层', desc: '调度平台统一排班、任务下发、实时监控与报表。' },
      { title: '基础设施层', desc: '工作站、充电加水点、垃圾倾倒点与网络覆盖配套。' },
      { title: '运营保障层', desc: '现场勘察、路线优化、培训移交与持续运营服务。' },
    ],
    timeline: ['需求调研与现场踏勘', '方案设计与评审', '场地配套与路线确认', '设备部署与联调', '试运行与验收', '常态化运营与优化'],
    ops: [
      { title: '7×24 远程监控', desc: '后台实时查看设备状态与视频，异常自动告警。' },
      { title: '快速响应机制', desc: '故障分级响应，常用备件常备，限时到场处置。' },
      { title: '培训与移交', desc: '提供操作与应急处置培训，交付作业手册与台账模板。' },
      { title: '数据化考核', desc: '按日/周/月输出作业报表，支撑物业考核。' },
    ],
  },
  medical: {
    highlights: [
      { value: '7×24h', label: '全天候配送' },
      { value: '多场景', label: '药品 / 标本 / 物资' },
      { value: '自动', label: '呼梯开门与避障' },
      { value: '可追溯', label: '全流程数据记录' },
    ],
    productSpecs: [
      ['配送场景', '药品 / 标本 / 输液 / 被服', '按医院流程配置'],
      ['运行方式', '自主导航 + 自动避障', '支持自动呼梯与开门'],
      ['调度平台', '多机调度与任务管理', '实时位置与状态监控'],
      ['数据能力', '配送全流程可追溯', '对接院内系统按需实施'],
      ['安全能力', '多重避障与急停保护', '人机混行场景安全运行'],
      ['部署方式', '按院区楼层与科室布点', '分阶段上线'],
    ],
    compare: {
      leftTitle: '传统人工配送',
      left: ['护士与工勤人员往返取送耗时', '高峰期电梯拥堵，配送不及时', '夜间与特殊时段运力不足', '配送记录靠人工，难追溯'],
      rightTitle: '医疗机器人配送',
      right: ['7×24h 自动配送，随叫随到', '自动呼梯开门，跨楼层运行', '全流程数据记录，可追溯', '释放医护精力，聚焦临床'],
    },
    layers: [
      { title: '机器人执行层', desc: '配送机器人按科室与楼层任务自主运行，自动避障、呼梯与开门。' },
      { title: '调度平台层', desc: '统一任务调度、多机协同、实时监控与告警处置。' },
      { title: '院内对接层', desc: '按需对接院内信息系统与电梯门禁，打通业务流程。' },
      { title: '运营保障层', desc: '流程调研、点位规划、培训移交与运维保障。' },
    ],
    timeline: ['需求调研与流程梳理', '现场勘察与点位规划', '方案设计与评审', '设备部署与系统联调', '试运行与验收', '常态化运营与优化'],
    ops: [
      { title: '7×24 运行保障', desc: '平台实时监控设备状态与任务执行，异常自动告警。' },
      { title: '快速响应机制', desc: '故障分级响应，常用备件常备，限时到场处置。' },
      { title: '培训与移交', desc: '提供操作、调度与应急处置培训，交付作业手册。' },
      { title: '数据化运营', desc: '输出任务量、时效与故障报表，支撑持续优化。' },
    ],
  },
  patrol: {
    highlights: [
      { value: '7×24h', label: '自主巡检' },
      { value: '多传感', label: '视频 / 传感融合' },
      { value: '自动', label: '路线巡逻与告警' },
      { value: '可追溯', label: '巡检数据留痕' },
    ],
    productSpecs: [
      ['巡检方式', '自主导航按路线巡逻', '支持定时与临时任务'],
      ['感知能力', '视频与传感融合', '异常识别与告警'],
      ['调度平台', '任务下发与实时监控', '告警闭环处置'],
      ['数据能力', '巡检记录可追溯', '报表与台账导出'],
      ['安全能力', '多重避障与急停保护', '人机混行场景安全运行'],
      ['部署方式', '按巡检区域与路线布点', '分阶段上线'],
    ],
    compare: {
      leftTitle: '传统人工巡检',
      left: ['夜间与偏远区域巡检频次不足', '巡检质量依赖个人经验', '记录靠纸质台账，难追溯', '重复性巡查占用大量人力'],
      rightTitle: '智能巡检',
      right: ['7×24h 按计划自主巡逻', '视频与传感融合，异常告警', '巡检数据留痕可追溯', '人员聚焦异常处置'],
    },
    layers: [
      { title: '机器人执行层', desc: '巡检机器人按路线自主巡逻，采集视频与传感数据。' },
      { title: '调度平台层', desc: '统一任务下发、实时监控、告警处置与报表。' },
      { title: '基础设施层', desc: '充电点、网络覆盖与巡检点位配套。' },
      { title: '运营保障层', desc: '路线规划、人员培训、备件响应与持续运营。' },
    ],
    timeline: ['需求调研与现场踏勘', '路线与点位规划', '方案设计与评审', '设备部署与联调', '试运行与验收', '常态化运营与优化'],
    ops: [
      { title: '7×24 运行保障', desc: '平台实时监控设备状态与任务执行，异常自动告警。' },
      { title: '快速响应机制', desc: '故障分级响应，常用备件常备，限时到场处置。' },
      { title: '培训与移交', desc: '提供操作、调度与应急处置培训。' },
      { title: '数据化运营', desc: '输出巡检、告警与处置报表，支撑持续优化。' },
    ],
  },
}

// 需求分类 → 响应策略话术
export const SOLUTION_BY_TAG = {
  作业标准: '按客户作业标准编制分区、分时段作业计划，明确普扫/巡扫/贴边频次与质量检查口径，纳入日常考核。',
  设备配置: '按作业面积、路宽与时段测算车型与数量，配置自动充电、加水、倾倒能力，预留高峰运力弹性。',
  智能管控: '部署调度管理平台，实现任务下发、实时监控、远程接管、告警处置与作业报表一体化。',
  安全合规: '落实限速、避障、急停与保险等安全措施，配合完成车辆备案/路权协调，建立安全应急预案。',
  运维服务: '建立 7×24 远程监控与分级响应机制，常用备件常备，提供培训移交与定期巡检保养。',
  数据对接: '开放标准接口，按客户平台要求对接任务、位置、作业与告警数据，支持报表导出。',
  场地配套: '现场踏勘后明确工作站、充电加水点、垃圾倾倒点与网络覆盖需求，配合完成场地配套。',
  进度验收: '按阶段拆解调研、设计、部署、联调、试运行与验收节点，明确交付物与验收标准。',
  综合要求: '纳入需求响应矩阵逐条闭环，在方案设计、部署实施与运营服务各阶段落实并反馈。',
}

export function normalizeText(text = '') {
  return String(text)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\u3000]/g, (m) => (m === '\u3000' ? ' ' : ' '))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const HEADING_PATTERNS = [
  { re: /^#{1,4}\s+(.{2,60})$/, level: (m) => (m[0].match(/^#+/) || ['#'])[0].length },
  { re: /^第[一二三四五六七八九十百\d]+[章节部分篇]\s*[、.．:：]?\s*(.{0,40})$/, level: () => 1 },
  { re: /^[一二三四五六七八九十]+[、.．]\s*(.{2,40})$/, level: () => 1 },
  { re: /^（[一二三四五六七八九十]+）\s*(.{2,40})$/, level: () => 2 },
  { re: /^\([一二三四五六七八九十]+\)\s*(.{2,40})$/, level: () => 2 },
  { re: /^【\s*(.{2,40}?)\s*】$/, level: () => 1 },
  { re: /^\d+(?:\.\d+)*[、.．]\s*([\u4e00-\u9fa5A-Za-z][^。；！？!?]{1,28})$/, level: (m) => (m[0].match(/\./g) || []).length + 1 },
]

function matchHeading(line) {
  for (const p of HEADING_PATTERNS) {
    const m = p.re.exec(line)
    if (!m) continue
    let title = (m[1] || '').trim().replace(/^\s*[、.．:：]\s*/, '')
    if (!title) continue
    // 排除明显是要求语句的编号行
    if (/[。；;]/.test(title)) continue
    if (/^(需要|需|应|必须|要求|希望|实现|支持|提供|确保|保证)/.test(title) && !/^(项目|建设|服务|总体|实施|运维|效益|报价|公司|需求|现状|目标|背景|方案|系统|技术|设备|作业|安全)/.test(title)) continue
    return { title: title.replace(/[：:]\s*$/, ''), level: typeof p.level === 'function' ? p.level(m) : p.level }
  }
  return null
}

export function splitSections(text) {
  const lines = normalizeText(text).split('\n')
  const sections = []
  const lead = { title: '', level: 0, lines: [] }
  let cur = lead
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) {
      if (cur.lines.length && cur.lines[cur.lines.length - 1] !== '') cur.lines.push('')
      continue
    }
    const h = line.length <= 46 ? matchHeading(line) : null
    if (h) {
      cur = { title: h.title, level: h.level, lines: [] }
      sections.push(cur)
    } else {
      cur.lines.push(line)
    }
  }
  return { lead, sections }
}

function sentencesOf(lines = []) {
  const out = []
  for (const line of lines) {
    const clean = line.trim()
    if (!clean) continue
    const byPunct = clean.split(/(?<=[。；;！!？?])\s*/)
    for (const s of byPunct) {
      const t = s.replace(/^[\-–—•·●▪○\d]+[、.．)）]\s*/, '').trim()
      if (t.length >= 6) out.push(t)
    }
  }
  return out
}

function firstClause(sentence, max = 22) {
  const parts = sentence.split(/[，,；;：:]/).map((s) => s.trim()).filter(Boolean)
  let t = parts[0] || sentence
  if (t.length < 6 && parts[1]) t = `${t}，${parts[1]}`
  return t.length > max ? `${t.slice(0, max)}…` : t
}

export function detectDomain(text = '') {
  const t = String(text)
  let best = null
  let bestScore = 0
  for (const d of DOMAINS) {
    let score = 0
    for (const k of d.keywords) {
      const hits = t.split(k).length - 1
      if (hits) score += hits * (k.length >= 3 ? 2 : 1)
    }
    if (score > bestScore) {
      best = d
      bestScore = score
    }
  }
  return best || DOMAINS.find((d) => d.id === 'street')
}

const TAG_RULES = [
  { tag: '数据对接', words: ['接口', 'api', '对接', '数据上报', '上报', '智慧城管', '监管平台', '系统集成', '数据共享', '开放数据'] },
  { tag: '安全合规', words: ['安全', '保险', '事故', '责任', '避障', '急停', '限速', '备案', '牌照', '路权', '合规', '隐私', '等保', '应急预案', '防护'] },
  { tag: '运维服务', words: ['运维', '售后', '响应', '维保', '备件', '培训', '驻场', '故障', '质保', '保养', '巡检记录', '服务承诺', '维护'] },
  { tag: '场地配套', words: ['库房', '工作站', '停车', '充电桩', '充电', '加水', '水电', '网络', '5g', 'wifi', '场地', '坡度', '路宽', '通行净宽', '垃圾房', '垃圾桶', '倾倒点', '配套'] },
  { tag: '进度验收', words: ['工期', '交付', '进度', '验收', '试运行', '上线', '节点', '完成时间', '实施计划', '交付时间', '开工', '竣工'] },
  { tag: '设备配置', words: ['设备', '车辆', '机器人', '清扫车', '车型', '续航', '电池', '容积', '自动回充', '自动倾倒', '配置', '投放', '部署台', '自动驾驶', '具备', '避障', '吹风归集', '自动规划'] },
  { tag: '作业标准', words: ['清扫', '保洁', '洁净', '频次', '普扫', '巡扫', '贴边', '冲洗', '落叶', '积尘', '作业质量', '考核', '覆盖率', '作业时间', '作业标准', '垃圾清运'] },
  { tag: '智能管控', words: ['平台', '调度', '监控', '远程', '报表', 'app', '小程序', '系统', '可视化', '告警', '路线规划', '无人', '智能', '大屏', '台账', '管理平台'] },
]

export function classifyTag(sentence = '') {
  const s = sentence.toLowerCase()
  let best = '综合要求'
  let bestScore = 0
  for (const r of TAG_RULES) {
    let sc = 0
    for (const w of r.words) {
      const hits = s.split(w).length - 1
      if (hits) sc += hits * (w.length >= 3 ? 2 : 1)
    }
    if (sc > bestScore) {
      bestScore = sc
      best = r.tag
    }
  }
  return best
}

function extractMeta(text, sections, domain, fileName = '') {
  const cleanVal = (s) => s.replace(/^[\s:：]+/, '').replace(/[。；;，,]+$/, '').replace(/\s+/g, ' ').trim()
  const pick = (res) => {
    for (const re of res) {
      const m = re.exec(text)
      if (m && m[1] && cleanVal(m[1]).length >= 2) return cleanVal(m[1])
    }
    return ''
  }
  let clientName = pick([
    /(?:客户名称|客户单位|客户|采购人|采购单位|采购方|甲方|项目单位|建设单位|业主单位|使用单位|招标人)\s*[：:]\s*([^\n。；;，,（(]{2,30})/,
  ])
  if (clientName) clientName = clientName.replace(/^(是|为|：|:)/, '').replace(/(的)$/, '').trim()

  let location = pick([
    /(?:项目地点|实施地点|服务地点|作业地点|项目地址|服务区域|实施区域|项目位置)\s*[：:]\s*([^\n。；;，,]{2,30})/,
  ])
  if (!location) {
    const m = /(?:位于|坐落于|地处)\s*([\u4e00-\u9fa5]{2,10}(?:市|区|县|镇|街道)?)/.exec(text)
    if (m) location = m[1]
  }
  if (!location) {
    const m = /([\u4e00-\u9fa5]{2,4}市[\u4e00-\u9fa5]{2,4}区)/.exec(text) || /([\u4e00-\u9fa5]{2,4}(?:区|县))/.exec(text)
    if (m && !/园区|景区|片区|小区|校区|院区/.test(m[1])) location = m[1]
  }

  let date = pick([
    /(?:编制日期|方案日期|汇报日期|编制时间|日期|时间)\s*[：:]\s*(20\d{2}\s*[年./-]\s*\d{1,2}\s*[月./-]?(?:\s*\d{1,2}\s*日)?)/,
    /(20\d{2}\s*年\s*\d{1,2}\s*月(?:\s*\d{1,2}\s*日)?)/,
  ])
  if (date) date = date.replace(/\s+/g, '').replace(/[/-]/g, '.')
  if (!date) date = todayLabel()

  let projectName = pick([
    /(?:项目名称|项目名|方案名称|项目全称|工程名称)\s*[：:]\s*([^\n。；;]{3,60})/,
  ])
  if (!projectName) {
    // 优先取文档首行标题（去掉 markdown #），其次找像项目名的章节标题，排除“项目背景/项目概况”等通用小节
    const first = (text.split('\n').map((s) => s.trim()).find((s) => s && !/^#{0,4}\s*工作表[：:]/.test(s)) || '').replace(/^#+\s*/, '').replace(/^【|】$/g, '')
    const generic = /背景|概况|概述|目标|需求|范围|内容|要求|计划|保障|清单|说明|参数|分析|现状|痛点|预算|验收|原则|标准|服务|建设内容|实施/
    if (first.length >= 4 && first.length <= 40 && /(方案|项目|需求|采购|建设)/.test(first) && (first.length >= 12 || !generic.test(first))) projectName = first
  }
  if (!projectName) {
    const h = sections.find((s) => /(方案|项目)/.test(s.title) && s.title.length >= 6 && !/背景|概况|概述|目标|范围|内容|要求|计划|保障|清单|说明|参数|分析|现状|痛点|预算|验收|原则|标准|服务|实施/.test(s.title))
    if (h) projectName = h.title
  }
  if (!projectName) {
    if (clientName) projectName = `${clientName}${domain.solutionTitle.replace(/^全域/, '')}`
    else projectName = `${location ? location : ''}${domain.solutionTitle}`
  }
  // 文档标题若是“XX项目需求说明/采购需求”等，转为方案标题口吻
  if (projectName) {
    const docSuffix = /(?:项目)?(?:需求说明书?|需求文件|需求文档|采购需求|招标文件|询价文件|用户需求书?|技术需求)$/
    if (docSuffix.test(projectName)) {
      const base = projectName.replace(docSuffix, '').trim()
      projectName = /方案$/.test(base) ? base : `${base}${/项目$/.test(base) ? '' : '项目'}建设方案`
    }
  }

  // 若文中明确提到车型，以文中为准
  let model = domain.model
  const modelM = /(净界\s*S[56]|智赛拉\s*[A-Za-z0-9-]*|智赛洁\s*[A-Za-z0-9-]*)/.exec(text)
  if (modelM) {
    const v = modelM[1].replace(/\s+/g, ' ').trim()
    if (domain.id === 'medical' && /智赛拉/.test(v)) model = v || '智赛拉'
    else if (/净界/.test(v)) model = v
  }
  return { clientName, location, date, projectName, model, domainId: domain.id, domainLabel: domain.label }
}

const PARAM_RULES = [
  { key: 'dailyArea', label: '作业面积', units: ['万平方米', '万㎡', '平方米', '㎡', '平米', 'm²', 'm2'], words: ['作业面积', '清扫面积', '保洁面积', '覆盖面积', '服务面积', '面积'] },
  { key: 'roadLength', label: '覆盖里程', units: ['km', '公里', '千米'], words: ['道路里程', '覆盖道路', '里程', '道路长度', '路线长度', '总长', '长度'] },
  { key: 'fleetSize', label: '部署数量', units: ['台', '辆', '套'], words: ['清扫车', '机器人', '设备', '车辆', '部署', '投放', '配置', '数量', '台'] },
  { key: 'servicePeriod', label: '服务期限', units: ['年', '个月', '天', '日'], words: ['服务期限', '服务期', '合作期', '运营期', '合同期', '工期', '期限', '服务时间'] },
  { key: 'budget', label: '预算金额', units: ['亿元', '万元', '元'], words: ['预算', '投资', '限价', '最高限价', '报价', '金额', '费用'] },
  { key: 'staffCount', label: '现有人工', units: ['人', '名'], words: ['环卫工', '保洁员', '保洁人员', '人员', '人工', '员工', '工人', '现有'] },
  { key: 'runsPerDay', label: '每日趟数', units: ['趟', '次'], words: ['趟', '频次', '每日', '每天', '次数'] },
  { key: 'hoursPerDay', label: '每日作业时长', units: ['小时', 'h'], words: ['作业时长', '每日', '每天', '运行时间', '工作时间', '时长'] },
]

function extractParams(text) {
  const params = []
  const used = new Set()
  const re = /(\d+(?:\.\d+)?)(?:\s*[-–—~至到]\s*(\d+(?:\.\d+)?))?\s*(万平方米|万㎡|亿元|万元|个月|平方米|㎡|平米|m²|m2|公里|km|千米|小时|台|辆|套|人|名|年|天|日|趟|次|元|h)(?![a-zA-Z])/gi
  let m
  while ((m = re.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 28), m.index)
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 6)
    const unitRaw = m[3]
    const unitLower = unitRaw.toLowerCase()
    let value = m[2] ? `${m[1]}–${m[2]} ${unitRaw}` : `${m[1]} ${unitRaw}`
    value = value.replace(/\s+/g, ' ').trim()
    // 过滤明显不属于参数的数值（如 “20 人以上响应”“3 年质保”）
    if (/以上|以下/.test(after)) continue
    if (unitLower === 'h' && !/小时|时长|每天|每日/.test(before + unitRaw)) continue
    if ((unitRaw === '年' || unitRaw === '天' || unitRaw === '日') && /质保|保修|免费|内/.test(after)) continue
    if (unitRaw === '元' && /万元|亿元/.test(text.slice(m.index - 2, m.index + 3))) continue
    const ctx = (before + after).toLowerCase()
    let best = null
    let bestScore = 0
    for (const r of PARAM_RULES) {
      if (used.has(r.key)) continue
      const unitOk = r.units.some((u) => unitLower === u.toLowerCase())
      if (!unitOk) continue
      let sc = 0
      for (const w of r.words) {
        if (ctx.includes(w.toLowerCase())) sc += w.length >= 3 ? 3 : 1
      }
      if (sc > bestScore) {
        bestScore = sc
        best = r
      }
    }
    if (best && bestScore >= 1) {
      used.add(best.key)
      params.push({ key: best.key, label: best.label, value, source: (before.slice(-16) + '【' + m[0] + '】').trim() })
    }
  }
  // 补充键值型参数（非面积/里程等固定口径的表格项）
  const extras = []
  const lineRe = /^([\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9（）()\/·\-]{1,13})\s*[：:]\s*(.{1,26})$/
  for (const line of text.split('\n')) {
    const t = line.trim()
    if (!t || t.includes('|')) continue
    const kv = lineRe.exec(t)
    if (!kv) continue
    const label = kv[1].trim()
    const value = kv[2].trim()
    if (/^(客户|采购人|甲方|项目名称|方案名称|项目地点|实施地点|服务地点|日期|时间|编制|汇报|联系人|电话|邮箱|地址|公司|编制单位|汇报人|工作表)/.test(label)) continue
    if (/[。；;]/.test(value) && value.length > 18) continue
    if (extras.length >= 8) break
    if (params.some((p) => p.label === label)) continue
    extras.push({ key: `extra_${extras.length + 1}`, label, value, source: t })
  }
  return { params, extras }
}

const CUE_RE = /必须|严禁|不得|不低于|不少于|不超过|不高于|不小于|至少|强制|零容忍|100%|需要|需|要求|应当|应|须|确保|保证|满足|达到|实现|支持|具备|覆盖|提供|配合|接受|禁止|避免|保障|允许|建立|实行|配备|设置|希望|期望|建议|倾向|优先|最好|可考虑|力争/
const HARD_CUE_RE = /必须|严禁|不得|不低于|不少于|不超过|不高于|不小于|至少|强制|零容忍|100%/

function splitLongRequirement(s) {
  // 长句包含多个诉求时（如“要求…，需…，支持…”）按逗号拆成多条
  if (s.length <= 60) return [s]
  const cues = s.match(/需|要求|必须|应|支持|提供|不少于|不低于|不超过|确保|具备|建立|配合|禁止|不得/g) || []
  if (cues.length < 2) return [s]
  const parts = s.split(/[，,]/).map((x) => x.trim()).filter((x) => x.length >= 7 && CUE_RE.test(x))
  return parts.length >= 2 ? parts : [s]
}

function extractRequirements(text, sections) {
  const reqs = []
  const seen = new Set()
  const rawSentences = []
  for (const line of text.split('\n')) {
    const t = line.trim()
    if (!t || t.startsWith('#') || t.includes('|')) continue
    for (const s of t.split(/(?<=[。；;！!？?])\s*/)) {
      const c = s.replace(/^[\-–—•·●▪○\d]+[、.．)）]\s*/, '').trim()
      if (c.length >= 8) rawSentences.push(c)
    }
  }
  const allSentences = rawSentences.flatMap(splitLongRequirement)
  for (const s of allSentences) {
    if (s.length < 8 || s.length > 220) continue
    if (/^#/.test(s) || matchHeading(s)) continue
    // 跳过章节小标题残留（如“四、设备配置要求”“5.安全要求”“设备配置要求”）
    if (s.length <= 14 && /(要求|说明|范围|背景|目标|内容|计划|保障|标准|配置|管理|验收|概述|简介|原则|清单|概况)$/.test(s) && !/[，,；;。]/.test(s)) continue
    if (/(客户|采购人|甲方|项目名称|方案名称|项目地点|编制单位|汇报人|联系人)\s*[：:]/.test(s)) continue
    // 纯范围/数量陈述（无祈使或约束词）不算需求
    if (/\d/.test(s) && !HARD_CUE_RE.test(s) && !/需|要求|应|须|必须|至少|建立|支持|具备|确保|配备|提供|满足|实现|不得|禁止/.test(s)) continue
    if (/^(现有|目前|当前|近年来|据统计|项目位于|项目地点|服务范围包括|作业点位包括)/.test(s) && !HARD_CUE_RE.test(s) && !/需|要求|应|须/.test(s)) continue

    let priority = 0
    if (HARD_CUE_RE.test(s)) priority = 3
    else if (/需要|需|要求|应当|应|须|确保|保证|满足|达到|实现|支持|具备|提供|配合|接受|禁止|避免|保障|允许|建立|实行|配备|设置/.test(s)) priority = 2
    else if (/希望|期望|建议|倾向|优先|最好|可考虑|力争/.test(s)) priority = 1
    if (!priority) continue
    // 纯目标/口号句归入 goals，不算硬需求
    if (/^(目标|打造|建成|树立|力争)/.test(s) && !HARD_CUE_RE.test(s) && !/需|要求|必须|应|支持|满足|实现/.test(s)) continue
    const tag = classifyTag(s)
    const title = firstClause(s, 24)
    const key = title.replace(/\s+/g, '')
    if (seen.has(key)) continue
    seen.add(key)
    reqs.push({
      title,
      desc: s.length > 120 ? `${s.slice(0, 118)}…` : s,
      tag,
      priority: priority === 3 ? '高' : priority === 2 ? '中' : '低',
    })
    if (reqs.length >= 16) break
  }
  return reqs
}

function extractPainPoints(sentences) {
  const out = []
  const seen = new Set()
  for (const s of sentences) {
    if (s.length < 10 || s.length > 160) continue
    if (!/目前|现状|现有|当前|存在|痛点|问题|困难|挑战|不足|效率低|成本高|招工难|老龄化|投诉|隐患|压力|负担|难以|无法|不及时|盲区|人手|流失|强度大|风险高|依靠人工|依赖人工/.test(s)) continue
    if (!/目前|现状|现有|当前|存在|痛点|困难|挑战|不足|效率低|成本高|招工难|老龄化|投诉|隐患|压力|负担|难以|无法|不及时|盲区|人手不足|流失|强度大|风险高/.test(s)) {
      // “问题”只认现状类表达，排除“问题整改率”“解决问题”等要求句
      if (!/存在的问题|主要问题|问题突出|问题在于/.test(s)) continue
    }
    // 要求句 / 措施句不是痛点
    if (/^(建立|实行|制定|需|要求|应|必须|供应商|项目|设备|系统|平台|为提升|为加强)/.test(s)) continue
    if (/应|需|必须|要求|支持|具备|提供|落实|建立/.test(s) && !/目前|现状|痛点|困难|挑战|不足|投诉|隐患|难以|无法|不及时|效率低|成本高|招工难|老龄化|压力|负担|盲区|流失|风险高|主要依靠|依赖人工/.test(s)) continue
    if (/考核机制|整改率|需提供|应提供|必须落实/.test(s)) continue
    const title = firstClause(s, 20)
    if (seen.has(title)) continue
    seen.add(title)
    out.push({ title, desc: s })
    if (out.length >= 6) break
  }
  return out
}

function extractGoals(sentences, reqTitles) {
  const out = []
  const seen = new Set()
  for (const s of sentences) {
    if (s.length < 8 || s.length > 160) continue
    if (!/目标|打造|建成|实现|提升|降低|减少|达到|形成|构建|创建|树立|示范|标杆|力争|提高/.test(s)) continue
    const title = firstClause(s, 20)
    if (seen.has(title) || reqTitles.has(title)) continue
    seen.add(title)
    out.push({ title, desc: s })
    if (out.length >= 6) break
  }
  return out
}

function extractScope(sections) {
  const out = []
  const seen = new Set()
  const sc = sections.filter((s) => /服务内容|作业内容|建设内容|采购内容|工作内容|实施范围|服务范围|需求内容|项目概况|项目背景|建设目标/.test(s.title))
  for (const sec of sc) {
    for (const s of sentencesOf(sec.lines)) {
      const t = s.replace(/^[•·\-\d]+[、.．)）]\s*/, '').trim()
      if (t.length < 6 || t.length > 80) continue
      const key = firstClause(t, 24)
      if (seen.has(key)) continue
      seen.add(key)
      out.push(t)
      if (out.length >= 8) break
    }
  }
  return out
}

function extractBackground(lead, sections) {
  const sec = sections.find((s) => /项目背景|背景|项目概况|总体概况|需求概述|项目简介/.test(s.title))
  const lines = sec ? sec.lines : lead.lines
  const out = []
  for (const s of sentencesOf(lines)) {
    if (s.length < 8) continue
    out.push(s)
    if (out.length >= 4) break
  }
  return out
}

export function extractPoints(text, meta) {
  const pts = []
  const add = (raw) => {
    let n = String(raw)
      .replace(/^[•·\-\d]+[、.．)）]\s*/, '')
      .replace(/共\s*\d+\s*个?.*$/, '')
      .replace(/等\s*\d*\s*个?.*$/, '')
      .replace(/[。；;]$/, '')
      .trim()
    if (n.length < 2 || n.length > 14) return
    if (/\d|约|km|㎡|平方米|公里|面积|里程|预算|万元|期限|服务期|人工/.test(n)) return
    if (/^(包括|覆盖|涉及|位于|分布在|主要|其中|范围为)/.test(n)) return
    if (!/路|街|道|巷|广场|公园|园|区|片|楼|栋|站|口|村|镇|湖|山|河|中心|院|校区|场|馆|厦|城|段/.test(n)) return
    if (pts.includes(n)) return
    pts.push(n)
  }
  const collect = (lines, strict) => {
    for (const line of lines) {
      const t = line.trim()
      if (!t) continue
      const isStrict = /点位|布点|站点|作业组团|作业路段|路线包括|路段包括|分布于/.test(t)
      if (strict && !isStrict) continue
      if (!strict && isStrict) continue
      if (!strict && !/覆盖|包括|涉及|范围|片区|路段|分布在|位于/.test(t)) continue
      let body = t.replace(/^[•·\-\d]+[、.．)）]\s*/, '')
      const idx = body.search(/(?:包括|覆盖|涉及|分布于|点位[:：]|路段[:：]|范围为|位于)\s*/)
      if (idx >= 0) {
        const seg = body.slice(idx)
        const afterColon = seg.replace(/^[^：:]{0,10}[：:]\s*/, '')
        body = afterColon && afterColon !== seg ? afterColon : seg.replace(/^(包括|覆盖|涉及|分布于|范围为|位于)\s*/, '')
      }
      for (const p of body.split(/[、，,；;。]/)) add(p)
      if (pts.length >= 8) break
    }
  }
  // 先找“点位/组团/路段”等明确行，再退回范围类描述
  collect(text.split('\n'), true)
  if (pts.length < 2) collect(text.split('\n'), false)
  if (!pts.length) {
    pts.push(meta.clientName || '项目片区')
    if (/环卫|清扫|保洁/.test(meta.domainLabel)) pts.push('设备补给点', '垃圾倾倒点', '监控中心')
    else if (/医疗/.test(meta.domainLabel)) pts.push('护士站', '药房 / 静配中心', '检验科 / 病区')
    else pts.push('作业起点', '补给点', '管理端')
  }
  return pts.slice(0, 8)
}

// 从 Markdown 表格中提取可用于规则分析的干净行：键值项进参数，含约束词的单元格进需求
export function tableAnalysisLines(text = '') {
  const blocks = []
  let cur = null
  for (const raw of String(text).split('\n')) {
    const t = raw.trim()
    if (/^\|[\s|:-]+\|$/.test(t)) continue
    if (t.startsWith('|') && t.endsWith('|')) {
      const cells = t.slice(1, -1).split('|').map((c) => c.trim())
      if (!cur) cur = { header: cells, rows: [] }
      else cur.rows.push(cells)
    } else if (cur) {
      blocks.push(cur)
      cur = null
    }
  }
  if (cur) blocks.push(cur)
  const lines = []
  for (const b of blocks) {
    for (const row of b.rows) {
      row.forEach((cell, i) => {
        const v = String(cell || '').trim()
        if (!v) return
        const h = String(b.header?.[i] || '').trim()
        const generic = !h || /^列\d+$/.test(h) || /备注|说明|要求|需求|内容/.test(h)
        if (generic && /需|应|须|必须|不低于|至少|支持|具备|确保|提供|满足/.test(v)) lines.push(v.slice(0, 120))
        else if (h && !/^列\d+$/.test(h)) lines.push(`${h}：${v.slice(0, 60)}`)
      })
    }
  }
  return lines
}

/**
 * 主入口：分析需求文档
 * @param {string} rawText 文档纯文本（可含 Markdown 表格，来自 .docx 或导入的 .xlsx/.csv）
 * @param {{ fileName?: string, imageCount?: number }} opts
 */
/** 根据资料/页码标记定位一条需求的出处 */
function sourceBefore(text = '', needle = '') {
  const s = String(text || '')
  const key = String(needle || '').slice(0, 16)
  const pos = key ? s.indexOf(key) : -1
  const head = pos >= 0 ? s.slice(0, pos) : s
  let fileName = ''
  let page = ''
  for (const m of head.matchAll(/【资料：([^】]+)】|【PDF 第\s*(\d+)\s*页】|（PPT 第\s*(\d+)\s*页）/g)) {
    if (m[1]) { fileName = m[1]; page = '' }
    else if (m[2]) page = `PDF 第 ${m[2]} 页`
    else if (m[3]) page = `PPT 第 ${m[3]} 页`
  }
  if (pos < 0) page = ''
  return [fileName, page].filter(Boolean).join(' · ')
}

export function analyzeDocument(rawText, opts = {}) {
  const text = normalizeText(rawText)
  if (text.length < 20) throw new Error('文档内容过短，至少需要 20 个字才能分析')
  const domain = detectDomain(text)
  const preset = DOMAIN_PRESETS[domain.id] || DOMAIN_PRESETS.street
  const { lead, sections } = splitSections(text)
  const meta = extractMeta(text, sections, domain, opts.fileName || '')
  const sentences = sentencesOf(text.split('\n'))
  const tableLines = tableAnalysisLines(text)
  const analysisText = tableLines.length ? `${text}\n${tableLines.join('\n')}` : text
  const { params, extras } = extractParams(analysisText)
  const requirements = extractRequirements(analysisText, sections)
  const painPoints = extractPainPoints(sentences)
  const reqTitles = new Set(requirements.map((r) => r.title))
  const goals = extractGoals(sentences, reqTitles)
  const scope = extractScope(sections)
  const background = extractBackground(lead, sections)
  const points = extractPoints(text, meta)

  const paramMap = Object.fromEntries(params.map((p) => [p.key, p.value]))
  const stats = []
  if (paramMap.fleetSize) stats.push({ value: paramMap.fleetSize, label: '部署设备', desc: meta.model, key: 'fleetSize' })
  if (paramMap.dailyArea) stats.push({ value: paramMap.dailyArea, label: '作业面积', desc: '按文档提取', key: 'dailyArea' })
  if (paramMap.roadLength) stats.push({ value: paramMap.roadLength, label: '覆盖里程', desc: '按现场测线复核', key: 'roadLength' })
  if (paramMap.servicePeriod) stats.push({ value: paramMap.servicePeriod, label: '服务期限', desc: '按合同约定', key: 'servicePeriod' })
  if (paramMap.runsPerDay) stats.push({ value: paramMap.runsPerDay, label: '每日趟数', desc: '按排班执行', key: 'runsPerDay' })
  if (paramMap.hoursPerDay) stats.push({ value: paramMap.hoursPerDay, label: '每日作业时长', desc: '错峰安排', key: 'hoursPerDay' })
  if (paramMap.staffCount) stats.push({ value: paramMap.staffCount, label: '现有人工', desc: '现状数据', key: 'staffCount' })
  if (paramMap.budget) stats.push({ value: paramMap.budget, label: '预算金额', desc: '来自需求文档', key: 'budget' })

  for (const p of params) {
    const src = sourceBefore(text, p.source || p.value)
    if (src) p.source = [src, String(p.source || '').slice(0, 16)].filter(Boolean).join(' · ')
  }
  for (const e of extras) {
    const src = sourceBefore(text, e.value)
    if (src) e.source = src
  }
  for (const r of requirements) {
    const src = sourceBefore(text, r.desc || r.title)
    if (src) r.source = src
  }

  const warnings = []
  if (!sections.length) warnings.push('未识别到明显的章节标题，已按段落与语句进行抽取；建议在文档中使用“一、二、三”或“1. 2.”等标题。')
  if (!requirements.length) warnings.push('未识别到明确的需求句（含“需/应/必须/不低于”等），可在确认页手动补充。')
  if (!params.length) warnings.push('未识别到带单位的量化参数（面积/里程/台数/期限等），可用“填写项目信息”补充。')
  if (!background.length) warnings.push('未识别到“项目背景/项目概况”段落，将用需求要点自动概括背景。')

  return {
    meta: {
      ...meta,
      docTitle: lead.lines.find(Boolean) || sections[0]?.title || '',
      fileName: opts.fileName || '',
      domainId: domain.id,
      domainLabel: domain.label,
    },
    domain,
    preset,
    stats,
    params,
    extras,
    requirements,
    painPoints,
    goals,
    scope,
    background,
    sections: sections.map((s) => ({ title: s.title, level: s.level, bullets: sentencesOf(s.lines).slice(0, 10) })),
    points,
    coverage: {
      chars: text.length,
      sections: sections.length,
      requirements: requirements.length,
      params: params.length + extras.length,
      painPoints: painPoints.length,
      goals: goals.length,
    },
    warnings,
  }
}
