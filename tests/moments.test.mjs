import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap, change } from './runtime.mjs'
import { renderer } from './templates.mjs'
import { service, connectPg, testCloudConfig } from './cloud-runtime.mjs'

const assets = Array.from({ length: 9 }, (_, i) => '/assets/pic-' + i + '.jpg')

test('moment schema supports text, photos or both and keeps daily filters and the eight tiles stable', (t) => {
  const h = runtime(t), b = personal(h).baby(), r = h.util('records')
  const { labels, options, filters, groups } = h.util('catalog'), { tiles, art } = h.util('icons')
  const day = h.util('date').dateKey(), d = r.draft(b, 'moment', day)
  assert.deepEqual(d, { type: 'moment', at: h.util('date').epoch(day, '15:30'), day, time: '15:30', text: '', photos: [], tags: [] })
  assert.equal(labels.moment, '成长记录')
  assert.deepEqual(tiles.map((i) => i.type), ['breast', 'bottle', 'poop', 'pee', 'care', 'sleep', 'health', 'growth'])
  assert.notEqual(art('moment'), art('bottle'))
  assert.deepEqual(groups[filters.indexOf('成长记录')], ['moment'])
  assert.ok(h.util('workspace').filters.every((f) => filters.includes(f)))
  assert.throws(() => r.prepare(b, { ...d, text: '  ', photos: [null, ' '] }), /请填写成长文字或添加照片/)
  assert.throws(() => r.prepare(b, { ...d, photos: [...assets, assets[0]] }), /每次最多添加 9 张照片/)
  const text = r.prepare(b, { ...d, text: '  宝宝笑了  ' })
  assert.deepEqual([text.text, text.photos, text.tags], ['宝宝笑了', [], []])
  const photos = r.prepare(b, { ...d, photos: [null, ' ', ' ' + assets[0], assets[1], 3] })
  assert.deepEqual([photos.text, photos.photos], ['', assets.slice(0, 2)])
  const both = r.prepare(b, { ...d, text: '🌱'.repeat(1001), photos: assets,
    tags: ['', ' 第一次笑 ', '第一次笑', ...options.momentTags, '额外标签'] })
  assert.equal(both.text, '🌱'.repeat(1000))
  assert.deepEqual(both.photos, assets)
  assert.deepEqual(both.tags, options.momentTags)
  const described = r.describe({ ...both, id: 'one', by: '爸爸' })
  assert.deepEqual([described.title, described.value, described.momentText, described.photos],
    ['成长记录', '9 张照片', both.text, assets])
  assert.equal(described.tags, [...options.momentTags, '爸爸'].join(' · '))
  assert.equal(r.describe(text).value, '')
  assert.deepEqual(r.describe({ type: 'moment', at: d.at }).photos, [])
})

test('multi-photo save, edit and delete roll back partial copies and keep every still-referenced file', (t) => {
  const h = runtime(t), s = personal(h), r = h.util('records'), media = h.util('media')
  const draft = r.draft(s.baby(), 'moment', h.util('date').dateKey())
  const temp = ['wxfile://tmp/a.jpg', 'wxfile://tmp/b.png', 'wxfile://tmp/c.webp']
  temp.forEach((path) => h.files.set(path, path))
  const owned = () => [...h.files.keys()].filter((p) => p.startsWith('wxfile://usr/anxinya-')).sort()
  assert.throws(() => s.saveRecord({ ...draft, photos: [temp[0], 'missing.jpg'] }), /文件保存失败/)
  assert.deepEqual(owned(), [])
  assert.throws(() => media.commitMedia({ photos: temp }, null, () => { throw Error('journal write failed') }), /write failed/)
  assert.deepEqual(owned(), [])
  const id = s.saveRecord({ ...draft, photos: [temp[0], temp[1], assets[0]] })
  const row = () => s.baby().records.find((r) => r.id === id)
  const [a, b] = row().photos
  assert.match(a, /^wxfile:\/\/usr\/anxinya-.+\.jpg$/)
  assert.match(b, /^wxfile:\/\/usr\/anxinya-.+\.png$/)
  const d = { ...r.editable(s.baby(), row()), photos: [b, temp[2]] }
  const write = wx.setStorageSync
  wx.setStorageSync = () => { throw Error('storage quota') }
  assert.throws(() => s.saveRecord(d, id), /保存失败/)
  assert.throws(() => s.deleteRecord(id), /保存失败/)
  assert.deepEqual(owned(), [a, b].sort())
  assert.deepEqual(row().photos, [a, b, assets[0]])
  wx.setStorageSync = write
  s.saveRecord(d, id)
  assert.equal(row().photos[0], b)
  assert.match(row().photos[1], /\.webp$/)
  assert.deepEqual(owned(), [...row().photos].sort())
  const shared = s.saveRecord({ ...draft, photos: [b] })
  s.deleteRecord(id)
  assert.deepEqual(owned(), [b])
  s.deleteRecord(shared)
  assert.deepEqual(owned(), [])
  assert.ok(temp.every((p) => h.files.has(p)))
})

