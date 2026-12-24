import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseDocument } from 'htmlparser2'
import postcss from 'postcss'
import { runtime, personal } from './runtime.mjs'
import { renderer } from './templates.mjs'

function picker(h, page) {
  const view = renderer(h)
  const has = (node, cls) => (node.props.class || '').split(' ').includes(cls)
  const nodes = (cls) => view.render(page).filter((node) => has(node, cls))
  const one = (cls, where = () => true) => view.find(page, (node) => has(node, cls) && where(node))
  return {
    nodes,
    one,
    open: (i) => one('meal-add', (n) => n.dataset.index === i).fire(),
    tile: (name) => one('food-tile', (n) => n.dataset.name === name),
    tab: (id) => one('food-tab', (n) => n.dataset.category === id),
    combo: (index) => one('combo-chip', (n) => n.dataset.index === index),
    tagFilter: (tag) => one('tag-filter', (n) => n.dataset.tag === tag),
    names: () => nodes('food-tile').map((n) => n.dataset.name),
    search: (value) => one('food-input').fire('input', { value }),
    save: () => view.find(page, (n) => n.text === '保存餐食').fire()
  }
}

test('ten Chinese everyday & postpartum shelves expose 200+ distinct vector foods within compact size budget', (t) => {
  const catalog = runtime(t).util('food-catalog')
  const { categories, foods, FOOD_CATALOG, CATEGORIES, FOOD_CATEGORIES, getFood } = catalog
  assert.equal(FOOD_CATALOG, foods)
  assert.equal(CATEGORIES, categories)
  assert.equal(FOOD_CATEGORIES, categories)
  assert.deepEqual(categories.map((c) => c.label), [
    '月子汤饮', '主食粥面', '猪牛羊肉', '禽蛋滋补', '鱼虾水产',
    '豆奶制品', '时令蔬菜', '菌菇根茎', '温和水果', '坚果加餐'
  ])
  assert.ok(foods.length >= 200, `expected >= 200 foods, got ${foods.length}`)
  assert.equal(new Set(foods.map((f) => f.name)).size, foods.length)
  assert.equal(new Set(foods.map((f) => f.id)).size, foods.length)

  const drawings = new Set()
  const icons = new Set()
  const validGroups = new Set(['grain', 'protein', 'veg', 'dairy', 'fruit', 'soup'])
  for (const category of categories) {
    const shelf = foods.filter((f) => f.category === category.id)
    assert.ok(shelf.length >= 12 && shelf.some((f) => f.name === category.cover), category.label)
    assert.match(category.tone, /^#[0-9a-f]{6}$/i)
    for (const f of shelf) {
      assert.equal(getFood(f.name), f)
      assert.equal(getFood(f.id), f)
      assert.equal(f.nutrients.length, 4, f.name)
      assert.ok(f.nutrients.every((n) => Number.isFinite(n) && n >= 0), f.name)
      assert.ok(validGroups.has(f.group), f.name)
      assert.ok(f.groups.length >= 1 && f.groups.every((g) => validGroups.has(g)), f.name)
      assert.match(f.icon, /^data:image\/svg\+xml;base64,/)
      icons.add(f.icon)
      const svg = Buffer.from(f.icon.split(',')[1], 'base64').toString()
      drawings.add(svg.replace(/#[a-f0-9]{6}/gi, '#000000'))
      const root = parseDocument(svg, { xmlMode: true }).children[0]
      assert.equal(root.name, 'svg', f.name)
      assert.equal(root.attribs.xmlns, 'http://www.w3.org/2000/svg')
      assert.ok((svg.match(/<(path|ellipse|rect) /g) || []).length > 3, f.name)
      assert.doesNotMatch(svg, /undefined|NaN|\p{Extended_Pictographic}/u)
    }
  }
  assert.equal(icons.size, foods.length, 'every food has a distinct SVG icon')
  assert.equal(drawings.size, foods.length, 'every food also has distinct vector geometry')

  // Key postpartum dishes, everyday Chinese staples, and lactation caution tags are present.
  for (const mustHave of [
    '鲫鱼豆腐汤', '花生猪蹄汤', '通草排骨汤', '当归生姜羊肉汤', '乌鸡红枣汤', '清炖鸽子汤',
    '木瓜鲫鱼汤', '木瓜牛奶炖雪蛤', '莲藕排骨汤', '山药排骨汤', '冬瓜排骨汤', '丝瓜鸡蛋汤',
    '酒酿圆子', '猪脚姜', '红糖鸡蛋水', '五红汤', '黄芪炖鸡汤', '海带豆腐汤', '紫菜蛋花汤',
    '西红柿牛腩汤', '萝卜羊肉汤', '银耳莲子羹', '红豆薏米水', '陈皮红豆沙', '黑芝麻糊', '生化汤',
    '南瓜小米粥', '红枣山药粥', '黑米粥', '皮蛋瘦肉粥', '海鲜粥', '二米饭', '糙米饭',
    '花卷', '肉包', '菜包', '小笼包', '三鲜水饺', '鸡蛋面', '鸡汤面', '牛肉面', '米粉米线', '河粉', '发糕',
    '猪里脊', '猪蹄', '猪肚', '猪腰', '猪心', '牛里脊', '牛腩', '牛腱子', '牛尾', '羊排',
    '老母鸡', '三黄鸡', '鸡腿肉', '花胶', '燕窝', '海参',
    '黑鱼', '黄花鱼', '鲳鱼', '草鱼', '鲤鱼', '虾仁', '河虾', '鲍鱼', '蛤蜊', '墨鱼', '裙带菜', '紫菜',
    '温牛奶', '妈妈奶粉', '黑豆浆', '嫩豆腐', '千张', '毛豆', '豌豆', '鹰嘴豆',
    '菜心', '上海青', '花椰菜', '芥蓝', '空心菜', '苋菜', '茼蒿', '芹菜', '韭菜', '大白菜', '包菜',
    '荷兰豆', '四季豆', '豇豆', '豆芽', '西葫芦', '苦瓜', '彩椒',
    '白萝卜', '铁棍山药', '茭白', '竹笋', '莴笋', '洋葱', '百合',
    '鲜冬菇', '平菇', '金针菇', '杏鲍菇', '茶树菇', '松茸', '竹荪', '猴头菇',
    '橘子', '柚子', '蒸雪梨', '哈密瓜', '芒果', '桂圆', '荔枝',
    '腰果', '开心果', '松子', '板栗', '枸杞', '桑葚干', '葡萄干', '蔓越莓干', '全麦饼干', '苏打饼干', '蒸蛋糕', '鸡蛋仔', '麦芽水'
  ]) {
    assert.ok(getFood(mustHave), `missing expected food: ${mustHave}`)
  }
  assert.ok(getFood('韭菜').tags.includes('回奶慎选') && getFood('韭菜').caution === '回奶慎选')
  assert.ok(getFood('麦芽水').tags.includes('回奶') && getFood('麦芽水').caution === '回奶慎选')

  const source = readFileSync(new URL('../miniprogram/utils/food-catalog.js', import.meta.url))
  assert.ok(source.length < 45000, `catalog source (${source.length} B) fits the 45 KB budget`)
})

test('alias, pinyin initial, and postpartum benefit/caution tag search find canonical Chinese foods', (t) => {
  const { searchFoods } = runtime(t).util('food-catalog')
  const cases = [
    ['醪糟', '酒酿圆子'],
    ['生鱼', '黑鱼'],
    ['生鱼', '黑鱼豆腐汤'],
    ['猪脚', '猪蹄'],
    ['猪脚', '猪脚姜'],
    ['车厘子', '樱桃'],
    ['沃柑', '橘子'],
    ['奇异果', '猕猴桃'],
    ['青江菜', '上海青'],
    ['百叶', '千张'],
    ['抄手', '饺子馄饨'],
    ['xlh', '西兰花'],
    ['jydft', '鲫鱼豆腐汤'],
    ['补铁', '猪肝瘦肉'],
    ['补铁', '苋菜'],
    ['催乳', '鲫鱼豆腐汤'],
    ['催乳', '丝瓜'],
    ['促愈合', '清蒸鲈鱼'],
    ['富含钙', '纯牛奶'],
    ['膳食纤维', '燕麦片'],
    ['回奶', '韭菜'],
    ['回奶', '麦芽水']
  ]
  for (const [query, expected] of cases) {
    const matches = searchFoods(query).map((f) => f.name)
    assert.ok(matches.includes(expected), `searching "${query}" should include "${expected}"`)
  }
})

test('journal nutrition preserves historical servings, scores 5-group diversity, and correlates 48h allergens', (t) => {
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

  // Verify 5-group daily dietary diversity scoring (grain, protein, veg, dairy, fruit + soup).
  const divDay = nutrition.emptyDay()
  assert.equal(nutrition.diversity(divDay).coveredCount, 0)
  divDay.meals[0].foods = ['小米粥']
  divDay.meals[2].foods = ['鲫鱼豆腐汤', '西兰花']
  let div = nutrition.diversity(divDay)
  assert.equal(div.coveredCount, 4)
  assert.equal(div.soupCount, 1)
  divDay.meals[3].foods = ['苹果热吃']
  div = nutrition.diversity(divDay)
  assert.equal(div.coveredCount, 5)
  assert.equal(div.score, 100)
  assert.deepEqual(div.groups.map((g) => g.id), ['grain', 'protein', 'veg', 'dairy', 'fruit'])
  assert.ok(div.groups.every((g) => g.covered))

  const groups = {
    dairy: ['纯牛奶', '温牛奶', '无糖酸奶', '奶酪', '妈妈奶粉'],
    seafood: ['清蒸鲈鱼', '三文鱼', '鳕鱼', '鲫鱼', '黑鱼', '带鱼', '基围虾', '虾仁蒸蛋', '生蚝扇贝', '螃蟹', '海鲜'],
    egg: ['水煮蛋', '虾仁蒸蛋', '蒸蛋羹', '荷包蛋', '丝瓜鸡蛋汤'],
    nuts: ['核桃', '巴旦木', '花生', '腰果', '花生猪蹄汤'],
    soy: ['豆浆', '北豆腐', '嫩豆腐', '千张', '腐竹豆干'],
    wheat: ['山药面', '清汤挂面', '全麦面包', '馒头', '花卷', '肉包']
  }
  for (const [allergen, names] of Object.entries(groups)) {
    for (const name of names) assert.ok(catalog.getFood(name).allergens.includes(allergen), name)
  }
  const tagged = [...new Set(Object.values(groups).flat()), '家常炒虾仁', '鸡蛋', '酸奶', '核桃仁']
  journal.meals[0].foods = [...tagged, '海带紫菜', '番茄', '燕麦奶', '燕麦水果碗', '寿司', '私房小菜']
  const day = '2026-05-31', end = '2026-06-02', start = h.util('date').epoch(day, journal.meals[0].time)
  const baby = {
    days: { [day]: journal },
    records: [-1, 0, 48 * 3600000, 48 * 3600000 + 1].map((ms, i) =>
      ({ id: String(i), type: 'health', eczema: true, at: start + ms }))
  }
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

test('picker supports 10 categories, quick postpartum combos, benefit tag filters, global search and batch toggle', (t) => {
  const h = runtime(t)
  personal(h)
  const p = h.show('meals'), ui = picker(h, p), catalog = h.util('food-catalog')
  ui.open(0)
  // 全部 + 10 categories = 11 tabs before any recent foods exist
  assert.equal(ui.nodes('food-tab').length, 11)
  assert.equal(ui.names().length, catalog.foods.length)

  // Quick postpartum meal combo adds a full balanced breakfast in 1 tap, and toggles off cleanly
  ui.combo(0).fire()
  assert.deepEqual(p.data.mealDraft.foods, ['南瓜小米粥', '水煮蛋', '纯牛奶'])
  assert.ok(ui.combo(0).props.class.includes('on'))
  ui.combo(0).fire()
  assert.deepEqual(p.data.mealDraft.foods, [])

  // Benefit tag quick-filter chip filters and toggles off on second tap
  ui.tagFilter('汤水催乳').fire()
  assert.equal(p.data.foodQuery, '汤水催乳')
  assert.ok(ui.names().includes('鲫鱼豆腐汤'))
  assert.ok(ui.names().includes('丝瓜'))
  ui.tagFilter('汤水催乳').fire()
  assert.equal(p.data.foodQuery, '')

  ui.tab('fruit').fire()
  assert.deepEqual(ui.names(), catalog.foods.filter((f) => f.category === 'fruit').map((f) => f.name))
  ui.tile('香蕉').fire()
  for (const [term, expected] of [
    [' XLH ', '西兰花'], ['花菜', '西兰花'], ['西红柿', '番茄'],
    ['青菜', '小白菜'], ['醪糟', '酒酿圆子'], ['车厘子', '樱桃'], ['鸡蛋', '水煮蛋']
  ]) {
    ui.search(term)
    assert.ok(ui.names().includes(expected), term)
    assert.equal(ui.nodes('quick-add').length, 1)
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
  ui.tile('油麦菜').fire()
  ui.tile('番茄').fire()
  ui.tile('丝瓜').fire()
  assert.equal(p.data.sheet, 'meal')
  assert.equal(ui.one('selection-total').text, '已选 6 项')
  assert.match(ui.tab('vegetables').props['aria-label'], /已选 4 项/)
  assert.equal(ui.nodes('food-check').length, 4)
  ui.tile('番茄').fire()
  ui.one('tray-chip', (n) => n.dataset.name === '香蕉').fire()
  assert.equal(ui.one('selection-total').text, '已选 4 项')
  assert.equal(ui.nodes('food-check').length, 3)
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
  assert.equal(ui.one('quick-add').text, '没找到？直接添加「外婆炖菜」')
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
  const lib = h.util('food-book')
  const thumb = name => lib.picture(name).src
  const images = cls => renderer(h).render(p)
    .filter(node => node.tag === 'image' && node.props.class?.split(' ').includes(cls))
    .map(node => node.props.src)
  assert.deepEqual(images('meal-thumb'), [thumb('外婆炖菜')])
  assert.deepEqual(images('chip-art'), [thumb('外婆炖菜'), thumb('西兰花')])
  ui.open(3)
  assert.equal(ui.tab('recent').props['aria-label'], '最近常吃，已选 2 项')
  assert.deepEqual(ui.nodes('tray-chip').map((n) => n.dataset.name), ['外婆炖菜', '西兰花'])
  assert.deepEqual(images('food-art'), ui.names().map(thumb))
  assert.deepEqual(p.data.selectedChips.map(chip => chip.picture), ['外婆炖菜', '西兰花'].map(name => lib.picture(name)))
  const catalog = h.util('food-catalog')
  const all = p.foodResults('', 'all')
  const photos = all.foodTiles.filter(tile => catalog.getFood(tile.name)).map(tile => tile.picture.src)
  assert.equal(new Set(photos).size, catalog.foods.length)
  // Leave room for the rest of the sheet state in the same setData call.
  assert.ok(Buffer.byteLength(JSON.stringify(all)) < 512 * 1024)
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
  s.updateDay(day, (d) => { d.meals[0].foods = ['山药'] })
  repeat[0].fire()
  assert.deepEqual(s.baby().days[day].meals[0].foods, ['山药'])
  ui.open(5)
  assert.ok(ui.tab('recent').props.class.includes('active'))
  assert.deepEqual(ui.names(), ['小米粥', '香蕉', '山药', '番茄', '水煮蛋', '橙子', '奶酪', '家常菜', '梨'])
  assert.equal(ui.nodes('food-tab').length, 12)
  p.closeSheet()
  s.saveProfile({ name: '二宝', birth: day, gest: 40, sex: 'girls', delivery: '顺产' })
  p.refresh()
  ui.open(5)
  assert.ok(!ui.nodes('food-tab').some((n) => n.dataset.category === 'recent'))
  assert.ok(!ui.names().includes('家常菜'))
})

test('elder mode uses 3-column grid, zero crooked U+FE40 arrows exist in pages/meals, and overflow guards stay intact', (t) => {
  const h = runtime(t)
  personal(h)
  const p = h.show('meals'), ui = picker(h, p)
  p.setMode({ detail: { large: true } })
  ui.open(0)
  assert.ok(ui.one('screen').props.class.includes('elder'))
  assert.ok(ui.one('drawer').props.class.includes('elder'))
  ui.tab('seafood').fire()
  assert.match(ui.tile('刺身生食').props['aria-label'], /留意生食.*敏源/)
  ui.tab('soups').fire()
  ui.tile('月子米酒').fire()
  assert.equal(ui.nodes('food-check').length, 1)
  const r = renderer(h)
  for (const label of ['相机 / 相册', '保存餐食']) r.find(p, (n) => n.text === label && n.events.tap)
  r.find(p, (n) => n.tag === 'choice-group' && n.props.label === '妈妈状态')

  const mealsDir = fileURLToPath(new URL('../miniprogram/pages/meals', import.meta.url))
  for (const file of readdirSync(mealsDir)) {
    const content = readFileSync(path.join(mealsDir, file), 'utf8')
    assert.ok(!content.includes('\ufe40'), `unexpected crooked arrow ﹀ in pages/meals/${file}`)
  }

  const rules = postcss.parse(readFileSync(path.join(mealsDir, 'index.wxss'), 'utf8'))
  const style = (selector, prop) => {
    let value
    rules.walkRules((rule) => {
      if (rule.selectors.includes(selector)) rule.walkDecls(prop, (decl) => { value = decl.value })
    })
    return value
  }
  assert.match(style('.food-grid', 'grid-template-columns'), /repeat\(4,\s*minmax\(0,\s*1fr\)\)/)
  assert.match(style('.elder .food-grid', 'grid-template-columns'), /repeat\(3,\s*minmax\(0,\s*1fr\)\)/)
  assert.match(style('.meal-grid', 'grid-template-columns'), /repeat\(2,\s*minmax\(0,\s*1fr\)\)/)
  assert.equal(style('.food-tile:active', 'transform'), 'none')
})
