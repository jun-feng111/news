// 个人网站可编辑配置：修改这里即可替换首页身份信息与行业分析内容。
// 所有对外数字均标注“公司公开口径”，售前使用时请以招标文件/合同为准。

export const profile = {
  name: '你的姓名',
  role: '售前解决方案工程师',
  company: '广州赛特智能科技有限公司',
  location: '广州',
  tagline: '把机器人技术，翻译成客户听得懂、买得下、落得地的方案。',
  intro:
    '聚焦智慧医疗与智慧环卫两大场景，负责需求诊断、方案设计、技术交流、标书支撑与交付边界把控。这个站点是我的行业情报工作台：一边沉淀方案能力，一边跟踪每天的国家与行业政策。',
  email: 'your.name@example.com',
}

export const businessLines = [
  {
    id: 'medical',
    icon: '🏥',
    name: '智赛拉 · 医疗服务机器人',
    summary: '覆盖院内物资配送、环境消杀与感控，面向医院后勤、药学、院感与信息科。',
    scenes: ['中心药房 → 病区药品/输液配送', '静配中心、手术室、耗材配送', '检验标本跨楼层流转', '环境消杀与感控'],
    value: ['减少人工配送频次与交叉感染风险', '物资流转可追溯、可调度', '释放护理与后勤人力'],
    proof: '公司公开口径：已落地全国 300+ 家大型医院，覆盖 95% 以上院内物资流转场景（官网/白皮书）。',
    source: 'https://www.saiterobot.com/abouts.html',
    sourceLabel: '赛特智能 · 公司简介',
  },
  {
    id: 'sanitation',
    icon: '🧹',
    name: '智赛洁 · 无人驾驶清扫车',
    summary: '面向市政环卫、园区、校园、景区与背街小巷的低速无人驾驶清扫解决方案。',
    scenes: ['城市广场与公园景区', '住宅小区、科技/工厂园区', '校园与医院室外区域', '人行道、辅道与背街小巷'],
    value: ['全域无人化作业，效率较传统模式提升（公司口径 40%+）', '降低一线环卫用工与管理难度', '可在封闭/半封闭到开放道路场景落地'],
    proof: '公司公开口径：落地超 100 座城市、应用案例超 1000 个，获多地智能网联汽车道路测试牌照（官网/白皮书）。',
    source: 'https://www.saiterobot.com/saite-whitepaper.pdf',
    sourceLabel: '赛特智能 · 产品白皮书',
  },
]

export const presalesSteps = [
  { step: '01', title: '场景诊断', desc: '画清动线、楼层、电梯/门禁接口、峰值任务量与人车混行风险，先判适配边界。' },
  { step: '02', title: '方案设计', desc: '按客户角色拆解价值：院感看安全、后勤看人力、信息科看集成、财务看 ROI。' },
  { step: '03', title: '技术答疑', desc: '准备定位导航、调度、安全冗余、数据安全与运维体系的标准问答库。' },
  { step: '04', title: '标书支撑', desc: '资质、检测报告、同类案例、参数响应表与偏离表逐条核对，不写无法交付的承诺。' },
  { step: '05', title: '交付边界', desc: '明确施工改造、接口开放、培训、维保与租赁/采购模式，减少后期扯皮。' },
]

export const customerQuestions = [
  { role: '医院后勤/设备科', care: '能不能少人？出了故障谁来处理？', answer: '用任务量、人力替代模型和运维响应 SLA 讲清收益。' },
  { role: '院感科', care: '消毒是否达标？配送会不会交叉污染？', answer: '拆开消杀方式与物资流转路径，提供可追溯记录与院感合规材料。' },
  { role: '信息科', care: '能否接入 HIS/SPD/后勤系统？数据在哪？', answer: '先确认接口协议、部署边界与数据安全责任，避免口头承诺集成。' },
  { role: '环卫/城管/园区', care: '开放道路是否合规？复杂场景能不能跑？', answer: '按场景选型，说明测试牌照、安全机制与已落地同类点位。' },
]