test('gallery picker requests the remaining capacity via privacy consent and supports older WeChat clients', async (t) => {
  const h = runtime(t), media = h.util('media'), calls = []
  wx.requirePrivacyAuthorize = ({ success }) => { calls.push('privacy'); success({}) }
  wx.chooseMedia = (o) => { calls.push(o); o.success({ tempFiles: assets.map((tempFilePath) => ({ tempFilePath })) }) }
  assert.deepEqual(await media.choosePhotos(), assets)
  assert.deepEqual(await media.choosePhotos(2), assets.slice(0, 2))
  assert.deepEqual([calls[0], calls[2], calls[1].count, calls[3].count], ['privacy', 'privacy', 9, 2])
  assert.deepEqual([calls[1].mediaType, calls[1].sourceType, calls[1].sizeType], [['image'], ['album', 'camera'], ['compressed']])
  delete wx.chooseMedia
  wx.chooseImage = (o) => { calls.push(o); o.success({ tempFilePaths: assets }) }
  assert.deepEqual(await media.choosePhotos(3), assets.slice(0, 3))
  assert.equal(calls[4], 'privacy')
  assert.equal(calls[5].count, 3)
  assert.deepEqual(await media.choosePhotos(0), [])
  assert.equal(calls.length, 6)
})

test('Home, the center drawer and both timelines open the gallery for the active baby and preview ordered photos', async (t) => {
  const h = runtime(t), s = personal(h, '小禾'), view = renderer(h), dates = h.util('date')
  const day = dates.dateKey(), input = { type: 'moment', time: '12:00', day }
  const id = s.saveRecord({ ...input, text: '第一次翻身', tags: ['抬头翻身'], photos: assets.slice(0, 4) })
  s.saveRecord({ ...input, day: s.baby().birth, photos: [assets[8]], tags: ['日常萌照'] })
  let home = h.show('home')
  const cls = (page, name) => view.find(page, (n) => n.props.class?.split(' ').includes(name))
  cls(home, 'moments-main').fire()
  const p = h.current()
  assert.equal(p.route, 'pages/moments/index')
  assert.deepEqual([p.data.babyName, p.data.momentCount, p.data.photoCount], ['小禾', 2, 5])
  assert.deepEqual(p.data.rows.map((r) => [r.day, r.age, r.columns, r.by]), [[day, 66, 2, '妈妈'], [s.baby().birth, 1, 1, '妈妈']])
  view.find(p, (n) => n.dataset.tag === '日常萌照').fire()
  assert.deepEqual(p.data.rows.map((r) => r.photos), [[assets[8]]])
  assert.equal(p.data.momentCount, 2)
  view.find(p, (n) => n.text === '全部').fire()
  let preview
  wx.previewImage = (o) => { preview = o }
  view.find(p, (n) => n.props.class === 'photo-cell' && n.dataset.index === 2).fire()
  assert.deepEqual(preview, { current: assets[2], urls: assets.slice(0, 4) })
  p.back()
  home = h.current()
  const f = home.data.filters.indexOf('成长记录')
  home.filterTap(tap({ index: f }))
  assert.deepEqual(home.data.rows.map((r) => r.id), [id])
  view.find(home, (n) => n.props.class === 'moment-thumb' && n.dataset.index === 1).fire()
  assert.deepEqual(preview, { current: assets[1], urls: assets.slice(0, 4) })
  for (const page of [home, h.show('trends')]) {
    if (h.current() !== page) wx.switchTab({ url: '/' + page.route })
    page.recordAction({ detail: { action: 'edit', id } })
    const edit = h.current()
    assert.deepEqual([edit.route, edit.data.sheet, edit.data.draft.text], ['pages/moments/index', 'compose', '第一次翻身'])
    assert.deepEqual(edit.data.draft.photos, assets.slice(0, 4))
    edit.back()
  }
  home = h.show('home')
  home.getTabBar().tap(tap({ page: 'quick' }))
  cls(home, 'moment-entry').fire()
  const compose = h.current()
  assert.deepEqual([compose.data.sheet, compose.data.editId], ['compose', ''])
  compose.save()
  assert.equal(h.calls.toast.at(-1), '请填写成长文字或添加照片')
  let finish
  wx.chooseMedia = (o) => { finish = o.success }
  const late = compose.addPhotos()
  await Promise.resolve()
  await Promise.resolve()
  compose.closeSheet()
  compose.compose()
  finish({ tempFiles: [{ tempFilePath: assets[0] }] })
  await late
  assert.deepEqual(compose.data.draft.photos, [])
  compose.field(change('编辑期间切换宝宝', { field: 'text' }))
  s.saveProfile({ name: '弟弟', birth: day, gest: 40 })
  compose.save()
  assert.deepEqual([compose.data.babyName, compose.data.momentCount, s.baby().records.length], ['弟弟', 0, 0])
})

