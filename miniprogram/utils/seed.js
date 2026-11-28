const { dateKey, shift, epoch, days } = require('./date')
const { presets, blank } = require('./inventory')
const { emptyDay, times } = require('./nutrition')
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
// Photographs from the approved prototype: Tradimus, Neonatal stool.jpg (CC0),
// https://commons.wikimedia.org/wiki/File:Neonatal_stool.jpg and six Unsplash meals.
// IDs: 1517673400267-0251440c45dc, 1563636619-e9143da7973b, 1512621776951-a57141f2eefd,
// 1560806887-1e4cd0b6cbd6, 1547592180-85f173990554, 1547592166-23ac45744acd.
function example(name, sex, age, gest, today) {
  const b = profile({ name, sex, birth: shift(today, -age), gest, demo: true, stage: 3 })
  const products = presets.concat({ cat: '喂养器具', brand: '贝亲', name: '储奶袋', size: 50, unit: '片' })
  b.items = products.map((p, i) => ({
    ...blank(),
    ...p,
    id: uid(),
    qty: 1,
    temp: p.cat === '奶粉' ? 45 : '',
    remaining: [520, 800, 42, 236, 36][i],
    opened: i !== 1 && i !== 4,
    openDate: [shift(today, -9), '', shift(today, -4), shift(today, -6), ''][i],
    url: 'https://search.jd.com/Search?keyword=' + encodeURIComponent(p.brand + ' ' + p.name)
  }))
  const previousCan = { ...b.items[0], id: uid(), deleted: true, remaining: 0, openDate: shift(today, -24) }
  b.items.push(previousCan)
  function add(type, day, time, data) {
    b.records.push({ type, id: uid(), at: epoch(day, time), ...data })
  }
  for (let n = 6; n >= 0; n--) {
    const day = shift(today, -n)
    const feeds = [
      ['06:40', 90],
      ['10:05', [120, 90, 120, 150, 120, 90, 120][n]],
      ['14:20', 120]
    ]
    if (n) feeds.push(['17:40', 90 + n * 10], ['21:10', 120])
    feeds.forEach(([time, ml], i) =>
      add(
        'bottle',
        day,
        time,
        i === 1
          ? { milk: '瓶喂母乳', ml, flags: ['已拍嗝'], itemId: '', used: 0 }
          : {
              milk: '配方奶',
              ml,
              flags: ['已拍嗝'],
              itemId: n >= 3 ? previousCan.id : b.items[0].id,
              formulaName: '爱他美 · 1段配方奶粉',
              ratio: 30,
              scoop: 4.5,
              temp: 45,
              used: ml * 0.15
            }
      )
    )
    ;[
      ['00:05', 185 + n * 13, '自主入睡'],
      ['11:05', 85 + n * 3, '抱睡']
    ].forEach(([time, min, method]) => {
      const at = epoch(day, time),
        end = at + min * 60000
      add('sleep', day, time, { duration: end - at, end, segments: [[at, end]], method })
    })
    ;[
      ['08:15', 16 + n, '左侧'],
      ['12:45', 15, '右侧']
    ].forEach(([time, min, side]) => {
      add('breast', day, time, {
        duration: min * 60000,
        side,
        drained: side,
        left: side === '左侧' ? min * 60000 : 0,
        right: side === '右侧' ? min * 60000 : 0
      })
    })
    add('pee', day, '07:15', { weight: '正常', urine: '清亮', red: false })
    add('pee', day, '13:35', { weight: '沉甸甸', urine: '清亮', red: false })
    add('poop', day, '09:25', {
      color: '黄金色',
      texture: ['软糊'],
      amount: '中量',
      photo: '/assets/sample-stool.webp',
      private: true
    })
    add('health', day, '08:40', { sub: '喂补剂/药', med: '维生素D3' })
    if (n % 3)
      add('poop', day, '17:00', {
        color: '棕黄色',
        texture: ['奶瓣'],
        amount: '少量',
        photo: '',
        private: true
      })
  }
  const growth =
    sex === 'girls'
      ? [
          [0, 2.8, 48, 33],
          [27, 3.7, 52.4, 35.4],
          [54, 4.8, 56.8, 37.5],
          [age - 1, 5.2, 58.2, 38.1]
        ]
      : [
          [0, 3.4, 50, 34.5],
          [45, 4.9, 55.7, 38],
          [95, 6.3, 61.6, 40.8],
          [age - 1, 7.3, 65.4, 42.4]
        ]
  growth.forEach(([n, weight, length, head]) =>
    add('growth', shift(b.birth, n), '09:00', { weight, length, head })
  )
  b.checked = { '乙肝-1': b.birth, '卡介苗-1': b.birth, '乙肝-2': shift(b.birth, 31) }
  b.days[today] = emptyDay()
  b.days[today].water = 1600
  b.days[today].meals = [
    ['燕麦水果碗', '小米粥'],
    ['纯牛奶'],
    ['杂粮饭', '西兰花'],
    ['苹果热吃'],
    ['杂粮饭', '油麦菜'],
    ['番茄浓汤']
  ].map((foods, i) => ({
    foods,
    time: times[i],
    status: i === 0 ? ['情绪好'] : [],
    photo: '/assets/meal-' + (i + 1) + '.webp'
  }))
  return b
}
function initial() {
  const day = dateKey()
  const babies = [example('小芽', 'girls', 68, 36, day), example('小满', 'boys', 148, 40, day)]
  return { version: 1, active: babies[0].id, large: false, babies }
}
module.exports = { uid, profile, initial, postpartumStage }
