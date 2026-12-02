import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap, change } from './runtime.mjs'
import { service, connectPg } from './cloud-runtime.mjs'
import { renderer } from './templates.mjs'

test('five-slot custom-tab-bar remembers lastLogisticsTab and switches instantly between Meals and Inventory', (t) => {
  const h = runtime(t)
  personal(h, '小芽')
  const view = renderer(h)
  const home = h.show('home')
  const bar = home.getTabBar()

  assert.deepEqual(
    bar.data.tabs.map((item) => [item.page, item.label]),
    [
      ['home', '日常'],
      ['trends', '趋势'],
      ['quick', '快速添加'],
      ['logistics', '后勤'],
      ['mine', '我的']
    ]
  )
  assert.equal(bar.data.selected, 0)

  // Default logistics target before visiting inventory is Meals
  bar.tap(tap({ page: 'logistics' }))
  const meals = h.current()
  assert.equal(meals.route, 'pages/meals/index')
  assert.equal(meals.data.logisticsTab, 'meals')
  assert.equal(meals.getTabBar().data.selected, 3)
  assert.equal(h.app.globalData.lastLogisticsTab, 'meals')

  // Segmented logistics-switch jumps from Meals to Inventory with zero page-stack growth
  view.find(meals, (n) => n.dataset.tab === 'inventory' && n.events.tap).fire()
  const inv = h.current()
  assert.equal(inv.route, 'pages/inventory/index')
  assert.equal(inv.data.logisticsTab, 'inventory')
  assert.equal(inv.getTabBar().data.selected, 3)
  assert.equal(h.app.globalData.lastLogisticsTab, 'inventory')
  assert.equal(getCurrentPages().length, 1)

  // Tapping logistics while already on Inventory is a no-op
  inv.getTabBar().tap(tap({ page: 'logistics' }))
  assert.equal(h.current(), inv)

  // Switching to Mine highlights slot 4, and tapping logistics remembers Inventory
  inv.getTabBar().tap(tap({ page: 'mine' }))
  const mine = h.current()
  assert.equal(mine.route, 'pages/mine/index')
  assert.equal(mine.getTabBar().data.selected, 4)

  mine.getTabBar().tap(tap({ page: 'logistics' }))
  assert.equal(h.current(), inv)
  assert.equal(inv.getTabBar().data.selected, 3)

  // Switching back to Meals via segmented control updates remembered logistics tab
  view.find(inv, (n) => n.dataset.tab === 'meals' && n.events.tap).fire()
  assert.equal(h.current(), meals)
  assert.equal(h.app.globalData.lastLogisticsTab, 'meals')
  meals.getTabBar().tap(tap({ page: 'trends' }))
  assert.equal(h.current().route, 'pages/trends/index')
  assert.equal(h.current().getTabBar().data.selected, 1)
  h.current().getTabBar().tap(tap({ page: 'logistics' }))
  assert.equal(h.current(), meals)

  // Center + quick-entry works directly from Mine and saves to today's journal
  meals.getTabBar().tap(tap({ page: 'mine' }))
  mine.getTabBar().tap(tap({ page: 'quick' }))
  assert.equal(mine.data.sheet, 'quick')
  assert.equal(mine.data.quickPreferToday, true)
  const quick = view.find(mine, (n) => n.tag === 'quick-entry').component
  quick.example(tap({ v: '奶粉120ml' }))
  quick.parse()
  view.find(mine, (n) => n.tag === 'logger-form').component.save()
  assert.equal(mine.data.sheet, '')
  assert.equal(h.util('store').baby().records.length, 1)
})

