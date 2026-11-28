import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap, change } from './runtime.mjs'
import { renderer } from './templates.mjs'

test('JD share title, SKU variants, quoted/trailing copy, brands, category, pack size, diaper size, price and tokens', (t) => {
  const h = runtime(t),
    { parseProduct: parse, jdExample } = h.util('inventory')
  const formula = parse(jdExample)
  assert.equal(formula.platform, '京东')
  assert.equal(formula.name, '德国爱他美（Aptamil）卓傲1段 婴儿配方奶粉 800g')
  assert.deepEqual([formula.brand, formula.cat, formula.size, formula.unit], ['爱他美', '奶粉', 800, 'g'])
  for (const raw of [
    'https://item.jd.com/100012345678.html',
    '100012345678',
    'https://item.m.jd.com/product/100012345678.html',
    'https://x.jd.com/p?wareId=100012345678',
    'https://x.jd.com/p?sku=100012345678',
    'wareId=100012345678',
    'sku=100012345678'
  ])
    assert.equal(parse(raw).jdSku, '100012345678', raw)
  assert.equal(parse('https://item.m.jd.com/product/10008888.html').jdSku, '10008888')
  assert.equal(parse('https://item.jd.com/12345678901234567.html').jdSku, '')
  const diaper = parse('【京东】https://u.jd.com/short 『好奇 小森林纸尿裤XXL码68片』 ¥298')
  assert.deepEqual(
    [diaper.cat, diaper.diaperSize, diaper.size, diaper.unit, diaper.price],
    ['纸尿裤', 'XXL', 68, '片', 298]
  )
  const pills = parse('【京东】https://3.cn/a 星鲨 维生素D3 36粒 ￥298.5 点击链接直接打开')
  assert.deepEqual(
    [pills.brand, pills.cat, pills.size, pills.unit, pills.price],
    ['星鲨', '洗护医药', 36, '粒', 298.5]
  )
  assert.equal(parse('【京东】18:/！ABCD1234！').url, '18:/！ABCD1234！')
  assert.equal(parse('【京东】￥AbCd1234￥').platform, '京东')
  assert.equal(parse('https://3.cn/short').name, '')
  const bottle = parse('https://m.jingxi.com/p 「可可家（新）奶瓶 300ml」 298元')
  assert.deepEqual(
    [bottle.platform, bottle.brand, bottle.cat, bottle.unit, bottle.price],
    ['京东', '可可家', '喂养器具', 'ml', 298]
  )
  for (const [raw, platform] of [
    ['【天猫】https://m.tb.cn/a 「贝亲 奶瓶」', '淘宝'],
    ['https://item.taobao.com/a', '淘宝'],
    ['￥aB123456￥', '淘宝'],
    ['https://mobile.yangkeduo.com/p', '拼多多'],
    ['https://item.jd.com.example.org/123', '电商']
  ])
    assert.equal(parse(raw).platform, platform)
})
test('clipboard import replaces previous text, infers editable fields and shows the JD badge, native SKU route and copy fallbacks', async (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('inventory'),
    r = renderer(h)
  p.itemEdit(tap({}))
  p.importInput(change('旧文案'))
  wx.setClipboardData({
    data: '【京东】https://item.m.jd.com/product/10008888.html 「贝亲 奶瓶300ml」 ￥79'
  })
  await r.find(p, (n) => n.props.class === 'tool clipboard-paste').fire()
  await new Promise(setImmediate)
  const d = p.data.itemDraft
  assert.deepEqual(
    [d.brand, d.cat, d.size, d.unit, d.remaining, d.price],
    ['贝亲', '喂养器具', 300, 'ml', 300, 79]
  )
  p.saveItem()
  const i = s.baby().items[0]
  assert.equal(i.jdSku, '10008888')
  assert.ok(r.find(p, (n) => n.props.class === 'badge jd-badge'))
  p.action(tap({ id: i.id, action: 'buy' }))
  let last
  wx.navigateToMiniProgram = (o) => {
    last = o
  }
  r.find(p, (n) => n.props.class === 'primary open-jd').fire()
  assert.equal(last.appId, 'wx91d27dbf599dff74')
  assert.equal(last.path, 'pages/item/detail/detail?sku=10008888')
  last.fail({ errMsg: 'cancel' })
  assert.equal(h.calls.clipboard.at(-1), i.url)
  assert.match(h.calls.toast.at(-1), /链接已复制/)
  delete wx.navigateToMiniProgram
  p.openJd()
  assert.equal(h.calls.clipboard.at(-1), i.url)
  p.itemEdit(tap({ id: i.id }))
  await p.parseText('【京东】￥AbCd1234￥')
  p.saveItem()
  p.action(tap({ id: i.id, action: 'buy' }))
  wx.navigateToMiniProgram = (o) => {
    last = o
  }
  p.openJd()
  assert.equal(last.path, 'pages/index/index')
  p.copyLink()
  assert.equal(h.calls.clipboard.at(-1), '￥AbCd1234￥')
})
test('bare JD links resolve through the cloud when available and remain usable locally or after closing the sheet', async (t) => {
  const h = runtime(t),
    p = h.show('inventory')
  wx.cloud = {
    init() {},
    async callFunction(o) {
      assert.equal(o.data.action, 'resolveJdProduct')
      return {
        result: { sku: '10008888', title: '好奇 M码拉拉裤 68片', url: 'https://item.jd.com/10008888.html' }
      }
    }
  }
  h.util('cloud').init()
  p.itemEdit(tap({}))
  await p.parseText('https://u.jd.com/xx')
  assert.equal(p.data.itemDraft.jdSku, '10008888')
  assert.equal(p.data.itemDraft.brand, '好奇')
  assert.equal(p.data.itemDraft.remaining, 68)
  wx.cloud.callFunction = async () => {
    throw Error('offline')
  }
  p.itemEdit(tap({}))
  await p.parseText('https://3.cn/xx')
  assert.equal(p.data.itemDraft.url, 'https://3.cn/xx')
  let resolve
  wx.cloud.callFunction = () =>
    new Promise((r) => {
      resolve = r
    })
  const late = p.parseText('https://3.cn/yy')
  p.closeSheet()
  p.itemEdit(tap({}))
  resolve({ result: { sku: '10008888', title: '旧结果' } })
  await late
  assert.equal(p.data.itemDraft.name, '')
})
