const { days, addMonths, dateKey } = require('./date')
const { stats } = require('./records')
const { art, icon } = require('./icons')

const scenes = {
  home: ['今天的喂养和睡眠怎么样？', '吸奶器与亲喂怎么安排？'],
  meals: ['哺乳期今天还可以补哪类食物？', '帮我看看今天的六餐搭配'],
  growth: ['解读宝宝最近的生长曲线', '整理下次儿保要带的测量记录'],
  moments: ['回顾宝宝最近的小进步', '帮我把今天的第一次写成手记']
}
const scenarios = [
  { id: 'poop', title: '拍照识便', hint: '选图发送，看颜色质地', art: art('poop'),
    prompt: '请结合宝宝月龄，描述照片中可见的便便颜色和质地、光线造成的不确定性，帮我拟一张待确认的大便手记卡。' },
  { id: 'meal', title: '拍餐盘入账', hint: '选图发送，估餐盘营养', art: art('meal'),
    prompt: '请辨认这份产后餐盘，按可见食材粗估营养，说明份量和过敏原的不确定性，给一条哺乳期搭配建议，再拟一张待确认的六餐手记卡。' },
  { id: 'log', title: '一句话记手记', hint: '一次记下多件事', art: icon('diary'),
    prompt: '刚喝了120ml奶粉，换了一片湿尿布，帮我一起记下' },
  { id: 'routine', title: '今日喂养睡眠复盘', hint: '看看下一顿和小睡', art: art('sleep'),
    prompt: '结合今天已记的奶量、亲喂和睡眠，帮我复盘作息。有足够记录时估计下一次喂养和小睡的时间范围。记录不足时说说还需要观察什么。' }
]
function age(birth, today) {
  const elapsed = Math.max(0, days(birth, today))
  let months = (Number(today.slice(0, 4)) - Number(birth.slice(0, 4))) * 12 +
    Number(today.slice(5, 7)) - Number(birth.slice(5, 7))
  if (addMonths(birth, months) > today) months--
  const extra = months > 0 ? days(addMonths(birth, months), today) : elapsed
  return { label: months > 0 ? months + '个月' + (extra ? extra + '天' : '') : elapsed === 0 ? '出生当天' : elapsed + '天',
    stage: elapsed <= 28 ? 0 : months < 6 ? 1 : 2 }
}
const agePrompts = [
  ['新生儿一天的湿尿布怎么数？', '怎样看出宝宝想吃奶了？'],
  ['宝宝的小睡间隔有变化吗？', '怎么读懂宝宝的饥饿信号？'],
  ['第一口辅食怎样记录？', '吃新食材后该观察什么？']
]
function context(baby, scene, today = dateKey()) {
  const a = age(baby.birth, today), s = stats(baby, today)
  return { ageLabel: a.label, prompts: [...(scenes[scene] || scenes.home), ...agePrompts[a.stage]],
    summary: ['奶量 ' + s.ml + ' ml', '亲喂 ' + s.breast + ' 分', '睡眠 ' + s.sleep + ' h', '便/尿 ' + s.poop + '/' + s.pee] }
}
function followUps(supplied, question, actions, scene) {
  const topic = question + ' ' + actions.map((a) => a.type).join(' ')
  let suggestions = ['今天还需要观察什么？', '帮我整理照护要点']
  if (/便便|大便|排便|便尿|尿布|poop|pee/.test(topic)) suggestions = ['下次换尿布要观察什么？', '今天的便尿次数是多少？']
  else if (/餐|食材|meal|营养/.test(topic) || scene === 'meals') suggestions = ['下一餐怎样搭配？', '今天还缺哪类食物？']
  else if (/曲线|体重|儿保|growth/.test(topic) || scene === 'growth') suggestions = ['下次测量要注意什么？', '帮我整理儿保问题']
  else if (/奶|睡|作息|sleep|bottle|breast/.test(topic)) suggestions = ['下一次小睡前看什么信号？', '今天一共喝了多少奶？']
  else if (scene === 'moments') suggestions = scenes.moments
  const items = Array.isArray(supplied) ? supplied.filter((s) => typeof s === 'string' && s.trim() && s.length <= 40).map((s) => s.trim()) : []
  return [...new Set([...items, ...suggestions, '下一次要补记什么？', '帮我列个观察清单'])].filter((s) => s !== question).slice(0, items.length >= 3 ? 3 : 2)
}
module.exports = { scenes, scenarios, age, context, followUps }
