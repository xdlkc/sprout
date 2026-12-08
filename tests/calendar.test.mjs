import test from 'node:test'
import assert from 'node:assert/strict'
import calendar from '../miniprogram/utils/calendar.js'
import dates from '../miniprogram/utils/date.js'
import { change, personal, runtime, tap } from './runtime.mjs'
import { renderer } from './templates.mjs'

const { buildCalendar } = calendar
const { epoch } = dates

test('Sunday-first grids pad whole weeks, including leap February, and clamp both range edges', () => {
  const render = (month, selected = '2024-02-29') =>
    buildCalendar(null, month, selected, '2024-02-10', '2024-03-12', '2024-03-05')
  const feb = render('2023-12', '2020-01-01')
  assert.deepEqual(feb.weekdays, ['日', '一', '二', '三', '四', '五', '六'])
  assert.deepEqual([feb.monthLabel, feb.canPrev, feb.canNext, feb.selectedDay], ['2024年2月', false, true, '2024-02-10'])
  assert.equal(feb.grid.length, 35)
  assert.ok(feb.grid.slice(0, 4).every((c) => c.blank && !c.day))
  assert.deepEqual(feb.grid.slice(4, 6).map((c) => [c.num, c.disabled]), [[1, true], [2, true]])
  assert.deepEqual(feb.grid.slice(-3).map((c) => c.num || null), [29, null, null])
  assert.ok(feb.grid.find((c) => c.isSelected).num === 10)
  const mar = render('2025-01', '2024-04-20')
  assert.deepEqual([mar.grid.length, mar.canNext, mar.selectedDay], [42, false, '2024-03-12'])
  assert.equal(mar.grid.find((c) => c.isToday).num, 5)
  assert.ok(mar.grid.find((c) => c.num === 13).disabled)
  const fourWeeks = buildCalendar(null, '2026-02', '2026-02-01', '2025-01-01', '2027-01-01')
  assert.equal(fourWeeks.grid.length, 28)
  assert.ok(fourWeeks.grid.every((c) => c.num && !c.blank))
})

test('daily and monthly summaries distinguish intake, nursing, pumping, measurements and actual meal slots', () => {
  const day = '2026-11-05', at = epoch(day, '09:00')
  const records = [
    { type: 'bottle', ml: 90 }, { type: 'bottle', ml: 120 },
    { type: 'breast', duration: 15 * 60000 }, { type: 'breast', way: '吸奶器', duration: 8 * 60000, pumpedMl: 65 },
    { type: 'poop' }, { type: 'pee' }, { type: 'pee' },
    { type: 'sleep', end: at + 90 * 60000 }, { type: 'moment' },
    { type: 'growth', weight: 4.2 }, { type: 'growth', at: at - 1, weight: 4.1, length: 53 },
    { type: 'care' }, { type: 'health', dose: '乙肝-1' }
  ].map((r) => ({ at, ...r }))
  const b = { birth: day, records: [...records,
    { type: 'growth', at: epoch('2026-11-04'), weight: 8 }, { type: 'bottle', at: epoch('2026-11-10'), ml: 100 }],
    days: {
      [day]: { water: 250, meals: [{ time: '08:00', foods: [] }, { foods: ['小米粥', '鸡蛋'] }, { photo: 'meal.jpg' }, { status: ['情绪好'] }] },
      '2026-11-06': { water: 0, meals: [{ time: '07:30', foods: [], status: [] }] },
      '2026-11-07': { water: 200 },
      '2026-11-08': { meals: [{ foods: ['苹果'] }] }
    }, checked: { '乙肝-1': day, '卡介苗-1': '2026-11-08' } }
  const render = (selected) => buildCalendar(b, '2026-11', selected, b.birth, '2026-11-09', '2026-11-09')
  const { grid, daySummary: d, monthSummary: m } = render(day)
  assert.deepEqual(grid.find((c) => c.day === day).dots.map((dot) => dot.color),
    ['#cf916c', '#7ea3b5', '#9a88ad', '#5c8a67'])
  assert.deepEqual([d.prettyDate, d.ageLabel, d.totalEntries], ['11月5日 · 周四', '出生第 1 天', 17])
  assert.deepEqual([d.milkMl, d.breastMinutes, d.pumpedMl, d.pumpedMinutes, d.sleepHours, d.poop, d.pee, d.meals, d.waterMl],
    [210, 15, 65, 8, 1.5, 1, 2, 3, 250])
  assert.deepEqual(d.measurements, { weight: 4.2, length: 53 })
  assert.ok(d.metrics.some((v) => v.label === '吸奶' && v.value === '65 ml · 8 分钟'))
  assert.ok(d.metrics.some((v) => v.value.includes('4.2 kg') && v.value.includes('53 cm')))
  assert.deepEqual(m, { activeDays: 3, totalEntries: 20, milkMl: 210, breastMinutes: 15, pumpedMl: 65, pumpedMinutes: 8,
    sleepDays: 1, avgSleepHours: 1.5, momentsAndMeals: { moments: 1, growth: 2, meals: 4, latestWeight: 4.2 } })
  assert.ok(render('2026-11-06').daySummary.empty)
  for (const num of [4, 6, 10]) assert.deepEqual(grid.find((c) => c.num === num).dots, [])
  for (const num of [7, 8]) assert.deepEqual(grid.find((c) => c.num === num).dots.map((v) => v.key), ['milestone'])
})

