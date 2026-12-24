import test from 'node:test'
import assert from 'node:assert/strict'
import { change, personal, runtime, tap } from './runtime.mjs'
import { renderer } from './templates.mjs'
import { service, connectPg } from './cloud-runtime.mjs'

function controls(h) {
  const view = renderer(h)
  const find = (predicate) => view.find(h.current(), predicate)
  return {
    find,
    nodes: () => view.render(h.current()),
    button: (text) => find((n) => n.tag === 'button' && n.text === text),
    measure: (field) => find((n) => n.tag === 'number-control' && n.props.field === field).component
  }
}

test('manual pumping saves volume alone or with single-side minutes, and supports editing and deletion', (t) => {
  const h = runtime(t), s = personal(h), home = h.show('home'), ui = controls(h)
  function openPump() {
    home.openLog('breast')
    ui.button('吸奶器').fire()
    return h.current()
  }
  let page = openPump()
  assert.deepEqual([page.data.mode, page.data.draft.side, page.data.draft.pumpedMl, page.data.draft.minutes],
    ['manual', '双侧', 120, 15])
  assert.equal(page.data.todaySummary.pumpedMl, 0)
  const ml = ui.measure('pumpedMl').data, minutes = ui.measure('minutes').data
  assert.deepEqual([ml.min, ml.max, ml.step, ml.unit, minutes.min, minutes.max], [10, 360, 10, 'ml', 0, 45])
  assert.deepEqual(ui.nodes().filter((n) => n.dataset.field === 'pumpedMl').map((n) => n.dataset.value),
    [60, 90, 120, 150, 180])
  assert.deepEqual(ui.nodes().filter((n) => n.dataset.field === 'minutes').map((n) => n.dataset.value),
    [0, 10, 15, 20])
  page.field({ currentTarget: { dataset: { field: 'minutes', value: 10 } } })
  assert.equal(page.data.draft.minutes, 10)
  ui.button('不计时(0分)').fire()
  ui.find((n) => n.dataset.field === 'time').fire('change', { value: '08:00' })
  ui.button('✓ 保存记录').fire()
  assert.equal(h.current(), home)

  openPump()
  ui.button('左侧').fire()
  ui.measure('pumpedMl').slider(change(7))
  ui.button('✓ 保存记录').fire()
  const [both, left] = s.baby().records
  assert.deepEqual([both, left].map((r) => [r.type, r.way, r.side, r.pumpedMl, r.duration, r.left, r.right]),
    [['breast', '吸奶器', '双侧', 120, 0, 0, 0], ['breast', '吸奶器', '左侧', 80, 900000, 900000, 0]])
  const describe = h.util('records').describe
  assert.equal(describe(both).tags, '吸奶器 · 双侧 · ' + both.by)
  assert.equal(describe(left).tags, '吸奶器 · 左侧 · 15 分钟 · ' + left.by)

  page = openPump()
  assert.equal(page.data.draft.pumpedMl, 80)
  assert.deepEqual(page.data.todaySummary, { count: 2, left: '15 分钟', right: '0 秒', pumpedMl: 200, pumpedDuration: '15 分钟' })
  const rowAction = (action) => ui.find((n) => n.dataset.id === both.id && n.dataset.action === action).fire()
  rowAction('edit')
  const edit = h.current()
  assert.deepEqual([edit.data.editing, edit.data.mode, edit.data.draft.way, edit.data.draft.minutes],
    [true, 'manual', '吸奶器', 0])
  ui.button('150 ml').fire()
  ui.button('✓ 保存修改').fire()
  assert.equal(h.current(), page)
  assert.equal(page.data.todaySummary.pumpedMl, 230)
  assert.equal(page.data.todayRows.find((r) => r.id === both.id).value, '吸出 150 ml')
  rowAction('delete')
  ui.button('确认删除').fire()
  assert.deepEqual(s.baby().records.map((r) => r.id), [left.id])
  assert.equal(page.data.todaySummary.pumpedMl, 80)
})

