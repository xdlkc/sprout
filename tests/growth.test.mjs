import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal } from './runtime.mjs'
import { renderer } from './templates.mjs'

const keys = ['weight', 'length', 'head']
const measured = (row) => Object.fromEntries(keys.filter((k) => Object.hasOwn(row, k)).map((k) => [k, row[k]]))
const controls = (view, page) => view.render(page).filter((n) => n.tag === 'number-control').map((n) => n.props.field)
const button = (view, page, label) => view.find(page, (n) => n.tag === 'button' && n.text === label)

test('all seven subsets save only their measured fields and format the timeline and the three latest visit lines', (t) => {
  const h = runtime(t), s = personal(h), rec = h.util('records'), trends = h.util('trends')
  const day = h.util('date').dateKey()
  const cases = [
    [{ weight: 5.2 }, '5.2 kg', '', '5.2 kg'],
    [{ length: 58 }, '身长 58 cm', '', '身长 58 cm'],
    [{ head: 38.5 }, '头围 38.5 cm', '', '头围 38.5 cm'],
    [{ weight: 5.2, length: 58 }, '5.2 kg', '身长 58 cm', '5.2 kg / 58 cm'],
    [{ weight: 5.2, head: 38.5 }, '5.2 kg', '头围 38.5 cm', '5.2 kg / 头围 38.5 cm'],
    [{ length: 58, head: 38.5 }, '身长 58 cm', '头围 38.5 cm', '身长 58 cm / 头围 38.5 cm'],
    [{ weight: 4.5, length: 54, head: 36 }, '4.5 kg', '身长 54 cm · 头围 36 cm', '4.5 kg / 54 cm / 头围 36 cm']
  ]
  const expectedLines = []
  for (const [i, [values, value, tags, visitLine]] of cases.entries()) {
    const id = s.saveRecord({ type: 'growth', day, time: '09:0' + i, weight: undefined, length: null, head: '', ...values })
    const row = s.baby().records.find((r) => r.id === id)
    assert.deepEqual(measured(row), values)
    assert.equal(Object.hasOwn(row, 'growthKeys'), false)
    const entry = rec.describe(row)
    assert.equal(entry.value, value)
    assert.equal(entry.tags, [tags, row.by].filter(Boolean).join(' · '))
    expectedLines.unshift(day + '  ' + visitLine)
    const lines = trends.visit(s.baby(), day)
    assert.deepEqual(lines.slice(lines.indexOf('近期生长测量') + 1), expectedLines.slice(0, 3))
  }
})

test('growth defaults use the last finite value per metric as of the draft or original measurement time', (t) => {
  const h = runtime(t), s = personal(h), rec = h.util('records'), date = h.util('date')
  const day = date.dateKey(), yesterday = date.shift(day, -1)
  const initial = rec.draft(s.baby(), 'growth', yesterday)
  assert.deepEqual(initial.growthKeys, [])
  assert.deepEqual(measured(initial), { weight: null, length: null, head: null })
  assert.throws(() => s.saveRecord(initial), /请至少选择/)
  s.saveRecord({ ...initial, weight: 4.5, length: 54, head: 36 })
  assert.deepEqual(measured(s.baby().records[0]), { weight: 4.5, length: 54, head: 36 })

  const base = { type: 'growth', day }
  s.saveRecord({ ...base, time: '09:00', length: 58 })
  s.saveRecord({ ...base, time: '10:00', head: 38.5 })
  const id = s.saveRecord({ ...base, time: '12:00', weight: 5.2 })
  s.saveRecord({ ...base, time: '14:00', length: 59, head: 39 })
  const b = s.baby()
  const atNoon = rec.draft(b, 'growth', day, date.epoch(day, '12:01'))
  assert.deepEqual(atNoon.growthKeys, [])
  assert.deepEqual(atNoon.growthRefs, { weight: 5.2, length: 58, head: 38.5 })
  assert.deepEqual(measured(atNoon), { weight: null, length: null, head: null })
  const original = b.records.find((r) => r.id === id)
  const edit = rec.editable(b, original)
  assert.deepEqual(edit.growthKeys, ['weight'])
  assert.deepEqual(measured(edit), { weight: 5.2, length: null, head: null })
  const empty = rec.editable(b, { ...base, at: date.epoch(yesterday), weight: null, head: NaN })
  assert.deepEqual(empty.growthKeys, keys)
  assert.deepEqual(measured(empty), { weight: null, length: null, head: null })

  for (const fields of [{ growthKeys: [] }, { growthKeys: ['other'] }, { weight: '', length: null }])
    assert.throws(() => s.saveRecord({ ...base, time: '12:00', ...fields }, id), /请至少选择一项生长测量/)
  assert.throws(() => s.saveRecord({ ...edit, growthKeys: ['length'], length: 29 }, id), /请检查身长/)
  assert.throws(() => s.saveRecord({ ...base, time: '12:00', growthKeys: ['head'] }, id), /请检查头围/)
  assert.deepEqual(s.baby().records.find((r) => r.id === id), original)
  s.saveRecord({ ...edit, growthKeys: ['head', 'other', 'head'], head: 38.5, length: -1 }, id)
  assert.deepEqual(measured(s.baby().records.find((r) => r.id === id)), { head: 38.5 })
})

