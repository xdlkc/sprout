const { dateKey, timeKey, epoch, shift, round, addMonths, validDay } = require('./date')
const { labels, groups, measures, options } = require('./catalog')
const { number } = require('./inventory')
const { mediaSource } = require('./family')
const { breastFields, oppositeSide } = require('./timers')
const { doses } = require('./vaccines')
const growthKeys = ['weight', 'length', 'head']

function onDay(b, day) {
  return b.records.filter((r) => dateKey(r.at) === day).sort((a, c) => c.at - a.at)
}
function momentCounts(rows) {
  let momentCount = 0, photoCount = 0
  for (const r of rows) {
    if (r.type !== 'moment') continue
    momentCount++
    photoCount += r.photos?.length || 0
  }
  return { momentCount, photoCount }
}
function recentMoments(rows) {
  return rows.filter((r) => r.type === 'moment').sort((a, b) => b.at - a.at || b.id.localeCompare(a.id))
}
function latest(b, type, until = Infinity, matches = () => true) {
  return b.records.reduce(
    (last, r) => (r.type === type && r.at <= until && (!last || last.at <= r.at) && matches(r) ? r : last),
    null
  )
}
function latestMeasure(b, key, until = Infinity) {
  return latest(b, 'growth', until, (r) => Number.isFinite(r[key]))
}
function growthFields(b, at, record = {}) {
  const measured = growthKeys.filter((key) => Number.isFinite(record[key]))
  const fields = { growthKeys: measured.length ? measured : [], growthRefs: {} }
  for (const key of growthKeys) {
    fields[key] = measured.includes(key) ? record[key] : null
    fields.growthRefs[key] = latestMeasure(b, key, at)?.[key] ?? null
  }
  return fields
}
function lastBreastSide(b) {
  const last = latest(b, 'breast', Infinity, (r) => r.way !== '吸奶器' || options.sides.includes(r.side))
  return last && (last.way === '吸奶器' ? last.side : last.drained || last.side)
}
function lastPumpedMl(b) {
  return latest(b, 'breast', Infinity, (r) => r.way === '吸奶器')?.pumpedMl ?? 120
}
function breastMinutes(r) {
  const minutes = (r.duration || 0) / 60000
  return r.way === '吸奶器' ? minutes : round(minutes, 2)
}
function draft(b, type, day, now = Date.now(), way = '亲喂') {
  const time = timeKey(now)
  const at = epoch(day, time)
  if (type === 'breast') {
    const pumping = way === '吸奶器'
    const side = pumping ? '双侧' : oppositeSide(lastBreastSide(b))
    return {
      type, at, day, time, way, side, minutes: 15, pumpedMl: lastPumpedMl(b),
      mode: !pumping && day === dateKey(now) ? '实时计时' : '手动补记',
      ...(pumping ? {} : { drained: side })
    }
  }
  if (type === 'growth') return { type, at, day, time, ...growthFields(b, at) }
  if (type === 'moment') return { type, at, day, time, text: '', photos: [], tags: [] }
  const items = b.items.filter((i) => i.cat === '奶粉' && !i.deleted)
  const item = items.find((i) => i.remaining > 0) || items[0]
  const minStart = validDay(b?.birth) ? epoch(b.birth, '00:00') : -Infinity
  const sleepEnd = at <= minStart ? minStart + 3600000 : at
  const sleepStart = Math.max(minStart, sleepEnd - 3600000)
  const fields = {
    bottle: { milk: item ? '配方奶' : '瓶喂母乳', itemId: item ? item.id : '', side: '', ml: 120, flags: [] },
    poop: { color: '', texture: [], amount: '', photo: '', private: true },
    pee: { weight: '正常', urine: '清亮', red: false },
    care: { care: ['洗澡'], bathTemp: 37.5 },
    sleep: {
      mode: day === dateKey(now) ? '实时计时' : '手动补记',
      method: '自主入睡',
      startDay: dateKey(sleepStart),
      startTime: timeKey(sleepStart),
      endDay: dateKey(sleepEnd),
      endTime: timeKey(sleepEnd),
      duration: sleepEnd - sleepStart
    },
    health: {
      sub: '打针疫苗',
      vaccine: '乙肝',
      dose: '',
      site: '左臂',
      reaction: ['无反应'],
      temp: null,
      med: '维生素D3',
      rash: false,
      eczema: false
    }
  }
  if (!fields[type]) throw Error('请选择记录项目')
  return { type, at, day, time, ...fields[type] }
}
function editable(b, r) {
  const d = {
    ...JSON.parse(JSON.stringify(r)),
    day: dateKey(r.at),
    time: timeKey(r.at),
    mode: '手动补记'
  }
  if (r.type === 'growth') return { ...d, ...growthFields(b, r.at, r), growthKeys: growthKeys.filter((k) => Number.isFinite(r[k])).length ? growthKeys.filter((k) => Number.isFinite(r[k])) : [...growthKeys] }
  if (r.type === 'breast') {
    d.minutes = breastMinutes(r)
    if (r.way !== '吸奶器') d.drained = r.drained || r.side
  }
  if (r.type === 'sleep')
    Object.assign(d, {
      startDay: dateKey(r.at),
      startTime: timeKey(r.at),
      endDay: dateKey(r.end),
      endTime: timeKey(r.end)
    })
  return { ...draft(b, r.type, d.day, r.at, r.way), ...d }
}
// AAP parent guidance on fever and stool color.
// https://www.healthychildren.org/English/health-issues/conditions/fever/Pages/Fever-and-Your-Baby.aspx
// https://www.healthychildren.org/English/ages-stages/baby/Pages/The-Many-Colors-of-Poop.aspx
function alerts(d, b) {
  if (d.type === 'poop' && d.color === '灰白陶土色') return '灰白便可能提示胆道闭锁，请尽快就医。'
  if (d.type === 'poop' && d.color === '暗红果冻色') return '暗红果冻便可能提示肠套叠，请立即急诊就医。'
  if (
    d.type === 'health' &&
    d.sub === '量体温' &&
    Number.isFinite(d.temp) &&
    d.temp >= 38 &&
    (d.day || dateKey(d.at)) < addMonths(b.birth, 3)
  )
    return '未满 3 月龄且体温 ≥38℃，请立即急诊就医。'
  return ''
}
function sleepInterval(d, old) {
  if (!validDay(d.startDay) || !validDay(d.endDay)) throw Error('请检查睡眠日期')
  const same = old &&
    d.startDay === dateKey(old.at) && d.startTime === timeKey(old.at) &&
    d.endDay === dateKey(old.end) && d.endTime === timeKey(old.end)
  // Timestamped imports retain measured seconds, including sleeps shorter than a minute.
  const exact = !old && Number.isFinite(d.at) && Number.isFinite(d.end) &&
    d.startDay === dateKey(d.at) && d.startTime === timeKey(d.at) &&
    d.endDay === dateKey(d.end) && d.endTime === timeKey(d.end)
  const at = same ? old.at : exact ? d.at : epoch(d.startDay, d.startTime)
  const end = same ? old.end : exact ? d.end : epoch(d.endDay, d.endTime)
  if (!Number.isFinite(end - at) || end <= at) throw Error('醒来时间须晚于入睡时间，请检查日期')
  if (d.endDay > dateKey()) throw Error('醒来日期不能晚于今天')
  return { at, end, duration: same ? old.duration : end - at, segments: same ? old.segments : [[at, end]] }
}
function prepare(b, d, old) {
  if (!labels[d.type] || !validDay(d.day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time))
    throw Error('请检查记录时间')
  const at = old && d.day === dateKey(old.at) && d.time === timeKey(old.at) ? old.at : epoch(d.day, d.time)
  let r = { type: d.type, at }
  switch (d.type) {
    case 'moment': {
      const strings = (list) => (Array.isArray(list) ? list : [])
        .filter((s) => typeof s === 'string').map((s) => s.trim()).filter(Boolean)
      r.text = Array.from(typeof d.text === 'string' ? d.text.trim() : '').slice(0, 1000).join('')
      r.photos = strings(d.photos)
      if (r.photos.length > 9) throw Error('每次最多添加 9 张照片')
      if (!r.text && !r.photos.length) throw Error('请填写成长文字或添加照片')
      r.tags = [...new Set(strings(d.tags))].slice(0, 8)
      break
    }
    case 'breast': {
      const fields = breastFields(d)
      const pumping = fields.way === '吸奶器'
      const sameDuration = old && (old.way || '亲喂') === fields.way && d.minutes === breastMinutes(old)
      let duration = old?.duration || 0
      if (!sameDuration) {
        const minutes = pumping ? number(d.minutes ?? 0, 0, 60, '吸奶时长') : number(d.minutes, 1, 45, '亲喂时长')
        duration = minutes * 60000
      }
      const previousSides = sameDuration && old.side === fields.side ? old : {}
      Object.assign(r, {
        ...fields,
        ...(pumping ? {} : { drained: d.drained || fields.side }),
        duration,
        left: previousSides.left ?? (fields.side === '左侧' ? duration : 0),
        right: previousSides.right ?? (fields.side === '右侧' ? duration : 0)
      })
      break
    }
    case 'bottle': {
      const rawSide = d.side == null ? '' : String(d.side).trim()
      const side = d.milk === '瓶喂母乳' ? rawSide : ''
      if (side && !options.sides.includes(side)) throw Error('请选择正确的侧别')
      Object.assign(r, {
        milk: d.milk,
        ml: number(d.ml, 5, 500, '奶量'),
        flags: d.flags,
        itemId: d.milk === '配方奶' ? d.itemId : '',
        used: 0,
        ...(side ? { side } : {})
      })
      break
    }
    case 'poop':
      Object.assign(r, {
        ...(d.both ? { both:true } : {}),
        color: d.color || '',
        texture: d.texture || [],
        amount: d.amount || '',
        photo: d.photo,
        private: Boolean(d.private)
      })
      break
    case 'pee':
      Object.assign(r, { weight: d.weight, urine: d.urine, red: d.red })
      break
    case 'care':
      if (!d.care.length) throw Error('请至少选择一个护理项目')
      r.care = d.care
      if (d.bathTemp != null) r.bathTemp = number(d.bathTemp, 36, 40, '水温')
      break
    case 'sleep':
      Object.assign(r, sleepInterval(d, old), { method: d.method })
      break
    case 'health':
      r.sub = d.sub
      if (d.sub === '量体温' && d.tempSite) r.tempSite = d.tempSite
      if (d.sub === '量体温') {
        Object.assign(r, { rash: Boolean(d.rash), eczema: Boolean(d.eczema) })
        if (d.temp == null || d.temp === '') {
          if (!r.rash && !r.eczema) throw Error('请填写实测体温')
        } else r.temp = number(d.temp, 34, 42.5, '体温')
      }
      else if (d.sub === '喂补剂/药') r.med = d.med
      else {
        const dose = doses.find((v) => v.name === d.vaccine && v.id === d.dose)
        Object.assign(r, {
          vaccine: d.vaccine,
          dose: dose ? dose.id : '',
          site: d.site,
          reaction: d.reaction
        })
        if (r.dose && b.records.some((v) => v.dose === r.dose && (!old || v.id !== old.id)))
          throw Error('该剂次已登记，可编辑原记录')
      }
      break
    case 'growth': {
      const keys = Array.isArray(d.growthKeys) && d.growthKeys.length > 0
        ? growthKeys.filter((k) => d.growthKeys.includes(k))
        : growthKeys.filter((k) => d[k] != null && d[k] !== '')
      if (!keys.length) throw Error('请至少选择一项生长测量')
      for (const k of keys) {
        r[k] = number(d[k], measures[k][2], measures[k][3], measures[k][0])
      }
      break
    }
  }
  if (dateKey(r.at) < b.birth || dateKey(r.at) > dateKey()) throw Error('记录日期须在出生日至今天之间')
  if (d.audio) r.audio = d.audio
  return r
}
function sleepSegments(r) {
  return r.segments || [[r.at, r.end ?? r.at + r.duration]]
}
function slices(r, day) {
  const start = epoch(day),
    end = epoch(shift(day, 1))
  return sleepSegments(r)
    .map(([a, b]) => [Math.max(a, start), Math.min(b, end)])
    .filter(([a, b]) => b > a)
}
function stats(b, day) {
  const rows = onDay(b, day)
  const count = (type) => rows.filter((r) => r.type === type).length
  const sum = (type, key) => rows.reduce((v, r) => v + (r.type === type ? r[key] : 0), 0)
  const nursing = rows.filter((r) => r.type === 'breast' && r.way !== '吸奶器')
  const breastMs = nursing.reduce((v, r) => v + (r.duration || 0), 0)
  const pumps = rows.filter((r) => r.type === 'breast' && r.way === '吸奶器')
  const pumpedMs = pumps.reduce((v, r) => v + (r.duration || 0), 0)
  const sleep = b.records
    .filter((r) => r.type === 'sleep')
    .reduce((v, r) => v + slices(r, day).reduce((t, [a, z]) => t + z - a, 0), 0)
  return {
    ml: sum('bottle', 'ml'),
    bottleCount: count('bottle'),
    breastMs,
    breast: round(breastMs / 60000),
    pumpedMl: pumps.reduce((v, r) => v + (r.pumpedMl || 0), 0),
    pumpedCount: pumps.length,
    pumpedMs,
    pumpedMinutes: round(pumpedMs / 60000),
    pumpedDuration: pumpedMs > 0 ? nursingDuration(pumpedMs) : '',
    sleepMs: sleep,
    sleep: round(sleep / 3600000),
    poop: count('poop'),
    pee: count('pee') + rows.filter(r => r.type === 'poop' && r.both).length,
    count: rows.length,
    d3: rows.some((r) => r.sub === '喂补剂/药' && r.med === '维生素D3')
  }
}
// Keep absent observations distinct from short sessions rounded down to zero.
function dailyMetrics(s) {
  return [
    { label: '瓶喂', unit: 'mL', value: s.bottleCount ? s.ml : null },
    { label: '亲喂', unit: '分钟', value: s.breastMs ? s.breast || '<0.1' : null },
    { label: '便 / 尿', unit: '次', value: s.poop + s.pee ? s.poop + ' / ' + s.pee : null },
    { label: '睡眠', unit: '小时', value: s.sleepMs ? s.sleep || '<0.1' : null }
  ]
}
function nursingDuration(ms) {
  const seconds = ms > 0 ? Math.max(1, Math.round(ms / 1000)) : 0
  if (seconds < 60) return seconds + ' 秒'
  const minutes = Math.floor(seconds / 60), rest = seconds % 60
  return rest ? minutes + ' 分 ' + rest + ' 秒' : minutes + ' 分钟'
}
function growthReadings(r, { compactLength = false } = {}) {
  const readings = []
  if (Number.isFinite(r.weight)) readings.push(r.weight + ' kg')
  if (Number.isFinite(r.length)) {
    const label = compactLength && Number.isFinite(r.weight) ? '' : '身长 '
    readings.push(label + r.length + ' cm')
  }
  if (Number.isFinite(r.head)) readings.push('头围 ' + r.head + ' cm')
  return readings
}
// Keep every original slot. An unresolved reference is never an image or a preview URL.
function photoCells(paths, id, failed) {
  return (paths || []).map((path, index) => {
    const source = mediaSource(path, { failed })
    const src = source && !source.startsWith('cloud://') && !failed?.has(source) ? source : ''
    return { id, index, key: id + '/' + index + (src ? '' : '/pending'), src }
  })
}
function describe(r) {
  let value, tags, gallery
  switch (r.type) {
    case 'moment': {
      const cells = photoCells(r.photos, r.id)
      gallery = { momentText: r.text || '', photos: cells.map(cell => cell.src), cells }
      value = r.photos?.length ? r.photos.length + ' 张照片' : ''
      tags = r.tags || []
      break
    }
    case 'breast':
      if (r.way === '吸奶器') {
        value = '吸出 ' + r.pumpedMl + ' ml'
        tags = ['吸奶器', r.side, r.duration ? nursingDuration(r.duration) : '']
      } else {
        value = nursingDuration(r.duration)
        tags = [r.side, (r.drained || r.side) + '吸空']
      }
      break
    case 'bottle':
      value = r.ml + ' ml'
      tags = [r.milk, r.milk === '瓶喂母乳' ? r.side : '', ...(r.flags || [])]
      break
    case 'poop':
      value = (r.both ? '都有 · ' : '') + (r.color || (r.texture?.length || r.amount ? '便便' : '便便（未填性状）'))
      tags = [...(r.texture || []), r.amount]
      break
    case 'pee':
      value = r.weight
      tags = [r.urine, r.red ? '红屁屁' : '']
      break
    case 'care':
      value = r.care[0]
      tags = r.care.slice(1).concat(r.care.includes('洗澡') && r.bathTemp != null ? [r.bathTemp + '℃'] : [])
      break
    case 'sleep':
      value = round(r.duration / 3600000) + ' 小时'
      tags = [r.method, (dateKey(r.at) !== dateKey(r.end) ? '跨夜 ' : '') + timeKey(r.at) + '–' + timeKey(r.end)]
      break
    case 'health':
      value = r.sub === '量体温' ? (Number.isFinite(r.temp) ? r.temp + '℃' : [r.rash ? '皮疹' : '', r.eczema ? '湿疹' : ''].filter(Boolean).join(' · ') || '体温/皮肤记录') : r.sub === '喂补剂/药' ? r.med : r.vaccine
      tags = [r.sub, r.tempSite, r.site, ...(r.reaction || []), r.rash ? '皮疹' : '', r.eczema ? '湿疹' : '']
      break
    case 'growth':
      [value = '', ...tags] = growthReadings(r)
      break
  }
  return {
    id: r.id,
    type: r.type,
    title: r.type === 'breast' && r.way === '吸奶器' ? '吸奶记录' : labels[r.type],
    time: timeKey(r.at),
    value,
    by: r.by || '',
    ...gallery,
    tags: tags.concat(r.by).filter(Boolean).join(' · '),
    photo: mediaSource(r.photo),
    private: Boolean(r.private),
    audio: r.audio || ''
  }
}
function filterDay(b, day, index) {
  return b.records
    .filter((r) => groups[index].includes(r.type) && (dateKey(r.at) === day || (r.type === 'sleep' && slices(r, day).length > 0)))
    .sort((a, c) => c.at - a.at)
    .map(describe)
}
module.exports = {
  onDay, latest, latestMeasure, growthKeys, growthReadings, lastBreastSide, lastPumpedMl, nursingDuration,
  draft, editable, alerts, sleepInterval, prepare, stats, dailyMetrics, describe, photoCells, sleepSegments, slices, filterDay, momentCounts, recentMoments
}