test('bottle intake, direct nursing minutes and expressed volume remain independent by day', (t) => {
  const h = runtime(t), s = personal(h), rec = h.util('records'), trends = h.util('trends')
  const { dateKey, epoch, shift } = h.util('date'), day = dateKey(), yesterday = shift(day, -1)
  const pump = { type: 'breast', way: '吸奶器', day, time: '09:00', minutes: 15, pumpedMl: 120 }
  s.transact((b) => b.records.push({ id: 'legacy', type: 'breast', at: epoch(day, '08:00'),
    side: '右侧', drained: '左侧', duration: 600000, left: 0, right: 600000 }))
  s.saveRecord(pump)
  assert.equal(rec.lastBreastSide(s.baby()), '左侧')
  assert.equal(rec.draft(s.baby(), 'breast', day).side, '右侧')
  assert.equal(rec.stats(s.baby(), day).ml, 0)
  s.saveRecord({ ...pump, time: '10:00', side: '右侧', minutes: 0, pumpedMl: 80 })
  assert.equal(rec.lastBreastSide(s.baby()), '右侧')
  s.saveRecord({ ...pump, day: yesterday, pumpedMl: 55 })
  s.saveRecord({ ...rec.draft(s.baby(), 'bottle', day), milk: '瓶喂母乳', ml: 90 })
  const stats = rec.stats(s.baby(), day)
  assert.deepEqual([stats.ml, stats.breast, stats.pumpedMl, stats.pumpedCount], [90, 10, 200, 2])
  assert.equal(rec.stats(s.baby(), yesterday).pumpedMl, 55)
  assert.equal(trends.week(s.baby(), day, '奶量ml').rows.at(-1).value, 90)
  assert.ok(trends.visit(s.baby(), day).includes('瓶喂 90 ml · 亲喂 10 分钟 · 吸奶器 200 ml（15 分钟）'))
  assert.ok(trends.visit(s.baby(), shift(day, -2)).includes('瓶喂 0 ml · 亲喂 0 分钟'))
  const home = h.show('home')
  assert.deepEqual(home.data.stats.slice(0, 2).map((v) => v.value), [90, 10])
  home.statTap(tap({ index: 1 }))
  assert.equal(home.data.pumpedMl, 200)
  assert.deepEqual(home.data.detailRows.map((r) => r.value), ['吸出 80 ml', '吸出 120 ml', '10 分钟'])
})

test('a live bilateral pump resumes from Home and finishes with exact active time and final volume', (t) => {
  const h = runtime(t), s = personal(h), home = h.show('home'), ui = controls(h)
  home.openLog('breast')
  ui.button('吸奶器').fire()
  ui.button('吸奶计时').fire()
  ui.button('90 ml').fire()
  ui.button('开始吸奶计时').fire()
  const active = s.baby().timers.breast
  assert.deepEqual([active.way, active.side, active.pumpedMl], ['吸奶器', '双侧', 90])
  h.tick(1250)
  ui.button('暂停').fire()
  h.tick(5000)
  ui.button('150 ml').fire()
  ui.button('‹ 返回').fire()
  assert.equal(ui.nodes().some((n) => n.dataset.action === 'switch'), false)
  const banner = ui.find((n) => n.props.class === 'timer-name')
  assert.equal(banner.text, '双侧吸奶 00:01')
  banner.fire()
  assert.deepEqual([h.current().data.mode, h.current().data.draft.pumpedMl, h.current().data.timer.running],
    ['live', 150, false])
  ui.button('继续').fire()
  h.tick(2075)
  ui.measure('pumpedMl').slider(change(15))
  wx.showModal = ({ content, success }) => {
    assert.equal(content, '160')
    success({ confirm: true, content: '137' })
  }
  ui.button('自填奶量').fire()
  ui.button('结束保存').fire()
  const [row] = s.baby().records
  assert.deepEqual([row.way, row.side, row.pumpedMl, row.at, row.duration, row.left, row.right],
    ['吸奶器', '双侧', 137, active.started, 3325, 0, 0])
  assert.equal(h.current().data.timer, null)
  ui.find((n) => n.dataset.action === 'edit' && n.dataset.id === row.id).fire()
  ui.button('180 ml').fire()
  ui.button('✓ 保存修改').fire()
  assert.deepEqual(s.baby().records.map((r) => [r.id, r.duration, r.pumpedMl]), [[row.id, 3325, 180]])
})

