import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runtime, personal, tap, change } from './runtime.mjs'

const { pregnancy: p, care: c } = JSON.parse(readFileSync(new URL('../docs/pregnancy-care/fixtures.json', import.meta.url)))
function setup(t, day = p.today, time = '15:30') {
  const h = runtime(t, { now: new Date(day + 'T' + time + ':00').getTime() })
  return { h, care: h.util('care'), store: h.util('store'), family: h.util('family') }
}

test('A01 legacy journals survive repeated startup with revisions, preferences and active timers', t => {
  const { h, family, store } = setup(t)
  personal(h, '一')
  personal(h, '二')
  store.large(true)
  store.timer('sleep', 'start')
  const id = store.saveRecord({ type:'moment', day:p.today, time:'09:00', photos:['/assets/test.jpg'] })
  store.deleteRecord(id)
  store.saveRecord({ type:'moment', day:p.today, time:'09:01', photos:['/assets/test.jpg'] })
  const before = store.load()
  assert.ok(family.info().syncStatus.pendingDirty)
  const rebooted = h.reboot().reboot()
  assert.deepEqual(rebooted.util('store').load(), before)
  assert.equal(rebooted.util('care').current().stage, 'baby')
  assert.equal(rebooted.util('care').pregnancies().length, 0)
})

test('A02 pure pregnancy has no birth, survives restart and can coexist with an older child', t => {
  const { h, store, care } = setup(t)
  assert.throws(() => care.create({ due:'invalid' }))
  assert.ok(store.isOnboarding())
  const id = care.create(p)
  assert.equal(store.load().babies.length, 0)
  assert.equal(store.baby(), undefined)
  assert.throws(() => store.timer('sleep', 'start'))
  const r = h.reboot(), api = r.util('care')
  assert.equal(api.current().id, id)
  const s = personal(r)
  assert.equal(api.current().stage, 'baby')
  api.select(id)
  assert.equal(s.baby(), undefined)
  assert.equal(s.load().babies.length, 1)
})

test('A03 personal rows never enter a family snapshot, labels and view mode confer no ownership', t => {
  const { care, family, store } = setup(t)
  const id = care.create(p)
  care.save({ kind:'note', day:p.today, time:'10:00', text:p.privateSentinel })
  const me = family.info().member.id
  assert.equal(care.rows('note')[0].text, p.privateSentinel)
  assert.ok(!JSON.stringify(store.load()).includes(p.privateSentinel))
  family.addLocalMember({ role:'妈妈' })
  assert.equal(care.current().id, id)
  assert.deepEqual(care.rows('note'), [])
  assert.throws(() => care.save({ kind:'weight', day:p.today, time:'10:00', value:62 }))
  store.viewMode('viewer')
  assert.equal(care.current().owner, false)
  family.selectLocalMember(me)
  assert.equal(care.rows('note').length, 1)
})

test('N01 N02 N03 onboarding, stage navigation, action drawer, same-tab intent and viewer routes', t => {
  const { h, care, store } = setup(t)
  const home = h.show('home')
  home.careForm(tap({ kind:'due' }))
  home.closeSheet()
  assert.ok(store.isOnboarding())
  home.careForm(tap({ kind:'due' }))
  home.careField(change(p.due,{ field:'due' }))
  home.careSave()
  assert.equal(home.data.age.label, '36 周 4 天')
  assert.equal(home.data.age.daysToDue,24)
  for (const [route, section] of [['home','妈妈'],['trends','趋势'],['meals','物品'],['mine','偏好']]) {
    const page = h.show(route)
    page.sectionTap(tap({ section }))
    page.getTabBar().tap(tap({ page:'quick' }))
    assert.equal(h.current(),page)
    page.closeSheet()
    assert.equal(page.data.section,section)
  }
  assert.equal(care.rows().length,0)
  const meals = h.show('meals')
  meals.sectionTap(tap({section:'相册'}))
  assert.equal(h.current().getTabBar().data.selected,3)
  h.current().back()
  assert.equal(h.current(),meals)
  store.viewMode('viewer')
  const bar = h.show('moments').getTabBar()
  assert.equal(bar.data.selected,1)
  assert.equal(bar.data.tabs.length,3)
})
