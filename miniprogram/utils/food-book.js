// A reusable template is local to this profile. Only the portion snapshot can enter a journal row.
const model = require('./wellness')
const catalog = require('./food-catalog')
const storage = require('./storage')
const media = require('./media')
const family = require('./family')
const { uid } = require('./seed')

const groups = ['常用', '我的食物', '主食', '蛋奶豆', '肉禽', '蔬菜', '水果', '水产', '坚果', '饮品', '点心', '其他', '全部']
const common = '米饭 水煮蛋 纯牛奶 全麦面包 鸡胸肉 苹果 西兰花 香蕉 燕麦片 无糖酸奶 红薯 玉米 番茄 虾仁 三文鱼 嫩豆腐 牛油果 豆浆 核桃 蓝莓'.split(' ')
// Source group codes from the bundled composition table. Curated USDA entries use the local catalog.
const codes = '主食 主食 坚果 水果 蔬菜 蔬菜 蔬菜 蛋奶豆 肉禽 水产 蛋奶豆 蛋奶豆 其他 其他 饮品 其他 点心 其他'.split(' ')
const categories = {
  grains: '主食', redmeat: '肉禽', poultry: '肉禽', seafood: '水产', beans: '蛋奶豆',
  vegetables: '蔬菜', mushrooms: '蔬菜', fruit: '水果', snacks: '坚果', soups: '其他'
}
function category(name) {
  const code = model.foods.get(name)?.[1]?.charCodeAt(0)
  if (code >= 65 && code <= 82) return codes[code - 65]
  if (/蛋糕|饼干|鸡蛋仔|藕粉/.test(name)) return '点心'
  if (/温开水|奶茶|柠檬水|果汁|麦芽水|燕麦奶|咖啡/.test(name)) return '饮品'
  if (/鸡蛋|煮蛋|蒸蛋|荷包蛋|蛋羹|炒蛋|牛奶|奶酪/.test(name) && !/面|汤/.test(name)) return '蛋奶豆'
  if (/土豆|山药|白米饭/.test(name)) return '主食'
  if (/鲈鱼|^虾$/.test(name)) return '水产'
  if (name === '西红柿') return '蔬菜'
  if (name === '菠萝') return '水果'
  return categories[catalog.getFood(name)?.category] || '其他'
}
const groupIcon = {
  主食: '米饭', 蛋奶豆: '纯牛奶', 肉禽: '牛肉', 水产: '清蒸鲈鱼', 蔬菜: '西兰花', 水果: '苹果',
  坚果: '核桃', 点心: '全麦饼干', 饮品: '温开水'
}
// Positions in the two 6 × 6 local image sheets. Keep names explicit so a mixed dish
// never gets the photo or nutrition values of a similarly named ingredient.
const sheets = [
  ['atlas', [
    '米饭/白米饭 水煮蛋/鸡蛋/煮鸡蛋 纯牛奶/牛奶/温牛奶 苹果 香蕉 全麦面包',
    '糙米饭 燕麦片 鸡蛋面/清汤挂面 玉米 红薯 土豆',
    '鸡胸肉 鸡腿肉 牛肉/牛里脊 猪里脊/瘦猪肉 三文鱼 虾仁/虾/基围虾',
    '无糖酸奶 嫩豆腐/北豆腐 豆浆 毛豆 核桃 巴旦木',
    '西兰花 菠菜 番茄/西红柿 黄瓜 胡萝卜 香菇/鲜冬菇',
    '橙子 草莓 蓝莓 牛油果 西瓜 葡萄'
  ]],
  ['table', [
    '馒头 肉包/菜包/豆沙包/小笼包 三鲜水饺/饺子馄饨 小米粥 白粥 荷包蛋',
    '番茄炒蛋 蒸蛋羹 乌鸡清汤 清蒸鲈鱼/鲈鱼 排骨 鸡翅',
    '大白菜/娃娃菜 生菜 上海青/小白菜 豌豆 南瓜 莲藕',
    '茄子 彩椒 洋葱 金针菇 温开水 奶酪',
    '桃子 梨 猕猴桃 芒果 菠萝 木瓜',
    '花生 腰果 开心果 红枣 葡萄干 苏打饼干/全麦饼干'
  ]]
]
const pictures = new Map()
for (const [sheet, rows] of sheets) {
  rows.forEach((row, y) => row.split(' ').forEach((names, x) => {
    // Source row boundaries in the 720px images leave the neighboring shadows outside the crop.
    const edges = sheet === 'table' ? [14, 138, 255, 386, 506, 620, 720] : [4, 129, 249, 363, 486, 605, 720]
    const height = edges[y + 1] - edges[y]
    const top = (100 * edges[y] / height).toFixed(2)
    const art = {
      src: '/assets/food-' + sheet + '.jpg',
      style: 'width:600%;height:' + (72000 / height).toFixed(2) + '%;left:-' + x * 100 + '%;top:-' + top + '%'
    }
    for (const name of names.split('/')) pictures.set(name, art)
  }))
}
function artwork(name) {
  const base = name.split('(')[0]
  return pictures.get(base) || (/^(熟|冷冻)?水饺$/.test(base) ? pictures.get('三鲜水饺') : undefined)
}
function picture(name, photo) {
  if (photo) return { src: photo, style: '', personal: true }
  const kind = model.foods.get(name)?.[1]?.[0]
  const cover = kind === 'K' ? '水煮蛋' : kind === 'H' ? '嫩豆腐' : groupIcon[category(name)]
  return artwork(name) || { src: catalog.getFood(name)?.icon || catalog.iconFor(cover), style: '' }
}

