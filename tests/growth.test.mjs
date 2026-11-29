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
  assert.deepEqual(initial.growthKeys, keys)
  s.saveRecord(initial)
  assert.deepEqual(measured(s.baby().records[0]), { weight: 4.5, length: 54, head: 36 })

  const base = { type: 'growth', day }
  s.saveRecord({ ...base, time: '09:00', length: 58 })
  s.saveRecord({ ...base, time: '10:00', head: 38.5 })
  const id = s.saveRecord({ ...base, time: '12:00', weight: 5.2 })
  s.saveRecord({ ...base, time: '14:00', length: 59, head: 39 })
  const b = s.baby()
  const atNoon = rec.draft(b, 'growth', day, date.epoch(day, '12:01'))
  assert.deepEqual(atNoon.growthKeys, keys)
  assert.deepEqual(measured(atNoon), { weight: 5.2, length: 58, head: 38.5 })
  const original = b.records.find((r) => r.id === id)
  const edit = rec.editable(b, original)
  assert.deepEqual(edit.growthKeys, ['weight'])
  assert.deepEqual(measured(edit), measured(atNoon))
  const empty = rec.editable(b, { ...base, at: date.epoch(yesterday), weight: null, head: NaN })
  assert.deepEqual(empty.growthKeys, keys)
  assert.deepEqual(measured(empty), { weight: 4.5, length: 54, head: 36 })

  for (const fields of [{ growthKeys: [] }, { growthKeys: ['other'] }, { weight: '', length: null }])
    assert.throws(() => s.saveRecord({ ...base, time: '12:00', ...fields }, id), /请至少选择一项生长测量/)
  assert.throws(() => s.saveRecord({ ...edit, growthKeys: ['length'], length: 29 }, id), /请检查身长/)
  assert.throws(() => s.saveRecord({ ...base, time: '12:00', growthKeys: ['head'] }, id), /请检查头围/)
  assert.deepEqual(s.baby().records.find((r) => r.id === id), original)
  s.saveRecord({ ...edit, growthKeys: ['head', 'other', 'head'], length: -1 }, id)
  assert.deepEqual(measured(s.baby().records.find((r) => r.id === id)), { head: 38.5 })
})

for (const large of [false, true]) {
  test('growth presets, chip edits and the home repeat shortcut in ' + (large ? 'elder' : 'standard') + ' mode', (t) => {
    const h = runtime(t), s = personal(h), view = renderer(h)
    s.large(large)
    const page = h.show('home')
    const press = (label) => button(view, page, label).fire()
    const quickAdd = () => view.find(page, (n) => n.props.class === 'micro' && n.dataset.type === 'growth').fire()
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
    assert.equal(h.calls.toast.at(-1), '请至少选择一项生长测量')
    assert.deepEqual(measured(s.baby().records[0]), { weight: 5.2, head: 38.5 })
    press('身长')
    setValue('length', 280)
    press('✓ 保存修改')
    assert.equal(s.baby().records[0].id, id)
    assert.deepEqual(measured(s.baby().records[0]), { length: 58 })
    quickAdd()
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
    button(view, page, '✓ 保存记录').fire()
    assert.deepEqual(measured(s.baby().records.at(-1)), Object.fromEntries(expected.map((k) => [k, d[k]])))
  }
  page.openLog('growth', { growthKeys: ['head'], weight: 9, head: 39 })
  assert.deepEqual(controls(view, page), ['head'])
})
