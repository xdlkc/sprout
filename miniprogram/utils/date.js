const pad = (n) => String(n).padStart(2, '0')
const round = (n, digits = 1) => Number(Number(n).toFixed(digits))
const clamp = (n, min, max) => Math.max(min, Math.min(max, n))

function dateKey(value = Date.now()) {
  const d = new Date(value)
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
}
function timeKey(ms = Date.now()) {
  const d = new Date(ms)
  return pad(d.getHours()) + ':' + pad(d.getMinutes())
}
function epoch(day, time = '00:00') {
  const [y, m, d] = day.split('-').map(Number)
  const [h, min] = time.split(':').map(Number)
  return new Date(y, m - 1, d, h, min).getTime()
}
function shift(day, count) {
  const d = new Date(epoch(day, '12:00'))
  d.setDate(d.getDate() + count)
  return dateKey(d)
}
function days(a, b) {
  return Math.round((epoch(b, '12:00') - epoch(a, '12:00')) / 86400000)
}
function addMonths(day, months) {
  const d = new Date(epoch(day, '12:00'))
  const target = new Date(d.getFullYear(), d.getMonth() + months + 1, 0)
  target.setDate(Math.min(d.getDate(), target.getDate()))
  return dateKey(target)
}
function validDay(day) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && dateKey(epoch(day)) === day
}
function prettyDay(day, weekday = false) {
  const d = new Date(epoch(day, '12:00'))
  return (
    d.getMonth() + 1 + '月' + d.getDate() + '日' + (weekday ? ' · 周' + '日一二三四五六'[d.getDay()] : '')
  )
}
function clock(ms) {
  const seconds = Math.floor(Math.max(0, ms) / 1000)
  return pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60)
}
module.exports = {
  pad,
  round,
  clamp,
  dateKey,
  timeKey,
  epoch,
  shift,
  days,
  addMonths,
  validDay,
  prettyDay,
  clock
}
