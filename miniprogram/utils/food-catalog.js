const { svgURI } = require('./icons')

// All drawings share a 64-unit artboard. Details stay legible in the small journal chips.
const cream = '#fff2d8', green = '#78995c', husk = '#e6c991', ink = '#655841'
const path = (d, fill) => '<path d="' + d + '" fill="' + fill + '"/>'
const line = (d, color = ink) => '<path d="' + d + '" fill="none" stroke="' + color + '"/>'
const oval = (x, y, rx, ry, fill) =>
  '<ellipse cx="' + x + '" cy="' + y + '" rx="' + rx + '" ry="' + ry + '" fill="' + fill + '"/>'
const place = (transform, drawing) => '<g transform="' + transform + '">' + drawing + '</g>'
const marks = (points, color, rx = 1.4, ry = 1) =>
  '<g stroke="none">' + points.map(([x, y]) => oval(x, y, rx, ry, color)).join('') + '</g>'
function illustrate(tone, drawing) {
  return svgURI('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<rect width="64" height="64" rx="15" fill="' + tone + '"/>' +
    '<ellipse cx="32" cy="52" rx="20" ry="3" fill="#90795b" opacity=".14"/>' +
    '<g stroke="' + ink + '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
    drawing + '</g></svg>')
}

// Ceramics, grains and toppings. Only prepared dishes use a vessel.
const steam = line('M22 20c-5-5 4-6 0-11m10 10c-4-4 4-6 1-10', '#aaa38c')
const scallion = line('m21 31 4-2m14 2 4 1m-13 3 4 1', '#6a8b4c')
function bowl(glaze, filling, garnish, piled = false) {
  return path('M10 31q2 17 18 20h9q15-3 17-20Z', glaze) +
    path('M26 50q6 2 13-1l-1 4H27Z', glaze) +
    oval(32, 31, 22, 7, cream) +
    (piled ? path('M12 31q0-6 6-7 1-5 7-5 4-5 10-2 6-2 9 4 7 0 8 10-18 9-40 0Z', filling)
      : oval(32, 31, 19, 5, filling)) + garnish + line('M16 39q3 5 9 7', '#fff6dd')
}
function bread(crust, crumb, square) {
  if (square) return path('m18 25 3 24 27 1 1-24q6-4 0-10-13-10-28-2-10 5-3 11Z', crust) +
    path('m15 29 2 22 27 1 1-24q5-5-2-10-11-7-24-1-10 4-4 12Z', crumb) +
    marks([[21, 29], [33, 23], [38, 32], [25, 39], [36, 44], [20, 46]], '#a78155', 1.8, 1.2)
  return path('M9 39c1-14 13-24 26-23 13 0 21 11 21 23-1 11-47 14-47 0Z', crumb) +
    line('M20 28q7-8 13-8m4 1q6 3 8 9m-30 8q2 5 10 6', crust)
}
function dumplings() {
  const fold = path('M10 38q8-23 29-20 4 12-4 21-11 11-25-1Z', cream) +
    line('m15 30 5 5m1-11 5 7m2-11 4 7m2-8 2 5', '#bd9c6c')
  return place('translate(8 -3)', fold) + place('translate(-3 11) rotate(-9 27 31)', fold)
}
function tuber(skin, flesh, shape, scars) {
  return path(shape, skin) + line(scars, '#947354') +
    place('rotate(-29 42 41)', oval(42, 41, 11, 10, skin) + oval(42, 40, 9, 8, flesh) +
      line('M37 38q2-3 5-3', cream))
}
function corn() {
  return place('rotate(29 32 32)', oval(32, 30, 12, 22, '#f1c54e') +
    line('M27 12q-5 17 1 34m6-35q3 13 1 32m-13-23q8 3 20 0m-21 7q11 3 22 0m-21 7q9 3 20 0', '#c49738') +
    path('M33 53Q14 48 15 26q12 9 18 27Z', '#90ab68') +
    path('M33 53q-6-15 14-31-1 20-14 31Z', '#6e9658'))
}
function pumpkin() {
  return oval(32, 36, 22, 15, '#db923f') + oval(32, 36, 14, 16, '#ecab4b') +
    oval(32, 36, 7, 16, '#f4bb5d') + path('m29 21 1-9 6-2 1 4-4 7Z', green)
}
function broccoli() {
  return path('m24 32 5 8-3 11q6 4 13 0l-2-12 8-10-7-2-6 7-4-8Z', '#99b96f') +
    path('M12 28q-4-8 5-12 1-6 9-5 7-7 14-1 8-1 10 7 8 2 5 11-2 6-11 6-4 5-11 0-6 4-12-1-7 2-9-5Z', '#5a915b') +
    line('M16 23q0-5 5-5m6-2q2-4 6-3m6 4q5-3 7 2m-21 8q3-5 8-2m10 2 3-1', '#b3ca83')
}
function greens(blade, rib, width, edge) {
  const leaf = path('M32 50Q' + (32 - width) + ' 39 ' + (32 - width) + ' 26' + edge +
    'Q' + (32 + width) + ' 38 32 50Z', blade) +
    line('M32 48V22m0 13-5-6m5 1 5-7', rib)
  return place('rotate(-32 32 48)', leaf) + place('rotate(32 32 48)', leaf) +
    leaf + path('m26 44 6 5 6-5-3 9h-6Z', rib)
}
function carrot() {
  return path('M35 20q7-4 12 4c1 9-17 21-30 28-2 0 7-24 18-32Z', '#e78d47') +
    path('m40 20-2-10q6 1 7 9l4-11q4 3-1 13l9-6q2 6-10 10Z', green) +
    line('m32 27 5 4m-10 3 4 2m6-2 3 2m-18 6 3 1', '#a85c38')
}
const fruitLeaf = path('M33 19q3-11 14-9-3 9-14 9Z', green)
function orchard(skin, shape, detail) {
  return path(shape, skin) + line('M31 22q-1-8 4-12') + fruitLeaf + detail
}
function longVeg(skin, flesh, shape, detail, slice) {
  return path(shape, skin) + detail + (slice ? place('rotate(-18 44 43)',
    oval(44, 43, 9, 8, skin) + oval(44, 42, 7, 6, flesh) +
    marks([[42, 40], [46, 41], [44, 45]], '#b4ac77', 1, 1.5)) : '')
}
function lotus() {
  const wheel = oval(31, 33, 16, 18, '#d6b18a') + oval(30, 32, 15, 17, '#f2d8ab') +
    marks([[25, 23], [34, 22], [39, 30], [36, 40], [26, 42], [21, 33]], '#ab815e', 2.8, 3.4) +
    oval(30, 32, 1.5, 1.5, '#c29669')
  return place('translate(11 -3) rotate(24 30 33)', wheel) + place('translate(-6 6) rotate(-28 30 33)', wheel)
}
function spears(skin, tip, pointed) {
  const spear = pointed ? path('m28 51 2-31 3-12 5 12-5 31Z', skin) +
    path('m30 23-1-7 4 2 1-9 4 9-3 7Z', tip) + line('m31 34 4-4m-5 13 3-4', tip) :
    path('m27 47 5-37q6 7 6 35l-4 6Z', skin) + line('m32 43 2-25', tip) +
    path('m26 45 11-1 2 5-8 3Z', tip)
  return place('translate(-8 2) rotate(-11 32 40)', spear) + place('rotate(14 32 40)', spear) +
    (pointed ? line('m18 40 22 3', husk) : path('m42 38 8-2 5 7-6 6-8-3Z', '#c1cd8b') +
      marks([[45, 42], [49, 40], [50, 44]], cream, 1.4, 1.4))
}
function mushroom(cap, frill) {
  if (frill) return path('M19 44q-9-2-7-12 1-5 7-5-5-10 2-13 7-2 11 7 5-13 13-9 6 4 0 16 11-6 12 2 0 10-14 15-9 9-24-1Z', cap) +
    line('M19 33q0 8 11 11-7-13-5-18m9 17q0-15 8-23m-3 22q7-6 11-9', frill)
  return path('m27 30-3 16q6 7 16 0l-5-16Z', '#e8d3b0') +
    path('M11 32q2-17 21-19 18 1 21 18-12 10-42 1Z', cap) +
    line('m22 20 8 5 8-7m-9 2 6 8', '#f3dbb6') + line('M16 33q15 6 30-1', '#ad805c')
}
function banana() {
  return path('M12 24q1-4 4-2c7 18 27 18 31-5l5 1C54 52 18 59 12 24Z', '#ebbd50') +
    path('M12 24c8 16 29 21 36-4-2 31-29 35-36 4Z', '#f8d877') +
    path('m46 19 1-7 5 1 1 6Z', '#9b8451') + line('m13 24 2 3')
}
function cluster(fruit, points, radius, crowns) {
  return line('M22 28q4-11 15-14m-5 6 10 6') + fruitLeaf +
    points.map(([x, y]) => oval(x, y, radius, radius + 1, fruit) +
      (crowns ? path('m' + (x - 3) + ' ' + (y - 2) + ' 2 1 2-2 1 3-3 1Z', '#505974') :
        line('M' + (x - 3) + ' ' + (y - 2) + 'q0-2 2-3', '#ecd2c9'))).join('')
}
function strawberry() {
  return path('M13 28q2-11 17-9 15-5 20 7 4 10-16 26-4 2-9-3-12-12-12-21Z', '#dc6d62') +
    path('m18 19 9 1 1-8 6 6 8-4-3 7 8 3-12 1-4 7-2-8-10 2 5-5Z', green) +
    marks([[21, 30], [32, 34], [43, 30], [25, 39], [38, 39], [31, 45]], '#ffe0a3', 1, 2)
}
function fruitWheel(rind, flesh, core, citrus) {
  return place('rotate(-18 32 33)', oval(32, 33, 22, 20, rind) + oval(32, 32, 19, 17, flesh) +
    (citrus ? line('m32 32-2-15m2 15 13-10m-13 10 18 1m-18-1 12 12m-12-12-3 16m3-16-15 8m15-8-16-7', cream) :
      marks([[23, 23], [30, 21], [38, 23], [44, 29], [43, 36], [37, 41], [29, 43], [21, 37], [20, 30]], ink, 1.2, 1.7)) +
    oval(32, 32, citrus ? 3 : 6, citrus ? 3 : 9, core))
}
function fruitHalf(rind, flesh, pit) {
  const shape = 'M25 14q8-9 15 3c3 10 15 19 9 29-5 10-28 10-34-2-4-11 7-21 10-30Z'
  return path(shape, rind) + place('translate(3.5 3) scale(.89)', path(shape, flesh)) +
    oval(32, 38, 10, 11, pit) + line('M27 35q1-4 5-5', '#edc58e')
}
function dragonfruit() {
  return path('m14 39-5-10 7 1-3-12 8 4 1-13 6 8 8-9 1 10 11-5-3 12 11-1-8 12Z', '#93a45d') +
    place('rotate(23 33 35)', oval(33, 35, 18, 20, '#d85c83') + oval(33, 35, 14, 16, '#fff0dd') +
      marks([[25, 31], [30, 24], [36, 28], [42, 33], [36, 37], [28, 38], [33, 46], [41, 41], [32, 32]], '#514841', 1, 1.3))
}
function melon() {
  return path('m9 28 42-11q9 23-11 32-19 9-31-21Z', green) +
    path('m11 28 38-10q5 19-11 26-17 7-27-16Z', '#f0dba0') +
    path('m12 28 36-9q2 16-12 22-13 5-24-13Z', '#de796d') +
    marks([[23, 30], [31, 28], [40, 25], [32, 35], [40, 32]], ink, 1, 1.7)
}
function eggs(shell, spots) {
  const egg = path('M16 40c-1-8 4-19 11-23 8-3 14 9 14 17 0 18-24 22-25 6Z', shell)
  if (spots) return place('translate(-2 -2)', egg + spots) +
    place('translate(23 12) scale(.78)', egg + spots)
  return place('translate(-2 -5)', egg) + place('rotate(36 40 39)',
    oval(40, 39, 13, 16, '#fff5dc') + oval(40, 42, 8, 9, '#eab45b'))
}
function poultry(roast, wing, detail) {
  return place('rotate(-28 32 33)', path('m29 35 1 12q-8 4-3 8 3 2 6-2 6 3 8-2 1-4-6-5l1-13Z', cream) +
    path('M27 41c-6-5-14-12-12-21 1-11 13-15 22-10 15 5 12 19 3 25l-5 6Z', roast) +
    path('M20 19q5-10 14-6-9 0-10 9Z', wing) + detail)
}
function meat(flesh, fat, shape, marbling) {
  return path(shape, flesh) + line(marbling, fat) + line('M18 39q3 5 9 6', fat)
}
function ribs() {
  const rib = path('m20 22 5-8q-2-6 2-7 3-1 4 3 6-1 6 3 0 3-6 4l-4 9Z', cream) +
    path('m13 38 8-16q6-5 13 2 3 3 0 9l-8 13q-12 5-13-8Z', '#c78468') +
    line('m18 32 11 6', '#f2ceb2')
  return place('translate(16 4) rotate(10 25 34)', rib) + place('translate(-2 6)', rib)
}
function fish(skin, fin, body, pattern) {
  return path('m42 30 13-9-2 12 2 10-14-9Z', fin) +
    path('m26 26 2-10 13 8m-11 15 7 8 1-9', fin) + path(body, skin) +
    line('M23 26q6 7 0 14') + oval(18, 30, 1.5, 1.5, ink) + line(pattern, fin)
}
function fillet(flesh, skin, flakes) {
  return path('m9 36 6-10 28-10 12 9-2 13-30 12-14-6Z', skin) +
    path('m9 36 7-10 27-11 12 10-30 15Z', flesh) + path('m9 36 16 4 30-15-2 9-29 13-15-5Z', flesh) +
    line(flakes, '#fff0d2')
}
function shrimp(shell) {
  return path('M12 30C16 10 42 9 49 24c9 16-4 26-15 22l1-7c8 3 12-6 5-11-6-6-16-4-19 3Z', shell) +
    path('m15 21-7-4 5 12-5 4 15-3Z', shell) + path('m35 39-9-4 2 7-5 5 11-1Z', '#df8965') +
    line('m26 17 3 8m6-9 1 9m7-5-3 6m8 3-5 2m4 8-5-2m-24-15Q7 7 8 15m13 14-5 7m10-9-5 8', '#a46349') +
    oval(17, 25, 1.2, 1.2, ink)
}
function scallop() {
  return path('M27 48q-3-8-13-15-5-6 0-10-2-7 6-8 3-7 10-4 6-5 12 1 8-1 9 7 8 5 0 14L35 48Z', '#dda68c') +
    line('m31 43-13-23m14 22-6-28m7 28 3-29m-1 29 11-24', '#a87668') +
    path('m25 48 11-2 3 6-15-1Z', '#dfbc9c') + oval(32, 38, 8, 6, '#f1d5a9')
}
function crab() {
  return line('m22 37-8-3-6 5m16 2-9-1-5 6m14-2-6 3-2 6m25-16 8-3 7 5m-17 2 11 1 4 6m-18-5 8 5 2 5') +
    path('M21 33Q5 30 9 16l5 6 4-8q7 9 0 13l7 4m17 1q14-5 12-17l-6 7-3-7q-7 8 0 13l-7 3', '#d7855b') +
    path('M16 36q1-10 13-11l-1-4 4 3 5-2v4q13 0 13 12-2 10-17 11-15 0-17-13Z', '#df9465') +
    marks([[25, 31], [39, 31]], ink, 1.6, 1.6) + line('M25 40q7 4 15-1', '#f3bf80')
}
function seaweed() {
  return path('M18 51q-8-4-2-14 4-5-1-10-4-7 2-15 7 5 5 13-2 6 4 10 5 6-1 13 7-5 5-13-4-7 3-15 5-4 4-12 11 6 4 18-4 6-1 13l9-11q10 11-7 21-9 5-24 2Z', '#64836a') +
    line('M19 45q4-7 0-13m13 15q6-6 2-14m7 14 7-8', '#adc28b')
}
function carton(panel, emblem) {
  return path('m19 23 5-8v-5l19 2v5l6 9-1 24-30-3Z', cream) +
    path('m19 23 20 2 10 1-6-9-19-2Z', '#d9dfcf') +
    path('m39 25 10 1-1 24-10 4Z', panel) + path('m18 26 21 2-1 24-20-3Z', panel) +
    path('m19 32 19 2v12l-20-2Z', '#fff6dd') + emblem + line('m25 13 15 2')
}
function cheese() {
  return path('m11 32 24-17q14 4 19 14l-2 18-40 3Z', '#e9b658') +
    path('m11 32 24-17q14 4 19 14Z', '#f4d181') +
    marks([[20, 39], [36, 43], [46, 36], [33, 25], [41, 26]], '#c79847', 2.4, 2.1)
}
function tofu(top, face, stacked) {
  const cube = path('m13 30 19-11 20 7-1 17-20 10-18-8Z', face) +
    path('m13 30 19-11 20 7-21 12Z', top) + line('m31 38-1 15', '#aa9670') +
    marks([[20, 36], [24, 40], [38, 40], [43, 39]], '#bbab80', 1, .8)
  return stacked ? place('translate(4 -5)', cube) + place('translate(-1 9) scale(.9)', cube) +
    line('m15 42 14 5 16-8m-29 7 13 5 16-8', '#af865a') : cube
}
function kernel(shell, shape, grooves) {
  const nut = path(shape, shell) + line(grooves, '#926c4a')
  return place('translate(-5 -2) rotate(-26 32 32)', nut) +
    place('translate(17 13) scale(.8) rotate(26 32 32)', nut)
}
function soup(glaze, broth, garnish) {
  return steam + path('M13 31q-12-7-9 4 2 5 12 5m32-10q13-6 12 1-1 7-12 9', glaze) +
    path('M11 29q0 23 20 24 23 0 23-24Z', glaze) + oval(32, 29, 21, 6, cream) +
    oval(32, 29, 18.5, 4.5, broth) + garnish + line('M17 39q2 5 8 8', cream)
}
function tumbler(drink, garnish) {
  return path('m17 15 31 1-4 35q-12 5-23-1Z', '#f2f2e1') +
    path('m19 26 27 1-3 22q-10 4-21-1Z', drink) + oval(32.5, 26, 13.5, 3, drink) +
    oval(32.5, 16, 15.5, 3, '#f6f3df') + garnish + line('m23 29 1 14', '#fffae8')
}
function teacup(glaze, drink, extra) {
  return path('M44 24q16-3 11 9-3 6-12 5m2-9q6-2 6 1t-7 5', glaze) +
    path('M12 23q1 27 17 28 16 1 19-28Z', glaze) + oval(30, 23, 18, 5, cream) +
    oval(30, 24, 15, 3.4, drink) + extra + line('M17 33q2 9 7 12', cream)
}
function chili() {
  return path('M11 44q17 3 25-20 4-10 12-6 9 8-4 21-15 16-33 5Z', '#ce6252') +
    path('m36 24 4-9 5 1q-1-7 4-9l3 3q-5 2-4 8l3 7-7-4-3 5Z', green) +
    line('M22 44q12-2 18-15', '#efa28a')
}
function skewers() {
  const stick = line('m15 51 28-39') + path('m19 36 9-9 9 6-7 10Z', '#b57852') +
    path('m30 22 6-9 10 5-6 10Z', '#cf9363') + line('m24 34 7 4m4-17 5 2')
  return place('translate(-5 -1)', stick) + place('translate(8 3) rotate(6 28 36)', stick)
}

