import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, tap, change } from './runtime.mjs'
import { service, connectPg } from './cloud-runtime.mjs'
import { renderer } from './templates.mjs'

test('fresh launch offers both stages and invitations before asking for any information', (t) => {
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
  assert.ok(nodes.some((n) => n.props.id === 'onboarding-pregnancy-btn'))
  assert.ok(nodes.some((n) => n.props.id === 'onboarding-create-btn'))
  assert.equal(nodes.some((n) => n.tag === 'input' || n.props.id === 'onboarding-roles'), false)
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
  view.find(home, (n) => n.props.id === 'onboarding-join-card').fire()
  assert.ok(home.data.joining)
  assert.equal(view.render(home).some((n) => n.props.id === 'onboarding-roles'), false)
  await view.find(home, (n) => n.props.class?.includes('onboarding-paste-btn')).fire()
  assert.equal(home.data.inviteCode, creator.familyCode)
  assert.equal(home.data.preview.familyCode, creator.familyCode)
  assert.equal(home.data.preview.familyName, '乐乐')
  assert.equal(home.data.memberDraft.role, '')
  assert.equal(view.find(home, (n) => n.props.id === 'onboarding-join-btn').props.disabled, true)
  await home.submitOnboardingJoin()
  assert.equal(store.isOnboarding(), true)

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
  assert.equal(home.data.joining, true)
  assert.ok(view.render(home).some((n) => n.props.id === 'onboarding-join-btn'))
  assert.equal(home.data.inviteCode, 'H7N3Q5R8')
  assert.equal(home.data.preview?.familyCode, 'H7N3Q5R8')

  // Large font toggle works directly on onboarding screen
  const modePill = view.find(home, (n) => n.props.class?.includes('onboarding-mode-pill'))
  modePill.fire()
  assert.equal(home.data.large, true)

  // A new family is registered only when a parent saves the profile.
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
  homeNew.profileSex(tap({ sex: 'boys' }))
  homeNew.profileField(change(homeNew.data.today, { field: 'birth' }))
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

test('pregnancy starts with a blank date, previews the chosen week and only saves on confirmation', (t) => {
  const h = runtime(t, { now: new Date(2026, 11, 23, 16).getTime() })
  const home = h.show('home'), view = renderer(h)
  const start = () => view.find(home, (n) => n.props.id === 'onboarding-pregnancy-btn').fire()
  const save = () => view.find(home, (n) => n.text === '开始记录孕期')
  start()
  assert.equal(home.data.form.due, '')
  assert.equal(home.data.duePreview, null)
  assert.equal(save().props.disabled, true)
  home.careSave()
  assert.equal(home.data.formError, '请选择预产期')
  view.find(home, (n) => n.props.class?.includes('date-trigger')).fire()
  for (let i = 0; i < 3; i++) view.find(home, (n) => n.props.class?.includes('next-month')).fire()
  view.find(home, (n) => n.props.id === 'day-2027-03-17').fire()
  assert.equal(home.data.duePreview.label, '28 周 0 天')
  assert.equal(home.data.duePreview.daysToDue, 84)
  assert.equal(h.util('store').isOnboarding(), true)
  home.closeSheet()
  start()
  assert.equal(home.data.form.due, '')
  home.careField(change('2027-03-17', { field: 'due' }))
  save().fire()
  const next = h.reboot().show('home')
  assert.equal(next.data.onboarding, false)
  assert.equal(next.data.age.daysToDue, 84)
})

test('checking last period opens the calendar, previews the date and saves only the confirmed estimate', (t) => {
  const h = runtime(t, { now: new Date(2026, 11, 24, 12).getTime() })
  const p = h.show('home'), ui = renderer(h)
  const find = predicate => ui.find(p, predicate)
  const toggle = () => find(n => n.props['aria-role'] === 'checkbox')
  const save = () => find(n => n.text === '开始记录孕期')
  find(n => n.props.id === 'onboarding-pregnancy-btn').fire()
  assert.equal(toggle().props['aria-checked'], false)
  toggle().fire()
  assert.equal(toggle().props['aria-checked'], true)
  assert.equal(save().props.disabled, true)
  assert.equal(find(n => n.props.id === 'day-2026-12-24').props['aria-pressed'], false)
  assert.equal(find(n => n.props.id === 'day-2026-12-25').props.disabled, true)
  find(n => n.props.class?.includes('prev-month')).fire()
  find(n => n.props.id === 'day-2026-11-12').fire()
  assert.equal(find(n => n.text === '2027-08-19').tag, 'text')
  assert.equal(p.data.duePreview.label, '6 周 0 天')
  assert.equal(p.data.duePreview.daysToDue, 238)
  assert.equal(h.util('store').isOnboarding(), true)
  find(n => n.props.class?.includes('date-trigger')).fire()
  find(n => n.props.id === 'day-2026-11-11').fire()
  assert.equal(p.data.form.due, '2027-08-18')
  p.careField(change('小满', { field: 'nickname' }))
  save().fire()
  assert.deepEqual(p.data.form, {})
  assert.equal(p.data.duePreview, null)
  assert.doesNotMatch(JSON.stringify([...h.disk]), /2026-11-1[12]|"lmp"|"byLmp"|"manualDue"/)
  const next = h.reboot().util('care').current().pregnancy
  assert.equal(next.due, '2027-08-18')
  assert.equal(next.name, '小满')
})

test('cycle buttons keep the preview, saved pregnancy, home and calendar in sync', t => {
  const h = runtime(t, { now: new Date(2023, 4, 10, 12).getTime() })
  const p = h.show('home'), ui = renderer(h)
  const find = predicate => ui.find(p, predicate)
  const step = by => find(n => n.props['aria-label'] === (by > 0 ? '月经周期增加一天' : '月经周期减少一天'))
  find(n => n.props.id === 'onboarding-pregnancy-btn').fire()
  assert.equal(ui.render(p).some(n => n.props.class?.includes('due-cycle')), false)
  find(n => n.props['aria-role'] === 'checkbox').fire()
  assert.equal(find(n => n.props.class?.includes('cycle-days')).text, '28 天')
  for (let i = 0; i < 8; i++) step(-1).fire()
  assert.equal(step(-1).props.disabled, true)
  assert.equal(p.data.form.due, '')
  assert.equal(p.data.duePreview, null)
  find(n => n.props.class?.includes('prev-month')).fire()
  find(n => n.props.id === 'day-2023-04-15').fire()
  assert.equal(p.data.form.due, '2024-01-12')
  for (let i = 0; i < 24; i++) step(1).fire()
  assert.equal(step(1).props.disabled, true)
  for (let i = 0; i < 14; i++) step(-1).fire()
  assert.equal(find(n => n.props.class?.includes('cycle-days')).text, '30 天')
  assert.equal(p.data.form.due, '2024-01-22')
  assert.equal(p.data.duePreview.label, '3 周 2 天')
  assert.equal(p.data.duePreview.daysToDue, 257)
  assert.equal(h.util('store').isOnboarding(), true)
  find(n => n.text === '开始记录孕期').fire()
  assert.equal(p.data.age.label, '3 周 2 天')
  assert.doesNotMatch(JSON.stringify([...h.disk]), /2023-04-15|"cycleDays"|"lmp"/)
  const next = h.reboot()
  assert.equal(next.util('care').current().pregnancy.due, '2024-01-22')
  const calendar = next.show('trends')
  assert.equal(calendar.data.ageSelected.label, '3 周 2 天')
  calendar.calendarAction(tap({ date: '2024-01-22' }))
  assert.equal(calendar.data.ageSelected.label, '40 周 0 天')
  assert.equal(calendar.data.cells.find(cell => cell.date === '2024-01-22').tag, '预产')
})

test('a newborn needs a real birth date and sex, can skip the name and reach the food diary', (t) => {
  const h = runtime(t), store = h.util('store'), home = h.show('home'), view = renderer(h)
  const start = () => view.find(home, (n) => n.props.id === 'onboarding-create-btn').fire()
  const save = () => view.find(home, (n) => n.text === '开始记录宝宝成长')
  start()
  assert.equal(home.data.profileDraft.birth, '')
  assert.equal(home.data.profileDraft.sex, '')
  assert.equal(save().props.disabled, true)
  assert.equal(view.render(home).some((n) => n.props.id === 'profile-delivery'), false)
  home.closeSheet()
  assert.ok(store.isOnboarding())
  start()
  view.find(home, (n) => n.props.class?.includes('date-trigger')).fire()
  view.find(home, (n) => n.props.id === 'day-' + home.data.today).fire()
  assert.equal(save().props.disabled, true)
  home.saveProfile()
  assert.ok(store.isOnboarding())
  view.find(home, (n) => n.dataset.sex === 'girls').fire()
  save().fire()
  assert.equal(store.isOnboarding(), false)
  assert.equal(store.baby().name, '宝宝')
  const page = h.reboot().show('meals')
  page.setData({ section: '饮食', logisticsTab: 'meals' })
  page.refresh()
  page.wellOpen(tap({ category: 'food' }))
  page.wellFind()
  page.wellSearchInput(change('米饭'))
  page.wellPortion(tap({ find: 1, index: 0 }))
  page.wellPortionField(tap({ ratio: 0.5 }))
  page.wellApply(tap({}))
  page.wellSave()
  assert.equal(page.data.wellSummary.eaten, '98')
})

test('a mistyped code needs editing, an offline preview can retry and back invalidates pending work', async (t) => {
  let paste, finish, requests = 0
  const h = runtime(t, { setupWx(wx) { wx.getClipboardData = (o) => { paste = o.success } } })
  const home = h.show('home'), view = renderer(h)
  h.util('family').previewFamily = async (code) => {
    requests++
    if (requests === 1) throw Error('网络异常')
    if (requests === 2) return { familyCode: code, familyName: '小满', memberCount: 2 }
    return new Promise((resolve) => { finish = resolve })
  }
  home.showInvite()
  home.codeInput(change('12345678'))
  assert.equal(requests, 0)
  assert.match(home.data.previewHint, /字母和数字/)
  assert.equal(view.render(home).some((n) => n.text.includes('重试')), false)
  home.codeInput(change('a8k3m9x2'))
  await new Promise(setImmediate)
  await view.find(home, (n) => n.text === '网络异常 · 重试').fire()
  assert.equal(home.data.preview.familyCode, 'A8K3M9X2')
  view.find(home, (n) => n.owner.data.field === 'role' && n.dataset.v === '爸爸').fire()
  home.codeInput(change('B8K3M9X2'))
  assert.equal(home.data.memberDraft.role, '')
  assert.equal(home.data.preview, null)
  const copying = home.pasteInviteCode()
  await new Promise(setImmediate)
  view.find(home, (n) => n.props.id === 'welcome-back').fire()
  home.showInvite()
  finish({ familyCode: 'B8K3M9X2', familyName: '小满', memberCount: 2 })
  paste({ data: 'C8K3M9X2' })
  await copying
  await new Promise(setImmediate)
  assert.equal(requests, 3)
  assert.equal(home.data.inviteCode, '')
  assert.equal(home.data.preview, null)
  assert.equal(home.data.memberDraft.role, '')
  assert.ok(h.util('store').isOnboarding())
})
