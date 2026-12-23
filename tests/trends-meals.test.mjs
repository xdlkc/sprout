import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap, choice, change } from './runtime.mjs'
import { renderer } from './templates.mjs'

test('WHO sex-specific monthly P3/P50/P97, corrected age, both chart renderers and point selection', async (t) => {
  const h = runtime(t),
    s = personal(h),
    who = h.util('who'),
    date = h.util('date'),
    rec = h.util('records')
  assert.deepEqual(who.bands.weight.girls[1], [3.2, 4.2, 5.4])
  assert.deepEqual(who.bands.weight.boys[12], [7.8, 9.6, 11.8])
  assert.deepEqual(who.bands.length.girls[0], [45.6, 49.1, 52.7])
  assert.deepEqual(who.bands.head.boys[0], [32.1, 34.5, 36.9])
  for (const sex of ['boys', 'girls'])
    for (const name of ['weight', 'length', 'head']) {
      const band = who.bands[name][sex]
      assert.equal(band.length, 13)
      assert.ok(band.every(([a, m, z]) => a < m && m < z))
    }
  const today = date.dateKey(),
    b = s.baby()
  assert.equal(who.age(b, today, true), (65 - 28) / 30.4375)
  assert.equal(who.age({ ...b, gest: 37 }, today, true), who.age(b, today, false))
  s.saveRecord({ ...rec.draft(b, 'growth', b.birth), weight: 4.5, length: 54, head: 36 }); s.saveRecord({ type: 'growth', day: today, time: '08:00', head: 36 })
  s.saveRecord({ ...rec.draft(b, 'growth', today), weight: 5.1 })
  const tr = h.show('trends')
  tr.selectView(tap({ index: 2 }))
  assert.equal(tr.data.points.length, 2)
  tr.correct(change(true))
  assert.equal(tr.data.points.length, 1)
  tr.selectMetric(tap({ field: 'metric', value: 'head' }))
  assert.equal(tr.data.unit, 'cm')
  tr.selectMetric(tap({ field: 'zoom', value: 12 }))
  assert.equal(tr.data.months, 12)
  assert.match(Buffer.from(tr.data.fallback.split(',')[1], 'base64').toString(), /polygon/)
  const rendered = []
  const ctx = new Proxy(
    {},
    {
      get(target, k) {
        return target[k] || ((...args) => rendered.push([k, ...args]))
      }
    }
  )
  const canvas = { getContext: () => ctx }
  wx.createSelectorQuery = () => ({
    in() {
      return this
    },
    select() {
      return this
    },
    fields() {
      return this
    },
    exec(cb) {
      cb([{ node: canvas, width: 312, height: 174, left: 0 }])
    }
  })
  tr.refresh()
  await Promise.resolve()
  assert.equal(tr.data.canvasReady, true)
  tr.refresh(true)
  assert.equal(tr.data.canvasReady, true)
  await Promise.resolve()
  assert.equal(canvas.width, 624)
  assert.ok(rendered.some((r) => r[0] === 'arc'))
  tr.pointTap({ changedTouches: [{ clientX: 40 }] })
  assert.equal(tr.data.point, tr.data.points[0].id)
  tr.editPoint(tap({ id: tr.data.point }))
  const logger = h.logger(tr)
  assert.equal(logger.data.editing, true)
  assert.equal(logger.data.d.type, 'growth')
})

