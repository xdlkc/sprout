import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { runtime } from './runtime.mjs'

const require = createRequire(import.meta.url)
const date = require('../miniprogram/utils/date.js')
const forecast = require('../miniprogram/utils/forecast.js')

const { epoch, shift } = date

function makeBottle(day, time, ml, id) {
  return { id: id || `b-${day}-${time}`, type: 'bottle', milk: '配方奶', ml, flags: [], at: epoch(day, time) }
}
function makeBreast(day, time, minutes = 15, way = '亲喂', id) {
  return {
    id: id || `n-${day}-${time}`,
    type: 'breast',
    way,
    side: '左侧',
    duration: minutes * 60000,
    ...(way === '吸奶器' ? { pumpedMl: 110 } : { drained: '左侧' }),
    at: epoch(day, time)
  }
}
function makePoop(day, time, id) {
  return {
    id: id || `p-${day}-${time}`,
    type: 'poop',
    color: '黄金色',
    texture: ['软糊'],
    amount: '中量',
    at: epoch(day, time)
  }
}

test('forecast.js stays pure CommonJS under 320 lines and handles empty or newborn profiles across age brackets', () => {
  const source = fs.readFileSync(new URL('../miniprogram/utils/forecast.js', import.meta.url), 'utf8')
  const lineCount = source.split('\n').length
  assert.ok(lineCount < 320, `expected < 320 lines, got ${lineCount}`)
  assert.ok(!/\bwx\.|\bfetch\(/.test(source), 'forecast.js must have zero network or wx API calls')

  const today = '2026-12-02'
  const now = epoch(today, '10:00')
  const blank = forecast.predict(null, today, now)
  assert.equal(blank.isToday, true)
  assert.equal(blank.ready, false)
  assert.equal(blank.confidence, 'low')
  assert.equal(blank.confidenceLabel, '样本积累中')
  assert.equal(blank.sampleDays, 0)
  assert.equal(blank.feeding.ready, false)
  assert.equal(blank.feeding.statusText, '样本积累中')
  assert.equal(blank.feeding.volume.ready, false)
  assert.equal(blank.feeding.volume.fromHistory, false)
  assert.equal(blank.feeding.volume.predictedTotalMl, 0)
  assert.equal(blank.poop.ready, false)
  assert.equal(blank.poop.pattern, 'insufficient')
  assert.equal(blank.poop.patternLabel, '记录积累中')
  assert.match(blank.note, /按需喂养/)

  const brackets = [
    [10, 150, 180, 60],
    [20, 150, 180, 90],
    [60, 180, 240, 120],
    [120, 210, 300, 150],
    [210, 240, 360, 180]
  ]
  for (const [age, expDay, expNight, expMl] of brackets) {
    const res = forecast.predict({ birth: shift(today, -age), records: [] }, today, now)
    assert.equal(res.feeding.dayIntervalMin, expDay)
    assert.equal(res.feeding.nightIntervalMin, expNight)
    assert.equal(res.feeding.volume.nextBottleMl, null)
    assert.deepEqual(res.feeding.volume.rangeMl, [])
  }
})

test('breast-pump sessions are excluded from baby feeding intervals and active direct nursing shows 正在亲喂中', () => {
  const today = '2026-12-02'
  const now = epoch(today, '11:00')
  const records = [
    makeBottle(today, '07:00', 120),
    makeBreast(today, '08:30', 15, '吸奶器'),
    makeBottle(today, '10:00', 120),
    makeBreast(today, '10:30', 15, '吸奶器')
  ]
  const res = forecast.predict({ birth: shift(today, -45), records, timers: {} }, today, now)
  assert.equal(res.feeding.ready, true)
  assert.equal(res.feeding.sampleCount, 2)
  assert.equal(res.feeding.loggedCount, 2)
  assert.equal(res.feeding.lastFeedTime, '10:00')
  assert.equal(res.feeding.dayIntervalMin, 180)
  assert.equal(res.feeding.nextTime, '13:00')

  const pumpingActive = forecast.predict(
    { birth: shift(today, -45), records, timers: { breast: { started: now - 300000, way: '吸奶器' } } },
    today,
    now
  )
  assert.equal(pumpingActive.feeding.activeNursing, false)
  assert.equal(pumpingActive.feeding.statusText, '约 2 小时后')

  const nursingActive = forecast.predict(
    { birth: shift(today, -45), records, timers: { breast: { started: now - 300000, way: '亲喂' } } },
    today,
    now
  )
  assert.equal(nursingActive.feeding.activeNursing, true)
  assert.equal(nursingActive.feeding.statusText, '正在亲喂中')
})

test('inter-feed interval modeling rejects <25m taps and >660m gaps, winsorizes outliers, and weights recent days', () => {
  const today = '2026-12-02'
  const records = []
  // Older days (days -12..-8, weight 1): 150m daytime intervals
  for (let k = -12; k <= -8; k++) {
    const d = shift(today, k)
    records.push(makeBottle(d, '07:00', 100), makeBottle(d, '09:30', 100), makeBottle(d, '12:00', 100))
  }
  // Recent 3 days (days -2..0, weight 3): 210m daytime intervals (4*210=840m) + 300m night intervals (2*300=600m)
  for (let k = -2; k <= -1; k++) {
    const d = shift(today, k)
    records.push(
      makeBottle(d, '08:00', 140),
      makeBottle(d, '08:10', 30, `dup-${d}`), // 10m combo top-up (< 25m -> rejected from intervals)
      makeBottle(d, '11:40', 140), // 210m from 08:10
      makeBottle(d, '15:10', 140), // 210m
      makeBottle(d, '18:40', 140), // 210m
      makeBottle(d, '22:10', 160), // 210m (from 18:40); night start -> 03:10 next day is 300m
      makeBottle(shift(d, 1), '03:10', 160) // 300m; night start -> 08:00 next day is 290m
    )
  }
  records.push(
    makeBottle(today, '08:00', 140),
    makeBottle(today, '17:40', 140) // single 580m daytime outlier -> IQR-trimmed
  )

  const res = forecast.predict({ birth: shift(today, -75), records }, today, epoch(today, '18:10'))
  assert.equal(res.confidence, 'high')
  assert.equal(res.confidenceLabel, '规律稳定')
  assert.ok(res.sampleDays >= 5)
  // Recent 210m intervals (weight 3) outweigh older 150m intervals (weight 1), and 580m is winsorized
  assert.ok(res.feeding.dayIntervalMin >= 180 && res.feeding.dayIntervalMin <= 215, `got ${res.feeding.dayIntervalMin}`)
  assert.ok(res.feeding.nightIntervalMin >= 285 && res.feeding.nightIntervalMin <= 315, `got ${res.feeding.nightIntervalMin}`)
  assert.ok(res.feeding.halfWin >= 15 && res.feeding.halfWin <= 35)
})

test('countdown formatting covers upcoming, in-window, overdue <=90m, and missed-log cycle advancement >90m', () => {
  const today = '2026-12-02'
  const d1 = shift(today, -1)
  const baseRecords = [
    makeBottle(d1, '08:00', 120),
    makeBottle(d1, '11:00', 120),
    makeBottle(d1, '14:00', 120),
    makeBottle(today, '08:00', 120),
    makeBottle(today, '11:00', 120)
  ]
  const baby = { birth: shift(today, -60), records: baseRecords }

  // nextAt = 14:00 (180m after 11:00)
  const h90 = forecast.predict(baby, today, epoch(today, '12:30'))
  assert.equal(h90.feeding.nextTime, '14:00')
  assert.equal(h90.feeding.countdownMinutes, 90)
  assert.equal(h90.feeding.statusText, '约 1 小时 30 分钟后')

  const h120 = forecast.predict(baby, today, epoch(today, '12:00'))
  assert.equal(h120.feeding.statusText, '约 2 小时后')

  const m45 = forecast.predict(baby, today, epoch(today, '13:15'))
  assert.equal(m45.feeding.statusText, '约 45 分钟后')

  const inWin = forecast.predict(baby, today, epoch(today, '14:10'))
  assert.equal(inWin.feeding.countdownMinutes, -10)
  assert.equal(inWin.feeding.statusText, '预计喂奶时段内')

  const overdue = forecast.predict(baby, today, epoch(today, '14:40'))
  assert.equal(overdue.feeding.countdownMinutes, -40)
  assert.equal(overdue.feeding.statusText, '较平时推迟约 40 分钟')

  // Missed log (> 90m past 14:00, e.g. now = 16:30 -> advances 14:00 + 180m = 17:00)
  const missed = forecast.predict(baby, today, epoch(today, '16:30'))
  assert.equal(missed.feeding.nextTime, '17:00')
  assert.equal(missed.feeding.countdownMinutes, 30)
  assert.equal(missed.feeding.statusText, '约 30 分钟后')
})

test('milk volume handles exclusive breastfeeding, mixed feeding bottleShare, and full-day bottle progress', () => {
  const today = '2026-12-02'
  const now = epoch(today, '11:30')

  // 1. Exclusively breastfed baby (0 bottles)
  const ebfRecords = []
  for (let k = -3; k <= -1; k++) {
    const d = shift(today, k)
    ebfRecords.push(makeBreast(d, '07:00'), makeBreast(d, '10:00'), makeBreast(d, '13:00'), makeBreast(d, '16:00'))
  }
  ebfRecords.push(makeBreast(today, '07:30'), makeBreast(today, '10:30'))
  const ebf = forecast.predict({ birth: shift(today, -50), records: ebfRecords }, today, now)
  assert.equal(ebf.feeding.ready, true)
  assert.equal(ebf.feeding.volume.ready, false)
  assert.equal(ebf.feeding.volume.fromHistory, false)
  assert.equal(ebf.feeding.volume.loggedMl, 0)
  assert.equal(ebf.feeding.volume.predictedTotalMl, 0)
  assert.equal(ebf.feeding.volume.remainingMl, 0)
  assert.equal(ebf.feeding.schedule.find((s) => !s.actual).expectedMl, null)

  // 2. Mixed-fed baby (50% direct breast, 50% 120ml bottle -> ~360 ml/day across 3 bottles + 3 breastfeeds)
  const mixedRecords = []
  for (let k = -4; k <= -1; k++) {
    const d = shift(today, k)
    mixedRecords.push(
      makeBreast(d, '06:30'),
      makeBottle(d, '09:30', 120),
      makeBreast(d, '12:30'),
      makeBottle(d, '15:30', 120),
      makeBreast(d, '18:30'),
      makeBottle(d, '21:30', 120)
    )
  }
  mixedRecords.push(makeBreast(today, '06:30'), makeBottle(today, '09:30', 120))
  const mixed = forecast.predict({ birth: shift(today, -60), records: mixedRecords }, today, now)
  assert.equal(mixed.feeding.volume.ready, true)
  assert.equal(mixed.feeding.volume.bottleShare, 0.5)
  assert.equal(mixed.feeding.volume.nextBottleMl, 120)
  assert.equal(mixed.feeding.volume.avgDailyMl, 360)
  assert.equal(mixed.feeding.volume.loggedMl, 120)
  assert.ok(mixed.feeding.volume.predictedTotalMl >= 330 && mixed.feeding.volume.predictedTotalMl <= 390)
  assert.equal(mixed.feeding.volume.remainingMl, mixed.feeding.volume.predictedTotalMl - 120)

  // 3. Exclusively bottle-fed baby + extra intake today guarantees predictedTotalMl >= loggedMl & schedule <= 12
  const bottleRecords = []
  for (let k = -3; k <= -1; k++) {
    const d = shift(today, k)
    bottleRecords.push(
      makeBottle(d, '07:00', 120),
      makeBottle(d, '10:30', 130),
      makeBottle(d, '14:00', 120),
      makeBottle(d, '17:30', 130),
      makeBottle(d, '22:30', 160)
    )
  }
  bottleRecords.push(makeBottle(today, '07:00', 150), makeBottle(today, '10:30', 150))
  const bot = forecast.predict({ birth: shift(today, -65), records: bottleRecords }, today, epoch(today, '11:00'))
  assert.equal(bot.feeding.volume.loggedMl, 300)
  assert.ok(bot.feeding.volume.nextBottleMl % 5 === 0)
  assert.ok(bot.feeding.volume.predictedTotalMl >= 600 && bot.feeding.volume.predictedTotalMl % 10 === 0)
  assert.ok(bot.feeding.volume.progressPercent > 0 && bot.feeding.volume.progressPercent < 100)
  assert.ok(bot.feeding.schedule.length <= 12)
  assert.equal(bot.feeding.expectedCount, bot.feeding.loggedCount + bot.feeding.remainingCount)

  // Even if loggedMl exceeds historical daily average late at night, predictedTotalMl >= loggedMl
  const extraRecords = bottleRecords.concat([
    makeBottle(today, '14:00', 180),
    makeBottle(today, '17:30', 180),
    makeBottle(today, '21:00', 180)
  ])
  const late = forecast.predict({ birth: shift(today, -65), records: extraRecords }, today, epoch(today, '23:55'))
  assert.equal(late.feeding.volume.loggedMl, 840)
  assert.ok(late.feeding.volume.predictedTotalMl >= 840)
  assert.equal(late.feeding.volume.progressPercent, 100)
})

test('poop prediction classifies patterns, extracts circular cross-midnight peak windows, and detects post-feed reflex', () => {
  const today = '2026-12-02'

  // 1. Daily multi pattern + strong post-feed gastrocolic reflex + cross-midnight peak (23:30 & 00:20)
  const multiRecords = []
  for (let k = -5; k <= -1; k++) {
    const d = shift(today, k)
    multiRecords.push(
      makeBreast(d, '08:00', 20), // ends 08:20
      makePoop(d, '08:40'),       // 20m after nursing end -> gastrocolic hit!
      makeBottle(d, '14:00', 120),
      makePoop(d, '14:25'),       // 25m after bottle start -> gastrocolic hit!
      makeBottle(d, '23:10', 120),
      makePoop(d, '23:40')        // late night + 30m after bottle -> gastrocolic hit!
    )
    multiRecords.push(makePoop(shift(d, 1), '00:20')) // wraps across midnight with 23:40!
  }
  const multi = forecast.predict({ birth: shift(today, -25), records: multiRecords }, today, epoch(today, '10:00'))
  assert.equal(multi.poop.ready, true)
  assert.equal(multi.poop.pattern, 'daily_multi')
  assert.equal(multi.poop.patternLabel, '每日多次')
  assert.ok(multi.poop.avgPerDay >= 2.5)
  assert.ok(multi.poop.peakWindows.length >= 2 && multi.poop.peakWindows.length <= 3)
  assert.ok(multi.poop.peakWindows.includes('23:00–01:00'), `expected cross-midnight peak in ${multi.poop.peakWindows}`)
  assert.ok(multi.poop.upcomingWindows.includes('14:00–16:00'))
  assert.ok(!multi.poop.upcomingWindows.includes('08:00–10:00'), '08:00–10:00 ended at cutoff 10:00')
  assert.ok(multi.poop.postFeedRate >= 60)
  assert.equal(multi.poop.postFeedHint, '常在喂奶后 15–45 分钟内排便')

  // 2. Daily regular pattern without post-feed correlation
  const regRecords = []
  for (let k = -6; k <= -1; k++) {
    const d = shift(today, k)
    regRecords.push(makeBottle(d, '07:30', 140), makePoop(d, '10:15'))
  }
  const reg = forecast.predict({ birth: shift(today, -95), records: regRecords }, today, epoch(today, '09:00'))
  assert.equal(reg.poop.pattern, 'daily_regular')
  assert.equal(reg.poop.patternLabel, '每日规律')
  assert.equal(reg.poop.expectedCountText, '1–2 次')
  assert.equal(reg.poop.postFeedRate, 0)
  assert.equal(reg.poop.postFeedHint, '')
  assert.equal(reg.poop.nextWindow, '10:00–12:00')

  // 3. Multi-day (隔日/攒肚型) pattern
  const sparseRecords = []
  for (let k = -10; k <= 0; k++) sparseRecords.push(makeBreast(shift(today, k), '09:00'))
  sparseRecords.push(
    makePoop(shift(today, -9), '11:00'),
    makePoop(shift(today, -6), '11:30'),
    makePoop(shift(today, -3), '11:00')
  )
  const sparse = forecast.predict({ birth: shift(today, -80), records: sparseRecords }, today, epoch(today, '09:00'))
  assert.equal(sparse.poop.pattern, 'multi_day')
  assert.equal(sparse.poop.patternLabel, '隔日/攒肚型')
  assert.equal(sparse.poop.expectedCountText, '0–1 次')
  assert.ok(sparse.poop.typicalIntervalHours >= 68 && sparse.poop.typicalIntervalHours <= 76)
  assert.equal(sparse.poop.hoursSinceLast, 70)
  assert.match(sparse.poop.statusText, /接近排便周期/)
})

test('past-day predict (!isToday) disables live countdowns and laneForecasts maps today 24h blocks cleanly', (t) => {
  const today = '2026-12-02'
  const yesterday = shift(today, -1)
  const now = epoch(today, '09:30')
  const records = [
    makeBottle(shift(today, -2), '08:00', 120),
    makeBottle(shift(today, -2), '11:00', 120),
    makePoop(shift(today, -2), '15:20'),
    makeBottle(yesterday, '08:00', 120),
    makeBottle(yesterday, '11:00', 120),
    makeBottle(yesterday, '14:00', 120),
    makePoop(yesterday, '15:30'),
    makeBottle(today, '08:00', 120)
  ]
  const baby = { birth: shift(today, -60), records }

  const past = forecast.predict(baby, yesterday, now)
  assert.equal(past.isToday, false)
  assert.equal(past.feeding.nextAt, null)
  assert.equal(past.feeding.nextTime, '')
  assert.equal(past.feeding.nextWindow, '')
  assert.equal(past.feeding.countdownMinutes, null)
  assert.equal(past.feeding.statusText, '当日平均间隔约 3 小时')
  assert.equal(past.feeding.remainingCount, 0)
  assert.ok(past.feeding.schedule.every((s) => s.actual))
  assert.deepEqual(past.poop.upcomingWindows, [])
  assert.deepEqual(forecast.laneForecasts(baby, yesterday, now), { feedBlocks: [], poopBlocks: [] })

  const lanes = forecast.laneForecasts(baby, today, now)
  assert.ok(lanes.feedBlocks.length >= 3)
  assert.equal(lanes.feedBlocks[0].time, '11:00')
  for (const b of lanes.feedBlocks) {
    assert.ok(b.left >= 0 && b.left <= 100 && b.left + b.width <= 100)
    assert.equal(b.width, 2.2)
    assert.match(b.label, /预计喂奶/)
  }
  assert.equal(lanes.poopBlocks.length, 1)
  assert.equal(lanes.poopBlocks[0].time, '15:00–17:00')
  assert.equal(lanes.poopBlocks[0].width, 8.3)
  assert.ok(lanes.poopBlocks[0].left + lanes.poopBlocks[0].width <= 100)

  // Smoke-check real built-in Sprout demo profiles
  const h = runtime(t, { now })
  for (const demoBaby of h.util('store').load().babies) {
    const dPred = forecast.predict(demoBaby, date.dateKey(now), now)
    const dLanes = forecast.laneForecasts(demoBaby, date.dateKey(now), now)
    assert.equal(typeof dPred.feeding.statusText, 'string')
    assert.equal(typeof dPred.poop.statusText, 'string')
    assert.ok(Array.isArray(dLanes.feedBlocks) && Array.isArray(dLanes.poopBlocks))
  }
})

test('medium confidence, single-bottle projection, day/night bottle buckets, and 23:00–01:00 lane clamping work cleanly', () => {
  const today = '2026-12-02'
  // Single bottle feed ever: feeding.ready is false, volume.ready is true, projects remaining daily milk smoothly
  const single = forecast.predict(
    { birth: shift(today, -40), records: [makeBottle(today, '08:00', 110)] },
    today,
    epoch(today, '08:30')
  )
  assert.equal(single.confidence, 'low')
  assert.equal(single.feeding.ready, false)
  assert.equal(single.feeding.volume.ready, true)
  assert.equal(single.feeding.volume.nextBottleMl, 110)
  assert.ok(single.feeding.volume.predictedTotalMl >= 440)

  // 3 sample days -> confidence 'medium' ('初见规律'), and >= 3 night bottles (170ml) vs day bottles (120ml)
  const bucketRecords = []
  for (let k = -2; k <= 0; k++) {
    const d = shift(today, k)
    bucketRecords.push(
      makeBottle(d, '09:00', 120),
      makeBottle(d, '13:00', 120),
      makeBottle(d, '20:00', 120),
      makePoop(d, '23:30')
    )
    if (k < 0) bucketRecords.push(makeBottle(d, '23:00', 170), makeBottle(shift(d, 1), '03:00', 170))
  }
  // At 20:30, lastFeed was 20:00 (dayInterval ~210-240m -> nextAt >= 22:00 night hour -> uses night bottle bucket!)
  const nightPred = forecast.predict({ birth: shift(today, -90), records: bucketRecords }, today, epoch(today, '20:30'))
  assert.equal(nightPred.confidence, 'medium')
  assert.equal(nightPred.confidenceLabel, '初见规律')
  assert.equal(nightPred.feeding.volume.nextBottleMl, 170)

  const lanes = forecast.laneForecasts({ birth: shift(today, -90), records: bucketRecords }, today, epoch(today, '20:30'))
  assert.equal(lanes.poopBlocks[0].time, '23:00–01:00')
  assert.ok(lanes.poopBlocks[0].left + lanes.poopBlocks[0].width <= 100)
})


test('breastfeeding without bottle samples never produces bottle volume targets; sparse intervals stay low confidence', () => {
  const day = '2026-06-15', now = epoch(day, '12:00')
  const records = [-5, -3, -1, 0].map((lag) => ({ type: 'breast', at: epoch(shift(day, lag), '08:00'), duration: 600000 }))
  const f = forecast.predict({ birth: '2026-04-01', records }, day, now)
  assert.equal(f.confidence, 'low')
  assert.equal(f.confidenceLabel, '样本积累中')
  assert.deepEqual([f.feeding.volume.nextBottleMl, f.feeding.volume.rangeMl, f.feeding.volume.predictedTotalMl, f.feeding.volume.remainingMl, f.feeding.volume.progressPercent], [null, [], 0, 0, 0])
})
