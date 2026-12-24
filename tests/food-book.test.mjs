import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { runtime, personal, tap, change, mp } from './runtime.mjs'
import { renderer } from './templates.mjs'

function setup(t) {
  const h = runtime(t)
  personal(h)
  const p = h.show('meals')
  p.sectionTap(tap({ section: '饮食' }))
  p.wellOpen(tap({ category: 'food' }))
  const field = (field, v) => p.wellBookField(change(v, { field }))
  const create = (name = '妈妈的红豆奶') => {
    p.wellNewFood(tap({}))
    field('name', name)
    field('unit', 'ml')
    field('amount', '250')
    field('rate', '52')
  }
  return { p, h, field, create, w: h.util('wellness'), lib: h.util('food-book') }
}

test('WXML meal picker adds several items without saving, revises a portion and confirms the meal once', t => {
  const { h, p, w } = setup(t)
  const ui = renderer(h)
  const find = (cls, name) => ui.find(p, n => n.props.class?.split(' ').includes(cls)
    && (name == null || n.dataset.name === name))
  find('book-search').fire()
  find('book-pick', '米饭').fire()
  find('book-pick', '水煮蛋').fire()
  assert.equal(p.data.wellPreview.energy, '273')
  assert.equal(p.data.wellStep, 'search')
  find('book-pick', '水煮蛋').fire()
  assert.equal(p.data.wellPreview.energy, '195')
  find('book-main', '米饭').fire()
  ui.find(p, n => n.dataset.ratio === 0.5).fire()
  assert.equal(p.data.portionEnergy, '98')
  ui.find(p, n => n.dataset.more === true).fire()
  assert.equal(p.data.wellStep, 'search')
  assert.equal(p.data.wellSearch.results[0].selected.energy, '98')
  find('book-pick', '水煮蛋').fire()
  ui.find(p, n => n.text === '核对这餐').fire()
  assert.equal(w.personal().length, 0)
  ui.find(p, n => n.props.id === 'well-confirm').fire()
  assert.equal(w.personal().length, 1)
  assert.equal(p.data.wellSummary.eaten, '176')
  p.wellOpen(tap({ category: 'food' }))
  find('book-tile', '米饭').fire()
  assert.equal(p.data.wellPreview.energy, '98')
})

test('all built-in foods have local artwork and can be reached through one category or global search', t => {
  const { w, lib } = setup(t)
  const index = lib.index([], [])
  execFileSync(process.execPath, [mp + '../scripts/build-food-images.mjs', '--check'])
  const seen = []
  const sheets = new Set()
  const slots = new Set()
  for (const group of lib.groups.slice(2, -1)) {
    for (const row of lib.search(index, '', group, 3000).results) {
      seen.push(row.name)
      const { src, style } = row.art
      assert.equal(row.art, lib.artwork(row.name), row.name)
      assert.match(src, /^\/assets\/food\/[a-z]+\.jpg$/)
      const side = /\/(atlas|table)\.jpg$/.test(src) ? 6 : 8
      const [, width, height, left, top] = style.match(/^width:(\d+)%;height:(\d+)%;left:-(\d+)%;top:-(\d+)%$/) || []
      assert.equal(+width, side * 100, row.name)
      assert.equal(+height, +width, row.name)
      assert.ok([left, top].every(x => x % 100 === 0 && +x < +width), row.name)
      if (!sheets.has(src)) {
        const file = readFileSync(mp + src)
        assert.equal(file.readUInt16BE(0), 0xffd8, src)
        const frame = file.indexOf(Buffer.from([0xff, 0xc0, 0, 17, 8]))
        assert.ok(frame > 0, 'Expected a baseline RGB JPEG for ' + src)
        const pixels = file.readUInt16BE(frame + 5)
        assert.equal(pixels, file.readUInt16BE(frame + 7), src)
        assert.ok(pixels % side === 0 && pixels / side >= 52, src)
        sheets.add(src)
      }
      slots.add(src + style)
    }
  }
  assert.deepEqual(seen.sort(), [...w.names].sort())
  assert.ok(slots.size >= 933)
  // Browser builds can load arbitrary files from disk. Uploads must retain the
  // same complete set even when the compiler filters dynamically chosen assets.
  const project = JSON.parse(readFileSync(mp + '../project.config.json', 'utf8'))
  const folder = 'assets/food'
  assert.ok(project.packOptions.include.some(rule => rule.type === 'folder' && rule.value === folder))
  const files = readdirSync(mp + folder).map(name => '/' + folder + '/' + name)
  assert.deepEqual([...sheets].sort(), files.sort())
  const indexSource = readFileSync(mp + 'utils/food-images.js', 'utf8')
  for (const file of files) assert.ok(indexSource.includes(JSON.stringify(file)), file)
  const custom = lib.picture('外婆炖菜')
  assert.ok(!slots.has(custom.src + custom.style))
  assert.equal(lib.artwork('外婆炖菜'), undefined)
  assert.deepEqual(lib.picture('苹果', 'wxfile://mine'), { src: 'wxfile://mine', style: '', personal: true })
  for (const names of [
    ['北豆腐', '嫩豆腐', '豆腐皮'], ['白玉米', '玉米', '玉米笋', '玉米油'],
    ['猪肚', '猪腰', '猪心', '猪耳'], ['拿铁咖啡(无糖)', '美式咖啡(无糖)', '可乐'],
    ['红龙果(白肉)', '红龙果(红肉)']
  ]) {
    const pictures = names.map(lib.artwork)
    assert.ok(pictures.every(Boolean), names.join(','))
    assert.equal(new Set(pictures).size, names.length)
  }
  assert.equal(lib.search(index, '鸡蛋', '水果').results[0].name, '鸡蛋')
  assert.equal(lib.artwork('鸡蛋(白壳)'), lib.artwork('鸡蛋'))
  assert.notEqual(lib.artwork('鸡蛋面'), lib.artwork('鸡蛋'))
  assert.ok(lib.search(index, 'xlh', '常用').results.some(r => r.name === '西兰花'))
  assert.equal(lib.search(index, '不存在的拿手菜', '全部').count, 0)
})

