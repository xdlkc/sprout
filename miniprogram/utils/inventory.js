const { dateKey, days, round, validDay } = require('./date')
const { canonical, skuOf } = require('./jd-html')
const specs = {
  奶粉: { size: 800, unit: 'g' },
  纸尿裤: { size: 68, unit: '片' },
  洗护医药: { size: 300, unit: 'ml' },
  喂养器具: { size: 1, unit: '个' }
}
const categories = Object.keys(specs)
const diapers = ['NB', 'S', 'M', 'L', 'XL', 'XXL']
const presets = [
  {
    cat: '奶粉',
    brand: '爱他美',
    name: '1段配方奶粉',
    size: 800,
    unit: 'g',
    ratio: 30,
    scoop: 4.5,
    temp: ''
  },
  {
    cat: '奶粉',
    brand: '皇家美素佳儿',
    name: '1段配方奶粉',
    size: 800,
    unit: 'g',
    ratio: 30,
    scoop: 4.4,
    temp: ''
  },
  {
    cat: '纸尿裤',
    brand: '好奇',
    name: '小森林纸尿裤',
    size: 68,
    unit: '片',
    diaperSize: 'S',
    maxWeight: 8
  },
  { cat: '洗护医药', brand: '妙思乐', name: '润肤乳', size: 300, unit: 'ml' }
]
const visuals = { 奶粉: 'tin', 纸尿裤: 'pack', 洗护医药: 'lotion', 喂养器具: 'bottle' }
function blank() {
  return {
    cat: '奶粉',
    brand: '',
    name: '',
    ...specs.奶粉,
    ratio: 30,
    scoop: 4.5,
    temp: '',
    qty: 1,
    remaining: specs.奶粉.size,
    opened: false,
    openDate: '',
    url: '',
    price: '',
    note: '',
    diaperSize: 'S',
    maxWeight: 8
  }
}
function number(value, lo, hi, label) {
  const n = Number(value)
  if (value === '' || value == null || !Number.isFinite(n) || n < lo || n > hi)
    throw Error('请检查' + label)
  return n
}
const brands = [
  '爱他美', '皇家美素佳儿', '美素佳儿', '飞鹤', '合生元', 'a2', '惠氏', '雅培', '雀巢',
  '好奇', '帮宝适', '大王', '尤妮佳', '一级帮', 'Babycare', '妙思乐', '贝亲', '星鲨', '童年故事',
  '新贝', '小白熊', '波咯咯', '世喜', '十月结晶', '嫚熙', '子初', '良良', '可优比', '好孩子',
  '秋田满满', '英氏', '小鹿蓝蓝', '海龟爸爸', '戴可思', '松达', '郁美净', '丝塔芙', '艾惟诺',
  '顺峰宝宝', '拜耳', 'Bepanthen', 'Ddrops', 'BioGaia', '君乐宝', '伊利', '金领冠', '佳贝艾特',
  '蓝河', '喜宝', 'HiPP', '露安适', '碧芭宝贝', '宜婴', '安儿乐', 'NUK', '新安怡', '布朗博士',
  '兰思诺', '美德乐', '科巢', '孕贝', '全棉时代'
]
const productNoun = /奶瓶|纸尿裤|拉拉裤|奶粉|消毒|湿巾|面霜/
const jdExample = '【京东】https://3.cn/2-abcXYZ 「德国爱他美（Aptamil）卓傲1段 婴儿配方奶粉 800g」 点击链接直接打开'
function parseProduct(raw) {
  const text = String(raw || '').trim()
  const link = text.match(/https?:\/\/[^\s，。；【】《》「」『』<>）)"'！￥]+|(?:^|\s)((?:item(?:\.m)?\.jd\.com|3\.cn|u\.jd\.com|(?:www\.)?jingxi\.com)\/[^\s「」『』，。]+)/i)
  let url = link ? (link[1] ? 'https://' + link[1] : link[0]).replace(/[.,;!]+$/, '') : ''
  const host = (url.match(/^https?:\/\/([a-z\d.-]+)(?=[/?#]|$)/i) || [])[1] || ''
  const marker = /^(?:京东(?:商城)?|淘宝(?:网)?|天猫(?:超市)?|拼多多)$/i
  const jdToken = text.match(/(?:\d{1,3}[:：]\/\s*)?[！!]([A-Za-z0-9_-]{4,40})[！!]/)
  const token = jdToken || text.match(/([$￥¥€₴₤₳₵₲₭₽])([A-Za-z0-9_-]{4,40})\1/)
  const bare = text.match(/^(?:JD\s*)?(?:SKU\s*[:：=]?\s*)?(\d{6,16})$/i)
  const param = text.match(/[?&\s](?:wareId|sku)=(\d{6,16})(?!\d)|^(?:wareId|sku)=(\d{6,16})$/i)
  const jdHost = /(?:^|\.)(?:jd\.com|3\.cn|jingxi\.com)$/i.test(host) || /^item\.m\.jd\.hk$/i.test(host)
  const jd = jdHost || /【京东(?:商城)?】/.test(text) ||
    !!bare || !!jdToken || (!!param && !url)
  const jdSku = jdHost ? skuOf(url) : (!url && (bare?.[1] || param?.[1] || param?.[2])) || ''
  const platform = jd ? '京东' : /(?:^|\.)(?:yangkeduo\.com|pinduoduo\.com|pdd\.cn)$/i.test(host) || /【拼多多】/.test(text)
    ? '拼多多' : /(?:^|\.)(?:taobao\.com|tmall\.com|tb\.cn)$/i.test(host) || /【(?:淘宝|天猫).*?】/.test(text) || (!host && token)
      ? '淘宝' : url ? '电商' : ''
  const quoted = text.match(/[「『《]([^」』》]+)[」』》]/)
  let name = quoted ? quoted[1].trim() : ''
  if (!name) {
    const brackets = text.match(/【[^】]+】/g) || []
    name = brackets.map((s) => s.slice(1, -1).trim()).find((s) => !marker.test(s)) || ''
  }
  if (!name && (link || token)) {
    name = text.replace(link ? link[0] : '\u0000', ' ').replace(token ? token[0] : '\u0000', ' ')
      .replace(/【(?:京东(?:商城)?|淘宝(?:网)?|天猫(?:超市)?|拼多多)】/g, ' ')
      .replace(/(?:点击链接|复制(?:本条|这条|此|打开|链接|口令)|打开(?:京东|手机淘宝)|立即抢购).*$/, '')
      .replace(/^[\s:：/！!]+|[\s:：/！!]+$/g, '').trim()
      .replace(/\s+(?:[¥￥]\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*元)$/, '').trim()
    if (/^(?:复制|链接|口令|分享|购买)$/.test(name)) name = ''
  }
  const title = name.toLowerCase()
  const prefix = brands.find((v) => title.startsWith(v.toLowerCase()))
  const candidate = (name.match(/^([^\s（(【]{1,20})(?=[\s（(])/) || [])[1] || ''
  const brand = prefix || brands.find((v) => title.includes(v.toLowerCase())) ||
    (productNoun.test(candidate) ? '' : candidate)
  const cat = /纸尿裤|拉拉裤|尿不湿/.test(name) ? '纸尿裤'
    : /奶瓶|奶嘴|吸奶器|温奶|暖奶|调奶|消毒|烘干|储奶|辅食机|辅食碗|学饮杯|保温杯|奶刷/.test(name) ? '喂养器具'
    : /奶粉|配方奶|[一二三四1-4]段/.test(name) ? '奶粉'
    : /润肤|霜|乳|护臀|湿巾|棉柔巾|棉签|洗发|沐浴|抚触油|退热贴|体温计|吸鼻器|生理盐水|维生素|D3|AD|益生菌|乳糖酶|DHA/i.test(name) ? '洗护医药' : ''
  const size = name.match(/(\d+(?:\.\d+)?)\s*(ml|g|毫升|克|片|粒|个|次)(?![a-z])/i)
  const diaper = cat === '纸尿裤' && name.match(/(?:^|[^A-Za-z])(XXL|XL|NB|S|M|L)(?=[^A-Za-z]|$)/i)
  const priceText = text.replace(url || '\u0000', '').replace(token ? token[0] : '\u0000', '')
  const price = priceText.match(/[¥￥]\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*元/)
  if (prefix && (jd || quoted || !/【[^】]+】/.test(text))) {
    const rest = name.slice(prefix.length).trim()
    const first = rest.split(/\s+/)[0]
    const noun = first.match(productNoun)
    name = noun && rest.slice(first.length).includes(noun[0]) ? first : (rest || name).slice(0, 36).trim()
  }
  url = canonical(jdSku) || url || (token ? token[0] : '')
  return { url, platform, jdSku, name, brand, ...(cat ? { cat } : {}),
    ...(size ? { size: Number(size[1]), unit: ({ '毫升': 'ml', '克': 'g' })[size[2]] || size[2].toLowerCase() } : {}),
    ...(diaper ? { diaperSize: diaper[1].toUpperCase() } : {}),
    ...(price ? { price: Number(price[1] || price[2]) } : {}) }
}
function purchase(item) {
  const p = parseProduct(item.url)
  return { platform: item.platform === '京东' ? '京东' : p.platform || item.platform || '',
    jdSku: p.jdSku || item.jdSku || '' }
}
function normalize(input, previous) {
  const i = { ...blank(), ...input }
  i.brand = i.brand.trim()
  i.name = i.name.trim()
  if (!i.name || !i.brand) throw Error('请填写品牌和名称')
  if (!categories.includes(i.cat)) throw Error('请选择品类')
  i.size = number(i.size, 0.1, 1000000, '单件规格')
  i.qty = number(i.qty, 1, 9999, '件数')
  if (!Number.isInteger(i.qty)) throw Error('件数须为整数')
  i.remaining = round(
    number(
      i.remaining,
      0,
      Math.max(round(i.size * i.qty, 2), previous ? previous.remaining : 0),
      '当前余量'
    ),
    2
  )
  if (i.cat === '奶粉') {
    i.unit = 'g'
    i.ratio = number(i.ratio, 0.1, 1000, '每勺水量')
    i.scoop = number(i.scoop, 0.1, 100, '每勺克数')
    if (i.temp !== '') i.temp = number(i.temp, 1, 100, '温度')
  }
  if (i.cat === '纸尿裤') i.maxWeight = number(i.maxWeight, 1, 50, '包装体重上限')
  i.openDate = i.opened ? i.openDate : ''
  if (i.opened && (!validDay(i.openDate) || i.openDate > dateKey())) throw Error('请检查开封日期')
  if (i.price !== '') i.price = number(i.price, 0, 1000000, '购买价')
  i.url = i.url.trim()
  const parsed = parseProduct(i.url)
  if (i.url && !parsed.url) throw Error('请填写购买链接或口令')
  if (i.url) i.url = parsed.url
  Object.assign(i, i.url ? purchase(i) : { platform: '', jdSku: '' })
  if (i.jdSku) i.url = canonical(i.jdSku) || i.url
  return i
}
function describe(i, weight, day = dateKey()) {
  const age = i.openDate ? Math.max(0, days(i.openDate, day)) : 0
  const left = 28 - age
  const label = i.openDate
    ? i.cat === '奶粉'
      ? left > 0
        ? '开封余 ' + left + ' 天'
        : '开封已满 28 天'
      : '已开封 ' + age + ' 天'
    : '点此开罐'
  // A historical refund after a manual recount may exceed the nominal pack capacity.
  const capacity = Math.max(round(i.qty * i.size, 2), i.remaining)
  return {
    ...i,
    ...purchase(i),
    capacity,
    percent: (i.remaining * 100) / capacity,
    label,
    warn: i.cat === '奶粉' && Boolean(i.openDate) && left <= 3,
    visual: visuals[i.cat],
    upgrade: i.cat === '纸尿裤' && Boolean(weight && i.maxWeight && weight >= i.maxWeight)
  }
}
module.exports = { categories, specs, diapers, presets, visuals, blank, number, parseProduct, purchase, jdExample, normalize, describe }
