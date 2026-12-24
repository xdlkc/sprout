import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runtime, personal, tap, change } from './runtime.mjs'
import { renderer } from './templates.mjs'

const { pregnancy: p, care: c } = JSON.parse(
  readFileSync(new URL('../docs/pregnancy-care/fixtures.json', import.meta.url))
)
function setup(t, day = p.today, time = '15:30') {
  const h = runtime(t, { now: new Date(day + 'T' + time + ':00').getTime() })
  return { h, care: h.util('care'), store: h.util('store'), family: h.util('family') }
}

test('A01 legacy journals survive repeated startup with revisions, preferences and active timers', (t) => {
  const { h, family, store } = setup(t)
  personal(h, '一')
  personal(h, '二')
  store.large(true)
  store.timer('sleep', 'start')
  const id = store.saveRecord({ type: 'moment', day: p.today, time: '09:00', photos: ['/assets/test.jpg'] })
  store.deleteRecord(id)
  store.saveRecord({ type: 'moment', day: p.today, time: '09:01', photos: ['/assets/test.jpg'] })
  const before = store.load()
  assert.ok(family.info().syncStatus.pendingDirty)
  const rebooted = h.reboot().reboot()
  assert.deepEqual(rebooted.util('store').load(), before)
  assert.equal(rebooted.util('care').current().stage, 'baby')
  assert.equal(rebooted.util('care').pregnancies().length, 0)
})

test('A02 pure pregnancy has no birth, survives restart and can coexist with an older child', (t) => {
  const { h, store, care } = setup(t)
  assert.throws(() => care.create({ due: 'invalid' }))
  assert.ok(store.isOnboarding())
  const id = care.create(p)
  assert.equal(store.load().babies.length, 0)
  assert.equal(store.baby(), undefined)
  assert.throws(() => store.timer('sleep', 'start'))
  const r = h.reboot(),
    api = r.util('care')
  assert.equal(api.current().id, id)
  const s = personal(r)
  assert.equal(api.current().stage, 'baby')
  api.select(id)
  assert.equal(s.baby(), undefined)
  assert.equal(s.load().babies.length, 1)
})

test('due estimates count calendar days through leap years and reject missing, invalid and future dates', t => {
  const { care } = setup(t, '2026-12-24')
  for (const day of ['', '2025-02-29', '2026-12-25']) assert.equal(care.dueFromLmp(day), '')
  for (const [day, due] of [['2024-02-29', '2024-12-05'], ['2023-12-01', '2024-09-06'], ['2026-12-24', '2027-09-30']]) {
    assert.equal(care.dueFromLmp(day), due)
    assert.equal(care.gestation(due, day).start, day)
    assert.equal(care.gestation(due, due).label, '40 周 0 天')
  }
})

test('cycle correction moves the due date and gestational age in opposite directions exactly once', t => {
  const today = '2023-05-10'
  const { care } = setup(t, today)
  const estimate = length => care.dueFromLmp('2023-04-15', today, length)
  assert.equal(estimate(), estimate(28))
  for (const [length, due, age, remaining] of [
    [20, '2024-01-12', '4 周 5 天', 247],
    [26, '2024-01-18', '3 周 6 天', 253],
    [28, '2024-01-20', '3 周 4 天', 255],
    [30, '2024-01-22', '3 周 2 天', 257],
    [44, '2024-02-05', '1 周 2 天', 271]
  ]) {
    assert.equal(estimate(length), due)
    const result = care.gestation(due, today)
    assert.equal(result.label, age)
    assert.equal(result.daysToDue, remaining)
    assert.equal(care.gestation(due, due).label, '40 周 0 天')
  }
  for (const value of [19, 45, 28.5, NaN, '30', null]) assert.equal(estimate(value), '')
  assert.equal(care.dueFromLmp('2024-02-29', '2024-04-01', 30), '2024-12-07')
})

