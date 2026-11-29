import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { root, audit } from '../scripts/check-mp.mjs'

test('structural checks reject broken native project fixtures', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anxinya-audit-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  for (const file of ['project.config.json', 'project.private.config.json', 'miniprogram', 'cloudfunctions'])
    fs.cpSync(path.join(root, file), path.join(dir, file), { recursive: true, filter: (file) => path.basename(file) !== 'node_modules' })
  const cases = [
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
    ['require the moments subpage', 'miniprogram/app.json', (x) => {
      const app = JSON.parse(x)
      app.pages = app.pages.filter((p) => p !== 'pages/moments/index')
      return JSON.stringify(app)
    }, /成长记录子页面/],
    ['require the assistant subpage', 'miniprogram/app.json', (x) => {
      const app = JSON.parse(x)
      app.pages = app.pages.filter((p) => p !== 'pages/agent/index')
      return JSON.stringify(app)
    }, /芽芽智能助手子页面/],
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
