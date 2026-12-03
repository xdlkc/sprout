const { dateKey, days } = require('./date')
let sequence = 0
function uid() {
  return (
    Date.now().toString(36) + '-' + (++sequence).toString(36) + '-' + Math.random().toString(36).slice(2, 8)
  )
}
function postpartumStage(birth) {
  const age = days(birth, dateKey())
  return age < 7 ? 0 : age < 14 ? 1 : age < 30 ? 2 : 3
}
function profile(fields) {
  const birth = fields.birth || dateKey()
  return {
    id: uid(),
    name: '',
    sex: 'girls',
    birth,
    gest: 40,
    demo: false,
    delivery: '顺产',
    stage: postpartumStage(birth),
    items: [],
    records: [],
    days: {},
    timers: {},
    checked: {},
    ...fields
  }
}
function initial() {
  const b = profile({ name: '宝宝', onboarding: true })
  return { version: 1, active: b.id, large: false, babies: [b] }
}
module.exports = { uid, profile, initial, postpartumStage }
