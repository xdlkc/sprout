const { options, colors, measures } = require('./catalog')
const { round, clamp, dateKey, timeKey, epoch, shift, validDay } = require('./date')
const digits = '零一二三四五六七八九'
const metricByLabel = Object.fromEntries(Object.entries(measures).map(([key, [label]]) => [label, key]))
const growthLabels = new RegExp('(' + Object.keys(metricByLabel).join('|') + ')')

function parseGrowth(text) {
  const parts = text.replace(/身高/g, '身长').split(growthLabels)
  if (parts.length === 1) return text.includes('生长测量') ? { type: 'growth' } : null
  const named = new Set()
  const values = {}
  for (let i = 1; i < parts.length; i += 2) {
    const key = metricByLabel[parts[i]]
    named.add(key)
    const match = parts[i + 1].match(/(\d+(?:\.\d+)?)\s*(公斤|斤)?/) ||
      (parts.length === 3 && parts[0].match(/(\d+(?:\.\d+)?)\s*(公斤|斤|千克|kg|厘米|cm)?\s*的?\s*$/i))
    if (match) {
      const [, , min, max] = measures[key]
      const n = Number(match[1])
      values[key] = clamp(key === 'weight' && match[2] === '斤' ? n / 2 : n, min, max)
    }
  }
  return Object.keys(values).length ? { type: 'growth', ...values } : { type: 'growth', growthKeys: [...named] }
}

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
function parse(phrase, day = dateKey(), birth = '') {
  const raw = String(phrase || '').trim()
  const explicitDay = /今天|今日|刚才|现在/.test(raw)
    ? dateKey()
    : /昨天|昨日/.test(raw)
      ? shift(dateKey(), -1)
      : ''
  const targetDay = explicitDay || day
  const withDay = (obj) => (obj && explicitDay ? { ...obj, day: explicitDay } : obj)
  const s = raw
    .replace(/毫升/g, 'ml')
    .replace(/千克/g, 'kg')
    .replace(/半(?:个)?小时/g, '30分钟')
    .replace(/[零一二两三四五六七八九十百千]+(?:点[零一二三四五六七八九]+)?/g, spokenNumber)
  const match = s.match(/\d+(?:\.\d+)?/)
  const n = match ? Number(match[0]) : null
  if (/吸奶|泵奶/.test(s)) {
    const side = /左/.test(s) ? '左侧' : /右/.test(s) ? '右侧' : '双侧'
    return withDay({ type: 'breast', way: '吸奶器', side, mode: '手动补记',
      ...(n !== null ? { pumpedMl: clamp(Math.round(n), 5, 500) } : {}) })
  }
  if (/亲喂|[左右][侧边乳]/.test(s)) {
    const side = /右/.test(s) ? '右侧' : '左侧'
    const manual = n === null ? {} : { minutes: clamp(Math.round(n), 1, 45), mode: '手动补记' }
    return withDay({ type: 'breast', side, drained: side, ...manual })
  }
  if (/睡/.test(s)) {
    if (n === null) return withDay({ type: 'sleep' })
    const hours = s.match(/(\d+(?:\.\d+)?)\s*(?:个)?小[时時]/)
    const mins = s.match(/(\d+(?:\.\d+)?)\s*分/)
    const minutes = hours ? Number(hours[1]) * 60 + (mins ? Number(mins[1]) : 0) : n
    const minStart = validDay(birth) ? epoch(birth, '00:00') : -Infinity
    const rawEnd = epoch(targetDay, timeKey())
    const end = rawEnd <= minStart ? minStart + Math.max(1, minutes) * 60000 : rawEnd
    const start = Math.max(minStart, end - Math.max(1, minutes) * 60000)
    return withDay({
      type: 'sleep',
      mode: '手动补记',
      startDay: dateKey(start),
      startTime: timeKey(start),
      endDay: dateKey(end),
      endTime: timeKey(end)
    })
  }
  if (/大便|排便|便便|拉屎|便$|软糊|奶瓣/.test(s)) {
    const color = colors.find((c) => s.includes(c.name.replace(/色$/, '')))
    const texture = options.textures.filter((t) => s.includes(t))
    return withDay({
      type: 'poop',
      color: color ? color.name : '黄金色',
      texture: texture.length ? texture : ['软糊']
    })
  }
  if (/尿/.test(s)) return withDay({ type: 'pee' })
  if (/喝奶|奶粉|瓶喂|母乳|ml/i.test(s))
    return withDay({
      type: 'bottle',
      milk: /母乳/.test(s) ? '瓶喂母乳' : '配方奶',
      ml: clamp(Math.round((n === null ? 120 : n) / 10) * 10, 10, 240)
    })
  if (/洗澡|护理|抚触/.test(s)) {
    const care = options.care.filter((c) => s.includes(c))
    return withDay({ type: 'care', care: care.length ? care : ['洗澡'] })
  }
  if (/体温|发热|发烧|湿疹/.test(s))
    return withDay({
      type: 'health',
      sub: '量体温',
      temp: clamp(round(n === null ? 36.7 : n), 36, 40.5),
      eczema: /湿疹/.test(s)
    })
  if (/疫苗|打针/.test(s)) return withDay({ type: 'health', sub: '打针疫苗' })
  if (/D3|补剂|维生素/i.test(s))
    return withDay({ type: 'health', sub: '喂补剂/药', med: options.meds.find((m) => s.includes(m)) || '维生素D3' })
  return withDay(parseGrowth(s))
}
module.exports = { parse }
