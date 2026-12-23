import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap } from './runtime.mjs'
import { renderer } from './templates.mjs'

const byClass = (name) => (n) => n.props.class?.split(' ').includes(name)

test('last feed spans midnight but ignores pumping, future entries and other days in history', (t) => {
  const h = runtime(t, { now: new Date(2026, 5, 15, 0, 15).getTime() })
  const { feedSummary } = h.util('journey')
  const { epoch } = h.util('date')
  const now = Date.now()
  const records = [
    { type: 'breast', way: '吸奶器', at: now - 120000, pumpedMl: 100 },
    { type: 'bottle', at: now + 60000, ml: 300 },
    { type: 'breast', at: epoch('2026-06-14', '23:45'), duration: 900000 },
    { type: 'bottle', at: epoch('2026-06-14', '21:00'), ml: 120 }
  ]
  const live = feedSummary(records, '2026-06-15')
  assert.deepEqual(live, { stamp: '23:45', prefix: '昨天 ', detail: '亲喂 15 分钟', elapsed: '30 分钟', metric: '亲喂' })
  assert.equal(feedSummary(records, '2026-06-14').elapsed, '')
  assert.equal(feedSummary(records, '2026-06-13'), null)
  assert.equal(feedSummary(records.slice(0, 2), '2026-06-15'), null)
})

test('a single bottle shortcut updates the cover, idle minutes and chart destination', (t) => {
  const h = runtime(t), view = renderer(h), store = personal(h)
  const home = h.show('home')
  assert.equal(home.data.feed, null)
  view.find(home, (n) => n.props.class === 'micro' && n.dataset.type === 'bottle').fire()
  assert.equal(store.baby().records.length, 1)
  assert.equal(home.data.feed.elapsed, '刚刚')
  h.tick(61000)
  assert.equal(home.data.feed.elapsed, '1 分钟')
  view.find(home, byClass('journal-lead')).fire()
  assert.equal(h.current().data.section, '趋势')
  assert.equal(h.current().data.metricName, '瓶喂')
})

test('quick entry retains the calendar date and requires confirmation after a type change', (t) => {
  const h = runtime(t), view = renderer(h), store = personal(h)
  const tr = h.show('trends')
  const yesterday = h.util('date').shift(tr.data.today, -1)
  tr.setData({ selectedDay: yesterday })
  tr.openQuick()
  view.find(tr, (n) => n.dataset.mode === 'voice').fire()
  assert.equal(tr.data.quickVoice, true)
  assert.equal(view.render(tr).some(byClass('care-grid')), false)
  tr.selectComponent = () => ({ data: { recording: true } })
  tr.quickMode(tap({ mode: 'type' }))
  assert.equal(tr.data.quickVoice, true)
  tr.selectComponent = () => null
  view.find(tr, (n) => n.dataset.mode === 'type').fire()
  view.find(tr, (n) => n.text === '记小便').fire()
  assert.equal(tr.data.request.type, 'pee')
  assert.equal(tr.data.request.day, yesterday)
  assert.equal(store.baby().records.length, 0)
})

test('night mode follows this device across tab, timer and app restart without editing the journal', (t) => {
  const h = runtime(t), view = renderer(h), store = personal(h)
  const home = h.show('home'), before = structuredClone(store.baby())
  view.find(home, byClass('light-switch')).fire()
  assert.equal(home.data.night, true)
  assert.equal(home.getTabBar().data.night, true)
  home.primaryTap(tap({ type: 'breast' }))
  assert.equal(h.current().data.night, true)
  wx.navigateBack()
  assert.deepEqual(store.baby(), before)
  const restarted = h.reboot()
  const mine = restarted.show('mine')
  assert.equal(mine.data.night, true)
  mine.toggleNight()
  assert.equal(restarted.show('trends').data.night, false)
})

test('a trend reports days with samples and never turns gaps into zero measurements', (t) => {
  const h = runtime(t), { series } = h.util('care-calendar')
  const model = series({ '2026-06-14': [{ record: { type: 'bottle', ml: 120 } }] }, '瓶喂', '2026-06-15', false)
  assert.equal(model.average, '120 mL')
  assert.equal(model.count, 1)
  assert.equal(model.points[5].tick, 14)
  assert.equal(model.points[6].display, '—')
})

test('Yaya profile drawer uses the chosen ID and keeps drafts scoped to each profile', (t) => {
  const h = runtime(t), view = renderer(h), store = personal(h, '小满')
  const first = store.baby().id
  personal(h, '小安')
  h.show('home').openAgent()
  const p = h.current()
  p.editDraft({ detail: { value: '小安的晚饭' } })
  view.find(p, byClass('baby-picker')).fire()
  assert.equal(p.data.sheet, 'babies')
  view.find(p, (n) => n.dataset.id === first && byClass('model-option')(n)).fire()
  assert.equal(store.baby().id, first)
  assert.equal(p.data.sheet, '')
  assert.equal(p.data.draft, '')
})

test('the WHO fallback follows live theme changes without moving any data points', (t) => {
  const h = runtime(t)
  personal(h)
  const tr = h.show('trends')
  tr.sectionTap(tap({ section: '成长' }))
  const day = tr.data.fallback, chart = tr._chart
  assert.ok(day)
  tr.toggleNight()
  assert.notEqual(tr.data.fallback, day)
  assert.deepEqual(tr._chart, chart)
  tr.toggleNight()
  assert.equal(tr.data.fallback, day)
})
