import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseDocument } from 'htmlparser2'
import postcss from 'postcss'
import { runtime, personal, tap } from './runtime.mjs'
import { renderer } from './templates.mjs'

function picker(h, page) {
  const view = renderer(h)
  const has = (node, cls) => (node.props.class || '').split(' ').includes(cls)
  const nodes = (cls) => view.render(page).filter((node) => has(node, cls))
  const one = (cls, where = () => true) => view.find(page, (node) => has(node, cls) && where(node))
  return {
    nodes, one,
    open: (i) => one('meal-add', (n) => n.dataset.index === i).fire(),
    tile: (name) => one('food-tile', (n) => n.dataset.name === name),
    tab: (id) => one('food-tab', (n) => n.dataset.category === id),
    names: () => nodes('food-tile').map((n) => n.dataset.name),
    search: (value) => one('food-input').fire('input', { value }),
    save: () => view.find(page, (n) => n.text === '保存餐食').fire()
  }
}

test('all eight catalog shelves have distinct vector foods and four per-serving nutrient estimates', (t) => {
  const { categories, foods } = runtime(t).util('food-catalog')
  assert.deepEqual(categories.map((c) => c.label), [
    '主食谷薯', '蔬菜菌菇', '新鲜水果', '肉禽蛋类', '鱼虾水产', '奶豆坚果', '汤饮饮品', '慎吃留意'
  ])
  assert.ok(foods.length >= 96 && foods.length <= 108)
  assert.equal(new Set(foods.map((f) => f.name)).size, foods.length)
  const drawings = new Set()
  for (const category of categories) {
    const shelf = foods.filter((f) => f.category === category.id)
    assert.ok(shelf.length >= 7 && shelf.some((f) => f.name === category.cover))
    assert.match(category.tone, /^#[0-9a-f]{6}$/i)
    for (const f of shelf) {
      assert.equal(f.nutrients.length, 4, f.name)
      assert.ok(f.nutrients.every((n) => Number.isFinite(n) && n >= 0), f.name)
      assert.match(f.icon, /^data:image\/svg\+xml;base64,/)
      const svg = Buffer.from(f.icon.split(',')[1], 'base64').toString()
      drawings.add(svg.replace(/#[a-f0-9]{6}/gi, '#000000'))
      const root = parseDocument(svg, { xmlMode: true }).children[0]
      assert.equal(root.name, 'svg', f.name)
      assert.equal(root.attribs.xmlns, 'http://www.w3.org/2000/svg')
      assert.ok((svg.match(/<(path|ellipse|rect) /g) || []).length > 3, f.name)
      assert.doesNotMatch(svg, /undefined|NaN|\p{Extended_Pictographic}/u)
      if (category.label === '慎吃留意') assert.ok(f.caution, f.name)
    }
  }
  assert.equal(drawings.size, foods.length, 'each food also has distinct geometry after removing its colors')
  const source = readFileSync(new URL('../miniprogram/utils/food-catalog.js', import.meta.url))
  assert.ok(source.length < 45000, 'catalog source fits the 45 KB budget')
})

test('journal nutrition preserves historical servings and uses catalog allergens over the full 48 hours', (t) => {
  const h = runtime(t), catalog = h.util('food-catalog'), nutrition = h.util('nutrition')
  const historical = {
    小米粥: [3, 1, 10, 1.2], 杂粮饭: [4, 1.1, 15, 2.8], 山药面: [5, 0.8, 20, 2],
    清蒸鲈鱼: [20, 0.6, 55, 0], 虾仁蒸蛋: [13, 1.5, 67, 0], 猪肝瘦肉: [17, 7, 8, 0],
    乌鸡清汤: [7, 0.7, 14, 0], 纯牛奶: [6.6, 0.1, 220, 0], 油麦菜: [1.3, 0.9, 56, 1.5],
    西兰花: [3, 1, 47, 2.6], 苹果热吃: [0.3, 0.2, 6, 2.1], 浓猪蹄汤: [6, 0.6, 14, 0],
    燕麦水果碗: [6, 1.8, 55, 4], 番茄浓汤: [2, 0.7, 22, 2]
  }
  const journal = nutrition.emptyDay()
  for (const [name, tuple] of Object.entries(historical)) {
    journal.meals[0].foods = [name]
    assert.deepEqual(nutrition.macros(journal).map((m) => m.total), tuple, name)
  }
  journal.meals[0].foods = ['无糖酸奶', '胡萝卜', '私房小菜']
  assert.deepEqual(nutrition.macros(journal).map((m) => m.total), [7.9, 0.4, 273, 2.8])

  const groups = {
    dairy: ['纯牛奶', '无糖酸奶', '奶酪'],
    seafood: ['清蒸鲈鱼', '三文鱼', '鳕鱼', '鲫鱼', '带鱼', '基围虾', '虾仁蒸蛋', '生蚝扇贝', '螃蟹', '海鲜'],
    egg: ['水煮蛋', '虾仁蒸蛋', '蒸蛋羹'], nuts: ['核桃', '巴旦木', '花生'],
    soy: ['豆浆', '北豆腐', '腐竹豆干'], wheat: ['山药面', '清汤挂面', '全麦面包', '馒头']
  }
  for (const [allergen, names] of Object.entries(groups)) {
    for (const name of names) assert.ok(catalog.getFood(name).allergens.includes(allergen), name)
  }
  const tagged = [...new Set(Object.values(groups).flat()), '家常炒虾仁', '鸡蛋', '酸奶', '核桃仁']
  journal.meals[0].foods = [...tagged, '海带紫菜', '番茄', '燕麦奶', '燕麦水果碗', '寿司', '私房小菜']
  const day = '2026-05-31', end = '2026-06-02', start = h.util('date').epoch(day, journal.meals[0].time)
  const baby = { days: { [day]: journal }, records: [-1, 0, 48 * 3600000, 48 * 3600000 + 1].map((ms, i) =>
    ({ id: String(i), type: 'health', eczema: true, at: start + ms })) }
  const rows = nutrition.associations(baby, day)
  assert.deepEqual(rows.map((row) => row.id), ['1', '2'])
  assert.deepEqual(rows[0].food.split('、'), tagged)
  assert.deepEqual(nutrition.associations(baby, end).map((row) => row.id), ['2'])
})

test('48 elapsed hours can span three calendar dates when the clocks move forward', (t) => {
  const previousZone = process.env.TZ
  process.env.TZ = 'America/New_York'
  t.after(() => {
    if (previousZone === undefined) delete process.env.TZ
    else process.env.TZ = previousZone
  })
  const h = runtime(t), nutrition = h.util('nutrition'), date = h.util('date')
  const journal = nutrition.emptyDay(), day = '2026-03-06', end = '2026-03-09'
  journal.meals[5] = { ...journal.meals[5], time: '23:30', foods: ['奶酪'] }
  const symptom = { id: 'spring', type: 'health', eczema: true, at: date.epoch(end, '00:15') }
  assert.equal(symptom.at - date.epoch(day, '23:30'), 47.75 * 3600000)
  const baby = { days: { [day]: journal }, records: [symptom] }
  assert.deepEqual(nutrition.associations(baby, end), nutrition.associations(baby, day))
  assert.equal(nutrition.associations(baby, end).length, 1)
})

test('picker searches globally, toggles in place, counts each shelf and removes illustrated selections', (t) => {
  const h = runtime(t)
  personal(h)
  const p = h.show('meals'), ui = picker(h, p), catalog = h.util('food-catalog')
  ui.open(0)
  assert.equal(ui.nodes('food-tab').length, 9)
  assert.equal(ui.names().length, catalog.foods.length)
  ui.tab('fruit').fire()
  assert.deepEqual(ui.names(), catalog.foods.filter((f) => f.category === 'fruit').map((f) => f.name))
  ui.tile('香蕉').fire()
  for (const [term, expected] of [[' XLH ', '西兰花'], ['花菜', '西兰花'], ['西红柿', '番茄'], ['青菜', '小白菜'], ['鸡蛋', '水煮蛋']]) {
    ui.search(term)
    assert.ok(ui.names().includes(expected), term)
    assert.equal(ui.nodes('quick-add').length, 1, 'a non-exact query also allows a literal custom entry')
    assert.ok(ui.tab('all').props.class.includes('active'))
  }
  ui.tile('水煮蛋').fire()
  ui.search('西兰花')
  assert.equal(ui.nodes('quick-add').length, 0)
  ui.tile('西兰花').fire()
  assert.equal(ui.tile('西兰花').props['aria-checked'], true)
  ui.one('search-clear').fire()
  assert.ok(ui.tab('fruit').props.class.includes('active'))
  ui.tab('vegetables').fire()
  ui.tile('胡萝卜').fire()
  ui.tile('番茄').fire()
  ui.tile('莲藕').fire()
  assert.equal(p.data.sheet, 'meal')
  assert.equal(ui.one('selection-total').text, '已选 6 项')
  assert.match(ui.tab('vegetables').props['aria-label'], /已选 4 项/)
  assert.deepEqual(ui.nodes('tab-count').map((n) => n.text), ['6', '4', '1', '1'])
  assert.equal(ui.nodes('food-check').length, 4)
  ui.tile('番茄').fire()
  ui.one('tray-chip', (n) => n.dataset.name === '香蕉').fire()
  assert.equal(ui.one('selection-total').text, '已选 4 项')
  assert.equal(ui.nodes('food-check').length, 3)
  assert.deepEqual(ui.nodes('tab-count').map((n) => n.text), ['4', '3', '1'])
  ui.one('clear-foods').fire()
  assert.equal(ui.nodes('tray-chip').length, 0)
  assert.equal(ui.nodes('food-check').length, 0)
  assert.equal(ui.nodes('tab-count').length, 0)
  assert.equal(ui.nodes('clear-foods').length, 0)
})

test('quick-add and search keep custom food names, pictures and journal boundaries intact', (t) => {
  const h = runtime(t), store = personal(h), p = h.show('meals'), ui = picker(h, p)
  ui.open(3)
  ui.search('   ')
  assert.equal(ui.nodes('quick-add').length, 0)
  ui.search('  外婆炖菜  ')
  assert.deepEqual(ui.names(), [])
  assert.equal(ui.one('quick-add').text, '＋ 直接添加「外婆炖菜」')
  ui.one('quick-add').fire()
  assert.equal(p.data.foodQuery, '')
  assert.equal(p.data.sheet, 'meal')
  ui.search('外婆炖菜')
  assert.equal(ui.nodes('quick-add').length, 0)
  assert.equal(ui.tile('外婆炖菜').props['aria-checked'], true)
  ui.search('xlh')
  ui.tile('西兰花').fire()
  ui.save()
  assert.deepEqual(store.baby().days[p.data.day].meals[3].foods, ['外婆炖菜', '西兰花'])
  const fallback = h.util('food-catalog').iconFor('')
  assert.deepEqual(ui.nodes('chip-art').map((n) => n.props.src), [fallback, h.util('food-catalog').iconFor('西兰花')])
  ui.open(3)
  assert.equal(ui.tab('recent').props['aria-label'], '最近常吃，已选 2 项')
  assert.deepEqual(ui.nodes('tray-chip').map((n) => n.dataset.name), ['外婆炖菜', '西兰花'])
  assert.ok(ui.nodes('food-art').some((n) => n.props.src === fallback))
  ui.one('clear-foods').fire()
  p.closeSheet()
  assert.deepEqual(p.data.meals[3].foods, ['外婆炖菜', '西兰花'])
})

test('recent foods rank by meal frequency then recency, are scoped to this baby, and copy once into an empty slot', (t) => {
  const h = runtime(t), s = personal(h), p = h.show('meals'), ui = picker(h, p)
  const day = p.data.day, date = h.util('date')
  s.updateDay(date.shift(day, -2), (d) => { d.meals[0].foods = ['小米粥', '梨'] })
  s.updateDay(date.shift(day, -1), (d) => {
    d.meals[0] = { time: '08:45', foods: ['小米粥', '奶酪', '家常菜'], photo: 'old.jpg', status: ['涨奶'] }
    d.meals[1].foods = ['橙子']
    d.meals[2].foods = ['水煮蛋']
    d.meals[3].foods = ['番茄']
    d.meals[4].status = ['情绪好']
  })
  s.updateDay(day, (d) => {
    d.meals[1].photo = 'today.jpg'
    d.meals[2].status = ['情绪好']
    d.meals[3].foods = ['香蕉']
  })
  p.refresh()
  const repeat = ui.nodes('meal-repeat')
  assert.deepEqual(repeat.map((n) => n.dataset.index), [0])
  repeat[0].fire()
  assert.equal(p.data.sheet, '')
  const saved = s.baby().days[day].meals[0]
  assert.deepEqual(saved, { time: '07:30', foods: ['小米粥', '奶酪', '家常菜'], photo: '', status: [] })
  assert.equal(ui.nodes('meal-repeat').length, 0)
  s.updateDay(day, (d) => { d.meals[0].foods = ['藕粉'] })
  repeat[0].fire()
  assert.deepEqual(s.baby().days[day].meals[0].foods, ['藕粉'])
  ui.open(5)
  assert.ok(ui.tab('recent').props.class.includes('active'))
  assert.deepEqual(ui.names(), ['小米粥', '香蕉', '藕粉', '番茄', '水煮蛋', '橙子', '奶酪', '家常菜', '梨'])
  assert.equal(ui.nodes('food-tab').length, 10)
  p.closeSheet()
  s.saveProfile({ name: '二宝', birth: day, gest: 40, sex: 'girls', delivery: '顺产' })
  p.refresh()
  ui.open(5)
  assert.ok(!ui.nodes('food-tab').some((n) => n.dataset.category === 'recent'))
  assert.ok(!ui.names().includes('家常菜'))
})

test('elder mode uses three large tiles per row and keeps search, photos, status and the save action accessible', (t) => {
  const h = runtime(t)
  personal(h)
  const p = h.show('meals'), ui = picker(h, p)
  p.setMode({ detail: { large: true } })
  ui.open(0)
  assert.ok(ui.one('screen').props.class.includes('elder'))
  assert.ok(ui.one('drawer').props.class.includes('elder'))
  ui.tab('caution').fire()
  assert.equal(ui.nodes('caution').length, 7)
  assert.match(ui.tile('刺身生食').props['aria-label'], /留意生食.*敏源/)
  ui.tile('月子米酒').fire()
  assert.equal(ui.nodes('food-check').length, 1)
  const r = renderer(h)
  for (const label of ['相机 / 相册', '保存餐食']) r.find(p, (n) => n.text === label && n.events.tap)
  r.find(p, (n) => n.tag === 'choice-group' && n.props.label === '妈妈状态')
  const rules = postcss.parse(readFileSync(new URL('../miniprogram/pages/meals/index.wxss', import.meta.url), 'utf8'))
  const style = (selector, prop) => {
    let value
    rules.walkRules((rule) => {
      if (rule.selectors.includes(selector)) rule.walkDecls(prop, (decl) => { value = decl.value })
    })
    return value
  }
  assert.match(style('.food-grid', 'grid-template-columns'), /repeat\(4,/)
  assert.match(style('.elder .food-grid', 'grid-template-columns'), /repeat\(3,/)
  assert.equal(style('.food-tile:active', 'transform'), 'none')
})