test('daily lanes clip across midnight, weekly measures drill into the correct home day and filter', (t) => {
  const h = runtime(t),
    s = personal(h),
    tr = h.show('trends'),
    date = h.util('date'),
    rec = h.util('records')
  const day = date.dateKey(),
    prev = date.shift(day, -1)
  s.saveRecord({
    ...rec.draft(s.baby(), 'sleep', prev),
    startDay: prev,
    startTime: '23:00',
    endDay: day,
    endTime: '02:00'
  })
  s.saveRecord({ ...rec.draft(s.baby(), 'bottle', prev), milk: '瓶喂母乳', ml: 150 })
  tr.refresh()
  assert.equal(tr.data.lanes[2].blocks[0].left, 0)
  assert.equal(tr.data.stats.sleep, 2)
  tr.selectView(tap({ index: 1 }))
  assert.equal(tr.data.week.rows.length, 7)
  assert.equal(tr.data.week.rows[5].value, 150)
  tr.selectMetric(tap({ field: 'barMetric', value: '睡眠时长' }))
  assert.equal(tr.data.week.rows[5].value, 1)
  tr.selectMetric(tap({ field: 'barIndex', value: 5 }))
  tr.toHome(tap({ filter: 3, day: tr.data.bar.day }))
  assert.equal(h.current().data.day, prev)
  assert.equal(h.current().data.filter, 3)
})

test('vaccine checklist dates, linked doses, reversing completion, editing and copying a visit card', (t) => {
  const h = runtime(t),
    s = personal(h),
    tr = h.show('trends'),
    date = h.util('date')
  const day = date.dateKey(),
    prev = date.shift(day, -1)
  tr.selectView(tap({ index: 3 }))
  assert.equal(tr.data.doses.length, 14)
  const id = '乙肝-1'
  tr.vaccineTap(tap({ id }))
  assert.equal(tr.data.doses[0].date, day)
  tr.vaccineDate(change(prev, { id }))
  assert.equal(tr.data.doses[0].date, prev)
  tr.vaccineTap(tap({ id }))
  assert.equal(tr.data.completed, 0)
  tr.openLog('health')
  const f = h.logger(tr)
  f.dose(change(1))
  f.choose(choice('reaction', '红肿', true))
  assert.deepEqual(f.data.d.reaction, ['红肿'])
  f.save()
  assert.equal(tr.data.doses[0].done, true)
  assert.equal(tr.data.doses[0].date, day)
  tr.vaccineDate(change(prev, { id }))
  assert.equal(date.dateKey(s.baby().records[0].at), prev)
  tr.vaccineTap(tap({ id }))
  assert.equal(tr.data.doses[0].done, false)
  assert.equal(tr.data.other.length, 1)
  tr.openLog('growth', { weight: 4.5, length: 54, head: 36 })
  h.logger(tr).save()
  tr.visit()
  const lines = renderer(h).render(tr).filter((n) => n.props.class === 'visit-line')
  assert.deepEqual(lines.filter((n) => n.tag === 'text' && n.props['user-select']).map((n) => n.text), tr.data.visitLines)
  tr.copyCard()
  assert.match(h.calls.clipboard.at(-1), /宝宝/)
  assert.match(h.calls.clipboard.at(-1), /头围 36 cm/)
  assert.equal(h.calls.toast.at(-1), '问诊摘要已复制')
})

