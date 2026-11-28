import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import automator from 'miniprogram-automator'

const projectPath = fileURLToPath(new URL('../', import.meta.url))
const candidates = [
  process.env.WECHAT_DEVTOOLS_CLI,
  '/Applications/wechatwebdevtools.app/Contents/MacOS/cli',
  path.join(os.homedir(), 'Applications/wechatwebdevtools.app/Contents/MacOS/cli'),
  '/Applications/微信开发者工具.app/Contents/MacOS/cli'
].filter(Boolean)
const cliPath = candidates.find((f) => fs.existsSync(f))
const autoPort = Number(process.env.WECHAT_DEVTOOLS_AUTO_PORT || 9421)
const help =
  '请安装微信开发者工具稳定版，打开工具并扫码登录。进入「设置 → 安全设置 → 服务端口」并开启，然后重新运行命令。自定义安装路径可用 WECHAT_DEVTOOLS_CLI 指定 cli。'

async function connectMini() {
  try {
    return await automator.connect({ wsEndpoint: `ws://127.0.0.1:${autoPort}` })
  } catch (_) {
    execFileSync(cliPath, ['auto', '--project', projectPath, '--auto-port', String(autoPort)], {
      stdio: 'pipe',
      timeout: 45000
    })
    return await automator.connect({ wsEndpoint: `ws://127.0.0.1:${autoPort}` })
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

async function visible(page, selector) {
  const end = Date.now() + 8000
  do {
    const node = await page.$(selector)
    if (node) return node
    await page.waitFor(80)
  } while (Date.now() < end)
  throw Error(page.path + ' 未显示 ' + selector)
}
async function choose(page, groupId, label) {
  const group = await visible(page, groupId)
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

async function layout(mini, page) {
  const result = await mini.evaluate(
    () =>
      new Promise((resolve) => {
        const width = wx.getWindowInfo().windowWidth
        const selectors = [
          '.screen',
          '.screen >>> .head',
          '.screen >>> .family-pill',
          '.screen >>> .modes',
          '.page-body',
          '.page-title',
          '.panel',
          '.screen >>> .drawer',
          '.family-code',
          '.family-actions',
          '.screen >>> .sheet-body >>> .field',
          '.screen >>> .sheet-body >>> .footer',
          '.screen >>> .sheet-body >>> .chip-group',
          '.screen >>> .sheet-body >>> button',
          '.screen >>> .head >>> button',
          '.screen >>> .rec-card'
        ]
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
          resolve({ width, overflow, header: groups[2]?.length })
        })
      })
  )
  assert.ok(result.header, page.path + ' 家庭入口缺失')
  assert.ok(Number((await page.size()).width) <= result.width, page.path + ' 页面横向溢出')
  assert.deepEqual(result.overflow, [], page.path + ' ' + result.width + 'px 横向溢出')
  return result.width
}

async function familyFlow(mini, originalHome) {
  for (let i = 0; i < 40 && !(await originalHome.data('space'))?.connected; i++) {
    await originalHome.waitFor(150)
  }
  const initial = await originalHome.data('space')
  assert.equal(initial.connected, true, 'CloudBase PG 实时云同步未就绪')
  const code = initial.familyCode
  assert.match(code, /^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{8}$/)
  const header = await visible(originalHome, '#baby-header')
  await (await header.$('.family-pill')).tap()
  await visible(originalHome, '.family-code')
  assert.equal((await (await originalHome.$('.family-code')).text()).trim(), code)
  await layout(mini, originalHome)
  await (await originalHome.$('.join-space')).tap()
  await visible(originalHome, '.code-input')
  const share = await evalPage(mini, 'onShareAppMessage')
  assert.equal(share.path, '/pages/home/index?familyCode=' + code)
  const home = await launchPage(mini, share.path)
  try {
    await visible(home, '.code-input')
    assert.equal(await home.data('inviteCode'), code)
    await visible(home, '.badge.ok.member-edit')
    await home.waitFor(250)
    await choose(home, '#member-roles', '奶奶')
    assert.equal(await home.data('memberDraft.prefs.large'), true)
    await choose(home, '#member-volumes', '150 ml')
    await choose(home, '#member-filters', '喝奶')
    await layout(mini, home)
    await (await home.$('.save-member')).tap()
    await visible(home, '.family-code')
    const member = (await home.data('space')).member
    assert.equal(member.role, '奶奶')
    assert.equal(member.prefs.defaultBottleMl, 150)
    assert.equal(await home.data('large'), true)
    assert.equal(await home.data('filter'), 1)
    await layout(mini, home)
    await (await home.$('.tool.member-edit')).tap()
    await visible(home, '.save-member')
    assert.equal(await home.data('sheet'), 'memberPrefs')
    await layout(mini, home)
  } finally {
    await evalPage(mini, 'openMemberPrefs')
    await home.setData({ memberDraft: initial.member })
    await evalPage(mini, 'saveMember')
    await dismissSheet(mini, home)
  }
  return home
}

async function e2e() {
  const mini = await connectMini()
  const errors = []
  const consoleErrors = []
  mini.on('exception', (e) => errors.push(e.message || String(e)))
  mini.on('console', (msg) => {
    if (msg.type === 'error') consoleErrors.push(JSON.stringify(msg.args))
  })
  try {
    let home = await launchPage(mini, '/pages/home/index')
    await visible(home, '.tile-main')
    await home.waitFor(300)

    const originalMode = await home.data('large')
    home = await familyFlow(mini, home)
    await evalPage(mini, 'filterTap', { currentTarget: { dataset: { index: 0 } } })
    // 1. Verify Standard / Elder large-text mode toggle & D3 tap
    await evalPage(mini, 'setMode', { detail: { large: true } })
    await home.waitFor(180)
    assert.equal(await home.data('large'), true)
    await evalPage(mini, 'setMode', { detail: { large: false } })
    await home.waitFor(180)
    assert.equal(await home.data('large'), false)

    // Exercise a vacant day so a caregiver's existing D3 entry keeps its ID and attribution.
    const originalDay = await home.data('day')
    let day = originalDay
    const birth = await home.data('birth')
    for (let n = 0; n < 8 && day > birth && (await home.data('d3')); n++) {
      day = new Date(Date.parse(day + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)
      await evalPage(mini, 'dateChange', { detail: { value: day } })
    }
    if (!(await home.data('d3'))) {
      await (await home.$('.d3')).tap()
      await home.waitFor(180)
      assert.equal(await home.data('d3'), true)
      await (await home.$('.d3')).tap()
      await home.waitFor(180)
      assert.equal(await home.data('d3'), false)
    }
    await evalPage(mini, 'dateChange', { detail: { value: originalDay } })

    // 2. Verify all 8 logger drawers open via real tile tap & dismiss cleanly
    assert.equal((await home.$$('.tile-main')).length, 8)
    for (let i = 0; i < 8; i++) {
      const tiles = await home.$$('.tile-main')
      await tiles[i].tap()
      await home.waitFor(220)
      assert.equal(await home.data('sheet'), 'log')
      await dismissSheet(mini, home)
    }

    // 3. Verify 1-tap bottle quick-log updates daily ml & delete refunds stock cleanly
    const beforeMl = Number((await home.data('stats'))[0].value)
    const beforeIds = (await home.data('rows')).map((row) => row.id)
    const beforeCount = beforeIds.length
    const microBtns = await home.$$('.micro')
    await microBtns[1].tap()
    await home.waitFor(250)
    assert.ok(Number((await home.data('stats'))[0].value) > beforeMl)
    const addedId = (await home.data('rows')).find((r) => !beforeIds.includes(r.id)).id
    await evalPage(mini, 'recordAction', { detail: { action: 'delete', id: addedId } })
    await home.waitFor(180)
    assert.equal(await home.data('sheet'), 'deleteRecord')
    await (await home.$('.danger')).tap()
    await home.waitFor(220)
    assert.equal((await home.data('rows')).length, beforeCount)

    // 4. Verify Voice / Quick-Entry drawer
    await (await home.$('.section-head .tool')).tap()
    await home.waitFor(200)
    assert.equal(await home.data('sheet'), 'quick')
    await dismissSheet(mini, home)

    // 5. Verify Trends (all 4 sub-views + Pediatric Clinic Summary sheet)
    const trends = await mini.switchTab('/pages/trends/index')
    await visible(trends, '.page-title')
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

    // 6. Verify Postpartum Meals (hydration stepper & 6-meal picker drawer)
    const meals = await mini.switchTab('/pages/meals/index')
    await visible(meals, '.page-title')
    await meals.waitFor(250)
    const waterBefore = await meals.data('water')
    const waterBtns = await meals.$$('.water-card .actions button')
    assert.equal(waterBtns.length, 2)
    await waterBtns[1].tap()
    await meals.waitFor(180)
    assert.equal(await meals.data('water'), waterBefore + 200)
    await waterBtns[0].tap()
    await meals.waitFor(180)
    assert.equal(await meals.data('water'), waterBefore)
    await (await meals.$('.meal-add')).tap()
    await meals.waitFor(220)
    assert.equal(await meals.data('sheet'), 'meal')
    await dismissSheet(mini, meals)

    // 7. Verify Supply Inventory (category filters, Purchase Link sheet & Add Item drawer)
    const inv = await mini.switchTab('/pages/inventory/index')
    await visible(inv, '.page-title')
    await inv.waitFor(250)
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
    await (await inv.$('.add-item')).tap()
    await inv.waitFor(220)
    assert.equal(await inv.data('sheet'), 'item')
    const jdText = '【京东】https://3.cn/2-abcXYZ 「德国爱他美卓傲1段 800g」'
    await mini.mockWxMethod('getClipboardData', { data: jdText })
    try {
      const paste = await inv.$('.clipboard-paste')
      for (let n = 0; n < 24 && (await inv.data('importText')) !== jdText; n++) {
        if (n % 8 === 0) await paste.tap()
        await inv.waitFor(100)
      }
      const draft = await inv.data('itemDraft')
      assert.equal(draft.platform, '京东')
      assert.equal(draft.brand, '爱他美')
      assert.equal(draft.size, 800)
      assert.equal(draft.name, '德国爱他美卓傲1段 800g')
    } finally {
      await mini.restoreWxMethod('getClipboardData')
    }
    await layout(mini, inv)
    await dismissSheet(mini, inv)

    let measured
    try {
      for (const large of [false, true]) {
        await evalPage(mini, 'setMode', { detail: { large } })
        for (const name of ['home', 'trends', 'meals', 'inventory']) {
          const page = await mini.switchTab('/pages/' + name + '/index')
          await visible(page, '.screen')
          await page.waitFor(100)
          assert.equal(await page.data('large'), large)
          measured = await layout(mini, page)
          await evalPage(mini, 'openFamily')
          await visible(page, '.family-code')
          await layout(mini, page)
          if (name === 'home') {
            await evalPage(mini, 'openMemberPrefs')
            await visible(page, '.save-member')
            await layout(mini, page)
          }
          await dismissSheet(mini, page)
          if (name === 'inventory') {
            await (await visible(page, '.add-item')).tap()
            await visible(page, '.smart-paste')
            await evalPage(mini, 'jdExample')
            await layout(mini, page)
            await dismissSheet(mini, page)
          }
        }
      }
    } finally {
      await evalPage(mini, 'setMode', { detail: { large: originalMode } })
    }

    // Return simulator to Home tab cleanly
    await mini.switchTab('/pages/home/index')
    await home.waitFor(200)

    assert.deepEqual(errors, [], '开发者工具报告了运行异常: ' + errors.join('; '))
    assert.deepEqual(consoleErrors, [], '控制台报错: ' + consoleErrors.join('; '))
    console.log(
      '微信开发者工具 E2E 通过 · ' +
        measured +
        'px · 标准/长辈 · 4 页签 · 家庭邀请与偏好 · 京东剪贴板 · 零溢出及运行错误'
    )
  } finally {
    mini.disconnect()
  }
}
try {
  if (!cliPath) throw Error('未找到微信开发者工具 CLI。')
  if (process.argv[2] === 'open')
    execFileSync(cliPath, ['open', '--project', projectPath], { stdio: 'inherit', timeout: 45000 })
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
  } else throw Error('请选择 open、e2e 或 deploy')
} catch (e) {
  const setup = /CLI|cliPath|http port|service port|登录|扫码|not found|launch wechat|Command failed/i.test(
    e.message
  )
  console.error((e.stack || e.message) + (setup ? '\n' + help : '\n开发者工具 E2E 未通过。'))
  process.exitCode = 1
}
