import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap, change } from './runtime.mjs'
import { renderer } from './templates.mjs'
import { connectPg, service, testHarnessUrl } from './cloud-runtime.mjs'
import serverJd from '../cloudfunctions/anxinya-sync/jd.js'

const sku = '100215958532'
const canonical = 'https://item.jd.com/' + sku + '.html'
const mobile = 'https://item.m.jd.com/product/' + sku + '.html'
const tracked = canonical + '?pcdk=synthetic-share-tracking-token'
const title = '新贝奶瓶消毒烘干一体机 蒸汽消毒机消毒柜婴儿奶瓶消毒器带烘干8035'
const html = '<title>' + title + '【图片 价格 品牌 评论】-京东</title><meta name="keywords" content="' + title + ', 京东"/>'

const gatewayPage = testHarnessUrl + '/api/v1/inventory/jd-page'
async function gateway(h, receive) {
  h.util('family').setForeground(false)
  connectPg(h, service().client('openid-a'))
  assert.equal(await h.util('family').sync(), true)
  wx.request = (o) => {
    assert.equal(o.url, gatewayPage)
    assert.equal(o.header.Authorization, 'Bearer fixture-access')
    assert.equal(o.method, 'POST')
    receive(o)
  }
}

test('a tracked JD URL, clipboard, keyboard confirmation, SKU and direct Save all fill the same PG inventory item', async (t) => {
  const h = runtime(t), s = personal(h), p = h.show('inventory'), view = renderer(h)
  const requests = []
  await gateway(h, (options) => requests.push(options))
  for (const entry of ['paste', 'clipboard', 'confirm', 'sku', 'save']) {
    p.itemEdit(tap({}))
    const input = view.find(p, (n) => n.events.confirm && n.tag === 'input')
    let importing
    if (entry === 'clipboard') {
      wx.setClipboardData({ data: tracked })
      importing = view.find(p, (n) => n.props.class === 'tool clipboard-paste').fire()
    } else if (entry === 'confirm') importing = input.fire('confirm', { value: tracked })
    else {
      input.fire('input', { value: entry === 'sku' ? sku : tracked })
      importing = entry === 'save' ? p.saveItem() : view.find(p, (n) => n.props.class === 'tool smart-paste').fire()
    }
    await new Promise(setImmediate)
    assert.equal(p.data.resolvingJd, true, entry)
    assert.equal(requests.length, 1)
    const req = requests.pop()
    assert.equal(req.data.url, mobile)
    req.success({ statusCode: 200, data: { body: html } })
    await importing
    assert.equal(p.data.resolvingJd, false, entry)
    const d = entry === 'save' ? s.baby().items[0] : p.data.itemDraft
    assert.deepEqual([d.platform, d.jdSku, d.url, d.brand, d.name, d.cat, d.size, d.unit, d.remaining],
      ['京东', sku, canonical, '新贝', '奶瓶消毒烘干一体机', '喂养器具', 1, '个', 1], entry)
    assert.equal(h.calls.toast.at(-1), entry === 'save' ? '物品已保存' : '已填入商品信息')
  }
})

