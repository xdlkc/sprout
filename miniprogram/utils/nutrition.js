const { round, epoch, shift, dateKey } = require('./date')
const { getFood, hasAllergen } = require('./food-catalog')

const slots = ['早餐', '早点', '午餐', '午点', '晚餐', '夜宵']
const times = ['07:30', '10:00', '12:00', '15:00', '18:00', '20:30']
const associationWindow = 48 * 3600000

// Keep the original group names available to callers using the earlier preset picker.
const foodGroups = {
  主食: ['小米粥', '杂粮饭', '山药面'],
  蛋白: ['清蒸鲈鱼', '虾仁蒸蛋', '猪肝瘦肉', '乌鸡清汤', '纯牛奶', '海鲜'],
  果蔬: ['油麦菜', '西兰花', '苹果热吃'],
  慎吃预警: ['浓猪蹄汤', '月子米酒', '辛辣']
}

const nutritionGroups = [
  { id: 'grain', label: '谷薯主食', short: '谷薯' },
  { id: 'protein', label: '鱼禽蛋肉', short: '蛋白' },
  { id: 'veg', label: '蔬菜菌菇', short: '蔬菌' },
  { id: 'dairy', label: '奶豆坚果', short: '奶豆' },
  { id: 'fruit', label: '温和水果', short: '水果' }
]

const customGroupRules = [
  ['grain', /粥|饭|面|包|馒头|花卷|饺|馄饨|云吞|抄手|粉|河粉|年糕|发糕|饼|薯|芋|玉米|燕麦/],
  ['protein', /鸡|鸭|鹅|鸽|猪|牛|羊|排骨|里脊|肉|肝|腰|肚|鱼|虾|蟹|贝|蚝|鲍|蛤|参|花胶|蛋/],
  ['veg', /菜|瓜|菇|笋|藕|萝卜|土豆|山药|木耳|银耳|番茄|西红柿|椒|茄|芦笋|秋葵|豆角|荷兰豆|豆芽|海带|紫菜|裙带菜/],
  ['dairy', /奶|酸奶|芝士|乳酪|豆浆|豆腐|千张|百叶|腐竹|豆干|毛豆|核桃|芝麻|杏仁|巴旦木|腰果|开心果|花生|松子/],
  ['fruit', /果|蕉|莓|桃|梨|橙|橘|沃柑|柚|樱桃|车厘子|葡萄|木瓜|瓜|枣|桂圆|龙眼|荔枝|枸杞|桑葚/],
  ['soup', /汤|羹|饮|水|茶|露|糊|浆/]
]

const quickTags = ['补铁', '汤水催乳', '高蛋白', '温和易消化', '富含钙', '膳食纤维', '促愈合', '回奶慎选']

const slotCombos = [
  [
    { label: '元气早餐', foods: ['南瓜小米粥', '水煮蛋', '纯牛奶'] },
    { label: '养胃软面', foods: ['山药面', '蒸蛋羹', '小白菜'] },
    { label: '气血红润', foods: ['红枣山药粥', '荷包蛋', '黑豆浆'] },
    { label: '家常早点', foods: ['小米粥', '肉包', '西兰花'] }
  ],
  [
    { label: '温润炖奶', foods: ['木瓜牛奶炖雪蛤', '全麦饼干'] },
    { label: '五红气血', foods: ['五红汤', '蒸蛋糕'] },
    { label: '润燥果点', foods: ['银耳莲子羹', '苹果热吃', '核桃'] },
    { label: '高钙酸奶', foods: ['无糖酸奶', '蓝莓', '巴旦木'] }
  ],
  [
    { label: '促愈合餐', foods: ['杂粮饭', '清蒸鲈鱼', '西兰花', '鲫鱼豆腐汤'] },
    { label: '产后补铁', foods: ['二米饭', '猪肝瘦肉', '苋菜', '紫菜蛋花汤'] },
    { label: '催乳滋补', foods: ['米饭', '花生猪蹄汤', '丝瓜', '香菇'] },
    { label: '番茄牛腩', foods: ['糙米饭', '西红柿牛腩汤', '菜心', '胡萝卜'] }
  ],
  [
    { label: '暖胃汤面', foods: ['鸡汤面', '荷包蛋'] },
    { label: '助眠温奶', foods: ['温牛奶', '苏打饼干'] },
    { label: '催乳甜品', foods: ['酒酿圆子'] },
    { label: '黑芝麻糊', foods: ['黑芝麻糊', '红枣'] }
  ]
]

function mealCombos(slot = 0) {
  if (slot === 0) return slotCombos[0]
  if (slot === 1 || slot === 3) return slotCombos[1]
  if (slot === 5) return slotCombos[3]
  return slotCombos[2]
}

function groupsForFood(name) {
  const preset = getFood(name)
  if (preset) return preset.groups
  const matched = customGroupRules.filter(([, re]) => re.test(name)).map(([id]) => id)
  return matched
}

function diversity(day) {
  const buckets = new Map(nutritionGroups.map((g) => [g.id, new Set()]))
  const soups = new Set()
  for (const meal of day?.meals || []) {
    for (const food of meal.foods || []) {
      for (const group of groupsForFood(food)) {
        if (group === 'soup') soups.add(food)
        else if (buckets.has(group)) buckets.get(group).add(food)
      }
    }
  }
  const groups = nutritionGroups.map((g) => {
    const list = Array.from(buckets.get(g.id))
    return { ...g, covered: list.length > 0, count: list.length, foods: list }
  })
  const coveredCount = groups.filter((g) => g.covered).length
  return {
    groups,
    coveredCount,
    totalGroups: nutritionGroups.length,
    soupCount: soups.size,
    score: coveredCount * 20
  }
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
function hasMeal(meal) {
  return Boolean(meal && (meal.foods?.length || meal.photo || meal.status?.length))
}
function macros(day) {
  return ['蛋白质', '铁', '钙', '膳食纤维'].map((name, i) => {
    const entries = []
    day.meals.forEach((m, j) =>
      m.foods.forEach((food) => {
        const preset = getFood(food)
        const n = preset && preset.nutrients[i]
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
      color: ['var(--plot-green)', 'var(--plot-clay)', 'var(--plot-blue)', 'var(--plot-violet)'][i],
      percent: Math.min(100, (total / target) * 100),
      entries
    }
  })
}
function associations(baby, day) {
  const matches = []
  const lo = epoch(day)
  const hi = epoch(shift(day, 1))
  const earliest = dateKey(lo - associationWindow)
  const symptoms = baby.records.filter(
    (r) => (r.type === 'poop' && (r.texture || []).includes('粘液血丝')) || (r.type === 'health' && r.eczema)
  )
  for (const [d, journal] of Object.entries(baby.records ? baby.days : baby.days || {})) {
    if (d < earliest || d > day) continue
    journal.meals.forEach((m, i) => {
      const foods = m.foods.filter(hasAllergen)
      const at = epoch(d, m.time || times[i])
      if (!foods.length) return
      symptoms.forEach((r) => {
        if (r.at >= at && r.at - at <= associationWindow && ((r.at >= lo && r.at < hi) || d === day)) {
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

module.exports = {
  slots,
  times,
  stages,
  foodGroups,
  nutritionGroups,
  NUTRITION_GROUPS: nutritionGroups,
  quickTags,
  mealCombos,
  groupsForFood,
  diversity,
  advice,
  emptyDay,
  hasMeal,
  macros,
  associations
}
