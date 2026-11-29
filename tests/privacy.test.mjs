import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runtime } from './runtime.mjs'
import { renderer } from './templates.mjs'

const contractName = '《测试家庭隐私保护指引》'

function privacyRuntime(t, needAuthorization = true, name = contractName) {
  const listeners = [], requests = [], referrers = []
  const h = runtime(t, { setupWx(wx) {
    wx.onNeedPrivacyAuthorization = (listener) => listeners.push(listener)
    wx.getPrivacySetting = ({ success }) => success({ needAuthorization, privacyContractName: name })
    for (const api of ['setClipboardData', 'getClipboardData', 'chooseMedia', 'requirePrivacyAuthorize']) {
      const perform = wx[api]
      wx[api] = (options) => {
        const events = []
        requests.push(events)
        referrers.push(api)
        if (!needAuthorization) return perform(options)
        const denied = () => options.fail({ errMsg: api + ':fail privacy permission is not authorized', errno: 104 })
        if (!listeners.length) return denied()
        listeners[0]((decision) => {
          events.push(decision)
          if (decision.event === 'agree') {
            needAuthorization = false
            perform(options)
          } else if (decision.event === 'disagree') denied()
        }, { referrer: api })
      }
    }
  } })
  return { h, view: renderer(h), listeners, requests, referrers }
}

test('copy waits over the open family sheet for exposure and the native agreement before writing once', (t) => {
  const { h, view, listeners, requests } = privacyRuntime(t)
  const home = h.show('home')
  home.openFamily()
  view.render(home)
  h.util('media').copy('CJCDMV89', '家庭码已复制')
  assert.equal(listeners.length, 1, 'app and media must share one WeChat privacy listener')
  assert.deepEqual(requests, [[{ event: 'exposureAuthorization' }]])
  assert.deepEqual(h.calls.clipboard, [])
  assert.deepEqual(h.calls.toast, [])
  const agree = view.find(home, (n) => n.props.id === 'agree-privacy-btn')
  assert.equal(agree.props['open-type'], 'agreePrivacyAuthorization')
  agree.fire('agreeprivacyauthorization')
  assert.deepEqual(requests[0], [{ event: 'exposureAuthorization' }, { buttonId: 'agree-privacy-btn', event: 'agree' }])
  assert.deepEqual(h.calls.clipboard, ['CJCDMV89'])
  assert.deepEqual(h.calls.toast, ['家庭码已复制'])
  assert.equal(home.data.sheet, 'family')
  assert.ok(!view.render(home).some((n) => n.props.id === 'agree-privacy-btn'))
})

test('declining a family-code tap keeps the sheet open and the very next tap can grant consent', (t) => {
  const { h, view, requests } = privacyRuntime(t)
  const home = h.show('home')
  home.openFamily()
  const copyCode = () => view.find(home, (n) => n.text === '复制家庭码').fire()
  copyCode()
  const openContract = t.mock.fn()
  wx.openPrivacyContract = openContract
  view.find(home, (n) => n.tag === 'button' && n.text === contractName).fire()
  assert.equal(openContract.mock.callCount(), 1)
  assert.deepEqual(requests[0], [{ event: 'exposureAuthorization' }])
  view.find(home, (n) => n.text === '暂不同意').fire()
  assert.deepEqual(requests[0], [{ event: 'exposureAuthorization' }, { event: 'disagree' }])
  assert.deepEqual(h.calls.clipboard, [])
  assert.deepEqual(h.calls.modals, [])
  assert.deepEqual(h.calls.toast, ['请先同意隐私保护指引后再复制'])
  assert.ok(!view.render(home).some((n) => n.text === '暂不同意'))
  copyCode()
  assert.deepEqual(requests[1], [{ event: 'exposureAuthorization' }])
  view.find(home, (n) => n.props.id === 'agree-privacy-btn').fire('agreeprivacyauthorization')
  assert.deepEqual(h.calls.clipboard, [home.data.space.familyCode])
  assert.equal(h.calls.toast.at(-1), '家庭码已复制')
})

test('clipboard errors distinguish privacy refusals from OS failures and preserve the full original text', (t) => {
  const h = runtime(t), media = h.util('media'), modals = []
  wx.showModal = (options) => modals.push(options)
  for (const error of [{ errno: 104 }, { errMsg: 'cancel' }, { errMsg: 'disagree' },
    { errMsg: 'setClipboardData:fail privacy permission is not authorized' }]) {
    wx.setClipboardData = ({ fail }) => fail(error)
    media.copy('家庭码')
    assert.equal(h.calls.toast.at(-1), '请先同意隐私保护指引后再复制')
  }
  assert.deepEqual(modals, [])
  wx.setClipboardData = ({ fail }) => fail({ errno: 112 })
  const summary = '问诊摘要\n第一行\n第二行'
  media.copy(summary)
  assert.deepEqual(modals, [{ title: '请长按下方内容复制', content: summary, showCancel: false, confirmText: '知道了' }])
  assert.equal(h.calls.toast.at(-1), '复制失败，请长按文字复制')
  delete wx.showModal
  wx.setClipboardData = ({ fail }) => fail()
  media.copy('链接')
  assert.equal(h.calls.toast.at(-1), '复制失败，请长按文字复制')
})