test('Mine inline preferences persist immediately and sync font size, haptics, bottle volume, filter and Yaya autoSpeak', (t) => {
  const h = runtime(t),
    s = personal(h, '禾禾'),
    f = h.util('family'),
    wb = h.util('agent-workbench'),
    view = renderer(h)
  const mine = h.show('mine')

  // Font size segmented toggle
  view.find(mine, (n) => n.dataset.size === 'large').fire()
  assert.equal(mine.data.large, true)
  assert.equal(s.load().large, true)
  view.find(mine, (n) => n.dataset.size === 'normal').fire()
  assert.equal(mine.data.large, false)

  // Haptic switch, bottle default ml and default timeline filter
  view.find(mine, (n) => n.props.id === 'mine-haptic-switch').fire('change', { value: false })
  assert.equal(mine.data.prefs.haptic, false)
  assert.equal(f.info().member.prefs.haptic, false)

  view.find(mine, (n) => Number(n.dataset.ml) === 150).fire()
  assert.equal(mine.data.prefs.defaultBottleMl, 150)

  view.find(mine, (n) => n.dataset.filter === '便尿').fire()
  assert.equal(mine.data.prefs.defaultFilter, '便尿')

  // Verify Home picks up defaultFilter and defaultBottleMl with silent haptics
  const home = h.show('home')
  assert.equal(home.data.filter, 2)
  const beforeVibrate = h.calls.vibrate.length
  home.quickLog(tap({ type: 'bottle' }))
  assert.equal(h.calls.vibrate.length, beforeVibrate)
  assert.equal(s.baby().records[0].ml, 150)

  // Yaya autoSpeak switch syncs cleanly with agent-workbench and pages/agent/index
  h.show('mine')
  view.find(mine, (n) => n.props.id === 'mine-autospeak-switch').fire('change', { value: true })
  assert.equal(mine.data.autoSpeak, true)
  assert.equal(wb.preferences().autoSpeak, true)

  view.find(mine, (n) => n.props.class?.includes('agent-shortcut')).fire()
  assert.equal(h.current().route, 'pages/agent/index')
  assert.equal(h.current().data.autoSpeak, true)
  wx.navigateBack()
  assert.equal(h.current(), mine)

  // Turning autoSpeak off keeps storage payload clean without autoSpeak: false
  view.find(mine, (n) => n.props.id === 'mine-autospeak-switch').fire('change', { value: false })
  assert.equal(mine.data.autoSpeak, false)
  assert.equal(wb.preferences().autoSpeak, false)
  const rawSaved = h.disk.get('anxinya.agent.prefs.v1')
  assert.equal(Object.hasOwn(rawSaved, 'autoSpeak'), false)
})

