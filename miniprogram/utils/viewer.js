const rec = require('./records')
const who = require('./who')
const vaccines = require('./vaccines')
const timers = require('./timers')
const { dateKey, days, shift, validDay, clamp } = require('./date')

function formatRelative(at, now = Date.now()) {
  const diff = Math.max(0, now - at)
  if (diff < 60000) return '刚刚'
  if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前'
  if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前'
  return dateKey(at)
}

function buildStatus(b, day, now) {
  const activeTimers = b.timers || {}
  if (activeTimers.sleep) {
    const t = activeTimers.sleep
    const d = timers.display(t, now)
    return {
      icon: 'moon',
      tone: 'sleep',
      live: true,
      headline: '宝宝正在睡觉',
      detail: '已睡 ' + d.total + (t.method ? ' · ' + t.method : '')
    }
  }
  if (activeTimers.breast) {
    const t = activeTimers.breast
    const d = timers.display(t, now)
    return {
      icon: 'heart',
      tone: 'breast',
      live: true,
      headline: t.way === '吸奶器' ? '妈妈正在吸奶' : '宝宝正在喝奶',
      detail: (t.side ? t.side + ' · ' : '') + '已计时 ' + d.total
    }
  }
  const dayRecords = rec.onDay(b, day)
  const allRecords = Array.isArray(b.records) ? b.records : []
  const latestRecord = dayRecords[0] || (allRecords.length ? [...allRecords].sort((a, c) => c.at - a.at)[0] : null)
  if (!latestRecord) {
    return {
      icon: 'sprout',
      tone: 'calm',
      live: false,
      headline: '今天还没有新动态',
      detail: '爸爸妈妈记录后会同步到这里'
    }
  }
  const d = rec.describe(latestRecord)
  const rel = formatRelative(latestRecord.at, now)
  const detailValue = [d.value, d.tags].filter(Boolean).join(' · ')
  switch (latestRecord.type) {
    case 'bottle':
    case 'breast':
      return {
        icon: latestRecord.type === 'bottle' ? 'bottle' : 'heart',
        tone: latestRecord.type,
        live: false,
        headline: rel + '喝过奶',
        detail: detailValue
      }
    case 'sleep':
      return {
        icon: 'moon',
        tone: 'sleep',
        live: false,
        headline: rel + '睡了一觉',
        detail: detailValue
      }
    case 'poop':
    case 'pee':
      return {
        icon: latestRecord.type === 'poop' ? 'diaper' : 'drop',
        tone: latestRecord.type,
        live: false,
        headline: rel + '换过尿布',
        detail: [d.title, d.value].filter(Boolean).join(' · ')
      }
    case 'moment':
      return {
        icon: 'photo',
        tone: 'moment',
        live: false,
        headline: rel + '发了新照片',
        detail: d.momentText || d.value
      }
    default: {
      const iconMap = { care: 'bath', health: 'shield', growth: 'measure' }
      return {
        icon: iconMap[latestRecord.type] || 'sprout',
        tone: latestRecord.type || 'calm',
        live: false,
        headline: rel + ' · ' + d.title,
        detail: d.value
      }
    }
  }
}

function buildDigest(b, day) {
  const s = rec.stats(b, day)
  const momentsToday = rec.onDay(b, day).filter((r) => r.type === 'moment')
  const parts = []
  if (s.ml > 0) parts.push('瓶喂 ' + s.ml + ' ml')
  if (s.breast > 0) parts.push('亲喂 ' + s.breast + ' 分钟')
  if (s.pumpedMl > 0) parts.push('吸奶 ' + s.pumpedMl + ' ml')
  if (s.sleep > 0) parts.push('睡眠 ' + s.sleep + ' 小时')
  if (s.poop > 0) parts.push('大便 ' + s.poop + ' 次')
  if (s.pee > 0) parts.push('小便 ' + s.pee + ' 次')
  if (momentsToday.length > 0) parts.push('新增 ' + momentsToday.length + ' 条照片动态')
  if (!parts.length) {
    return s.count > 0
      ? '今日已记录 ' + s.count + ' 条照护动态'
      : '今日暂无照护记录，可左右切换日期看看前几天'
  }
  return '今日共' + parts.join('、')
}

function buildGrowth(b, now) {
  const weightRec = rec.latestMeasure(b, 'weight', now)
  const lengthRec = rec.latestMeasure(b, 'length', now)
  const headRec = rec.latestMeasure(b, 'head', now)
  const hasData = Boolean(weightRec || lengthRec || headRec)
  const latestAt = Math.max(...[weightRec, lengthRec, headRec].filter(Boolean).map((r) => r.at), 0)
  const measuredDay = latestAt ? dateKey(latestAt) : ''
  let whoHint = ''
  if (weightRec && validDay(b.birth)) {
    const sex = b.sex === 'boys' ? 'boys' : 'girls'
    const rows = who.bands.weight[sex]
    const month = clamp(who.age(b, dateKey(weightRec.at), false), 0, rows.length - 1)
    const lo = Math.floor(month)
    const hi = Math.ceil(month)
    const ref = rows[lo].map((v, i) => v + (rows[hi][i] - v) * (month - lo))
    if (weightRec.weight < ref[0]) {
      whoHint = '体重略低于 WHO 参考线，可结合近期奶量关注'
    } else if (weightRec.weight > ref[2]) {
      whoHint = '体重高于 WHO P97 参考线'
    } else {
      whoHint = '体重在 WHO 同龄参考范围内'
    }
  }
  return {
    hasData,
    weightText: weightRec ? weightRec.weight + ' kg' : '',
    lengthText: lengthRec ? lengthRec.length + ' cm' : '',
    headText: headRec ? headRec.head + ' cm' : '',
    measuredDay,
    whoHint
  }
}