test('an unavailable local sheet falls back once without affecting other sheets, custom photos or meal actions', t => {
  const { h, p, lib } = setup(t)
  const ui = renderer(h)
  p.wellFind()
  const rice = lib.artwork('米饭').src
  const image = ui.find(p, n => n.tag === 'image' && n.props.src === rice)
  assert.equal(image.props.webp, undefined)
  image.fire('error')
  const failed = p.data.foodImageErrors
  assert.deepEqual(Object.keys(failed), [rice])
  assert.equal(failed[rice][lib.artwork('米饭').slot], h.util('food-catalog').iconFor('米饭'))
  assert.ok(!ui.render(p).some(n => n.props.src === rice))
  const fallback = ui.find(p, n => n.tag === 'image' && n.props.src === h.util('food-catalog').iconFor('米饭') && n.props.mode === 'aspectFit')
  assert.equal(fallback.events.error, undefined)
  image.fire('error')
  p.foodImageError(tap({ src: 'wxfile://mine' }))
  assert.equal(p.data.foodImageErrors, failed)
  ui.find(p, n => n.props.class?.includes('book-pick') && n.dataset.name === '米饭').fire()
  assert.equal(p.data.wellPreview.energy, '195')
  p.wellFind(tap({ group: '水果' }))
  assert.ok(ui.render(p).some(n => n.props.src === lib.artwork('猕猴桃').src))
})

test('group, page and position survive the portion detour and searching is independent of group', t => {
  const { p } = setup(t)
  p.wellFind(tap({ group: '蔬菜' }))
  const first = p.data.wellSearch.results[0].name
  p.wellMore(tap({ delta: 24 }))
  const name = p.data.wellSearch.results[0].name
  assert.notEqual(first, name)
  p.wellScroll({ detail: { scrollTop: 276 } })
  p.wellPortion(tap({ name }))
  p.wellBack()
  assert.equal(p.data.wellSearch.start, 24)
  assert.equal(p.data.bookTop, 276)
  assert.equal(p.data.wellGroup, '蔬菜')
  p.wellSearchInput(change('香蕉'))
  p.wellPickFood(tap({ name: '香蕉' }))
  p.wellBack()
  p.wellFind(tap({ resume: true }))
  assert.equal(p.data.wellSearch.results[0].selected.energy, '89')
  p.wellSearchInput(change(''))
  assert.equal(p.data.wellSearch.results[0].name, first)
  assert.equal(p.data.bookTop, 0)
})

test('saving a local photo template does not log a meal or expose the photo in family or private rows', async t => {
  const { h, p, create, w, lib } = setup(t)
  create()
  await p.wellBookPhoto(tap({}))
  p.wellBookSave(tap({}))
  assert.equal(w.personal().length, 0)
  assert.equal(p.data.wellGroup, '我的食物')
  const row = lib.read(p.data.well)[0]
  assert.ok(h.files.has(row.photo))
  assert.equal(p.data.wellSearch.results[0].art.src, row.photo)
  assert.ok(!JSON.stringify(h.util('family').load()).includes(row.name))
  p.closeSheet()
  const after = h.reboot()
  const page = after.show('meals')
  page.wellOpen(tap({ category: 'food' }))
  page.wellFind(tap({ group: '我的食物' }))
  assert.equal(page.data.wellSearch.results[0].art.src, row.photo)
  page.wellPortion(tap({ name: row.name }))
  page.wellPortionField(tap({ ratio: 0.5 }))
  assert.equal(page.data.portion.amount, 125)
  page.wellApply(tap({}))
  page.wellSave()
  const saved = after.util('wellness').personal()[0]
  assert.equal(saved.items[0].amount, 125)
  assert.equal(saved.items[0].unit, 'ml')
  assert.ok(!JSON.stringify(saved).includes(row.photo))
  assert.equal(page.data.wellSummary.eaten, '65')
})