for (const large of [false, true]) {
  test('growth presets, chip edits and the home repeat shortcut in ' + (large ? 'elder' : 'standard') + ' mode', (t) => {
    const h = runtime(t), s = personal(h), view = renderer(h)
    s.large(large)
    const page = h.show('home')
    const press = (label) => button(view, page, label).fire()
    // Growth lives behind Home's 「更多…」 drawer now; the page-level shortcut still opens a blank form.
    const quickAdd = () => page.quickLog({ currentTarget: { dataset: { type: 'growth' } } })
    const setValue = (field, tick) => view.find(page, (n) =>
      n.tag === 'slider' && n.owner.data.field === field
    ).fire('change', { value: tick })

    quickAdd()
    assert.equal(page.data.large, large)
    assert.deepEqual(controls(view, page), keys)
    press('仅记体重')
    assert.deepEqual(controls(view, page), ['weight'])
    assert.equal(button(view, page, '体重').props['aria-pressed'], true)
    assert.equal(button(view, page, '身长').props['aria-pressed'], false)
    setValue('weight', 42)
    press('✓ 保存记录')
    const id = s.baby().records[0].id
    assert.deepEqual(measured(s.baby().records[0]), { weight: 5.2 })
    const edit = () => view.find(page, (n) => n.dataset.id === id && n.dataset.action === 'edit').fire()

    edit()
    assert.deepEqual(controls(view, page), ['weight'])
    press('头围')
    setValue('head', 165)
    press('✓ 保存修改')
    assert.deepEqual(measured(s.baby().records[0]), { weight: 5.2, head: 38.5 })
    edit()
    assert.deepEqual(controls(view, page), ['weight', 'head'])
    press('三项全记')
    assert.deepEqual(controls(view, page), keys)
    press('体重')
    press('头围')
    assert.deepEqual(controls(view, page), ['length'])
    press('身长')
    press('✓ 保存修改')
    assert.equal(h.calls.toast.at(-1), '请至少录入一项生长测量数值')
    assert.deepEqual(measured(s.baby().records[0]), { weight: 5.2, head: 38.5 })
    press('身长')
    setValue('length', 280)
    press('✓ 保存修改')
    assert.equal(s.baby().records[0].id, id)
    assert.deepEqual(measured(s.baby().records[0]), { length: 58 })
    quickAdd()
    assert.deepEqual(controls(view, page), keys)
    press('✓ 保存记录')
    assert.deepEqual(s.baby().records.map(measured), [{ length: 58 }])
    press('沿用上次 58 cm')
    press('✓ 保存记录')
    assert.deepEqual(s.baby().records.map(measured), [{ length: 58 }, { length: 58 }])
  })
}

