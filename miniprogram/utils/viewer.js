const rec = require('./records')
const who = require('./who')
const vaccines = require('./vaccines')
const timers = require('./timers')
const { age } = require('./agent-workbench')
const { dateKey, days, shift, validDay, clamp } = require('./date')

const NEW_PHOTO_MS = 24 * 3600000
const TIMELINE_PREVIEW = 3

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

/**
 * Plain-language digest for elders: counts only, no ml / minutes.
 * e.g. 「今天吃了 6 次、睡了约 8 小时、换了 5 次尿布」
 */
function buildDigest(b, day, now) {
  const s = rec.stats(b, day)
  const dayRecords = rec.onDay(b, day)
  const feeds = dayRecords.filter((r) => r.type === 'bottle' || (r.type === 'breast' && r.way !== '吸奶器')).length
  const diapers = s.poop + s.pee
  const prefix = day === dateKey(now) ? '今天' : '这天'
  const parts = []
  if (feeds > 0) parts.push('吃了 ' + feeds + ' 次')
  if (s.sleep > 0) {
    const hours = Math.round(s.sleep)
    parts.push(hours >= 1 ? '睡了约 ' + hours + ' 小时' : '睡了不到 1 小时')
  }
  if (diapers > 0) parts.push('换了 ' + diapers + ' 次尿布')
  if (parts.length) return prefix + parts.join('、')
  const moments = dayRecords.filter((r) => r.type === 'moment').length
  if (moments > 0) return prefix + '发了 ' + moments + ' 条新照片'
  return s.count > 0 ? prefix + '记了 ' + s.count + ' 条动态' : prefix + '还没有记录'
}

function buildTimeline(b, day) {
  const rows = rec.filterDay(b, day, 0)
  return {
    rows,
    preview: rows.slice(0, TIMELINE_PREVIEW),
    total: rows.length,
    hasMore: rows.length > TIMELINE_PREVIEW
  }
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
  // Short form for the one-line Home summary, e.g. 「百白破 约 9 天后」.
  let nextShort = next ? next.name + ' ' + next.age : ''
  if (next && validDay(b.birth)) {
    expectedDay = shift(b.birth, Math.round(next.month * 30.4375))
    const diff = days(day, expectedDay)
    if (diff <= 0) {
      dueHint = '已到接种月龄'
      nextShort = next.name + ' 已到时间'
    } else if (diff <= 30) {
      dueHint = '约 ' + diff + ' 天后'
      nextShort = next.name + ' ' + dueHint
    } else dueHint = '约 ' + next.age
  } else if (!next) {
    dueHint = '全部已完成'
  }
  const nextLabel = next
    ? next.name + '（第' + next.dose + '剂 · ' + next.age + '）'
    : '规划内疫苗已全部完成'
  return {
    nextShort,
    doneCount,
    totalCount,
    nextLabel,
    dueHint,
    expectedDay,
    allDone: !next
  }
}

function buildGrowthLine(growth, vaccine) {
  const parts = [growth.weightText ? '体重 ' + growth.weightText : '暂无体重记录']
  if (vaccine.allDone) parts.push('疫苗已全部完成')
  else if (vaccine.nextShort) parts.push('下一针 ' + vaccine.nextShort)
  return parts.join(' · ')
}

function buildAlbum(b, now) {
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
      if (m === latest && thumbs.length < 3) {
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
          when: formatRelative(latest.at, now),
          tag: latest.tags?.[0] || '',
          by: latest.by || '',
          isNew: now - latest.at >= 0 && now - latest.at < NEW_PHOTO_MS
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
  // Same age wording as baby-header (agent-workbench age()), so header and brief never disagree.
  const ageLabel = validDay(b.birth) ? age(b.birth, day).label : ''
  let intro = name + '的近况来啦'
  if (ageLabel === '出生当天') intro = '来看看' + name + '出生当天的近况吧'
  else if (ageLabel) intro = '来看看' + name + ageLabel + '的近况吧'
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
  const digest = buildDigest(baby, safeDay, now)
  const growth = buildGrowth(baby, now)
  const vaccine = buildVaccine(baby, safeDay)
  const album = buildAlbum(baby, now)
  const timeline = buildTimeline(baby, safeDay)
  const speechText = buildSpeechText(baby, safeDay, { status, digest, growth, vaccine })
  return {
    status,
    digest,
    speechText,
    growth,
    vaccine,
    growthLine: buildGrowthLine(growth, vaccine),
    album,
    timeline
  }
}

module.exports = { buildViewerSummary, formatRelative }