test('editing a due date keeps manual and estimated drafts separate and protects existing records', t => {
  const { h, care } = setup(t, '2026-12-24')
  care.create({ due: '2027-08-19', nickname: '小满' })
  care.save({ kind: 'note', day: '2026-11-18', time: '12:00', text: '手记' })
  const p = h.show('mine')
  const edit = () => p.careForm(tap({ kind: 'due', edit: true }))
  edit()
  p.careField(change('2027-08-20', { field: 'due' }))
  p.toggleLmp()
  assert.equal(p.data.form.due, '')
  assert.equal(p.data.duePreview, null)
  p.careSave()
  assert.equal(p.data.formError, '请选择末次月经第一天')
  p.careField(change('2026-12-03', { field: 'lmp' }))
  assert.equal(p.data.form.due, '2027-09-09')
  p.stepCycle(tap({ by: 1 }))
  assert.equal(p.data.form.due, '2027-09-10')
  p.toggleLmp()
  p.stepCycle(tap({ by: 1 }))
  assert.equal(p.data.form.due, '2027-08-20')
  p.toggleLmp()
  assert.equal(p.data.form.due, '2027-09-10')
  p.careSave()
  assert.match(p.data.formError, /已有记录/)
  p.careField(change('2026-12-25', { field: 'lmp' }))
  assert.equal(p.data.form.due, '')
  assert.equal(p.data.duePreview, null)
  p.closeSheet()
  edit()
  assert.equal(p.data.form.lmp, '')
  assert.equal(p.data.form.cycleDays, 28)
  assert.equal(p.data.form.due, '2027-08-19')
  p.toggleLmp()
  p.careField(change('2026-11-11', { field: 'lmp' }))
  p.stepCycle(tap({ by: -1 }))
  p.careSave()
  assert.equal(care.current().pregnancy.due, '2027-08-17')
  assert.equal(care.rows('note')[0].day, '2026-11-18')
  p.careForm(tap({ kind: 'due' }))
  assert.equal(p.data.form.cycleDays, 28)
  assert.equal(p.data.form.due, '')
  assert.equal(p.data.form.byLmp, false)
})

test('A03 personal rows never enter a family snapshot, labels and view mode confer no ownership', (t) => {
  const { care, family, store } = setup(t)
  const id = care.create(p)
  care.save({ kind: 'note', day: p.today, time: '10:00', text: p.privateSentinel })
  const me = family.info().member.id
  assert.equal(care.rows('note')[0].text, p.privateSentinel)
  assert.ok(!JSON.stringify(store.load()).includes(p.privateSentinel))
  family.addLocalMember({ role: '妈妈' })
  assert.equal(care.current().id, id)
  assert.deepEqual(care.rows('note'), [])
  assert.throws(() => care.save({ kind: 'weight', day: p.today, time: '10:00', value: 62 }))
  store.viewMode('viewer')
  assert.equal(care.current().owner, false)
  family.selectLocalMember(me)
  assert.equal(care.rows('note').length, 1)
})

test('N01 N02 N03 onboarding, stage navigation, action drawer, same-tab intent and viewer routes', (t) => {
  const { h, care, store } = setup(t)
  const home = h.show('home')
  home.careForm(tap({ kind: 'due' }))
  home.closeSheet()
  assert.ok(store.isOnboarding())
  home.careForm(tap({ kind: 'due' }))
  home.careField(change(p.due, { field: 'due' }))
  home.careSave()
  assert.equal(home.data.age.label, '36 周 4 天')
  assert.equal(home.data.age.daysToDue, 24)
  for (const [route, section] of [
    ['home', ''],
    ['trends', '趋势'],
    ['meals', '物品'],
    ['mine', '偏好']
  ]) {
    const page = h.show(route)
    if (section) page.sectionTap(tap({ section }))
    page.getTabBar().tap(tap({ page: 'quick' }))
    assert.equal(h.current(), page)
    page.closeSheet()
    assert.equal(page.data.section, section)
  }
  assert.equal(care.rows().length, 0)
  const meals = h.show('meals')
  meals.sectionTap(tap({ section: '相册' }))
  assert.equal(h.current().getTabBar().data.selected, 3)
  h.current().back()
  assert.equal(h.current(), meals)
  store.viewMode('viewer')
  const bar = h.show('moments').getTabBar()
  assert.equal(bar.data.selected, 1)
  assert.equal(bar.data.tabs.length, 3)
})