const foods = []
const categories = []
const byName = new Map()
const allergenicAliases = new Map()
function shelf(id, label, tone, cover, rows) {
  categories.push({ id, label, tone, cover })
  for (const [name, keywords, nutrients, draw, tags = '', caution = ''] of rows) {
    let image
    const food = {
      name, index: foods.length, category: id, nutrients, allergens: tags ? tags.split(' ') : [], caution,
      keywords: name + ' ' + keywords,
      get icon() {
        if (!image) image = illustrate(tone, draw())
        return image
      }
    }
    foods.push(food)
    byName.set(name, food)
    // A recorded Chinese alias is an allergen hint only if every matching preset is tagged.
    for (const alias of keywords.split(' ')) {
      if (/[\u4e00-\u9fff]/.test(alias)) {
        allergenicAliases.set(alias, Boolean(tags) && allergenicAliases.get(alias) !== false)
      }
    }
  }
}

// One reference serving: protein (g), iron (mg), calcium (mg), dietary fiber (g).
// Estimates use ~100 g produce/meat/fish/tofu, 150 g cooked rice/noodles, 40 g dry oats,
// 50 g bread/bun/egg, 30 g cheese, 15 g nuts/seeds, 200 ml drinks or one small bowl.
// Produce reference: https://www.cfs.gov.hk/english/programme/programme_rafs/programme_rafs_n_01_04_01_fruit_veg_report.html
// Prepared foods vary by recipe. Existing journal presets retain their original estimates.
shelf('grains', '主食谷薯', '#f8edd8', '玉米', [
  ['米饭', 'mf 白米饭 大米饭', [4, 0.3, 15, 0.6], () =>
    bowl('#92b1a2', '#fff8e3', line('m18 28 3-2m4-4 3 1m5 4 3-2m5 4 3 1m-16 2 3 1', '#cfc4a4'), true)],
  ['杂粮饭', 'zlf 五谷饭 糙米饭', [4, 1.1, 15, 2.8], () =>
    bowl('#b6ad8c', '#e0c29d', marks([[18, 28], [29, 22], [25, 30], [39, 24], [44, 30], [34, 32]], '#8e634e', 2.2, 1.4), true)],
  ['小米粥', 'xmz 米粥 稀饭', [3, 1, 10, 1.2], () =>
    bowl('#a5bca0', '#edcb70', steam + marks([[19, 31], [25, 29], [34, 32], [41, 30], [29, 34]], '#fff2ac'))],
  ['燕麦片', 'ymp 麦片 燕麦', [5.3, 1.7, 21, 4], () =>
    bowl('#a1b7b1', '#d9b887', [[19, 28], [27, 23], [35, 26], [43, 29], [31, 32]].map(([x, y]) =>
      place('rotate(-25 ' + x + ' ' + y + ')', oval(x, y, 3, 1.6, '#f4d69d'))).join(''), true)],
  ['山药面', 'sym 山药面条', [5, 0.8, 20, 2], () =>
    bowl('#a7bea3', '#e0c591', line('M16 31q6-8 13-2t16-1m-25 6q6-7 12-2t13-2', cream) +
      oval(37, 26, 5, 3, '#f4e0bb') + line('m41 23 12-14m-7 14 10-12')), 'wheat'],
  ['清汤挂面', 'qtgm 挂面 面条 阳春面', [6, 1.1, 18, 2.1], () =>
    bowl('#9ebbc4', '#d6b374', line('M15 31q5-5 11-1t14 0m-18 4q7-4 12-1t12-2', cream) + scallion + steam), 'wheat'],
  ['全麦面包', 'qmmb 吐司 全麦吐司', [6.3, 1.3, 54, 3.4], () => bread('#b88456', '#dec293', true), 'wheat'],
  ['馒头', 'mt 白馒头 小麦面食', [3.6, 0.6, 10, 0.8], () => bread('#cbbb9f', '#fff0d5', false), 'wheat'],
  ['饺子馄饨', 'jzht 饺子 馄饨 云吞 抄手', [8, 1.2, 28, 1.5], dumplings, 'wheat'],
  ['红薯', 'hs 番薯 地瓜 甘薯', [1.6, 0.6, 30, 3], () =>
    tuber('#bf7960', '#edb66d', 'M11 42q-5-9 7-16 12-5 19-13 7-3 11 4 4 9-7 18-17 17-30 7Z', 'm18 34 3 1m7-10 3 1')],
  ['紫薯', 'zs 紫心番薯', [1.5, 0.6, 25, 2.7], () =>
    tuber('#997586', '#bc8daa', 'M10 38q0-9 12-14l15-9q13-4 14 8-2 15-22 22-14 4-19-7Z', 'm15 32 4 2m11-11 3 1')],
  ['玉米', 'ym 玉米棒 苞米', [3.4, 0.5, 3, 2.4], corn],
  ['南瓜', 'ng 贝贝南瓜 金瓜', [1, 0.8, 21, 0.5], pumpkin],
  ['山药', 'sy 淮山 铁棍山药', [1.9, 0.3, 16, 1.2], () =>
    tuber('#c09d75', '#f7e9c9', 'm12 38 25-23q8-5 13 2t-1 12L22 48q-9 2-10-10Z', 'm15 39-3-2m10-6 1 3m6-10-2-2m9-3 1 3')],
  ['芋头', 'yt 芋艿 香芋', [1.5, 0.6, 43, 4.1], () =>
    tuber('#ab886d', '#e2d6ca', 'M12 40q-2-11 11-20l11-7 6 3q13 14-1 26-19 14-27-2Z', 'M15 31q7 8 17 8m-13-15q8 8 17 8m-11-13q7 7 14 7')]
])

