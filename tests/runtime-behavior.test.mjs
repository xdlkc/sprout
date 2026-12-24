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
  const h = runtime(t), s = personal(h, '小芽')
  s.saveProfile({ name: '小满', birth: h.util('date').dateKey(), sex: 'boys', gest: 39 })
  s.switchBaby(s.load().babies[0].id)
  const home = h.show('home')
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

test('the nursing page records each side immediately and Home resumes the same timer and journal', (t) => {
  const h = runtime(t), s = personal(h), home = h.show('home'), view = renderer(h)
  const button = (page, predicate) => view.find(page, (n) => n.tag === 'button' && predicate(n))
  const action = (p, name) => button(p, (n) => n.dataset.action === name).fire()
  button(home, (n) => n.props.class === 'tile-main' && n.dataset.type === 'breast').fire()
  const nursing = h.current()
  assert.equal(nursing.route, 'pages/nursing/index')
  assert.deepEqual([nursing.data.day, nursing.data.mode, nursing.data.draftSide], [home.data.day, 'live', '左侧'])
  button(nursing, (n) => n.dataset.side === '左侧').fire()
  h.tick(10000)
  assert.equal(nursing.data.timer.total, '00:10')
  action(nursing, 'switch')
  assert.equal(h.calls.toast.at(-1), '已记左侧 · 开始右侧计时')
  assert.deepEqual([nursing.data.timer.side, nursing.data.timer.total], ['右侧', '00:00'])
  assert.deepEqual(nursing.data.todayRows.map((row) => [row.side, row.value]), [['左侧', '10 秒']])
  assert.deepEqual(nursing.data.todaySummary, { count: 1, left: '10 秒', right: '0 秒' })
  button(nursing, (n) => n.props.class === 'nursing-back').fire()
  assert.equal(h.current(), home)
  assert.equal(home.data.timers[0].side, '右侧')
  home.dateChange(change('2026-06-14'))
  button(home, (n) => n.props.class === 'timer-name').fire()
  const reopened = h.current()
  assert.equal(reopened.data.mode, 'live')
  h.tick(15000)
  action(reopened, 'finish')
  assert.equal(reopened.data.timer, null)
  assert.equal(reopened.data.draftSide, '左侧')
  assert.deepEqual(reopened.data.todayRows.map((row) => row.value), ['15 秒', '10 秒'])
  assert.deepEqual(reopened.data.todaySummary, { count: 2, left: '10 秒', right: '15 秒' })
  assert.equal(s.baby().records.length, 2)
  wx.navigateBack()
  assert.equal(home.data.day, '2026-06-14')
})

test('nursing controls pause, resume and switch once, with confirmation for reset and discard', (t) => {
  const h = runtime(t), s = personal(h), home = h.show('home'), view = renderer(h)
  home.logTap(tap({ type: 'breast' }))
  const page = h.current()
  const act = (value) => view.find(page, (n) => n.dataset.action === value).fire()
  view.find(page, n => n.dataset.side === '左侧').fire()
  assert.equal(view.render(page).filter(n => n.text === '暂停').length, 1)
  act('switch')
  assert.equal(h.calls.toast.at(-1), '开始右侧计时')
  assert.equal(page.data.todayRows.length, 0)
  h.tick(1010)
  act('pause')
  h.tick(4500)
  assert.equal(page.data.timer.running, false)
  assert.equal(page.data.timer.total, '00:01')
  act('pause')
  h.tick(1220)
  act('switch')
  assert.equal(s.baby().records[0].duration, 2230)
  h.tick(2000)
  act('reset')
  assert.equal(page.data.timer.total, '00:02')
  view.find(page, n => n.text === '保留计时').fire()
  h.tick(1000)
  assert.equal(page.data.timer.total, '00:03')
  act('reset')
  view.find(page, n => n.text === '确认重计').fire()
  assert.deepEqual([page.data.timer.side, page.data.timer.total, page.data.timer.running], ['左侧', '00:00', true])
  act('cancel')
  assert.ok(s.baby().timers.breast)
  view.find(page, n => n.text === '确认放弃').fire()
  assert.equal(page.data.timer, null)
  assert.equal(s.baby().records.length, 1)
  wx.navigateBack()
  home.quickLog(tap({ type: 'breast' }))
  h.tick(3000)
  const banner = (action) => view.find(home, (n) => n.dataset.type === 'breast' && n.dataset.action === action).fire()
  banner('pause')
  h.tick(9000)
  banner('switch')
  assert.equal(h.calls.toast.at(-1), '已记左侧 · 开始右侧计时')
  assert.equal(home.data.rows.length, 2)
  assert.equal(home.data.timers[0].total, '00:00')
  h.tick(1500)
  banner('finish')
  assert.equal(home.data.timers.length, 0)
  assert.deepEqual(s.baby().records.map((r) => r.duration), [2230, 3000, 1500])
})

