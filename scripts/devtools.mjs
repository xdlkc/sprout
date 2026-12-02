import fs from 'node:fs'
import path from 'node:path'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import automator from 'miniprogram-automator'
import foodCatalog from '../miniprogram/utils/food-catalog.js'
import { findDevToolsCli } from './wechat-project.mjs'
import { prepareConfig } from './prepare-config.mjs'

const projectPath = fs.realpathSync(fileURLToPath(new URL('../', import.meta.url)))
const cliPath = findDevToolsCli()
const autoPort = Number(process.env.WECHAT_DEVTOOLS_AUTO_PORT || 9421)
const help =
  '请安装微信开发者工具稳定版，打开工具并扫码登录。进入「设置 → 安全设置 → 服务端口」并开启，然后重新运行命令。自定义安装路径可用 WECHAT_DEVTOOLS_CLI 指定 cli。'

const automationArgs = (port) => ['auto', '--project', projectPath, '--auto-port', String(port)]
const connectPort = (port) => automator.connect({ wsEndpoint: `ws://127.0.0.1:${port}` })

async function connectMini(port = autoPort, timeout = 45000) {
  try {
    return await connectPort(port)
  } catch {
    execFileSync(cliPath, automationArgs(port), { stdio: 'pipe', timeout })
    return connectPort(port)
  }
}

async function launchPage(mini, path) {
  // DevTools can expose its automation port just before the first WebView is registered.
  for (let attempt = 0; ; attempt++) {
    try {
      const page = await mini.reLaunch(path)
      if (page) return page
      throw Error('WebView is not ready')
    } catch (e) {
      if (attempt >= 15 || !/rawPath|getPageMetaByWebviewId|WebView is not ready/i.test(e.message)) throw e
      await new Promise((resolve) => setTimeout(resolve, 400))
    }
  }
}
async function evalPage(mini, method, ...args) {
  return mini.evaluate(
    (m, a) => {
      const pages = getCurrentPages()
      const cur = pages[pages.length - 1]
      if (!cur || typeof cur[m] !== 'function') throw Error('页面方法不存在: ' + m)
      return cur[m](...a)
    },
    method,
    args
  )
}

async function visible(scope, selector, ready = () => true) {
  const end = Date.now() + 8000
  do {
    const node = await scope.$(selector)
    if (node && await ready(node)) return node
    await delay(60)
  } while (Date.now() < end)
  throw Error((scope.path || scope.tagName) + ' 未显示 ' + selector)
}
async function choose(page, selector, label) {
  const group = await visible(page, selector)
  for (const button of await group.$$('button')) {
    if ((await button.text()).trim() === label) {
      // Dispatch the native tap even for chips below the scrollable drawer's fold.
      await button.trigger('tap')
      await page.waitFor(80)
      return
    }
  }
  throw Error('未找到选项 ' + label)
}
async function dismissSheet(mini, page) {
  await evalPage(mini, 'closeSheet')
  await page.waitFor(200)
  assert.equal(await page.data('sheet'), '')
}

async function layout(mini, page, privacyVisible = false) {
  // The first selector on each route is its required, visible header.
  const subpages = {
    'pages/nursing/index': [
      '.nursing-header', '.nursing-header text', '.nursing-clock', '.nursing-stats text', '.nursing button',
      '.nursing >>> .segment', '.nursing >>> .reading', '.nursing >>> .square',
      '.nursing >>> .icon-btn', '.nursing-form .field', '.volume-presets', '.pump-total'
    ],
    'pages/agent/index': [
      '.assistant-head', '.assistant-title', '.context-capsule', '.identity', '.summary text', '.head-actions',
      '.conversation', '.scenario', '.starter', '.composer', '.question', '.composer button', '.rich-body',
      '.message-text', '.journal-card', '.follow-scroll', '.history-row', '.save-card', '.batch',
      '.composer-toolbar', '.model-option', '.model-label', '.model-tag', '.model-desc', '.reasoning-card', '.reasoning-text'
    ],
    'pages/moments/index': [
      '.moments-header', '.moments-header button', '.moments-header .h2', '.moment-summary', '.tag-filters',
      '.moment-card', '.moment-text', '.photo-grid', '.photo-cell', '.card-actions', '.moment-empty',
      '.moment-input', '.picker-grid', '.picked-cell', '.add-photos', '.moment-pickers', '.save-moment'
    ]
  }
  const selectors = [
    ...(subpages[page.path] || ['#baby-header >>> .head',
      '#baby-header >>> .brand', '#baby-header >>> .baby', '#baby-header >>> .mode-pill', '#baby-header >>> button']),
    '.screen', '.page-body', '.page-toolbar', '.panel', '.screen >>> .drawer', '.family-code',
    '.family-actions', '.screen >>> .sheet-body >>> .field', '.screen >>> .sheet-body >>> .footer',
    '.screen >>> .sheet-body >>> .chip-group', '.screen >>> .rec-card'
  ]
  if (['pages/meals/index', 'pages/inventory/index'].includes(page.path))
    selectors.push('.logistics-switch', '.logistics-switch button')
  if (['pages/trends/index', 'pages/meals/index'].includes(page.path))
    selectors.push('.page-toolbar .date-stepper', '.agent-entry')
  if (page.path === 'pages/inventory/index') selectors.push('.page-toolbar .search', '.add-item')
  if (page.path === 'pages/mine/index')
    selectors.push('#mine-family-section', '#mine-babies-section', '#mine-prefs-section',
      '#mine-about-section', '.mine-family-card', '.pref-volumes', '.version-badges')
  if (page.path === 'pages/home/index') selectors.push('.moments-card', '.moments-main', '.moments-write',
    '.moments-strip', '.moments-snippet', '.moments-meta', '.home-moment-thumb', '.screen >>> .moment-thumb')
  if (page.path === 'pages/trends/index') selectors.push('.growth-range', '.plot', '.point-inspector',
    '.point-heading', '.point-value', '.point-delta', '.edit-point', '.point-reference', '.point-steps button')
  if (page.path === 'pages/meals/index' && await page.data('sheet') === 'meal') {
    // Tabs and selected foods scroll horizontally. Measure their viewports and the food grid.
    selectors.push('.meal-tools', '.food-search', '.food-tab-scroll', '.tray-scroll', '.food-results',
      '.food-grid', '.food-tile', '.quick-add', '.footer button')
  } else selectors.push('.screen >>> .sheet-body >>> button')
  if (privacyVisible) {
    for (const part of ['.privacy-card', '.contract', '#agree-privacy-btn', '.secondary'])
      selectors.push('#privacy-prompt >>> ' + part)
  }
  const result = await mini.evaluate(
    (selectors) =>
      new Promise((resolve) => {
        const width = wx.getWindowInfo().windowWidth
        const q = wx.createSelectorQuery()
        selectors.forEach((sel) => q.selectAll(sel).boundingClientRect())
        q.exec((groups) => {
          const overflow = []
          groups.forEach((nodes, i) =>
            (nodes || []).forEach((r) => {
              if (r.width && (r.left < 0 || r.right > width))
                overflow.push([selectors[i], r.left, r.right])
            })
          )
          const counts = groups.map((nodes) => (nodes || []).filter((r) => r.width > 0 && r.height > 0).length)
          resolve({ width, overflow, counts })
        })
      }),
    selectors
  )
  assert.ok(result.counts[0], page.path + ' 页头缺失 ' + selectors[0])
  if (privacyVisible) assert.deepEqual(result.counts.slice(-4), [1, 1, 1, 1], '隐私弹窗或按钮缺失')
  assert.equal(result.width, 390, '请将开发者工具模拟器宽度设为 390px')
  assert.equal(Boolean(await page.$('.screen.elder')), await page.data('large'), page.path + ' 字号模式')
  assert.ok(Number((await page.size()).width) <= result.width, page.path + ' 页面横向溢出')
  assert.deepEqual(result.overflow, [], page.path + ' ' + result.width + 'px 横向溢出')
  return result.width
}

async function modeLeft(page, large) {
  const header = await visible(page, '#baby-header')
  const pill = await visible(header, '.mode-pill')
  if (await page.data('large') !== large) {
    await pill.tap()
    await waitForData(page, 'large', large)
  }
  await page.waitFor(120)
  assert.equal(await page.data('large'), large)
  return Number((await pill.offset()).left)
}