shelf('vegetables', '蔬菜菌菇', '#eaf1df', '西兰花', [
  ['西兰花', 'xlh 花菜 绿花椰菜 青花菜 broccoli', [3, 1, 47, 2.6], broccoli],
  ['油麦菜', 'ymc 青菜 绿叶菜 莜麦菜', [1.3, 0.9, 56, 1.5], () =>
    greens('#80a661', '#d0dba2', 7, 'Q24 16 33 8q9 5 7 18')],
  ['菠菜', 'bc 青菜 绿叶菜', [2.9, 2.7, 99, 2.2], () =>
    greens('#5c956a', '#aec288', 10, 'l3-4-1-5 6 1 4-9 5 8 2 9')],
  ['小白菜', 'xbc 青菜 上海青 青江菜 油菜', [1.5, 0.8, 105, 1], () =>
    greens('#73a46b', '#edf0c6', 11, 'q-4-9 4-12 6-5 10 0 8-1 8 12')],
  ['生菜', 'sc 青菜 莴苣 叶用莴苣', [1.4, 0.9, 36, 1.3], () =>
    greens('#93b870', '#d5e4a4', 12, 'q-6-6 0-8-1-6 5-5 3-6 8-2 8-2 7 5 7 1 4 10')],
  ['娃娃菜', 'wwc 大白菜 迷你白菜', [1.2, 0.3, 77, 1.2], () =>
    greens('#bdc887', '#faf0c8', 9, 'q-2-11 5-15 4-3 8 1 6 4 6 13')],
  ['胡萝卜', 'hlb 红萝卜 甘笋', [0.9, 0.3, 33, 2.8], carrot],
  ['番茄', 'fq 西红柿 xhs 洋柿子', [0.9, 0.3, 10, 1.2], () =>
    path('M11 34q-1-15 14-15 5-4 11-1 17-3 18 14 2 18-20 21-21 0-23-19Z', '#dc7760') +
    path('m21 17 9 2 4-9 2 9 10-2-7 5 4 6-10-4-7 5 2-7-10-1Z', green) + line('M17 33q0-5 5-7', '#fac4a2')],
  ['黄瓜', 'hg 青瓜', [0.7, 0.3, 16, 0.5], () =>
    longVeg('#76a16a', '#dae4a8', 'M12 38q3-9 16-16l15-10q7-3 10 4 2 5-6 12L22 46q-11 6-10-8Z',
      marks([[18, 38], [24, 31], [29, 32], [34, 24], [42, 23], [46, 17]], '#c3d39d'), true)],
  ['冬瓜', 'dg 白瓜', [0.4, 0.2, 19, 1], () =>
    path('M13 31q1-14 17-16 13-1 18 10l-8 17-20 5q-9-5-7-16Z', '#82a790') +
    path('m22 34 22-13q12 7 9 22L30 52q-8-4-8-18Z', '#a6bfa0') +
    path('m23 34 21-10q8 6 7 16l-21 9q-7-4-7-15Z', '#eff0cf') + marks([[39, 34], [43, 36], [37, 39]], '#bdc5a0')],
  ['丝瓜', 'sg 棱角瓜', [0.7, 0.4, 18, 1.1], () =>
    longVeg('#8bad6f', '#dfdfaf', 'M11 40q18-9 27-24l7-2 2-5 4 1-3 8Q35 42 19 49q-8 1-8-9Z',
      line('M16 43q18-11 28-26m-24 27q16-12 25-26', '#c2ce90'), false)],
  ['莲藕', 'lo 藕片 莲菜', [2.6, 1.2, 45, 4.9], lotus],
  ['芦笋', 'ls 龙须菜', [2.2, 2.1, 24, 2.1], () => spears('#98af75', '#78875c', true)],
  ['秋葵', 'qk 羊角豆 黄秋葵', [1.9, 0.6, 82, 3.2], () => spears('#82a66b', '#557b54', false)],
  ['土豆', 'td 马铃薯 洋芋', [2, 0.8, 12, 2.2], () =>
    tuber('#cfb17c', '#f2dba1', 'M10 36q-1-14 12-18 6-6 15-3 15 2 14 15-1 14-18 18-20 4-23-12Z', 'm17 31 2-1m9-9 2 1m2 13 2-1')],
  ['茄子', 'qz 长茄', [1, 0.2, 9, 3], () =>
    longVeg('#987b9e', null, 'M12 42q-2-9 10-15 10-3 15-13 7-2 11 4-3 20-19 29-12 6-17-5Z',
      path('m35 20 3-9 7 1 5-6 3 3-6 7 2 8-7-4-6 5Z', green) + line('M17 38q4-6 11-8', '#d6b5cb'), false)],
  ['香菇', 'xg 花菇 冬菇 蘑菇', [2.2, 0.4, 2, 2.5], () => mushroom('#af825f')],
  ['黑木耳', 'hme 木耳 云耳', [1.5, 1.5, 16, 3], () => mushroom('#766658', '#ab927e')],
  ['银耳', 'ye 白木耳 雪耳', [0.6, 0.4, 11, 1.6], () =>
    place('rotate(12 32 35)', mushroom('#eee2ba', '#c3b38c')) + path('m25 46 5-10 3 8 6-10-1 12Z', '#f8ebc9')]
])