test('the live clock ticks at the elapsed second after a late start or a fractional pause', (t) => {
  const h = runtime(t)
  personal(h)
  h.show('home').openLog('breast')
  const page = h.current()
  h.tick(350)
  page.timerAction(tap({ action: 'start' }))
  h.tick(650)
  assert.equal(page.data.timer.total, '00:00')
  h.tick(350)
  assert.equal(page.data.timer.total, '00:01')
  h.tick(400)
  page.timerAction(tap({ action: 'pause' }))
  h.tick(3100)
  page.timerAction(tap({ action: 'pause' }))
  h.tick(599)
  assert.equal(page.data.timer.total, '00:01')
  h.tick(1)
  assert.equal(page.data.timer.total, '00:02')
})

test('a feed across midnight keeps each side on its start date and rolls the live summary over', (t) => {
  const now = new Date(2026, 5, 15, 23, 59, 59, 500).getTime()
  const h = runtime(t, { now }), s = personal(h), records = h.util('records')
  h.show('home').openLog('breast')
  const page = h.current()
  page.timerAction(tap({ side: '左侧' }))
  h.tick(1000)
  assert.equal(page.data.day, '2026-06-16')
  page.timerAction(tap({ side: '右侧' }))
  assert.equal(records.onDay(s.baby(), '2026-06-15')[0].duration, 1000)
  assert.equal(page.data.todaySummary.count, 0)
  h.tick(2000)
  page.timerAction(tap({ action: 'finish' }))
  assert.deepEqual(page.data.todaySummary, { count: 1, left: '0 秒', right: '2 秒' })
})

test('quick and voice entry open manual nursing with the selected day, side, duration and audio', async (t) => {
  const h = runtime(t), s = personal(h), home = h.show('home'), view = renderer(h)
  home.setMode({ detail: { large: true } })
  home.dateChange(change('2026-06-14'))
  home.openVoice()
  const quick = view.find(home, (n) => n.tag === 'quick-entry').component
  await quick.listen()
  await quick.listen()
  quick.input(change('右侧亲喂8分钟'))
  quick.parse()
  const page = h.current(), draft = page.data.draft
  assert.deepEqual([page.route, page.data.mode, page.data.large, draft.day, draft.side, draft.drained, draft.minutes],
    ['pages/nursing/index', 'manual', true, '2026-06-14', '右侧', '右侧', 8])
  assert.ok(draft.audio)
  assert.equal(home.data.sheet, '')
  assert.deepEqual(view.render(page).filter((n) => n.dataset.field === 'minutes').map((n) => n.dataset.value), [5, 10, 15, 20])
  const group = (field) => view.find(page, (n) => n.tag === 'choice-group' && n.props.field === field).component
  group('side').choose(tap({ v: '左侧' }))
  group('drained').choose(tap({ v: '右侧' }))
  const control = view.find(page, (n) => n.tag === 'number-control').component
  assert.deepEqual([control.data.min, control.data.max], [1, 45])
  control.slider(change(44))
  assert.equal(page.data.draft.minutes, 45)
  view.find(page, (n) => n.dataset.field === 'minutes' && n.dataset.value === 10).fire()
  view.find(page, (n) => n.dataset.field === 'time').fire('change', { value: '08:45' })
  view.find(page, (n) => n.dataset.field === 'day').fire('change', { value: '2026-06-13' })
  view.find(page, (n) => n.props.class?.includes('save-feed')).fire()
  const [row] = s.baby().records
  assert.deepEqual([h.current(), h.calls.toast.at(-1)], [home, '记录已保存'])
  assert.deepEqual([row.side, row.drained, row.left, row.right, row.at],
    ['左侧', '右侧', 600000, 0, h.util('date').epoch('2026-06-13', '08:45')])
  assert.ok(h.files.has(row.audio))
  home.openQuick()
  view.find(home, (n) => n.tag === 'quick-entry').component.pick(tap({ type: 'breast' }))
  assert.equal(h.current().data.mode, 'manual')
  assert.equal(h.current().data.draft.audio, undefined)
  wx.navigateBack()
  assert.equal(h.current(), home)
})

