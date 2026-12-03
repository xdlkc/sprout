import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { root, audit } from '../scripts/check-mp.mjs'
import { prepareConfig } from '../scripts/prepare-config.mjs'

test('structural checks reject broken native project fixtures', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anxinya-audit-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  for (const file of ['project.config.json', 'miniprogram', 'cloudfunctions'])
    fs.cpSync(path.join(root, file), path.join(dir, file), {
      recursive: true, filter: (file) => !['node_modules', 'config.local.js'].includes(path.basename(file))
    })
  await t.test('a fresh checkout compiles and later preparations preserve local settings', () => {
    const local = path.join(dir, 'miniprogram/config.local.js')
    const require = createRequire(import.meta.url)
    const { getConfig, hasCloudConfig } = require(path.join(dir, 'miniprogram/config.js'))
    assert.equal(fs.existsSync(local), false)
    assert.equal(hasCloudConfig(getConfig()), false)
    audit(dir)
    assert.equal(fs.readFileSync(local, 'utf8'), fs.readFileSync(path.join(dir, 'miniprogram/config.example.js'), 'utf8'))
    const customized = "module.exports = { envId: 'custom-test-env', envVersions: { trial: { bucket: 'trial-bucket' } } }\n"
    fs.writeFileSync(local, customized)
    prepareConfig(dir)
    assert.equal(fs.readFileSync(local, 'utf8'), customized)
    const trial = getConfig(undefined, { envVersion: 'trial', appId: 'wx0000000000000001' })
    assert.equal(trial.envId, 'custom-test-env')
    assert.equal(trial.bucket, 'trial-bucket')
    assert.equal(trial.wxProviderId, 'wx0000000000000001')
    assert.equal(getConfig(undefined, { envVersion: 'release' }).bucket, 'anxinya')
  })
  fs.copyFileSync(path.join(root, 'project.private.config.example.json'), path.join(dir, 'project.private.config.json'))
  const cases = [
    ['validate the public AppID even with a valid private override', 'project.config.json',
      (x) => JSON.stringify({ ...JSON.parse(x), appid: 'touristappid-extra' }), /project\.config\.json AppID/],
    ['reject non-hexadecimal private AppIDs', 'project.private.config.json',
      (x) => JSON.stringify({ ...JSON.parse(x), appid: 'wx000000000000000g' }), /project\.private\.config\.json AppID/],
    ['check isolated cloud root', 'project.config.json', (x) => x.replace('cloudfunctions/', 'miniprogram/'), /cloudfunctionRoot/],
    ['require CloudBase SDK', 'cloudfunctions/anxinya-sync/package.json', (x) => x.replace('wx-server-sdk', 'other'), /wx-server-sdk/],
    ['syntax check the function', 'cloudfunctions/anxinya-sync/index.js', (x) => x + '\nconst =', /Unexpected token/],
    [
      'reject missing handler on an included template',
      'miniprogram/templates/journal.wxml',
      (x) => x.replace('bindtap="saveProfile"', 'bindtap="missingMethod"'),
      /missingMethod/
    ],
    [
      'reject missing component handler',
      'miniprogram/components/bottom-sheet/index.wxml',
      (x) => x.replace('catchtap="dismiss"', 'catchtap="typo"'),
      /typo/
    ],
    ['reject unbalanced tags', 'miniprogram/pages/home/index.wxml', (x) => x + '<view>', /tag|标签/i],
    [
      'reject invalid expression',
      'miniprogram/pages/home/index.wxml',
      (x) => x + '<view wx:if="{{x +}}"></view>',
      /expression|character/i
    ],
    [
      'reject detached conditional',
      'miniprogram/pages/home/index.wxml',
      (x) => '<view wx:elif="{{x}}"></view>' + x,
      /elif|if/i
    ],
    ['reject empty loop', 'miniprogram/pages/home/index.wxml', (x) => x + '<view wx:for=""></view>', /for/],
    [
      'reject unregistered component',
      'miniprogram/pages/home/index.wxml',
      (x) => x + '<unknown-widget/>',
      /未注册组件/
    ],
    ['reject unbalanced stylesheet', 'miniprogram/app.wxss', (x) => x + '.invalid {', /unclosed/i],
    [
      'reject external stylesheet',
      'miniprogram/app.wxss',
      (x) => '@import "https://example.com/fonts.wxss";\n' + x,
      /外部/
    ],
    [
      'reject broken tab registration',
      'miniprogram/app.json',
      (x) => {
        const j = JSON.parse(x)
        j.tabBar.list[1].pagePath = 'x'
        return JSON.stringify(j)
      },
      /tabBar/
    ],
    ['require the nursing subpage', 'miniprogram/app.json', (x) => {
      const app = JSON.parse(x)
      app.pages = app.pages.filter((p) => p !== 'pages/nursing/index')
      return JSON.stringify(app)
    }, /亲喂子页面/],
    ['require the inventory subpage', 'miniprogram/app.json', (x) => {
      const app = JSON.parse(x)
      app.pages = app.pages.filter((p) => p !== 'pages/inventory/index')
      return JSON.stringify(app)
    }, /物品登记子页面/],
    ['require the moments tab page', 'miniprogram/app.json', (x) => {
      const app = JSON.parse(x)
      app.pages = app.pages.filter((p) => p !== 'pages/moments/index')
      return JSON.stringify(app)
    }, /缺少主页签|tabBar/],
    ['require the assistant subpage', 'miniprogram/app.json', (x) => {
      const app = JSON.parse(x)
      app.pages = app.pages.filter((p) => p !== 'pages/agent/index')
      return JSON.stringify(app)
    }, /芽芽智能助手子页面/],
    ['require the mine tab page', 'miniprogram/app.json', (x) => {
      const app = JSON.parse(x)
      app.pages = app.pages.filter((p) => p !== 'pages/mine/index')
      return JSON.stringify(app)
    }, /缺少主页签|tabBar/],
    ['reject nursing replacing an existing tab', 'miniprogram/app.json', (x) => {
      const app = JSON.parse(x)
      app.tabBar.list[2].pagePath = 'pages/nursing/index'
      return JSON.stringify(app)
    }, /tabBar/],
    ['check nursing controls', 'miniprogram/pages/nursing/index.wxml',
      (x) => x.replace('bindtap="timerAction"', 'bindtap="missingTimerAction"'), /missingTimerAction/],
    ['reject missing component file', 'miniprogram/components/baby-header/index.wxss', () => null, /缺少/]
  ]
  for (const [name, file, change, error] of cases)
    await t.test(name, () => {
      const target = path.join(dir, file),
        old = fs.readFileSync(target, 'utf8')
      try {
        const next = change(old)
        if (next === null) fs.unlinkSync(target)
        else fs.writeFileSync(target, next)
        assert.throws(() => audit(dir), error)
      } finally {
        fs.writeFileSync(target, old)
      }
    })
  await t.test('strictly enforce 2 MiB, including assets', () => {
    const total = audit(dir).size
    fs.writeFileSync(
      path.join(dir, 'miniprogram/assets/size-fixture.bin'),
      Buffer.alloc(2 * 1024 * 1024 - total)
    )
    assert.throws(() => audit(dir), /严格小于 2 MiB/)
  })
})