test('gallery layout uses the requested column count for every supported photo count', (t) => {
  const h = runtime(t), s = personal(h), day = h.util('date').dateKey()
  for (let n = 1; n <= 9; n++) s.saveRecord({ type: 'moment', day, time: '0' + n + ':30', photos: assets.slice(0, n) })
  const page = h.show('moments')
  assert.deepEqual(page.data.rows.map((r) => [r.photos.length, r.columns]),
    [[9, 3], [8, 3], [7, 3], [6, 3], [5, 3], [4, 2], [3, 3], [2, 2], [1, 1]])
})

test('Home folds growth notes into one line with a count, a 「＋」 compose shortcut and no photo strip', (t) => {
  const h = runtime(t), s = personal(h), view = renderer(h), day = h.util('date').dateKey()
  const save = (time, fields) => s.saveRecord({ type: 'moment', day, time, ...fields })
  let home = h.show('home')
  assert.equal(view.find(home, (n) => n.props.class === 'moments-line-count').text, '· 写下第一条')
  save('09:00', { photos: assets.slice(2) })
  save('11:00', { photos: assets.slice(0, 2) })
  save('12:00', { text: '今天会翻身了', tags: ['抬头翻身'] })
  home.refresh()
  assert.deepEqual([home.data.momentCount, home.data.photoCount], [3, 9])
  assert.equal(view.find(home, (n) => n.props.class === 'moments-line-title').text, '成长记录')
  assert.equal(view.find(home, (n) => n.props.class === 'moments-line-count').text, '· 3 条')
  for (const gone of ['moments-strip', 'home-moment-thumb', 'moments-snippet', 'moments-card'])
    assert.equal(view.render(home).some((n) => n.props.class === gone), false, gone)
  view.find(home, (n) => n.props.class === 'moments-write').fire()
  const compose = h.current()
  assert.deepEqual([compose.route, compose.data.sheet], ['pages/moments/index', 'compose'])
  compose.closeSheet()
  home = h.show('home')
  s.saveProfile({ name: '妹妹', birth: day, gest: 40 })
  home.refresh()
  assert.equal(home.data.momentCount, 0)
})

test('synced thumbnails resolve before cold-start sync, stay inside their family and expire with the signature', async (t) => {
  let h = runtime(t), s = personal(h), family = h.util('family')
  connectPg(h, service().client('mother'))
  assert.ok(await family.sync())
  const code = family.info().familyCode, env = testCloudConfig.envId
  const path = 'cloud://' + env + '/anxinya/' + code + '/anxinya-shared.jpg'
  s.saveRecord({ type: 'moment', day: h.util('date').dateKey(), time: '09:00', photos: [path] })
  assert.ok(await family.sync())
  const signed = family.mediaSource(path)
  assert.equal(signed, testCloudConfig.baseUrl + '/signed/' + code + '/anxinya-shared.jpg')
  h = h.reboot()
  family = h.util('family')
  const home = h.show('home')
  assert.deepEqual(home.data.rows.find((r) => r.type === 'moment').photos, [signed])
  family.createFamily()
  assert.equal(family.mediaSource(path), path)
  await family.switchFamily(code)
  assert.equal(family.mediaSource(path), signed)
  t.mock.timers.setTime(Date.now() + 3600001)
  assert.equal(family.mediaSource(path), path)
})