test('six meals, food presets, custom input, status, nutrition totals, durable photos and hydration', async (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('meals'),
    r = renderer(h)
  assert.equal(p.data.meals.length, 6)
  assert.deepEqual(
    p.data.macros.map((m) => m.total),
    [0, 0, 0, 0]
  )
  p.preference(tap({ field: 'delivery', value: '剖宫产' }))
  p.preference(tap({ field: 'stage', value: 1 }))
  assert.match(p.data.advice[0], /山药面/)
  p.waterTap(tap({ by: -200 }))
  assert.equal(p.data.water, 0)
  p.waterTap(tap({ by: 200 }))
  assert.equal(p.data.water, 200)
  p.waterEdit()
  p.waterSet(change(650))
  p.waterSave()
  assert.equal(p.data.water, 650)
  r.find(p, (n) => n.props.class === 'meal-add' && n.dataset.index === 0).fire()
  const tile = (name) => r.find(p, (n) => n.events.tap && n.dataset.name === name && n.props.class.includes('food-tile'))
  tile('纯牛奶').fire()
  tile('西兰花').fire()
  r.find(p, (n) => n.tag === 'choice-group' && n.props.label === '妈妈状态').component.choose(tap({ v: '情绪好' }))
  r.find(p, (n) => n.tag === 'input' && n.events.input).fire('input', { value: '自家炖菜' })
  r.find(p, (n) => n.props.class === 'quick-add').fire()
  await p.mealPhoto()
  p.saveMeal()
  assert.deepEqual(
    p.data.macros.map((m) => m.total),
    [9.6, 1.1, 267, 2.6]
  )
  assert.deepEqual(p.data.meals[0].status, ['情绪好'])
  assert.ok(p.data.meals[0].foods.includes('自家炖菜'))
  const photo = p.data.meals[0].photo
  assert.ok(h.files.has(photo))
  p.peek(tap({ index: 0 }))
  assert.equal(p.data.sheet, 'mealPhoto')
  p.mealEdit(tap({ index: 0 }))
  tile('纯牛奶').fire()
  p.removePhoto()
  p.saveMeal()
  assert.equal(h.files.has(photo), false)
  assert.equal(p.data.macros[0].total, 3)
  p.macroTap(tap({ index: 0 }))
  assert.equal(p.data.macro.entries[0].label, '早餐 · 西兰花')
  assert.equal(s.baby().delivery, '剖宫产')
})

test('maternal food and baby symptoms correlate only in chronological order within 48 h, including across dates', (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('meals'),
    rec = h.util('records'),
    n = h.util('nutrition')
  const d = '2026-06-12',
    end = '2026-06-14'
  p.dateChange(change(d))
  p.mealEdit(tap({ index: 2 }))
  p.mealTime(change('12:00'))
  p.toggleFood(tap({ name: '虾仁蒸蛋' }))
  p.saveMeal()
  const symptom = (type, day, time) =>
    s.saveRecord({
      ...rec.draft(s.baby(), type, day),
      day,
      time,
      texture: ['粘液血丝'],
      sub: '量体温',
      eczema: true
    })
  symptom('poop', d, '11:59')
  symptom('poop', end, '12:01')
  assert.equal(n.associations(s.baby(), d).length, 0)
  symptom('poop', end, '12:00')
  symptom('health', end, '11:00')
  p.dateChange(change(end))
  assert.equal(p.data.matches.length, 2)
  assert.deepEqual(p.data.matches.map((m) => m.symptom).sort(), ['湿疹', '粘液血丝便'].sort())
  p.allergyTap()
  assert.equal(p.data.sheet, 'allergy')
  p.closeSheet()
  p.dateChange(change(d))
  p.mealEdit(tap({ index: 2 }))
  p.toggleFood(tap({ name: '虾仁蒸蛋' }))
  p.saveMeal()
  assert.equal(p.data.matches.length, 0)
})

test('Trends and Meals use a compact single-line page-toolbar without redundant h1 titles while keeping date stepper and AI entries interactive', (t) => {
  const h = runtime(t),
    date = h.util('date'),
    today = date.dateKey(),
    past = date.shift(today, -1)
  personal(h, '禾禾', { birth: date.shift(today, -10) })
  const r = renderer(h)

  for (const [name, label, scene] of [['trends', '芽芽解读', 'growth'], ['meals', 'AI识餐', 'meals']]) {
    const page = h.show(name)
    for (const large of [false, true]) {
      page.setMode({ detail: { large } })
      const nodes = r.render(page)
      assert.equal(nodes.some((n) => /\b(?:h1|page-title|dated-title)\b/.test(n.props.class || '')), false)
      assert.equal(nodes.some((n) => n.tag === 'text' && ['趋势儿保', '月子餐'].includes(n.text)), false)
      assert.ok(nodes.some((n) => n.props.class === 'page-toolbar'))
      assert.ok(nodes.some((n) => n.props.class === 'date-stepper'))
      const agentBtn = nodes.find((n) => n.props.class === 'tool agent-entry')
      assert.equal(agentBtn.text, label)
      assert.equal(agentBtn.dataset.scene, scene)
    }

    // Step day backward, open calendar sheet, return to today, and open scene-specific AI assistant
    r.find(page, (n) => n.props.class === 'tool day-step' && Number(n.dataset.by) === -1).fire()
    assert.equal(page.data.day, past)
    r.find(page, (n) => n.props.class?.includes('open-calendar')).fire()
    assert.equal(page.data.sheet, 'calendar')
    page.closeSheet()
    r.find(page, (n) => n.props.class === 'tool day-today').fire()
    assert.equal(page.data.day, today)

    r.find(page, (n) => n.props.class === 'tool agent-entry').fire()
    assert.equal(h.current().route, 'pages/agent/index')
    assert.equal(h.current().data.scene, scene)
    wx.navigateBack()
    assert.equal(h.current(), page)
  }
})