test('single-side pump changes and resets keep the volume, and the banner can finish after a restart', (t) => {
  const h = runtime(t), s = personal(h), home = h.show('home'), ui = controls(h)
  home.openLog('breast', { way: '吸奶器' })
  ui.button('吸奶计时').fire()
  ui.button('左侧').fire()
  ui.button('90 ml').fire()
  ui.button('开始吸奶计时').fire()
  h.tick(1234)
  ui.button('换侧重计').fire()
  assert.equal(s.baby().timers.breast.side, '左侧')
  ui.button('确认换侧').fire()
  assert.deepEqual([h.current().data.timer.side, h.current().data.timer.total], ['右侧', '00:00'])
  h.tick(750)
  ui.button('重计').fire()
  ui.button('确认重计').fire()
  assert.equal(s.baby().timers.breast.pumpedMl, 90)
  assert.equal(s.baby().records.length, 0)
  ui.button('180 ml').fire()

  const next = h.reboot(), peer = next.util('store'), restartedHome = next.show('home'), banner = controls(next)
  assert.equal(restartedHome.data.timers[0].pumpedMl, 180)
  next.tick(2010)
  banner.button('换侧重计').fire()
  banner.button('保留计时').fire()
  banner.button('结束保存').fire()
  const [row] = peer.baby().records
  assert.deepEqual([row.way, row.side, row.pumpedMl, row.duration, row.left, row.right],
    ['吸奶器', '右侧', 180, 2010, 0, 2010])
  restartedHome.openLog('breast', { way: '吸奶器' })
  banner.button('吸奶计时').fire()
  banner.button('开始吸奶计时').fire()
  banner.button('放弃本次').fire()
  banner.button('确认放弃').fire()
  assert.equal(peer.baby().timers.breast, undefined)
  assert.deepEqual(peer.baby().records.map((r) => r.id), [row.id])
})

test('pump model bounds include volume-only entries and reject invalid edits without losing a running timer', (t) => {
  const h = runtime(t), s = personal(h), rec = h.util('records'), day = h.util('date').dateKey()
  const d = { type: 'breast', way: '吸奶器', day, time: '10:00', pumpedMl: 5 }
  const prepare = (overrides) => rec.prepare(s.baby(), { ...d, ...overrides })
  assert.deepEqual([prepare({}).side, prepare({}).duration], ['双侧', 0])
  assert.equal(prepare({ pumpedMl: 500, minutes: 60 }).duration, 3600000)
  for (const pumpedMl of [4, 501, '', 'abc']) assert.throws(() => prepare({ pumpedMl }), /吸出奶量/)
  for (const minutes of [-1, 61]) assert.throws(() => prepare({ minutes }), /吸奶时长/)
  assert.throws(() => prepare({ way: '其他' }), /喂哺方式/)
  assert.throws(() => prepare({ side: '其他' }), /侧别/)
  assert.throws(() => prepare({ way: '亲喂', side: '双侧', minutes: 15 }), /侧别/)
  s.saveRecord({ ...d, pumpedMl: 105 })
  s.timer('breast', 'start', { way: '吸奶器' })
  h.tick(2070)
  const before = s.baby().timers.breast
  assert.equal(before.pumpedMl, 105)
  assert.throws(() => s.timer('breast', 'finish', { pumpedMl: 501 }), /吸出奶量/)
  assert.deepEqual(s.baby().timers.breast, before)
  s.timer('breast', 'finish', { pumpedMl: 137 })
  assert.equal(s.baby().records.at(-1).pumpedMl, 137)
})