async function currentRoute(mini, route) {
  const until = Date.now() + 8000
  do {
    const page = await mini.currentPage()
    if (page?.path === route && await mini.evaluate(() => {
      const pages = getCurrentPages()
      return pages[pages.length - 1]?.route
    }) === route) return page
    await new Promise((resolve) => setTimeout(resolve, 80))
  } while (Date.now() < until)
  throw Error('未进入 ' + route + '，当前页面栈 ' + await mini.evaluate(() => getCurrentPages().map((p) => p.route).join(' → ')))
}

async function waitForData(page, field, value, whileWaiting) {
  const end = Date.now() + 8000
  do {
    if (await page.data(field) === value) return
    if (whileWaiting) await whileWaiting()
    await page.waitFor(80)
  } while (Date.now() < end)
  assert.equal(await page.data(field), value, page.path + ' ' + field)
}

async function tapPrivate(mini, page, selector, field, value) {
  const prompt = await visible(page, '#privacy-prompt')
  await (await visible(page, selector)).tap()
  await waitForData(page, field, value, async () => {
    const agree = await prompt.$('#agree-privacy-btn')
    if (!agree) return
    const setting = await mini.callWxMethod('getPrivacySetting')
    assert.equal(setting.needAuthorization, true)
    assert.equal(await (await prompt.$('.contract')).text(), setting.privacyContractName || '《安芽记小程序隐私保护指引》')
    assert.equal(await agree.attribute('open-type'), 'agreePrivacyAuthorization')
    assert.equal(await agree.text(), '同意并继续')
    const originalSize = await page.data('large')
    try {
      for (const large of [false, true]) {
        await page.setData({ large })
        await visible(page, '#privacy-prompt', async (host) => await host.data('large') === large)
        await layout(mini, page, true)
      }
    } finally {
      await page.setData({ large: originalSize })
    }
    // Element.tap() alone can omit the open-type event in DevTools.
    await agree.touchstart()
    await agree.touchend()
    await visible(page, '#privacy-prompt', async (host) => !await host.data('visible'))
  })
}

async function clipboardFlow(mini, page) {
  const text = '【京东】https://3.cn/2-abcXYZ 「德国爱他美卓傲1段 800g」'
  // Only the draft and the simulator clipboard receive this fixture.
  await evalPage(mini, 'showSheet', 'buy', '购买链接', { selectedItem: { url: text }, clipboardToast: '' })
  await mini.mockWxMethod('showToast', (options) => {
    const pages = getCurrentPages()
    pages[pages.length - 1].setData({ clipboardToast: options.title })
  })
  try {
    await tapPrivate(mini, page, '.footer .primary', 'clipboardToast', '已复制')
  } finally {
    await mini.restoreWxMethod('showToast')
    await dismissSheet(mini, page)
  }
  await (await visible(page, '.add-item')).tap()
  await waitForData(page, 'sheet', 'item')
  try {
    await tapPrivate(mini, page, '.clipboard-paste', 'itemDraft.platform', '京东')
    assert.equal(await page.data('importText'), text)
    const draft = await page.data('itemDraft')
    assert.equal(draft.brand, '爱他美')
    assert.equal(draft.size, 800)
    assert.equal(draft.name, '德国爱他美卓傲1段 800g')
    await layout(mini, page)
  } finally {
    await dismissSheet(mini, page)
  }
}

async function nursingFlow(mini, home) {
  const tileIndex = (await home.data('tiles')).findIndex((t) => t.type === 'breast')
  const today = await home.data('today')
  async function openNursing() {
    await (await home.$$('.tile-main'))[tileIndex].tap()
    return currentRoute(mini, 'pages/nursing/index')
  }
  async function deleteRow(page, id) {
    await evalPage(mini, 'recordAction', { detail: { id, action: 'delete' } })
    await waitForData(page, 'deleteId', id)
    await (await visible(page, '.danger')).trigger('tap')
    await waitForData(page, 'deleteId', '')
    await page.waitFor(200)
  }
  for (const large of [false, true]) {
    await modeLeft(home, large)
    let page = await openNursing()
    await visible(page, '.nursing-clock')
    assert.equal(await page.data('large'), large)
    assert.equal(await page.data('day'), today)
    assert.deepEqual(await page.data('todayRows'), [])
    await (await page.$$('.side-choice'))[0].tap()
    await waitForData(page, 'timer.side', '左侧')
    await page.waitFor(1200)
    await (await visible(page, '#switch-feed')).tap()
    await waitForData(page, 'todaySummary.count', 1)
    const { timer, todayRows, todaySummary } = await page.data()
    assert.equal(timer.side, '右侧')
    assert.equal(timer.running, true)
    assert.match(timer.total, /^00:0[01]$/)
    assert.equal(todaySummary.count, 1)
    assert.equal(todayRows[0].side, '左侧')
    const list = await visible(page, '#nursing-records')
    assert.match(await (await list.$('.title')).text(), /左侧\s*·\s*\d+ 秒/)
    const elapsed = await mini.evaluate(() => {
      const b = require('utils/store.js').baby()
      const row = b.records[b.records.length - 1]
      return [row.duration, b.timers.breast.started - row.at, b.timers.breast.segments.length]
    })
    assert.ok(elapsed[0] >= 1000)
    assert.deepEqual(elapsed, [elapsed[0], elapsed[0], 0])
    await layout(mini, page)
    await (await visible(page, '#finish-feed')).tap()
    await waitForData(page, 'todaySummary.count', 2)
    assert.ok(!(await page.data('timer')))
    const rows = await page.data('todayRows')
    assert.deepEqual(rows.map((r) => r.side), ['右侧', '左侧'])
    for (const r of rows) await deleteRow(page, r.id)
    assert.deepEqual(await page.data('todayRows'), [])
    await (await page.$$('.nursing-modes button'))[1].tap()
    await visible(page, '.save-feed')
    assert.equal(await page.data('mode'), 'manual')
    await layout(mini, page)

    await choose(page, '#feeding-way', '吸奶器')
    await waitForData(page, 'pumping', true)
    const form = await visible(page, '.nursing-form')
    assert.match(await form.text(), /吸奶侧别\s*双侧/)
    assert.equal(await page.data('draft.side'), '双侧')
    await choose(page, '.volume-presets', '90 ml')
    await waitForData(page, 'draft.pumpedMl', 90)
    await choose(page, '.volume-presets', '120 ml')
    await waitForData(page, 'draft.pumpedMl', 120)
    assert.match(await form.text(), /吸出奶量\s*120\s*ml/)
    await choose(page, '.minute-presets', '不计时(0分)')
    assert.equal(await page.data('draft.minutes'), 0)
    await layout(mini, page)
    await (await visible(page, '.save-feed')).trigger('tap')

    // Saving a manual record pops Nursing. Read Home, then reopen the saved day's summary.
    home = await currentRoute(mini, 'pages/home/index')
    await waitForData(home, 'pumpedMl', 120)
    const bottle = (await home.data('stats')).find((stat) => stat.label === '奶量')
    assert.equal(bottle?.value, 0, '吸出奶量计入了瓶喂')
    page = await openNursing()
    await waitForData(page, 'todaySummary.pumpedMl', 120)
    const pumps = await page.data('todayRows')
    assert.equal(pumps.length, 1)
    assert.equal(pumps[0].way, '吸奶器')
    assert.equal(pumps[0].side, '双侧')
    assert.match(await (await visible(page, '.pump-total')).text(), /120 ml/)
    await deleteRow(page, pumps[0].id)
    assert.deepEqual(await page.data('todayRows'), [])
    await (await page.$('.nursing-back')).tap()
    home = await currentRoute(mini, 'pages/home/index')
    await waitForData(home, 'count', 0)
    assert.equal(await home.data('pumpedMl'), 0)
  }
  return home
}

