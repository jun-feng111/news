// 演讲备注（口播稿）：AI 大纲页优先用模型生成的 speakerNotes，其余按页面结构生成规则稿。
// 导出的 PPTX 中会写入 PowerPoint「备注」区域，方便售前现场讲解。

function s(value, max = 200) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max)
}

function join(...parts) {
  return parts.filter(Boolean).join('')
}

function bulletLines(items, max = 4) {
  return (items || [])
    .slice(0, max)
    .map((it) => (typeof it === 'string' ? s(it, 30) : s(it?.title || it?.desc, 30)))
    .filter(Boolean)
}

/**
 * 生成单页演讲备注
 * @param {object} page 页面对象
 * @param {{ projectName?: string, clientName?: string, sectionLabel?: string, pageNo?: number, total?: number }} ctx
 * @returns {string} 备注文本
 */
export function buildSpeakerNotes(page, ctx = {}) {
  if (!page) return ''
  if (page.speakerNotes) return s(page.speakerNotes, 400)

  const project = s(ctx.projectName || ctx.vars?.projectName || '本项目', 24)
  const client = s(ctx.clientName || ctx.vars?.clientName || '客户', 24)
  const lead = s(page.lead, 60)
  const title = s(page.title, 30)
  const items = page.items || []
  const intro = lead ? `${lead}。` : ''

  switch (page.layout) {
    case 'cover':
      return join(
        `各位领导、各位同事，大家好。今天汇报的是${project}`,
        client && client !== '客户' ? `，面向${client}` : '',
        '的整体解决方案。',
        `（${(page.highlights || []).slice(0, 3).map((h) => `${s(h.label, 12)}${s(h.value, 12)}`).join('、')}）`,
        '下面从需求理解、方案设计到实施保障，向各位做一次完整汇报。',
      )
    case 'toc':
      return `本次汇报分为${(items || []).length}个部分：${bulletLines(items, 6).join('、')}。我们重点讲清需求怎么接、方案怎么落、风险怎么控。`
    case 'section':
      return `接下来进入「${title}」这一部分。${s(page.subtitle, 50)}。请各位重点关注本部分与项目目标直接相关的内容。`
    case 'bullets':
      return join(intro, `本页围绕「${title}」展开，重点有${items.length}点：`, bulletLines(items).join('；'), '。讲解时建议结合客户现状逐条对应，突出与我们方案直接相关的部分。')
    case 'cards':
      return join(intro, `这一页把「${title}」拆成${items.length}个方面：`, bulletLines(items).join('、'), '。可以先讲整体框架，再按客户最关心的1到2项展开细节。')
    case 'stats':
      return join(intro, `关键数据集中体现在「${title}」：`, (items || []).slice(0, 4).map((it) => `${s(it.label, 12)}${s(it.value, 14)}`).join('、'), '。这些数字请以招标文件和最终合同口径为准。')
    case 'compare':
      return join(intro, `通过「${title}」的对比可以看到，传统方式在${s(page.left?.title, 14)}上存在局限，而我们的方案在${s(page.right?.title, 14)}上更有优势。`, `重点讲${(page.right?.items || []).slice(0, 2).map((x) => s(x, 16)).join('、')}，其余作为补充。`)
    case 'timeline':
      return join(intro, `实施节奏按「${title}」推进，共${(page.steps || []).length}个阶段：`, (page.steps || []).slice(0, 6).map((x, i) => `第${i + 1}步${s(x.title, 12)}`).join('，'), '。这里要强调交付边界和双方配合事项，避免后期误解。')
    case 'table':
      return join(intro, `这一页用表格梳理「${title}」，共${(page.rows || []).length}条。`, `重点核对：${(page.rows || []).slice(0, 2).map((r) => s(r?.[0], 16)).join('、')}。`, '汇报时按客户角色挑选对应条目，技术条目给技术负责人，商务条目给采购与领导。')
    case 'map':
      return join(intro, `这是「${title}」的点位示意。`, `共标注${(page.points || []).length || '若干'}个点位，路线为方案阶段规划。`, '讲解时说明这是初步踏勘结果，最终点位与路线以现场复测和客户确认版本为准。')
    case 'gallery':
      return join(intro, '这一页展示项目相关现场与产品资料。', '请结合图片讲清适用场景、设备形态和与环境的关系，不要只念图片说明。')
    case 'imageText':
    case 'imageLeft':
      return join(intro, `配合配图说明「${title}」：`, bulletLines(items, 3).join('；'), '。图片用于辅助理解，讲清与客户需求对应关系即可。')
    case 'closing':
      return `方案汇报到此结束。感谢各位的时间和反馈。下一步我们可以就${project}的点位复核、接口边界和商务模式做专项对接，欢迎随时交流。`
    default:
      return join(intro, `本页主题是「${title}」。`, bulletLines(items, 3).join('；'), '。')
  }
}
