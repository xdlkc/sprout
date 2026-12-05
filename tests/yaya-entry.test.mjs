import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal } from './runtime.mjs'
import { renderer } from './templates.mjs'

const cls = (name) => (n) => n.props.class?.split(' ').includes(name)

test('ask hints follow the time of day, surface a fever logged in the last 24 hours and stay gentle for viewers', (t) => {
  const h = runtime(t), { askHint } = h.util('ask-hint')
  const at = (hour) => new Date(2026, 5, 15, hour, 10).getTime()
  assert.equal(askHint({ records: [] }, { now: at(2) }), '宝宝夜醒频繁怎么办？')
  assert.equal(askHint({ records: [] }, { now: at(23) }), '宝宝夜醒频繁怎么办？')
  assert.equal(askHint({ records: [] }, { now: at(8) }), '今天奶量大概要多少？')
  assert.equal(askHint({ records: [] }, { now: at(15) }), '这个月龄白天睡多久合适？')
  assert.equal(askHint({ records: [] }, { now: at(20) }), '睡前怎么哄宝宝更快入睡？')
  assert.equal(askHint({ records: [] }, { now: at(20), viewer: true }), '宝宝最近吃睡怎么样？')
  const temp = (t, hoursAgo) => ({ type: 'health', sub: '量体温', temp: t, at: at(15) - hoursAgo * 3600000 })
  assert.equal(askHint({ records: [temp(37.8, 3), temp(38.4, 30)] }, { now: at(15) }), '体温 37.8℃ 要紧吗？')
  assert.equal(askHint({ records: [temp(37.8, 5), temp(36.8, 1)] }, { now: at(15) }), '这个月龄白天睡多久合适？')
  assert.equal(askHint({ records: [temp(38.4, 30)] }, { now: at(15), viewer: true }), '宝宝最近吃睡怎么样？')
  assert.equal(askHint({ records: [temp(38.1, 2)] }, { now: at(15), viewer: true }), '体温 38.1℃ 要紧吗？')
  assert.equal(askHint(null, { now: at(8) }), '今天奶量大概要多少？')
})

test('Home puts a 问芽芽 pill on the top-right of the today card that opens the assistant with the hint as a draft', (t) => {
  const h = runtime(t), s = personal(h), view = renderer(h), family = h.util('family')
  let home = h.show('home')
  const nodes = view.render(home)
  assert.ok(!nodes.some((n) => n.tag === 'button' && n.text === '芽芽AI'), 'the hidden header button is retired')
  assert.ok(!nodes.some(cls('ask-yaya')), 'the full-width bar is gone')
  assert.ok(!nodes.some(cls('ask-yaya-mic')), 'Home has no microphone button')
  const order = nodes.map((n) => n.props.id || n.props.class || '')
  const card = order.indexOf('home-today-card'), pill = order.findIndex((c) => c.startsWith('ask-yaya-pill'))
  assert.ok(card >= 0 && pill > card && pill < order.findIndex((c) => c.includes('stats')), 'the pill sits in the today card header')
  assert.ok(pill < order.findIndex((c) => c.includes('tiles')))
  assert.equal(view.find(home, cls('ask-yaya-pill')).text, '问芽芽')
  assert.equal(view.find(home, cls('ask-yaya-pill')).dataset.ask, '这个月龄白天睡多久合适？')

  view.find(home, cls('ask-yaya-pill')).fire()
  const agent = h.current()
  assert.equal(agent.route, 'pages/agent/index')
  assert.deepEqual([agent.data.draft, agent.data.focusDraft, agent.data.voiceMode], ['这个月龄白天睡多久合适？', true, false])
  agent.editDraft({ detail: { value: '我自己的问题' } })
  agent.back()

  // A saved draft is never overwritten by the hint.
  view.find(h.current(), cls('ask-yaya-pill')).fire()
  assert.equal(h.current().data.draft, '我自己的问题')
  h.current().back()

  s.saveRecord({ type: 'health', sub: '量体温', temp: 37.9, day: h.util('date').dateKey(), time: '14:00' })
  home = h.current()
  home.refresh()
  assert.equal(view.find(home, cls('ask-yaya-pill')).dataset.ask, '体温 37.9℃ 要紧吗？')

  // Without AI the caregiver still sees the pill, labelled 芽芽待开通, and it leads to the activation card.
  family.setAiEnabled(false, family.code())
  home.refresh()
  const locked = view.find(home, cls('ask-yaya-pill'))
  assert.ok(locked.props.class.includes('locked'))
  assert.equal(locked.text, '芽芽待开通')
  locked.fire()
  const gate = h.current()
  assert.equal(gate.route, 'pages/agent/index')
  assert.deepEqual([gate.data.aiEnabled, gate.data.voiceMode], [false, false])
})

test('viewers get a 问芽芽 pill in the 近况 status card that pre-fills a gentle hint and disappears without AI', (t) => {
  const h = runtime(t), view = renderer(h), family = h.util('family')
  personal(h)
  family.addLocalMember({ role: '奶奶', nickname: '奶奶' })
  let home = h.show('home')
  assert.equal(home.data.isViewer, true)
  const rendered = view.render(home)
  assert.ok(!rendered.some(cls('ask-yaya')))
  assert.ok(!rendered.some(cls('ask-yaya-mic')))
  const pill = view.find(home, cls('ask-yaya-pill'))
  assert.equal(pill.dataset.ask, '宝宝最近吃睡怎么样？')
  pill.fire()
  const agent = h.current()
  assert.equal(agent.route, 'pages/agent/index')
  assert.equal(agent.data.draft, '宝宝最近吃睡怎么样？')
  agent.back()

  family.setAiEnabled(false, family.code())
  home = h.current()
  home.refresh()
  assert.ok(!view.render(home).some(cls('ask-yaya-pill')))
})

test('the center quick-add drawer offers 问芽芽 next to the growth note and closes before opening the assistant', (t) => {
  const h = runtime(t), view = renderer(h)
  personal(h)
  const home = h.show('home')
  home.getTabBar().tap({ currentTarget: { dataset: { page: 'quick' } } })
  assert.equal(home.data.sheet, 'quick')
  const ask = view.find(home, cls('ask-entry'))
  assert.equal(ask.text, '拿不准？问芽芽')
  assert.ok(view.render(home).some(cls('moment-entry')))
  ask.fire()
  assert.equal(home.data.sheet, '')
  assert.equal(h.current().route, 'pages/agent/index')
  assert.equal(h.current().data.draft, '')
})