test('Trends 24h distribution renders dashed forecast markers, legend and summary panel on today across Standard and Elder modes and hides them on past dates', (t) => {
  const h = runtime(t, { now: new Date(2026, 5, 15, 10, 30).getTime() }),
    date = h.util('date'),
    rec = h.util('records'),
    today = date.dateKey(),
    past = date.shift(today, -1),
    s = personal(h, '果果', { birth: date.shift(today, -60) }),
    r = renderer(h)

  for (let offset = -4; offset <= -1; offset++) {
    const d = date.shift(today, offset)
    for (const time of ['00:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00']) {
      s.saveRecord({ ...rec.draft(s.baby(), 'bottle', d), day: d, time, milk: '配方奶', ml: 120 })
    }
    s.saveRecord({ ...rec.draft(s.baby(), 'poop', d), day: d, time: '09:20' })
    s.saveRecord({ ...rec.draft(s.baby(), 'poop', d), day: d, time: '15:25' })
  }
  for (const time of ['00:00', '06:00', '09:00']) {
    s.saveRecord({ ...rec.draft(s.baby(), 'bottle', today), day: today, time, milk: '配方奶', ml: 120 })
  }
  s.saveRecord({ ...rec.draft(s.baby(), 'poop', today), day: today, time: '09:25' })

  const tr = h.show('trends')
  assert.equal(tr.data.viewIndex, 0)
  assert.equal(tr.data.forecast.isToday, true)
  assert.ok(tr.data.lanes[0].forecastBlocks.length > 0)
  assert.ok(tr.data.lanes[1].forecastBlocks.length > 0)
  assert.deepEqual(tr.data.lanes[2].forecastBlocks, [])
  assert.deepEqual(tr.data.lanes[3].forecastBlocks, [])

  for (const b of [...tr.data.lanes[0].forecastBlocks, ...tr.data.lanes[1].forecastBlocks]) {
    assert.ok(b.left >= 0 && b.width > 0 && b.left + b.width <= 100.1)
  }

  for (const large of [false, true]) {
    tr.setMode({ detail: { large } })
    const nodes = r.render(tr)
    const texts = nodes.map((n) => n.text).filter(Boolean).join(' | ')
    assert.equal(nodes.find((n) => n.props.class?.startsWith('screen')).props.class.includes('elder'), large)
    assert.ok(nodes.some((n) => n.text === '实色 已记录 · 虚框 智能预测'))
    const predNodes = nodes.filter((n) => n.props.class === 'block24-forecast')
    assert.equal(
      predNodes.length,
      tr.data.lanes[0].forecastBlocks.length + tr.data.lanes[1].forecastBlocks.length
    )
    assert.ok(nodes.some((n) => n.props.id === 'trends-forecast-panel'))
    assert.match(texts, /智能节律与奶量预测/)
    assert.match(texts, /下次 12:00/)
    assert.match(texts, /预计单次 120 ml/)
    assert.match(texts, /常在喂奶后 15–45 分钟内排便/)
  }

  // Historical dates suppress forecast markers, legend, and summary panel
  tr.dateChange(change(past))
  assert.equal(tr.data.forecast.isToday, false)
  assert.ok(tr.data.lanes.every((lane) => lane.forecastBlocks.length === 0))
  const pastNodes = r.render(tr)
  assert.equal(pastNodes.some((n) => n.props.class === 'block24-forecast'), false)
  assert.equal(pastNodes.some((n) => n.text === '实色 已记录 · 虚框 智能预测'), false)
  assert.equal(pastNodes.some((n) => n.props.id === 'trends-forecast-panel'), false)
})