shelf('fruit', '新鲜水果', '#f9e9e0', '苹果', [
  ['苹果', 'pg 红富士', [0.3, 0.1, 6, 2.4], () =>
    orchard('#d9816f', 'M11 31q1-15 16-13l6 3q14-8 20 5 5 13-8 25-6 5-13 1-8 3-13-3-8-9-8-18Z',
      line('M17 31q0-6 6-8', '#f6baa6'))],
  ['苹果热吃', 'pgrc 蒸苹果 煮苹果 熟苹果', [0.3, 0.2, 6, 2.1], () =>
    bowl('#c79b87', '#f0ce9e', steam + path('M15 29q7-13 18-7-5 12-18 7Z', '#da9277') +
      path('M29 30q9-15 21-8-5 14-21 8Z', '#f1d095') + line('M32 30q12 4 17-7', '#c0725c'))],
  ['香蕉', 'xj 芭蕉', [1.1, 0.3, 5, 2.6], banana],
  ['蓝莓', 'lm 越橘', [0.7, 0.3, 6, 2.4], () => cluster('#7d8baa', [[24, 27], [39, 27], [17, 38], [32, 42], [46, 37]], 8, true)],
  ['草莓', 'cm 士多啤梨', [0.7, 0.4, 16, 2], strawberry],
  ['猕猴桃', 'mht 奇异果 qyg', [1.1, 0.3, 34, 3], () => fruitWheel('#b69769', '#a6bd72', '#ecdfae', false)],
  ['橙子', 'cz 甜橙 柳橙 橙片', [0.9, 0.1, 40, 2.4], () => fruitWheel('#de9b4f', '#f1b858', '#fff0bc', true)],
  ['牛油果', 'nyg 鳄梨 酪梨', [2, 0.6, 12, 6.7], () => fruitHalf('#779564', '#d9d99a', '#ab7659')],
  ['火龙果', 'hlg 红心火龙果 白心火龙果', [1.1, 0.5, 6, 1.7], dragonfruit],
  ['木瓜', 'mg 番木瓜', [0.5, 0.3, 20, 1.7], () =>
    place('rotate(29 32 32)', fruitHalf('#bdad65', '#edac65', '#95684c') +
      marks([[27, 35], [33, 31], [37, 35], [31, 38], [37, 41], [28, 42], [33, 45]], '#55483a', 1.7, 1.9))],
  ['樱桃', 'yt 车厘子', [1.1, 0.4, 13, 2.1], () =>
    line('M18 37q5-18 19-25 1 12 7 22') + fruitLeaf + oval(20, 40, 10, 10, '#bd655d') +
    oval(43, 37, 10, 10, '#d07a69') + line('M14 38q1-3 4-4m19 2 3-4', '#f3b8a0')],
  ['葡萄', 'pt 提子', [0.7, 0.4, 10, 0.9], () =>
    cluster('#ab8ca1', [[22, 25], [34, 23], [45, 26], [27, 35], [39, 36], [32, 46]], 7, false)],
  ['梨', 'l 香梨 雪梨 鸭梨', [0.4, 0.2, 9, 3.1], () =>
    orchard('#d4c681', 'M25 20q3-7 12-2 2 8 10 15 11 17-10 20-24 4-24-12 1-7 7-12Z',
      marks([[21, 42], [28, 47], [39, 44], [43, 37], [24, 36]], '#b89b62'))],
  ['桃子', 'tz 水蜜桃 毛桃', [0.9, 0.3, 6, 1.5], () =>
    orchard('#e6a393', 'M12 31q2-16 17-12l5 2q11-8 18 5 7 14-18 29-21-8-22-24Z',
      line('M35 23q-11 11-3 24', '#bb8178'))],
  ['西瓜', 'xg 西瓜片', [0.6, 0.2, 7, 0.4], melon],
  ['红枣', 'hz 大枣 干枣', [1, 0.7, 15, 1.8], () =>
    place('rotate(25 32 32)', oval(22, 31, 9, 14, '#b7725b') + oval(42, 34, 10, 16, '#a76455') +
      line('M20 23q-5 8-1 15m21-15q-5 8-1 18m5-15q3 6 0 12', '#e19e7b'))]
])

