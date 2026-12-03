import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap, change } from './runtime.mjs'
import { service, connectPg } from './cloud-runtime.mjs'
import { renderer } from './templates.mjs'

test('fresh launch enters family-code onboarding with zero sample data and hides the tab bar', (t) => {
  const h = runtime(t)
  const store = h.util('store')
  const home = h.show('home')
  const view = renderer(h)

  assert.equal(store.isOnboarding(), true)
  assert.equal(home.data.onboarding, true)
  assert.equal(home.data.demo, false)
  assert.equal(home.getTabBar().data.covered, true)

  const baby = store.baby()
  assert.equal(baby.name, '宝宝')
  assert.equal(baby.onboarding, true)
  assert.deepEqual([baby.records, baby.items, baby.days, baby.checked], [[], [], {}, {}])

  const nodes = view.render(home)
  assert.ok(nodes.some((n) => n.props.id === 'onboarding-screen'))
  assert.ok(nodes.some((n) => n.props.id === 'onboarding-join-card'))
  assert.ok(nodes.some((n) => n.props.id === 'onboarding-create-card'))
  assert.equal(nodes.some((n) => n.props.id === 'baby-header'), false)
  assert.equal(nodes.some((n) => /小芽|小满|示例/.test(n.text || '')), false)
})

test('fresh cloud sync checks bootstrap without creating an orphan family, and auto-adopts a returning user’s family', async (t) => {
  const api = service()
  const h = runtime(t)
  const family = h.util('family')
  const store = h.util('store')
  connectPg(h, api.client('openid-fresh'))

  assert.equal(await family.sync(), true)
  assert.equal(store.isOnboarding(), true)
  assert.equal(family.info().connected, false)
  assert.equal(family.info().syncStatus.state, 'synced')

  // Returning user on a new device already owns a cloud family
  const existing = await api.call('openid-returning', 'createFamily', {
    familyCode: 'ABCD2345',
    snapshot: {
      babies: [{ id: 'baby-real-1', name: '安安', birth: '2026-05-01', gest: 39, sex: 'girls' }]
    },
    member: { role: '妈妈', nickname: '妈妈' }
  })
  const d2 = runtime(t, { reboot: true })
  connectPg(d2, api.client('openid-returning'))
  const f2 = d2.util('family')
  const s2 = d2.util('store')
  const home2 = d2.show('home')

  assert.equal(s2.isOnboarding(), true)
  assert.equal(home2.data.onboarding, true)
  assert.equal(await f2.sync(), true)
  assert.equal(s2.isOnboarding(), false)
  assert.equal(f2.code(), existing.familyCode)
  assert.equal(s2.baby().name, '安安')
  home2.refresh()
  assert.equal(home2.data.onboarding, false)
  assert.equal(home2.getTabBar().data.covered, false)
})

test('onboarding joins an existing family via pasted or typed code, sets elder viewer mode, and drops placeholder space', async (t) => {
  const api = service()
  const creator = await api.call('openid-mom', 'createFamily', {
    familyCode: 'K9M4P2W7',
    snapshot: {
      babies: [{ id: 'baby-k9', name: '乐乐', birth: '2026-05-10', gest: 40, sex: 'boys' }]
    },
    member: { role: '妈妈', nickname: '林林' }
  })

  const h = runtime(t, {
    setupWx(wx) {
      wx.getClipboardData = (o) => o.success({ data: '快来加入安芽记，家庭码是 K9M4P2W7！' })
    }
  })
  connectPg(h, api.client('openid-grandma'))
  const family = h.util('family')
  const store = h.util('store')
  const placeholderCode = family.code()
  const home = h.show('home')
  const view = renderer(h)

  assert.equal(home.data.onboarding, true)
  await view.find(home, (n) => n.props.class?.includes('onboarding-paste-btn')).fire()
  assert.equal(home.data.inviteCode, creator.familyCode)
  assert.equal(home.data.preview.familyCode, creator.familyCode)
  assert.equal(home.data.preview.familyName, '乐乐')

  view.find(home, (n) => n.owner.data.field === 'role' && n.dataset.v === '奶奶').fire()
  assert.equal(home.data.memberDraft.prefs.large, true)
  assert.equal(home.data.memberDraft.prefs.viewMode, 'viewer')

  await view.find(home, (n) => n.props.id === 'onboarding-join-btn').fire()
  assert.equal(store.isOnboarding(), false)
  assert.equal(family.code(), creator.familyCode)
  assert.equal(family.info().families.some((f) => f.familyCode === placeholderCode), false)
  assert.equal(home.data.onboarding, false)
  assert.equal(home.data.isViewer, true)
  assert.equal(home.data.large, true)
  assert.equal(home.getTabBar().data.viewMode, 'viewer')
  assert.equal(home.getTabBar().data.covered, false)
})

test('deep link invite prefills onboarding family code, while new-family creation registers only after saving', async (t) => {
  const api = service()
  await api.call('openid-dad', 'createFamily', {
    familyCode: 'H7N3Q5R8',
    snapshot: {
      babies: [{ id: 'baby-h7', name: '果果', birth: '2026-06-01', gest: 39, sex: 'girls' }]
    },
    member: { role: '爸爸', nickname: '爸爸' }
  })

  const h = runtime(t)
  connectPg(h, api.client('openid-invited'))
  const home = h.show('home')
  const view = renderer(h)
  home.onLoad({ familyCode: 'h7n3q5r8' })
  home.onShow()
  await new Promise(setImmediate)
  assert.equal(home.data.sheet, '')
  assert.equal(home.data.inviteCode, 'H7N3Q5R8')
  assert.equal(home.data.preview?.familyCode, 'H7N3Q5R8')

  // Large font toggle works directly on onboarding screen
  const modePill = view.find(home, (n) => n.props.class?.includes('onboarding-mode-pill'))
  modePill.fire()
  assert.equal(home.data.large, true)

  // Choosing "我是新家庭，录入我的宝宝" clears onboarding and enables cloud family creation
  const client = api.client('openid-new-mom')
  const hNew = runtime(t, { reboot: true })
  connectPg(hNew, client)
  const homeNew = hNew.show('home')
  const storeNew = hNew.util('store')
  const familyNew = hNew.util('family')
  const viewNew = renderer(hNew)

  viewNew.find(homeNew, (n) => n.props.id === 'onboarding-create-btn').fire()
  assert.equal(homeNew.data.sheet, 'profile')
  assert.equal(homeNew.data.profileDraft.name, '')
  assert.equal(homeNew.data.canDeleteProfile, false)

  homeNew.profileField(change('团团', { field: 'name' }))
  homeNew.saveProfile()
  assert.equal(storeNew.isOnboarding(), false)
  assert.equal(homeNew.data.onboarding, false)
  assert.equal(homeNew.data.sheet, '')
  assert.equal(homeNew.getTabBar().data.covered, false)

  assert.equal(await familyNew.sync(), true)
  assert.equal(familyNew.info().connected, true)
  const remote = await api.call('openid-new-mom', 'bootstrap')
  assert.equal(remote.snapshot.babies[0].name, '团团')
})