test('editing or removing a template releases its own photo and leaves meal snapshots intact', async t => {
  const { p, h, create, field, w, lib } = setup(t)
  create()
  await p.wellBookPhoto(tap({}))
  p.wellBookSave(tap({ add: 1 }))
  assert.equal(p.data.wellPreview.energy, '130')
  assert.equal(w.personal().length, 0)
  const draft = p.data.well
  const old = lib.read(draft)[0]
  p.wellSave()
  p.wellOpen(tap({ category: 'food' }))
  p.wellFind(tap({ group: '我的食物' }))
  p.wellNewFood(tap({ name: old.name }))
  field('rate', '60')
  await p.wellBookPhoto(tap({}))
  p.wellBookSave(tap({}))
  const current = lib.read(draft)[0]
  assert.equal(current.rate, 60)
  assert.equal(h.files.has(old.photo), false)
  assert.ok(h.files.has(current.photo))
  assert.throws(() => lib.change(draft, old, true), /已更新/)
  p.wellPickFood(tap({ name: old.name }))
  assert.equal(p.data.wellPreview.energy, '150')
  p.wellNewFood(tap({ name: old.name }))
  wx.showModal = o => o.success({ confirm: true })
  p.wellBookSave(tap({ remove: 1 }))
  assert.equal(h.files.has(current.photo), false)
  assert.equal(lib.read(draft).length, 0)
  assert.equal(p.data.well.items[0].rate, 60)
  assert.equal(w.personal()[0].items[0].rate, 52)
})

test('profile and member changes invalidate local library reads, drafts and pending photo choices', async t => {
  const { h, p, create, lib } = setup(t)
  const care = h.util('care')
  const baby = care.current().id
  create()
  p.wellBookSave(tap({}))
  const draft = p.data.well
  create('另一杯')
  const picker = new Promise(resolve => { wx.chooseMedia = resolve })
  const pending = p.wellBookPhoto(tap({}))
  const { success } = await picker
  care.create({ due: '2026-10-22', nickname: '孕期' })
  p.refresh()
  success({ tempFiles: [{ tempFilePath: 'wxfile://tmp/late.jpg' }] })
  await pending
  assert.deepEqual(p.data.bookEntry, {})
  assert.deepEqual(p.data.bookShortcuts, [])
  assert.throws(() => lib.read(draft), /档案/)
  p.wellOpen(tap({ category: 'food' }))
  assert.deepEqual(lib.read(p.data.well), [])
  care.select(baby)
  p.refresh()
  assert.equal(lib.read(draft).length, 1)
  h.util('family').addLocalMember({ role: '爸爸' })
  p.refresh()
  p.wellOpen(tap({ category: 'food' }))
  assert.deepEqual(lib.read(p.data.well), [])
  assert.throws(() => lib.change(draft, { name: '旧档案', amount: 100 }), /档案/)
})

test('invalid or duplicate templates and a failed local write never lose previous data', async t => {
  const { p, h, create, field, lib } = setup(t)
  const draft = p.data.well
  for (const [item, error] of [
    [{ name: '   ', amount: '20' }, /名称/],
    [{ name: '米饭', amount: '20' }, /同名/],
    [{ name: '私房菜', amount: 0 }, /份量/],
    [{ name: '私房菜', amount: '1', rate: '-5' }, /热量/]
  ]) assert.throws(() => lib.change(draft, item), error)
  create()
  field('rate', 0)
  p.wellBookSave(tap({}))
  const saved = lib.read(draft)
  assert.equal(saved[0].rate, 0)
  assert.throws(() => lib.change(draft, { name: saved[0].name, amount: 1 }), /已有/)
  create('新食物')
  await p.wellBookPhoto(tap({}))
  const files = [...h.files.keys()]
  const write = wx.setStorageSync
  wx.setStorageSync = () => { throw Error('quota') }
  p.wellBookSave(tap({ add: 1 }))
  wx.setStorageSync = write
  assert.match(p.data.wellInfo, /存储空间/)
  assert.deepEqual([...h.files.keys()], files)
  assert.deepEqual(lib.read(draft), saved)
  assert.equal(p.data.well.items.length, 0)
  assert.equal(p.data.wellStep, 'book')
  wx.showModal = o => o.success({ confirm: false })
  p.dismissWell()
  assert.equal(p.data.wellStep, 'book')
})

test('repeated servings show the one being removed and the fifty-item limit keeps the draft', t => {
  const { p, w } = setup(t)
  const items = [w.food('米饭', 75), w.food('米饭', 150)]
  while (items.length < 50) items.push(w.food('苹果', 100))
  w.save({ ...p.data.well, items })
  p.closeSheet()
  p.wellOpen(tap({ key: w.personal()[0].id }))
  p.wellFind()
  p.wellSearchInput(change('米饭'))
  assert.equal(p.data.wellSearch.results[0].selected.energy, '98')
  p.wellPickFood(tap({ name: '水煮蛋' }))
  assert.match(p.data.wellInfo, /50/)
  assert.equal(p.data.well.items.length, 50)
  p.wellPickFood(tap({ name: '米饭' }))
  assert.equal(p.data.well.items.length, 49)
  assert.equal(p.data.wellSearch.results[0].selected.energy, '195')
  assert.equal(w.personal()[0].items.length, 50)
})
