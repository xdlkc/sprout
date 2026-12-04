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

test('Home puts a 问芽芽 bar under the baby card that opens the assistant with the hint as a draft or in voice mode', (t) => {
  const h = runtime(t), s = personal(h), view = renderer(h)
  let home = h.show('home')
  const nodes = view.render(home)
  assert.ok(!nodes.some((n) => n.tag === 'button' && n.text === '芽芽AI'), 'the hidden header button is retired')
  const order = nodes.map((n) => n.props.class || '')
  assert.ok(order.findIndex((c) => c.includes('hero')) < order.findIndex((c) => c.startsWith('ask-yaya')))
  assert.ok(order.findIndex((c) => c.startsWith('ask-yaya')) < order.findIndex((c) => c.includes('tiles')))
  assert.equal(view.find(home, cls('ask-yaya-title')).text, '问芽芽')
  assert.equal(view.find(home, cls('ask-yaya-hint')).text, '这个月龄白天睡多久合适？')

  view.find(home, cls('ask-yaya-main')).fire()
  let agent = h.current()
  assert.equal(agent.route, 'pages/agent/index')
  assert.deepEqual([agent.data.draft, agent.data.focusDraft, agent.data.voiceMode], ['这个月龄白天睡多久合适？', true, false])
  agent.editDraft({ detail: { value: '我自己的问题' } })
  agent.back()

  // A saved draft is never overwritten by the hint.
  view.find(h.current(), cls('ask-yaya-main')).fire()
  assert.equal(h.current().data.draft, '我自己的问题')
  h.current().back()

  view.find(h.current(), cls('ask-yaya-mic')).fire()
  agent = h.current()
  assert.equal(agent.data.voiceMode, true)
  assert.equal(agent.data.recording, false, 'voice mode waits for the caregiver to press 按住说话')
  agent.back()

  s.saveRecord({ type: 'health', sub: '量体温', temp: 37.9, day: h.util('date').dateKey(), time: '14:00' })
  home = h.current()
  home.refresh()
  assert.equal(view.find(home, cls('ask-yaya-hint')).text, '体温 37.9℃ 要紧吗？')
})

test('viewers get the same bar on 近况 and families without AI see a locked bar that leads to the activation card', (t) => {
  const h = runtime(t), view = renderer(h), family = h.util('family')
  personal(h)
  family.addLocalMember({ role: '奶奶', nickname: '奶奶' })
  let home = h.show('home')
  assert.equal(home.data.isViewer, true)
  assert.equal(view.find(home, cls('ask-yaya-hint')).text, '宝宝最近吃睡怎么样？')
  view.find(home, cls('ask-yaya-mic')).fire()
  assert.equal(h.current().data.voiceMode, true)
  h.current().back()

  family.setAiEnabled(false, family.code())
  home = h.current()
  home.refresh()
  const bar = view.find(home, cls('ask-yaya'))
  assert.ok(bar.props.class.includes('locked'))
  assert.equal(view.find(home, cls('ask-yaya-title')).text, '芽芽 AI 待开通')
  assert.ok(!view.render(home).some(cls('ask-yaya-mic')))
  view.find(home, cls('ask-yaya-main')).fire()
  const agent = h.current()
  assert.equal(agent.route, 'pages/agent/index')
  assert.deepEqual([agent.data.aiEnabled, agent.data.draft, agent.data.voiceMode], [false, '', false])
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