test('clipboard writes normalize numbers and empty values to strings', (t) => {
  const h = runtime(t), media = h.util('media')
  for (const data of [0, 1234, null, undefined]) media.copy(data)
  assert.deepEqual(h.calls.clipboard, ['0', '1234', '', ''])
})

test('pending photo and clipboard calls survive page mounting and resume together on the active page', async (t) => {
  const { h, view, requests, referrers } = privacyRuntime(t, true, '')
  const media = h.util('media')
  const firstPhoto = media.choosePhoto()
  media.copy('家庭码')
  assert.deepEqual(referrers, ['chooseMedia', 'setClipboardData'], 'start the picker directly in the gesture')
  assert.deepEqual(requests, [[], []], 'no exposure before the page has rendered')
  const home = h.show('home')
  view.render(home)
  assert.ok(view.find(home, (n) => n.text === '《安芽记小程序隐私保护指引》'))
  wx.navigateTo({ url: '/pages/nursing/index' })
  const top = h.current()
  view.render(top)
  const anotherPhoto = media.choosePhoto()
  assert.deepEqual(requests, Array(3).fill([{ event: 'exposureAuthorization' }]))
  assert.deepEqual(h.calls.photo, [])
  assert.deepEqual(h.calls.clipboard, [])
  view.find(top, (n) => n.props.id === 'agree-privacy-btn').fire('agreeprivacyauthorization')
  assert.deepEqual(await Promise.all([firstPhoto, anotherPhoto]), ['wxfile://tmp/photo-1.jpg', 'wxfile://tmp/photo-2.jpg'])
  assert.deepEqual(h.calls.clipboard, ['家庭码'])
  assert.deepEqual(requests, Array(3).fill([{ event: 'exposureAuthorization' }, { buttonId: 'agree-privacy-btn', event: 'agree' }]))
})

test('an already-authorized picker starts in the tap and copy completes without displaying a prompt', async (t) => {
  const { h, view, requests, referrers } = privacyRuntime(t, false)
  const meals = h.show('meals'), media = h.util('media')
  view.render(meals)
  const photo = media.choosePhoto()
  assert.deepEqual(referrers, ['chooseMedia'])
  media.copy('已授权')
  assert.equal(await photo, 'wxfile://tmp/photo-1.jpg')
  assert.deepEqual(h.calls.clipboard, ['已授权'])
  assert.ok(!view.render(meals).some((n) => n.props.id === 'agree-privacy-btn'))
  assert.deepEqual(requests, [[], []])
})

test('a background page reports exposure only after returning to the foreground and rendering', (t) => {
  const { h, view, requests } = privacyRuntime(t)
  const home = h.show('home'), media = h.util('media')
  const prompt = view.find(home, (n) => n.tag === 'privacy-prompt').component
  prompt.pageLifetime('hide')
  media.copy('pending')
  assert.deepEqual(requests, [[]])
  assert.equal(prompt.data.visible, false)
  const render = prompt.setData.bind(prompt)
  let rendered
  prompt.setData = (data, callback) => { render(data); rendered = callback }
  prompt.pageLifetime('show')
  assert.deepEqual(requests, [[]])
  rendered()
  assert.deepEqual(requests, [[{ event: 'exposureAuthorization' }]])
  view.find(home, (n) => n.text === '暂不同意').fire()
  assert.deepEqual(requests[0].at(-1), { event: 'disagree' })
})

test('standalone recorder permission waits for consent before starting the microphone', async (t) => {
  const { h, view, referrers } = privacyRuntime(t)
  const home = h.show('home')
  home.openVoice()
  const voice = view.find(home, (n) => n.tag === 'quick-entry').component
  const starting = voice.listen()
  assert.deepEqual(referrers, ['requirePrivacyAuthorize'])
  assert.ok(!h.recorder.running)
  view.find(home, (n) => n.props.id === 'agree-privacy-btn').fire('agreeprivacyauthorization')
  await starting
  assert.equal(h.recorder.running, true)
  await voice.listen()
  assert.equal(h.recorder.running, false)
})

test('older clients can complete their native preflight before choosing a photo', async (t) => {
  const h = runtime(t), media = h.util('media')
  let preflight
  wx.requirePrivacyAuthorize = (options) => { preflight = options }
  const photo = media.choosePhoto()
  assert.deepEqual(h.calls.photo, [])
  preflight.success({})
  assert.equal(await photo, 'wxfile://tmp/photo-1.jpg')
})

test('every registered page can present its own large-text guide', (t) => {
  const { h, view } = privacyRuntime(t)
  const app = JSON.parse(readFileSync(new URL('../miniprogram/app.json', import.meta.url), 'utf8'))
  const tabs = app.tabBar.list.map((tab) => tab.pagePath)
  assert.equal(app.usingComponents['privacy-prompt'], '/components/privacy-prompt/index')
  for (const route of app.pages) {
    if (tabs.includes(route)) wx.switchTab({ url: '/' + route })
    else wx.navigateTo({ url: '/' + route })
    const page = h.current()
    page.setData({ large: true })
    const hosts = view.render(page).filter((n) => n.tag === 'privacy-prompt')
    assert.equal(hosts.length, 1, route)
    assert.equal(hosts[0].props.large, true, route)
    h.util('media').copy(route)
    view.find(page, (n) => n.text === '暂不同意').fire()
  }
})