test('GIF, HEIC and HEIF keep their original extensions and image MIME types through gallery upload', async (t) => {
  const h = runtime(t), s = personal(h), family = h.util('family')
  const formats = ['gif', 'heic', 'heif'], photos = formats.map((ext) => 'wxfile://tmp/photo.' + ext)
  photos.forEach((p) => h.files.set(p, p))
  s.saveRecord({ type: 'moment', day: h.util('date').dateKey(), time: '09:00', photos })
  connectPg(h, service().client('mother'))
  const uploads = [], request = wx.request
  wx.request = (options) => {
    if (options.url.includes('/storages/object/') && !options.url.includes('/object/sign/'))
      uploads.push([options.url.split('.').pop(), options.header['Content-Type']])
    return request(options)
  }
  assert.ok(await family.sync())
  assert.deepEqual(uploads, formats.map((ext) => [ext, 'image/' + ext]))
})

test('a partial gallery upload survives restart, retries only missing photos and preserves concurrent edits', async (t) => {
  let h = runtime(t), s = personal(h), family = h.util('family')
  const api = service(), client = api.client('mother'), day = h.util('date').dateKey()
  const temp = ['wxfile://tmp/one.jpg', 'wxfile://tmp/two.png', 'wxfile://tmp/three.jpg']
  temp.forEach((p) => h.files.set(p, p))
  const id = s.saveRecord({ type: 'moment', day, time: '13:00', photos: temp })
  const babyId = s.baby().id, row = () => s.baby().records.find((r) => r.id === id)
  const [a, b, c] = row().photos
  let uploads = 0
  connectPg(h, { ...client, upload() { if (++uploads === 2) throw Error('offline'); return {} } })
  assert.equal(await family.sync(), true)
  assert.equal(uploads, 3)
  const remote = async () => (await api.call('mother', 'bootstrap')).snapshot.babies.find((b) => b.id === babyId).records
  assert.deepEqual(await remote(), [])
  assert.deepEqual(row().photos.map(family.mediaSource), [a, b, c])
  h = h.reboot()
  s = h.util('store')
  family = h.util('family')
  const folder = 'cloud://' + testCloudConfig.envId + '/anxinya/' + family.info().familyCode + '/'
  const fileId = (p) => folder + p.split('/').pop()
  assert.deepEqual(row().photos, [fileId(a), b, fileId(c)])
  connectPg(h, { ...client, upload() {
    uploads++
    s.saveRecord({ ...h.util('records').editable(s.baby(), row()), text: '顺序变了', photos: [b, fileId(c)] }, id)
    return {}
  } })
  assert.equal(await family.sync(), true)
  assert.equal(await family.sync(), true)
  assert.equal(uploads, 4)
  assert.deepEqual(row().photos, [fileId(b), fileId(c)])
  assert.deepEqual((await remote())[0], row())
  assert.equal(row().text, '顺序变了')
  assert.deepEqual(row().photos.map(family.mediaSource), [b, c])
  assert.ok(!h.files.has(a))
  assert.notEqual(family.mediaSource(fileId(a)), a, 'a removed file must not hide a signed URL if another device restores it')
  const joined = await api.call('father', 'joinFamily', { familyCode: family.info().familyCode })
  assert.deepEqual(Object.keys(joined.mediaUrls), row().photos)
  s.deleteRecord(id)
  assert.ok([b, c].every((p) => !h.files.has(p)))
  assert.equal(await family.sync(), true)
  assert.deepEqual(await remote(), [])
})

