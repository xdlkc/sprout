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
const help =
  '请安装微信开发者工具稳定版，打开工具并扫码登录。进入「设置 → 安全设置 → 服务端口」并开启，然后重新运行命令。自定义安装路径可用 WECHAT_DEVTOOLS_CLI 指定 cli。'
async function e2e() {
  const mini = await automator.launch({ cliPath, projectPath, timeout: 45000 })
  const errors = []
  mini.on('exception', (e) => errors.push(e.message || String(e)))
  try {
    const home = await mini.switchTab('/pages/home/index')
    await home.waitFor('.tile-main')
    assert.equal((await home.$$('.tile-main')).length, 8)
    for (const tile of await home.$$('.tile-main')) {
      await tile.tap()
      await home.waitFor('logger-form')
      assert.equal(await home.data('sheet'), 'log')
      await home.callMethod('closeSheet')
    }
    for (const name of ['trends', 'meals', 'inventory']) {
      const page = await mini.switchTab('/pages/' + name + '/index')
      await page.waitFor('.page-title')
      assert.equal(page.path, 'pages/' + name + '/index')
      if (name === 'trends') {
        for (const btn of await page.$$('.views button')) await btn.tap()
        await (await page.$('.visit-btn')).tap()
        assert.equal(await page.data('sheet'), 'visit')
        await page.callMethod('closeSheet')
      }
      if (name === 'meals') {
        await (await page.$('.meal-add')).tap()
        assert.equal(await page.data('sheet'), 'meal')
        await page.callMethod('closeSheet')
      }
      if (name === 'inventory') {
        await (await page.$('.add-item')).tap()
        assert.equal(await page.data('sheet'), 'item')
        await page.callMethod('closeSheet')
      }
    }
    assert.deepEqual(errors, [], '开发者工具报告了运行异常')
    console.log('微信开发者工具 E2E 通过 · 4 个页面和 8 个记录抽屉')
  } finally {
    await mini.disconnect()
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
