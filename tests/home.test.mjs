import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, tap, choice, change, personal } from './runtime.mjs'
import { renderer } from './templates.mjs'

test('App, four native tab pages, example profiles, global date, large text and the center button', (t) => {
  const h = runtime(t),
    home = h.show('home')
  assert.equal(home.data.babyName, '小芽')
  assert.equal(home.data.count, 11)
  assert.deepEqual(
    home.data.stats.map((s) => s.value),
    [330, 31, '1 / 2', 4.5]
  )
  assert.equal(home.data.tiles.length, 8)
  home.setMode({ detail: { large: true } })
  const date = h.util('date')
  const past = date.shift(date.dateKey(), -1)
  home.dateChange(change(past))
  for (const [index, name] of ['home', 'trends', 'meals', 'inventory'].entries()) {
    const p = h.show(name),
      bar = p.getTabBar()
    assert.equal(p.data.day, past)
    assert.equal(p.data.large, true)
    assert.deepEqual([bar.data.selected, bar.data.large], [[0, 1, 3, 4][index], true])
    bar.tap(tap({ page: 'quick' }))
    assert.equal(p.data.sheet, 'quick')
    assert.equal(bar.data.covered, true)
    p.closeSheet()
    assert.equal(bar.data.covered, false)
  }
  h.current()
    .getTabBar()
    .tap(tap({ page: 'home' }))
  assert.equal(h.current(), home)
  home.openProfiles()
  home.switchProfile(tap({ id: home.data.profiles[1].id }))
  assert.equal(home.data.babyName, '小满')
  home.editProfile(tap({}))
  home.profileField(change('团团', { field: 'name' }))
  home.saveProfile()
  assert.equal(home.data.babyName, '团团')
  assert.equal(home.data.count, 0)
  const next = h.reboot()
  assert.equal(next.show('meals').data.babyName, '团团')
  assert.equal(next.current().data.large, true)
})

test('all eight logger tiles open, controls edit, saved records reach the timeline, deletion can be canceled', (t) => {
  const h = runtime(t),
    store = personal(h),
    home = h.show('home'),
    r = renderer(h)
  const types = home.data.tiles.map((v) => v.type)
  for (const type of types) {
    r.find(home, (n) => n.events.tap && n.props.class === 'tile-main' && n.dataset.type === type).fire()
    const logger = r.find(home, (n) => n.tag === 'logger-form').component
    if (['breast', 'sleep'].includes(type)) logger.choose(choice('mode', '手动补记'))
    if (type === 'bottle') logger.choose(choice('milk', '瓶喂母乳'))
    if (type === 'pee') logger.picker(change(true, { field: 'red' }))
    if (type === 'care') logger.choose(choice('care', '抚触', true))
    if (type === 'health') logger.choose(choice('site', '右大腿'))
    r.find(
      home,
      (n) => n.owner === logger && n.tag === 'button' && n.props.class === 'primary' && n.events.tap
    ).fire()
    assert.equal(home.data.sheet, '', type)
    assert.equal(store.baby().records.at(-1).type, type)
    r.render(home)
  }
  assert.equal(store.baby().records.length, 8)
  assert.equal(home.data.count, 8)
  assert.equal(store.baby().records.find((v) => v.type === 'pee').red, true)
  home.filterTap(tap({ index: 2 }))
  assert.deepEqual(home.data.rows.map((r) => r.type).sort(), ['pee', 'poop'])
  const row = home.data.rows[0],
    open = r.find(home, (n) => n.dataset.action === 'edit' && n.dataset.id === row.id)
  open.fire()
  assert.equal(home.data.request.id, row.id)
  home.closeSheet()
  r.render(home)
  home.recordAction({ detail: { action: 'delete', id: row.id } })
  home.closeSheet()
  assert.equal(store.baby().records.length, 8)
  home.recordAction({ detail: { action: 'delete', id: row.id } })
  home.deleteRecord()
  assert.equal(store.baby().records.length, 7)
})

test('bottle stock, historical ratio snapshots, changing formula, insufficient stock rollback and exact refunds', (t) => {
  const h = runtime(t),
    s = personal(h),
    inv = h.util('inventory'),
    home = h.show('home')
  const item = (brand) => s.saveItem({ ...inv.blank(), brand, name: '一段', temp: 45 })
  const a = item('甲'),
    b = item('乙')
  const remaining = (id) => s.baby().items.find((i) => i.id === id).remaining
  function form(id) {
    home.openLog('bottle', {}, id)
    return h.logger(home)
  }
  let f = form()
  assert.equal(f.data.hint, '4勺 · 45℃')
  f.choose(choice('flags', '已拍嗝', true))
  f.save()
  const id = s.baby().records[0].id
  assert.equal(remaining(a), 782)
  assert.equal(s.baby().records[0].used, 18)
  s.saveItem({ ...s.baby().items[0], scoop: 5 })
  f = form(id)
  f.choose(choice('ml', 180))
  f.save()
  assert.equal(remaining(a), 773)
  f = form(id)
  f.formula(change(1))
  f.save()
  assert.equal(remaining(a), 800)
  assert.equal(remaining(b), 773)
  s.saveItem({ ...s.baby().items.find((i) => i.id === a), remaining: 1 })
  f = form(id)
  f.formula(change(0))
  f.save()
  assert.match(h.calls.toast.at(-1), /余量不足/)
  assert.equal(remaining(b), 773)
  assert.equal(s.baby().records[0].itemId, b)
  s.itemAction(b, 'delete')
  f = form(id)
  f.choose(choice('ml', 120))
  f.save()
  assert.equal(remaining(b), 782)
  f = form(id)
  f.choose(choice('milk', '瓶喂母乳'))
  f.save()
  assert.equal(remaining(b), 800)
  s.removeRecord(id)
  assert.equal(remaining(b), 800)
})