shelf('meat', '肉禽蛋类', '#f6e6d9', '水煮蛋', [
  ['水煮蛋', 'szd 鸡蛋 jd 白煮蛋 鸡子', [6.3, 0.9, 25, 0], () => eggs('#e1be8e'), 'egg'],
  ['虾仁蒸蛋', 'xrzd 鸡蛋 jd 蒸水蛋 虾仁', [13, 1.5, 67, 0], () =>
    bowl('#a6bca4', '#edc96e', place('translate(8 13) scale(.52)', shrimp('#eaa07d')) + scallion), 'egg seafood'],
  ['蒸蛋羹', 'zdg 鸡蛋 jd 鸡蛋羹 蒸水蛋', [6.5, 0.9, 29, 0], () =>
    bowl('#a8bcc5', '#f1d480', steam + scallion + line('M18 32q4 2 9 2', '#fff1b3')), 'egg'],
  ['鸡胸肉', 'jxr 鸡肉 鸡柳', [30, 1, 15, 0], () =>
    meat('#e1b6a1', '#f7e0bf', 'M10 39q-2-11 10-20 9-9 18-4 16 6 17 19-4 11-22 14-18 4-23-9Z',
      'M18 33q11-12 22-12m-16 15q12-10 22-10m-15 13q11-6 17-5')],
  ['乌鸡肉', 'wjr 乌骨鸡 黑鸡', [22, 1.8, 15, 0], () =>
    poultry('#888078', '#b7aaa0', line('m23 29 3 3m8-13 3 1', '#d1bcaa'))],
  ['瘦猪肉', 'szr 里脊 猪瘦肉', [25, 1.2, 8, 0], () =>
    meat('#cb947f', '#f4ceb1', 'M10 37q-1-10 13-17 7-5 17-4 13 1 15 13t-16 17q-23 9-29-9Z',
      'M14 32q13-11 24-12m-7 14q6-3 12-2')],
  ['猪肝瘦肉', 'zgsr 猪肝 肝片', [17, 7, 8, 0], () =>
    meat('#a67468', '#dbaf94', 'M9 34q3-12 20-16 9-5 22-1 9 5-3 12l-15 9-6 11q-20 4-18-15Z',
      'M20 35q8-8 16-11m-8 7-3-3') + path('m38 36 12-5 5 8-15 8-6-5Z', '#d6a18c')],
  ['牛肉', 'nr 牛排 牛里脊', [26, 2.6, 12, 0], () =>
    meat('#bc776b', '#f2c5ac', 'M10 35q1-12 17-17 18-8 25 5 9 16-7 24-8 3-15-2-18 5-20-10Z',
      'M15 33q5-7 13-8l3 5 8-2m-8 2 4 8 10 3m-4-17 5 3')],
  ['排骨', 'pg 猪小排 肋排', [20, 1.1, 18, 0], ribs],
  ['羊肉', 'yr 羊排 羔羊肉', [25, 1.9, 13, 0], () =>
    path('m37 26 9-15q-1-7 3-7 4 0 3 5 6 0 5 4-1 4-6 2l-8 16Z', cream) +
    meat('#bb8470', '#e9c7a7', 'M11 36q2-13 17-16 11-1 18 9 6 10-6 18-21 12-29-11Z', 'M19 33q8-10 15-6t1 10q-6 5-10 1')],
  ['鸭肉', 'yr 鸭腿 鸭胸', [19, 2.4, 12, 0], () =>
    poultry('#b38464', '#dab48c', line('m23 24 12 6m-14 0 12 6m-6-16 12 6', '#845e48'))],
  ['鸽子肉', 'gzr 乳鸽 鸽肉', [23, 4, 16, 0], () =>
    place('rotate(18 32 33)', poultry('#c39b84', '#dfb99b', path('M23 24q8-6 16 2-6 10-16 6Z', '#b78a73')))],
  ['鹌鹑蛋', 'acd 鸟蛋', [6.5, 1.8, 32, 0], () =>
    eggs('#e6d4ab', marks([[24, 24], [30, 28], [21, 34], [28, 40], [35, 34]], '#8e765b', 2.2, 1.6)), 'egg']
])

