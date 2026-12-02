import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap, change, choice } from './runtime.mjs'
import { renderer } from './templates.mjs'

test('category defaults update new stock, retain custom specs and preserve consumed stock on edit', async (t) => {
  const h = runtime(t), s = personal(h), p = h.show('inventory'), view = renderer(h)
  p.itemEdit(tap({}))
  p.qtyStep(tap({ by: 1 }))
  for (const [cat, size, unit] of [['纸尿裤', 68, '片'], ['洗护医药', 300, 'ml'], ['喂养器具', 1, '个'], ['奶粉', 800, 'g']]) {
    p.itemField(change(cat, { field: 'cat' }))
    const d = p.data.itemDraft
    assert.deepEqual([d.size, d.unit, d.remaining], [size, unit, 2 * size])
  }
  await p.parseText('【京东】https://3.cn/x 「世喜学饮杯」')
  assert.deepEqual([p.data.itemDraft.size, p.data.itemDraft.remaining], [1, 2])
  p.itemField(change(7, { field: 'size' }))
  p.itemField(change('洗护医药', { field: 'cat' }))
  assert.deepEqual([p.data.itemDraft.size, p.data.itemDraft.unit, p.data.itemDraft.remaining], [7, '个', 14])
  await p.parseText('【京东】https://3.cn/y 「宜婴纸尿裤」')
  assert.deepEqual([p.data.itemDraft.size, p.data.itemDraft.remaining], [7, 14])
  await p.parseText('【京东】https://3.cn/z 「宜婴纸尿裤 L码60片」')
  assert.deepEqual([p.data.itemDraft.size, p.data.itemDraft.unit, p.data.itemDraft.remaining], [60, '片', 120])
  p.itemField(change(98, { field: 'remaining' }))
  p.saveItem()
  p.itemEdit(tap({ id: s.baby().items[0].id }))
  assert.equal(p.data.moreFields, true)
  view.find(p, (n) => n.props.class === 'tool more-fields').fire()
  assert.ok(!view.render(p).some((n) => n.dataset.field === 'url'))
  p.itemField(change('喂养器具', { field: 'cat' }))
  assert.deepEqual([p.data.itemDraft.size, p.data.itemDraft.remaining], [60, 98])
  const parse = h.util('inventory').parseProduct
  assert.equal(parse('https://3.cn/x 「婴儿奶瓶高温消毒烘干一体机 多功能」').brand, '')
  for (const [name, brand, cat] of [['Ddrops维生素D3', 'Ddrops', '洗护医药'], ['小白熊辅食机', '小白熊', '喂养器具'],
    ['BioGaia益生菌', 'BioGaia', '洗护医药'], ['君乐宝一段奶粉', '君乐宝', '奶粉']]) {
    const parsed = parse('https://3.cn/x 「' + name + '」')
    assert.deepEqual([parsed.brand, parsed.cat], [brand, cat])
  }
})