test('each WHO curve opens a single-metric form and draws only recorded points in SVG and Canvas', (t) => {
  const h = runtime(t), s = personal(h), who = h.util('who'), view = renderer(h)
  const page = h.show('trends')
  const press = (label) => button(view, page, label).fire()
  press('WHO生长曲线')
  for (const [key, label, unit] of [['weight', '体重', 'kg'], ['length', '身长', 'cm'], ['head', '头围', 'cm']]) {
    press(label + unit)
    assert.deepEqual(page.data.points, [])
    assert.ok(view.render(page).some((n) => n.text === '暂无' + label + '记录'))
    press('＋ 仅记' + label)
    assert.deepEqual(controls(view, page), [key])
    view.find(page, (n) => n.tag === 'slider' && n.owner.data.field === key).fire('change', { value: 50 })
    press('✓ 保存记录')
    const points = page.data.points
    assert.deepEqual(points.map((p) => p.id), [s.baby().records.at(-1).id])
    assert.equal(view.render(page).some((n) => n.text === '暂无' + label + '记录'), false)
    for (const metric of keys) {
      const g = who.chart(s.baby(), page.data.day, metric, false, 3)
      const expected = s.baby().records.filter((r) => Object.hasOwn(r, metric))
      assert.deepEqual(g.points.map((p) => p.value), expected.map((r) => r[metric]))
      const svg = Buffer.from(who.fallback(g).split(',')[1], 'base64').toString()
      assert.doesNotMatch(svg, /NaN|Infinity|undefined/)
      assert.equal((svg.match(/<circle /g) || []).length, expected.length)
      const arcs = []
      const ctx = new Proxy({}, { get: (_, method) => (...args) => {
        for (const v of args.flat()) if (typeof v === 'number') assert.ok(Number.isFinite(v), String(method))
        if (method === 'arc') arcs.push(args.slice(0, 2))
      } })
      who.draw({ getContext: () => ctx }, 312, 174, 2, g)
      assert.deepEqual(arcs, g.points.map((p) => [p.x, p.y]))
    }
  }
  press('＋ 记多项测量')
  assert.deepEqual(controls(view, page), keys)
})