test('paused and overnight sleep contributes hours on each local day and one entry on its start date', () => {
  const a = epoch('2026-10-31', '23:00'), b = epoch('2026-11-01', '01:30')
  const c = epoch('2026-11-02', '23:00'), end = epoch('2026-11-03', '02:00')
  const baby = { birth: '2026-10-01', records: [
    { type: 'sleep', at: a, end: b, segments: [[a, epoch('2026-11-01', '00:15')], [epoch('2026-11-01', '00:45'), b]] },
    { type: 'sleep', at: c, duration: end - c },
    { type: 'sleep', at: epoch('2026-11-04', '23:30'), end: epoch('2026-11-05') }
  ] }
  const render = (month, selected) => buildCalendar(baby, month, selected, baby.birth, '2026-11-30')
  const nov = render('2026-11', '2026-11-01')
  assert.deepEqual([nov.monthSummary.activeDays, nov.monthSummary.totalEntries, nov.monthSummary.avgSleepHours],
    [4, 2, 1.1])
  assert.deepEqual([nov.daySummary.totalEntries, nov.daySummary.sleepHours, nov.daySummary.empty], [0, 1, false])
  assert.deepEqual(render('2026-10', '2026-11-03').daySummary.metrics, [{ label: '睡眠', value: '2 小时' }])
  assert.equal(render('2026-10', '2026-10-31').monthSummary.avgSleepHours, 1)
  assert.ok(nov.grid.find((cell) => cell.num === 5).dots.length === 0)
})

function button(view, page, className) {
  return view.find(page, (n) => n.tag === 'button' && n.props.class?.split(' ').includes(className))
}

test('the Home date entry previews locally, dismiss, confirm, and preserve programmatic dateChange', (t) => {
  const h = runtime(t)
  personal(h, '小芽')
  const home = h.show('home'), view = renderer(h)
  const today = home.data.today, previous = dates.shift(today, -1)
  button(view, home, 'open-calendar').fire()
  assert.equal(home.data.sheet, 'calendar')
  view.find(home, (n) => n.dataset.day === previous).fire()
  assert.equal(view.find(home, (n) => n.tag === 'calendar-picker').component.data.calendar.daySummary.day, previous)
  assert.equal(home.data.day, today)
  home.closeSheet()
  assert.equal(view.render(home).some((n) => n.props.class?.split(' ').includes('timeline-calendar')), false, 'the timeline count is plain text, not a second calendar entry')
  assert.equal(view.find(home, (n) => n.props.class?.includes('timeline-count')).text, '0 条')
  button(view, home, 'open-calendar').fire()
  assert.equal(view.find(home, (n) => n.tag === 'calendar-picker').component.data.calendar.selectedDay, today)
  view.find(home, (n) => n.dataset.day === previous).fire()
  view.find(home, (n) => n.text === '查看这一天').fire()
  assert.deepEqual([home.data.sheet, home.data.day, h.app.globalData.day], ['', previous, previous])
  button(view, home, 'open-calendar').fire()
  button(view, home, 'calendar-today').fire()
  view.find(home, (n) => n.dataset.day === today).fire()
  assert.deepEqual([home.data.sheet, home.data.day], ['', today])
  home.dateChange(change(previous))
  assert.equal(home.data.day, previous)
})