test('inventory presets, quantity math, smart paste, clipboard, search, use, restock, edit and delete', async (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('inventory'),
    r = renderer(h)
  r.find(p, (n) => n.props.class === 'primary add-item').fire()
  p.preset(tap({ index: 0 }))
  p.qtyStep(tap({ by: 1 }))
  assert.equal(p.data.itemDraft.remaining, 1600)
  wx.setClipboardData({ data: '【爱他美一段奶粉】 https://shop.example/product/11 ￥aB123456￥' })
  await p.paste()
  assert.equal(p.data.itemDraft.url, 'https://shop.example/product/11')
  assert.equal(p.data.itemDraft.name, '爱他美一段奶粉')
  p.saveItem()
  const id = p.data.items[0].id
  p.action(tap({ id, action: 'open' }))
  assert.equal(p.data.items[0].label, '开封余 28 天')
  p.action(tap({ id, action: 'use' }))
  assert.equal(p.data.items[0].remaining, 1595.5)
  p.action(tap({ id, action: 'restock' }))
  p.restockChange(change(2))
  p.restockSave()
  assert.equal(p.data.items[0].qty, 4)
  assert.equal(p.data.items[0].remaining, 3195.5)
  p.action(tap({ id, action: 'buy' }))
  assert.equal(p.data.sheet, 'buy')
  assert.equal(h.calls.clipboard.at(-1), 'https://shop.example/product/11')
  p.itemEdit(tap({ id }))
  p.importInput(change('复制 ￥AbC8812￥'))
  await p.paste()
  p.itemField(change('主卧备用', { field: 'note' }))
  p.saveItem()
  p.action(tap({ id, action: 'buy' }))
  assert.equal(h.calls.clipboard.at(-1), '￥AbC8812￥')
  p.closeSheet()
  p.search(change('主卧'))
  assert.equal(p.data.items.length, 1)
  p.categoryTap(tap({ value: '纸尿裤' }))
  assert.equal(p.data.items.length, 0)
  p.categoryTap(tap({ value: '全部' }))
  p.search(change('不存在'))
  assert.equal(p.data.items.length, 0)
  p.search(change(''))
  p.action(tap({ id, action: 'delete' }))
  p.closeSheet()
  assert.equal(s.baby().items.length, 1)
  p.action(tap({ id, action: 'delete' }))
  p.deleteItem()
  assert.equal(p.data.items.length, 0)
})

test('opened formula countdown and diaper fit use the latest dated weight and the item packaging limit', (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('inventory')
  const rec = h.util('records'),
    date = h.util('date'),
    day = date.dateKey(),
    past = date.shift(day, -28)
  p.itemEdit(tap({}))
  p.preset(tap({ index: 0 }))
  p.itemField(change(true, { field: 'opened' }))
  p.itemField(change(past, { field: 'openDate' }))
  p.saveItem()
  assert.equal(p.data.items[0].label, '开封已满 28 天')
  assert.equal(p.data.items[0].warn, true)
  p.itemEdit(tap({}))
  p.preset(tap({ index: 2 }))
  p.saveItem()
  assert.equal(p.data.items[1].upgrade, false)
  s.saveRecord({ type: 'growth', day, time: '09:00', weight: 8.1 })
  s.saveRecord({ type: 'growth', day, time: '10:00', length: 58 })
  s.saveRecord({ ...rec.draft(s.baby(), 'growth', past), weight: 4.3 })
  p.refresh()
  assert.equal(p.data.latestWeight, 8.1)
  assert.equal(p.data.items[1].upgrade, true)
  p.itemEdit(tap({ id: p.data.items[1].id }))
  p.itemField(change(9, { field: 'maxWeight' }))
  p.saveItem()
  assert.equal(p.data.items[1].upgrade, false)
})

test('empty inventory formula registration round trip restores the bottle draft and consumes the new item', (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('home')
  p.openLog('bottle')
  let f = h.logger(p)
  f.choose(choice('milk', '配方奶'))
  f.choose(choice('ml', 150))
  f.newFormula()
  const inv = h.current()
  assert.equal(inv.route, 'pages/inventory/index')
  assert.equal(inv.data.sheet, 'item')
  inv.preset(tap({ index: 1 }))
  inv.saveItem()
  assert.equal(h.current(), p)
  f = h.logger(p)
  assert.equal(f.data.d.ml, 150)
  assert.equal(f.data.d.itemId, s.baby().items[0].id)
  f.save()
  assert.equal(s.baby().items[0].remaining, 778)
})

test('invalid item, failed stock operation and invalid sleep end leave the saved journal untouched', (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('inventory')
  p.itemEdit(tap({}))
  p.saveItem()
  assert.equal(p.data.sheet, 'item')
  assert.equal(s.baby().items.length, 0)
  p.preset(tap({ index: 0 }))
  p.itemField(change(2, { field: 'remaining' }))
  p.saveItem()
  const id = s.baby().items[0].id
  p.action(tap({ action: 'use', id }))
  assert.equal(s.baby().items[0].remaining, 2)
  assert.match(h.calls.toast.at(-1), /余量不足/)
  const home = h.show('home')
  home.openLog('sleep')
  const f = h.logger(home)
  f.choose(choice('mode', '手动补记'))
  f.picker(change('01:00', { field: 'endTime' }))
  f.save()
  assert.equal(s.baby().records.length, 0)
  assert.match(h.calls.toast.at(-1), /醒来时间/)
})