test('Mine manages Family Space, baby profiles, version badges and privacy contract inline without redundant sheets', async (t) => {
  let privacyOpened = 0
  const h = runtime(t, {
    setupWx(wx) {
      wx.getAccountInfoSync = () => ({ miniProgram: { appId: 'wx0000000000000001', envVersion: 'trial', version: '' } })
      wx.openPrivacyContract = (opts) => {
        privacyOpened++
        opts?.success?.({})
      }
    }
  })
  const version = h.util('version'),
    f = h.util('family'),
    s = h.util('store'),
    view = renderer(h)

  assert.equal(version.APP_VERSION, '1.5.5')
  assert.deepEqual(version.getVersionInfo(), {
    version: '1.5.5',
    envVersion: 'trial',
    envLabel: '体验版',
    displayVersion: 'v1.5.5'
  })
  assert.deepEqual(version.getVersionInfo({ envVersion: 'develop', version: 'v1.6.0' }), {
    version: '1.6.0',
    envVersion: 'develop',
    envLabel: '开发版',
    displayVersion: 'v1.6.0'
  })
  assert.deepEqual(version.getVersionInfo({ envVersion: 'release', version: '' }), {
    version: '1.5.5',
    envVersion: 'release',
    envLabel: '正式版',
    displayVersion: 'v1.5.5'
  })

  const mine = h.show('mine')
  const initialCode = f.info().familyCode
  assert.equal(mine.data.versionInfo.displayVersion, 'v1.5.5')
  assert.equal(mine.data.versionInfo.envLabel, '体验版')
  assert.equal(mine.data.highlights.length, 4)

  // Copy family code & edit caregiver identity without stacking a family sheet afterward
  view.find(mine, (n) => n.props.class === 'tool copy-code').fire()
  assert.equal(h.calls.clipboard.at(-1), initialCode)

  // Toggle family join-lock switch inline on Mine
  assert.equal(mine.data.space.joinLocked, false)
  await view.find(mine, (n) => n.props.id === 'mine-join-lock-switch').fire('change', { value: true })
  assert.equal(mine.data.space.joinLocked, true)
  assert.equal(f.info().joinLocked, true)
  await view.find(mine, (n) => n.props.id === 'mine-join-lock-switch').fire('change', { value: false })
  assert.equal(mine.data.space.joinLocked, false)
  assert.equal(f.info().joinLocked, false)

  view.find(mine, (n) => n.props.class === 'tool member-edit').fire()
  assert.equal(mine.data.sheet, 'memberPrefs')
  view.find(mine, (n) => n.owner.data.field === 'role' && n.dataset.v === '爸爸').fire()
  view.find(mine, (n) => n.tag === 'input' && n.props.placeholder === '爸爸').fire('input', { value: '大树' })
  await view.find(mine, (n) => n.tag === 'button' && n.text === '保存配置').fire()
  assert.equal(mine.data.sheet, '')
  assert.equal(mine.data.caregiverLabel, '爸爸 · 大树')

  // Add a local member and switch between local members inline
  view.find(mine, (n) => n.props.class === 'tool add-local-member').fire()
  view.find(mine, (n) => n.owner.data.field === 'role' && n.dataset.v === '外婆').fire()
  await view.find(mine, (n) => n.tag === 'button' && n.text === '保存配置').fire()
  assert.equal(mine.data.sheet, '')
  assert.equal(mine.data.caregiverLabel, '外婆')
  assert.equal(mine.data.large, true)
  const dadId = mine.data.space.members.find((m) => m.role === '爸爸').id
  await view.find(mine, (n) => n.dataset.id === dadId && n.events.tap).fire()
  assert.equal(mine.data.caregiverLabel, '爸爸 · 大树')

  // Create a second independent family and switch back inline
  await view.find(mine, (n) => n.props.class === 'tool new-space').fire()
  assert.equal(mine.data.sheet, '')
  assert.notEqual(mine.data.space.familyCode, initialCode)
  await view.find(mine, (n) => n.dataset.code === initialCode).fire()
  assert.equal(mine.data.space.familyCode, initialCode)

  // Baby profile management: switch, add and delete inline without opening the profiles drawer
  const secondDemo = mine.data.babyProfiles[1]
  view.find(mine, (n) => n.props.class === 'baby-select' && n.dataset.id === secondDemo.id).fire()
  assert.equal(mine.data.babyName, secondDemo.name)
  assert.equal(mine.data.sheet, '')

  view.find(mine, (n) => n.props.class === 'tool add-baby').fire()
  assert.equal(mine.data.sheet, 'profile')
  view.find(mine, (n) => n.dataset.field === 'name').fire('input', { value: '安安' })
  mine.saveProfile()
  assert.equal(mine.data.sheet, '')
  assert.equal(mine.data.babyName, '安安')

  if (s.load().babies.length > 1) {
    const removable = mine.data.babyProfiles.find((b) => !b.active && b.canDelete)
    view.find(mine, (n) => n.props.class === 'tool baby-delete' && n.dataset.id === removable.id).fire()
    assert.equal(mine.data.sheet, 'deleteProfile')
    mine.deleteProfile()
    assert.equal(mine.data.sheet, '')
  }

  // Privacy contract viewer and unsupported fallback
  view.find(mine, (n) => n.props.class === 'tool privacy-btn').fire()
  assert.equal(privacyOpened, 1)
  delete wx.openPrivacyContract
  view.find(mine, (n) => n.props.class === 'tool privacy-btn').fire()
  assert.match(h.calls.toast.at(-1), /暂不支持/)
})

test('Mine join-lock switch syncs to cloud and blocks outsider joinFamily until unlocked', async (t) => {
  const api = service()
  const momDevice = runtime(t)
  connectPg(momDevice, api.client('openid-mom-lock'))
  const momFamily = momDevice.util('family')
  await momFamily.sync()
  const code = momFamily.info().familyCode
  const momView = renderer(momDevice)
  const momMine = momDevice.show('mine')

  assert.equal(momMine.data.space.joinLocked, false)
  await momView.find(momMine, (n) => n.props.id === 'mine-join-lock-switch').fire('change', { value: true })
  assert.equal(momMine.data.space.joinLocked, true)
  assert.match(momDevice.calls.toast.at(-1), /已锁定新成员加入/)

  // Outsider device attempts to preview & join locked family
  const outsider = runtime(t, { reboot: true })
  connectPg(outsider, api.client('openid-outsider-lock'))
  const outFamily = outsider.util('family')
  await outFamily.sync()
  const outMine = outsider.show('mine')
  await outMine.openJoin(code)
  assert.equal(outMine.data.preview, null)
  assert.match(outMine.data.previewHint, /成员锁定/)
  await assert.rejects(() => outFamily.joinFamily(code, { role: '月嫂' }), /成员锁定/)

  // Mom unlocks via cloud service -> outsider can now preview and join
  await api.call('openid-mom-lock', 'setJoinLock', { familyCode: code, joinLocked: false })

  await outMine.previewCode()
  assert.equal(outMine.data.preview.familyCode, code)
  await outFamily.joinFamily(code, { role: '月嫂', nickname: '张姐' })
  assert.equal(outFamily.info().familyCode, code)
  assert.equal(outFamily.info().members.length, 2)
})