test('family merge keeps independent moments, converges on whole-gallery edits and honors deletion on replay', (t) => {
  const h = runtime(t), s = personal(h), ws = h.util('workspace')
  const original = ws.stamp({}, { babies: [s.baby()] }), baby = original.babies[0]
  const entry = (id, photos) => ({ type: 'moment', id, at: Date.now(), text: id, photos, tags: ['第一次笑'] })
  const add = (record, by) => ws.stamp(original, { babies: [{ ...baby, records: [record] }] }, by)
  const a = add(entry('a', assets), '爸爸'), b = add(entry('b', []), '妈妈')
  const base = ws.mergeFamily(a, b)
  assert.deepEqual(base.babies[0].records.map((r) => [r.id, r.photos, r.by]), [['a', assets, '爸爸'], ['b', [], '妈妈']])
  const edit = structuredClone(base)
  edit.babies[0].records[0].photos.reverse()
  const edited = ws.stamp(base, edit, '妈妈')
  assert.deepEqual(ws.mergeFamily(edited, base).babies, ws.mergeFamily(base, edited).babies)
  assert.deepEqual(ws.mergeFamily(base, edited).babies[0].records[0].photos, [...assets].reverse())
  const deleted = structuredClone(edited)
  deleted.babies[0].records.shift()
  const merged = ws.mergeFamily(ws.stamp(edited, deleted), a)
  assert.deepEqual(merged.babies[0].records.map((r) => r.id), ['b'])
  assert.equal(merged.revisions[baby.id + '/record/a'].deleted, true)
})

test('moment confirmation cards show text and tags and only send recent observations for the active baby', (t) => {
  const h = runtime(t), s = personal(h), journal = h.util('agent-journal'), date = h.util('date')
  const target = journal.journalTarget(), fields = { text: '宝宝笑了', tags: ['第一次笑'], photos: ['private-gallery'] }
  const card = journal.journalCard({ type: 'moment', fields }, target)
  assert.deepEqual([card.title, card.detail, card.committed], ['成长记录', '宝宝笑了 · 第一次笑', false])
  assert.equal(s.baby().records.length, 0)
  const id = journal.commitAction(card)
  assert.deepEqual(s.baby().records[0].photos, [])
  s.saveRecord({ type: 'moment', text: '较早记录', day: date.shift(target.day, -7), time: '12:00' })
  s.saveRecord({ type: 'moment', text: '有图', photos: [assets[0]], day: target.day, time: '12:00' })
  const ctx = journal.babyContext(s.baby(), target.day)
  assert.equal(ctx.records.length, 2)
  const r = ctx.records.find((r) => r.id === id)
  assert.deepEqual([r.text, r.tags], [fields.text, fields.tags])
  assert.ok(ctx.records.every((r) => !('photos' in r) && !('by' in r)))
  s.saveProfile({ name: '妹妹', birth: target.day, gest: 40 })
  assert.throws(() => journal.commitAction(card), /宝宝档案已切换/)
})