async function checkPhotoGrid(mini, selector, count, columns) {
  const [boxes, images] = await mini.evaluate((selector) => new Promise((resolve) => {
    const query = wx.createSelectorQuery()
    query.selectAll(selector).boundingClientRect()
    query.selectAll(selector + ' .moment-photo').boundingClientRect()
    query.exec(resolve)
  }), selector)
  assert.equal(boxes.length, count, selector)
  assert.equal(images.length, count, selector + ' image')
  for (const [i, box] of boxes.entries()) {
    assert.ok(box.width > 60 && box.height > 60 && box.left >= 0 && box.right <= 390.5, selector)
    assert.ok(images[i].width > 60 && images[i].height > 60, selector + ' image')
    if (i % columns) {
      assert.ok(Math.abs(box.top - boxes[i - 1].top) < 2, selector + ' 同行')
      assert.ok(box.left >= boxes[i - 1].left + boxes[i - 1].width - 1, selector + ' 列间距')
    }
    if (i >= columns) {
      const above = boxes[i - columns]
      assert.ok(box.top >= above.top + above.height - 1 && Math.abs(box.left - above.left) < 2, selector + ' 换行')
    }
  }
  if (columns === 1) assert.ok(boxes[0].width > boxes[0].height, '单图横幅')
}

async function momentsFlow(mini, home) {
  const photos = [1, 2, 3, 4].map((n) => '/assets/meal-' + n + '.webp')
  for (const large of [false, true]) {
    await modeLeft(home, large)
    await (await visible(home, large ? '.moments-write' : '.moments-main')).tap()
    const page = await currentRoute(mini, 'pages/moments/index')
    await waitForData(page, 'large', large)
    if (!large) {
      await visible(page, '.moment-empty')
      await layout(mini, page)
      await (await visible(page, '.new-moment')).tap()
    }
    await waitForData(page, 'sheet', 'compose')
    const note = '今天第一次翻身，爸爸在旁边拍下了这一刻。'
    await (await visible(page, '.moment-input')).input(note)
    for (const end of [2, 4]) {
      await mini.mockWxMethod('chooseMedia', { tempFiles: photos.slice(end - 2, end).map((tempFilePath) => ({ tempFilePath })) })
      try {
        await tapPrivate(mini, page, '.add-photos', 'picked.length', end)
      } finally {
        await mini.restoreWxMethod('chooseMedia')
      }
    }
    await choose(page, '#moment-tags', '抬头翻身')
    assert.deepEqual(await page.data('draft.tags'), ['抬头翻身'])
    await checkPhotoGrid(mini, '.picked-cell', 4, 3)
    await layout(mini, page)
    await (await visible(page, '.save-moment')).trigger('tap')
    await waitForData(page, 'sheet', '')
    await visible(page, '.moment-card')
    assert.equal(await (await page.$('.moment-text')).text(), note)
    assert.equal(await (await page.$('.milestone')).text(), '抬头翻身')
    assert.equal(await (await page.$('.caregiver')).text(), '测试照护人')
    assert.deepEqual(await page.data('rows[0].photos'), photos)
    await checkPhotoGrid(mini, '.photo-cell', 4, 2)
    await layout(mini, page)

    for (const [count, columns] of [[3, 3], [1, 1]]) {
      await (await visible(page, '.edit-moment')).tap()
      await visible(page, '.remove-photo')
      while (await page.data('picked.length') > count) {
        const size = await page.data('picked.length')
        await (await page.$$('.remove-photo'))[size - 1].trigger('tap')
        await waitForData(page, 'picked.length', size - 1)
      }
      await (await visible(page, '.save-moment')).trigger('tap')
      await waitForData(page, 'photoCount', count)
      await checkPhotoGrid(mini, '.photo-cell', count, columns)
    }
    await (await visible(page, '.delete-moment')).tap()
    await (await visible(page, '.danger')).trigger('tap')
    await waitForData(page, 'momentCount', 0)
    await (await visible(page, '.back')).tap()
    home = await currentRoute(mini, 'pages/home/index')
    assert.equal(await home.data('momentCount'), 0)
  }
  return home
}

async function preserveChatHistory(mini) {
  // Preserve the simulator's local conversations. Only the live greeting reaches Cloud Run.
  await mini.evaluate(() => {
    const { key } = require('utils/agent-sessions.js'), agent = require('utils/agent.js')
    const saved = new Map()
    getApp().keepChatHistory = () => {
      const k = key(agent.journalTarget())
      if (!saved.has(k)) saved.set(k, wx.getStorageSync(k))
    }
    getApp().keepChatHistory()
    getApp().restoreChatHistory = () => {
      for (const [k, v] of saved) {
        if (v) wx.setStorageSync(k, v)
        else wx.removeStorageSync(k)
      }
      delete getApp().keepChatHistory
      delete getApp().restoreChatHistory
    }
  })
}

async function agentFlow(mini, home, large) {
  await (await visible(home, '.agent-entry')).tap()
  let page = await currentRoute(mini, 'pages/agent/index')
  await preserveChatHistory(mini)
  try {
    await waitForData(page, 'large', large)
    await (await visible(page, '.new-chat')).tap()
    await waitForData(page, 'messages.length', 0)
    assert.equal(await (await visible(page, '.assistant-title')).text(), '芽芽智能助手')
    assert.equal(await (await visible(page, '.baby-name')).text(), await page.data('babyName'))
    assert.match(await (await visible(page, '.age')).text(), /天|个月/)
    assert.equal((await page.$$('.summary text')).length, 4)
    await visible(page, '.scenario')
    const cards = await page.$$('.scenario')
    assert.deepEqual(await Promise.all(cards.map(async (c) => (await c.$('.scenario-title')).text())),
      ['拍照识便', '拍餐盘入账', '一句话记手记', '今日喂养睡眠复盘'])
    const boxes = await Promise.all(cards.map((c) => c.offset()))
    assert.ok(boxes[0].left < boxes[1].left && Math.abs(boxes[0].top - boxes[1].top) < 1)
    assert.ok(boxes[2].top > boxes[0].top && Math.abs(boxes[2].left - boxes[0].left) < 1)
    assert.ok(boxes[3].left === boxes[1].left && Math.abs(boxes[2].top - boxes[3].top) < 1)
    await layout(mini, page)
    const photo = '/assets/meal-1.webp'
    await mini.mockWxMethod('chooseMedia', { tempFiles: [{ tempFilePath: photo }] })
    try {
      await tapPrivate(mini, page, '.attach', 'photos[0]', photo)
      await (await visible(page, '.attachment .remove')).tap()
      await waitForData(page, 'photos.length', 0)
    } finally { await mini.restoreWxMethod('chooseMedia') }

    await mini.evaluate(() => {
      const cloud = require('utils/cloud.js'), original = cloud.streamHarness
      getApp().liveDeltas = 0
      cloud.streamHarness = (data, handlers) => original(data, { ...handlers, delta(text) {
        getApp().liveDeltas++
        handlers.delta(text)
      } })
      getApp().restoreLiveChat = () => { cloud.streamHarness = original; delete getApp().restoreLiveChat }
    })
    const greeting = '请用一句简短的中文向我问好。'
    await (await visible(page, '.question')).trigger('input', { value: greeting })
    await waitForData(page, 'draft', greeting)
    await (await visible(page, '.send')).tap()
    await waitForData(page, 'messages[0].text', greeting)
    assert.equal(await page.data('draft'), '')
    await visible(page, '.stop')
    const deadline = Date.now() + 125000
    while (await page.data('sending') && Date.now() < deadline) await page.waitFor(150)
    const live = await page.data('messages[1]')
    assert.equal(live.state, 'done', live.error || '云端尚未完成回复')
    assert.match(live.text, /\S/)
    const deltas = await mini.evaluate(() => getApp().liveDeltas)
    assert.ok(deltas > 0, '真实网关回复应包含 SSE 文本增量')
    await mini.evaluate(() => getApp().restoreLiveChat())
    assert.ok(live.blocks.length && live.followUps.length >= 2)
    const liveId = await page.data('activeId')
    await (await visible(page, '.new-chat')).tap()
    await (await visible(page, '.history-button')).tap()
    await layout(mini, page)
    await (await visible(page, '.history-open')).tap()
    await waitForData(page, 'activeId', liveId)
    await (await visible(page, '.back')).tap()
    home = await currentRoute(mini, 'pages/home/index')
    await (await visible(home, '.agent-entry')).tap()
    page = await currentRoute(mini, 'pages/agent/index')
    await waitForData(page, 'activeId', liveId)
    assert.equal(await page.data('messages[1].text'), live.text)

    // Exercise actual card buttons and journal writes without changing the family's care records.
    const before = await mini.evaluate(() => {
      const family = require('utils/family.js'), store = require('utils/store.js')
      const ws = require('utils/workspace.js'), seed = require('utils/seed.js').initial()
      const cloud = require('utils/cloud.js'), { streamHarness } = cloud, { load, commit } = family
      let fixture = { ...ws.stamp({}, seed), active: seed.active, large: load().large }
      family.load = () => fixture
      family.commit = (previous, next) => {
        fixture = { ...ws.stamp(previous, next), active: next.active, large: next.large }
      }
      getApp().keepChatHistory()
      cloud.streamHarness = (data) => ({ abort() {}, promise: Promise.resolve({ sessionId: data.sessionId,
        message: '**瓶喂和尿布**可以一起记下。', proposedActions: [
          { type: 'bottle', fields: { ml: 60 } }, { type: 'pee', fields: { urine: '清亮' } }] }) })
      getApp().restoreChat = () => {
        Object.assign(family, { load, commit })
        cloud.streamHarness = streamHarness
        delete getApp().restoreChat
      }
      return store.baby().records.length
    })
    try {
      await evalPage(mini, 'refreshTarget')
      await (await visible(page, '.new-chat')).tap()
      await (await visible(page, '.scenario-log')).tap()
      await (await visible(page, '.send')).tap()
      await visible(page, '.batch')
      assert.equal((await page.$$('.journal-card')).length, 2)
      assert.equal(await (await visible(page, '.md .strong')).text(), '瓶喂和尿布')
      await (await visible(page, '.batch')).trigger('tap')
      await waitForData(page, 'messages[1].remaining', 0)
      assert.deepEqual((await page.data('messages[1].actions')).map((a) => a.committed), [true, true])
      for (const card of await page.$$('.journal-card'))
        assert.equal(await (await card.$('.save-card')).text(), '已记入 ✓')
      assert.equal(await mini.evaluate(() => require('utils/store.js').baby().records.length), before + 2)
      await layout(mini, page)
    } finally { await mini.evaluate(() => getApp().restoreChat()) }
  } finally {
    await (await visible(page, '.back')).tap()
    home = await currentRoute(mini, 'pages/home/index')
    await mini.evaluate(() => {
      getApp().restoreLiveChat?.()
      delete getApp().liveDeltas
      getApp().restoreChatHistory()
    })
  }
  return home
}

