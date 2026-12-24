// Reference windows for planning, never appointments. Sources and week boundaries:
// docs/design/README.md, 孕周产检提醒. End offsets are inclusive.
const { shift, prettyDay } = require('./date')
const { gestation } = require('./care')

const checks = [
  ['book', 0, 13 * 7 - 1, '孕 13 周前', '社区建册与首次产检',
    '联系居住地社区卫生服务中心或乡镇卫生院，建立《母子健康手册》并安排首次产检。'],
  ['early', 6 * 7, 9 * 7 - 1, '孕 6–8 周', '早孕 B 超',
    '向产科咨询首次 B 超时间，了解妊娠位置和胚胎发育情况。'],
  ['nt', 11 * 7, 14 * 7 - 1, '孕 11 周至 13 周 6 天', 'NT 超声',
    '提前预约早孕期超声，测量胎儿颈项透明层，和医生确认产前筛查方案。'],
  ['serum', 15 * 7, 21 * 7 - 1, '孕 15 周至 20 周 6 天', '中期血清学筛查',
    '和医生核对已做的筛查及结果，确认是否需要中期唐筛。'],
  ['anatomy', 20 * 7, 25 * 7 - 1, '孕 20 周至 24 周 6 天', '系统超声（大排畸）',
    '提前联系有资质的产前筛查机构，预约胎儿结构筛查。'],
  ['glucose', 24 * 7, 28 * 7, '孕 24–28 周', '糖耐量检查',
    '和医生确认妊娠期糖尿病筛查安排，向医院问清检查前的饮食要求。'],
  ['growth', 28 * 7, 33 * 7 - 1, '孕 28–32 周', '胎儿生长评估',
    '与医生确认孕晚期超声时间，了解胎儿生长、胎位及羊水情况。'],
  ['monitor', 32 * 7, 36 * 7 - 1, '孕 32–35 周', '确认复诊和胎心监护',
    '问清下次复诊日期，以及何时开始胎心监护。具体频率因人而异。'],
  ['gbs', 35 * 7, 38 * 7 - 1, '孕 35–37 周', '咨询 B 族链球菌筛查',
    '向分娩医院确认是否需要筛查、采样时间和取报告方式。'],
  ['term', 36 * 7, 40 * 7 - 1, '孕 36 周起', '临近分娩的产检',
    '通常每周复诊，按医嘱确认下一次产检、分娩评估和入院路线。'],
  ['due', 40 * 7, null, '孕 40 周起', '预产期随访',
    '尚未分娩请及时联系产科，确认复查和分娩计划。']
]

function title(id) {
  return checks.find(row => row[0] === id)?.[4]
}

function forDay(day, age) {
  if (day < age.start || age.weeks >= 42) return ''
  const elapsed = age.weeks * 7 + age.days
  return checks.filter(([, first, last]) => elapsed >= first && (last === null || elapsed <= last))
    .map(row => row[4]).join('、')
}

function guide(due, today, visits) {
  const age = gestation(due, today)
  const rows = checks.map(([id, first, last, weeks, name, detail]) => {
    const from = shift(age.start, first)
    const end = last === null ? '' : shift(age.start, last)
    const past = !!end && today > end
    const future = today < from
    const visit = visits.find(v => v.checkId === id)
    const result = visit ? visit.archived || visit.day < today : past
    const dates = id === 'book' ? prettyDay(shift(end, 1)) + '前建册'
      : prettyDay(from) + (end ? ' – ' + prettyDay(end) : '起')
    return {
      id, name, detail, weeks, dates, past, future, from, end,
      day: visit?.day || (future ? from : past ? end : today),
      visitId: visit?.id || '', result,
      action: visit ? visit.archived ? '已记录' : result ? '补记结果' : '已安排'
        : past ? '补记结果' : '记预约'
    }
  })
  const current = rows.filter(r => !r.past && !r.future)
  // Keep the time-sensitive scan visible while the longer registration window overlaps.
  if (current.length > 1 && current[0].id === 'book') current.push(current.shift())
  const next = rows.find(r => r.future)
  const focus = next ? [...current, next] : current
  const frequency = age.weeks < 13 ? '尽早向分娩医院咨询建档时间'
    : age.weeks < 28 ? '通常每 4 周产检一次'
    : age.weeks < 36 ? '通常每 2 周产检一次'
    : age.weeks < 40 ? '通常每周产检一次' : '请与产科确认复查计划'
  return { rows, focus, frequency, label: age.label, primary: focus.find(r => !r.visitId) || focus[0] }
}

module.exports = { guide, title, forDay }
