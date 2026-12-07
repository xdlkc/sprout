import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runtime, personal, tap, change } from './runtime.mjs'
import { renderer } from './templates.mjs'

const bottle = (ml) => ({ type: 'bottle', milk: '配方奶', ml })

test('clock spans are separate from volume and Chinese measurement decimals', (t) => {
  const h = runtime(t), { parse } = h.util('voice-parser')
  for (const [clock, time] of [
    ['上午8点', '08:00'], ['上午八点', '08:00'], ['8:30', '08:30'], ['两点', '02:00'],
    ['两点半', '02:30'], ['下午3点半', '15:30'], ['晚上9点15', '21:15'], ['凌晨2点', '02:00'],
    ['中午12点', '12:00'], ['8点半', '08:30'], ['14时20分', '14:20'], ['九点二十', '09:20'],
    ['8点30', '08:30'], ['8点', '08:00']
  ]) assert.deepEqual(parse(clock + '喝奶120毫升'), { ...bottle(120), time }, clock)
  assert.deepEqual(parse('体温三十八点二'), { type: 'health', sub: '量体温', temp: 38.2, eczema: false })
  assert.deepEqual(parse('发烧39.2'), { type: 'health', sub: '量体温', temp: 39.2, eczema: false })
  assert.deepEqual(parse('喝奶五点五毫升'), { ...bottle(5.5), needsReview: true, reviewHint: '奶量偏少（<10 ml），请核对实测奶量' })
  for (const [phrase, fields] of [
    ['体重五点二千克', { weight: 5.2 }], ['体重十点五斤', { weight: 5.25 }],
    ['头围三十八点五', { head: 38.5 }], ['8点体重五点二千克 身长58厘米 头围38.5', { weight: 5.2, length: 58, head: 38.5, time: '08:00' }]
  ]) assert.deepEqual(parse(phrase), { type: 'growth', ...fields })
})

test('temperatures preserve exact readings and request missing or abnormal measurements', (t) => {
  const { parse } = runtime(t).util('voice-parser')
  for (const [phrase, temp] of [
    ['38度5', 38.5], ['三十八度五', 38.5], ['38度半', 38.5], ['38.5度', 38.5],
    ['38.5℃', 38.5], ['38度', 38], ['体温38.2', 38.2], ['体温36度', 36], ['体温40.5度', 40.5]
  ]) assert.deepEqual(parse(phrase), { type: 'health', sub: '量体温', temp, eczema: false }, phrase)
  for (const [phrase, temp, hint] of [['体温35.2度', 35.2, /偏低/], ['体温41度', 41, /偏高/], ['发烧了', null, /请补充实测体温/]]) {
    const result = parse(phrase)
    assert.equal(result.temp, temp)
    assert.equal(result.needsReview, true)
    assert.match(result.reviewHint, hint)
  }
  assert.equal(parse('8点发烧了').temp, null)
  assert.equal(parse('8点体温38.2度').temp, 38.2)
})

test('bottle quantities are exact and missing quantities are never fabricated', (t) => {
  const { parse } = runtime(t).util('voice-parser')
  for (const ml of [10, 85, 85.5, 245, 300]) assert.deepEqual(parse('喝奶' + ml + '毫升'), bottle(ml))
  for (const [ml, hint] of [[5, /偏少/], [301, /偏高/], [500, /偏高/]]) {
    const result = parse('喝奶' + ml + 'ml')
    assert.equal(result.ml, ml)
    assert.equal(result.needsReview, true)
    assert.match(result.reviewHint, hint)
  }
  for (const phrase of ['喝奶了', '8点喝奶', '喝奶15分钟']) {
    const result = parse(phrase)
    assert.equal(Object.hasOwn(result, 'ml'), false)
    assert.equal(result.needsReview, true)
    assert.equal(result.reviewHint, '请补充实际奶量')
  }
  assert.equal(parse('喝奶15分钟共85毫升').ml, 85)
})

test('stool only includes explicitly spoken color and texture', (t) => {
  const { parse } = runtime(t).util('voice-parser')
  assert.deepEqual(parse('拉了便便'), { type: 'poop' })
  assert.deepEqual(parse('黄金软糊便'), { type: 'poop', color: '黄金色', texture: ['软糊'] })
  assert.deepEqual(parse('暗红果冻色粘液血丝便'), { type: 'poop', color: '暗红果冻色', texture: ['粘液血丝'] })
  assert.deepEqual(parse('软糊便'), { type: 'poop', texture: ['软糊'] })
})