test('C01 C02 C03 selected-day edits, metric drilldown, legend reset and due correction', (t) => {
  const { h, care } = setup(t)
  care.create(p)
  p.weightKg.forEach(([day, time, value]) => care.save({ kind: 'weight', day, time, value }))
  const tr = h.show('trends')
  tr.calendarAction(tap({ date: p.backfill.day }))
  tr.calendarAction(tap({ action: 'week' }))
  assert.equal(tr.data.cells.length, 7)
  tr.getTabBar().tap(tap({ page: 'quick' }))
  assert.equal(tr.data.quickDay, p.backfill.day)
  tr.careForm(tap({ kind: 'weight', day: tr.data.quickDay }))
  tr.careField(change(65.1, { field: 'value' }))
  tr.careSave()
  const id = tr.data.agenda[0].id
  tr.editAgenda(tap({ id, kind: 'weight' }))
  tr.careField(change(65.3, { field: 'value' }))
  tr.careSave()
  tr.sectionTap(tap({ section: '趋势' }))
  assert.equal(tr.data.trend.points.at(-1).value, 65.3)
  tr.calendarAction(tap({ action: 'point', label: '体重', date: p.backfill.day }))
  assert.equal(tr.data.agenda.length, 1)
  care.remove(id, tr.data.agenda[0].stamp)
  tr.calendarAction(tap({ action: 'filter', label: '胎动' }))
  tr.calendarAction(tap({ date: p.today }))
  assert.equal(tr.data.careFilter, '')
  assert.equal(tr.data.trend.count, 2)
  assert.equal(tr.data.trend.points.at(-1).value, 65.2)
  care.correct(p.correctDue.due, '', care.current().pregnancy.stamp)
  tr.refresh()
  assert.equal(tr.data.ageSelected.days, 3)
  assert.equal(tr.data.ageSelected.daysToDue, 25)
  assert.throws(() => care.save({ kind: 'weight', value: 61, day: '2026-12-27', time: '08:30' }))
})

test('C04 C05 midnight slices, leap month, manual forms and durable pregnancy timers', (t) => {
  const { h, care } = setup(t)
  const s = personal(h),
    cal = h.util('care-calendar')
  const id = s.saveRecord({
    type: 'sleep',
    day: p.today,
    time: '00:30',
    startDay: '2026-12-22',
    startTime: '23:40',
    endDay: p.today,
    endTime: '00:30'
  })
  let idx = cal.index(s.baby(), [])
  assert.deepEqual(
    Object.values(idx).map((list) => cal.stats(list).sleepMin),
    [20, 30]
  )
  s.saveRecord({ ...h.util('records').editable(s.baby(), s.baby().records[0]), endTime: '00:35' }, id)
  idx = cal.index(s.baby(), [])
  assert.equal(cal.stats(idx[p.today]).sleepMin, 35)
  const tr = h.show('trends')
  for (const [from, to] of [
    ['2027-12-31', '2028-01-31'],
    ['2028-01-31', '2028-02-29']
  ]) {
    tr.calendarAction(tap({ date: from }))
    tr.calendarAction(tap({ by: 1 }))
    assert.equal(tr.data.selectedDay, to)
  }
  assert.equal(tr.data.grid.length, 9)
  care.create(p)
  assert.equal(h.show('home').data.grid.length, 9)
  for (const kind of ['movement', 'contraction']) {
    care.timer(kind, 'start')
    if (kind === 'movement') care.timer(kind, 'count')
  }
  h.tick(61000)
  const api = h.reboot().util('care')
  for (const kind of ['movement', 'contraction']) {
    const timer = api.timer(kind, 'finish')
    assert.equal(timer.end - timer.start, 61000)
    api.save({
      kind,
      day: p.today,
      time: '15:30',
      seconds: 61,
      value: kind === 'movement' ? timer.count : 61,
      timed: true
    })
  }
  assert.equal(api.rows().length, 2)
})

