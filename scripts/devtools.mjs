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

async function dismissSheet(mini, page) {
  await evalPage(mini, 'closeSheet')
  await page.waitFor(200)
  assert.equal(await page.data('sheet'), '')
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
    const home = await mini.reLaunch('/pages/home/index')
    await home.waitFor('.tile-main')
    await home.waitFor(300)

    // 1. Verify Standard / Elder large-text mode toggle & D3 tap
    await evalPage(mini, 'setMode', { detail: { large: true } })
    await home.waitFor(180)
    assert.equal(await home.data('large'), true)
    await evalPage(mini, 'setMode', { detail: { large: false } })
    await home.waitFor(180)
    assert.equal(await home.data('large'), false)

    const initialD3 = await home.data('d3')
    await (await home.$('.d3')).tap()
    await home.waitFor(180)
    assert.equal(await home.data('d3'), !initialD3)
    await (await home.$('.d3')).tap()
    await home.waitFor(180)
    assert.equal(await home.data('d3'), initialD3)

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
    const beforeCount = (await home.data('rows')).length
    const microBtns = await home.$$('.micro')
    await microBtns[1].tap()
    await home.waitFor(250)
    assert.ok(Number((await home.data('stats'))[0].value) > beforeMl)
    const addedId = (await home.data('rows'))[0].id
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
    await trends.waitFor('.page-title')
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
    await meals.waitFor('.page-title')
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
    await inv.waitFor('.page-title')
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
    await dismissSheet(mini, inv)

    // Return simulator to Home tab cleanly
    await mini.switchTab('/pages/home/index')
    await home.waitFor(200)

    assert.deepEqual(errors, [], '开发者工具报告了运行异常: ' + errors.join('; '))
    assert.deepEqual(consoleErrors, [], '控制台报错: ' + consoleErrors.join('; '))
    console.log('微信开发者工具真机模拟器 E2E 通过 · 4 大主页签 · 8 大记录抽屉 · 零运行异常')
  } finally {
    mini.disconnect()
  }
}
try {
  if (!cliPath) throw Error('未找到微信开发者工具 CLI。')
  if (process.argv[2] === 'open')
    execFileSync(cliPath, ['open', '--project', projectPath], { stdio: 'inherit', timeout: 45000 })
  else if (process.argv[2] === 'e2e') await e2e()
  else throw Error('请选择 open 或 e2e')
} catch (e) {
  const setup = /CLI|cliPath|http port|service port|登录|扫码|not found|launch wechat|Command failed/i.test(
    e.message
  )
  console.error(e.message + (setup ? '\n' + help : '\n开发者工具 E2E 未通过。'))
  process.exitCode = 1
}
