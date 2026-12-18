export function commonFields({ clientLabel = '客户 / 项目名称', clientPlaceholder = '例如：XX街道', projectName = '' } = {}) {
  return [
    { key: 'clientName', label: clientLabel, default: '', placeholder: clientPlaceholder, group: '基础信息' },
    { key: 'projectName', label: '方案标题（封面主标题）', default: projectName, placeholder: '例如：全域无人化环卫保洁建设方案', group: '基础信息' },
    { key: 'company', label: '编制单位', default: '广州赛特智能科技有限公司', group: '基础信息' },
    { key: 'author', label: '汇报人 / 部门', default: '售前解决方案工程师', group: '基础信息' },
    { key: 'date', label: '汇报日期（留空用今天）', default: '', placeholder: '例如：2026年12月', group: '基础信息' },
  ]
}