test('JD resolvers clean SEO and entities, use keyword metadata for generic titles and validate each redirect', async (t) => {
  const h = runtime(t), cloud = h.util('cloud')
  const visited = []
  let response
  await gateway(h, (o) => {
    visited.push(o.data.url)
    o.success({ statusCode: 200, data: response(o.data.url) })
  })
  const resolvers = [
    (raw) => cloud.resolveJdProduct(raw),
    (raw) => serverJd.resolveJdProduct(raw, async (url) => {
      visited.push(url.href)
      return response(url.href)
    })
  ]
  for (const resolve of resolvers) {
    for (const body of [html, ...['302 Found', '京东(JD.COM)', ''].map((generic, index) =>
      '<title>' + generic + '</title><meta content="' + title + (index ? '，京东' : ', 京东') + '" name="keywords">')]) {
      response = () => ({ body })
      visited.length = 0
      assert.deepEqual(await resolve(tracked), { sku, url: canonical, title })
      assert.deepEqual(visited, [mobile])
    }
    response = () => ({ body: '<title>新贝 A&amp;B &quot;净&#39;【参数】｜京东商城</title>' })
    assert.equal((await resolve(mobile)).title, '新贝 A&B "净\'')
    const short = 'https://3.cn/short'
    for (const redirect of [
      { location: canonical },
      { body: '<title>302 Found</title><script>window.location.href="' + canonical + '"</script>' },
      { body: '<script>var product = {"wareId":"' + sku + '"}</script>' },
      { body: '<script>var product = {"skuId":' + sku + '}</script>' }
    ]) {
      visited.length = 0
      response = (url) => url === short ? redirect : { body: html }
      assert.deepEqual(await resolve(short), { sku, url: canonical, title })
      assert.deepEqual(visited, [short, mobile])
    }
    visited.length = 0
    response = () => ({ location: 'https://example.org/' + sku })
    for (const raw of ['https://3.cn.example.net/a', 'https://item.jd.com@example.org/a', 'https://3.cn:999/a', short]) {
      assert.deepEqual(await resolve(raw), { sku: '', url: '', title: '' })
    }
    assert.deepEqual(visited, [short])
  }
})

test('failed lookups show the SKU or link actually retained and stale requests leave newer imports alone', async (t) => {
  const h = runtime(t), p = h.show('inventory'), cloud = h.util('cloud')
  let request
  await gateway(h, (o) => { request = o })
  p.itemEdit(tap({}))
  const resolving = p.parseText(tracked)
  await new Promise(setImmediate)
  request.fail({})
  await resolving
  assert.equal(p.data.itemDraft.url, canonical)
  assert.equal(h.calls.toast.at(-1), '已识别京东 SKU ' + sku + '，请补充品牌名称')
  const short = 'https://u.jd.com/missing'
  const missing = p.parseText(short)
  await new Promise(setImmediate)
  request.success({ statusCode: 200, data: { body: '<title>京东(JD.COM)</title>' } })
  await missing
  assert.equal(p.data.itemDraft.url, short)
  assert.equal(h.calls.toast.at(-1), '已填入链接，请补充品牌名称')
  const stale = p.parseText(tracked)
  await p.parseText('【京东】https://3.cn/new 「贝亲 奶瓶300ml」')
  await new Promise(setImmediate)
  request.success({ statusCode: 200, data: { body: html } })
  await stale
  assert.equal(p.data.itemDraft.brand, '贝亲')
  const editing = p.parseText(tracked)
  p.itemField(change('自定义名称', { field: 'name' }))
  await new Promise(setImmediate)
  request.success({ statusCode: 200, data: { body: html } })
  await editing
  assert.equal(p.data.itemDraft.name, '自定义名称')
})

