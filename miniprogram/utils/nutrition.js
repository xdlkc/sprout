const { round, epoch, shift } = require('./date')
const slots = ['早餐', '早点', '午餐', '午点', '晚餐', '夜宵']
const times = ['07:30', '10:00', '12:00', '15:00', '18:00', '20:30']
const foodGroups = {
  主食: ['小米粥', '杂粮饭', '山药面'],
  蛋白: ['清蒸鲈鱼', '虾仁蒸蛋', '猪肝瘦肉', '乌鸡清汤', '纯牛奶', '海鲜'],
  果蔬: ['油麦菜', '西兰花', '苹果热吃'],
  慎吃预警: ['浓猪蹄汤', '月子米酒', '辛辣']
}
// One reference serving per selected preset. Custom foods have no invented nutrient values.
const nutrients = {
  小米粥: [3, 1, 10, 1.2],
  杂粮饭: [4, 1.1, 15, 2.8],
  山药面: [5, 0.8, 20, 2],
  清蒸鲈鱼: [20, 0.6, 55, 0],
  虾仁蒸蛋: [13, 1.5, 67, 0],
  猪肝瘦肉: [17, 7, 8, 0],
  乌鸡清汤: [7, 0.7, 14, 0],
  纯牛奶: [6.6, 0.1, 220, 0],
  油麦菜: [1.3, 0.9, 56, 1.5],
  西兰花: [3, 1, 47, 2.6],
  苹果热吃: [0.3, 0.2, 6, 2.1],
  浓猪蹄汤: [6, 0.6, 14, 0],
  燕麦水果碗: [6, 1.8, 55, 4],
  番茄浓汤: [2, 0.7, 22, 2]
}
const stages = ['第1周', '第2周', '第3-4周', '出了月子']
function advice(delivery, stage) {
  const first =
    delivery === '剖宫产' ? ['软面', '山药面', '鱼肉', '全谷物'] : ['小米粥', '杂粮饭', '西兰花', '杂粮饭']
  return [
    '宜 · ' + first[stage],
    '宜 · ' + ['蒸蛋', '清蒸鱼', '瘦肉', '时蔬'][stage],
    '忌 · ' + (stage % 2 ? '酒类' : '生食')
  ]
}
function emptyDay() {
  return { water: 0, meals: times.map((time) => ({ time, foods: [], status: [], photo: '' })) }
}
function macros(day) {
  return ['蛋白质', '铁', '钙', '膳食纤维'].map((name, i) => {
    const entries = []
    day.meals.forEach((m, j) =>
      m.foods.forEach((food) => {
        const n = (nutrients[food] || [])[i]
        if (n) entries.push({ label: slots[j] + ' · ' + food, value: n })
      })
    )
    const total = round(entries.reduce((sum, e) => sum + e.value, 0))
    const target = [75, 24, 1000, 25][i]
    return {
      name,
      total,
      target,
      unit: ['g', 'mg', 'mg', 'g'][i],
      color: ['#709478', '#cf916c', '#82a6b6', '#d5ae65'][i],
      percent: Math.min(100, (total / target) * 100),
      entries
    }
  })
}
function associations(baby, day) {
  const matches = []
  const lo = epoch(day)
  const hi = epoch(shift(day, 1))
  const symptoms = baby.records.filter(
    (r) => (r.type === 'poop' && r.texture.includes('粘液血丝')) || (r.type === 'health' && r.eczema)
  )
  for (const [d, journal] of Object.entries(baby.days)) {
    if (d < shift(day, -2) || d > day) continue
    journal.meals.forEach((m, i) => {
      const foods = m.foods.filter((f) => /牛奶|虾|海鲜|鲈鱼|贝类|螃蟹/.test(f))
      const at = epoch(d, m.time || times[i])
      if (!foods.length) return
      symptoms.forEach((r) => {
        if (r.at >= at && r.at - at <= 48 * 3600000 && ((r.at >= lo && r.at < hi) || d === day)) {
          matches.push({
            food: foods.join('、'),
            date: d,
            slot: slots[i],
            symptom: r.eczema ? '湿疹' : '粘液血丝便',
            at: r.at,
            id: r.id
          })
        }
      })
    })
  }
  return matches
}
module.exports = { slots, times, stages, foodGroups, advice, emptyDay, macros, associations }