async function mealPickerFlow(mini, page) {
  await (await visible(page, '.meal-add')).tap()
  await waitForData(page, 'sheet', 'meal')
  const slot = await page.data('slot')
  const original = await page.data('mealDraft.foods')
  try {
    const all = await visible(page, '#tab-all')
    const tabs = await page.$$('.food-tab')
    const ids = await Promise.all(tabs.map((tab) => tab.attribute('id')))
    assert.deepEqual(ids.filter((id) => id !== 'tab-recent'),
      ['tab-all', ...foodCatalog.categories.map(({ id }) => 'tab-' + id)])
    await all.trigger('tap')
    await visible(page, '#tab-all.active')
    const art = await page.$$('.food-tile .food-art')
    const icons = new Set(await Promise.all(art.map((image) => image.attribute('src'))))
    assert.ok([...icons].every((src) => src.startsWith('data:image/svg+xml')), '餐食插画缺失')
    // A family's custom foods can appear alongside the 100 illustrated presets.
    assert.equal(foodCatalog.foods.filter((food) => icons.has(food.icon)).length, 100)
    await layout(mini, page)

    await (await visible(page, '#tab-grains')).trigger('tap')
    await visible(page, '#tab-grains.active')
    assert.deepEqual((await page.data('foodTiles')).map((tile) => tile.name),
      foodCatalog.foods.filter((food) => food.category === 'grains').map((food) => food.name))
    await (await visible(page, '.food-input')).input('xlh')
    await waitForData(page, 'foodQuery', 'xlh')
    const names = (await page.data('foodTiles')).map((tile) => tile.name)
    assert.deepEqual(names.filter((name) => foodCatalog.getFood(name)), ['西兰花'])
    // The scroll-view replaces its children after the input handler has updated foodTiles.
    const grid = await visible(page, '.food-grid', async (view) => {
      const labels = await view.$$('.food-name')
      if (labels.length !== names.length) return false
      const rendered = await Promise.all(labels.map((label) => label.text()))
      return rendered.every((label, i) => label.trim() === names[i])
    })
    const tiles = await grid.$$('.food-tile')
    await tiles[names.indexOf('西兰花')].trigger('tap')
    const expected = original.includes('西兰花') ? original.filter((name) => name !== '西兰花') : [...original, '西兰花']
    await waitForData(page, 'mealDraft.foods.length', expected.length)
    assert.deepEqual(await page.data('mealDraft.foods'), expected)
    await layout(mini, page)
  } finally {
    await dismissSheet(mini, page)
  }
  const saved = await mini.evaluate((day, slot) => {
    const store = require('utils/store.js')
    return store.dayData(store.baby(), day).meals[slot].foods
  }, await page.data('day'), slot)
  assert.deepEqual(saved, original, '关闭餐食草稿后已存食物发生变化')
}

async function inventoryFooter(mini, page) {
  async function measure() {
    return mini.evaluate(() => new Promise((resolve) => {
      const q = wx.createSelectorQuery()
      q.select('.screen >>> .sheet-body').boundingClientRect()
      for (const selector of ['.footer', '.stock-remaining', '.stock-opened', '.more-fields'])
        q.select(selector).boundingClientRect()
      q.exec(([body, footer, remaining, opened, more]) => resolve({ body, footer, remaining, opened, more }))
    }))
  }
  const before = await measure()
  assert.ok(before.body && before.footer && before.more, '登记物品抽屉布局缺失')
  const gapToSheetBodyBottom = before.body.bottom - before.footer.bottom
  assert.ok(Math.abs(gapToSheetBodyBottom) <= 2, '吸底栏底部间隙 ' + gapToSheetBodyBottom + 'px')
  const cdp = mini.CDP()
  const { root } = await cdp.sendCommand('DOM', 'getDocument', { depth: -1, pierce: true })
  // Slotted controls are under the sheet's component boundary in the inspector tree.
  function optionsButton(node) {
    if (node.nodeName === 'button' && node.attributes?.includes('item-options')) return node
    for (const child of [...(node.children || []), ...(node.shadowRoots || [])]) {
      const result = optionsButton(child)
      if (result) return result
    }
  }
  const options = optionsButton(root)
  assert.ok(options, '未找到选填项按钮')
  await cdp.sendCommand('DOM', 'scrollIntoViewIfNeeded', {
    nodeId: options.nodeId, rect: { x: 0, y: before.more.height + before.footer.height, width: 1, height: 1 }
  })
  await page.waitFor(220)
  const after = await measure()
  assert.ok(Math.abs(after.body.bottom - after.footer.bottom) <= 2, '滚到底部后保存栏离开底边')
  for (const field of [after.remaining, after.opened, after.more]) {
    assert.ok(field && field.height > 0 && field.top >= after.body.top - 2 &&
      field.bottom <= after.footer.top + 2, '保存物品遮住底部控件')
  }
  if (before.more.bottom > before.footer.top)
    assert.ok(after.more.top < before.more.top, '登记物品未实际滚动')
}

async function fixtureQuickLogs(mini, home) {
  await evalPage(mini, 'filterTap', { currentTarget: { dataset: { index: 0 } } })

  const beforeMl = (await home.data('stats'))[0].value
  const beforeIds = (await home.data('rows')).map((row) => row.id)
  const bottle = (await home.data('tiles')).findIndex((tile) => tile.type === 'bottle')
  await (await home.$$('.micro'))[bottle].tap()
  await waitForData(home, 'count', beforeIds.length + 1)
  assert.ok((await home.data('stats'))[0].value > beforeMl)
  const added = (await home.data('rows')).find((row) => !beforeIds.includes(row.id))
  await evalPage(mini, 'recordAction', { detail: { action: 'delete', id: added.id } })
  await waitForData(home, 'sheet', 'deleteRecord')
  await (await visible(home, '.danger')).tap()
  await waitForData(home, 'count', beforeIds.length)
  assert.equal((await home.data('stats'))[0].value, beforeMl)

  const meals = await mini.switchTab('/pages/meals/index')
  await visible(meals, '.water-card')
  const water = await meals.data('water')
  const buttons = await meals.$$('.water-card .actions button')
  assert.equal(buttons.length, 2)
  await buttons[1].tap()
  await waitForData(meals, 'water', water + 200)
  await buttons[0].tap()
  await waitForData(meals, 'water', water)
}

