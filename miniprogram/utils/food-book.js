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
function crop({ src, side }, slot) {
  const x = slot % side, y = Math.floor(slot / side)
  const size = side * 100 + '%'
  return {
    src, slot,
    style: 'width:' + size + ';height:' + size + ';left:-' + x * 100 + '%;top:-' + y * 100 + '%'
  }
}

// A two-character base-36 address reserves 64 slots per sheet. Cache only visible
// crops. Visually similar variants can share a crop without sharing nutrition.
const { sheets, bowlSheet, codes: addresses } = require('./food-images')
const positions = new Map(model.names.map((name, i) => [name, parseInt(addresses.slice(i * 2, i * 2 + 2), 36)]))
const pictures = new Map()
const emptyBowl = crop(sheets[bowlSheet], 63)
function artwork(name) {
  const position = positions.get(name)
  if (position === undefined) return
  if (!pictures.has(position)) pictures.set(position, crop(sheets[Math.floor(position / 64)], position % 64))
  return pictures.get(position)
}
// Only construct inline illustrations when WeChat reports an actual load failure.
// A sheet may also contain foods outside the illustrated family catalog.
function sheetFallback(src) {
  const icons = {}
  for (const food of catalog.foods) {
    const art = artwork(food.name)
    if (art?.src === src) icons[art.slot] = food.icon
  }
  return icons
}
function picture(name, photo) {
  return photo ? { src: photo, style: '', personal: true } : artwork(name) || emptyBowl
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
module.exports = { groups, artwork, picture, sheetFallback, read, change, index, entry, search }