shelf('seafood', '鱼虾水产', '#e3eeea', '清蒸鲈鱼', [
  ['清蒸鲈鱼', 'qzly 鲈鱼 清蒸鱼 海鲈', [20, 0.6, 55, 0], () =>
    fish('#b7c5b4', '#7f9e93', 'M9 32q16-24 38-3l-1 8Q24 53 9 32Z', 'm29 27 2 1m4-2 2 1m-4 7 4 1') +
      line('m25 38 8-8m-2 10 9-9', '#799158'), 'seafood'],
  ['三文鱼', 'swy 鲑鱼 鲑鱼排', [20, 0.5, 12, 0], () =>
    fillet('#de967d', '#8b9385', 'm18 27 7 1 5 8m-2-13 7 2 4 7m-1-14 6 2 4 7'), 'seafood'],
  ['鳕鱼', 'xy 银鳕鱼 鱼柳', [18, 0.4, 16, 0], () =>
    fillet('#ebddbd', '#869a91', 'm18 28 10 6m-2-11 13 8m-3-13 11 9'), 'seafood'],
  ['鲫鱼', 'jy 河鲫鱼 鲫瓜子', [17, 1.3, 79, 0], () =>
    fish('#c2bd99', '#8e997b', 'M8 33q14-26 35-9l6 10q-19 21-37 3Z', 'm29 27 3 3 4-2m-7 8 4 2 4-3'), 'seafood'],
  ['带鱼', 'dy 刀鱼 银带鱼', [18, 1.2, 28, 0], () =>
    path('M7 27q7-12 26-6 18 7 24-1-1 18-25 12-6-2-11 1 6 6 19 5l12-3-6 6 7 2q-31 9-39-8 1-7 17-7-12-4-20 2Z', '#bfcbc7') +
      oval(15, 24, 1.3, 1.3, ink) + line('M26 22q15 7 24 3', '#f4efdb'), 'seafood'],
  ['基围虾', 'jwx 鲜虾 明虾 对虾 虾仁', [20, 0.5, 70, 0], () => shrimp('#e5a486'), 'seafood'],
  ['生蚝扇贝', 'shsb 生蚝 牡蛎 扇贝 贝类', [12, 3.8, 65, 0], scallop, 'seafood'],
  ['螃蟹', 'px 大闸蟹 梭子蟹', [18, 0.8, 89, 0], crab, 'seafood'],
  ['海鲜', 'hx 海产 海鲜拼盘', [17, 1.5, 55, 0], () =>
    oval(32, 39, 25, 12, '#d4dfcc') + place('translate(1 11) scale(.72)', scallop()) +
      place('translate(19 2) scale(.73)', shrimp('#d99c7c')), 'seafood'],
  ['海带紫菜', 'hdzc 海苔 昆布 裙带菜 紫菜', [1.1, 0.7, 45, 1.3], seaweed]
])

