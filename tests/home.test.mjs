import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { runtime, tap, choice, change, personal } from './runtime.mjs'
import { renderer } from './templates.mjs'

test('onboarding placeholder converts into a newborn with zero sample data across sync and restart', (t) => {
  const h = runtime(t, { now: new Date(2026, 10, 29, 8).getTime() })
  const s = h.util('store'), home = h.show('home'), view = renderer(h)
  const before = s.load(), id = s.baby().id, today = home.data.today
  assert.equal(s.isOnboarding(), true)
  assert.equal(home.data.onboarding, true)
  assert.equal(s.baby().name, '宝宝')
  assert.deepEqual([s.baby().records.length, s.baby().items.length, Object.keys(s.baby().checked).length], [0, 0, 0])
  view.find(home, (n) => n.props.id === 'onboarding-create-btn').fire()
  assert.equal(home.data.profileDraft.id, id)
  assert.equal(home.data.profileDraft.name, '')
  assert.equal(home.data.canDeleteProfile, false)
  const nickname = view.find(home, (n) => n.dataset.field === 'name')
  assert.equal(nickname.props.maxlength, '16')
  nickname.fire('input', { value: '晨晨' })
  view.find(home, (n) => n.dataset.sex === 'boys').fire()
  view.find(home, (n) => n.dataset.field === 'birth').fire('change', { value: today })
  view.find(home, (n) => n.props.id === 'birth-details').fire()
  home.profileField(choice('gest', 40))
  view.find(home, (n) => n.dataset.v === '剖宫产').fire()
  home.saveProfile()
  const b = s.baby()
  assert.deepEqual([b.id, b.name, b.sex, b.birth, b.gest, b.delivery, b.stage],
    [id, '晨晨', 'boys', '2026-11-29', 40, '剖宫产', 0])
  assert.equal(Object.hasOwn(b, 'demo'), false)
  assert.equal(Object.hasOwn(b, 'onboarding'), false)
  assert.equal(s.isOnboarding(), false)
  assert.deepEqual([b.records, b.items, b.days, b.timers, b.checked], [[], [], {}, {}, {}])
  assert.equal(home.data.onboarding, false)
  assert.equal(home.data.count, 0)
  const merged = h.util('workspace').merge(before, s.load())
  assert.deepEqual(merged.babies, [b])
  const meals = h.reboot().show('meals')
  assert.deepEqual([meals.data.babyName, meals.data.delivery, meals.data.stage], ['晨晨', '剖宫产', 0])
})

test('real records constrain birth changes and stage follows age on creation', (t) => {
  const h = runtime(t), s = h.util('store'), { dateKey, shift } = h.util('date'), today = dateKey()
  const draft = { name: '宝宝', birth: today, gest: 40 }
  assert.throws(() => s.saveProfile({ ...draft, name: ' ' }), /请填写宝宝昵称/)
  assert.throws(() => s.saveProfile({ ...draft, birth: '' }), /请选择出生日期/)
  assert.throws(() => s.saveProfile({ ...draft, birth: shift(today, 1) }), /出生日期不能晚于今天/)
  for (const [age, stage] of [[6, 0], [7, 1], [13, 1], [14, 2], [29, 2], [30, 3]]) {
    s.saveProfile({ ...draft, birth: shift(today, -age) })
    assert.equal(s.baby().stage, stage)
  }
  const b = s.baby()
  s.saveRecord(h.util('records').draft(b, 'pee', shift(today, -5)))
  s.saveRecord(h.util('records').draft(b, 'pee', shift(today, -7)))
  assert.throws(() => s.saveProfile({ ...draft, id: b.id }), {
    message: '出生日期晚于最早记录（' + shift(today, -7) + '），请先删除早期记录或新建宝宝档案'
  })
  assert.equal(s.baby().birth, b.birth)
  assert.equal(s.baby().records.length, 2)
})

test('adding a second baby converts an unused placeholder or keeps existing siblings intact', (t) => {
  const h = runtime(t), s = h.util('store'), inv = h.util('inventory')
  s.saveProfile({ ...s.baby(), name: '大宝', sex: 'girls' })
  const first = s.baby()
  s.saveItem({ ...inv.blank(), ...inv.presets[0] })
  s.saveProfile({ name: '二宝', birth: h.util('date').dateKey(), sex: 'boys', gest: 39 })
  const second = s.baby()
  assert.deepEqual(s.load().babies.map((b) => b.id), [first.id, second.id])
  assert.equal(s.load().babies[0].items.length, 1)
  assert.equal(s.baby().id, second.id)
})

test('profile deletion can be canceled, switches active babies, and protects the last baby', (t) => {
  const h = runtime(t), s = personal(h, '小芽')
  s.saveProfile({ name: '小满', birth: h.util('date').dateKey(), sex: 'boys', gest: 39 })
  const [first, second] = s.load().babies
  s.switchBaby(first.id)
  const home = h.show('home'), view = renderer(h)
  home.editProfile(tap({ id: first.id }))
  home.profileField(change('未保存', { field: 'name' }))
  view.find(home, (n) => n.dataset.id === first.id && n.props.class === 'danger').fire()
  assert.equal(home.data.sheet, 'deleteProfile')
  home.keepProfile()
  assert.equal(home.data.profileDraft.name, '未保存')
  assert.equal(s.baby().name, '小芽')
  home.openProfiles()
  home.confirmDeleteProfile(tap({ id: first.id }))
  home.deleteProfile()
  assert.equal(s.baby().id, second.id)
  assert.equal(home.data.profiles.length, 1)
  assert.throws(() => s.deleteProfile(second.id), /至少保留/)
  assert.equal(h.reboot().util('store').baby().id, second.id)
})