test('moment detail and edit sheets render resolved thumbnails with view cells while saving raw cloud:// paths', async (t) => {
  const h = runtime(t), s = personal(h), family = h.util('family'), view = renderer(h)
  connectPg(h, service().client('mother'))
  assert.equal(await family.sync(), true)
  const code = family.code(), env = testCloudConfig.envId
  const rawA = 'cloud://' + env + '/anxinya/' + code + '/anxinya-first.jpg'
  const rawB = 'cloud://' + env + '/anxinya/' + code + '/anxinya-second.jpg'
  const signedA = testCloudConfig.baseUrl + '/signed/' + code + '/anxinya-first.jpg'
  const signedB = testCloudConfig.baseUrl + '/signed/' + code + '/anxinya-second.jpg'
  const id = s.saveRecord({
    type: 'moment',
    day: h.util('date').dateKey(),
    time: '14:20',
    text: '点开详情也能看缩略图',
    tags: ['第一次笑'],
    photos: [rawA, rawB]
  })

  // Opening moments while cloud:// photos are unsigned triggers sync and updates open detail/edit sheets live.
  const moments = h.show('moments')
  const cells = view.render(moments).filter((n) => n.props.class === 'photo-cell')
  assert.equal(cells.length, 2)
  assert.ok(cells.every((n) => n.tag === 'view'))

  // Wait for auto-triggered sync on onShow to resolve signed URLs.
  await family.sync()
  assert.deepEqual(moments.data.rows[0].photos, [signedA, signedB])

  // Tap moment card to open detail sheet and preview thumbnail inside detail sheet.
  view.find(moments, (n) => n.props.class === 'moment-card' && n.dataset.id === id).fire()
  assert.equal(moments.data.sheet, 'detail')
  assert.deepEqual(moments.data.detailMoment.photos, [signedA, signedB])
  let previewed
  wx.previewImage = (o) => { previewed = o }
  view.find(moments, (n) => n.props.class === 'photo-cell' && n.events.tap && n.dataset.index === 1).fire()
  assert.deepEqual(previewed, { current: signedB, urls: [signedA, signedB] })

  // Switch from detail sheet into edit sheet: picked shows signed URLs while draft.photos keeps raw cloud:// paths.
  view.find(moments, (n) => n.tag === 'button' && n.text === '编辑记录').fire()
  assert.equal(moments.data.sheet, 'compose')
  assert.deepEqual(moments.data.picked.map((p) => p.src), [signedA, signedB])
  assert.deepEqual(moments.data.draft.photos, [rawA, rawB])

  // Preview inside edit sheet works too.
  view.find(moments, (n) => n.props.class === 'picked-cell' && n.dataset.index === 0).fire()
  assert.deepEqual(previewed, { current: signedA, urls: [signedA, signedB] })

  // Even if setPhotos were passed signed URLs, raw cloud:// paths are recovered and saved cleanly.
  moments.setPhotos([signedA, signedB])
  assert.deepEqual(moments.data.draft.photos, [rawA, rawB])
  moments.field(change('修改文字但保留云端原路径', { field: 'text' }))
  moments.save()

  const saved = s.baby().records.find((r) => r.id === id)
  assert.equal(saved.text, '修改文字但保留云端原路径')
  assert.deepEqual(saved.photos, [rawA, rawB])
})

test('a four-photo moment keeps the same slots across timeline, wall and detail during a partial renewal', async t => {
  const h = runtime(t), s = personal(h), f = h.util('family'), view = renderer(h)
  const client = service().client('mother')
  connectPg(h, client)
  assert.ok(await f.sync())
  const paths = [1, 2, 3, 4].map(n => 'cloud://' + testCloudConfig.envId + '/anxinya/' + f.code() + '/anxinya-shot' + n + '.jpg')
  const id = s.saveRecord({ type: 'moment', day: h.util('date').dateKey(), time: '13:45', photos: paths })
  assert.ok(await f.sync())
  const signed = paths.map(f.mediaSource)
  const album = h.show('moments')
  const cells = () => view.render(album).filter(n => n.props.class === 'moment-photo')
  const wall = () => album.data.photoMonths[0].photos.map(cell => cell.src)
  const switchTo = value => view.find(album, n => n.dataset.view === value).fire()
  const tile = (kind, index) => view.find(album, n => n.props.class === kind && n.dataset.index === index)
  assert.deepEqual(cells().map(n => n.props.src), signed)
  assert.deepEqual(wall(), signed)
  t.mock.timers.setTime(Date.now() + 3600001)
  connectPg(h, client)
  const request = wx.request
  let partial = true
  wx.request = opts => {
    if (!partial || !opts.url.includes('/object/sign/')) return request(opts)
    return request({ ...opts, success(reply) {
      opts.success({ ...reply, data: reply.data.map(r => r.signedURL.endsWith('shot2.jpg') ? {} : r) })
    } })
  }
  const loading = switchTo('grid')
  assert.equal(album.data.photoLoading, true)
  assert.equal(album.data.photoMonths[0].count, 4)
  await loading
  const mixed = [signed[0], '', signed[2], signed[3]]
  assert.deepEqual(wall(), mixed)
  assert.deepEqual(album.data.rows[0].photos, mixed)
  assert.equal(cells().length, 3)
  let preview
  wx.previewImage = o => { preview = o }
  tile('photo-wall-cell', 2).fire()
  assert.deepEqual(preview, { current: signed[2], urls: mixed.filter(Boolean) })
  await switchTo('feed')
  assert.equal(cells().length, 3)
  preview = null
  tile('photo-cell', 2).fire()
  assert.deepEqual(preview, { current: signed[2], urls: mixed.filter(Boolean) })
  await tile('photo-cell', 1).fire()
  assert.equal(album.data.sheet, '')
  album.openDetail(id)
  assert.deepEqual(album.data.detailMoment.photos, mixed)
  partial = false
  await view.find(album, n => n.dataset.mode === 'detail' && n.dataset.index === 1).fire()
  assert.equal(album.data.sheet, 'detail')
  assert.deepEqual(album.data.detailMoment.photos, signed)
  album.closeSheet()
  assert.deepEqual(cells().map(n => n.props.src), signed)
  assert.deepEqual(wall(), signed)
  assert.deepEqual(s.baby().records[0].photos, paths)
})

