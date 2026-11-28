import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap, change, choice } from './runtime.mjs'
import { renderer } from './templates.mjs'

test('slider dragging updates only the local reading and commits exactly once on release', (t) => {
  const h = runtime(t), changes = []
  const number = h.component('number-control', { field: 'temp', min: 36, max: 40, step: 0.1, value: 37 },
    { change: (e) => { changes.push(e.detail); number.setData({ value: e.detail.value }) } })
  number.sliding(change(14))
  assert.deepEqual([number.data.shown, number.data.pos, number.data.value], ['37.4', 10, 37])
  number.setData({ value: 36.5 })
  assert.deepEqual([number.data.shown, number.data.pos], ['37.4', 10])
  number.sliding(change(19))
  assert.deepEqual(changes, [])
  number.slider(change(19))
  assert.deepEqual(changes, [{ field: 'temp', value: 37.9 }])
  assert.deepEqual([number.data.shown, number.data.pos, number._dragging], ['37.9', 19, false])
})

test('sleep duration presets cross midnight, update the preview, and retain the validated duration on save', (t) => {
  const h = runtime(t), s = personal(h), p = h.show('home'), view = renderer(h)
  p.dateChange(change('2026-06-14'))
  p.openLog('sleep')
  const f = view.find(p, (n) => n.tag === 'logger-form').component
  f.picker(change('23:30', { field: 'startTime' }))
  assert.match(f.data.sleepPreview, /醒来时间须晚于/)
  for (const minutes of [30, 60, 120, 180]) {
    view.find(p, (n) => n.dataset.minutes === minutes).fire()
    assert.equal(f.data.sleepPreview, '共 ' + Math.floor(minutes / 60) + ' 小时 ' + minutes % 60 + ' 分钟')
  }
  assert.deepEqual([f.data.d.endDay, f.data.d.endTime], ['2026-06-15', '02:30'])
  f.save()
  assert.equal(s.baby().records[0].duration, 180 * 60000)
})

test('navigation and draft choices stay quiet while saved care actions honor haptic preferences', (t) => {
  const h = runtime(t), home = h.show('home')
  const before = h.calls.vibrate.length
  home.openQuick()
  home.closeSheet()
  home.statTap(tap({ index: 1 }))
  home.closeSheet()
  home.setMode({ detail: { large: true } })
  home.openProfiles()
  home.switchProfile(tap({ id: home.data.profiles[1].id }))
  const meals = h.show('meals')
  meals.preference(tap({ field: 'stage', value: 1 }))
  meals.openLog('poop')
  const f = h.logger(meals)
  f.tapChoice(tap({ field: 'color', value: '黄金色' }))
  assert.equal(h.calls.vibrate.length, before)
  f.save()
  assert.equal(h.calls.vibrate.length, before + 1)
})

test('voice commands fill editable native logger drafts, typed fallback and optional audio survive saving', async (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('home'),
    parse = h.util('voice-parser').parse
  const cases = [
    ['左边亲喂15分钟', 'breast', 'side', '左侧'],
    ['右侧亲喂8分钟', 'breast', 'minutes', 8],
    ['奶粉120ml', 'bottle', 'ml', 120],
    ['瓶喂母乳90毫升', 'bottle', 'milk', '瓶喂母乳'],
    ['黄金软糊便', 'poop', 'color', '黄金色'],
    ['暗红果冻色粘液血丝便', 'poop', 'texture', ['粘液血丝']],
    ['体温38.2', 'health', 'temp', 38.2],
    ['头围38.5', 'growth', 'head', 38.5],
    ['睡了2小时', 'sleep', 'startTime', '13:30'],
    ['换尿布', 'pee', 'type', 'pee'],
    ['睡了一小时二十分钟', 'sleep', 'startTime', '14:10'],
    ['喝奶一百五十毫升', 'bottle', 'ml', 150],
    ['体温三十八点二', 'health', 'temp', 38.2],
    ['左边亲喂二十二分钟', 'breast', 'minutes', 22]
  ]
  for (const [text, type, field, value] of cases) {
    const result = parse(text)
    assert.equal(result.type, type)
    assert.deepEqual(result[field], value)
  }
  assert.equal(parse('今天晴天'), null)
  p.openVoice()
  const q = h.component('quick-entry', { day: p.data.day }, { select: (e) => p.fromQuick(e) })
  const manager = wx.getRecorderManager
  wx.getRecorderManager = undefined
  await q.listen()
  assert.match(q.data.status, /键盘语音/)
  wx.getRecorderManager = manager
  await q.listen()
  assert.equal(q.data.recording, true)
  await q.listen()
  assert.ok(q.data.voice)
  q.example(tap({ v: '黄金软糊便' }))
  q.parse()
  assert.equal(p.data.request.type, 'poop')
  const f = h.logger(p)
  f.save()
  assert.ok(h.files.has(s.baby().records[0].audio))
  const another = h.component('quick-entry', { day: p.data.day })
  await another.listen()
  another.detach()
  assert.equal(h.recorder.running, false)
})

