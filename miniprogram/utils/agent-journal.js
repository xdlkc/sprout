const review = require('./care-review')
const store = require('./store')
const care = require('./care')
const family = require('./family')
const { growthReadings } = require('./records')
const { slots, times } = require('./nutrition')
const { labels } = require('./catalog')
const { dateKey, timeKey, validDay, shift, epoch } = require('./date')

// Only journal fields travel to the harness. Media, member IDs, purchase links and
// family invitations stay in the journal unless the caregiver attaches a photo.
function pick(row, keys) {
  const result = {}
  for (const key of keys) if (row[key] != null) result[key] = row[key]
  return result
}
const fields = {
  meal: ['foods', 'slot', 'status', 'water'],
  growth: ['weight', 'length', 'head'],
  moment: ['text', 'tags'],
  breast: ['way', 'side', 'drained', 'minutes', 'pumpedMl'],
  bottle: ['ml', 'milk', 'side', 'flags', 'itemId'],
  sleep: ['minutes', 'end', 'method'],
  poop: ['color', 'texture', 'amount', 'private'],
  pee: ['urine', 'weight', 'red'],
  care: ['care', 'bathTemp'],
  health: ['sub', 'temp', 'med', 'vaccine', 'dose', 'rash', 'eczema', 'site', 'reaction'],
  inventory: ['cat', 'brand', 'name', 'size', 'unit', 'qty', 'remaining', 'diaperSize', 'clothSize',
    'clothingSize', 'consumable', 'minStock', 'maxWeight', 'ratio', 'scoop', 'temp', 'price']
}
const timestamps = ['day', 'time', 'at']
function journalTarget() {
  const state = store.load(), b = store.target(state)
  const c = care.current()
  const viewer = c.stage === 'pregnancy' && state.viewMode === 'viewer'
  const day = getApp().globalData.day
  return {
    family:family.info().familyCode, actor:c.actor, stage:c.stage, babyId:b.id, name:b.name,
    personal:!viewer && c.owner && c.prefs.personal === true, scope:(viewer ? 'view:' : '') + (c.prefs.scope || 'base'),
    history:c.prefs.history !== false, enabled:c.prefs.ai !== false && family.isAiEnabled(),
    day: validDay(day) && (!b.birth || day >= b.birth) && day <= dateKey() ? day : dateKey()
  }
}
function sameBaby(a, b) {
  return Boolean(a && b && a.babyId === b.babyId && a.family === b.family &&
    a.actor === b.actor && a.stage === b.stage && a.scope === b.scope && a.personal === b.personal)
}
function requestContext(target, question) {
  if (!target.enabled || !journalTarget().enabled || !sameBaby(target,journalTarget())) throw Error('授权或档案已变更')
  const careScope = pick(target,['stage','scope','personal','history'])
  const context = { familyCode:target.family, careScope, day:target.day, utcOffsetMinutes:-new Date(epoch(target.day,'12:00')).getTimezoneOffset() }
  if (target.stage !== 'pregnancy') return { ...babyContext(store.baby(),target.day), ...context }
  if (/产检|预约|日程|安排|待产|准备|陪诊/.test(question)) {
    context.tasks = care.rows('task').filter(r => r.audience && !r.done).slice(0,20)
      .map(r => pick(r,['title','day','time']))
  }
  if (/产检|预约|日程|陪诊/.test(question)) {
    context.tasks.push(...care.rows('appointment').filter(r=>r.audience && r.day >= target.day)
      .map(r=>({title:'产检安排',...pick(r,['day','time','place'])})).slice(0,5))
  }
  if (/待产包/.test(question)) context.tasks = [...(context.tasks || []),...require('./collaboration').pack()
    .filter(r => !r.done).map(r => ({title:r.title}))]
  if (target.personal && /体重|血压|血糖|胎动|变化/.test(question)) {
    context.measurements = care.rows().filter(r => ['weight','pressure','glucose','movement'].includes(r.kind)
      && r.day >= shift(target.day,-6) && r.day <= target.day)
      .map(r => pick(r,['kind','day','time','value','high','low','unit'])).slice(-50)
  }
  return context
}
function babyContext(b, day) {
  const first = shift(day, -6), start = epoch(first), end = epoch(shift(day, 1))
  const records = b.records.filter((r) => Object.prototype.hasOwnProperty.call(fields, r.type) && r.at < end &&
    (r.type === 'growth' || r.at >= start || (r.type === 'sleep' && r.end > start)))
    .sort((a, b) => a.at - b.at)
    .map((r) => pick(r, ['id', 'updatedAt', 'type', 'at', 'duration', 'segments', ...fields[r.type]]))
  const days = {}
  for (const key of new Set([...Object.keys(b.days), day])) {
    if (key < first || key > day) continue
    const d = store.dayData(b, key)
    days[key] = { water: d.water, meals: d.meals.map((m) => pick(m, ['time', 'foods', 'status'])) }
  }
  const revisions = {}
  for (const [key, revision] of Object.entries(store.load().revisions || {})) {
    const [babyId, kind, id] = key.split('/')
    if (babyId !== b.id) continue
    if (['water', 'meal'].includes(kind) && id.slice(0, 10) >= first && id.slice(0, 10) <= day ||
        ['record', 'item'].includes(kind) && revision.deleted) revisions[key] = pick(revision, ['updatedAt', 'deleted'])
  }
  return {
    revisions, baby: pick(b, ['id', 'name', 'birth', 'sex', 'gest', 'delivery', 'stage']),
    day, utcOffsetMinutes: -new Date(epoch(day, '12:00')).getTimezoneOffset(), records, days,
    inventory: b.items.filter((i) => !i.deleted).map((i) =>
      pick(i, ['id', 'updatedAt', ...fields.inventory, 'opened', 'openDate']))
  }
}
function timestamp(value) {
  const ms = typeof value === 'number' ? value : Date.parse(value)
  if (!Number.isFinite(ms)) throw Error('记录时间无效')
  return ms
}
function minutesOfDay(time) {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}
function mealSlot(slot, time) {
  if (slot == null) {
    const minute = minutesOfDay(time)
    const distances = times.map((t) => Math.abs(minutesOfDay(t) - minute))
    return distances.indexOf(Math.min(...distances))
  }
  const index = typeof slot === 'number' ? slot : slots.indexOf(slot)
  if (!Number.isInteger(index) || !slots[index]) throw Error('无法识别六餐时段')
  return index
}
function details(type, f) {
  switch (type) {
    case 'meal': return [slots[f.slot], ...(f.foods || []), ...(f.status || []), f.water != null && '当日饮水 ' + f.water + ' ml']
    case 'growth': return growthReadings(f)
    case 'moment': return [f.text, ...(f.tags || [])]
    case 'breast': return [f.way || '亲喂', f.side, f.way === '吸奶器' && f.pumpedMl + ' ml', f.minutes > 0 && f.minutes + ' 分钟']
    case 'bottle': return [f.milk, f.milk === '瓶喂母乳' && f.side, f.ml + ' ml', ...(f.flags || [])]
    case 'sleep': return [timeKey(f.at) + '–' + timeKey(f.end), (f.end - f.at) / 60000 + ' 分钟', f.method]
    case 'poop': return [f.color, ...(f.texture || []), f.amount]
    case 'pee': return [f.urine, f.weight, f.red && '红屁屁']
    case 'care': return [...(f.care || []), f.bathTemp != null && f.bathTemp + '℃']
    case 'health': return [f.sub, f.med || f.vaccine || (f.temp != null && f.temp + '℃'), f.site, ...(f.reaction || [])]
    case 'inventory': return [f.cat, f.brand, f.name, f.clothSize || f.clothingSize,
      f.size != null && f.unit ? f.size + f.unit + ' × ' + (f.qty ?? 1) : (f.qty != null && (f.qty + (f.unit || '个')))]
  }
}
function journalCard(action, target, now = Date.now()) {
  const type = action.type
  if (!Object.prototype.hasOwnProperty.call(fields, type)) throw Error('无法识别手记类型')
  const f = pick(action.fields, [...timestamps, ...fields[type]])
  const givenAt = f.at != null
  const at = givenAt ? timestamp(f.at) : now
  let day = givenAt ? dateKey(at) : f.day ?? target.day
  let time = givenAt ? timeKey(at) : f.time ?? timeKey(now)
  if (!validDay(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error('记录日期或时间无效')
  if (type === 'meal') {
    f.slot = mealSlot(f.slot, time)
    if (givenAt) f.time = time
    time = f.time || store.dayData(store.baby(), day).meals[f.slot].time
  }
  if (type === 'sleep') {
    const anchor = givenAt ? at : epoch(day, time)
    const duration = f.minutes * 60000
    const hasStart = givenAt || f.time != null
    f.end = f.end != null ? timestamp(f.end) : hasStart ? anchor + duration : anchor
    f.at = hasStart ? anchor : f.end - duration
    if (!(f.end > f.at && f.end - f.at <= 86400000)) throw Error('请检查睡眠起止时间')
    day = dateKey(f.at)
    time = timeKey(f.at)
  }
  return {
    ...pick(target,['actor','stage','scope','personal','enabled']),
    type, fields: f, day, time, family: target.family, babyId: action.babyId ?? target.babyId,
    title: action.title && action.title !== type ? action.title : ({ meal: '餐食', inventory: '物品', breast: f.way || '亲喂' }[type] || labels[type]),
    detail: details(type, f).filter(Boolean).join(' · '), committed: false
  }
}
function revise(card,key,value) {
  const f = {...card.fields}
  const next = {...card,reviewed:false}
  if (key === 'time') {
    next.time = value
    if (card.type === 'sleep' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      const length = f.end-f.at
      f.at = epoch(card.day,value)
      f.end = f.at+length
    }
    f.time = value
    if (card.type !== 'sleep') delete f.at
  } else if (['ml','value','high','low','minutes','pumpedMl'].includes(key)) {
    f[key] = Number(value)
    if (card.type === 'sleep') f.end = f.at+f.minutes*60000
  } else if (key === 'text') f.text = value
  next.fields = f
  if (card.type === 'weight') next.detail=f.value+' kg'
  else if (card.type === 'pressure') next.detail=f.high+'/'+f.low+' mmHg'
  else if (card.type === 'question') next.detail=f.text
  else next.detail=details(card.type,f).filter(Boolean).join(' · ')
  next.warning = review.warning(next)
  return next
}
function replyCards(proposals, target, at, replyId, text='', photos=[]) {
  const actions = []
  let notice = ''
  let candidates
  try { candidates = review.proposals(proposals,target.stage,text) }
  catch (e) { return {actions,notice:e.message} }
  for (const proposal of candidates) {
    try {
      if (proposal.babyId && proposal.babyId !== target.babyId) continue
      const card = target.stage === 'pregnancy' ? review.maternal(proposal,target,at,photos) : journalCard(proposal, target, at)
      if (!sameBaby(card,target)) continue
      card.id = replyId + '-' + actions.length
      card.selected = card.type !== 'report'
      card.incomplete = !['meal','inventory','report','question'].includes(card.type) &&
        (!proposal.fields.at && !proposal.fields.time || card.type === 'bottle' && /\d/.test(text) && !/毫升|ml/i.test(text))
      card.warning = review.warning(card)
      if (['pee','poop'].includes(card.type)) card.stock = store.diaperPreview(store.baby())
      actions.push(card)
    } catch (_) { notice = '有一项记录信息不完整，可以补充细节后再记。' }
  }
  return { actions, notice }
}
function commitAction(card) {
  if (!sameBaby(card, journalTarget())) throw Error('宝宝档案已切换，请重新生成记录卡')
  if (!card.enabled || !journalTarget().enabled) throw Error('芽芽已关闭')
  const { type, fields: f, day, time } = card
  if (card.selected === false) throw Error('请先勾选要保存的记录')
  if (card.id && card.stage === 'pregnancy' && family.hasCareReceipt(card.id)) return card.id
  if (card.id && card.stage === 'baby' && (store.baby().records.some(r => r.id === card.id) ||
    store.load().revisions?.[card.babyId+'/record/'+card.id]?.deleted)) return card.id
  const warning = card.id && review.warning(card)
  if (warning && card.reviewed !== warning) throw Error(warning)
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error('请核对时间')
  if (card.stage === 'pregnancy') {
    if (!card.personal || !['weight','pressure','question'].includes(type)) throw Error('请由本人核对')
    return care.save({...f,kind:type,day,time,id:card.id})
  }
  if (card.stage !== 'baby') throw Error('请切换到宝宝档案')
  if (type === 'inventory') {
    const item = pick(f, fields.inventory)
    if (!item.clothSize && item.clothingSize) item.clothSize = item.clothingSize
    delete item.clothingSize
    if (f.remaining != null) item.remaining = f.remaining
    else if (f.size != null) item.remaining = f.size * (f.qty ?? 1)
    return store.saveItem(item, card.id)
  }
  if (type === 'meal') {
    if (!Array.isArray(f.foods) || !f.foods.length || f.foods.some((v) => typeof v !== 'string' || !v.trim()))
      throw Error('请确认本餐的食物')
    return store.updateDay(day, (journal) => {
      const meal = journal.meals[f.slot]
      meal.foods = [...new Set([...meal.foods, ...f.foods.map((name) => name.trim())])]
      if (f.time) meal.time = f.time
      if (f.status) meal.status = [...new Set([...(meal.status || []), ...f.status])]
      if (f.water != null) {
        if (!Number.isFinite(f.water) || f.water < 0) throw Error('请检查饮水量')
        journal.water = f.water
      }
    })
  }
  const record = { ...f, type, day, time }
  // Optional observations stay empty. Only an explicitly selected formula item consumes stock.
  if (type === 'bottle') Object.assign(record, { milk: f.milk ?? (f.itemId ? '配方奶' : f.side ? '瓶喂母乳' : ''), flags: f.flags || [] })
  if (type === 'poop') Object.assign(record, { texture: f.texture || [], private: f.private ?? true })
  if (type === 'sleep') Object.assign(record, {
    startDay: dateKey(f.at), startTime: timeKey(f.at), endDay: dateKey(f.end), endTime: timeKey(f.end)
  })
  return store.saveRecord(record, undefined, { proposalId: card.id, allowUnlinkedFormula: true })
}
module.exports = { revise, requestContext, journalTarget, sameBaby, babyContext, journalCard, replyCards, commitAction }