async function demoProfileFlow(mini, home) {
  const originalId = await home.data('babyId'), originalDay = await home.data('day')
  const originalFilter = await home.data('filter')
  // Run the real profile forms, store transactions and merge stamps on an in-memory family.
  // A connected family's journals and deletion revisions must never be part of the fixture.
  await mini.evaluate(() => {
    const family = require('utils/family.js'), ws = require('utils/workspace.js')
    const seed = require('utils/seed.js').initial()
    const { load, commit, updateMember } = family
    let fixture = { ...ws.stamp({}, seed), active: seed.active, large: load().large }
    getApp().restoreProfileFixture = () => {
      Object.assign(family, { load, commit, updateMember })
      delete getApp().restoreProfileFixture
    }
    family.load = () => fixture
    family.updateMember = ({ prefs }) => { fixture.large = prefs.large }
    family.commit = (before, next) => {
      fixture = { ...ws.stamp(before, next, '测试照护人'), active: next.active, large: next.large }
    }
  })
  try {
    await evalPage(mini, 'refresh')
    await home.waitFor(180)
    await fixtureQuickLogs(mini, home)
    home = await mini.switchTab('/pages/home/index')
    await (await visible(home, '.demo-start')).trigger('tap')
    const nickname = await visible(home, '#profile-nickname')
    const today = await home.data('today')
    assert.equal(await home.data('profileDraft.clearDemo'), true)
    await nickname.input('晨晨')
    await evalPage(mini, 'profileField', { currentTarget: { dataset: { field: 'birth' } }, detail: { value: today } })
    await evalPage(mini, 'profileField', { detail: { field: 'gest', value: 40 } })
    await evalPage(mini, 'profileSex', { currentTarget: { dataset: { sex: 'boys' } } })
    await choose(home, '#profile-delivery', '剖宫产')
    await (await visible(home, '.footer .primary')).trigger('tap')
    await home.waitFor(240)
    assert.deepEqual([await home.data('sheet'), await home.data('demo'), await home.data('babyName'), await home.data('count')],
      ['', false, '晨晨', 0])
    const state = await mini.evaluate(() => {
      const { babies } = require('utils/store.js').load()
      const [b] = babies
      return [babies.length, b.birth, b.sex, b.gest, b.delivery, b.stage, b.records.length, b.items.length,
        Object.keys(b.timers).length, Object.keys(b.days).length, Object.keys(b.checked).length]
    })
    assert.deepEqual(state, [1, today, 'boys', 40, '剖宫产', 0, 0, 0, 0, 0, 0])
    home = await nursingFlow(mini, home)
    home = await momentsFlow(mini, home)
    await evalPage(mini, 'openProfiles')
    assert.equal((await home.data('profiles')).length, 1)
  } catch (e) {
    console.error('新生儿档案与亲喂流程', e.message)
    throw e
  } finally {
    await mini.evaluate(() => getApp().restoreProfileFixture())
    if ((await mini.currentPage())?.path !== 'pages/home/index') await mini.switchTab('/pages/home/index')
    home = await currentRoute(mini, 'pages/home/index')
    await dismissSheet(mini, home)
    await evalPage(mini, 'refresh')
    await evalPage(mini, 'dateChange', { detail: { value: originalDay } })
    await evalPage(mini, 'filterTap', { currentTarget: { dataset: { index: originalFilter } } })
    assert.equal(await home.data('babyId'), originalId)
    assert.equal(await home.data('day'), originalDay)
  }
  return home
}

async function familyFlow(mini, originalHome) {
  const deadline = Date.now() + 45000
  let initial = await originalHome.data('space')
  while (!(initial?.connected && initial.wechatAuth) && Date.now() < deadline) {
    await originalHome.waitFor(250)
    initial = await originalHome.data('space')
  }
  assert.equal(initial.connected, true, 'CloudBase PG 实时云同步未就绪')
  assert.equal(initial.wechatAuth, true, '微信静默登录未完成')
  assert.equal(await mini.evaluate(() => require('utils/cloud.js').isPg()), true, '当前环境未使用 CloudBase PG')
  const code = initial.familyCode
  assert.match(code, /^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{8}$/)
  const mine = await mini.switchTab('/pages/mine/index')
  await visible(mine, '#mine-family-section .family-code')
  assert.equal((await (await mine.$('#mine-family-section .family-code')).text()).trim(), code)
  assert.equal(await (await visible(mine, '.sync-badge')).text(), '☁️ 微信已登录 · 云同步已连接')
  await layout(mini, mine)
  await (await mine.$('#mine-family-section .join-space')).tap()
  await visible(mine, '.code-input')
  const share = await evalPage(mini, 'onShareAppMessage')
  assert.equal(share.path, '/pages/home/index?familyCode=' + code)
  await dismissSheet(mini, mine)
  const home = await launchPage(mini, share.path)
  try {
    await visible(home, '.code-input')
    assert.equal(await home.data('inviteCode'), code)
    await visible(home, '.badge.ok.member-edit')
    assert.equal(await home.data('sheet'), 'joinFamily')
    assert.equal(await home.$('#member-volumes'), null)
    assert.equal(await home.$('#member-filters'), null)
    await home.waitFor(250)
    await choose(home, '#member-roles', '奶奶')
    assert.equal(await home.data('memberDraft.prefs.large'), true)
    await layout(mini, home)
    const join = await visible(home, '.save-member')
    assert.equal((await join.text()).trim(), '确认加入家庭')
    await join.tap()
    await visible(home, '.family-code')
    const member = (await home.data('space')).member
    assert.equal(member.role, '奶奶')
    assert.deepEqual(member.prefs, { large: true, haptic: true, defaultBottleMl: 120, defaultFilter: '全部' })
    assert.equal(await home.data('large'), true)
    await layout(mini, home)
    await (await home.$('.tool.member-edit')).tap()
    await waitForData(home, 'sheet', 'memberPrefs')
    await choose(home, '#member-volumes', '150 ml')
    await choose(home, '#member-filters', '喝奶')
    await layout(mini, home)
    const save = await visible(home, '.save-member')
    assert.equal((await save.text()).trim(), '保存配置')
    await save.tap()
    await visible(home, '.family-code')
    const prefs = (await home.data('space')).member.prefs
    assert.equal(prefs.defaultBottleMl, 150)
    assert.equal(prefs.defaultFilter, '喝奶')
    assert.equal(await home.data('filter'), 1)
  } finally {
    await evalPage(mini, 'openMemberPrefs')
    await home.setData({ memberDraft: initial.member })
    await evalPage(mini, 'saveMember')
    await dismissSheet(mini, home)
  }
  return home
}

function freePort() {
  return new Promise((resolve, reject) => {
    const socket = createServer()
    socket.once('error', reject)
    socket.listen(0, '127.0.0.1', () => {
      const { port } = socket.address()
      socket.close((err) => err ? reject(err) : resolve(port))
    })
  })
}

function simulatorBuild() {
  const hash = createHash('sha256').update(projectPath)
  function include(relative) {
    const file = path.join(projectPath, relative)
    if (fs.statSync(file).isDirectory()) {
      for (const name of fs.readdirSync(file).sort()) include(path.join(relative, name))
    } else {
      hash.update(relative).update('\0').update(fs.readFileSync(file)).update('\0')
    }
  }
  include('project.config.json')
  if (fs.existsSync(path.join(projectPath, 'project.private.config.json'))) include('project.private.config.json')
  include('miniprogram')
  return hash.digest('hex')
}

async function connectSimulator(build) {
  // The socket may outlive a test or a worktree. Only reuse a runtime that ran these exact inputs.
  const fixed = Boolean(process.env.WECHAT_DEVTOOLS_AUTO_PORT)
  let port = fixed ? autoPort : 20000 + parseInt(build.slice(0, 4), 16) % 20000
  const existing = await connectPort(port).catch(() => null)
  if (existing) {
    const previous = await existing.evaluate(() => getApp()?.simulatorBuild).catch(() => '')
    if (previous === build) return existing
    await existing.disconnect()
    if (fixed) throw Error('指定的自动化端口仍连接旧的项目窗口，请选择空闲端口或取消 WECHAT_DEVTOOLS_AUTO_PORT')
    port = await freePort()
  }
  // The simulator starts accepting connections before the CLI finishes opening the project window.
  let launchError
  const until = Date.now() + 8000
  execFile(cliPath, automationArgs(port), { timeout: 8000 }, (err) => { launchError = err })
  while (Date.now() < until && !launchError) {
    const mini = await connectPort(port).catch(() => null)
    if (mini) return mini
    await delay(50)
  }
  throw launchError || Error('定向检查等待开发者工具自动化端口超时')
}