test('failed or canceled photo requests keep the old photo and do not attach a late result to a closed form', async (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('home')
  p.openLog('poop')
  const f = h.logger(p)
  f.sample()
  wx.chooseMedia = (o) => o.fail({ errMsg: 'chooseMedia:fail cancel' })
  await f.photo()
  assert.equal(f.data.d.photo, '/assets/sample-stool.webp')
  let complete
  wx.chooseMedia = (o) => {
    complete = o.success
  }
  const pending = f.photo()
  await Promise.resolve()
  await Promise.resolve()
  f.detach()
  complete({ tempFiles: [{ tempFilePath: 'wxfile://tmp/late.jpg' }] })
  await pending
  assert.equal(f.data.d.photo, '/assets/sample-stool.webp')
  assert.equal(s.baby().records.length, 0)
})

test('native slider ticks support decimal measurements, both limits, side effects and color swatches', (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('home'),
    view = renderer(h)
  p.openLog('care')
  const number = view.find(p, (n) => n.tag === 'number-control' && n.props.field === 'bathTemp').component
  number.slider(change(40))
  assert.equal(view.find(p, (n) => n.tag === 'logger-form').component.data.d.bathTemp, 40)
  number.nudge(tap({ by: 1 }))
  assert.equal(number.data.value, 40)
  number.slider(change(0))
  assert.equal(view.find(p, (n) => n.tag === 'logger-form').component.data.d.bathTemp, 36)
  p.closeSheet()
  view.render(p)
  p.openLog('growth')
  const weight = view.find(p, (n) => n.tag === 'number-control' && n.props.field === 'weight').component
  weight.nudge(tap({ by: 1 }))
  view.find(p, (n) => n.tag === 'logger-form').component.save()
  assert.equal(s.baby().records[0].weight, 4.6)
  view.render(p)
  p.openLog('poop')
  view.find(p, (n) => n.dataset.value === '灰白陶土色').fire()
  const logger = view.find(p, (n) => n.tag === 'logger-form').component
  assert.match(logger.data.alert, /胆道闭锁/)
  view.find(p, (n) => n.dataset.value === '黄金色').fire()
  assert.equal(logger.data.alert, '')
})

test('starting a sleep timer from the drawer retains its method and ignores time spent paused', (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('home')
  p.openLog('sleep')
  const f = h.logger(p)
  f.choose(choice('method', '抱睡'))
  f.timerAction(tap({ action: 'start' }))
  h.tick(1500)
  f.timerAction(tap({ action: 'pause' }))
  h.tick(1000)
  f.choose(choice('method', '奶睡'))
  f.timerAction(tap({ action: 'finish' }))
  const r = s.baby().records[0]
  assert.equal(r.method, '奶睡')
  assert.equal(r.duration, 1500)
  assert.equal(r.end - r.at, 2500)
  assert.equal(f.data.timer, null)
})

test('timer drawer circles, latest drained side and precise timed record edits', (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('home')
  p.openLog('breast')
  const f = h.logger(p)
  f.timerAction(tap({ side: '右侧' }))
  h.tick(1600)
  f.timerAction(tap({ side: '左侧' }))
  h.tick(1100)
  f.timerAction(tap({ action: 'finish' }))
  const r = s.baby().records[0]
  assert.equal(r.left, 1100)
  assert.equal(r.right, 1600)
  p.openLog('breast', {}, r.id)
  const edit = h.logger(p)
  assert.equal(edit.data.lastSide, '左侧')
  edit.choose(choice('drained', '右侧'))
  edit.save()
  assert.equal(s.baby().records[0].duration, 2700)
  assert.equal(s.baby().records[0].left, 1100)
})

test('reusable sheet animates in and out, responds to keyboard, dismisses by backdrop and handle', (t) => {
  const h = runtime(t)
  let dismissals = 0
  const sheet = h.component(
    'bottom-sheet',
    { visible: true },
    {
      dismiss: () => {
        dismissals++
      }
    }
  )
  assert.equal(sheet.data.mounted, true)
  h.tick(20)
  assert.equal(sheet.data.shown, true)
  h.keyboard(268)
  assert.equal(sheet.data.keyboard, 268)
  sheet.dismiss()
  sheet.touchStart({ touches: [{ clientY: 80 }] })
  sheet.touchEnd({ changedTouches: [{ clientY: 145 }] })
  assert.equal(dismissals, 2)
  sheet.setData({ visible: false })
  assert.equal(sheet.data.shown, false)
  assert.equal(sheet.data.keyboard, 0)
  h.tick(200)
  assert.equal(sheet.data.mounted, false)
})