test('F01 C02 shared tasks toggle across pages, future schedules and packing remain distinct', (t) => {
  const { h, care } = setup(t)
  care.create(p)
  const api = h.util('collaboration')
  const id = api.task({ day: '2026-12-27', time: '10:00', text: '确认去医院的路线' })
  const home = h.show('home')
  const view = renderer(h)
  view.find(home, n => n.dataset.section === '任务').fire()
  const family = h.current()
  assert.equal(family.data.section, '任务')
  view.find(family, n => n.dataset.id === id && n.props.class?.includes('task-check')).fire()
  assert.equal(h.show('home').data.taskDone, 1)
  h.show('meals')
  assert.equal(family.data.taskDone, 1)
  family.toggleTask(tap({ id }))
  for (const row of api.pack().slice(0, 4)) api.toggle(row.id)
  assert.equal(h.show('home').data.packed, 4)
  api.toggle(api.pack()[4].id)
  assert.equal(h.show('meals').data.packed, 5)
  const calendar = h.show('trends')
  calendar.calendarAction(tap({ date: '2026-12-27' }))
  assert.equal(calendar.data.agenda[0].id, id)
  assert.equal(calendar.data.agenda[0].done, false)
})
function diapers(s, n) {
  const id = s.saveItem({
    brand: '家庭',
    name: '纸尿裤',
    cat: '纸尿裤',
    size: 60,
    unit: '片',
    remaining: n,
    maxWeight: 7
  })
  s.bindDiaper(id)
  return id
}
test('F02 F03 single receipt, no phantom credit and separate concurrent changes converge', (t) => {
  const { h } = setup(t)
  const s = personal(h),
    ws = h.util('workspace')
  const item = diapers(s, 36)
  const d = { type: 'poop', both: true, day: p.today, time: '10:05' }
  const base = s.load()
  const id = s.saveRecord(d, null, { proposalId: 'event1' })
  s.saveRecord({ ...d, type: 'pee' }, id)
  s.saveRecord(d, null, { proposalId: 'event1' })
  assert.equal(s.baby().items[0].remaining, 35)
  const other = structuredClone(base)
  other.babies[0].records.push({ ...s.baby().records[0], id: 'event2', diaperId: 'event2' })
  other.babies[0].items[0].remaining--
  const merged = ws.merge(s.load(), other)
  assert.equal(ws.merge(merged, other).babies[0].items[0].remaining, 34)
  s.deleteRecord(id)
  assert.equal(s.baby().items[0].remaining, 36)
  s.saveItem({ ...s.baby().items[0], remaining: 0 })
  const noStock = s.saveRecord(d)
  s.deleteRecord(noStock)
  assert.equal(s.baby().items[0].remaining, 0)
  s.bindDiaper('')
  const noLink = s.saveRecord(d)
  s.bindDiaper(item)
  s.deleteRecord(noLink)
  assert.equal(s.baby().items[0].remaining, 0)
})
test('F04 Y06 private draft and notes stay separate from family moments and published handoff', (t) => {
  const { h, care, family } = setup(t)
  const s = personal(h)
  const api = h.util('collaboration')
  api.handoff('上一班', undefined, true)
  api.handoff(p.privateSentinel, undefined, false)
  care.save({ kind: 'note', day: p.today, time: '10:05', text: p.privateSentinel })
  const id = s.saveRecord({ type: 'moment', day: p.today, time: '10:06', text: '一起散步' })
  family.addLocalMember({ role: '爸爸' })
  assert.equal(s.baby().records[0].id, id)
  assert.deepEqual(
    care.rows().map((r) => r.text),
    ['上一班']
  )
  assert.ok(!JSON.stringify(h.show('trends').data).includes(p.privateSentinel))
})

test('P01 P02 P03 private questions, single follow-up, rescheduling and withdrawal', (t) => {
  const { h, care, family } = setup(t)
  care.create(p)
  const api = h.util('visits')
  const owner = family.info().member.id
  const id = api.save({
    day: p.today,
    time: p.visit.at,
    share: true,
    questions: p.privateSentinel,
    place: '门诊',
    remind: true
  })
  h.util('collaboration').toggle(care.rows('task')[0].id)
  api.save({ ...api.list()[0], archived: true })
  assert.equal(api.list().length, 1)
  const next = api.save({ parent: id, day: p.visit.confirmedFollowUp, time: '09:00', share: true })
  assert.equal(api.list()[1].day, '2026-12-31')
  assert.throws(() => api.save({ parent: id, day: '2027-01-01', time: '08:00' }))
  api.save({ ...api.list()[1], day: '2027-01-01' })
  assert.equal(api.list()[1].id, next)
  assert.throws(() => api.save({ day: '', time: '08:00' }))
  family.addLocalMember({ role: '妈妈' })
  const other = family.info().member.id
  assert.equal(api.list().length, 2)
  assert.ok(!JSON.stringify(h.show('trends').data).includes(p.privateSentinel))
  assert.equal(care.rows('task').filter((r) => r.done).length, 1)
  family.selectLocalMember(owner)
  api.setSharing(false)
  assert.equal(api.list()[0].questions, p.privateSentinel)
  family.selectLocalMember(other)
  assert.equal(api.list().length, 0)
  assert.equal(care.rows('task').length, 0)
})