async function waitForApp(mini, timeout = 4500) {
  const readyBy = Date.now() + timeout
  while (!await mini.evaluate(() => Boolean(getApp() && getCurrentPages().length))) {
    if (Date.now() >= readyBy) throw Error('定向检查等待小程序启动超时')
    await delay(60)
  }
}

async function growthMoments() {
  const started = Date.now(), build = simulatorBuild(), mini = await connectSimulator(build)
  const mode = (large) => mini.evaluate((large) => getApp().growthMomentsMode(large), large)
  try {
    await waitForApp(mini, 6500)
    if ((await mini.currentPage())?.path !== 'pages/home/index')
      await mini.callWxMethod('switchTab', { url: '/pages/home/index' })
    const home = await currentRoute(mini, 'pages/home/index')
    // Exercise the normal record writer against an in-memory family on all three pages.
    await mini.evaluate(() => {
      const family = require('utils/family.js'), store = require('utils/store.js')
      const { dateKey, shift } = require('utils/date.js'), { profile } = require('utils/seed.js')
      const day = dateKey(), baby = profile({ id: store.baby().id, name: '小禾', birth: shift(day, -35) })
      const { load, commit } = family, app = getApp(), home = getCurrentPages().slice(-1)[0]
      const previous = { filter: home.data.filter, day: home.data.day }
      let state = { active: baby.id, babies: [baby], large: false }
      app.restoreGrowthMoments = () => {
        Object.assign(family, { load, commit })
        delete app.growthMomentsMode
        delete app.restoreGrowthMoments
        app.globalData.day = previous.day
        return previous.filter
      }
      family.load = () => state
      family.commit = (_, next) => { state = next }
      app.growthMomentsMode = (large) => {
        state.large = large
        getCurrentPages().slice(-1)[0].refresh()
      }
      store.saveRecord({ type: 'moment', day, time: '10:00', text: '第一次抬头', tags: ['抬头翻身'],
        photos: [1, 2, 3, 4, 5].map((i) => '/assets/meal-' + i + '.webp') })
      store.saveRecord({ type: 'growth', day: shift(day, -3), time: '09:00', weight: 4.1 })
      store.saveRecord({ type: 'growth', day, time: '16:30', weight: 4.3 })
      home.setData({ day, filter: 0 })
      home.refresh()
    })
    for (const large of [false, true]) {
      await mode(large)
      await visible(home, '.home-moment-thumb')
      assert.equal(await home.data('large'), large)
      assert.equal((await home.$$('.hero-tools .d3')).length, 0)
      assert.equal(await (await visible(home, '.moments-more')).text(), '+1')
      await Promise.all([layout(mini, home), checkPhotoGrid(mini, '.moments-card .home-moment-thumb', 4, 4),
        checkPhotoGrid(mini, '#home-timeline >>> .moment-thumb', 5, 3)])
    }
    await mini.callWxMethod('reLaunch', { url: '/pages/moments/index' })
    const album = await currentRoute(mini, 'pages/moments/index')
    for (const large of [false, true]) {
      await mode(large)
      await visible(album, '.photo-cell')
      assert.equal(await album.data('large'), large)
      await Promise.all([layout(mini, album), checkPhotoGrid(mini, '.photo-cell', 5, 3)])
    }
    await mini.callWxMethod('reLaunch', { url: '/pages/trends/index' })
    const trends = await currentRoute(mini, 'pages/trends/index')
    const views = await trends.$$('.views button')
    assert.equal((await views[2].text()).trim(), 'WHO生长曲线')
    await views[2].trigger('tap')
    for (const large of [false, true]) {
      await mode(large)
      await visible(trends, '.growth-ranges button')
      const ranges = await trends.$$('.growth-ranges button')
      assert.deepEqual(await Promise.all(ranges.map(async (r) => (await r.text()).trim())), ['1周', '1月', '3月', '6月', '12月'])
      await ranges[1].trigger('tap')
      await waitForData(trends, 'rangeKey', '1m')
      await ranges[0].trigger('tap')
      await waitForData(trends, 'rangeKey', '7d')
      await waitForData(trends, 'canvasReady', true)
      assert.equal(await trends.data('large'), large)
      const [first, latest] = await trends.data('points')
      assert.equal(await trends.data('selected.id'), latest.id)
      assert.notEqual(first.p50, latest.p50)
      assert.equal(await (await visible(trends, '.point-value')).text(), '4.3 kg')
      await mini.callWxMethod('pageScrollTo', { selector: '.growth-ranges', duration: 0 })
      const canvas = await visible(trends, '#growth-canvas')
      const [rect, viewport] = await mini.evaluate(() => new Promise((resolve) => {
        const query = wx.createSelectorQuery()
        query.select('#growth-canvas').boundingClientRect()
        query.selectViewport().scrollOffset()
        query.exec(resolve)
      }))
      assert.ok(viewport.scrollTop > 0, '曲线页面应已滚动')
      const x = first.x * rect.width / 312, y = first.y * rect.height / 174
      if (large) {
        const finger = { identifier: 0, clientX: rect.left + x, clientY: rect.top + y,
          pageX: rect.left + x + viewport.scrollLeft, pageY: rect.top + y + viewport.scrollTop }
        await canvas.touchstart({ touches: [finger], changedTouches: [finger] })
        await canvas.touchend({ touches: [], changedTouches: [finger] })
      } else await canvas.trigger('tap', { x, y })
      await waitForData(trends, 'selected.id', first.id)
      assert.equal(await (await visible(trends, '.point-inspector .point-value')).text(), '4.1 kg')
      assert.equal(await (await visible(trends, '.point-inspector .point-reference')).text(),
        '同龄参考 P3–P97：' + first.p3 + '–' + first.p97 + ' kg（中位 P50 ' + first.p50 + '）')
      await layout(mini, trends)
    }
    await mini.evaluate((build) => { getApp().simulatorBuild = build }, build)
  } finally {
    try {
      const filter = await mini.evaluate(() => getApp()?.restoreGrowthMoments?.() ?? null)
      if (filter !== null) {
        await mini.callWxMethod('reLaunch', { url: '/pages/home/index' })
        await currentRoute(mini, 'pages/home/index')
        await evalPage(mini, 'filterTap', { currentTarget: { dataset: { index: filter } } })
      }
    } finally { await mini.disconnect() }
  }
  console.log('生长曲线与成长照片定向验证通过 · 390px · 标准与长辈字号 · ' + ((Date.now() - started) / 1000).toFixed(2) + 's')
}