test('compact mode uses the edited profile, enforces bounds, and emits an immediately usable value', (t) => {
  const h = runtime(t), store = h.util('store'), rec = h.util('records')
  const today = dates.dateKey(), previous = dates.shift(today, -1)
  personal(h, '示例宝宝', { birth: previous })
  const sample = store.baby()
  for (const type of ['bottle', 'sleep', 'poop', 'growth']) {
    const draft = rec.draft(sample, type, today)
    if (type === 'growth') {
      draft.weight = 4.5
      draft.growthKeys = ['weight']
    }
    store.saveRecord(draft)
  }
  personal(h, '新宝宝', { birth: today })
  const events = []
  const picker = h.component('calendar-picker',
    { summary: false, value: today, start: previous, end: today, profile: sample.id },
    { change: (e) => events.push(e.detail) })
  assert.equal(picker.data.calendar.grid.find((c) => c.day === today).dots.length, 4)
  picker.pick(tap({ day: dates.shift(previous, -1) }))
  picker.stepMonth(tap({ by: -1 }))
  assert.equal(picker.data.calendar.month, today.slice(0, 7))
  picker.pick(tap({ day: previous }))
  picker.goToday()
  assert.deepEqual(events, [{ value: previous }, { value: today }])
  picker.setData({ profile: '', start: today })
  assert.ok(picker.data.calendar.daySummary.empty)
  assert.equal(picker.data.calendar.grid.filter((c) => c.day && !c.disabled).length, 1)
})

test('inline form calendars emit the existing change payload, preserve sibling controls and collapse', (t) => {
  const h = runtime(t), store = personal(h), home = h.show('home'), view = renderer(h)
  const day = dates.shift(home.data.today, -1)
  function choose(page, match) {
    const field = view.find(page, (n) => n.tag === 'date-field' && match(n)).component
    view.find(page, (n) => n.owner === field && n.tag === 'button').fire()
    assert.equal(field.data.expanded, true)
    assert.ok(!view.render(page).some((n) => n.props.class === 'month-summary'))
    view.find(page, (n) => n.tag === 'button' && n.dataset.day === day).fire()
    assert.equal(field.data.expanded, false)
    assert.equal(view.render(page).filter((n) => n.tag === 'calendar-picker').length, 0)
    return field
  }
  home.openLog('pee')
  const logger = view.find(home, (n) => n.tag === 'logger-form').component
  choose(home, (n) => n.dataset.field === 'day')
  assert.equal(logger.data.d.day, day)
  assert.ok(view.find(home, (n) => n.tag === 'picker' && n.props.mode === 'time'))
  home.closeSheet()
  home.openLog('sleep', { mode: '手动补记' })
  choose(home, (n) => n.dataset.field === 'startDay')
  choose(home, (n) => n.dataset.field === 'endDay')
  const sleep = view.find(home, (n) => n.tag === 'logger-form').component.data.d
  assert.deepEqual([sleep.startDay, sleep.endDay], [day, day])
  home.closeSheet()
  home.editProfile(tap({}))
  choose(home, (n) => n.dataset.field === 'birth')
  assert.equal(home.data.profileDraft.birth, day)
  home.closeSheet()
  home.openLog('breast', { mode: 'manual' })
  const nursing = h.current()
  choose(nursing, (n) => n.dataset.field === 'day')
  assert.equal(nursing.data.draft.day, day)
  const moments = h.show('moments')
  moments.compose()
  choose(moments, (n) => n.dataset.field === 'day')
  assert.equal(moments.data.draft.day, day)
  const inventory = h.show('inventory')
  inventory.itemEdit(tap({}))
  inventory.itemField(change(true, { field: 'opened' }))
  choose(inventory, (n) => n.dataset.field === 'openDate')
  assert.equal(inventory.data.itemDraft.openDate, day)
  const trends = h.show('trends')
  trends.selectView(tap({ index: 3 }))
  choose(trends, (n) => n.dataset.id === '乙肝-1')
  assert.equal(store.baby().checked['乙肝-1'], day)
})