test('B01 B02 B03 confirm once, retain album and bag, preserve first care and pending vaccine', (t) => {
  const { h, care, store } = setup(t, p.birth.day)
  const pregnancyId = care.create(p)
  const api = h.util('collaboration')
  api.toggle(api.pack()[0].id)
  const albumId = store.saveRecord({ type: 'moment', text: '准备迎接', day: p.today, time: '07:00' })
  const mine = h.show('mine')
  mine.beginBirth()
  mine.closeSheet()
  assert.equal(care.current().stage, 'pregnancy')
  mine.beginBirth()
  mine.careField(change(3280, { field: 'grams' }))
  const form = mine.data.form
  assert.throws(() => care.birth({ ...form, day: '2027-01-13' }))
  mine.careSave()
  assert.equal(h.current().route, 'pages/home/index')
  assert.equal(store.baby().birthGrams, 3280)
  assert.equal(h.current().data.age.label, '出生 0 天')
  assert.equal(store.baby().records.length, 0)
  const child = care.birth(form)
  assert.equal(store.load().babies.length, 1)
  assert.equal(store.album().records[0].id, albumId)
  store.addMomentComment(albumId, '好')
  assert.equal(api.pack()[0].done, true)
  const first = store.saveRecord({ type: 'pee', day: p.birth.day, time: '06:00' })
  api.task({ day: '2027-02-01', time: '10:00', categoryName: '接种预约', text: '接种' })
  h.tick(86400000)
  const r = h.reboot()
  personal(r, '哥哥')
  r.util('care').select(child)
  assert.equal(r.show('home').data.age.label, '出生 1 天')
  assert.equal(r.util('store').baby().records[0].id, first)
  assert.deepEqual(r.util('store').baby().checked, {})
  assert.equal(r.util('care').rows('task')[0].done, false)
  r.util('care').select(pregnancyId)
  assert.equal(r.util('care').current().pregnancy.status, 'archived')
})

test('Y01 Y02 opt-in measurement context, family gate and scoped private session invalidation', (t) => {
  const { h, care, family } = setup(t)
  care.create(p)
  const ai = h.util('agent'),
    sessions = h.util('agent-sessions')
  care.save({ kind: 'weight', value: 65.2, day: p.today, time: '07:30', text: p.privateSentinel })
  const question = '近期体重有哪些变化？'
  assert.equal(ai.requestContext(ai.journalTarget(), question).measurements, undefined)
  const mine = h.show('mine')
  mine.aiPreference(change(true, { field: 'personal' }))
  const key = ai.journalTarget()
  const ctx = ai.requestContext(key, question)
  assert.equal(ctx.measurements[0].value, 65.2)
  assert.ok(!JSON.stringify(ctx).includes(p.privateSentinel))
  const thread = sessions.blank()
  sessions.save(key, { ...thread, draft: p.privateSentinel })
  mine.aiPreference(change(false, { field: 'personal' }))
  assert.deepEqual(sessions.history(ai.journalTarget()), [])
  assert.throws(() => ai.requestContext(key, question))
  family.setAiEnabled(false)
  mine.aiPreference(change(true, { field: 'ai' }))
  assert.equal(ai.journalTarget().enabled, false)
  assert.throws(() => ai.requestContext(ai.journalTarget(), question))
  care.save({ kind: 'pressure', high: 112, low: 72, day: p.today, time: '11:10' })
  family.addLocalMember({ role: '妈妈' })
  assert.equal(care.rows('pressure').length, 0)
  assert.deepEqual(sessions.history(ai.journalTarget()), [])
})

function careSample(t) {
  const { h } = setup(t, c.today, c.comparisonEnd)
  const s = personal(h, '小满', { birth: c.birth })
  diapers(s, c.diaperStock.remainingBefore)
  const { timeKey, epoch, shift } = h.util('date')
  for (const [time, ml] of c.previousBottlesMl)
    s.saveRecord({ type: 'bottle', day: shift(c.today, -1), time, ml, milk: '瓶喂母乳' })
  for (const [time, kind, value] of c.events) {
    const day = c.today,
      common = { day, time }
    if (kind === 'sleepMin')
      s.saveRecord({
        ...common,
        type: 'sleep',
        startDay: day,
        startTime: time,
        endDay: day,
        endTime: timeKey(epoch(day, time) + value * 60000)
      })
    if (kind === 'breastMin')
      s.saveRecord({ ...common, type: 'breast', way: '亲喂', side: '左侧', minutes: value })
    if (kind === 'bottleMl') s.saveRecord({ ...common, type: 'bottle', ml: value, milk: '瓶喂母乳' })
    if (kind === 'diaper')
      s.saveRecord({ ...common, type: value === 'wet' ? 'pee' : 'poop', both: value === 'both' })
  }
  s.saveItem({ ...s.baby().items[0], remaining: c.diaperStock.remainingBefore })
  const ai = h.util('agent'),
    cal = h.util('care-calendar'),
    insights = h.util('care-review')
  function check(expected) {
    const stats = cal.stats(cal.index(s.baby(), [])[c.today])
    const cmp = insights.insight(c.today, 'compare')
    assert.equal(cmp.until, c.comparisonEnd)
    assert.deepEqual(
      { ...stats, stock: s.baby().items[0].remaining, previousMl: cmp.yesterday, deltaMl: cmp.delta },
      { ...expected, pump: 0 }
    )
  }
  return { h, s, ai, check, insights }
}