test('all 8 categories, botanical icons, category presets, clothing sizes and durable vs consumable low-stock rules work end to end', async (t) => {
  const fs = await import('node:fs')
  const h = runtime(t),
    s = personal(h),
    p = h.show('inventory'),
    r = renderer(h),
    inv = h.util('inventory'),
    icons = h.util('icons')

  const expectedCats = ['奶粉', '纸尿裤', '喂养器具', '洗护医药', '衣物床品', '出行大件', '洗浴日用', '玩具早教']
  assert.deepEqual(inv.categories, expectedCats)
  assert.deepEqual(inv.CATEGORIES, expectedCats)
  assert.deepEqual(inv.clothingSizes, ['52码', '59码', '66码', '73码', '80码', '90码'])

  for (const cat of expectedCats) {
    assert.ok(inv.specs[cat], cat)
    assert.ok(inv.visuals[cat], cat)
    assert.match(icons.art(inv.visuals[cat]), /^data:image\/svg\+xml;base64,/, cat)
    assert.ok(Array.isArray(inv.categoryPresets[cat]) && inv.categoryPresets[cat].length >= 5, cat)
  }
  for (const key of ['clothes', 'stroller', 'bath', 'toy', 'down', 'up']) {
    assert.match(icons.icon(key), /^data:image\/svg\+xml;base64,/, key)
  }

  // Verify zero crooked U+FE40 / U+FE3F vertical chevrons in inventory page & utils
  for (const rel of [
    'miniprogram/pages/inventory/index.wxml',
    'miniprogram/pages/inventory/index.js',
    'miniprogram/utils/inventory.js',
    'miniprogram/utils/icons.js'
  ]) {
    const src = fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8')
    assert.ok(!/[\ufe3f\ufe40]/.test(src), 'unexpected crooked chevron in ' + rel)
  }

  // 1) Register 1 辆 婴儿推车 via category preset chip (even without brand) -> durable, never lowStock
  p.itemEdit(tap({}))
  p.itemField(change('出行大件', { field: 'cat' }))
  assert.equal(p.data.itemDraftConsumable, false)
  assert.ok(p.data.catPresets.some((c) => c.label.includes('婴儿推车')))
  p.catPresetTap(tap({ index: 0 }))
  assert.deepEqual([p.data.itemDraft.name, p.data.itemDraft.unit, p.data.itemDraft.qty], ['高景观婴儿推车', '辆', 1])
  await p.saveItem()
  const stroller = p.data.items.find((i) => i.cat === '出行大件')
  assert.equal(stroller.consumable, false)
  assert.equal(stroller.lowStock, false)
  assert.equal(stroller.label, '待启用')

  // Mark stroller in-use and test durable quantity steppers
  p.action(tap({ id: stroller.id, action: 'open' }))
  assert.equal(p.data.items.find((i) => i.id === stroller.id).label, '在用')
  p.action(tap({ id: stroller.id, action: 'incQty' }))
  assert.equal(p.data.items.find((i) => i.id === stroller.id).qty, 2)
  p.action(tap({ id: stroller.id, action: 'decQty' }))
  assert.equal(p.data.items.find((i) => i.id === stroller.id).qty, 1)
  assert.equal(p.data.items.find((i) => i.id === stroller.id).lowStock, false)

  // 2) Register 1 个 婴儿折叠澡盆 -> durable, never lowStock
  p.itemEdit(tap({}))
  p.itemField(change('洗浴日用', { field: 'cat' }))
  p.catPresetTap(tap({ index: 0 }))
  p.itemField(change('Babycare', { field: 'brand' }))
  await p.saveItem()
  const tub = p.data.items.find((i) => i.cat === '洗浴日用')
  assert.equal(tub.name, '婴儿折叠澡盆')
  assert.equal(tub.consumable, false)
  assert.equal(tub.lowStock, false)

  // 3) Register 4 件 59码连体衣 (and test toggleable clothing size + search by size) -> durable, never lowStock
  p.itemEdit(tap({}))
  p.itemField(change('衣物床品', { field: 'cat' }))
  p.catPresetTap(tap({ index: 1 }))
  assert.equal(p.data.itemDraft.clothSize, '59码')
  p.clothSizeTap(tap({ size: '59码' }))
  assert.equal(p.data.itemDraft.clothSize, '')
  p.clothSizeTap(tap({ size: '59码' }))
  assert.equal(p.data.itemDraft.clothSize, '59码')
  p.itemField(change('英氏', { field: 'brand' }))
  p.itemField(change(4, { field: 'qty' }))
  await p.saveItem()
  const romper = p.data.items.find((i) => i.cat === '衣物床品')
  assert.deepEqual([romper.qty, romper.unit, romper.clothSize, romper.consumable, romper.lowStock], [4, '件', '59码', false, false])

  // Also test passing string clothing size directly into normalize() / saveItem()
  const hatId = s.saveItem({ cat: '衣物床品', brand: '童泰', name: '纯棉连体衣', size: '66码', qty: 1, unit: '件' })
  const hatDesc = inv.describe(s.baby().items.find((i) => i.id === hatId))
  assert.deepEqual([hatDesc.size, hatDesc.clothSize, hatDesc.consumable, hatDesc.lowStock], [1, '66码', false, false])

  // 4) Consumable items inside mixed categories (储奶袋 in 喂养器具, 洗衣液 in 洗浴日用, 耳温枪 durable in 洗护医药)
  assert.equal(inv.isConsumable({ cat: '喂养器具', name: '母乳储奶袋', unit: '片' }), true)
  assert.equal(inv.isConsumable({ cat: '喂养器具', name: 'PPSU奶瓶', unit: '个' }), false)
  assert.equal(inv.isConsumable({ cat: '洗浴日用', name: '婴儿专用洗衣液', unit: 'ml' }), true)
  assert.equal(inv.isConsumable({ cat: '洗浴日用', name: '奶瓶果蔬清洗剂', unit: 'ml' }), true)
  assert.equal(inv.isConsumable({ cat: '洗护医药', name: '博朗耳温枪体温计', unit: '个' }), false)
  assert.equal(inv.isConsumable({ cat: '洗护医药', name: '婴儿吸鼻器', unit: '个' }), false)
  assert.equal(inv.isConsumable({ cat: '洗护医药', name: '婴儿润肤乳', unit: 'ml' }), true)
  assert.equal(inv.isConsumable({ cat: '玩具早教', name: '黑白视觉激发卡', unit: '盒' }), false)

  // Low stock triggers for low consumables, never for 1-unit durables unless minStock > 0 and remaining <= 0
  const lowDiaper = inv.describe({ cat: '纸尿裤', brand: '好奇', name: '纸尿裤', size: 68, qty: 1, remaining: 5, unit: '片' })
  assert.equal(lowDiaper.lowStock, true)
  const earThermometer = inv.describe({ cat: '洗护医药', brand: '博朗', name: '耳温枪', size: 1, qty: 1, remaining: 1, unit: '个' })
  assert.equal(earThermometer.consumable, false)
  assert.equal(earThermometer.lowStock, false)
  const retiredWithAlert = inv.describe({ cat: '衣物床品', name: '隔尿垫', size: 1, qty: 1, remaining: 0, minStock: 1, unit: '条' })
  assert.equal(retiredWithAlert.lowStock, true)

  // Search by clothing size & category counts
  p.refresh()
  const clothesTab = p.data.categoryTabs.find((c) => c.name === '衣物床品')
  assert.equal(clothesTab.count, 2)
  p.search(change('59码'))
  assert.equal(p.data.items.length, 1)
  assert.equal(p.data.items[0].id, romper.id)
  assert.ok(r.find(p, (n) => n.props.class === 'badge size-badge'))
  p.clearSearch()
  assert.equal(p.data.query, '')
  assert.equal(p.data.items.length, 4)

  // Cross-stack AI proposal round-trip: agent-journal preserves clothSize/clothingSize, optional brand, consumable & minStock
  const journal = h.util('agent-journal')
  const target = journal.journalTarget()
  const { actions, notice } = journal.replyCards([
    {
      type: 'inventory',
      title: '连体衣登记',
      fields: { cat: '衣物床品', name: '四季纯棉连体衣', clothingSize: '73码', qty: 3, size: 1, unit: '件', consumable: false }
    },
    {
      type: 'inventory',
      title: '棉柔巾登记',
      fields: { cat: '洗护医药', brand: '全棉时代', name: '纯棉柔巾', qty: 6, size: 1, unit: '包', minStock: 2, consumable: true }
    }
  ], target, Date.now(), 'reply-inv')
  assert.equal(notice, '')
  assert.equal(actions.length, 2)
  assert.match(actions[0].detail, /73码/)
  const clothesItemId = journal.commitAction(actions[0])
  const savedClothes = inv.describe(s.baby().items.find((i) => i.id === clothesItemId))
  assert.deepEqual([savedClothes.clothSize, savedClothes.brand, savedClothes.consumable, savedClothes.lowStock], ['73码', '', false, false])
  const tissueItemId = journal.commitAction(actions[1])
  const savedTissue = inv.describe(s.baby().items.find((i) => i.id === tissueItemId))
  assert.deepEqual([savedTissue.minStock, savedTissue.consumable, savedTissue.lowStock], [2, true, false])
  const ctx = journal.babyContext(s.baby(), target.day)
  assert.equal(ctx.inventory.find((i) => i.id === clothesItemId).clothSize, '73码')
  assert.equal(ctx.inventory.find((i) => i.id === tissueItemId).minStock, 2)
})

