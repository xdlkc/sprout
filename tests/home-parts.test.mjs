import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap } from './runtime.mjs'
import { renderer } from './templates.mjs'

const cls = (name) => (n) => n.props.class?.split(' ').includes(name)
const row = { id: 'r1', type: 'bottle', time: '08:30', title: '奶粉', value: '120ml', tags: '', photo: '/p.jpg' }

test('read-only record rows render as plain views with no dead taps, caregiver rows stay tappable', (t) => {
  const h = runtime(t), view = renderer(h)
  const events = []
  const viewer = h.component('record-list', { rows: [row], readonly: true }, { action: (e) => events.push(e) })
  const nodes = view.render(viewer)
  for (const name of ['stamp', 'rec-main', 'thumb']) {
    const node = nodes.find(cls(name))
    assert.ok(node, name + ' still rendered')
    assert.equal(node.tag, 'view', name + ' is a non-interactive view')
    assert.equal(Object.keys(node.events || {}).length, 0, name + ' has no tap handler')
  }
  assert.equal(nodes.some((n) => n.tag === 'button' && n.dataset.action), false)

  const caregiver = h.component('record-list', { rows: [row] }, { action: (e) => events.push(e.detail) })
  const own = view.render(caregiver)
  for (const name of ['stamp', 'rec-main', 'thumb']) assert.equal(own.find(cls(name)).tag, 'button')
  own.find(cls('rec-main')).fire()
  assert.deepEqual(events.map((d) => d.action), ['edit'])
})

test('quick-add sheet leads with a prominent 语音速记 and keeps every entry discoverable for Home 更多…', (t) => {
  const h = runtime(t), view = renderer(h)
  personal(h)
  const home = h.show('home')
  for (const open of [() => home.openQuick(), () => home.openVoice(), () => home.openQuick({ preferToday: true })]) {
    open()
    assert.equal(home.data.sheet, 'quick')
    const quick = view.find(home, (n) => n.tag === 'quick-entry').component
    const nodes = view.render(quick)
    const index = (pred) => nodes.findIndex(pred)
    const hero = index(cls('voice-hero'))
    assert.ok(hero >= 0, 'voice hero rendered')
    assert.equal(nodes[hero].tag, 'button')
    assert.ok(nodes.some((n) => cls('voice-hero-title')(n) && n.text === '语音速记'))
    assert.ok(hero < index((n) => n.tag === 'input'), 'voice comes before typing')
    assert.ok(hero < index(cls('tiles')), 'voice comes before the record items')
    assert.equal(nodes.filter(cls('tile-main')).length, 8)
    assert.ok(nodes.some((n) => cls('moment-entry')(n) && n.text.includes('写成长记录')))
    assert.ok(nodes.some((n) => cls('ask-entry')(n) && n.text.includes('拿不准？问芽芽')))
    home.closeSheet()
  }
})

test('voice hero toggles recording and reflects state', async (t) => {
  const h = runtime(t), view = renderer(h)
  personal(h)
  const home = h.show('home')
  home.openVoice()
  const quick = view.find(home, (n) => n.tag === 'quick-entry').component
  await quick.listen()
  assert.equal(quick.data.recording, true, quick.data.status)
  const on = view.render(quick).find(cls('voice-hero'))
  assert.ok(on.props.class.split(' ').includes('on'))
  assert.equal(view.render(quick).find(cls('voice-hero-title')).text, '录音中 · 点此结束')
  quick.pick(tap({ type: 'bottle' }))
})
