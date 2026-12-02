const { pad, round, clamp, dateKey, timeKey, epoch, shift, days, validDay } = require('./date')

const roundTo = (n, step) => Math.round(n / step) * step
const isDayHour = (h) => h >= 6 && h <= 21
const isFeedRecord = (r) => Boolean(
  r && Number.isFinite(r.at) && ((r.type === 'bottle' && Number(r.ml) > 0) || (r.type === 'breast' && r.way !== '吸奶器'))
)
const recencyWeight = (at, targetDay) => {
  const lag = Math.max(0, days(dateKey(at), targetDay))
  return lag <= 2 ? 3 : lag <= 6 ? 2 : 1
}
function quantile(sorted, q) {
  if (!sorted.length) return 0
  const pos = (sorted.length - 1) * q, base = Math.floor(pos), rest = pos - base
  return sorted[base] + rest * (sorted[Math.min(sorted.length - 1, base + 1)] - sorted[base])
}
const ageIntervalDefaults = (age) => (age < 30 ? [150, 180] : age <= 90 ? [180, 240] : age <= 180 ? [210, 300] : [240, 360])
const ageBottleDefault = (age) => (age < 14 ? 60 : age < 30 ? 90 : age <= 90 ? 120 : age <= 180 ? 150 : 180)

function weightedRobustMean(items) {
  if (!items.length) return null
  const vals = items.map((x) => x.value).sort((a, b) => a - b)
  let lo = vals[0], hi = vals[vals.length - 1]
  if (vals.length >= 4) {
    const q1 = quantile(vals, 0.25), q3 = quantile(vals, 0.75), iqr = Math.max(10, q3 - q1)
    ;[lo, hi] = [q1 - 1.5 * iqr, q3 + 1.5 * iqr]
  } else if (vals.length === 3) {
    const med = vals[1], mad = quantile(vals.map((v) => Math.abs(v - med)).sort((a, b) => a - b), 0.5)
    const span = 2.5 * Math.max(15, mad * 1.4826)
    ;[lo, hi] = [med - span, med + span]
  }
  const inliers = items.filter((x) => x.value >= lo && x.value <= hi)
  const pool = inliers.length >= 2 ? inliers : items
  let sum = 0, wSum = 0
  for (const x of pool) {
    const w = x.weight || 1
    sum += clamp(x.value, lo, hi) * w
    wSum += w
  }
  return wSum > 0 ? sum / wSum : null
}
function intervalDispersion(intervals) {
  if (intervals.length < 2) return 20
  const vals = intervals.map((x) => x.value).sort((a, b) => a - b), med = quantile(vals, 0.5)
  const devs = vals.map((v) => Math.abs(v - med)).sort((a, b) => a - b)
  return clamp(Math.round(quantile(devs, 0.5) * 1.4826), 15, 35)
}
const formatWindow = (ms, half) => timeKey(ms - half * 60000) + '–' + timeKey(ms + half * 60000)
const formatCountdown = (m) => (m < 60 ? '约 ' + m + ' 分钟后'
  : m % 60 ? '约 ' + Math.floor(m / 60) + ' 小时 ' + (m % 60) + ' 分钟后' : '约 ' + Math.floor(m / 60) + ' 小时后')
const stepMin = (ms, dMin, nMin) => (isDayHour(new Date(ms).getHours()) ? dMin : nMin)
const actualFeedLabel = (r) => (r.type === 'bottle' ? '瓶喂 ' + r.ml + ' ml'
  : r.duration > 0 ? '亲喂 ' + Math.max(1, Math.round(r.duration / 60000)) + ' 分钟' : '亲喂')
function computePeakPoopWindows(poopRows, targetDay, cutoff, isToday) {
  if (poopRows.length < 2) return { peakWindows: [], upcomingWindows: [], nextWindow: '' }
  const raw = new Array(24).fill(0)
  for (const r of poopRows) raw[new Date(r.at).getHours()] += recencyWeight(r.at, targetDay)
  const smooth = raw.map((_, h) => 0.2 * raw[(h + 23) % 24] + 0.6 * raw[h] + 0.2 * raw[(h + 1) % 24])
  const candidates = smooth
    .map((v, s) => (raw[s] + raw[(s + 1) % 24] > 0 ? { s, score: v * 1.02 + smooth[(s + 1) % 24] } : null))
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || a.s - b.s)
  const topScore = candidates[0]?.score || 0, chosen = []
  for (const c of candidates) {
    if (chosen.length >= 3 || c.score < topScore * 0.25) break
    if (!chosen.some((p) => Math.min(Math.abs(c.s - p.s), 24 - Math.abs(c.s - p.s)) < 2)) chosen.push(c)
  }
  const dayEnd = epoch(shift(targetDay, 1))
  const peaks = chosen.sort((a, b) => a.s - b.s).map(({ s }) => {
    const endLabel = s === 22 ? '24:00' : pad((s + 2) % 24) + ':00'
    const endMs = s === 22 ? dayEnd : s === 23 ? dayEnd + 3600000 : epoch(targetDay, endLabel)
    return { label: pad(s) + ':00–' + endLabel, endMs }
  })
  const peakWindows = peaks.map((p) => p.label)
  const upcomingWindows = isToday ? peaks.filter((p) => p.endMs > cutoff).map((p) => p.label) : []
  return { peakWindows, upcomingWindows, nextWindow: upcomingWindows[0] || peakWindows[0] || '' }
}