test('non-formula fallback, postpartum & smart-care classification, and durable vessel stepper labels', async (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('inventory'),
    inv = h.util('inventory')

  // Unrecognized non-formula item on a fresh draft NEVER stays stuck on 奶粉 800g
  p.itemEdit(tap({}))
  assert.equal(p.data.itemDraft.cat, '奶粉')
  await p.parseText('【京东】https://item.jd.com/888888.html 「公牛新国标分控插座」')
  assert.deepEqual(
    [p.data.itemDraft.cat, p.data.itemDraft.brand, p.data.itemDraft.size, p.data.itemDraft.unit, p.data.itemDraftConsumable],
    ['洗浴日用', '公牛', 1, '个', false]
  )
  await p.saveItem()
  assert.equal(s.baby().items.length, 1)
  assert.equal(s.baby().items[0].cat, '洗浴日用')

  // Unrecognized item when user pre-selected a specific non-formula tab keeps that tab
  p.categoryTap(tap({ value: '玩具早教' }))
  p.itemEdit(tap({}))
  assert.equal(p.data.itemDraft.cat, '玩具早教')
  await p.parseText('【京东】https://item.jd.com/777777.html 「晨光儿童成长纪念册」')
  assert.deepEqual([p.data.itemDraft.cat, p.data.itemDraft.size, p.data.itemDraft.unit], ['玩具早教', 1, '件'])
  p.closeSheet()
  p.categoryTap(tap({ value: '全部' }))

  // normalize() without explicit cat also falls back non-formula names away from 奶粉
  const norm = inv.normalize({ name: '桌面收纳盒' })
  assert.deepEqual([norm.cat, norm.size, norm.unit, norm.consumable], ['洗浴日用', 1, '个', false])

  // Maternal/postpartum & smart-care items classify accurately with proper consumable flags and units
  p.itemEdit(tap({}))
  await p.parseText('【京东】https://item.jd.com/666666.html 「博朗耳温枪IRT6520」')
  assert.deepEqual(
    [p.data.itemDraft.cat, p.data.itemDraft.brand, p.data.itemDraft.size, p.data.itemDraft.unit, p.data.itemDraftConsumable],
    ['洗护医药', '博朗', 1, '个', false]
  )
  p.closeSheet()

  for (const [raw, cat, unit, consumable] of [
    ['【京东】https://3.cn/a 「兰思诺一次性防溢乳垫 100片」', '喂养器具', '片', true],
    ['【京东】https://3.cn/b 「十月结晶产妇产褥垫护理垫 10片」', '洗护医药', '片', true],
    ['【京东】https://3.cn/c 「全棉时代纯棉一次性内裤 5条」', '洗护医药', '条', true],
    ['【京东】https://3.cn/d 「美德乐纯羊脂膏乳头霜 37g」', '洗护医药', 'g', true],
    ['【京东】https://3.cn/e 「嫚熙无钢圈哺乳文胸」', '衣物床品', '件', false],
    ['【京东】https://3.cn/f 「袋鼠妈妈产后收腹带」', '衣物床品', '件', false],
    ['【京东】https://3.cn/g 「费雪婴儿安抚电动摇椅」', '出行大件', '台', false],
    ['【京东】https://3.cn/h 「米家智能温湿度计3」', '洗浴日用', '个', false]
  ]) {
    const parsed = inv.parseProduct(raw)
    assert.deepEqual([parsed.cat, parsed.unit, inv.isConsumable(parsed)], [cat, unit, consumable], raw)
  }

  // Durable glass bottle with 160ml capacity toasts 件 instead of ml when stepping quantity
  const bottleId = s.saveItem({ cat: '喂养器具', brand: '贝亲', name: '防胀气玻璃奶瓶160ml', size: 160, unit: 'ml', qty: 1 })
  p.refresh()
  p.action(tap({ id: bottleId, action: 'incQty' }))
  assert.equal(h.calls.toast.at(-1), '数量已更新为 2 件')
})