test('timeline, stat sheet and nursing history edit the same exact-duration feed and confirm deletions', (t) => {
  const h = runtime(t), s = personal(h), view = renderer(h)
  s.timer('breast', 'start', { side: '右侧' })
  h.tick(10250)
  const id = s.timer('breast', 'finish'), home = h.show('home')
  const edit = (p) => view.find(p, (n) => n.dataset.action === 'edit' && n.dataset.id === id).fire()
  edit(home)
  let page = h.current()
  assert.deepEqual([page.data.editing, page.data.mode, page.data.draft.id], [true, 'manual', id])
  assert.equal(view.find(page, (n) => n.tag === 'number-control').component.data.exactShown, '10 秒')
  page.field(choice('drained', '左侧'))
  page.save()
  assert.deepEqual([s.baby().records[0].duration, s.baby().records[0].right], [10250, 10250])
  home.statTap(tap({ index: 1 }))
  view.find(home, (n) => n.tag === 'record-list' && n.props.rows === home.data.detailRows).component.action(tap({ action: 'edit', id }))
  page = h.current()
  assert.equal(page.data.draft.drained, '左侧')
  wx.navigateBack()
  assert.equal(home.data.sheet, '')
  home.logTap(tap({ type: 'breast' }))
  const journal = h.current()
  assert.equal(journal.data.draftSide, '右侧')
  edit(journal)
  assert.equal(getCurrentPages().length, 3)
  view.find(h.current(), (n) => n.dataset.value === 5).fire()
  h.current().save()
  assert.equal(h.current(), journal)
  assert.equal(journal.data.todaySummary.right, '5 分钟')
  const remove = () => view.find(journal, (n) => n.dataset.id === id && n.dataset.action === 'delete').fire()
  remove()
  assert.equal(journal.data.deleteId, id)
  view.find(journal, (n) => n.props.class === 'secondary' && n.owner === journal).fire()
  assert.equal(journal.data.todayRows.length, 1)
  remove()
  view.find(journal, (n) => n.props.class === 'danger').fire()
  assert.deepEqual(journal.data.todayRows, [])
  assert.deepEqual(journal.data.todaySummary, { count: 0, left: '0 秒', right: '0 秒' })
  journal.back()
  assert.equal(home.data.count, 0)
})

