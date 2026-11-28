import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap, change, choice } from './runtime.mjs'
import { renderer } from './templates.mjs'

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
  s.saveRecord({ ...rec.draft(s.baby(), 'growth', day), weight: 8.1 })
  s.saveRecord({ ...rec.draft(s.baby(), 'growth', past), weight: 4.3 })
  p.refresh()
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