test('Inventory uses a compact single-line search and add-item toolbar without a redundant h1 page title', (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('inventory'),
    r = renderer(h)
  s.saveItem({ cat: '纸尿裤', brand: '好奇', name: '皇家御裤', diaperSize: 'NB', size: 68, unit: '片', qty: 1 })
  s.saveItem({ cat: '喂养器具', brand: '贝亲', name: '玻璃奶瓶', size: 1, unit: '个', qty: 1 })
  p.refresh()

  for (const large of [false, true]) {
    p.setMode({ detail: { large } })
    const nodes = r.render(p)
    assert.equal(nodes.some((n) => /\b(?:h1|page-title)\b/.test(n.props.class || '')), false)
    assert.equal(nodes.some((n) => n.tag === 'text' && n.text === '物品登记'), false)
    assert.ok(nodes.some((n) => n.props.class === 'page-toolbar'))
    assert.ok(nodes.some((n) => n.props.class === 'search'))
    const addBtn = nodes.find((n) => n.props.class === 'primary add-item')
    assert.equal(addBtn.text, '＋ 登记')
    assert.equal(addBtn.props['aria-label'], '登记物品')
  }

  const input = r.find(p, (n) => n.tag === 'input' && n.props.placeholder === '搜索物品名称、品牌、尺码')
  input.fire('input', { value: 'NB' })
  assert.equal(p.data.items.length, 1)
  assert.equal(p.data.items[0].brand, '好奇')
  r.find(p, (n) => n.props.class?.includes('search-clear')).fire()
  assert.equal(p.data.query, '')
  assert.equal(p.data.items.length, 2)

  r.find(p, (n) => n.props.class === 'primary add-item').fire()
  assert.equal(p.data.sheet, 'item')
  assert.equal(p.data.sheetTitle, '登记物品')
  p.closeSheet()
})