test('date arrows and return to today share the selected day across tabs and stop at birth and today', (t) => {
  const h = runtime(t), date = h.util('date'), today = date.dateKey(), birth = date.shift(today, -2)
  personal(h, '团团', { birth })
  const home = h.show('home'), view = renderer(h)
  const arrow = (p, by) => view.find(p, (n) => n.props.class === 'tool day-step' && Number(n.dataset.by) === by)
  assert.equal(arrow(home, 1).props.disabled, true)
  arrow(home, -1).fire()
  assert.equal(home.data.day, date.shift(today, -1))
  const trends = h.show('trends')
  arrow(trends, -1).fire()
  trends.stepDay(tap({ by: -1 }))
  assert.equal(trends.data.day, birth)
  assert.equal(arrow(trends, -1).props.disabled, true)
  const meals = h.show('meals')
  assert.equal(meals.data.day, birth)
  arrow(meals, 1).fire()
  assert.equal(meals.data.day, date.shift(today, -1))
  view.find(meals, (n) => n.props.class === 'tool day-today').fire()
  meals.stepDay(tap({ by: 1 }))
  assert.equal(h.show('home').data.day, today)
})

test('App, five native tab pages, baby profiles, global date, large text and the center button', (t) => {
  const h = runtime(t),
    s = personal(h, '小芽'),
    rec = h.util('records'),
    date = h.util('date'),
    today = date.dateKey()
  s.saveRecord(rec.draft(s.baby(), 'bottle', today))
  s.saveProfile({ name: '小满', birth: date.shift(today, -30), sex: 'boys', gest: 39 })
  s.switchBaby(s.load().babies[0].id)
  const home = h.show('home')
  assert.equal(home.data.babyName, '小芽')
  assert.equal(home.data.count, 1)
  assert.deepEqual(
    home.data.stats.map((st) => st.value),
    [120, null, null, null]
  )
  assert.equal(home.data.tiles.length, 8)
  home.setMode({ detail: { large: true } })
  const past = date.shift(today, -1)
  home.dateChange(change(past))
  for (const [index, name] of ['home', 'trends', 'meals', 'inventory', 'mine'].entries()) {
    const p = h.show(name),
      bar = p.getTabBar()
    assert.equal(p.data.day, past)
    assert.equal(p.data.large, true)
    assert.deepEqual([bar.data.selected, bar.data.large], [[0, 1, 3, 3, 4][index], true])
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

test('Home shows four primary tiles plus 更多…, 换尿布 asks 大便 or 小便, and all eight loggers still save to the timeline', (t) => {
  const h = runtime(t),
    store = personal(h),
    home = h.show('home'),
    r = renderer(h)
  const primary = r.render(home).filter((n) => n.props.class === 'tile-main' && n.owner === home)
  assert.deepEqual(primary.map((n) => n.text), ['亲喂', '瓶喂', '换尿布', '睡眠', '更多…'])
  assert.equal(home.data.tiles.length, 8, 'the full catalogue stays available for the quick-add drawer')
  r.find(home, (n) => n.props.class === 'tile-main' && n.text === '更多…').fire()
  assert.equal(home.data.sheet, 'quick')
  home.closeSheet()
  const openLogger = (type) => {
    if (['breast', 'bottle', 'sleep'].includes(type)) {
      r.find(home, (n) => n.events.tap && n.props.class === 'tile-main' && n.dataset.type === type).fire()
    } else if (['poop', 'pee'].includes(type)) {
      r.find(home, (n) => n.props.class === 'tile-main' && n.dataset.type === 'diaper').fire()
      assert.equal(home.data.sheet, 'diaper')
      const choices = r.render(home).filter((n) => n.props.class === 'diaper-choice')
      assert.deepEqual(choices.map((n) => n.dataset.type), ['poop', 'pee'])
      choices.find((n) => n.dataset.type === type).fire()
      assert.equal(home.data.request.type, type)
    } else home.logTap(tap({ type }))
  }
  const types = home.data.tiles.map((v) => v.type)
  for (const type of types) {
    openLogger(type)
    if (type === 'breast') {
      const page = h.current()
      r.find(page, (n) => n.dataset.mode === 'manual').fire()
      r.find(page, (n) => n.props.class?.includes('save-feed')).fire()
    } else {
      const logger = r.find(home, (n) => n.tag === 'logger-form').component
      if (type === 'sleep') logger.choose(choice('mode', '手动补记'))
      if (type === 'bottle') logger.choose(choice('milk', '瓶喂母乳'))
      if (type === 'pee') logger.picker(change(true, { field: 'red' }))
      if (type === 'care') logger.choose(choice('care', '抚触', true))
      if (type === 'growth') logger.choose(choice('weight', 5.2))
      if (type === 'health') logger.choose(choice('site', '右大腿'))
      r.find(
        home,
        (n) => n.owner === logger && n.tag === 'button' && n.props.class === 'primary' && n.events.tap
      ).fire()
    }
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

test('Home leaves the age to the header without a D3 toggle, and Health records supplements and age-specific fever warnings', (t) => {
  const h = runtime(t),
    date = h.util('date'),
    bday = '2026-03-15',
    s = personal(h, '小宝', { birth: bday })
  const p = h.show('home')
  const nodes = renderer(h).render(p)
  assert.ok(nodes.some((n) => n.tag === 'baby-header'))
  for (const gone of ['age', 'hero-title', 'cradle', 'd3', 'voice-entry'])
    assert.equal(nodes.some((n) => n.props.class?.split(' ').includes(gone)), false, gone)
  p.quickLog(tap({ type: 'health' }))
  const supplementForm = h.logger(p)
  supplementForm.choose(choice('sub', '喂补剂/药'))
  supplementForm.save()
  const supplement = s.baby().records[0]
  assert.deepEqual([supplement.sub, supplement.med], ['喂补剂/药', '维生素D3'])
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
  assert.equal(s.baby().records.at(-1).temp, 38)
  assert.equal(date.addMonths('2026-01-31', 3), '2026-04-30')
})

test('switch commits ten seconds on the left and starts a fresh fifteen-second right feed', (t) => {
  const h = runtime(t), s = personal(h), timers = h.util('timers'), rec = h.util('records')
  const start = Date.now(), day = h.util('date').dateKey(start)
  s.timer('breast', 'start', { day }, start)
  const leftId = s.timer('breast', 'switch', {}, start + 10000)
  assert.ok(leftId)
  const [left] = s.baby().records
  assert.deepEqual([left.id, left.at, left.type, left.side, left.drained, left.duration, left.left, left.right],
    [leftId, start, 'breast', '左侧', '左侧', 10000, 10000, 0])
  const active = s.baby().timers.breast
  assert.deepEqual([active.started, active.anchor, active.segments], [start + 10000, start + 10000, []])
  assert.deepEqual(timers.display(active, start + 10000),
    { type: 'breast', side: '右侧', running: true, total: '00:00', current: '00:00' })
  const rightId = s.timer('breast', 'finish', {}, start + 25000)
  const right = s.baby().records[1]
  assert.notEqual(rightId, leftId)
  assert.deepEqual([right.id, right.at, right.side, right.drained, right.duration, right.left, right.right],
    [rightId, start + 10000, '右侧', '右侧', 15000, 0, 15000])
  assert.deepEqual(s.baby().timers, {})
  assert.equal(rec.stats(s.baby(), day).count, 2)
  assert.equal(rec.stats(s.baby(), day).breast, 0.4)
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
  assert.equal(home.data.timers[0].total, '00:01')
  home.timerTap(tap({ type: 'breast', action: 'switch' }))
  assert.equal(home.data.timers[0].running, true)
  home.timerTap(tap({ type: 'sleep', action: 'pause' }))
  next.tick(2000)
  for (const type of ['breast', 'sleep']) home.timerTap(tap({ type, action: 'finish' }))
  const rows = store.baby().records, sleep = rows[3]
  assert.deepEqual(rows.slice(0, 3).map((r) => [r.side, r.duration, r.left, r.right]),
    [['左侧', 2000, 2000, 0], ['右侧', 1000, 0, 1000], ['左侧', 2000, 2000, 0]])
  assert.equal(sleep.duration, 5000)
  assert.equal(sleep.segments.length, 2)
  assert.equal(home.data.timers.length, 0)
  home.openLog('sleep', {}, sleep.id)
  const f = next.logger(home)
  f.choose(choice('method', '抱睡'))
  f.save()
  assert.equal(store.baby().records.find((r) => r.id === sleep.id).duration, 5000)
})

test('empty and same-side switches, reset and cancel create no records and preserve the other timer', (t) => {
  const h = runtime(t), s = personal(h), now = Date.now()
  s.timer('breast', 'start', { side: '右侧' }, now)
  s.timer('sleep', 'start', { method: '抱睡' }, now)
  assert.equal(s.timer('breast', 'switch', {}, now), null)
  assert.equal(s.baby().timers.breast.side, '左侧')
  s.timer('breast', 'pause', {}, now + 100)
  const paused = s.baby().timers.breast
  assert.equal(s.timer('breast', 'switch', { side: '左侧' }, now + 200), null)
  assert.deepEqual(s.baby().timers.breast, paused)
  s.timer('breast', 'reset', {}, now + 300)
  const fresh = s.baby().timers.breast
  assert.deepEqual([fresh.side, fresh.started, fresh.anchor, fresh.segments], ['左侧', now + 300, now + 300, []])
  s.timer('breast', 'cancel', {}, now + 400)
  assert.equal(s.baby().timers.breast, undefined)
  assert.equal(s.baby().timers.sleep.started, now)
  s.timer('sleep', 'reset', {}, now + 500)
  assert.equal(s.baby().timers.sleep.method, '抱睡')
  assert.equal(s.baby().timers.sleep.anchor, now + 500)
  s.timer('sleep', 'reset', { method: '奶睡' }, now + 600)
  assert.equal(s.baby().timers.sleep.method, '奶睡')
  s.timer('sleep', 'cancel')
  assert.deepEqual([s.baby().timers, s.baby().records], [{}, []])
})

test('a fresh feed suggests the opposite of the latest drained side, with a fallback for older records', (t) => {
  const h = runtime(t), s = personal(h), now = Date.now()
  const nextSide = (side) => {
    s.timer('breast', 'start', { side }, now)
    const started = s.baby().timers.breast.side
    s.timer('breast', 'cancel')
    return started
  }
  assert.equal(nextSide(), '左侧')
  const draft = h.util('records').draft(s.baby(), 'breast', h.util('date').dateKey())
  s.saveRecord({ ...draft, time: '12:30', side: '右侧', drained: '左侧' })
  s.saveRecord({ ...draft, time: '07:00', drained: '右侧' })
  assert.equal(nextSide(), '右侧')
  assert.equal(nextSide('左侧'), '左侧')
  s.transact((b) => { delete b.records[0].drained })
  assert.equal(nextSide(), '左侧')
})

test('a failed switch leaves the previous timer intact and a retry saves the side once', (t) => {
  const h = runtime(t), s = personal(h), now = Date.now()
  s.timer('breast', 'start', {}, now)
  const initial = s.baby().timers.breast, write = wx.setStorageSync
  wx.setStorageSync = () => { throw Error('quota') }
  try {
    assert.equal(s.timer('breast', 'switch', { side: '左侧' }, now + 2100), null)
    assert.throws(() => s.timer('breast', 'switch', { side: '右侧' }, now + 2100), /保存失败/)
    assert.deepEqual(s.baby().timers.breast, initial)
    assert.deepEqual(s.baby().records, [])
  } finally { wx.setStorageSync = write }
  const id = s.timer('breast', 'switch', { side: '右侧' }, now + 2700)
  assert.equal(s.timer('breast', 'switch', { side: '右侧' }, now + 3000), null)
  assert.deepEqual(s.baby().records.map((r) => [r.id, r.duration]), [[id, 2700]])
})

test('finishing and editing a timer persisted by the old version preserves both side totals', (t) => {
  const h = runtime(t), s = personal(h), start = Date.now()
  s.transact((b) => {
    b.timers.breast = { type: 'breast', side: '右侧', started: start, anchor: start + 10250,
      segments: [[start, start + 10250, '左侧']] }
  })
  const id = s.timer('breast', 'finish', {}, start + 25000)
  const home = h.show('home')
  home.openLog('breast')
  const nursing = h.current()
  assert.deepEqual(nursing.data.todaySummary, { count: 1, left: '10 秒', right: '15 秒' })
  nursing.recordAction({ detail: { action: 'edit', id } })
  h.current().field(choice('drained', '左侧'))
  h.current().save()
  const [row] = s.baby().records
  assert.deepEqual([row.duration, row.left, row.right, row.drained], [25000, 10250, 14750, '左侧'])
})

test('retroactive feeding and sleep persist on selected dates and split sleep across midnight', (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('home'),
    rec = h.util('records')
  p.dateChange(change('2026-06-12'))
  p.quickLog(tap({ type: 'breast' }))
  const nursing = h.current(), view = renderer(h)
  assert.equal(nursing.data.mode, 'manual')
  assert.equal(view.render(nursing).some((n) => n.dataset.mode === 'live'), false)
  view.find(nursing, (n) => n.dataset.field === 'minutes' && n.dataset.value === 20).fire()
  nursing.save()
  p.quickLog(tap({ type: 'sleep' }))
  const f = h.logger(p)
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

test('compact baby-header renders single-line controls without brand text or family pill and dispatches home, profile and mode events', (t) => {
  const h = runtime(t, {
    setupWx(wx) {
      wx.getWindowInfo = () => ({ pixelRatio: 2, windowWidth: 390, windowHeight: 844, statusBarHeight: 47 })
      wx.getMenuButtonBoundingClientRect = () => ({ top: 51, bottom: 83, left: 296, height: 32 })
    }
  })
  personal(h, '小芽')
  const home = h.show('home'),
    view = renderer(h),
    date = h.util('date')

  const headerNodes = (page) => {
    const all = view.render(page)
    const host = all.find((n) => n.tag === 'baby-header')
    assert.ok(host?.component)
    return { host, comp: host.component, inner: all.filter((n) => n.owner === host.component) }
  }

  const first = headerNodes(home)
  assert.deepEqual(first.comp.data.inset, { top: 51, height: 32, rightPad: 102 })
  assert.equal(first.inner.some((n) => /安心芽|标准模式|长辈大字版|家庭空间/.test(n.text || '')), false)
  assert.equal(first.inner.some((n) => /\b(?:modes|family-pill)\b/.test(n.props.class || '')), false)

  const babyLabel = first.inner.find((n) => n.props.class === 'baby-label')
  assert.match(babyLabel.text, /^小芽 · \S+/)
  assert.equal(first.inner.find((n) => n.props.class === 'baby-demo'), undefined)

  // Single-pill text-size toggle switches between standard and large modes across tabs
  const modePill = first.inner.find((n) => n.props.class?.trim() === 'mode-pill')
  assert.equal(modePill.text, '大字')
  assert.equal(modePill.dataset.mode, 'large')
  modePill.fire()
  assert.equal(home.data.large, true)

  const elder = headerNodes(home)
  const activeModePill = elder.inner.find((n) => n.props.class?.trim() === 'mode-pill active')
  assert.equal(activeModePill.text, '大字✓')
  assert.equal(activeModePill.dataset.mode, 'normal')
  activeModePill.fire()
  assert.equal(home.data.large, false)

  // Baby profile capsule opens the profiles sheet
  headerNodes(home).inner.find((n) => n.props.class === 'baby').fire()
  assert.equal(home.data.sheet, 'profiles')
  home.closeSheet()

  // Sprout brand button returns from Trends on a historical date back to Home on today
  const past = date.shift(home.data.today, -2)
  const trends = h.show('trends')
  trends.dateChange(change(past))
  assert.equal(trends.data.day, past)
  headerNodes(trends).inner.find((n) => n.props.class === 'brand').fire()
  assert.equal(h.current(), home)
  assert.equal(home.data.day, home.data.today)

  // Converting to a personal baby updates ageLabel and hides the demo badge
  personal(h, '小满儿')
  home.refresh()
  const personalHeader = headerNodes(home)
  assert.equal(personalHeader.inner.find((n) => n.props.class === 'baby-label').text, '小满儿 · 2个月4天')
  assert.equal(personalHeader.inner.some((n) => n.props.class === 'baby-demo'), false)
})

test('Home folds the smart forecast into one 下次喂奶 row that refreshes once per minute, opens the detail sheet, hides on past dates and supports Elder mode', (t) => {
  const h = runtime(t, { now: new Date(2026, 5, 15, 10, 30).getTime() })
  const date = h.util('date'),
    rec = h.util('records'),
    today = date.dateKey(),
    s = personal(h, '安安', { birth: date.shift(today, -60) }),
    view = renderer(h)

  for (let offset = -5; offset <= -1; offset++) {
    const d = date.shift(today, offset)
    for (const time of ['00:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00']) {
      s.saveRecord({ ...rec.draft(s.baby(), 'bottle', d), day: d, time, milk: '配方奶', ml: 120 })
    }
    s.saveRecord({ ...rec.draft(s.baby(), 'poop', d), day: d, time: '09:25' })
    s.saveRecord({ ...rec.draft(s.baby(), 'poop', d), day: d, time: '15:25' })
  }
  for (const time of ['00:00', '06:00', '09:00']) {
    s.saveRecord({ ...rec.draft(s.baby(), 'bottle', today), day: today, time, milk: '配方奶', ml: 120 })
  }
  s.saveRecord({ ...rec.draft(s.baby(), 'poop', today), day: today, time: '09:25' })

  const home = h.show('home')
  assert.equal(home.data.forecast.isToday, true)
  assert.equal(home.data.forecast.confidenceLabel, '规律稳定')
  assert.equal(home.data.forecast.feeding.nextTime, '12:00')
  assert.equal(home.data.forecast.feeding.dayIntervalMin, 180)
  assert.equal(home.data.forecast.feeding.nightIntervalMin, 360)
  assert.equal(home.data.forecast.poop.postFeedHint, '常在喂奶后 15–45 分钟内排便')

  // Placement: the row lives inside the today card, timers sit right below it, growth notes sit between Quick Record and timeline
  s.timer('sleep', 'start', { day: today })
  home.refresh()
  const ordered = view.render(home)
  const at = (pred) => ordered.findIndex(pred)
  const todayIdx = at((n) => n.props.id === 'home-today-card')
  const rowIdx = at((n) => n.props.id === 'home-forecast-row')
  const timerIdx = at((n) => n.props.class === 'timer-banner')
  const tilesIdx = at((n) => n.props.class?.includes('primary-tiles'))
  const timelineIdx = at((n) => n.props.id === 'home-timeline')
  const momentsIdx = at((n) => n.props.class === 'moments-line')
  assert.ok(todayIdx >= 0 && rowIdx > todayIdx && timerIdx > rowIdx && tilesIdx > timerIdx)
  assert.ok(momentsIdx > tilesIdx && timelineIdx > momentsIdx)
  assert.equal(ordered.some((n) => n.props.id === 'home-forecast-card'), false, 'the big forecast card is retired')
  s.timer('sleep', 'cancel')
  home.refresh()

  // Card content in both Standard and Elder modes
  for (const large of [false, true]) {
    home.setMode({ detail: { large } })
    const nodes = view.render(home)
    const texts = nodes.map((n) => n.text).filter(Boolean).join(' | ')
    assert.equal(nodes.find((n) => n.props.class?.startsWith('screen')).props.class.includes('elder'), large)
    const row = nodes.find((n) => n.props.id === 'home-forecast-row')
    assert.ok(row)
    const rowTexts = nodes.filter((n) => n.props.class?.startsWith('forecast-line-')).map((n) => n.text).filter(Boolean).join(' ')
    assert.match(rowTexts, /下次喂奶/)
    assert.match(rowTexts, /~12:00/)
    if (home.data.forecast.feeding.nextWindow) assert.ok(rowTexts.includes('（' + home.data.forecast.feeding.nextWindow + '）'))
    // Low-frequency detail (volume reference, stool rhythm) stays in the sheet, not on Home
    assert.doesNotMatch(texts, /今日智能预测|预计单次|今日预计 2–/)
  }
  home.setMode({ detail: { large: false } })

  // Clean 1-minute refresh without every-second setData when no timer is active
  assert.equal(home.data.timers.length, 0)
  const initialCountdown = home.data.forecast.feeding.countdownMinutes
  let setDataCalls = 0
  const rawSetData = home.setData
  home.setData = function (...args) {
    setDataCalls++
    return rawSetData.apply(this, args)
  }
  try {
    h.tick(59000)
    assert.equal(setDataCalls, 0)
    h.tick(1000)
    assert.equal(setDataCalls, 1)
    assert.equal(home.data.forecast.feeding.countdownMinutes, initialCountdown - 1)
  } finally {
    home.setData = rawSetData
  }

  // Open Forecast Detail Bottom-Sheet via 详情 ›
  view.find(home, (n) => n.props.id === 'home-forecast-row').fire()
  assert.equal(home.data.sheet, 'forecast')
  assert.equal(home.data.sheetTitle, '今日智能预测')

  home.setMode({ detail: { large: true } })
  const sheetNodes = view.render(home)
  const sheetTexts = sheetNodes.map((n) => n.text).filter(Boolean).join(' | ')
  assert.ok(sheetNodes.some((n) => n.props.class?.includes('drawer elder')))
  assert.match(sheetTexts, /白天约 180 分钟 \/ 夜间约 360 分钟/)
  assert.match(sheetTexts, /\d+–\d+ ml/)
  assert.match(sheetTexts, /已记录 360 ml · 近期全天参考约 \d+ ml/)
  assert.match(sheetTexts, /今日喂奶时刻预估/)
  assert.ok(sheetNodes.some((n) => n.text === '已记录'))
  assert.ok(sheetNodes.some((n) => n.text === '预计'))
  assert.match(sheetTexts, /每日多次/)
  assert.match(sheetTexts, /高发时段/)
  assert.ok(home.data.forecast.poop.peakWindows.every((w) => sheetTexts.includes(w)))
  assert.ok(sheetTexts.includes(home.data.forecast.note))

  // Footer button: 芽芽解读 opens pages/agent/index with scene === 'forecast'
  view.find(home, (n) => n.tag === 'button' && n.text === '芽芽解读' && n.dataset.scene === 'forecast').fire()
  assert.equal(h.current().route, 'pages/agent/index')
  assert.equal(h.current().data.scene, 'forecast')
  assert.match(h.current().data.prompts[0], /下一顿|喂养/)
  wx.navigateBack()
  assert.equal(h.current(), home)

  // Footer button: 去记喂奶 opens bottle logger
  home.openForecast()
  view.find(home, (n) => n.tag === 'button' && n.text === '去记喂奶' && n.dataset.type === 'bottle').fire()
  assert.equal(home.data.sheet, 'log')
  assert.equal(home.data.request.type, 'bottle')
  home.closeSheet()

  // Switching to a past date hides the forecast card; returning to today restores it
  home.dateChange(change(date.shift(today, -1)))
  assert.equal(home.data.forecast.isToday, false)
  assert.equal(view.render(home).some((n) => n.props.id === 'home-forecast-row'), false)
  home.goToday()
  assert.equal(home.data.forecast.isToday, true)
  assert.equal(view.render(home).some((n) => n.props.id === 'home-forecast-row'), true)

  // Active nursing updates statusText; blank newborn renders empty-state fallbacks cleanly
  s.timer('breast', 'start', { day: today })
  home.refresh()
  assert.equal(home.data.forecast.feeding.statusText, '正在亲喂中')
  s.timer('breast', 'cancel')

  personal(h, '新宝', { birth: today })
  home.refresh()
  assert.equal(home.data.forecast.confidenceLabel, '样本积累中')
  const blankTexts = view.render(home).map((n) => n.text).filter(Boolean).join(' | ')
  assert.match(blankTexts, /亲喂记时长，瓶喂记奶量/)
  assert.doesNotMatch(blankTexts, /预计单次|待推算|查看喂养趋势/)
  assert.equal(view.render(home).some(n => n.props.class === 'stat'), false)
  home.openForecast()
  const blankSheetTexts = view.render(home).map((n) => n.text).filter(Boolean).join(' | ')
  assert.match(blankSheetTexts, /记录 1–2 次喂奶后将自动推算今日时刻表/)
  assert.match(blankSheetTexts, /积累更多排便记录后展示常见时段/)
})

test('quickLog avoids fabricated clinical defaults, removes milk targets, and fixes app/agent branding & navigation', (t) => {
  const h = runtime(t), s = personal(h), home = h.show('home'), view = renderer(h)
  assert.equal(home.data.milkPercent, undefined)
  const homeNodes = view.render(home)
  assert.equal(homeNodes.some((n) => n.props.class === 'progress'), false)
  assert.doesNotMatch(homeNodes.map((n) => n.text).filter(Boolean).join(' '), /还需约/)

  const bottleMicro = view.find(home, (n) => n.props.class === 'micro' && n.dataset.type === 'bottle')
  assert.match(bottleMicro.props['aria-label'], /120 ml 瓶喂/)
  bottleMicro.fire()
  assert.equal(home.data.bottleReceipt.ml, 120)
  assert.equal(view.find(home, n => n.props.class === 'undo-bottle').text, '撤销')

  home.quickLog(tap({ type: 'poop' }))
  const poop = s.baby().records.at(-1)
  assert.deepEqual([poop.type, poop.color, poop.texture, poop.amount], ['poop', '', [], ''])
  assert.equal(home.data.rows.find((r) => r.id === poop.id).value, '便便（未填性状）')

  const beforeCount = s.baby().records.length
  home.quickLog(tap({ type: 'growth' }))
  assert.equal(home.data.sheet, 'log')
  assert.equal(home.data.request.type, 'growth')
  assert.equal(s.baby().records.length, beforeCount)
  home.closeSheet()

  home.quickLog(tap({ type: 'health' }))
  assert.equal(home.data.sheet, 'log')
  assert.equal(home.data.request.type, 'health')
  assert.equal(s.baby().records.length, beforeCount)
  home.closeSheet()

  const appJson = JSON.parse(fs.readFileSync(new URL('../miniprogram/app.json', import.meta.url), 'utf8'))
  assert.equal(appJson.window.navigationBarTitleText, '安芽记')

  const agentWxml = fs.readFileSync(new URL('../miniprogram/pages/agent/index.wxml', import.meta.url), 'utf8')
  assert.match(agentWxml, /前往底部「我的」页创建或加入家庭照护空间/)
  assert.doesNotMatch(agentWxml, /前往首页顶部家庭入口/)

  const switched = []
  wx.switchTab = (opts) => switched.push(opts.url)
  wx.navigateTo({ url: '/pages/agent/index' })
  h.current().goFamilySetup()
  assert.deepEqual(switched, ['/pages/mine/index'])
})

test('Home timeline keeps four wrap-safe filters and shows a clearable pill when another tab jumps to a deeper filter', (t) => {
  const h = runtime(t), view = renderer(h)
  personal(h)
  const home = h.show('home')
  const pills = () => view.render(home).filter((n) => n.owner === home && n.props.class?.split(' ').includes('pill') && n.events.tap && n.dataset.index !== undefined)
  assert.equal(pills().length, 0)
  home.quickLog(tap({ type: 'bottle' }))
  assert.deepEqual(pills().map((n) => n.text), ['全部', '喝奶', '便尿', '睡眠'])
  assert.deepEqual(home.data.homeFilters, h.util('workspace').filters, 'member default filters map onto the same indexes')
  assert.equal(view.render(home).some((n) => n.props.class === 'scroll-row'), false)
  home.filterTap(tap({ index: home.data.filters.indexOf('成长记录') }))
  const extra = pills().at(-1)
  assert.equal(extra.text, '成长记录 ×')
  assert.ok(extra.props.class.includes('on'))
  assert.ok(view.render(home).some(n => n.text === '看全部'))
  extra.fire()
  assert.equal(home.data.filter, 0)
  assert.equal(pills().length, 4)
})

test('caregiver timeline folds to 5 rows by default, keeps expansion on same-scope logs, and resets on filter or day change', (t) => {
  const h = runtime(t), s = personal(h), rec = h.util('records'), view = renderer(h)
  const today = h.util('date').dateKey()
  for (let i = 0; i < 5; i++) {
    s.saveRecord({ ...rec.draft(s.baby(), 'bottle', today), day: today, time: `0${i + 1}:00`, milk: '配方奶', ml: 100 })
  }
  const home = h.show('home')
  const timeline = () => view.find(home, (n) => n.props.id === 'home-timeline').component
  const expandBtn = () => view.render(home).find((n) => n.props.class === 'timeline-expand-btn')

  assert.equal(home.data.rows.length, 5)
  assert.equal(timeline().data.rows.length, 5)
  assert.equal(expandBtn(), undefined)

  // Add a 6th bottle and a poop (7 records total on today)
  s.saveRecord({ ...rec.draft(s.baby(), 'bottle', today), day: today, time: '06:00', milk: '配方奶', ml: 120 })
  s.saveRecord({ ...rec.draft(s.baby(), 'poop', today), day: today, time: '07:00' })
  home.refresh()
  assert.equal(home.data.rows.length, 7)
  assert.equal(timeline().data.rows.length, 5)
  assert.equal(expandBtn().text, '展开全部 · 共 7 条')

  // Expand all rows
  expandBtn().fire()
  assert.equal(home.data.timelineExpanded, true)
  assert.equal(timeline().data.rows.length, 7)
  assert.equal(expandBtn().text, '收起')

  // Logging another record in the same day/filter keeps the expanded state
  home.quickLog(tap({ type: 'bottle' }))
  assert.equal(home.data.rows.length, 8)
  assert.equal(home.data.timelineExpanded, true)
  assert.equal(timeline().data.rows.length, 8)

  // Switching filter resets timelineExpanded
  home.filterTap(tap({ index: home.data.homeFilters.indexOf('喝奶') }))
  assert.equal(home.data.rows.length, 7)
  assert.equal(home.data.timelineExpanded, false)
  assert.equal(timeline().data.rows.length, 5)
  assert.equal(expandBtn().text, '展开全部 · 共 7 条')

  home.filterTap(tap({ index: home.data.homeFilters.indexOf('便尿') }))
  assert.equal(home.data.rows.length, 1)
  assert.equal(timeline().data.rows.length, 1)
  assert.equal(expandBtn(), undefined)

  // Expanding on 全部 then stepping to another day resets timelineExpanded
  home.filterTap(tap({ index: 0 }))
  expandBtn().fire()
  assert.equal(home.data.timelineExpanded, true)
  view.find(home, (n) => n.props.class === 'tool day-step' && Number(n.dataset.by) === -1).fire()
  assert.equal(home.data.timelineExpanded, false)
})

test('bottle breast milk optionally records left or right side without affecting nursing recommendation', (t) => {
  const h = runtime(t), s = personal(h), rec = h.util('records'), inv = h.util('inventory'), view = renderer(h)
  const today = h.util('date').dateKey()
  s.saveItem({ ...inv.blank(), brand: '测试', name: '一段' })
  const home = h.show('home')

  // Formula mode hides 母乳侧别（选填）
  home.openLog('bottle')
  let f = view.find(home, (n) => n.tag === 'logger-form').component
  assert.equal(f.data.d.milk, '配方奶')
  assert.equal(view.render(f).some((n) => n.tag === 'choice-group' && n.props.field === 'side'), false)

  // Switch to 瓶喂母乳: side control appears with neither side selected
  f.choose(choice('milk', '瓶喂母乳'))
  assert.equal(f.data.d.side, '')
  assert.equal(view.render(f).some((n) => n.tag === 'choice-group' && n.props.field === 'side'), true)
  const sideGroup = () => view.find(f, (n) => n.tag === 'choice-group' && n.props.field === 'side').component
  const sideBtn = (side) => view.find(sideGroup(), (n) => n.tag === 'button' && n.text === side)
  assert.equal(sideGroup().data.label, '母乳侧别（选填）')
  assert.equal(sideBtn('左侧').props['aria-pressed'], false)
  assert.equal(sideBtn('右侧').props['aria-pressed'], false)

  // Select 左侧 and save
  f.choose(choice('side', '左侧'))
  assert.equal(f.data.d.side, '左侧')
  assert.equal(sideBtn('左侧').props['aria-pressed'], true)
  f.save()
  view.render(home)

  const first = s.baby().records.at(-1)
  assert.equal(first.milk, '瓶喂母乳')
  assert.equal(first.side, '左侧')
  assert.equal(rec.describe(first).tags, '瓶喂母乳 · 左侧 · ' + first.by)
  assert.equal(rec.lastBreastSide(s.baby()), null)

  // Edit record: loads 左侧, switch to 右侧, then tap 右侧 again to clear
  home.openLog('bottle', {}, first.id)
  f = view.find(home, (n) => n.tag === 'logger-form').component
  assert.equal(f.data.d.side, '左侧')
  f.choose(choice('side', '右侧'))
  assert.equal(f.data.d.side, '右侧')
  f.save()
  view.render(home)
  assert.equal(s.baby().records.find((r) => r.id === first.id).side, '右侧')

  home.openLog('bottle', {}, first.id)
  f = view.find(home, (n) => n.tag === 'logger-form').component
  f.choose(choice('side', '右侧'))
  assert.equal(f.data.d.side, '')
  f.save()
  view.render(home)
  const cleared = s.baby().records.find((r) => r.id === first.id)
  assert.equal(Object.hasOwn(cleared, 'side'), false)
  assert.equal(rec.describe(cleared).tags, '瓶喂母乳 · ' + cleared.by)

  // Selecting side then switching back to 配方奶 clears side and omits it from saved record
  home.openLog('bottle')
  f = view.find(home, (n) => n.tag === 'logger-form').component
  f.choose(choice('milk', '瓶喂母乳'))
  f.choose(choice('side', '左侧'))
  assert.equal(f.data.d.side, '左侧')
  f.choose(choice('milk', '配方奶'))
  assert.equal(f.data.d.side, '')
  f.save()
  const formulaRow = s.baby().records.at(-1)
  assert.equal(formulaRow.milk, '配方奶')
  assert.equal(Object.hasOwn(formulaRow, 'side'), false)

  // Invalid side on bottle breast milk throws, and quickLog without formula omits side
  assert.throws(() => rec.prepare(s.baby(), { ...rec.draft(s.baby(), 'bottle', today), milk: '瓶喂母乳', side: '双侧' }), /侧别/)
  s.itemAction(s.baby().items[0].id, 'delete')
  home.quickLog(tap({ type: 'bottle' }))
  const quickBottle = s.baby().records.at(-1)
  assert.equal(quickBottle.milk, '瓶喂母乳')
  assert.equal(Object.hasOwn(quickBottle, 'side'), false)
})
