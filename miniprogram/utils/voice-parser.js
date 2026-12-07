const { options, colors, measures } = require('./catalog')
const { clamp, dateKey, timeKey, epoch, shift, validDay } = require('./date')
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
// Recognize clocks before normalizing Chinese decimals. Measurement context wins
// over the ambiguous 点 separator; validated clock spans never become quantities.
function extractClock(text) {
  const number = '[0-9零一二两三四五六七八九十]+'
  const re = new RegExp('(凌晨|早上|上午|中午|下午|傍晚|晚上|晚间)?\\s*(' + number + ')(?:[:：]([0-9]{2})|[点时](半|'+ number + ')?(?:分(?!钟))?)', 'g')
  let time = ''
  const value = (s) => /^\d+$/.test(s) ? Number(s) : spokenNumber(s)
  const working = text.replace(re, (token, period, hour, minute, tail, offset) => {
    const before = text.slice(0, offset)
    const after = text.slice(offset + token.length)
    if (!period && (/(?:体温|体重|头围|身长|身高)\s*$/.test(before) ||
      /^\s*(?:千克|公斤|斤|kg|厘米|cm|度|℃|ml|毫升)/i.test(after))) return token
    let h = value(hour)
    const m = minute ? Number(minute) : tail === '半' ? 30 : tail ? value(tail) : 0
    if (h > 23 || m > 59) return token
    if (/下午|傍晚|晚上|晚间/.test(period || '') && h < 12) h += 12
    if (period === '中午' && h < 11) h += 12
    if (/凌晨|上午|早上/.test(period || '') && h === 12) h = 0
    if (!time) time = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0')
    return ' '
  })
  return { working, time }
}

function quantity(text, unit, label) {
  const match = text.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*(?:' + unit + ')', 'i')) ||
    text.match(new RegExp('(?:' + label + ')\\s*(\\d+(?:\\.\\d+)?)(?![\\d.]|\\s*(?:分钟|小时|度|℃|kg|斤|cm))', 'i'))
  return match ? Number(match[1]) : null
}
const review = (reviewHint) => ({ needsReview: true, reviewHint })

function parse(phrase, day = dateKey(), birth = '') {
  const raw = String(phrase || '').trim()
  const explicitDay = /今天|今日|刚才|现在|今晚/.test(raw)
    ? dateKey()
    : /昨天|昨日|昨晚/.test(raw)
      ? shift(dateKey(), -1)
      : ''
  const targetDay = explicitDay || day
  const { working, time } = extractClock(raw)
  const withDay = (obj) => obj ? { ...obj, ...(explicitDay ? { day: explicitDay } : {}), ...(time ? { time } : {}) } : obj
  const s = working
    .replace(/毫升/g, 'ml')
    .replace(/千克/g, 'kg')
    .replace(/半(?:个)?小时/g, '30分钟')
    .replace(/[零一二两三四五六七八九十百千]+(?:点[零一二三四五六七八九]+)?/g, spokenNumber)
  const volume = quantity(s, 'ml', '吸奶器?|泵奶|喝奶|奶粉|(?:瓶喂母乳|瓶喂|母乳)(?:[左右][侧边乳])?')
  const duration = quantity(s, '分钟|分(?!钟)', '亲喂|睡了?')
  if (/吸奶|泵奶/.test(s)) {
    const side = /左/.test(s) ? '左侧' : /右/.test(s) ? '右侧' : '双侧'
    return withDay({ type: 'breast', way: '吸奶器', side, mode: '手动补记',
      ...(volume !== null ? { pumpedMl: clamp(Math.round(volume), 5, 500) } : {}) })
  }
  const hasSide = /[左右][侧边乳]/.test(s)
  const isBottleSide = !/亲喂/.test(s) && (
    (/瓶喂/.test(s) && /母乳/.test(s)) ||
    (/母乳/.test(s) && volume !== null) ||
    (/瓶喂/.test(s) && !/奶粉/.test(s) && hasSide)
  )
  if (!isBottleSide && (/亲喂/.test(s) || hasSide)) {
    const side = /右/.test(s) ? '右侧' : '左侧'
    const manual = duration === null ? {} : { minutes: clamp(Math.round(duration), 1, 45), mode: '手动补记' }
    return withDay({ type: 'breast', side, drained: side, ...manual })
  }
  if (/睡/.test(s)) {
    const hours = s.match(/(\d+(?:\.\d+)?)\s*(?:个)?小[时時]/)
    const mins = s.match(/(\d+(?:\.\d+)?)\s*分/)
    const minutes = hours ? Number(hours[1]) * 60 + (mins ? Number(mins[1]) : 0) : duration
    if (minutes === null) return withDay({ type: 'sleep' })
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
      ...(color ? { color: color.name } : {}),
      ...(texture.length ? { texture } : {})
    })
  }
  if (/尿/.test(s)) return withDay({ type: 'pee' })
  if (/喝奶|奶粉|瓶喂|母乳|ml/i.test(s)) {
    const breastMilk = /母乳/.test(s) || (/瓶喂/.test(s) && !/奶粉/.test(s) && hasSide)
    const hasLeft = /左[侧边乳]/.test(s), hasRight = /右[侧边乳]/.test(s)
    const side = breastMilk && hasLeft !== hasRight ? (hasRight ? '右侧' : '左侧') : ''
    return withDay({
      type: 'bottle',
      milk: breastMilk ? '瓶喂母乳' : '配方奶',
      ...(side ? { side } : {}),
      ...(volume === null ? review('请补充实际奶量') : { ml: volume,
        ...(volume < 10 ? review('奶量偏少（<10 ml），请核对实测奶量') :
          volume > 300 ? review('奶量偏高（>300 ml），请核对实测奶量') : {}) })
    })
  }
  if (/洗澡|护理|抚触/.test(s)) {
    const care = options.care.filter((c) => s.includes(c))
    return withDay({ type: 'care', care: care.length ? care : ['洗澡'] })
  }
  if (/体温|发热|发烧|湿疹|\d\s*(?:度|℃)/.test(s)) {
    const degrees = s.match(/(\d+(?:\.\d+)?)\s*(?:度|℃)(半|[0-9])?/)
    const temp = degrees ? Number(degrees[1]) + (degrees[2] === '半' ? 0.5 : degrees[2] ? Number(degrees[2]) / 10 : 0) :
      quantity(s, '度|℃', '体温|发热|发烧')
    return withDay({
      type: 'health', sub: '量体温', temp, eczema: /湿疹/.test(s),
      ...(temp === null ? review('请补充实测体温') : temp < 36 ? review('体温偏低（<36℃），请核对实测体温') :
        temp > 40.5 ? review('体温偏高（>40.5℃），请核对实测体温') : {})
    })
  }
  if (/疫苗|打针/.test(s)) return withDay({ type: 'health', sub: '打针疫苗' })
  if (/D3|补剂|维生素/i.test(s))
    return withDay({ type: 'health', sub: '喂补剂/药', med: options.meds.find((m) => s.includes(m)) || '维生素D3' })
  return withDay(parseGrowth(s))
}
module.exports = { parse }