test('pumping, nursing, sleep and nonnumeric domains preserve their contracts', (t) => {
  const h = runtime(t), { parse } = h.util('voice-parser'), date = h.util('date')
  const pump = { type: 'breast', way: '吸奶器', side: '双侧', mode: '手动补记' }
  assert.deepEqual(parse('吸奶器'), pump)
  assert.deepEqual(parse('8点吸奶15分钟120毫升'), { ...pump, pumpedMl: 120, time: '08:00' })
  assert.deepEqual(parse('吸奶15分钟'), pump)
  assert.equal(parse('泵奶2ml').pumpedMl, 5)
  assert.equal(parse('泵奶600ml').pumpedMl, 500)
  assert.deepEqual(parse('8点左边亲喂15分钟'), { type: 'breast', side: '左侧', drained: '左侧', minutes: 15, mode: '手动补记', time: '08:00' })
  for (const [phrase, duration] of [['8点睡了40分钟', 40], ['睡了一小时二十分钟', 80], ['睡了半小时', 30]]) {
    const result = parse(phrase)
    assert.equal(date.epoch(result.endDay, result.endTime) - date.epoch(result.startDay, result.startTime), duration * 60000)
    assert.equal(result.time, phrase.startsWith('8点') ? '08:00' : undefined)
  }
  assert.deepEqual(parse('8点睡了'), { type: 'sleep', time: '08:00' })
  assert.deepEqual(parse('洗澡'), { type: 'care', care: ['洗澡'] })
  assert.deepEqual(parse('换尿布'), { type: 'pee' })
  assert.deepEqual(parse('打疫苗'), { type: 'health', sub: '打针疫苗' })
  assert.equal(parse('维生素D3').sub, '喂补剂/药')
  assert.equal(parse('昨晚喝奶85毫升').day, date.shift(date.dateKey(), -1))
  assert.equal(parse('今晚喝奶85毫升', '2026-06-01').day, date.dateKey())
  assert.equal(parse('不知道'), null)
})

for (const large of [false, true]) test('review hints surface and clear in ' + (large ? 'elder' : 'standard') + ' mode', (t) => {
  const h = runtime(t), s = personal(h), view = renderer(h)
  s.large(large)
  const home = h.show('home')
  home.openQuick()
  const quick = view.find(home, (n) => n.tag === 'quick-entry').component
  const hints = () => view.render(home).filter((n) => n.props.class === 'quick-review')
  assert.equal(hints().length, 0)
  quick.input(change('发烧了'))
  assert.equal(quick.data.reviewHint, '请补充实测体温')
  assert.equal(hints()[0].text, '请补充实测体温')
  quick.selectTargetDay(tap({ day: '2026-06-14' }))
  assert.equal(quick.data.reviewHint, '请补充实测体温')
  quick.syncTargetDay()
  assert.equal(quick.data.reviewHint, '请补充实测体温')
  quick.example(tap({ v: '喝奶85毫升' }))
  assert.equal(quick.data.reviewHint, '')
  assert.equal(hints().length, 0)
  quick.example(tap({ v: '喝奶了' }))
  assert.equal(quick.data.reviewHint, '请补充实际奶量')
  quick.input(change(''))
  assert.equal(quick.data.reviewHint, '')
  const selected = []
  quick.triggerEvent = (name, detail) => selected.push({ name, detail })
  quick.setData({ phrase: '发烧了' })
  quick.parse()
  assert.equal(quick.data.reviewHint, '请补充实测体温')
  assert.equal(selected.at(-1).name, 'select')
  assert.equal(selected.at(-1).detail.temp, null)
  quick.setData({ phrase: '喝奶85毫升' })
  quick.pick(tap({ type: 'bottle' }))
  assert.equal(quick.data.reviewHint, '')
  assert.equal(selected.at(-1).detail.ml, 85)
  quick.setData({ phrase: '' })
  quick.parse()
  assert.equal(quick.data.reviewHint, '')
})

test('quick-entry wrapping constraints apply without font-mode exceptions', () => {
  const css = readFileSync(new URL('../miniprogram/components/quick-entry/index.wxss', import.meta.url), 'utf8')
  for (const declaration of ['max-width: 100%', 'box-sizing: border-box', 'overflow-wrap: anywhere', 'word-break: break-word'])
    assert.ok(css.includes(declaration))
})