async function agentCheck() {
  const started = Date.now(), build = simulatorBuild(), mini = await connectSimulator(build)
  const labels = ['DeepSeek V4.1 Flash', 'GLM-5.3-Flash', 'GLM-5.4', 'Kimi K3', 'Kimi K3.1 Pro', 'MiniMax M3.1 Flash']
  let page, original, opened = false
  try {
    await waitForApp(mini, 6500)
    page = await mini.currentPage()
    if (page.path !== 'pages/agent/index') {
      await mini.callWxMethod('navigateTo', { url: '/pages/agent/index' })
      opened = true
      page = await currentRoute(mini, 'pages/agent/index')
    }
    original = await mini.evaluate(() => {
      const { large, currentModel, thinking, sheet } = getCurrentPages().slice(-1)[0].data
      const key = 'anxinya.agent.prefs.v1'
      return { data: { large, currentModel, thinking, sheet }, saved: wx.getStorageSync(key), hasPrefs: wx.getStorageInfoSync().keys.includes(key) }
    })
    for (const large of [false, true]) {
      await page.setData({ large, sheet: '' })
      const [title, toggle, pill] = await Promise.all(['.assistant-title', '.thinking-pill', '.model-pill'].map((s) => visible(page, s)))
      const [name, thinking, elder] = await Promise.all([title.text(), page.data('thinking'), page.$('.screen.elder')])
      assert.equal(name, '芽芽智能助手')
      assert.equal(Boolean(elder), large)
      assert.equal(await toggle.text(), thinking ? '深度思考 开' : '深度思考 关')
      await toggle.trigger('tap')
      await waitForData(page, 'thinking', !thinking)
      assert.equal(await toggle.text(), thinking ? '深度思考 关' : '深度思考 开')
      await pill.trigger('tap')
      const sheet = await visible(page, '#model-sheet')
      assert.equal(await (await visible(sheet, '.h2')).text(), '选择模型')
      await visible(page, '.model-option.selected')
      const [rows, names, selected] = await Promise.all([
        page.$$('.model-option'), page.$$('.model-label'), page.$('.model-option.selected .model-label')
      ])
      assert.deepEqual(await Promise.all(names.map((n) => n.text())), labels)
      assert.equal(await selected.text(), await page.data('currentModel.label'))
      await layout(mini, page)
      const pick = large ? 0 : 5
      await rows[pick].trigger('tap')
      await waitForData(page, 'sheet', '')
      assert.equal(await pill.text(), labels[pick] + ' ▾')
    }
    await mini.evaluate((build) => { getApp().simulatorBuild = build }, build)
  } finally {
    try {
      if (original) {
        await mini.evaluate(({ saved, hasPrefs }) => {
          const key = 'anxinya.agent.prefs.v1'
          if (hasPrefs) wx.setStorageSync(key, saved)
          else wx.removeStorageSync(key)
        }, original)
        await page.setData(original.data)
      }
      if (opened) await mini.callWxMethod('navigateBack', { delta: 1 })
    } finally { await mini.disconnect() }
  }
  console.log('助手定向验证通过 · 390px · 标准与长辈字号 · 六种模型与思考开关 · ' + ((Date.now() - started) / 1000).toFixed(2) + 's')
}

async function calendarLayout(mini, day) {
  const result = await mini.evaluate((day) => new Promise((resolve) => {
    const page = getCurrentPages().slice(-1)[0]
    const q = wx.createSelectorQuery()
    const selectors = ['.month-stat', '.weekday', '.calendar-cell', '.day-button', '#day-' + day + ' .activity-dot',
      '.day-summary', '.calendar-footer .primary', '.month-name', '.calendar-today', '.month-arrow',
      '.stat-number', '.agenda-head', '.day-metric', '.metric-value', '.legend-item']
    selectors.forEach((s) => q.selectAll('#journal-calendar >>> ' + s).boundingClientRect())
    q.select('.screen >>> .sheet-body').boundingClientRect()
    q.exec((groups) => {
      const body = groups.pop()
      resolve({ width: wx.getWindowInfo().windowWidth, groups, body, large: page.data.large })
    })
  }), day)
  const { width, groups } = result
  const [stats, weekdays, cells, buttons, dots, agenda, footer, heading, today, arrows] = groups
  assert.equal(width, 390, '请将开发者工具模拟器宽度设为 390px')
  assert.deepEqual([stats.length, weekdays.length, dots.length, agenda.length, footer.length], [4, 7, 4, 1, 1])
  assert.ok(cells.length >= 28 && cells.length <= 42 && cells.length % 7 === 0)
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i], column = i % 7
    assert.ok(Math.abs(cell.left - weekdays[column].left) < 1, '日期与星期列没有对齐')
    assert.ok(Math.abs(cell.top - cells[i - column].top) < 1, '同一周不在同一行')
    if (i >= 7) assert.ok(cell.top >= cells[i - 7].bottom - 1)
  }
  assert.ok(groups.flat().every((r) => r.width > 0 && r.left >= -0.5 && r.right <= width + 0.5), '日历横向溢出')
  assert.ok([...buttons, ...today, ...arrows, ...footer].every((r) => r.width >= 44 && r.height >= 44), '日历触控区域不足 44px')
  assert.ok(dots.every((r) => r.width === 4 && r.height === 4))
  assert.ok(footer[0].top >= result.body.top && footer[0].bottom <= result.body.bottom + 1,
    '查看这一天按钮超出抽屉 ' + JSON.stringify({ footer: footer[0], body: result.body }))
  return { large: result.large, headingHeight: heading[0].height }
}

async function calendar() {
  const started = Date.now(), build = simulatorBuild(), mini = await connectSimulator(build)
  const connected = Date.now()
  const errors = []
  mini.on('exception', (e) => errors.push(e.message || String(e)))
  try {
    await waitForApp(mini)
    let home = await mini.currentPage()
    if (home?.path !== 'pages/home/index') {
      await mini.callWxMethod('switchTab', { url: '/pages/home/index' })
      home = await currentRoute(mini, 'pages/home/index')
    }
    // A read-only, in-memory journal makes dots and month navigation reproducible even for a newborn.
    const { today, day } = await mini.evaluate(() => {
      const store = require('utils/store.js'), { profile } = require('utils/seed.js')
      const { dateKey, epoch, shift } = require('utils/date.js')
      const today = dateKey(), day = shift(today.slice(0, 7) + '-01', -1), at = epoch(day, '09:00')
      const original = store.baby
      const baby = profile({ id: original().id, name: '日历测试', birth: day.slice(0, 7) + '-01',
        records: [
          { type: 'bottle', ml: 90, milk: '瓶喂母乳', flags: [] }, { type: 'pee', weight: '正常' },
          { type: 'sleep', duration: 3600000, end: at + 3600000 }, { type: 'moment', text: '第一次抬头' }
        ].map((r) => ({ ...r, id: r.type, at })),
        days: { [day]: { meals: [{ foods: ['小米粥'] }], water: 200 } }
      })
      const home = getCurrentPages().slice(-1)[0]
      if (typeof home.openCalendar !== 'function') throw Error('模拟器当前编译的首页缺少手记日历')
      getApp().restoreCalendar = () => {
        store.baby = original
        delete getApp().restoreCalendar
        home.closeSheet()
        home.goToday()
      }
      store.baby = () => baby
      home.closeSheet()
      home.goToday()
      return { today, day }
    })

    let standardHeight
    const opener = await visible(home, '.open-calendar')
    for (const large of [false, true]) {
      // Apply the actual page's font-size binding locally, without changing a caregiver's saved preference.
      await home.setData({ large })
      await opener.trigger('tap')
      const picker = await visible(home, '#journal-calendar')
      const [empty, prev] = await Promise.all([
        visible(picker, '.agenda-empty').then((node) => node.text()), visible(picker, '.prev-month')
      ])
      assert.equal(empty, '当日暂无记录')
      await prev.trigger('tap')
      if (large) {
        await visible(picker, '#day-' + day)
        await (await visible(picker, '.next-month')).trigger('tap')
        await visible(picker, '#day-' + today)
        await prev.trigger('tap')
      }
      const cell = await visible(picker, '#day-' + day)
      await cell.trigger('tap')
      await visible(picker, '.day-metric')
      const [month, agenda, geometry, pageDay] = await Promise.all([
        visible(picker, '.month-summary').then((node) => node.text()),
        visible(picker, '.day-summary').then((node) => node.text()),
        calendarLayout(mini, day), home.data('day')
      ])
      assert.match(month, /共\s*6\s*条记录/)
      assert.match(month, /90\s*ml/)
      assert.match(agenda, /6\s*条记录/)
      assert.match(agenda, /饮水\s*200\s*ml/)
      assert.match(agenda, /出生第/)
      assert.equal(pageDay, today)
      assert.equal(geometry.large, large)
      if (large) assert.ok(geometry.headingHeight > standardHeight, '长辈模式字号未放大')
      else standardHeight = geometry.headingHeight

      if (large) await cell.trigger('tap')
      else await (await visible(picker, '.calendar-footer .primary')).trigger('tap')
      await waitForData(home, 'day', day)
      assert.equal(await home.data('sheet'), '')
      await evalPage(mini, 'goToday')
    }
    assert.equal(await home.data('day'), today)
    assert.deepEqual(errors, [])
    await mini.evaluate((build) => { getApp().simulatorBuild = build }, build)
  } finally {
    try { await mini.evaluate(() => getApp()?.restoreCalendar?.()) }
    finally { await mini.disconnect() }
  }
  const seconds = (ms) => (ms / 1000).toFixed(2) + 's'
  console.log('日历定向验证通过 · 390px · 标准与长辈字号 · 连接 ' + seconds(connected - started) + ' · 总计 ' + seconds(Date.now() - started))
}

