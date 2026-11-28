const { options, colors, measures } = require('./catalog')
const { round, clamp, dateKey, timeKey, epoch } = require('./date')
const digits = '零一二三四五六七八九'
function spokenNumber(text) {
  const [whole, fraction] = text.replace(/两/g, '二').split('点')
  let total = 0,
    part = 0
  for (const c of whole) {
    const unit = { 十: 10, 百: 100, 千: 1000 }[c]
    if (unit) {
      total += (part || 1) * unit
      part = 0
    } else part = part * 10 + digits.indexOf(c)
  }
  const decimal = fraction ? Number('0.' + Array.from(fraction, (c) => digits.indexOf(c)).join('')) : 0
  return total + part + decimal
}
function parse(phrase, day = dateKey()) {
  const s = String(phrase || '')
    .trim()
    .replace(/毫升/g, 'ml')
    .replace(/半(?:个)?小时/g, '30分钟')
    .replace(/[零一二两三四五六七八九十百千]+(?:点[零一二三四五六七八九]+)?/g, spokenNumber)
  const match = s.match(/\d+(?:\.\d+)?/)
  const n = match ? Number(match[0]) : null
  if (/亲喂|[左右][侧边乳]/.test(s)) {
    const side = /右/.test(s) ? '右侧' : '左侧'
    const manual = n === null ? {} : { minutes: clamp(Math.round(n), 1, 45), mode: '手动补记' }
    return { type: 'breast', side, drained: side, ...manual }
  }
  if (/睡/.test(s)) {
    if (n === null) return { type: 'sleep' }
    const hours = s.match(/(\d+(?:\.\d+)?)\s*(?:个)?小[时時]/)
    const mins = s.match(/(\d+(?:\.\d+)?)\s*分/)
    const minutes = hours ? Number(hours[1]) * 60 + (mins ? Number(mins[1]) : 0) : n
    const end = epoch(day, timeKey()),
      start = end - Math.max(1, minutes) * 60000
    return {
      type: 'sleep',
      mode: '手动补记',
      startDay: dateKey(start),
      startTime: timeKey(start),
      endDay: day,
      endTime: timeKey(end)
    }
  }
  if (/大便|排便|便便|拉屎|便$|软糊|奶瓣/.test(s)) {
    const color = colors.find((c) => s.includes(c.name.replace(/色$/, '')))
    const texture = options.textures.filter((t) => s.includes(t))
    return {
      type: 'poop',
      color: color ? color.name : '黄金色',
      texture: texture.length ? texture : ['软糊']
    }
  }
  if (/尿/.test(s)) return { type: 'pee' }
  if (/喝奶|奶粉|瓶喂|母乳|ml/i.test(s))
    return {
      type: 'bottle',
      milk: /母乳/.test(s) ? '瓶喂母乳' : '配方奶',
      ml: clamp(Math.round((n === null ? 120 : n) / 10) * 10, 10, 240)
    }
  if (/洗澡|护理|抚触/.test(s)) {
    const care = options.care.filter((c) => s.includes(c))
    return { type: 'care', care: care.length ? care : ['洗澡'] }
  }
  if (/体温|发热|发烧|湿疹/.test(s))
    return {
      type: 'health',
      sub: '量体温',
      temp: clamp(round(n === null ? 36.7 : n), 36, 40.5),
      eczema: /湿疹/.test(s)
    }
  if (/疫苗|打针/.test(s)) return { type: 'health', sub: '打针疫苗' }
  if (/D3|补剂|维生素/i.test(s))
    return { type: 'health', sub: '喂补剂/药', med: options.meds.find((m) => s.includes(m)) || '维生素D3' }
  for (const [key, [label, , lo, hi]] of Object.entries(measures)) {
    if (s.replace('身高', '身长').includes(label))
      return n === null ? { type: 'growth' } : { type: 'growth', [key]: clamp(round(n), lo, hi) }
  }
  return null
}
module.exports = { parse }
