const care = require('./care')
const store = require('./store')
const calendar = require('./care-calendar')
const { dateKey, timeKey, shift, validDay, epoch } = require('./date')

// Only unambiguous, fully timed observations can supplement a completed reply.
// Reject the whole clause on any unmatched text, including plans and questions.
function explicit(text, stage) {
  if (!text || /[?？]|昨天|明天|打算|建议|如果/.test(text)) return []
  const result = []
  for (const clause of text.split(/[，,。；;\n]/)) {
    const hit = /^(\d{2}:\d{2})\s*(.+)$/.exec(clause.trim())
    if (!hit) continue
    const [, time, body] = hit
    const push = (type, fields) => result.push({ type, fields: { time, ...fields } })
    if (stage === 'pregnancy') {
      const weight = /^体重\s*(\d+(?:\.\d+)?)\s*(?:公斤|千克|kg)$/i.exec(body)
      const pressure = /^血压\s*(\d+)\s*[/／]\s*(\d+)\s*(?:mmHg)?$/i.exec(body)
      if (weight) push('weight', { value: Number(weight[1]), unit: 'kg' })
      if (pressure) push('pressure', { high: Number(pressure[1]), low: Number(pressure[2]), unit: 'mmHg' })
    } else {
      const bottle = /^(瓶喂母乳|配方奶)\s*(\d+)\s*(?:毫升|ml)$/i.exec(body)
      const sleep = /^睡了\s*(\d+)\s*分钟$/.exec(body)
      if (bottle) push('bottle', { ml: Number(bottle[2]), milk: bottle[1] })
      if (sleep) push('sleep', { minutes: Number(sleep[1]) })
      if (/^(?:换了?湿尿布|小便)$/.test(body)) push('pee', { urine: '湿尿布' })
    }
  }
  return result
}
function proposals(input, stage, text) {
  if (/没|别记|不要|未[喝喂换睡吃做]|不用记|并未|不是|取消记录|不记|不曾|不想记/.test(text)) {
    if (input?.length) throw Error('含否定描述，请只列出确实发生、需要记录的事项。')
    return []
  }
  const actions = Array.isArray(input) ? input.map((a) => ({ ...a })) : []
  for (const row of explicit(text, stage)) {
    const match = actions.find(
      (a) => a?.type === row.type && (a.fields?.time === row.fields.time || (!a.fields?.time && !a.fields?.at))
    )
    if (!match) actions.push(row)
    else match.fields = { ...match.fields, ...row.fields }
  }
  return actions
}
function maternal(action, target, at, photos) {
  if (!target.personal) throw Error('请先确认本人资料授权')
  const type = action.type,
    f = action.fields
  const title = { weight: '体重', pressure: '血压', question: '就诊问题', report: '产检单草稿' }[type]
  if (typeof title !== 'string' || !f) throw Error('未知类型')
  const day = f.day || target.day,
    time = f.time || timeKey(at)
  if (!validDay(day)) throw Error('日期无效')
  let detail, fields
  if (type === 'weight' && f.unit === 'kg') {
    fields = { value: f.value, unit: f.unit }
    detail = f.value + ' kg'
  } else if (type === 'pressure' && f.unit === 'mmHg') {
    fields = { high: f.high, low: f.low, unit: f.unit }
    detail = f.high + '/' + f.low + ' mmHg'
  } else if (['question', 'report'].includes(type) && typeof f.text === 'string' && f.text.trim()) {
    if (type === 'report' && !photos.length) throw Error('请主动选择原件')
    fields = { text: f.text.slice(0, 2000) }
    if (type === 'report')
      Object.assign(fields, {
        photo: photos[0],
        day: f.day || '',
        followDay: validDay(f.followDay) ? f.followDay : ''
      })
    detail = fields.text
  } else throw Error('请核对单位和数值')
  return { ...target, type, title, detail, day, time, fields, committed: false }
}
function duplicate(card) {
  if (['meal', 'inventory', 'report', 'question'].includes(card.type)) return false
  const list = card.stage === 'baby' ? store.baby().records : care.rows(card.type)
  return list.some(
    (r) =>
      r.id !== card.id &&
      (r.type || r.kind) === card.type &&
      dateKey(r.at) === card.day &&
      timeKey(r.at) === card.time
  )
}
function warning(card) {
  if (duplicate(card)) return '同一时间已有同类记录，请核对是否重复'
  if (card.incomplete) return '缺少时间或单位，请核对以上内容'
  return ''
}
function insight(day, mode, until = timeKey()) {
  const b = store.baby()
  const dates = calendar.index(b, [])
  const previous = shift(day, -1)
  const bottles = (d) => (dates[d] || []).filter((row) => row.type === 'bottle' && row.time <= until)
  const today = bottles(day),
    yesterday = bottles(previous)
  const ml = (rows) => rows.reduce((n, r) => n + r.record.ml, 0)
  const delta = ml(today) - ml(yesterday)
  const refs = (dates[day] || []).filter((r) => ['breast', 'bottle', 'sleep', 'pee', 'poop'].includes(r.type))
  const s = calendar.stats(refs)
  const latest = refs
    .filter((r) => r.type === 'bottle' || (r.type === 'breast' && r.record.way !== '吸奶器'))
    .sort((a, b) => b.at - a.at)[0]
  const summary =
    day +
    ' · ' +
    (s.events
      ? s.events +
        ' 条照护记录\n瓶喂 ' +
        s.bottleMl +
        ' mL，亲喂 ' +
        s.breastMin +
        ' 分钟，换片 ' +
        s.diapers +
        ' 次，睡眠 ' +
        s.sleepMin +
        ' 分钟。' +
        (latest ? '最近喂养 ' + latest.time + '。' : '')
      : '暂无照护记录')
  if (mode !== 'compare') {
    const tasks = care.rows('task').filter((r) => r.audience === 'all' && !r.done && r.day === day && !r.source)
    const todo = tasks.length && mode === 'handoff' ? '\n待办 · ' + tasks.map((r) => r.title).join('、') : ''
    return { mode, day, refs: refs.map((r) => r.id), text: summary + todo }
  }
  return {
    mode,
    day,
    previous,
    until,
    today: ml(today),
    yesterday: ml(yesterday),
    delta: today.length && yesterday.length ? delta : null,
    text:
      '同期 00:00–' +
      until +
      '\n' +
      [day + ' · ' + today.length + ' 笔', previous + ' · ' + yesterday.length + ' 笔'].join(' / ') +
      '\n' +
      (today.length && yesterday.length
        ? ml(today) + ' 与 ' + ml(yesterday) + ' mL，相差 ' + (delta > 0 ? '+' : '') + delta + ' mL'
        : (!today.length ? day : previous) + ' 缺少瓶喂记录，无法比较')
  }
}
module.exports = { proposals, maternal, warning, insight }