test('private stool photos use real media APIs, persist beyond temp storage and clean up on deletion', async (t) => {
  const h = runtime(t),
    s = personal(h),
    home = h.show('home')
  home.openLog('poop')
  const f = h.logger(home)
  for (const c of h.util('catalog').colors) {
    f.choose(choice('color', c.name))
    assert.equal(Boolean(f.data.alert), ['灰白陶土色', '暗红果冻色'].includes(c.name))
  }
  f.sample()
  assert.match(f.data.d.photo, /sample-stool/)
  assert.equal(f.data.d.private, true)
  await f.photo()
  assert.deepEqual(h.calls.photo[0].sourceType, ['album', 'camera'])
  const tmp = f.data.d.photo
  f.save()
  const row = s.baby().records[0]
  assert.match(row.photo, /^wxfile:\/\/usr\/anxinya-/)
  h.files.delete(tmp)
  assert.ok(h.files.has(row.photo))
  home.recordAction({ detail: { action: 'privacy', id: row.id } })
  assert.equal(home.data.rows[0].private, false)
  const next = h.reboot(),
    p = next.show('home')
  assert.equal(p.data.rows[0].photo, row.photo)
  assert.equal(p.data.rows[0].private, false)
  p.recordAction({ detail: { action: 'delete', id: row.id } })
  p.deleteRecord()
  assert.equal(next.files.has(row.photo), false)
})

test('D3 is a dated supplement record, fever warning uses actual age at the event', (t) => {
  const h = runtime(t),
    date = h.util('date'),
    bday = '2026-03-15',
    s = personal(h, '小宝', { birth: bday })
  const p = h.show('home')
  p.d3Tap()
  assert.equal(p.data.d3, true)
  p.d3Tap()
  assert.equal(p.data.d3, false)
  p.dateChange(change('2026-06-14'))
  p.openLog('health')
  const f = h.logger(p)
  f.choose(choice('sub', '量体温'))
  f.choose(choice('temp', 37.9))
  assert.equal(f.data.alert, '')
  f.choose(choice('temp', 38))
  assert.match(f.data.alert, /急诊/)
  f.picker(change('2026-06-15', { field: 'day' }))
  assert.equal(f.data.alert, '')
  f.save()
  assert.equal(s.baby().records[0].temp, 38)
  assert.equal(date.addMonths('2026-01-31', 3), '2026-04-30')
})

test('concurrent timers, pause, resume, side switch, background and restart keep millisecond precision', (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('home')
  p.quickLog(tap({ type: 'breast' }))
  p.quickLog(tap({ type: 'sleep' }))
  h.tick(2000)
  assert.equal(p.data.timers[0].total, '00:02')
  p.timerTap(tap({ type: 'breast', action: 'switch' }))
  h.tick(1000)
  p.timerTap(tap({ type: 'sleep', action: 'pause' }))
  p.timerTap(tap({ type: 'breast', action: 'pause' }))
  h.tick(4000)
  const next = h.reboot(),
    home = next.show('home'),
    store = next.util('store')
  assert.equal(home.data.timers.length, 2)
  assert.equal(home.data.timers[0].total, '00:03')
  home.timerTap(tap({ type: 'breast', action: 'switch' }))
  home.timerTap(tap({ type: 'breast', action: 'pause' }))
  home.timerTap(tap({ type: 'sleep', action: 'pause' }))
  next.tick(2000)
  for (const type of ['breast', 'sleep']) home.timerTap(tap({ type, action: 'finish' }))
  const [breast, sleep] = store.baby().records
  assert.equal(breast.left, 4000)
  assert.equal(breast.right, 1000)
  assert.equal(breast.duration, 5000)
  assert.equal(sleep.duration, 5000)
  assert.equal(sleep.segments.length, 2)
  assert.equal(home.data.timers.length, 0)
  home.openLog('sleep', {}, sleep.id)
  const f = next.logger(home)
  f.choose(choice('method', '抱睡'))
  f.save()
  assert.equal(store.baby().records[1].duration, 5000)
})

test('retroactive feeding and sleep persist on selected dates and split sleep across midnight', (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('home'),
    rec = h.util('records')
  p.dateChange(change('2026-06-12'))
  p.quickLog(tap({ type: 'breast' }))
  let f = h.logger(p)
  assert.equal(f.data.d.mode, '手动补记')
  f.choose(choice('minutes', 20))
  f.save()
  p.quickLog(tap({ type: 'sleep' }))
  f = h.logger(p)
  for (const [k, v] of Object.entries({
    startDay: '2026-06-12',
    startTime: '23:30',
    endDay: '2026-06-13',
    endTime: '01:00'
  }))
    f.picker(change(v, { field: k }))
  f.save()
  assert.equal(rec.stats(s.baby(), '2026-06-12').sleep, 0.5)
  assert.equal(rec.stats(s.baby(), '2026-06-13').sleep, 1)
  assert.equal(rec.stats(s.baby(), '2026-06-12').breast, 20)
  assert.throws(() => s.timer('sleep', 'start', { day: '2026-06-12' }), /历史日期/)
  p.statTap(tap({ index: 3 }))
  assert.equal(p.data.detailRows.length, 1)
})