function head(d) {
  return 'anxinya.foods.v1.' + JSON.stringify([family.info().env, model.check(d).key])
}
function read(d) {
  const list = storage.read(head(d)) || []
  if (!Array.isArray(list)) throw Error('本机食物库暂时无法读取')
  return list
}
function change(d, input, remove = false) {
  const list = read(d)
  const old = input.id && list.find((row) => row.id === input.id)
  if (input.id && (!old || old.stamp !== input.stamp)) throw Error('食物已更新，请重新打开')
  const rest = list.filter((r) => r !== old)
  const key = head(d)
  if (remove) {
    if (!old) throw Error('没有找到这项食物')
    storage.write(rest, key)
    media.discard(old.photo)
    return rest
  }
  const f = model.item({ ...input, origin: '自建', ref: '', fixed: '', initial: '' })
  if (!f.amount) throw Error('请填写一份的重量或容量')
  if (model.names.includes(f.name)) throw Error('食物库已有同名食物，可在名称中加上品牌或做法')
  if (rest.some((r) => r.name === f.name)) throw Error('我的食物中已有此名称，请直接编辑')
  const photo = input.photo || ''
  if (photo && photo !== old?.photo && /^(cloud:|https?:\/\/(?!tmp\/)|\/assets\/)/.test(photo))
    throw Error('请重新选择本机照片')
  const next = { id: old?.id || uid(), stamp: uid(), name: f.name, amount: f.amount, unit: f.unit, rate: f.rate, photo }
  return media.commitMedia(next, old, (saved) => {
    const updated = [saved, ...rest]
    storage.write(updated, key)
    return updated
  })
}
function index(rows, personal) {
  const recent = new Map()
  for (const r of rows.slice().sort((a, b) => b.at - a.at)) {
    for (const f of r.items || []) if (!recent.has(f.name)) recent.set(f.name, f)
  }
  return { recent, mine: new Map(personal.map((f) => [f.name, f])) }
}
function entry(book, name) {
  const own = book.mine.get(name)
  const prior = book.recent.get(name)
  if (own) return model.food(name, own.amount, { unit: own.unit, rate: own.rate, origin: '自建' })
  if (prior) return { ...prior, origin: '', initial: '' }
  return model.food(name, model.foods.has(name) ? model.size(name)[1] : '')
}
function search(book, query, group, limit = 24, start = 0) {
  const q = query.trim().toLowerCase()
  const candidates = new Set([...book.recent.keys(), ...common, ...book.mine.keys()])
  if (q || !['常用', '我的食物'].includes(group)) for (const name of model.names) candidates.add(name)
  let matches = [...candidates]
  if (q) {
    matches = matches.filter((name) => name.toLowerCase().includes(q) || catalog.getFood(name)?.keywords.includes(q))
    const rank = (name) => name.toLowerCase() === q ? 0 : name.toLowerCase().startsWith(q) ? 1 : name.includes(q) ? 2 : 3
    matches.sort((a, b) => rank(a) - rank(b))
  } else if (group === '我的食物') matches = [...book.mine.keys()]
  else if (group !== '全部' && group !== '常用') matches = matches.filter((name) => category(name) === group)
  const results = matches.slice(start, start + limit).map((name) => {
    const own = book.mine.get(name)
    const f = entry(book, name)
    return {
      name, recent: book.recent.has(name), custom: !!own, art: picture(name, own?.photo),
      quantity: model.amountText(f), kcal: model.kcal(f)
    }
  })
  return { count: matches.length, start, results }
}
module.exports = { groups, artwork, picture, read, change, index, entry, search }