test('a directly opened nursing page returns to Home and handles a missing edit target', (t) => {
  const h = runtime(t)
  personal(h)
  wx.navigateTo({ url: '/pages/nursing/index?id=missing' })
  const page = h.current()
  assert.equal(getCurrentPages().length, 1)
  assert.match(page.data.error, /已不存在/)
  page.back()
  assert.deepEqual(getCurrentPages().map((p) => p.route), ['pages/home/index'])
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
  const h = runtime(t)
  personal(h, '小芽')
  const head = [...h.disk.keys()].find((k) => k.endsWith('.' + h.util('family').info().familyCode)),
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
    s = personal(h, '小芽'),
    inv = h.util('inventory')
  s.saveItem({ ...inv.blank(), ...inv.presets[0] })
  const p = h.show('home'),
    before = p.data.count
  const view = renderer(h)
  const micros = p.data.primaryTiles.filter((t) => t.micro).map((t) => t.type)
  assert.deepEqual(micros, ['breast', 'bottle', 'sleep'])
  for (const type of micros)
    view.find(p, (n) => n.props.class === 'micro' && n.dataset.type === type).fire()
  assert.equal(view.render(p).some((n) => n.props.class === 'micro' && n.dataset.type === 'diaper'), false)
  for (const type of ['poop', 'pee', 'care']) p.quickLog(tap({ type }))
  assert.equal(p.data.count, before + 4)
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

test('tab-bar quick-add on another date defaults to today, saves unlinked formula, clears incompatible filters, and supports switching to today', (t) => {
  const now = new Date(2026, 5, 15, 0, 38).getTime()
  const h = runtime(t, { now }),
    s = personal(h, '团团', { birth: '2026-06-10' }),
    home = h.show('home'),
    view = renderer(h)
  const today = '2026-06-15',
    other = '2026-06-14'

  home.dateChange(change(other))
  home.filterTap(tap({ index: 3 }))
  assert.equal(home.data.day, other)
  assert.equal(home.data.filter, 3)

  // Center + button from tab bar defaults to today even while viewing another date, and saves formula without inventory
  home.getTabBar().tap(tap({ page: 'quick' }))
  const quick = view.find(home, (n) => n.tag === 'quick-entry').component
  assert.equal(quick.data.targetDay, today)
  assert.equal(quick.data.otherDay, other)
  quick.example(tap({ v: '奶粉120ml' }))
  quick.parse()
  const bottleForm = view.find(home, (n) => n.tag === 'logger-form').component
  assert.equal(bottleForm.data.d.day, today)
  bottleForm.save()

  assert.equal(home.data.day, today)
  assert.equal(home.data.filter, 0)
  assert.equal(home.data.rows.length, 1)
  assert.equal(home.data.rows[0].type, 'bottle')
  assert.equal(home.data.rows[0].value, '120 ml')

  // Explicit "今天" in voice/quick phrase while on another date also targets today
  home.dateChange(change(other))
  home.openVoice()
  const voiceQuick = view.find(home, (n) => n.tag === 'quick-entry').component
  assert.equal(voiceQuick.data.targetDay, other)
  voiceQuick.input(change('今天喝奶150ml'))
  voiceQuick.parse()
  const voiceBottle = view.find(home, (n) => n.tag === 'logger-form').component
  assert.equal(voiceBottle.data.d.day, today)
  voiceBottle.save()
  assert.equal(home.data.day, today)
  assert.equal(home.data.rows.length, 2)

  // Early-morning (00:38) cross-midnight sleep on another date is visible on BOTH its start day and wake-up day
  home.dateChange(change(other))
  home.getTabBar().tap(tap({ page: 'quick' }))
  const backQuick = view.find(home, (n) => n.tag === 'quick-entry').component
  backQuick.selectTargetDay(tap({ day: other }))
  backQuick.example(tap({ v: '睡了40分钟' }))
  backQuick.parse()
  const sleepForm = view.find(home, (n) => n.tag === 'logger-form').component
  assert.deepEqual([sleepForm.data.d.startDay, sleepForm.data.d.endDay], ['2026-06-13', other])
  sleepForm.save()
  assert.equal(home.data.day, other)
  assert.ok(home.data.rows.some((r) => r.type === 'sleep'))
  home.dateChange(change('2026-06-13'))
  assert.ok(home.data.rows.some((r) => r.type === 'sleep'))

  // switchToToday in logger-form and nursing unlocks live timing from a historical date
  home.openLog('sleep')
  const pastSleep = view.find(home, (n) => n.tag === 'logger-form').component
  assert.equal(pastSleep.data.liveAvailable, false)
  pastSleep.switchToToday()
  assert.equal(pastSleep.data.liveAvailable, true)
  assert.equal(pastSleep.data.d.mode, '实时计时')
  home.closeSheet()

  home.openLog('breast')
  const nursing = h.current()
  assert.equal(nursing.data.mode, 'manual')
  nursing.switchToToday()
  assert.equal(nursing.data.day, today)
  assert.equal(nursing.data.mode, 'live')
  nursing.back()

  // Early-morning sleep draft on the baby's birth date clamps start >= birth so save never fails
  home.dateChange(change('2026-06-10'))
  home.openLog('sleep')
  const birthSleep = view.find(home, (n) => n.tag === 'logger-form').component
  assert.equal(birthSleep.data.d.startDay, '2026-06-10')
  birthSleep.save()
  assert.equal(s.baby().records.filter((r) => r.type === 'sleep').length, 2)
})

test('unmeasured stools and skin-only records remain honest, while measured temperature and bottle limits are preserved', (t) => {
  const h = runtime(t), s = personal(h), rec = h.util('records'), day = h.util('date').dateKey()
  const poop = rec.draft(s.baby(), 'poop', day)
  assert.deepEqual([poop.color, poop.texture, poop.amount], ['', [], ''])
  const stool = rec.prepare(s.baby(), poop)
  assert.equal(rec.describe(stool).value, '便便（未填性状）')
  assert.equal(rec.describe({ ...stool, amount: '少量', by: '妈妈' }).tags, '少量 · 妈妈')
  assert.equal(rec.alerts(poop, s.baby()), '')
  const health = { ...rec.draft(s.baby(), 'health', day), sub: '量体温' }
  assert.equal(health.temp, null)
  assert.throws(() => rec.prepare(s.baby(), health), /请填写实测体温/)
  const skin = rec.prepare(s.baby(), { ...health, rash: true })
  assert.equal(Object.hasOwn(skin, 'temp'), false)
  assert.equal(rec.describe(skin).value, '皮疹')
  for (const temp of [34, 35.5, 41.2, 42.5]) assert.equal(rec.prepare(s.baby(), { ...health, temp }).temp, temp)
  for (const temp of [33.9, 42.6]) assert.throws(() => rec.prepare(s.baby(), { ...health, temp }), /体温/)
  for (const ml of [5, 500]) assert.equal(rec.prepare(s.baby(), { ...rec.draft(s.baby(), 'bottle', day), ml }).ml, ml)
  const page = h.show('home')
  page.quickLog(tap({ type: 'health' }))
  const form = h.logger(page)
  form.choose(choice('sub', '量体温'))
  form.save()
  assert.equal(h.calls.toast.at(-1), '请填写实测体温')
  assert.equal(s.baby().records.length, 0)
})
