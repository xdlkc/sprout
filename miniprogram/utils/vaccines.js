// 国家免疫规划疫苗儿童免疫程序（2026年版），乙脑采用减毒活疫苗程序。
// https://www.ndcpa.gov.cn/jbkzzx/c100013/common/content/content_2073002930292035584.html
// https://weekly.chinacdc.cn/en/article/doi/10.46234/ccdcw2026.221
const doses = [
  [0, '乙肝', 1],
  [0, '卡介苗', 1],
  [1, '乙肝', 2],
  [2, '脊灰', 1],
  [2, '百白破', 1],
  [3, '脊灰', 2],
  [4, '脊灰', 3],
  [4, '百白破', 2],
  [6, '乙肝', 3],
  [6, '百白破', 3],
  [6, 'A群流脑', 1],
  [8, '麻腮风', 1],
  [8, '乙脑减毒活疫苗', 1],
  [9, 'A群流脑', 2]
].map(([month, name, dose]) => ({
  id: name + '-' + dose,
  month,
  name,
  dose,
  age: month ? month + '月龄' : '出生'
}))
const names = [
  ...new Set(doses.map((d) => d.name).concat(['五联', '13价肺炎', '轮状病毒', '乙脑灭活疫苗', '其他']))
]
function checklist(baby) {
  const { dateKey } = require('./date')
  return doses.map((d) => {
    const record = baby.records.find((r) => r.type === 'health' && r.sub === '打针疫苗' && r.dose === d.id)
    const date = record ? dateKey(record.at) : baby.checked[d.id] || ''
    return { ...d, date, done: Boolean(date), recordId: record ? record.id : '' }
  })
}
module.exports = { doses, names, checklist }