test('Y03 Y05 same cutoff, edit one, deselect sleep, confirm two and replay from stale history', (t) => {
  const { h, s, ai, check, insights } = careSample(t)
  check(c.before)
  const page = h.show('agent')
  const { actions } = ai.replyCards([], ai.journalTarget(), Date.now(), 'reply-1', c.input)
  assert.equal(actions.length, 3)
  page.setData({
    messages: [
      { text: c.input, role: 'user', photos: [] },
      { role: 'assistant', text: '请核对', state: 'done', actions }
    ]
  })
  page.changeCard(tap({ message: 1, card: 2, field: 'select' }))
  page.changeCard(change('85', { message: 1, card: 0, field: 'ml' }))
  check(c.before)
  page.commitAll(tap({ message: 1 }))
  check(c.after)
  assert.equal(page.data.messages[0].text, c.input)
  assert.match(page.data.messages[1].actions[0].detail, /85/)
  assert.equal(page.data.messages[1].actions[2].committed, false)
  assert.deepEqual(
    s
      .baby()
      .records.slice(-2)
      .map((r) => [r.type, h.util('date').timeKey(r.at)]),
    [
      ['bottle', '11:05'],
      ['pee', '11:10']
    ]
  )
  for (const card of actions.slice(0, 2)) ai.commitAction(card)
  check(c.after)
  assert.equal(insights.insight('2027-02-11', 'compare').delta, null)
  page.insight(tap({ mode: 'compare' }))
  page.inspect(tap({ day: page.data.insight.previous }))
  assert.equal(h.show('trends').data.selectedDay, '2027-02-11')
})