shelf('beans', '奶豆坚果', '#f2eddd', '纯牛奶', [
  ['纯牛奶', 'cnn 牛乳 鲜奶 鲜牛奶', [6.6, 0.1, 220, 0], () =>
    carton('#94b4b5', path('M28 33q-9 9-2 10 9 0 2-10Z', '#a4c2c7')), 'dairy'],
  ['无糖酸奶', 'wtsn 酸奶 酸牛奶 原味酸奶', [7, 0.1, 240, 0], () =>
    path('m13 23 37-2-6 29q-13 5-24-1Z', '#f1e7cf') + path('m17 33 30-1-2 10-26 1Z', '#a6b9bf') +
    path('m12 22 32-9 9 6-7 7-33 1Z', '#d5dade') + path('m34 17 10-4 9 6-12 1Z', '#eff1dc') +
    line('M24 37q5 4 13-1', cream), 'dairy'],
  ['奶酪', 'nl 芝士 起司 乳酪', [7.5, 0.2, 213, 0], cheese, 'dairy'],
  ['豆浆', 'dj 豆奶 黄豆浆', [6, 1, 36, 1.2], () =>
    tumbler('#e5d6a2', oval(43, 48, 7, 4, '#d5bb76') + oval(51, 45, 5, 4, '#e3cc8a') +
      line('m41 48 4-1', '#a38b57')), 'soy'],
  ['北豆腐', 'bdf 豆腐 老豆腐 板豆腐', [12, 1.6, 138, 1], () => tofu('#fcf0ce', '#e8d9af', false), 'soy'],
  ['腐竹豆干', 'fz dg fzdg 腐竹 豆干 香干', [16, 2.2, 185, 1.2], () => tofu('#dbb67c', '#c6a073', true), 'soy'],
  ['核桃', 'ht 核桃仁 胡桃', [2.3, 0.4, 15, 1], () =>
    kernel('#c29367', 'M21 36q-7-4-4-10-1-8 6-9 3-8 10-5 9-1 11 7 7 5 2 11 0 10-10 13-10 4-15-7Z',
      'M29 16q4 4-1 12t1 12m-8-18 4 2-4 6m16-13q4 4 0 8l4 3-4 6'), 'nuts'],
  ['巴旦木', 'bdm 杏仁 扁桃仁', [3.2, 0.6, 40, 1.9], () =>
    kernel('#cb9a6b', 'M20 37q-2-15 15-26 9 11 7 22-1 11-10 12-7 1-12-8Z', 'M24 36q2-12 10-20m-3 23q7-9 7-17'), 'nuts'],
  ['黑芝麻', 'hzm 芝麻 芝麻糊', [2.7, 2.2, 146, 1.8], () =>
    path('M9 40q3-15 15-15l13-3 16-13 3 3-15 17q0 14-14 18-14 3-18-7Z', '#c9a279') +
    oval(25, 36, 14, 8, '#8f8675') + marks([[15, 36], [21, 32], [28, 31], [33, 34], [24, 36], [18, 39], [29, 39], [35, 37], [43, 45], [48, 42]], '#45453f', 2, 1.3), 'sesame'],
  ['花生', 'hs 落花生 花生仁', [3.9, 0.7, 14, 1.3], () =>
    kernel('#d7b981', 'M22 42q-9-4-5-13 1-4 7-6 5-2 5-8 4-7 11-3 9 4 5 12-2 4-8 6-4 2-4 7-3 8-11 5Z',
      'm19 31 9 7m-6-11 9 7m0-15 9 6m-5-11 7 6m-22 17 6-8'), 'nuts']
])