test('voice and quick entry open manual pumping with the selected date, side and exact ml', (t) => {
  const h = runtime(t), s = personal(h), home = h.show('home'), ui = controls(h), parse = h.util('voice-parser').parse
  const day = h.util('date').shift(home.data.today, -1)
  s.saveRecord({ type: 'breast', way: '吸奶器', pumpedMl: 95, day, time: '12:00' })
  home.dateChange(change(day))
  for (const [phrase, side, pumpedMl] of [
    ['吸奶器120ml', '双侧', 120], ['双侧吸奶150毫升', '双侧', 150], ['左侧吸奶80ml', '左侧', 80],
    ['右侧泵奶九十五毫升', '右侧', 95], ['吸奶器', '双侧', undefined]
  ]) {
    assert.deepEqual(parse(phrase), { type: 'breast', way: '吸奶器', side, mode: '手动补记',
      ...(pumpedMl === undefined ? {} : { pumpedMl }) })
    home.openVoice()
    const quick = ui.find((n) => n.tag === 'quick-entry').component
    quick.input(change(phrase))
    quick.parse()
    const page = h.current(), d = page.data.draft
    assert.deepEqual([page.route, page.data.mode, d.way, d.side, d.pumpedMl, d.day],
      ['pages/nursing/index', 'manual', '吸奶器', side, pumpedMl ?? 95, day])
    assert.equal(ui.nodes().some((n) => n.dataset.mode === 'live'), false)
    page.back()
  }
  assert.equal(parse('吸奶2ml').pumpedMl, 5)
  assert.equal(parse('泵奶600ml').pumpedMl, 500)
  assert.equal(parse('瓶喂母乳120ml').type, 'bottle')
})

test('a caregiver can log a manual pump during a direct nursing timer without changing that timer', (t) => {
  const h = runtime(t), s = personal(h), home = h.show('home'), ui = controls(h)
  home.openLog('breast')
  ui.button('开始左侧计时').fire()
  const before = s.baby().timers.breast
  ui.button('吸奶器').fire()
  assert.equal(ui.button('吸奶计时').props.disabled, true)
  ui.button('不计时(0分)').fire()
  ui.button('✓ 保存记录').fire()
  assert.deepEqual(s.baby().timers.breast, before)
  assert.equal(s.baby().records[0].pumpedMl, 120)
})

test('family sync preserves a pump record and paused timer across caregivers and saves a peer edit', async (t) => {
  const api = service(), first = runtime(t), s = personal(first), babyId = s.baby().id
  const day = first.util('date').dateKey()
  const id = s.saveRecord({ type: 'breast', way: '吸奶器', pumpedMl: 120, day, time: '08:00' })
  s.timer('breast', 'start', { way: '吸奶器', side: '左侧', pumpedMl: 75 })
  first.tick(3456)
  s.timer('breast', 'pause')
  connectPg(first, api.client('mother'))
  const family = first.util('family')
  assert.equal(await family.sync(), true)
  const familyCode = family.info().familyCode
  first.stop()

  const second = runtime(t, { reboot: true }), peer = second.util('store'), shared = second.util('family')
  connectPg(second, api.client('father'))
  assert.equal(await shared.sync(), true)
  await shared.joinFamily(familyCode, { role: '爸爸' })
  peer.switchBaby(babyId)
  const [copy] = peer.baby().records, timer = peer.baby().timers.breast
  assert.deepEqual([copy.id, copy.way, copy.side, copy.pumpedMl], [id, '吸奶器', '双侧', 120])
  assert.deepEqual([timer.way, timer.side, timer.pumpedMl, timer.anchor], ['吸奶器', '左侧', 75, null])
  const edit = second.util('records').editable(peer.baby(), copy)
  peer.saveRecord({ ...edit, pumpedMl: 115 }, id)
  peer.timer('breast', 'finish', { pumpedMl: 85 })
  assert.equal(await shared.sync(), true)
  const { snapshot } = await api.call('mother', 'syncFamily', { familyCode })
  const baby = snapshot.babies.find((b) => b.id === babyId)
  assert.deepEqual(baby.records.map((r) => [r.way, r.side, r.pumpedMl, r.duration]),
    [['吸奶器', '双侧', 115, 0], ['吸奶器', '左侧', 85, 3456]])
  assert.equal(baby.timers.breast, undefined)
})