test('Y04 negative, missing time, duplicate review, partial retry and tombstone', (t) => {
  const { h, s, ai } = careSample(t)
  const proposed = { type: 'bottle', fields: { ml: 90, time: '07:30' } }
  const make = (row, text, id) => ai.replyCards([row], ai.journalTarget(), Date.now(), id, text).actions
  assert.equal(make(proposed, '没有喝奶', 'neg').length, 0)
  assert.throws(() => ai.commitAction(make(proposed, '', 'dup')[0]), /重复/)
  assert.throws(() => ai.commitAction(make({ type: 'bottle', fields: { ml: 50 } }, '', 'missing')[0]), /核对/)
  const actions = ai.replyCards([], ai.journalTarget(), Date.now(), 'part', c.input).actions.slice(0, 2)
  const page = h.show('agent')
  page.setData({ messages: [{ role: 'assistant', text: '确认', state: 'done', actions }] })
  const save = s.saveRecord
  s.saveRecord = (...args) => {
    if (args[0].type === 'pee') throw Error('写入失败')
    return save(...args)
  }
  page.commitAll(tap({ message: 0 }))
  assert.equal(page.data.messages[0].remaining, 1)
  assert.match(page.data.messages[0].actions[1].error, /写入失败/)
  s.saveRecord = save
  page.commitAll(tap({ message: 0 }))
  assert.equal(s.baby().items[0].remaining, 35)
  s.deleteRecord(actions[1].id)
  ai.commitAction(actions[1])
  assert.equal(s.baby().items[0].remaining, 36)
  assert.equal(s.baby().records.filter((r) => r.id === actions[0].id).length, 1)
})
test('Y06 only confirmed handoff is published, no private notes or automatic sharing', (t) => {
  const { h, insights } = careSample(t)
  const care = h.util('care'),
    collab = h.util('collaboration')
  care.save({ kind: 'recovery', day: c.today, time: '08:15', text: p.privateSentinel })
  collab.handoff('原留言', null, true)
  const agent = h.show('agent')
  for (const mode of ['summary', 'handoff'])
    assert.ok(!insights.insight(c.today, mode).text.includes(p.privateSentinel))
  for (const publish of [false, true]) {
    agent.insight(tap({ mode: 'handoff' }))
    agent.inspect(tap({ mode: 'handoff' }))
    const page = h.show('meals')
    assert.match(page.data.form.text, /250 mL/)
    page.careField(change('已编辑', { field: 'text' }))
    if (publish) page.saveHandoff(tap({ publish: true }))
    else page.closeSheet()
    assert.equal(care.rows('handoff')[0].text, publish ? '已编辑' : '原留言')
  }
})
test('Y07 owner alone confirms typed pregnancy observations with two pressure values', (t) => {
  const { h, care, family } = setup(t)
  care.create(p)
  family.changeCare({ prefs: { personal: true } })
  const ai = h.util('agent'),
    key = ai.journalTarget()
  const actions = ai.replyCards([], key, Date.now(), 'm', p.voice).actions
  assert.equal(actions.length, 2)
  assert.equal(care.rows('weight').length, 0)
  for (const a of actions) ai.commitAction(a)
  const bp = care.rows('pressure')[0]
  assert.deepEqual([bp.high, bp.low, bp.owner], [112, 72, key.actor])
  assert.equal(care.rows('weight')[0].value, 65.4)
  care.remove(bp.id, bp.stamp)
  ai.commitAction(actions[1])
  assert.equal(care.rows('pressure').length, 0)
  family.changeCare({ prefs: { personal: false } })
  family.addLocalMember({ role: '陪诊人' })
  assert.equal(ai.replyCards([], ai.journalTarget(), Date.now(), 'm2', p.voice).actions.length, 0)
  assert.throws(() => ai.commitAction(actions[0]))
})
test('P02 report requires an explicitly selected image, archive and separately corrected follow-up', (t) => {
  const { h, care, family } = setup(t)
  care.create(p)
  family.changeCare({ prefs: { personal: true } })
  const ai = h.util('agent'),
    page = h.show('agent')
  const proposed = [
    { type: 'report', fields: { day: p.today, text: p.privateSentinel, followDay: p.visit.suggestedFollowUp } }
  ]
  const send = (paths) =>
    ai.replyCards(proposed, ai.journalTarget(), Date.now(), 'photo', '整理产检单', paths).actions
  assert.equal(send([]).length, 0)
  const actions = send(['/assets/report.jpg'])
  page.setData({ messages: [{ actions, state: 'done' }] })
  page.inspect(tap({ mode: 'report', message: 0, card: 0 }))
  const editor = h.show('trends')
  assert.equal(care.rows('visit').length, 0)
  assert.equal(editor.data.form.followDay, '2026-12-30')
  editor.careSave()
  const v = care.rows('visit')[0]
  assert.equal(v.photo, '/assets/report.jpg')
  assert.equal(editor.data.form.parent, v.id)
  editor.careField(change(p.visit.confirmedFollowUp, { field: 'day' }))
  editor.careSave()
  assert.deepEqual(
    care
      .rows('visit')
      .filter((x) => x.parent === v.id)
      .map((x) => x.day),
    ['2026-12-31']
  )
})

test('R01 R03 both stage grids open all nine editors and can be cancelled without writes', (t) => {
  const { h, care, store } = setup(t)
  personal(h)
  const ids = [store.baby().id, care.create(p)]
  for (const id of ids)
    for (const large of [false, true]) {
      care.select(id)
      store.large(large)
      const home = h.show('home')
      assert.equal(home.data.large, large)
      assert.equal(new Set(home.data.grid.map((v) => v.kind)).size, 9)
      for (const { kind } of home.data.grid) {
        home.openQuick()
        home.careForm(tap({ kind, day: p.today }))
        if (h.current() !== home) {
          assert.equal(h.current().route, 'pages/nursing/index')
          wx.navigateBack()
        } else assert.ok(['log', 'care'].includes(home.data.sheet), kind)
        home.closeSheet()
      }
      assert.deepEqual(care.rows(), [])
      assert.deepEqual(store.target().records, [])
      assert.deepEqual(store.target().timers, {})
    }
})