test('quota errors keep both the old record and formula stock; retry commits both exactly once', async (t) => {
  const h = runtime(t),
    s = personal(h),
    inv = h.util('inventory'),
    p = h.show('home')
  const id = s.saveItem({ ...inv.blank(), ...inv.presets[0] })
  p.openLog('bottle')
  const f = h.logger(p)
  const head = [...h.disk.keys()].find((k) => k.endsWith('.' + h.util('family').info().familyCode))
  const write = wx.setStorageSync
  wx.setStorageSync = (k, v) => {
    if (k === head) throw Error('quota')
    write(k, v)
  }
  f.save()
  assert.equal(s.baby().records.length, 0)
  assert.equal(s.baby().items[0].remaining, 800)
  assert.equal(
    h
      .util('storage')
      .read(head).snapshot
      .babies.find((b) => b.id === s.baby().id).records.length,
    0
  )
  wx.setStorageSync = write
  f.save()
  f.save()
  assert.equal(s.baby().records.length, 1)
  assert.equal(s.baby().records[0].itemId, id)
  assert.equal(s.baby().items[0].remaining, 782)
  p.openLog('poop')
  const photo = h.logger(p)
  await photo.photo()
  const before = h.files.size
  wx.setStorageSync = () => {
    throw Error('quota')
  }
  photo.save()
  assert.equal(h.files.size, before)
  assert.equal(s.baby().records.length, 1)
})

test('large journals span multiple storage keys; interrupted writes leave the last complete version readable', (t) => {
  const h = runtime(t),
    storage = h.util('storage')
  const a = { text: '甲'.repeat(450000), version: 1 },
    b = { ...a, text: '新'.repeat(450000) }
  storage.write(a)
  assert.equal(storage.read().text, a.text)
  assert.ok(h.disk.get('anxinya.journal.v1').keys.length > 1)
  const save = wx.setStorageSync
  let count = 0
  wx.setStorageSync = (k, v) => {
    if (++count === 3) throw Error('quota')
    save(k, v)
  }
  assert.throws(() => storage.write(b), /保存失败/)
  assert.deepEqual(storage.read(), a)
  wx.setStorageSync = save
  storage.write(b)
  assert.deepEqual(storage.read(), b)
})

test('unreadable journal offers recovery without replacing the existing data', (t) => {
  const h = runtime(t),
    head = [...h.disk.keys()].find((k) => k.endsWith('.' + h.util('family').info().familyCode)),
    original = structuredClone(h.disk.get(head))
  h.disk.set(head, { keys: ['missing'] })
  const next = h.reboot(),
    p = next.show('home')
  assert.match(p.data.startupError, /不完整/)
  assert.deepEqual(next.disk.get(head), { keys: ['missing'] })
  next.disk.set(head, original)
  p.retryJournal()
  assert.equal(p.data.startupError, '')
  assert.equal(p.data.babyName, '小芽')
})

test('one-tap buttons work on each tile and stock-neutral edits respect a manual inventory recount', (t) => {
  const h = runtime(t),
    p = h.show('home'),
    s = h.util('store'),
    before = p.data.count
  const view = renderer(h)
  for (const t of p.data.tiles)
    view.find(p, (n) => n.props.class === 'micro' && n.dataset.type === t.type).fire()
  assert.equal(p.data.count, before + 6)
  assert.equal(p.data.timers.length, 2)
  const r = s
    .baby()
    .records.filter((r) => r.type === 'bottle' && r.used)
    .at(-1)
  const item = s.baby().items.find((i) => i.id === r.itemId)
  s.saveItem({ ...item, remaining: item.size * item.qty })
  p.openLog('bottle', {}, r.id)
  const f = h.logger(p)
  f.choose(choice('flags', '已拍嗝', true))
  f.save()
  assert.equal(s.baby().items.find((i) => i.id === item.id).remaining, item.size * item.qty)
  s.removeRecord(r.id)
  const refunded = s.baby().items.find((i) => i.id === item.id)
  assert.equal(refunded.remaining, item.size * item.qty + r.used)
  s.saveItem({ ...refunded, note: '盘点后退回' })
  assert.equal(s.baby().items.find((i) => i.id === item.id).remaining, refunded.remaining)
})