function buildVaccine(b, day) {
  const list = vaccines.checklist(b)
  const doneCount = list.filter((d) => d.done).length
  const totalCount = list.length
  const next = list.find((d) => !d.done) || null
  let dueHint = ''
  let expectedDay = ''
  if (next && validDay(b.birth)) {
    expectedDay = shift(b.birth, Math.round(next.month * 30.4375))
    const diff = days(day, expectedDay)
    if (diff <= 0) dueHint = '已到接种月龄'
    else if (diff <= 30) dueHint = '约 ' + diff + ' 天后'
    else dueHint = '约 ' + next.age
  } else if (!next) {
    dueHint = '全部已完成'
  }
  const nextLabel = next
    ? next.name + '（第' + next.dose + '剂 · ' + next.age + '）'
    : '规划内疫苗已全部完成'
  return {
    doneCount,
    totalCount,
    nextLabel,
    dueHint,
    expectedDay,
    allDone: !next
  }
}

function buildAlbum(b) {
  const moments = rec.recentMoments(b.records || [])
  const counts = rec.momentCounts(moments)
  const latest = moments[0] || null
  const thumbs = []
  const allPhotoUrls = []
  for (const m of moments) {
    const d = rec.describe(m)
    const photos = d.photos || []
    const unresolvedList = d.unresolved || []
    for (let index = 0; index < photos.length; index++) {
      const src = photos[index]
      const unresolved = Boolean(unresolvedList[index])
      let flatIndex = -1
      if (!unresolved) {
        allPhotoUrls.push(src)
        flatIndex = allPhotoUrls.length - 1
      }
      if (thumbs.length < 6) {
        thumbs.push({
          key: m.id + '-' + index,
          id: m.id,
          index,
          src,
          unresolved,
          flatIndex
        })
      }
    }
  }
  return {
    momentCount: counts.momentCount,
    photoCount: counts.photoCount,
    thumbs,
    allPhotoUrls,
    latestMoment: latest
      ? {
          id: latest.id,
          text: latest.text || '',
          day: dateKey(latest.at),
          tag: latest.tags?.[0] || '',
          by: latest.by || ''
        }
      : null
  }
}

function cleanSpeechSegment(text) {
  return String(text || '')
    .replace(/\s*·\s*/g, '，')
    .replace(/[–—]/g, '到')
    .replace(/[*#`_~>|[\]]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function buildSpeechText(b, day, { status, digest, growth, vaccine }) {
  const name = cleanSpeechSegment(b.name) || '宝宝'
  const ageDays = validDay(b.birth) ? Math.max(0, days(b.birth, day)) + 1 : 0
  const intro = ageDays ? '来看看' + name + '今天出生第' + ageDays + '天的近况吧' : name + '的近况来啦'
  const statusPart = cleanSpeechSegment(status.headline + (status.detail ? '，' + status.detail : ''))
  const digestPart = cleanSpeechSegment(digest)
  const highlights = []
  if (growth.weightText) {
    highlights.push('最近体重' + cleanSpeechSegment(growth.weightText) + (growth.whoHint ? '，' + cleanSpeechSegment(growth.whoHint) : ''))
  }
  if (vaccine.nextLabel) {
    highlights.push(
      vaccine.allDone
        ? '规划内疫苗都已经打完啦'
        : '下次疫苗是' + cleanSpeechSegment(vaccine.nextLabel) + (vaccine.dueHint ? '，' + cleanSpeechSegment(vaccine.dueHint) : '')
    )
  }
  highlights.push('今天大家都照顾得很好，记得也休息一下哦')
  const sentences = [intro, statusPart, digestPart, ...highlights].filter(Boolean)
  let text = sentences.join('。').replace(/。+/g, '。') + '。'
  if (text.length <= 240) return text
  const core = [intro, statusPart, digestPart].filter(Boolean)
  for (const h of highlights) {
    const candidate = [...core, h].join('。').replace(/。+/g, '。') + '。'
    if (candidate.length <= 240) core.push(h)
  }
  text = core.join('。').replace(/。+/g, '。') + '。'
  if (text.length <= 240) return text
  return text.slice(0, 239).replace(/[，、。]+$/, '') + '。'
}

/**
 * Build a read-only family viewer summary for the given baby profile and day.
 */
function buildViewerSummary(b, day, now = Date.now()) {
  const safeDay = validDay(day) ? day : dateKey(now)
  const baby = {
    name: '宝宝',
    birth: safeDay,
    sex: 'girls',
    records: [],
    timers: {},
    checked: {},
    ...b
  }
  const status = buildStatus(baby, safeDay, now)
  const digest = buildDigest(baby, safeDay)
  const growth = buildGrowth(baby, now)
  const vaccine = buildVaccine(baby, safeDay)
  const album = buildAlbum(baby)
  const speechText = buildSpeechText(baby, safeDay, { status, digest, growth, vaccine })
  return {
    status,
    digest,
    speechText,
    growth,
    vaccine,
    album
  }
}

module.exports = { buildViewerSummary, formatRelative }