test('R02 local quota failure retains draft, offline changes survive restart and revoked toggles disappear', (t) => {
  const { h, care } = setup(t)
  const id = care.create(p)
  const page = h.show('home')
  page.careForm(tap({ kind: 'question' }))
  page.careField(change(p.privateSentinel, { field: 'text' }))
  const original = wx.setStorageSync
  wx.setStorageSync = () => {
    throw Error('quota')
  }
  page.careSave()
  wx.setStorageSync = original
  assert.equal(page.data.form.text, p.privateSentinel)
  assert.ok(page.data.formError)
  assert.deepEqual(care.rows(), [])
  page.careSave()
  const question = care.rows('question')[0]
  care.save({ ...question, text: '已修改' })
  const w = care.save({ kind: 'weight', value: 65, day: p.today, time: '11:20' })
  care.remove(w, care.rows('weight')[0].stamp)
  const r = h.reboot(),
    api = r.util('care')
  assert.equal(api.current().id, id)
  assert.equal(api.rows('question')[0].text, '已修改')
  assert.deepEqual(api.rows('weight'), [])
  const ledger = r.util('care-state')
  const shared = {
    kind: 'task',
    id: 't',
    target: id,
    stamp: 'server',
    owner: 'm1',
    rev: 2,
    audience: 'all',
    title: '已撤回'
  }
  const space = { linked: true, snapshot: { babies: [] }, care: { rows: [shared], pending: [] } }
  space.care = ledger.change(space, 'm2', { edits: [{ ...shared, done: true }] })
  const sending = { careOps: ledger.outgoing(space, 'm2') }
  const extra = { ...shared, id: 't2', title: '另一项安排' }
  const result = ledger.receive(space, { member: { id: 'm2' }, care: [extra] }, sending)
  assert.deepEqual(result.care.pending, [])
  assert.deepEqual(result.care.rows, [extra])
})
test('N02 R03 the bottle detail reaches its own trend and returns to the daily summary', (t) => {
  const { h } = careSample(t)
  const page = h.show('home')
  page.statTap(tap({ index: 0 }))
  page.careGo(tap({ page: 'trends', section: '趋势', metric: '瓶喂' }))
  assert.equal(h.current().data.trend.points.at(-1).value, 250)
  h.current().careBack()
  assert.equal(h.current(), page)
  assert.ok(renderer(h).render(page).some(n => n.props.id === 'home-today-card'))
  assert.equal(page.data.sheet, '')
})

test('P03 R02 retry a private upload and drop a revoked task before saving the shared snapshot', async (t) => {
  const { connectPg } = await import('./cloud-runtime.mjs')
  const { h, store } = setup(t)
  const cloud = h.util('cloud')
  personal(h)
  const snapshot = store.load(),
    calls = []
  let retry = false
  const id = 'verified-test'
  connectPg(h, {
    id,
    async rpc(_, req) {
      calls.push(req.action)
      if (req.action === 'getFamilyState') return { openid: id, snapshot, care: [], revision: 3 }
      if (req.action === 'uploadOriginal') {
        assert.equal(req.bytes, 'dGVzdA==')
        if (!retry) throw Error('断网')
        return { ok: true }
      }
      if (req.action === 'saveFamilySnapshot') {
        assert.ok(!JSON.stringify(req.snapshot).includes(p.privateSentinel))
        assert.equal(req.careOps.length, 1)
        assert.equal(req.careOps[0].photo, 'cloud://private/anxinya/ABCD2345/anxinya-report.jpg')
        return { snapshot, care: req.careOps, openid: id }
      }
      throw Error('unexpected request')
    }
  })
  wx.getFileSystemManager = () => ({ readFileSync: () => 'dGVzdA==' })
  const local = {
    id: 'n',
    kind: 'note',
    target: store.baby().id,
    photo: 'wxfile://usr/anxinya-report.jpg',
    text: p.privateSentinel
  }
  const data = {
    snapshot,
    familyCode: 'ABCD2345',
    careOps: [local, { id: 'old', rev: 2, kind: 'task', done: true }]
  }
  await assert.rejects(cloud.call('syncFamily', data, id))
  assert.deepEqual(calls, ['getFamilyState', 'uploadOriginal'])
  assert.ok(local.photo.startsWith('wxfile://'))
  retry = true
  const result = await cloud.call('syncFamily', data, id)
  assert.equal(result.care[0].id, 'n')
  assert.equal(calls.filter((a) => a === 'saveFamilySnapshot').length, 1)
})