// 政策脉络：与售前方案最相关的政策基线，供行业分析页与政策日报展示。
// scope：国内 / 国际
export const policyBaseline = [
  {
    date: '2023-01',
    scope: '国内',
    org: '工信部等十七部门',
    title: '《“机器人+”应用行动实施方案》',
    url: 'https://www.miit.gov.cn/cms_files/filemanager/1226211233/attach/202212/f607e97accc2440b8700e695491e733e.pdf',
    impact: '明确医疗健康、商贸物流、养老服务为机器人重点应用方向。',
    action: '标书政策依据页常备；讲“医院物流/消毒机器人”时引用医疗健康方向。',
  },
  {
    date: '2025-08',
    scope: '国内',
    org: '国务院',
    title: '《关于深入实施“人工智能+”行动的意见》（国发〔2025〕11号）',
    url: 'https://www.gov.cn/zhengce/content/202508/content_7037861.htm',
    impact: '推动智能机器人在物流、医疗、民生等场景规模化应用。',
    action: '用于客户高层汇报的行业趋势页，强调“场景牵引、安全可控”。',
  },
  {
    date: '2025-11',
    scope: '国内',
    org: '国家卫生健康委等五部门',
    title: '《关于促进和规范“人工智能+医疗卫生”应用发展的实施意见》',
    url: 'https://www.nhc.gov.cn/guihuaxxs/c100133/202511/d1a42ae835c743b9b3e83ac0253c3e9f.shtml',
    impact: '提出医院物流、药房、手术室智能管理；支持国产智能医疗装备首台（套）应用。',
    action: '医疗线售前重点政策：直接对应院内物流与智能管理场景，注意“规范、安全”表述。',
  },
  {
    date: '2025-12',
    scope: '国内',
    org: '工信部等八部门',
    title: '《“人工智能+制造”专项行动实施意见》',
    url: 'https://www.nda.gov.cn/sjj/zwgk/zcfb/0112/20260107214358696030895_pc.html',
    impact: '到 2027 年推广 500 个典型应用场景，培育“懂智能、熟行业”的赋能服务商。',
    action: '制造园区无人清扫方案可引用；强调公司制造基地与场景落地能力。',
  },
  {
    date: '2026-03',
    scope: '国内',
    org: '工信部等十部门',
    title: '《人工智能科技伦理审查与服务办法（试行）》',
    url: 'https://www.gov.cn/zhengce/zhengceku/202604/content_7064646.htm',
    impact: 'AI 项目需更重视伦理审查、数据安全与风险分级。',
    action: '技术交流中主动准备数据合规说明，避免客户把“智能”理解成不可控。',
  },
  {
    date: '2026-07',
    scope: '国内',
    org: '工信部组织制定 / 市场监管总局、国家标准委发布',
    title: '《智能网联汽车 自动驾驶系统安全要求》强制性国家标准（GB 44721—2026）',
    url: 'https://www.miit.gov.cn/jgsj/zbys/qcgy/art/2026/art_a1d2072374884287b67048a77560014e.html',
    impact: '首部覆盖 L3/L4 级自动驾驶的强制性国标，2027-07-01 实施；明确全生命周期安全、最小风险策略与人机交互要求。',
    action: '无人清扫车涉自动驾驶合规时，作为功能安全与安全员/远程接管机制设计的引用依据。',
  },
  {
    date: '2026-11',
    scope: '国内',
    org: '住房城乡建设部等九部门',
    title: '《关于实施“人工智能+城市治理”行动的意见》（建办〔2026〕71号）',
    url: 'https://www.nda.gov.cn/sjj/zwgk/zcfb/1202/20261202193631146753972_pc.html',
    impact: '明确发展环卫机器人、居家机器人等个性化服务应用，推动机器人在城市安全、应急救援等领域规模化应用。',
    action: '智赛洁线对接城管/环卫客户的核心政策依据，可支撑“人工智能+城市治理”整体方案叙事。',
  },
  {
    date: '2026-12',
    scope: '国内',
    org: '工信部等九部门',
    title: '《国家人形机器人产业标准体系建设指南（2026版）》',
    url: 'https://www.miit.gov.cn/jgsj/kjs/wjfb/art/2026/art_07ac797da30e4e739883264e1f5e65be.html',
    impact: '到 2028 年完成至少 100 项关键标准，覆盖整机与系统、应用、安全伦理等六类标准方向。',
    action: '讲机器人产业趋势与公司合规准备时引用；关注后续医疗/环卫场景应用标准立项。',
  },
  {
    date: '2024-08',
    scope: '国际',
    org: '欧盟（EU）',
    title: '《欧盟人工智能法案》（Regulation (EU) 2024/1689）',
    url: 'https://eur-lex.europa.eu/eli/reg/2024/1689/oj',
    impact: '全球首部全面 AI 监管法规，按风险分级监管；医疗与公共场景 AI 归入高风险重点审查。',
    action: '面向外资医院或出海项目时，主动说明风险分级、数据治理与人工监督机制；标书合规章节可引用。',
  },
  {
    date: '2023-06',
    scope: '国际',
    org: '欧盟（EU）',
    title: '《欧盟机械法规》（Regulation (EU) 2023/1230）',
    url: 'https://eur-lex.europa.eu/eli/reg/2023/1230/oj',
    impact: '2027 年起替代机械指令，覆盖带 AI 安全功能的机器与机器人，强化网络安全与自主设备要求。',
    action: '出口欧盟 / 外资项目提前核对 CE 认证与安全功能文档；无人清扫车按机械 + 道路车辆双线准备。',
  },
  {
    date: '2020-05',
    scope: '国际',
    org: '世界卫生组织（WHO）',
    title: '《全球数字健康战略 2020–2025》',
    url: 'https://www.who.int/publications/i/item/9789240020924',
    impact: '推动成员国建设数字健康基础设施、数据治理与互操作标准。',
    action: '医疗线高层交流引用“数字健康”国际语境，强调数据接口与安全治理。',
  },
  {
    date: '持续更新',
    scope: '国际',
    org: '美国 FDA',
    title: 'AI 医疗设备（AI-Enabled Medical Devices）监管指南',
    url: 'https://www.fda.gov/medical-devices/software-medical-device-samd/artificial-intelligence-enabled-medical-devices',
    impact: '以 SaMD 框架管理 AI/ML 医疗器械，关注上市前审查与算法变更控制。',
    action: '涉及出口或外资医院客户时，准备算法变更管理与临床验证说明。',
  },
]
