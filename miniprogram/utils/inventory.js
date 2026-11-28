const { dateKey, days, round, validDay } = require('./date')
const categories = ['奶粉', '纸尿裤', '洗护医药', '喂养器具']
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
    size: 800,
    unit: 'g',
    ratio: 30,
    scoop: 4.5,
    temp: '',
    qty: 1,
    remaining: 800,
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
function parseProduct(raw) {
  const text = String(raw || '').trim()
  const link = text.match(/https?:\/\/[^\s，。；【】《》<>）)]+/i)
  const token = text.match(/([$￥¥€₴₤₳₵₲₭₽])([A-Za-z0-9_-]{4,32})[$￥¥€₴₤₳₵₲₭₽]/)
  const title = text.match(/[【《]([^】》]{2,48})[】》]/)
  const preset = presets.find((p) => text.includes(p.brand))
  return {
    url: link ? link[0] : token ? token[0] : '',
    name: title ? title[1] : '',
    brand: preset ? preset.brand : ''
  }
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
  if (i.url && !parseProduct(i.url).url) throw Error('请填写购买链接或淘口令')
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
    capacity,
    percent: (i.remaining * 100) / capacity,
    label,
    warn: i.cat === '奶粉' && Boolean(i.openDate) && left <= 3,
    visual: visuals[i.cat],
    upgrade: i.cat === '纸尿裤' && Boolean(weight && i.maxWeight && weight >= i.maxWeight)
  }
}
module.exports = { categories, diapers, presets, visuals, blank, number, parseProduct, normalize, describe }