test('WHO ranges include the selected day, preserve newborn and numeric ranges, and interpolate fractional ages', (t) => {
  const h = runtime(t), who = h.util('who'), { epoch, shift } = h.util('date')
  const birth = '2026-01-25', day = (n) => shift(birth, n)
  const record = (n, time, weight) => ({ type: 'growth', id: n + time, at: epoch(day(n), time), weight })
  const b = { birth, gest: 40, sex: 'girls', records: [
    record(34, '18:00', 4.3), record(0, '12:00', 3.2), record(4, '23:59', 3.3),
    record(5, '00:00', 3.4), record(27, '23:59', 3.8), record(28, '00:00', 4),
    record(30, '23:59', 4.02), record(34, '06:00', 4.1), record(35, '00:00', 4.4)
  ] }
  const graph = (n, zoom, id) => who.chart(b, day(n), 'weight', false, zoom, id)
  assert.deepEqual([0, 30, 31, 92, 200].map((n) => graph(n, 0).rangeKey), ['1m', '1m', 3, 6, 12])
  const newborn = graph(0, '7d')
  assert.deepEqual(newborn.ticks.map((t) => t.label), ['01-25', '01-27', '01-30', '02-01'])
  assert.equal(newborn.selected.x, Number((32 + 260 * 0.5 / 7).toFixed(2)))
  assert.equal(newborn.selected.deltaLabel, '首次记录')
  assert.deepEqual(graph(2, '7d').ticks.map((t) => t.label), ['01-25', '01-26', '01-27'])
  const month = graph(34, '1m')
  assert.equal(month.points[0].id, '500:00')
  assert.equal(month.ticks.at(-1).label, '02-28')
  assert.deepEqual(graph(30, '1m').ticks.map((t) => t.label), ['0天', '10天', '20天', '30天'])
  assert.equal(graph(30, '1m').selected.time, '23:59')
  assert.equal(graph(34, 1).points[0].id, '012:00')
  assert.equal(graph(34, 1).selected.id, '3023:59')
  for (const m of [3, 6, 12]) {
    assert.equal(graph(34, m).months, m)
    assert.deepEqual(graph(34, m).ticks.map((t) => t.label), [0, m / 3, 2 * m / 3, m].map((v) => v + '月'))
  }
  const week = graph(34, '7d', '2800:00'), first = week.selected
  assert.deepEqual(week.points.map((p) => p.id), ['2800:00', '3023:59', '3406:00', '3418:00'])
  assert.equal(first.x, 32)
  assert.equal(first.deltaLabel, '较上次 +0.2 kg')
  assert.deepEqual(week.points.slice(-2).map((p) => p.time), ['06:00', '18:00'])
  assert.ok(Math.abs(week.points.at(-1).x - week.points.at(-2).x - 260 * 0.5 / 7) < 0.01)
  assert.deepEqual([first.p3, first.p50, first.p97], [3.14, 4.12, 5.3])
  const gridMin = week.horizontal[0].n, gridMax = week.horizontal.at(-1).n
  const y = (v) => Number((146 - (v - gridMin) / (gridMax - gridMin) * 125).toFixed(2))
  assert.deepEqual(week.lines[1], [[32, y(3.2 + 28 / 30.4375)],
    [Number((32 + (30.4375 - 28) * 260 / 7).toFixed(2)), y(4.2)],
    [292, y(4.2 + (35 / 30.4375 - 1) * 0.9)]])
  for (const point of week.points) {
    const g = graph(34, '7d', point.id), pill = g.callout
    assert.ok(pill.left >= 34 && pill.top >= 12 && pill.left + pill.width <= 290 && pill.top + pill.height <= 138)
    const svg = Buffer.from(who.fallback(g).split(',')[1], 'base64').toString()
    assert.ok(svg.includes(pill.text) && svg.includes('stroke-dasharray="3 3"'))
    assert.equal((svg.match(/<circle /g) || []).length, g.points.length)
    const labels = [], ctx = new Proxy({}, { get: (_, name) => (...args) => { if (name === 'fillText') labels.push(args[0]) } })
    who.draw({ getContext: () => ctx }, 350, 180, 2, g)
    assert.ok(labels.includes(point.value + 'kg · ' + point.shortDay))
  }
  const corrected = who.chart({ ...b, gest: 36 }, day(34), 'weight', true, '7d', first.id)
  assert.deepEqual([corrected.selected.ageLabel, corrected.selected.p50], ['纠正日龄 0 天', 3.2])
})

