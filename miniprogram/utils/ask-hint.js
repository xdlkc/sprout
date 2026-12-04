// Rotating example questions for the Home "问芽芽" bar. Hints only suggest; nothing is sent.
const DAY_MS = 24 * 3600 * 1000

function recentFever(b, now) {
  let latest = null
  for (const r of b?.records || []) {
    if (r?.sub !== '量体温' || !Number.isFinite(r.temp) || !(r.at <= now) || now - r.at > DAY_MS) continue
    if (!latest || r.at > latest.at) latest = r
  }
  return latest && latest.temp >= 37.3 ? latest.temp : null
}

function askHint(b, { now = Date.now(), viewer = false } = {}) {
  const temp = recentFever(b, now)
  if (temp != null) return '体温 ' + temp + '℃ 要紧吗？'
  if (viewer) return '宝宝最近吃睡怎么样？'
  const hour = new Date(now).getHours()
  if (hour < 6 || hour >= 22) return '宝宝夜醒频繁怎么办？'
  if (hour < 11) return '今天奶量大概要多少？'
  if (hour < 18) return '这个月龄白天睡多久合适？'
  return '睡前怎么哄宝宝更快入睡？'
}

module.exports = { askHint }
