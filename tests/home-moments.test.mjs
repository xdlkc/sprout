import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { mp, runtime, personal } from './runtime.mjs'
import { renderer } from './templates.mjs'

test('home growth entry is a single line and timeline thumbnails use view containers that navigate to moment detail or edit cleanly', (t) => {
  const h = runtime(t), s = personal(h, '小芽'), view = renderer(h), day = h.util('date').dateKey()
  const id = s.saveRecord({
    type: 'moment',
    day,
    time: '11:15',
    text: '抬头看窗外',
    tags: ['抬头翻身'],
    photos: ['/assets/pic-0.jpg', '/assets/pic-1.jpg']
  })
  const home = h.show('home')
  assert.equal(view.render(home).some((n) => n.props.class === 'home-moment-thumb'), false, 'Home no longer shows a photo strip')
  assert.equal(view.find(home, (n) => n.props.class === 'moments-line-count').text, '· 1 条')

  const timelineThumbs = view.render(home).filter((n) => n.props.class === 'moment-thumb')
  assert.equal(timelineThumbs.length, 2)
  assert.ok(timelineThumbs.every((n) => n.tag === 'view'))

  wx.navigateTo({ url: '/pages/moments/index?detail=' + id })
  const detailPage = h.current()
  assert.equal(detailPage.route, 'pages/moments/index')
  assert.equal(detailPage.data.sheet, 'detail')
  assert.equal(detailPage.data.detailMoment.id, id)
  assert.deepEqual(detailPage.data.detailMoment.photos, ['/assets/pic-0.jpg', '/assets/pic-1.jpg'])
})

test('owned templates, components, pages and utilities contain zero misaligned U+FE40 text chevrons', () => {
  const ownedDirs = [
    'templates',
    'pages/agent',
    'pages/moments',
    'pages/home',
    'pages/nursing',
    'pages/trends',
    'components/logger-form',
    'components/date-field',
    'components/record-list'
  ]
  const ownedFiles = [
    'app.wxss',
    'utils/agent.js',
    'utils/agent-workbench.js',
    'utils/agent-sessions.js',
    'utils/cloud.js',
    'utils/family.js'
  ]
  const targets = ownedFiles.map((f) => path.join(mp, f))
  for (const dir of ownedDirs) {
    for (const entry of fs.readdirSync(path.join(mp, dir))) {
      const full = path.join(mp, dir, entry)
      if (fs.statSync(full).isFile()) targets.push(full)
    }
  }
  for (const file of targets) {
    const content = fs.readFileSync(file, 'utf8')
    assert.equal(
      content.includes('\ufe40'),
      false,
      `unexpected crooked vertical chevron U+FE40 in ${path.relative(mp, file)}`
    )
  }
})