test('both canvas events select in two dimensions after scrolling, and inspector steps edit the displayed record', (t) => {
  const h = runtime(t), s = personal(h), page = h.show('trends'), view = renderer(h), day = page.data.day
  const save = (time, weight) => s.saveRecord({ type: 'growth', day, time, weight })
  const low = save('09:00', 4), high = save('09:01', 6), last = save('17:00', 5.4)
  button(view, page, 'WHO生长曲线').fire()
  button(view, page, '1周').fire()
  const [a, b] = page.data.points
  assert.equal(page.data.selected.id, last)
  let top = 240
  wx.createSelectorQuery = () => ({
    in() { return this }, select() { return this }, fields() { return this },
    boundingClientRect() { return this }, selectViewport() { return this }, scrollOffset() { return this },
    exec(cb) { cb([{ top, left: 10, width: 624, height: 348 }, { scrollTop: 300, scrollLeft: 0 }]) }
  })
  const canvas = view.find(page, (n) => n.props.id === 'growth-canvas')
  canvas.events.touchend({ changedTouches: [{ x: a.x * 2, y: b.y * 2 }] })
  assert.equal(page.data.selected.id, high, 'near-identical X positions require the Y coordinate')
  top -= 180
  canvas.events.tap({ touches: [{ clientX: 10 + a.x * 2, clientY: top + a.y * 2 }] })
  assert.equal(page.data.selected.id, low)
  canvas.events.touchend({ changedTouches: [{ pageX: 10 + b.x * 2, pageY: top + 300 + b.y * 2 }] })
  assert.equal(page.data.selected.id, high)
  canvas.fire('tap', { x: a.x * 2, y: a.y * 2 })
  assert.equal(page.data.selected.id, low)
  assert.equal(button(view, page, '‹ 上一点').props.disabled, true)
  button(view, page, '下一点 ›').fire()
  assert.equal(page.data.selected.id, high)
  assert.equal(view.find(page, (n) => n.props.class === 'point-delta').text, '较上次 +2 kg')
  assert.ok(view.find(page, (n) => n.props.class === 'point-reference').text.includes('中位 P50 ' + b.p50))
  button(view, page, '编辑').fire()
  assert.equal(page.data.request.id, high)
})

test('single and combined spoken measurements reach the logger with matching values and selection', (t) => {
  const h = runtime(t), s = personal(h), page = h.show('home'), view = renderer(h)
  const parse = h.util('voice-parser').parse
  const cases = [
    ['体重5.2', { weight: 5.2 }],
    ['只记体重5.2kg', { weight: 5.2 }],
    ['体重10.4斤', { weight: 5.2 }],
    ['体重十点五斤', { weight: 5.25 }],
    ['体重5.2公斤', { weight: 5.2 }],
    ['体重五点二千克', { weight: 5.2 }],
    ['头围38.5', { head: 38.5 }],
    ['身长58', { length: 58 }],
    ['体重5.2kg 身长58cm', { weight: 5.2, length: 58 }],
    ['体重5.2 身长58', { weight: 5.2, length: 58 }],
    ['体重5.2 身长58 头围38.5', { weight: 5.2, length: 58, head: 38.5 }],
    ['头围三十八点五，身高五十八，体重十点四斤', { head: 38.5, length: 58, weight: 5.2 }],
    ['记体重', { growthKeys: ['weight'] }],
    ['量身长', { growthKeys: ['length'] }],
    ['生长测量', {}]
  ]
  for (const [phrase, fields] of cases) {
    assert.deepEqual(parse(phrase), { type: 'growth', ...fields }, phrase)
    page.openVoice()
    const input = view.find(page, (n) => n.tag === 'input' && n.owner.base === 'components/quick-entry/index')
    input.fire('input', { value: phrase })
    input.fire('confirm')
    const d = view.find(page, (n) => n.tag === 'logger-form').component.data.d
    const expected = fields.growthKeys || (Object.keys(fields).length ? keys.filter((k) => k in fields) : keys)
    assert.deepEqual(d.growthKeys, expected, phrase)
    assert.deepEqual(controls(view, page), expected, phrase)
    for (const k of keys) if (k in fields) assert.equal(d[k], fields[k], phrase)
    if (fields.weight === 5.25)
      assert.equal(view.find(page, (n) => n.tag === 'number-control').component.data.exactShown, '5.25 kg')
    for (const k of expected) if (!Number.isFinite(d[k])) {
      view.find(page, (n) => n.tag === 'slider' && n.owner.data.field === k).fire('change', { value: 50 })
      d[k] = view.find(page, (n) => n.tag === 'logger-form').component.data.d[k]
    }
    button(view, page, '✓ 保存记录').fire()
    assert.deepEqual(measured(s.baby().records.at(-1)), Object.fromEntries(expected.map((k) => [k, d[k]])))
  }
  page.openLog('growth', { growthKeys: ['head'], weight: 9, head: 39 })
  assert.deepEqual(controls(view, page), ['head'])
})