test('Trends 24h distribution and 7-day bar chart track expressed milk ml and duration separately from bottle intake', (t) => {
  const h = runtime(t), s = personal(h), date = h.util('date'), trends = h.util('trends'), r = renderer(h)
  const day = date.dateKey(), prev = date.shift(day, -1)
  s.saveRecord({ type: 'bottle', milk: '瓶喂母乳', ml: 110, day, time: '08:00' })
  s.saveRecord({ type: 'breast', way: '亲喂', side: '左侧', minutes: 12, day, time: '10:30' })
  s.saveRecord({ type: 'breast', way: '吸奶器', side: '双侧', pumpedMl: 130, minutes: 15, day, time: '13:15' })
  s.saveRecord({ type: 'breast', way: '吸奶器', side: '右侧', pumpedMl: 70, minutes: 10, day: prev, time: '09:00' })

  const tr = h.show('trends')
  assert.equal(tr.data.lanes.length, 5)
  assert.deepEqual(tr.data.lanes.map((l) => l.label), ['喝奶', '便尿', '睡眠', '护理', '吸奶'])
  assert.equal(tr.data.lanes[0].blocks.length, 2)
  assert.equal(tr.data.lanes[4].blocks.length, 1)
  assert.equal(tr.data.lanes[4].color, 'var(--plot-teal)')
  assert.equal(tr.data.lanes[4].blocks[0].label, '13:15 吸奶 130 ml · 15 分钟')

  for (const large of [false, true]) {
    tr.setMode({ detail: { large } })
    const summaryText = r.render(tr).map((n) => n.text).filter(Boolean).join(' | ')
    assert.match(summaryText, /瓶喂摄入 \| 110 ml/)
    assert.match(summaryText, /亲喂 12 分钟/)
    assert.match(summaryText, /母乳吸出 \| 130 ml \| 15 分钟 · 1 次/)
  }

  // 7-day bar chart keeps 奶量ml strictly bottle intake and exposes 吸奶ml separately
  assert.ok(tr.data.barMetrics.includes('吸奶ml'))
  const bottleWeek = trends.week(s.baby(), day, '奶量ml')
  assert.equal(bottleWeek.rows.at(-1).value, 110)
  assert.equal(bottleWeek.totalMl, 110)
  assert.equal(bottleWeek.totalPumpedMl, 200)
  assert.equal(bottleWeek.totalPumpedDuration, '25 分钟')

  tr.selectView(tap({ index: 1 }))
  let texts = r.render(tr).map((n) => n.text).filter(Boolean).join(' | ')
  assert.match(texts, /近7日瓶喂累计 110 ml · 母乳吸出 200 ml（25 分钟）/)
  assert.match(texts, /瓶喂 110 ml/)
  assert.match(texts, /母乳吸出 130 ml · 15 分钟（1 次）/)

  tr.selectMetric(tap({ field: 'barMetric', value: '吸奶ml' }))
  assert.equal(tr.data.week.rows[5].value, 70)
  assert.equal(tr.data.week.rows[6].value, 130)
  texts = r.render(tr).map((n) => n.text).filter(Boolean).join(' | ')
  assert.match(texts, /近7日母乳吸出 200 ml · 累计 25 分钟（2 次）/)
  assert.match(texts, /吸出 130 ml · 15 分钟/)
  assert.match(texts, /吸奶 1 次 · 瓶喂摄入 110 ml/)
})