test('a gateway-relayed header-only redirect resolves once when Save is tapped during recognition', async (t) => {
  const h = runtime(t), s = personal(h), p = h.show('inventory')
  const urls = [], short = 'https://wqs.jd.com/share'
  let productRequest
  await gateway(h, (o) => {
    urls.push(o.data.url)
    if (o.data.url === short) return o.success({ statusCode: 200, data: { location: mobile } })
    productRequest = o
  })
  p.itemEdit(tap({}))
  p.importInput(change(short))
  const importing = p.paste()
  const firstSave = p.saveItem(), secondSave = p.saveItem()
  await new Promise(setImmediate)
  assert.deepEqual(urls, [short, mobile])
  productRequest.success({ statusCode: 200, data: { body: html } })
  await Promise.all([importing, firstSave, secondSave])
  assert.equal(s.baby().items.length, 1)
  assert.equal(s.baby().items[0].url, canonical)
  assert.equal(p.data.sheet, '')
})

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
  await gateway(h, ({ data, success }) => success({ statusCode: 200, data: data.url.includes('u.jd.com')
    ? { location: 'https://item.jd.com/10008888.html' } : { body: '<title>好奇 M码拉拉裤 68片</title>' } }))
  p.itemEdit(tap({}))
  await p.parseText('https://u.jd.com/xx')
  assert.equal(p.data.itemDraft.jdSku, '10008888')
  assert.equal(p.data.itemDraft.brand, '好奇')
  assert.equal(p.data.itemDraft.remaining, 68)
  wx.request = ({ fail }) => fail(Error('offline'))
  p.itemEdit(tap({}))
  await p.parseText('https://3.cn/xx')
  assert.equal(p.data.itemDraft.url, 'https://3.cn/xx')
  let resolve
  wx.request = ({ success }) => { resolve = success }
  const late = p.parseText('https://3.cn/yy')
  p.closeSheet()
  p.itemEdit(tap({}))
  await new Promise(setImmediate)
  resolve({ statusCode: 200, data: { body: '<title>旧结果</title>' } })
  await late
  assert.equal(p.data.itemDraft.name, '')
})