test('quick-entry voice outputs integrate cleanly with logger-form and records.prepare', (t) => {
  const h = runtime(t), s = personal(h), view = renderer(h)
  const home = h.show('home')
  const openVoice = (phrase) => {
    home.openQuick()
    const quick = view.find(home, (n) => n.tag === 'quick-entry').component
    quick.input(change(phrase))
    quick.parse()
    return view.find(home, (n) => n.tag === 'logger-form').component
  }

  let form = openVoice('发烧了')
  assert.equal(form.data.d.temp, null)
  const countBeforeTemp = s.baby().records.length
  form.save()
  assert.equal(s.baby().records.length, countBeforeTemp)
  assert.equal(h.calls.toast.at(-1), '请填写实测体温')
  form.choose({ detail: { field: 'temp', value: 38.4 } })
  form.save()
  assert.equal(s.baby().records.at(-1).temp, 38.4)

  form = openVoice('体温41度')
  assert.equal(form.data.d.temp, 41)
  form.save()
  assert.equal(s.baby().records.at(-1).temp, 41)

  form = openVoice('拉了便便')
  assert.deepEqual([form.data.d.color, form.data.d.texture, form.data.d.amount], ['', [], ''])
  form.save()
  const savedPoop = s.baby().records.at(-1)
  assert.deepEqual([savedPoop.color, savedPoop.texture, savedPoop.amount], ['', [], ''])
  assert.equal(home.data.rows.find((r) => r.id === savedPoop.id).value, '便便（未填性状）')

  form = openVoice('喝奶85毫升')
  assert.equal(form.data.d.ml, 85)
  form.save()
  assert.equal(s.baby().records.at(-1).ml, 85)

  form = openVoice('瓶喂左侧母乳120ml')
  assert.equal(form.data.d.type, 'bottle')
  assert.equal(form.data.d.milk, '瓶喂母乳')
  assert.equal(form.data.d.side, '左侧')
  assert.equal(form.data.d.ml, 120)
  form.save()
  assert.equal(s.baby().records.at(-1).side, '左侧')
})

test('bottle-fed breast milk side phrases parse accurately without breaking nursing or formula', (t) => {
  const { parse } = runtime(t).util('voice-parser')
  assert.deepEqual(parse('瓶喂左侧母乳120ml'), { type: 'bottle', milk: '瓶喂母乳', side: '左侧', ml: 120 })
  assert.deepEqual(parse('瓶喂母乳右侧90毫升'), { type: 'bottle', milk: '瓶喂母乳', side: '右侧', ml: 90 })
  assert.deepEqual(parse('左侧母乳100ml'), { type: 'bottle', milk: '瓶喂母乳', side: '左侧', ml: 100 })
  assert.deepEqual(parse('右侧瓶喂120ml'), { type: 'bottle', milk: '瓶喂母乳', side: '右侧', ml: 120 })
  assert.deepEqual(parse('瓶喂母乳左侧120'), { type: 'bottle', milk: '瓶喂母乳', side: '左侧', ml: 120 })
  assert.deepEqual(parse('瓶喂左侧母乳'), {
    type: 'bottle', milk: '瓶喂母乳', side: '左侧', needsReview: true, reviewHint: '请补充实际奶量'
  })
  assert.deepEqual(parse('左侧和右侧瓶喂母乳120ml'), { type: 'bottle', milk: '瓶喂母乳', ml: 120 })
  assert.deepEqual(parse('瓶喂母乳120ml'), { type: 'bottle', milk: '瓶喂母乳', ml: 120 })
  assert.deepEqual(parse('瓶喂120ml'), { type: 'bottle', milk: '配方奶', ml: 120 })
  assert.deepEqual(parse('左边亲喂15分钟'), { type: 'breast', side: '左侧', drained: '左侧', minutes: 15, mode: '手动补记' })
  assert.deepEqual(parse('左侧亲喂母乳10分钟'), { type: 'breast', side: '左侧', drained: '左侧', minutes: 10, mode: '手动补记' })
  assert.deepEqual(parse('左侧母乳15分钟'), { type: 'breast', side: '左侧', drained: '左侧', minutes: 15, mode: '手动补记' })
})