test('a failed local thumbnail can fall back to its signed copy without changing the original', async t => {
  const h = runtime(t), s = personal(h), f = h.util('family')
  connectPg(h, service().client('mother'))
  const tmp = 'wxfile://tmp/photo.jpg'
  h.files.set(tmp, 'image')
  s.saveRecord({ type: 'moment', day: h.util('date').dateKey(), time: '13:45', photos: [tmp] })
  const local = s.baby().records[0].photos[0]
  assert.ok(await f.sync())
  const { id, photos } = s.baby().records[0]
  const rec = h.util('records')
  const signed = rec.photoCells(photos, id, new Set([local]))[0].src
  assert.ok(signed.startsWith(testCloudConfig.baseUrl + '/signed/'))
  assert.equal(rec.photoCells(photos, id, new Set([local, signed]))[0].src, '')
  assert.equal(f.mediaSource(photos[0]), local)
})

test('image errors share one bounded retry, never open the editor and preserve an unsaved caption', async t => {
  const h = runtime(t), s = personal(h), f = h.util('family'), view = renderer(h)
  const photos = assets.slice(0, 4)
  const id = s.saveRecord({ type: 'moment', day: h.util('date').dateKey(), time: '13:45', photos })
  const album = h.show('moments')
  let calls = 0
  f.sync = async () => { calls++; return false }
  const images = () => view.render(album).filter(n => n.props.class === 'moment-photo')
  await Promise.all(images().map(n => n.fire('error')))
  assert.equal(calls, 1)
  assert.equal(images().length, 4)
  images()[1].fire('error')
  assert.equal(images().length, 3)
  assert.equal(calls, 1)
  assert.equal(album.data.photoMonths[0].photos[1].src, '')
  album.switchAlbumView(tap({ view: 'grid' }))
  assert.equal(images().length, 3)
  await view.find(album, n => n.props.class === 'photo-wall-cell' && n.dataset.index === 1).fire()
  assert.equal(calls, 2)
  assert.equal(images().length, 4)
  assert.equal(album.data.sheet, '')
  album.openForm(id)
  album.field(change('只改了草稿', { field: 'text' }))
  images().at(-1).fire('error')
  await view.find(album, n => n.props.class === 'picked-cell' && n.dataset.index === 3).fire()
  assert.equal(album.data.sheet, 'compose')
  assert.equal(album.data.draft.text, '只改了草稿')
  assert.deepEqual(album.data.draft.photos, photos)
  assert.deepEqual(s.baby().records[0].photos, photos)
  assert.equal(s.baby().records[0].text, '')
})

test('a late photo retry cannot carry the prior gallery or draft into a new profile', async t => {
  const h = runtime(t), s = personal(h, '大宝'), f = h.util('family'), view = renderer(h)
  const id = s.saveRecord({ type: 'moment', day: h.util('date').dateKey(), time: '13:45', photos: assets.slice(0, 4) })
  const album = h.show('moments')
  album.openForm(id)
  let finish
  f.sync = () => new Promise(resolve => { finish = resolve })
  const retry = view.find(album, n => n.props.class === 'moment-photo').fire('error')
  assert.equal(album.data.photoLoading, true)
  personal(h, '二宝')
  album.refresh()
  finish(true)
  await retry
  assert.equal(album.data.babyName, '二宝')
  assert.equal(album.data.sheet, '')
  assert.equal(album.data.photoLoading, false)
  assert.deepEqual(album.data.rows, [])
  assert.deepEqual(album.data.picked, [])
  assert.deepEqual(album.data.photoMonths, [])
})