shelf('drinks', '汤饮饮品', '#f2ebde', '乌鸡清汤', [
  ['温开水', 'wks 白开水 温水 饮用水', [0, 0, 0, 0], () =>
    tumbler('#b6d2d1', line('m22 32 5 1m10 9 4-1', '#dce9dd'))],
  ['乌鸡清汤', 'wjqt 鸡汤 乌鸡汤', [7, 0.7, 14, 0], () =>
    soup('#b3b69a', '#ddc28c', path('M19 30q3-8 10-5l3 4-6 3Z', '#95867c') + scallion)],
  ['鲫鱼豆腐汤', 'jydft 鲫鱼汤 鱼汤 豆腐汤', [12, 1.1, 95, 0.4], () =>
    soup('#93b2ae', '#e2d7b4', path('m17 28 8-4 8 3-2 5-10-1Z', cream) +
      path('m33 29 5-5 9 3-2 5Z', '#bac5ae') + scallion), 'seafood soy'],
  ['番茄浓汤', 'fqnt 番茄汤 西红柿汤', [2, 0.7, 22, 2], () =>
    soup('#c5a68d', '#da8867', line('M19 29q7-5 12-1t13 0', '#f3c295') + path('M32 28q1-6 8-5-2 5-8 5Z', green))],
  ['五红汤', 'wht 五红 红豆花生汤', [4.5, 1.4, 29, 3], () =>
    soup('#c39a89', '#b87564', oval(23, 27, 5, 3, '#ac6255') + oval(39, 30, 4, 2, '#d19b7a') +
      marks([[32, 29], [43, 27], [27, 31]], '#e2b091', 2, 1.2)), 'nuts'],
  ['红枣枸杞水', 'hzgqs 枸杞茶 红枣茶', [0.4, 0.4, 12, 0.5], () =>
    teacup('#e4c998', '#c68b5f', oval(25, 24, 4, 2, '#a66050') + marks([[34, 23], [39, 25]], '#cb6d4d', 2, 1) + steam)],
  ['燕麦奶', 'ymn 燕麦饮 植物奶', [2.4, 0.6, 24, 1.6], () =>
    carton('#c8b183', line('m23 42 10-8m-6 5-3-3m7 0-1-3m-3 6 4 1', '#9d8656'))],
  ['鲜榨果汁', 'xzgz 果汁 鲜榨橙汁 橙汁', [1.4, 0.4, 28, 0.4], () =>
    tumbler('#edb764', path('M39 15q3-12 15-8-1 13-15 8Z', '#efb259') + line('m42 14 8-5', '#fff1c4'))],
  ['柠檬水', 'nms 柠檬茶', [0.2, 0.1, 7, 0.1], () =>
    tumbler('#dfdfa3', place('translate(23 2) scale(.47)', fruitWheel('#d7b451', '#eee095', cream, true)) +
      path('M24 33q1-7 9-5-2 6-9 5Z', green))],
  ['燕麦水果碗', 'ymsgw 水果燕麦 早餐碗', [6, 1.8, 55, 4], () =>
    bowl('#bac4a4', '#e4c397', oval(22, 25, 5, 5, '#8895ae') + oval(30, 27, 4, 4, '#7987a2') +
      path('M34 28q3-9 12-7 4 7-9 12Z', '#cf776b') + marks([[39, 26], [42, 24]], cream), true)]
])

shelf('caution', '慎吃留意', '#f8e9d8', '辛辣', [
  ['浓猪蹄汤', 'nztt 猪脚汤 猪蹄汤', [6, 0.6, 14, 0], () =>
    soup('#cc9b79', '#d7b27b', path('M19 29q-2-5 4-7l4 2 3-3 5 2 3 6-8 3Z', '#c99778') +
      marks([[42, 28], [34, 31], [18, 31]], '#f5d59b', 2, 1.1)), '', '油脂较多'],
  ['月子米酒', 'yzmj 米酒 醪糟 酒酿', [0.5, 0.1, 6, 0], () =>
    path('m20 20 1-9 11 1v8q10 6 8 21-2 10-15 9-17-1-14-14 1-10 9-16Z', '#bbad94') +
    path('m21 10 12 1 1 4-14-1Z', '#a67d63') +
    place('translate(22 24) scale(.56)', teacup('#e5d7b9', '#d6b77d', '')), '', '含酒精'],
  ['辛辣', 'xl 辣椒 麻辣 辣菜', [0.5, 0.2, 4, 0.8], chili, '', '留意辣度'],
  ['浓茶咖啡', 'nckf 咖啡 浓茶 红茶', [0.3, 0.1, 5, 0], () =>
    teacup('#b1a68e', '#87664e', steam + line('M22 24q6-3 13-1', '#c4a078')), '', '咖啡因留意'],
  ['冰饮生冷', 'bysl 冰水 冰饮 冷饮', [0, 0, 0, 0], () =>
    tumbler('#a8c5c7', path('m20 21 8-4 5 7-8 4Z', '#dee7de') +
      path('m33 23 8-3 4 8-9 3Z', '#d0e4df') + line('m36 21 7-13 7-1', '#a2756d')), '', '留意温度'],
  ['油炸烧烤', 'yzsk 炸串 烤串 烧烤 油炸', [14, 1.5, 18, 0.6], skewers, '', '油盐较多'],
  ['刺身生食', 'csss 生鱼片 生鱼寿司 刺身', [19, 0.5, 12, 0], () =>
    oval(32, 39, 25, 12, '#d3dcc7') + place('translate(5 5) scale(.73)', fillet('#d58b79', '#a99179', 'm20 25 8 11m3-16 9 11')) +
      place('translate(16 18) scale(.66)', fillet('#e5a58c', '#b5a08a', 'm23 24 10 10m3-13 9 9')), 'seafood', '留意生食']
])

const customIcon = illustrate('#f0eddf', oval(32, 36, 23, 13, '#c9d4bd') + oval(32, 35, 18, 9, cream) +
  path('M22 37q4-13 15-10-1 11-15 10Z', green) + line('m25 38 10-8m4 10 8-9', '#7f946b'))
const getFood = (name) => byName.get(name)
function hasAllergen(name) {
  const food = getFood(name)
  if (food) return food.allergens.length > 0
  // Keep the earlier journal's free-text matches as well as exact ingredient aliases.
  return allergenicAliases.get(name) === true || /牛奶|虾|海鲜|鲈鱼|贝类|螃蟹/.test(name)
}
const iconFor = (name) => {
  const food = getFood(name)
  return food ? food.icon : customIcon
}

function recentFoods(days) {
  const usage = new Map()
  for (const [day, journal] of Object.entries(days)) {
    for (const meal of journal.meals) {
      const at = day + ' ' + meal.time
      for (const name of new Set(meal.foods)) {
        const entry = usage.get(name) || { name, count: 0, last: '' }
        entry.count++
        if (at > entry.last) entry.last = at
        usage.set(name, entry)
      }
    }
  }
  return Array.from(usage.values())
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
    .map((entry) => entry.name)
}

module.exports = { categories, foods, getFood, iconFor, hasAllergen, recentFoods }