async function e2e() {
  const mini = await connectMini()
  const errors = []
  const consoleErrors = []
  let originalMode, measured
  mini.on('exception', (e) => errors.push(e.message || String(e)))
  mini.on('console', (msg) => {
    if (msg.type === 'error') consoleErrors.push(JSON.stringify(msg.args))
  })
  try {
    let home = await launchPage(mini, '/pages/home/index')
    await visible(home, '.tile-main')
    await visible(home, '.moments-card')
    await home.waitFor(300)

    home = await familyFlow(mini, home)
    originalMode = await home.data('large')
    home = await demoProfileFlow(mini, home)

    const stdLeft = await modeLeft(home, false)
    home = await agentFlow(mini, home, false)
    const elderLeft = await modeLeft(home, true)
    home = await agentFlow(mini, home, true)
    assert.ok(Math.abs(stdLeft - elderLeft) < 8, '字号切换横向偏移 ' + (elderLeft - stdLeft) + 'px')
    assert.ok(Math.abs(await modeLeft(home, false) - stdLeft) < 8)

    await (await visible(home, '.voice-entry')).tap()
    await waitForData(home, 'sheet', 'quick')
    await dismissSheet(mini, home)

    // The nursing tile is exercised on the isolated newborn above.
    assert.equal((await home.$$('.tile-main')).length, 8)
    for (const [i, tile] of (await home.data('tiles')).entries()) {
      if (tile.type === 'breast') continue
      const tiles = await home.$$('.tile-main')
      await tiles[i].tap()
      await home.waitFor(220)
      assert.equal(await home.data('sheet'), 'log')
      await dismissSheet(mini, home)
    }

    // Trends subviews and pediatric visit summary
    const trends = await mini.switchTab('/pages/trends/index')
    await visible(trends, '.page-toolbar')
    await trends.waitFor(250)
    const viewCount = (await trends.$$('.views button')).length
    assert.equal(viewCount, 4)
    for (let i = 0; i < viewCount; i++) {
      await (await trends.$$('.views button'))[i].tap()
      await trends.waitFor(220)
    }
    await (await trends.$('.visit-btn')).tap()
    await trends.waitFor(220)
    assert.equal(await trends.data('sheet'), 'visit')
    await dismissSheet(mini, trends)

    // Inventory filters, purchase link and item drawer
    const inv = await mini.switchTab('/pages/inventory/index')
    await visible(inv, '.page-toolbar')
    await inv.waitFor(250)
    await clipboardFlow(mini, inv)
    const catBtns = await inv.$$('.categories .pill')
    assert.ok(catBtns.length >= 4)
    await catBtns[1].tap()
    await inv.waitFor(150)
    await catBtns[0].tap()
    await inv.waitFor(150)
    const itemTools = await inv.$$('.item-actions .tool')
    if (itemTools.length >= 3) {
      await itemTools[2].tap() // 购买链接
      await inv.waitFor(200)
      assert.equal(await inv.data('sheet'), 'buy')
      await dismissSheet(mini, inv)
    }

    for (const large of [false, true]) {
      await evalPage(mini, 'setMode', { detail: { large } })
      for (const name of ['home', 'trends', 'meals', 'inventory', 'mine']) {
        const page = await mini.switchTab('/pages/' + name + '/index')
        await visible(page, '.screen')
        await page.waitFor(100)
        assert.equal(await page.data('large'), large)
        measured = await layout(mini, page)
        if (name === 'trends' || name === 'meals') {
          const entry = await visible(page, '.agent-entry'), scene = name === 'trends' ? 'growth' : 'meals'
          assert.equal(await entry.text(), name === 'trends' ? '芽芽解读' : 'AI识餐')
          await preserveChatHistory(mini)
          try {
            await entry.tap()
            const chat = await currentRoute(mini, 'pages/agent/index')
            await waitForData(chat, 'scene', scene)
            await layout(mini, chat)
            // Deliver the back gesture after the page has entered the native navigation stack.
            await chat.waitFor(350)
            await (await visible(chat, '.back')).trigger('tap')
            await currentRoute(mini, page.path)
          } finally { await mini.evaluate(() => getApp().restoreChatHistory()) }
        }
        if (name === 'mine') {
          await visible(page, '#mine-family-section .family-code')
          await visible(page, '.version-tag')
        } else {
          await evalPage(mini, 'openFamily')
          await visible(page, '.family-code')
          await layout(mini, page)
          if (name === 'home') {
            await (await visible(page, '.join-space')).tap()
            await visible(page, '.code-input')
            assert.equal(await page.data('sheet'), 'joinFamily')
            assert.equal((await page.$$('input.field')).length, 2)
            await visible(page, '#member-roles')
            assert.equal(await page.$('#member-volumes'), null)
            assert.equal(await page.$('#member-filters'), null)
            assert.equal(await (await visible(page, '.save-member')).text(), '确认加入家庭')
            await layout(mini, page)
            await evalPage(mini, 'openMemberPrefs')
            await visible(page, '.save-member')
            await layout(mini, page)
          }
          await dismissSheet(mini, page)
        }
        if (name === 'meals') await mealPickerFlow(mini, page)
        if (name === 'inventory') {
          await (await visible(page, '.add-item')).tap()
          await visible(page, '.smart-paste')
          await evalPage(mini, 'jdExample')
          await layout(mini, page)
          await inventoryFooter(mini, page)
          await dismissSheet(mini, page)
        }
      }
    }
  } finally {
    try {
      if (originalMode !== undefined) {
        await mini.switchTab('/pages/home/index')
        const home = await currentRoute(mini, 'pages/home/index')
        await evalPage(mini, 'setMode', { detail: { large: originalMode } })
        await waitForData(home, 'large', originalMode)
      }
    } finally {
      mini.disconnect()
    }
  }
  assert.deepEqual(errors, [], '开发者工具报告了运行异常: ' + errors.join('; '))
  assert.deepEqual(consoleErrors, [], '控制台报错: ' + consoleErrors.join('; '))
  console.log('微信开发者工具 E2E 通过 · ' + measured +
    'px · 两种字号 · 5 页签 · 成长记录与多图相册 · 亲喂与吸奶 · 芽芽智能助手云端回复与手记卡片 · 语音速记 · 百项餐食图鉴 · 新生儿档案 · 家庭邀请与我的设置 · 京东剪贴板 · 底栏与横向布局')
}
try {
  const temporary = ['/tmp', '/private/tmp'].some((dir) => projectPath === dir || projectPath.startsWith(dir + path.sep))
  if (temporary && process.env.ALLOW_TMP_DEVTOOLS !== '1')
    throw Error('临时工作树默认禁止启动微信开发者工具。如需打开模拟器，请显式设置 ALLOW_TMP_DEVTOOLS=1。')
  if (!cliPath) throw Error('未找到微信开发者工具 CLI。')
  prepareConfig(projectPath)
  if (process.argv[2] === 'open')
    execFileSync(cliPath, ['open', '--project', projectPath], { stdio: 'inherit', timeout: 45000 })
  else if (process.argv[2] === 'calendar') await calendar()
  else if (process.argv[2] === 'growth-moments') await growthMoments()
  else if (process.argv[2] === 'agent') await agentCheck()
  else if (process.argv[2] === 'e2e') await e2e()
  else if (process.argv[2] === 'deploy') {
    const envId = (process.argv[3] || process.env.WECHAT_CLOUD_ENV || '').trim()
    if (!envId) throw Error('请提供云开发环境 ID，例如：npm run cloud:deploy -- cloud1-xxx')
    execFileSync(
      cliPath,
      [
        'cloud',
        'functions',
        'deploy',
        '--env',
        envId,
        '--names',
        'anxinya-sync',
        '--remote-npm-install',
        '--project',
        projectPath
      ],
      { stdio: 'inherit', timeout: 120000 }
    )
  } else throw Error('请选择 open、calendar、growth-moments、agent、e2e 或 deploy')
} catch (e) {
  const setup = /CLI|cliPath|http port|service port|登录|扫码|not found|launch wechat|Command failed/i.test(
    e.message
  )
  const failure = ['calendar', 'agent', 'growth-moments'].includes(process.argv[2]) ? '定向验证未通过。' : '开发者工具 E2E 未通过。'
  console.error((e.stack || e.message) + '\n' + (setup ? help : failure))
  process.exitCode = 1
}