function predict(baby, day, now = Date.now()) {
  const targetDay = validDay(day) ? day : dateKey(now), isToday = targetDay === dateKey(now)
  const dayStart = epoch(targetDay), dayEnd = epoch(shift(targetDay, 1))
  const cutoff = isToday ? now : dayEnd - 1, winStart = epoch(shift(targetDay, -13))
  const records = Array.isArray(baby?.records) ? baby.records : []
  const ageDays = validDay(baby?.birth) ? Math.max(0, days(baby.birth, targetDay)) : 60
  const [defDayMin, defNightMin] = ageIntervalDefaults(ageDays)
  const defTypicalMin = Math.round((defDayMin * 2 + defNightMin) / 3)

  const feedRows = records.filter((r) => isFeedRecord(r) && r.at >= winStart && r.at <= cutoff).sort((a, b) => a.at - b.at)
  const poopRows = records
    .filter((r) => r && r.type === 'poop' && Number.isFinite(r.at) && r.at >= winStart && r.at <= cutoff)
    .sort((a, b) => a.at - b.at)

  const intervals = [], dayIntervals = [], nightIntervals = []
  for (let i = 1; i < feedRows.length; i++) {
    const mins = (feedRows[i].at - feedRows[i - 1].at) / 60000
    if (mins < 25 || mins > 660) continue
    const item = { value: mins, weight: recencyWeight(feedRows[i].at, targetDay) }
    intervals.push(item)
    ;(isDayHour(new Date(feedRows[i - 1].at).getHours()) ? dayIntervals : nightIntervals).push(item)
  }
  const overallMean = weightedRobustMean(intervals)
  const typicalIntervalMin = intervals.length >= 2
    ? Math.round(overallMean) : intervals.length === 1 ? Math.round((intervals[0].value + defTypicalMin) / 2) : defTypicalMin
  const dayIntervalMin = dayIntervals.length >= 2
    ? Math.round(weightedRobustMean(dayIntervals))
    : dayIntervals.length === 1 ? Math.round((dayIntervals[0].value + defDayMin) / 2)
      : intervals.length >= 2 ? Math.round(overallMean * 0.6 + defDayMin * 0.4) : defDayMin
  const nightIntervalMin = nightIntervals.length >= 2
    ? Math.round(weightedRobustMean(nightIntervals))
    : nightIntervals.length === 1 ? Math.round((nightIntervals[0].value + defNightMin) / 2)
      : intervals.length >= 2 ? Math.max(dayIntervalMin, Math.round(overallMean * 0.4 + defNightMin * 0.6)) : defNightMin

  const feedReady = feedRows.length >= 2, halfWin = intervalDispersion(intervals)
  const lastFeedAt = feedRows.length ? feedRows[feedRows.length - 1].at : null
  const activeNursing = Boolean(isToday && baby?.timers?.breast && baby.timers.breast.way !== '吸奶器')

  let nextAt = null, nextTime = '', nextWindow = '', countdownMinutes = null, feedStatus = ''
  if (isToday) {
    if (feedReady && lastFeedAt != null) {
      nextAt = lastFeedAt + stepMin(lastFeedAt, dayIntervalMin, nightIntervalMin) * 60000
      if (nextAt < now - 90 * 60000) {
        while (nextAt < now - halfWin * 60000) nextAt += stepMin(nextAt, dayIntervalMin, nightIntervalMin) * 60000
      }
      nextTime = timeKey(nextAt)
      nextWindow = formatWindow(nextAt, halfWin)
      countdownMinutes = Math.round((nextAt - now) / 60000)
    }
    feedStatus = activeNursing ? '正在亲喂中' : !feedReady ? '再记 1–2 次喂奶即可生成专属规律'
      : countdownMinutes > 15 ? formatCountdown(countdownMinutes)
        : countdownMinutes >= -15 ? '预计喂奶时段内' : '较平时推迟约 ' + Math.abs(countdownMinutes) + ' 分钟'
  } else {
    feedStatus = feedReady ? '当日平均间隔约 ' + round(typicalIntervalMin / 60, 1) + ' 小时' : '记录不足'
  }

  const bottleSamples = feedRows.filter((r) => r.type === 'bottle'), volReady = bottleSamples.length > 0
  const wantDay = isDayHour(new Date(nextAt ?? cutoff).getHours())
  const bucketBottles = bottleSamples.filter((r) => isDayHour(new Date(r.at).getHours()) === wantDay)
  const chosenBottles = bucketBottles.length >= 3 ? bucketBottles : bottleSamples
  const rawNextMl = volReady
    ? weightedRobustMean(chosenBottles.map((r) => ({ value: Number(r.ml), weight: recencyWeight(r.at, targetDay) })))
    : ageBottleDefault(ageDays)
  const nextBottleMl = Math.max(10, roundTo(rawNextMl, 5))
  const sortedMl = chosenBottles.map((r) => Number(r.ml)).sort((a, b) => a - b)
  const q25 = quantile(sortedMl, 0.25), q75 = quantile(sortedMl, 0.75)
  const useIqr = chosenBottles.length >= 4 && q75 - q25 >= 15
  const minMl = Math.max(10, roundTo(useIqr ? Math.min(q25, nextBottleMl - 5) : nextBottleMl - 15, 5))
  const maxMl = useIqr ? Math.max(minMl + 10, roundTo(Math.max(q75, nextBottleMl + 5), 5)) : roundTo(nextBottleMl + 15, 5)

  const dayFeeds = feedRows.filter((r) => dateKey(r.at) === targetDay)
  const loggedMl = dayFeeds.reduce((s, r) => s + (r.type === 'bottle' ? Number(r.ml) : 0), 0)
  let dailyWeightedSum = 0, dailyWeightTotal = 0
  for (let k = -13; k <= -1; k++) {
    const d = shift(targetDay, k), dayBottles = bottleSamples.filter((r) => dateKey(r.at) === d)
    if (dayBottles.length >= 2) {
      const w = recencyWeight(epoch(d, '12:00'), targetDay)
      dailyWeightedSum += dayBottles.reduce((s, r) => s + Number(r.ml), 0) * w
      dailyWeightTotal += w
    }
  }
  const avgDailyMl = dailyWeightTotal > 0 ? roundTo(dailyWeightedSum / dailyWeightTotal, 10) : 0

  const upcomingRaw = [], volCutoff = epoch(targetDay, '23:50')
  if (isToday && feedReady && nextAt != null) {
    let cursor = nextAt
    while (cursor < dayEnd && upcomingRaw.length < 16) {
      if (dateKey(cursor) === targetDay) upcomingRaw.push(cursor)
      cursor += stepMin(cursor, dayIntervalMin, nightIntervalMin) * 60000
    }
  }
  let projFeedCount = 0
  if (isToday && feedReady) projFeedCount = upcomingRaw.filter((t) => t <= volCutoff).length
  else if (isToday && volReady) {
    let cursor = lastFeedAt != null
      ? lastFeedAt + stepMin(lastFeedAt, dayIntervalMin, nightIntervalMin) * 60000
      : Math.max(cutoff, epoch(targetDay, '07:00'))
    while (cursor < Math.max(dayStart, cutoff - halfWin * 60000)) {
      cursor += stepMin(cursor, dayIntervalMin, nightIntervalMin) * 60000
    }
    while (cursor <= volCutoff && projFeedCount < 16) {
      projFeedCount++
      cursor += stepMin(cursor, dayIntervalMin, nightIntervalMin) * 60000
    }
  }

  const recent7Feeds = feedRows.filter((r) => r.at >= epoch(shift(targetDay, -6)))
  const bottleShare = recent7Feeds.length > 0
    ? recent7Feeds.filter((r) => r.type === 'bottle').length / recent7Feeds.length
    : feedRows.length > 0 ? bottleSamples.length / feedRows.length : 0

  let predictedTotalMl = 0
  if (volReady && (bottleShare > 0 || loggedMl > 0 || !isToday)) {
    const rawTotal = loggedMl + projFeedCount * bottleShare * nextBottleMl
    const blended = isToday && avgDailyMl > 0 && bottleShare > 0
      ? rawTotal * 0.65 + avgDailyMl * 0.35
      : !isToday && avgDailyMl > 0 && loggedMl === 0 ? avgDailyMl : rawTotal
    const roundedTotal = roundTo(blended, 10)
    predictedTotalMl = loggedMl > 0 ? Math.max(loggedMl, roundedTotal) : roundedTotal
  }
  const remainingMl = Math.max(0, predictedTotalMl - loggedMl)
  const progressPercent = predictedTotalMl > 0 ? Math.min(100, Math.round((loggedMl / predictedTotalMl) * 100)) : 0

  const actualSchedule = dayFeeds.map((r, i) => ({
    key: r.id || 'actual-' + i + '-' + r.at, actual: true, time: timeKey(r.at), window: '',
    label: actualFeedLabel(r), expectedMl: r.type === 'bottle' ? Number(r.ml) : null
  }))
  const predictedSchedule = upcomingRaw.map((t, i) => ({
    key: 'pred-feed-' + i, actual: false, time: timeKey(t), window: formatWindow(t, halfWin),
    label: '预计喂奶', expectedMl: volReady ? nextBottleMl : null
  }))
  const schedule = actualSchedule.concat(predictedSchedule).slice(0, 12)
  const loggedCount = actualSchedule.length, remainingCount = schedule.filter((s) => !s.actual).length

  const poopReady = poopRows.length >= 2
  const winRecords = records.filter((r) => r && Number.isFinite(r.at) && r.at >= winStart && r.at <= cutoff)
  let avgPerDay = 0
  if (poopRows.length > 0) {
    let firstDay = dateKey(Math.min(...winRecords.map((r) => r.at)))
    if (validDay(baby?.birth) && firstDay < baby.birth) firstDay = baby.birth
    let pWeighted = 0, dWeighted = 0
    for (let k = -Math.min(13, Math.max(0, days(firstDay, targetDay))); k <= 0; k++) {
      const d = shift(targetDay, k), w = recencyWeight(epoch(d, '12:00'), targetDay)
      pWeighted += poopRows.filter((r) => dateKey(r.at) === d).length * w
      dWeighted += (k === 0 && isToday ? Math.max(0.35, (cutoff - dayStart) / 86400000) : 1) * w
    }
    avgPerDay = dWeighted > 0 ? round(pWeighted / dWeighted, 1) : 0
  }
  const poopIntervals = []
  for (let i = 1; i < poopRows.length; i++) {
    const hrs = (poopRows[i].at - poopRows[i - 1].at) / 3600000
    if (hrs >= 0.25 && hrs <= 240) poopIntervals.push({ value: hrs, weight: recencyWeight(poopRows[i].at, targetDay) })
  }
  const rawPoopInt = weightedRobustMean(poopIntervals)
  const typicalIntervalHours = rawPoopInt != null ? round(rawPoopInt, 1) : null
  const lastPoopAt = poopRows.length ? poopRows[poopRows.length - 1].at : null
  const hoursSinceLast = lastPoopAt != null ? round(Math.max(0, cutoff - lastPoopAt) / 3600000, 1) : null
  const poopLoggedCount = poopRows.filter((r) => dateKey(r.at) === targetDay).length
  const [pattern, patternLabel] = !poopReady ? ['insufficient', '记录积累中']
    : avgPerDay >= 1.8 ? ['daily_multi', '每日多次']
      : avgPerDay >= 0.75 && (typicalIntervalHours == null || typicalIntervalHours <= 32)
        ? ['daily_regular', '每日规律'] : ['multi_day', '隔日/攒肚型']
  const { peakWindows, upcomingWindows, nextWindow: poopNext } = computePeakPoopWindows(poopRows, targetDay, cutoff, isToday)
  const reflexFeeds = records.filter((r) => isFeedRecord(r) && r.at >= winStart - 3600000 && r.at <= cutoff)
  const postFeedCount = poopRows.filter((p) => reflexFeeds.some((f) => {
    const end = f.at + (Number.isFinite(f.duration) && f.duration > 0 ? f.duration : 0)
    const d1 = (p.at - f.at) / 60000, d2 = (p.at - end) / 60000
    return (d1 >= 5 && d1 <= 50) || (d2 >= 5 && d2 <= 50)
  })).length
  const postFeedRate = poopRows.length ? Math.round((postFeedCount / poopRows.length) * 100) : 0
  const postFeedHint = poopRows.length >= 3 && postFeedRate >= 40 ? '常在喂奶后 15–45 分钟内排便' : ''
  const loCnt = Math.max(2, Math.floor(avgPerDay - 0.5))
  const expectedCountText = !poopReady ? (ageDays < 30 ? '2–4 次' : '1–2 次')
    : pattern === 'daily_multi' ? loCnt + '–' + Math.max(loCnt + 1, Math.ceil(avgPerDay + 0.8)) + ' 次'
      : pattern === 'daily_regular' ? '1–2 次' : '0–1 次'
  const poopStatus = !poopReady ? (isToday ? '再记 1–2 次排便即可识别高发时段' : '记录不足')
    : !isToday ? '当日记录 ' + poopLoggedCount + ' 次 · ' + patternLabel
      : pattern === 'multi_day'
        ? (poopLoggedCount > 0 ? '今日已记 ' + poopLoggedCount + ' 次 · ' + patternLabel
          : hoursSinceLast != null && typicalIntervalHours != null && hoursSinceLast >= typicalIntervalHours * 0.8
            ? '距上次约 ' + Math.round(hoursSinceLast) + ' 小时 · 接近排便周期'
            : '周期约 ' + Math.max(2, Math.round((typicalIntervalHours || 48) / 24)) + ' 天 1 次')
        : upcomingWindows.length ? '高发时段 ' + upcomingWindows[0] + (poopLoggedCount ? ' · 已记 ' + poopLoggedCount + ' 次' : '')
          : poopLoggedCount > 0 ? '今日已记 ' + poopLoggedCount + ' 次 · ' + patternLabel
            : peakWindows[0] ? '常见时段 ' + peakWindows[0] : patternLabel

  const sampleDays = new Set(feedRows.concat(poopRows).map((r) => dateKey(r.at))).size
  const [confidence, confidenceLabel] = sampleDays >= 5 ? ['high', '规律稳定']
    : sampleDays >= 2 ? ['medium', '初见规律'] : ['low', '样本积累中']

  return {
    day: targetDay, isToday, ready: feedReady || poopReady, confidence, confidenceLabel, sampleDays,
    feeding: {
      ready: feedReady, sampleCount: feedRows.length, activeNursing, typicalIntervalMin, dayIntervalMin, nightIntervalMin,
      halfWin, lastFeedAt, lastFeedTime: lastFeedAt != null ? timeKey(lastFeedAt) : '', nextAt, nextTime, nextWindow,
      countdownMinutes, statusText: feedStatus, loggedCount, remainingCount, expectedCount: loggedCount + remainingCount,
      schedule, volume: {
        ready: volReady, fromHistory: volReady, sampleCount: bottleSamples.length, bottleShare: round(bottleShare, 2),
        nextBottleMl, rangeMl: [minMl, maxMl], loggedMl, avgDailyMl, predictedTotalMl, remainingMl, progressPercent
      }
    },
    poop: {
      ready: poopReady, sampleCount: poopRows.length, pattern, patternLabel, avgPerDay, typicalIntervalHours, lastPoopAt,
      hoursSinceLast, loggedCount: poopLoggedCount, expectedCountText, peakWindows, upcomingWindows, nextWindow: poopNext,
      postFeedRate, postFeedHint, statusText: poopStatus
    },
    note: '基于近期照护记录智能推算，仅供日常安排参考，请优先按需喂养。'
  }
}

function laneForecasts(baby, day, now = Date.now()) {
  const targetDay = validDay(day) ? day : dateKey(now)
  if (targetDay !== dateKey(now)) return { feedBlocks: [], poopBlocks: [] }
  const f = predict(baby, targetDay, now), start = epoch(targetDay), span = epoch(shift(targetDay, 1)) - start
  const feedBlocks = f.feeding.schedule.filter((s) => !s.actual).map((s) => {
    const left = round(clamp(((epoch(targetDay, s.time) - start) * 100) / span, 0, 97.8), 1)
    return {
      key: s.key, left, width: round(Math.min(100 - left, 2.2), 1), time: s.time,
      label: s.time + ' ' + s.label + (s.expectedMl ? ' ' + s.expectedMl + 'ml' : '')
    }
  })
  const poopBlocks = f.poop.upcomingWindows.map((win, i) => {
    const left = round(clamp(((epoch(targetDay, win.split('–')[0]) - start) * 100) / span, 0, 95.8), 1)
    return {
      key: 'pred-poop-' + i, left, width: round(Math.min(100 - left, 8.3), 1), time: win,
      label: win + ' 预计排便高发'
    }
  })
  return { feedBlocks, poopBlocks }
}

module.exports = { predict, laneForecasts }