test('Home milk card and detail sheet display expressed milk ml and duration alongside bottle intake without double-counting', (t) => {
  const h = runtime(t), s = personal(h), rec = h.util('records'), view = renderer(h)
  const day = h.util('date').dateKey()

  // Before any pumping record, Home omits pumping sub-line and #home-pump-row
  s.saveRecord({ ...rec.draft(s.baby(), 'bottle', day), day, time: '08:00', milk: '瓶喂母乳', ml: 100 })
  const home = h.show('home')
  assert.equal(home.data.stats[0].value, 100)
  assert.equal(home.data.stats[0].sub, '')
  assert.equal(home.data.pumpedCount, 0)
  assert.equal(view.render(home).find((n) => n.props.id === 'home-pump-row'), undefined)

  // Add two pumping sessions (one with 15 min, one without timer) and one direct nursing session
  s.saveRecord({ type: 'breast', way: '吸奶器', side: '双侧', day, time: '09:30', minutes: 15, pumpedMl: 120 })
  s.saveRecord({ type: 'breast', way: '吸奶器', side: '左侧', day, time: '14:00', minutes: 0, pumpedMl: 80 })
  s.saveRecord({ type: 'breast', way: '亲喂', side: '右侧', day, time: '11:00', minutes: 12 })
  home.refresh()

  // Stat 0 value remains strictly bottle intake (100 ml); sub and #home-pump-row surface pumping ml, duration & count
  assert.equal(home.data.stats[0].value, 100)
  assert.equal(home.data.stats[0].sub, '吸 200 ml')
  assert.deepEqual([home.data.bottleMl, home.data.bottleCount, home.data.pumpedMl, home.data.pumpedCount, home.data.pumpedDuration],
    [100, 1, 200, 2, '15 分钟'])
  const pumpRow = view.find(home, (n) => n.props.id === 'home-pump-row')
  assert.ok(pumpRow)
  const homeTexts = view.render(home).map((n) => n.text).filter(Boolean).join(' ')
  assert.match(homeTexts, /母乳吸出.*200 ml.*15 分钟.*2 次/)

  // Tapping #home-pump-row or Stat 0 opens 奶量与吸奶 sheet with side-by-side totals and bottle + pump records
  pumpRow.fire()
  assert.equal(home.data.sheet, 'stat')
  assert.equal(home.data.sheetTitle, '奶量与吸奶')
  assert.equal(home.data.statIndex, 0)
  assert.deepEqual(home.data.detailRows.map((r) => [r.time, r.title, r.value]), [
    ['14:00', '吸奶记录', '吸出 80 ml'],
    ['09:30', '吸奶记录', '吸出 120 ml'],
    ['08:00', '瓶喂喝奶', '100 ml']
  ])
  const sheetText = view.render(home).map((n) => n.text).filter(Boolean).join(' ')
  assert.match(sheetText, /宝宝瓶喂（摄入）.*100 ml.*1 次/)
  assert.match(sheetText, /母乳吸出（吸奶）.*200 ml.*15 分钟 · 2 次/)
  assert.match(sheetText, /分开统计，避免重复计算/)

  // ＋ 记吸奶 button opens the nursing page directly in 吸奶器 mode
  view.find(home, (n) => n.tag === 'button' && n.text === '＋ 记吸奶').fire()
  assert.equal(h.current().route, 'pages/nursing/index')
  assert.equal(h.current().data.pumping, true)
  assert.equal(h.current().data.draft.way, '吸奶器')
})