test('parseProduct auto-classifies strollers, bath gear, clothes with sizes, feeding gear, toys, brands and multi-packs', async (t) => {
  const h = runtime(t),
    s = personal(h),
    p = h.show('inventory'),
    { parseProduct: parse } = h.util('inventory')

  const cases = [
    [
      '【京东】https://3.cn/st1 「好孩子（gb）高景观婴儿推车 双向可坐可躺折叠婴儿车」 ¥1299',
      { brand: '好孩子', cat: '出行大件', unit: '辆', total: 1, price: 1299 }
    ],
    [
      '【京东】https://3.cn/st2 「Bugaboo Fox5 高景观推车」 ¥8999',
      { brand: 'Bugaboo', cat: '出行大件', unit: '辆', total: 1, price: 8999 }
    ],
    [
      '【淘宝】https://m.tb.cn/h.1 「Cybex 儿童安全座椅 0-4岁旋转提篮」 ¥3680',
      { brand: 'Cybex', cat: '出行大件', unit: '辆', total: 1, price: 3680 }
    ],
    [
      '【京东】https://3.cn/st3 「昆塔斯（Qtus）轻便溜娃神器手推车」',
      { brand: '昆塔斯', cat: '出行大件', unit: '辆', total: 1 }
    ],
    [
      '【京东】https://3.cn/st4 「逸乐途（elittle）婴儿背带腰凳 四季透气」',
      { brand: '逸乐途', cat: '出行大件', unit: '辆', total: 1 }
    ],
    [
      '【京东】https://3.cn/st5 「丸丫 多功能宝宝餐椅 折叠儿童吃饭椅」',
      { brand: '丸丫', cat: '出行大件', unit: '辆', total: 1 }
    ],
    [
      '【京东】https://3.cn/ba1 「babycare 婴儿折叠澡盆 新生儿大号浴盆带浴网」 ¥169',
      { brand: 'Babycare', cat: '洗浴日用', unit: '个', total: 1, price: 169 }
    ],
    [
      '【京东】https://3.cn/ba2 「全棉时代（Purcotton）纯棉纱布浴巾 2条装」 ¥118',
      { brand: '全棉时代', cat: '洗浴日用', size: 2, unit: '条', total: 2, price: 118 }
    ],
    [
      '【京东】https://3.cn/ba3 「贝亲（Pigeon）婴儿专用洗衣液 1000ml」 ¥49',
      { brand: '贝亲', cat: '洗浴日用', size: 1000, unit: 'ml', total: 1000, price: 49 }
    ],
    [
      '【京东】https://3.cn/cl1 「英氏（YeeHoO）婴儿纯棉连体衣 春秋哈衣 59码 2件装」 ¥158',
      { brand: '英氏', cat: '衣物床品', clothSize: '59码', size: 2, unit: '件', total: 2, price: 158 }
    ],
    [
      '【京东】https://3.cn/cl2 「童泰 新生儿和尚服蝴蝶衣 52码」 ¥45',
      { brand: '童泰', cat: '衣物床品', clothSize: '52码', unit: '件', total: 1, price: 45 }
    ],
    [
      '【京东】https://3.cn/cl3 「嫚熙（EMXEE）恒温分腿睡袋 80cm」 ¥239',
      { brand: '嫚熙', cat: '衣物床品', clothSize: '80码', unit: '件', total: 1, price: 239 }
    ],
    [
      '【京东】https://3.cn/cl4 「良良 婴儿定型枕头 隔尿垫套装 2条」',
      { brand: '良良', cat: '衣物床品', size: 2, unit: '条', total: 2 }
    ],
    [
      '【京东】https://3.cn/cl5 「可优比（KUB）实木婴儿床 拼接大床」',
      { brand: '可优比', cat: '衣物床品', unit: '件', total: 1 }
    ],
    [
      '【京东】https://3.cn/fd1 「布朗博士 防胀气玻璃奶瓶 240ml」',
      { brand: '布朗博士', cat: '喂养器具', size: 240, unit: 'ml', total: 240 }
    ],
    [
      '【京东】https://3.cn/fd2 「美德乐（Medela）双边电动吸奶器」',
      { brand: '美德乐', cat: '喂养器具', unit: '个', total: 1 }
    ],
    [
      '【京东】https://3.cn/fd3 「波咯咯 恒温调奶器温奶器消毒锅」',
      { brand: '波咯咯', cat: '喂养器具', unit: '个', total: 1 }
    ],
    [
      '【京东】https://3.cn/ty1 「新安怡（Avent）超软硅胶安抚奶嘴 2个装」',
      { brand: '新安怡', cat: '玩具早教', size: 2, unit: '个', total: 2 }
    ],
    [
      '【京东】https://3.cn/ty2 「蒂乐 新生儿黑白卡早教视觉激发卡 4盒」',
      { brand: '蒂乐', cat: '玩具早教', size: 4, unit: '盒', total: 4 }
    ],
    [
      '【京东】https://3.cn/ty3 「曼龙 婴儿XPE加厚爬行垫 1件」',
      { brand: '曼龙', cat: '玩具早教', size: 1, unit: '件', total: 1 }
    ],
    [
      '【京东】https://3.cn/ty4 「火火兔 早教故事机硅胶牙胶手摇铃绘本套装」',
      { brand: '火火兔', cat: '玩具早教', unit: '件', total: 1 }
    ],
    [
      '【京东】https://3.cn/mc1 「全棉时代 婴儿纯棉柔巾 100抽*6包」 ¥69.9',
      { brand: '全棉时代', cat: '洗护医药', size: 100, unit: '片', qty: 6, total: 600, price: 69.9 }
    ]
  ]

  for (const [raw, expected] of cases) {
    const actual = parse(raw)
    for (const [k, v] of Object.entries(expected)) {
      assert.equal(actual[k], v, `${raw} -> ${k}`)
    }
  }

  // Verify smart paste into inventory modal populates clothSize, qty & durable status cleanly
  p.itemEdit(tap({}))
  await p.parseText('【京东】https://3.cn/cl1 「英氏（YeeHoO）婴儿纯棉连体衣 春秋哈衣 59码 2件装」 ¥158')
  assert.deepEqual(
    [p.data.itemDraft.cat, p.data.itemDraft.brand, p.data.itemDraft.clothSize, p.data.itemDraft.size, p.data.itemDraft.unit, p.data.itemDraftConsumable],
    ['衣物床品', '英氏', '59码', 2, '件', false]
  )
  await p.saveItem()
  assert.equal(s.baby().items[0].clothSize, '59码')
  assert.equal(p.data.items[0].lowStock, false)
})
