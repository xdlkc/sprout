'use strict'
// No persistence, model calls, account data or uploads. The samples are editable in memory.
const $ = selector => document.querySelector(selector)
const screenRoot = $('#screen')
const overlay = $('#overlay')
const message = $('#message')
const number = new Intl.NumberFormat('zh-CN')
const esc = s => String(s ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const clone = value => JSON.parse(JSON.stringify(value))
const round = n => Math.round(n * 100) / 100
const pad = n => String(n).padStart(2, '0')
const clock = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`
const localDay = key => new Date(key + 'T12:00:00')
function shift(key, count) {
  const d = localDay(key)
  d.setDate(d.getDate() + count)
  return dateKey(d)
}
const today = dateKey(new Date())
const yesterday = shift(today, -1)
const dateText = key => `${localDay(key).getMonth()+1}月${localDay(key).getDate()}日`
const dayText = key => key === today ? '今天' : key === yesterday ? '昨天' : dateText(key)
const assets = {
  oats: '../../miniprogram/assets/meal-1.webp',
  milk: '../../miniprogram/assets/meal-2.webp',
  salad: '../../miniprogram/assets/meal-3.webp',
  apple: '../../miniprogram/assets/meal-4.webp',
  dinner: '../../miniprogram/assets/meal-5.webp',
}
const icons = {
  camera: '<path d="M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13.5" r="4"/>',
  pen: '<path d="m16 4 4 4M5 15 17 3q1-1 2 0l2 2q1 1 0 2L9 19l-6 2zM14 20h7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m4 13 5 5L20 6"/>',
  dots: '<path stroke-width="4" d="M5 12h.01m7 0h.01m7 0h.01"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="4"/><path d="M7 3v4m10-4v4M3 11h18m-13 5h3"/>',
  water: '<path d="M12 2C10 6 4.7 11 4.7 15a7.3 7.3 0 0 0 14.6 0C19.3 11 14 6 12 2Z"/><path d="M8.5 15q0 2 2 3"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M16 5q0-2-3-2H6Q3 3 3 6v7q0 3 2 3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/>',
  order: '<path d="M7 20V4L3 8m14-4v16l4-4M7 4l4 4m6 12-4-4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-5m0-3v-.1"/>',
  search: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  bowl: '<path d="M2 11h20c-1 12-19 12-20 0Zm6 10h8M8 8q-2-2 0-4m5 3q-2-2 0-5m5 6q-2-2 0-4"/>',
  star: '<path d="M11 4q0 8-8 9 8 1 8 9 1-8 9-9-8-1-9-9Zm8-3v6m-3-3h6"/>',
  arrow: '<path d="M3 12h17m-6-6 6 6-6 6"/>'
}
const icon = (id, size = 20) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" class="icon">${icons[id]}</svg>`
const art = id => `<svg aria-hidden="true" class="${id}"><use href="#${id}"/></svg>`
const btn = (action, content, cls = '', val = '', label = '') =>
  `<button type="button" class="${cls}" data-act="${action}" data-val="${esc(val)}"${label ? ` aria-label="${esc(label)}"` : ''}>${content}</button>`
const next = icon('right',16)
const add = icon('plus',18)
const tags = ['早餐','午餐','晚餐','加餐']
const units = {
  米饭:['碗',150], 白米饭:['碗',150], 糙米饭:['碗',150], 苹果:['个',150], 香蕉:['根',100],
  水煮蛋:['个',50], 鸡蛋:['个',50], 煮鸡蛋:['个',50], 全麦面包:['片',35],
  无糖酸奶:['杯',150], 纯牛奶:['杯',200], 牛奶:['杯',200], 番茄:['个',100],
  牛油果:['个',140], 燕麦片:['勺',10], 蓝莓:['把',40], 核桃:['颗',5], 红薯:['个',150]
}
const reference = name => Object.hasOwn(foodReference,name) ? foodReference[name] : null
const portion = name => Object.hasOwn(units,name) ? units[name] : ['份',100]
function food(name, grams, rate = reference(name)?.[1] ?? null) {
  return {name, grams, rate}
}
function energy(item) {
  if (item.fixed != null) return item.fixed
  return item.grams == null || item.rate == null ? null : Math.round(item.grams * item.rate / 100)
}
function totals(items) {
  const values = items.map(energy)
  const known = values.filter(v => v != null)
  return {
    missing: items.length - known.length,
    kcal: known.length ? known.reduce((a,b) => a+b,0) : null
  }
}
function kcalText(items) {
  const {kcal, missing} = totals(items)
  return kcal == null ? '待补' : `${number.format(kcal)} 千卡${missing ? ' · 部分' : ''}`
}
function qty(item) {
  if (item.grams == null) return '份量待补'
  const [unit,weight] = portion(item.name)
  const amount = round(item.grams / weight)
  const simple = weight && amount > 0 && amount <= 5 && Number.isInteger(amount * 2) && Object.hasOwn(units, item.name)
  return simple ? `${amount} ${unit} · 约 ${item.grams} 克` : `${item.grams} 克`
}
const photos = {
  dinner: [['三文鱼',120],['米饭',150],['四季豆',80],['番茄',60]],
  salad: [['牛油果',70],['鹰嘴豆',100],['生菜',60],['番茄',100],['红薯',80]],
  oats: [['燕麦片',40],['无糖酸奶',150],['蓝莓',40],['草莓',60]]
}
const exampleNames = { dinner:'三文鱼饭', salad:'牛油果沙拉', oats:'莓果燕麦' }
const fromPlate = id => photos[id].map(([name,g]) => ({...food(name,g), estimate:g}))
function samples() {
  return [
    {date:today,time:'07:50',label:'早餐',pic:'oats',items:fromPlate('oats')},
    {date:today,time:'10:15',label:'加餐',pic:'milk',items:[food('纯牛奶',200)]},
    {date:today,time:'12:30',label:'午餐',pic:'salad',items:fromPlate('salad')},
    {date:today,time:'15:40',label:'加餐',pic:'apple',items:[food('苹果',150)]},
    {date:yesterday,time:'07:30',label:'早餐',pic:'oats',items:[food('燕麦片',null),food('蓝莓',null)],legacy:true},
    {date:yesterday,time:'09:20',label:'早加餐',pic:'milk',items:[food('牛奶',200)]},
    {date:yesterday,time:'12:20',label:'午餐',pic:'dinner',items:fromPlate('dinner')},
    {date:yesterday,time:'14:40',label:'午加餐',pic:'apple',items:[food('苹果',100)]},
    {date:yesterday,time:'18:00',label:'晚餐',pic:'salad',items:fromPlate('salad')},
    {date:yesterday,time:'20:10',label:'晚加餐',items:[food('核桃',20)]}
  ].map((r,i) => ({...r,id:i+1}))
}

let day = today, newest = true, rows = samples(), water = {[today]:1200, [yesterday]:1400}
let serial = rows.length, draft, editor, sheet = '', plate = 'dinner', noticeTimer, undo
const daily = key => rows.filter(r => r.date === key).sort((a,b) =>
  (a.time.localeCompare(b.time) || a.id-b.id) * (newest ? -1 : 1))
function dismiss() {
  clearTimeout(noticeTimer)
  message.hidden = true
  undo = null
}
function toast(text, restore) {
  dismiss()
  undo = restore
  message.innerHTML = esc(text) + (restore ? btn('undo','撤销') : '')
  message.hidden = false
  noticeTimer = setTimeout(dismiss, restore ? 6000 : 2200)
}
function scenarios() {
  return [
    ['camera','拍照估份量','把照片里的米饭改成半碗','demo-photo'],
    ['plus','再记一次加餐','昨天已有六笔，再添一笔','demo-more'],
    ['clock','补全旧记录','给昨天的早餐补上份量','demo-old']
  ].map(([i,title,blurb,action]) => btn(action, `<span class="scenarioIcon">${icon(i,21)}</span><span><b>${title}</b><small>${blurb}</small></span>${icon('arrow',19)}`, 'scenario')).join('')
}
function entry(row) {
  const {kcal, missing} = totals(row.items)
  const names = row.items.map(f => f.name)
  const title = names.slice(0,2).join('、') + (names.length > 2 ? '等' : '')
  const sum = round(row.items.reduce((n,i) => n + (i.grams ?? 0), 0))
  const detail = row.items.length === 1 ? qty(row.items[0]) :
    `${names.length} 种 · ${row.items.some(f => f.grams == null) ? '份量待补' : `共 ${sum} 克`}`
  const thumb = row.pic ? `<img class="thumb" alt="" src="${assets[row.pic]}">` : `<span class="thumb blank">${icon('bowl',26)}</span>`
  return btn('edit', `<span class="stamp"><b>${row.time}</b><small>${esc(row.label)}</small></span>
    <span class="line"></span>${thumb}
    <span class="description"><b>${esc(title)}</b><small>${detail}</small></span>
    <span class="amount">${kcal == null ? '<small class="warning">热量待补</small>' : `<b>${kcal}</b><small>${missing ? '千卡*' : '千卡'}</small>`}</span>`, 'entry',row.id)
}
function history() {
  const days = daily(day)
  const all = days.flatMap(r => r.items)
  const {kcal, missing} = totals(all)
  const show = day === today ? '今日' : dayText(day)
  const week = Array.from({length:7}, (_,i) => shift(day, i - (localDay(day).getDay()+6)%7))
  const dates = week.map(d => btn('day',`<small>${d === today ? '今' : '一二三四五六日'[(localDay(d).getDay()+6)%7]}</small>
    <b>${localDay(d).getDate()}</b><i></i>`,`date ${day === d ? 'selected' : ''} ${daily(d).length ? 'has' : ''}`,d, dateText(d))).join('')
  return `<header class="top"><h2>妈妈的饮食</h2><div class="actions">
    ${btn('dates',icon('calendar',17)+dateText(day)+icon('down',13),'daybutton')}
    ${btn('more',icon('dots',19),'round','','原型设置')}</div></header>
    <div class="scroll diary">
      <div class="dates">${dates}</div>
      <div class="summary">
        ${btn('details', `<span class="sumlabel">${show}已记录 ${icon('info',15)}</span>
          <span class="total"><b>${kcal == null ? '—' : number.format(kcal)}</b> 千卡</span>
          <span class="sub">${all.length ? `${days.length} 次进食 · ${missing ? missing+' 项热量待补' : new Set(all.map(i => i.name)).size+' 种食物'}` : '从第一口开始记'}</span>
          ${art('bowl')}`, 'sumMain')}
        <div class="water">${btn('water',icon('water',19)+`饮水 <b>${number.format(water[day] || 0)} <small>mL</small></b>`,'waterEdit')}
          ${btn('cup',icon('plus',16)+'200 mL','cup')}</div>
      </div>
      <div class="section"><h3>进食记录</h3>${btn('order',icon('order',15)+(newest?'最近在前':'最早在前'),'quiet')}</div>
      <div class="timeline">${days.map(entry).join('') || `<div class="empty">${icon('bowl',42)}<b>这一天还没有记录</b>随时拍照，或手动添一笔。</div>`}</div>
      ${days.length ? `<p class="footnote">${missing ? '* 待补项未计入热量合计' : '热量为估算值，仅汇总已填写的食物'}</p>` : ''}
    </div>
    <footer>${btn('manual',icon('pen')+'手动记录','secondary') + btn('photo',icon('camera',22)+'拍照识餐','primary')}</footer>`
}

function nav(title, back, side = '') {
  return `<header class="subnav">${btn(back,icon('left',23),'round','','返回')}<h2>${title}</h2>${side || '<span></span>'}</header>`
}
function camera() {
  return `${nav('拍照识餐','home')}
    <div class="scroll capture">
      <div class="frame">
        <img src="${assets[plate]}" alt="${exampleNames[plate]}">
        <span class="sample">${icon('star',16)} 示例照片</span>
        <i></i><i></i><i></i><i></i>
      </div>
      <h3>选一张餐盘照试试</h3>
      <div class="thumbnails">${Object.keys(photos).map(id =>
        btn('plate',`<img src="${assets[id]}" alt="">${exampleNames[id]}`, plate === id ? 'active' : '',id)).join('')}</div>
      <p class="hint">这里用预设结果模拟芽芽识别，不打开相机，也不上传照片。下一步可以逐项改份量。</p>
    </div>
    <footer>${btn('recognize',icon('star',21)+'用这张照片识别','primary')}</footer>`
}
function cost(item) {
  return energy(item) === null ? '热量待补' : `${energy(item)} 千卡`
}
function review() {
  const {id,items,label,time,date,pic,photo} = draft
  const orig = items.filter(f => f.estimate)
  const heading = id ? '编辑记录' : photo ? '确认这餐' : '手动记录'
  const row = (item,i) => btn('item', `<span class="itemName">${esc(item.name)}<small>${qty(item)}</small></span>
    <span class="itemCost">${cost(item)}</span>${next}`, 'item',i)
  const warning = totals(items).missing
  return `${nav(heading,'cancel',id ? btn('copy',icon('copy',17)+'再记','link','','复制为新记录') : '')}
    <div class="scroll review">
      ${pic ? `<div class="banner"><img src="${assets[pic]}" alt="示例餐盘">
        <div><b>${photo ? icon('star',17)+'芽芽估了 '+orig.length+' 种食物' : draft.legacy ? '来自旧版手记' : '餐盘照片'}</b>
        <small>${photo ? '模拟识别 · 请核对实际吃下的量，油和酱料可另加。' : draft.legacy ? '缺少的份量可随时补上。' : '可按实际情况修改食物和份量。'}</small></div></div>` : ''}
      <div class="panel">
        <div class="when">
          ${btn('dates',icon('calendar',17)+dayText(date)+icon('down',13),'whenDate')}
          ${btn('time',icon('clock',17)+time+icon('down',13),'whenTime','','进食时间')}
          ${btn('label',esc(label || '餐名可选')+icon('down',14),'whenTag')}</div>
      </div>
      <div class="section"><h3>实际吃了多少</h3>${photo && orig.length ? `<div class="fractions">${[1,.5].map(x => btn('fraction',x === 1 ? '整份' : '一半', orig.every(f => f.grams === round(f.estimate*x)) ? 'active':'',x)).join('')}</div>` : ''}</div>
      <div class="panel list">
        ${items.map(row).join('')}
        ${btn('find',add + (items.length ? '添加食物' : '选食物或自己填写'),'addFood')}
      </div>
      <p class="hint">${warning ? `还有 ${warning} 项热量待补，暂不计入合计。` : '点食物可改份量和热量。'}${photo ? '「一半」只调整照片里的食物。' : ''}</p>
      ${id ? btn('remove','删除这次记录','danger') : ''}
    </div>
    <footer class="confirm"><div><small>本次合计</small><b>${kcalText(items)}</b></div>
      ${btn('save',icon('check',19) + (id ? '保存修改' : '确认记录'),'primary')}</footer>`
}
function render(keep = false) {
  const pos = keep ? $('.scroll')?.scrollTop || 0 : 0
  screenRoot.innerHTML = draft ? review() : sheet === 'camera' ? camera() : history()
  $('.scroll').scrollTop = pos
  document.querySelectorAll('[data-act=large]').forEach(el => el.textContent = $('.phone').classList.contains('large') ? '切换标准字' : '切换大字')
}
let opener
function close() {
  overlay.innerHTML = ''
  screenRoot.inert = false
  if (opener?.isConnected) opener.focus({preventScroll:true})
}
function popup(title, body, back = 'close') {
  if (!overlay.firstElementChild) opener = document.activeElement
  screenRoot.inert = true
  overlay.innerHTML = `<div class="dim" data-act="${back}"></div>
    <section class="sheet" role="dialog" aria-label="${title}" aria-modal="true">
      <header><h3>${title}</h3>${btn(back,icon('close',19),'round','','关闭')}</header>
      <div class="sheetbody">${body}</div></section>`
  $('.sheet header button').focus({preventScroll:true})
}
function home(date = day) {
  close()
  sheet = ''
  draft = null
  day = date
  render()
}
function start(pic = '') {
  sheet = ''
  swapIndex = null
  draft = {date:day, time:clock(), label:'', pic, photo:!!pic, items:pic ? fromPlate(pic) : []}
  render()
  if (!pic) find()
}
function edit(id) {
  draft = clone(rows.find(r => r.id === id))
  render()
}
function timePicker() {
  const [hour,minute] = draft.time.split(':')
  popup('进食时间',`<div class="timeFields">
    <input aria-label="小时" inputmode="numeric" maxlength="2" id="hour" value="${hour}"> 时
    <input aria-label="分钟" inputmode="numeric" maxlength="2" id="minute" value="${minute}"> 分
    </div><div class="pair">${btn('now','用当前时间','link')+btn('setTime','完成','primary')}</div>`)
}
function dayPicker(month = draft?.date || day) {
  const picked = draft?.date || day
  const d = localDay(month)
  d.setDate(1)
  const first = dateKey(d)
  const before = shift(first,-1)
  d.setMonth(d.getMonth()+1)
  const after = dateKey(d)
  const count = localDay(shift(after,-1)).getDate()
  popup('选择日期', `<div class="month">
    ${btn('month',icon('left'),'round',before,'上月')}<b>${first.slice(0,4)} 年 ${Number(first.slice(5,7))} 月</b>
    ${btn('month',next,'round',after,'下月')}</div>
    <div class="grid dates">${[...'一二三四五六日'].map(v=>`<small>${v}</small>`).join('')}
    ${('<span></span>').repeat((localDay(first).getDay()+6)%7)}
    ${Array.from({length:count},(_,i)=>{
      const x = shift(first,i)
      return btn('pick',`${i+1}<i></i>`,`date ${x === picked ? 'selected' : ''} ${daily(x).length ? 'has' : ''}`,x,dateText(x))
    }).join('')}</div>
    ${btn('pick','回到今天','secondary wide',today)}`)
}
function labels() {
  const choices = [...new Set(['', ...tags, ...rows.map(r=>r.label), draft.label])]
  popup('餐名（选填）', `<p class="hint">同一个餐名可以用很多次，也可以只记时间。</p>
    <div class="chips">${choices.map(s => btn('tag',esc(s || '不分类'),draft.label === s ? 'active' : '',s)).join('')}</div>
    <div class="field"><input type="text" id="newTag" maxlength="12" aria-label="自定义餐名" placeholder="自己取名，如夜宵、下午茶">
    ${btn('customTag','确定','link')}</div>`)
}
function results(query = '') {
  const q = query.trim()
  const recent = [...new Set(rows.slice().sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time)).flatMap(r => r.items.map(f=>f.name)))]
  const popular = ['水煮蛋','米饭','纯牛奶','苹果','鸡胸肉','香蕉','西兰花','无糖酸奶','全麦面包','核桃']
  const names = [...new Set([...popular,...recent,...Object.keys(foodReference)])]
  const matches = names.filter(name => name.includes(q))
  return `${q ? '' : `<h4>最近吃过</h4><div class="chips">${recent.slice(0,6).map(s=>btn('newFood',esc(s),'',s)).join('')}</div>`}
    <h4>${q ? '搜索结果' : '常用食物'}</h4>
    ${matches.map(n => btn('newFood',`<b>${esc(n)}</b><small>${reference(n) ? reference(n)[1]+' 千卡 / 100 克' : '自行填写'}</small>${add}`,'foodResult',n)).join('')}
    ${matches.length ? '' : '<p class="hint">没找到这种食物，可以直接填写名称和份量。</p>'}`
}
function find() {
  popup('添加食物', `<label class="field">${icon('search')}<input type="search" maxlength="32" id="query" placeholder="搜食物，如鸡蛋、米饭" aria-label="搜索食物"></label>
    ${btn('customFood',add+'自己填写食物','addFood')}
    <div class="results">${results()}</div>`)
}
function itemEditor(index, name, custom = false, replacing = false) {
  const item = index == null || replacing ? food(name,custom ? null : portion(name)[1]) : clone(draft.items[index])
  editor = {item,index,custom,unit:false,replacing}
  editorView()
}
function itemUnit(item) {
  if (item.estimate && !Object.hasOwn(units,item.name)) return ['份',item.estimate]
  return portion(item.name)
}
function editorView() {
  const {item,index,custom,unit,replacing} = editor
  const [label, weight] = itemUnit(item)
  const value = item.grams == null ? '' : round(item.grams / (unit ? weight : 1))
  const suggested = item.estimate || weight
  const unitLabel = item.estimate && item.estimate !== weight ? '份' : label
  popup(replacing ? '更换食物' : index == null ? '添加份量' : '修改份量', `
    <div class="editorHead">${custom ? `<input id="foodName" aria-label="食物名称" maxlength="32" value="${esc(item.name)}" placeholder="输入食物名称">` :
      `<b>${esc(item.name)}</b>${btn('swap','换食物','link')}`}</div>
    <div class="field quantity">
      <span>实际吃了</span>
      <input id="quantity" type="number" min="0" step="any" inputmode="decimal" aria-label="实际吃了" value="${value}" placeholder="选填">
      ${custom ? '克' : `<div class="fractions">${btn('unit','克',!unit?'active':'','g') + btn('unit',label,unit?'active':'','u')}</div>`}</div>
    ${custom ? '' : `<div class="chips servings">${[.5,1,1.5,2].map(n => btn('portion',`${n === .5 ? '半':n}${unitLabel}`,item.grams === round(suggested*n)?'active':'',round(suggested*n))).join('')}</div>
    <p class="hint">${item.estimate ? `照片估计约 ${item.estimate} 克。` : ''}每${label}按 ${weight} 克换算，可直接填克数。</p>`}
    <label class="field"><span>本份热量</span><input id="kcal" type="number" inputmode="numeric" min="0" step="1" aria-label="本份热量" placeholder="可稍后补" value="${energy(item) ?? ''}"><span>千卡</span></label>
    <p class="hint" id="basis"></p>
    <div class="pair">${index == null || replacing ? '' : btn('drop','移除食物','danger')}
      ${btn('apply',index == null?'加入这餐':'完成','primary')}</div>`,index == null || replacing ? 'backFind' : 'close')
  basis()
}
function basis() {
  const {item} = editor
  const ref = reference(item.name)
  $('#basis').textContent = (item.grams == null ? '' : `实际 ${item.grams} 克。`) +
    (item.fixed != null ? '已手填本份热量，改份量后会重新估算。' : ref ? `按 USDA 参考值每 100 克 ${ref[1]} 千卡估算，可改填。` : '可填写包装或配方标出的热量，也可留空。')
}

function details() {
  const set = daily(day)
  const {missing} = totals(set.flatMap(r=>r.items))
  popup('当天明细', `<h3>${dayText(day)} · ${kcalText(set.flatMap(r => r.items))}</h3>
    <p class="hint">${missing ? `还有 ${missing} 项热量待补。` : ''}每项取整后相加，油和调料需要另记。数据仅供回看，不设热量目标。</p>
    ${set.map(r=>`<h4>${r.time} ${esc(r.label)} · ${kcalText(r.items)}</h4>
      ${r.items.map(f=>`<div class="breakdown"><span>${esc(f.name)} · ${f.grams == null ? '份量待补' : f.grams+' 克'}</span><b>${cost(f)}</b></div>`).join('')}`).join('')}
    <p class="hint">参考 <a href="https://fdc.nal.usda.gov/download-datasets/" target="_blank" rel="noreferrer">USDA FoodData Central</a> 常见食物的可食部分。烹调方法和份量会影响实际热量。</p>`)
}
function research() {
  popup('调研与设计', `<article>
    <h4>给每次进食一个时间</h4>
    <p><a href="https://help.macrofactorapp.com/en/articles/95-copy-and-paste" target="_blank" rel="noreferrer">MacroFactor</a> 可以把时间线里的食物复制到别的时间。这里把每次进食单独保存，时间相同也能共存。餐名可重复、可留空。</p>
    <h4>让拍照容易找到</h4>
    <p><a href="https://wp.calheal.com/?p=667" target="_blank" rel="noreferrer">食卡卡</a> 从首页就能进入识图，也能估重量。安芽记把拍照和手动记录并排放到底部，抱着宝宝时也方便点。</p>
    <h4>把最后一步交给妈妈</h4>
    <p><a href="https://support.myfitnesspal.com/hc/en-us/articles/360045761612-How-to-use-the-Meal-Scanner" target="_blank" rel="noreferrer">MyFitnessPal</a> 可以调整份量和补搜漏掉的食物。这里先给出餐盘估量，妈妈核对实际吃下的量，再确认写入。</p>
    <p class="hint">依据公开帮助文档整理。识图是模拟的，页面只用虚构的妈妈记录，不读取或修改宝宝手记。</p></article>`)
}
function save() {
  if (!draft) return
  if (!draft.items.length) return toast('请先添加食物')
  if (!draft.time) return toast('请选择进食时间')
  const {id,photo,...values} = draft
  const row = {...values,id:id || ++serial}
  if (id) rows = rows.map(r => r.id === id ? row : r)
  else rows.push(row)
  home(row.date)
  const saved = $(`[data-act="edit"][data-val="${row.id}"]`)
  saved.scrollIntoView({block:'nearest'})
  saved.classList.add('saved')
  toast(`${id ? '已更新' : '已记下'} ${row.time} · ${kcalText(row.items)}`)
}
function confirmLeave() {
  popup('放弃这次编辑？',`<p class="hint">尚未确认的内容不会写入手记。</p>
    <div class="pair">${btn('home','放弃修改','danger')+btn('close','继续编辑','primary')}</div>`)
}
function more() {
  popup('原型设置', `<div class="scenarios">${scenarios()}</div>
    <div class="tools">${btn('research','调研与设计')+btn('large',$('.phone').classList.contains('large') ? '切换标准字' : '切换大字')+btn('reset','重置示例')}</div>
    <p class="hint">单机演示，拍照识别为预设结果。刷新会恢复示例，所有填写仅在本页暂存。</p>`)
}
function setWater(value) {
  const before = water[day] || 0, when = day
  if (!Number.isInteger(value) || value < 0 || value > 99999) return toast('请填入 0 到 99999 的整数')
  water[day] = value
  close()
  render(true)
  toast(`饮水已记到 ${value} mL`, () => { water[when] = before })
}
function adjustQuantity(grams) {
  editor.item.grams = grams
  delete editor.item.fixed
}
function apply() {
  const {index,item} = editor
  if (!item.name.trim()) return toast('请填写食物名称')
  const grams = item.grams
  if ($('#quantity').validity.badInput || (grams != null && (!Number.isFinite(grams) || grams <= 0 || grams > 99999))) return toast('请填写有效份量，或留空待补')
  if (!$('#kcal').validity.valid || (energy(item) ?? 0) > 999999) return toast('请填写有效的整数热量，或留空待补')
  if (index == null) draft.items.push(item)
  else draft.items[index] = item
  close()
  render(true)
}
let swapIndex = null
document.addEventListener('input', event => {
  const {id,value} = event.target
  if (id === 'query') {
    $('.results').innerHTML = results(value)
    $('[data-act=customFood]').textContent = value.trim() ? `＋ 自己填写「${value.trim()}」` : '＋ 自己填写食物'
  }
  if (id === 'quantity' || id === 'foodName') {
    const {item,unit} = editor
    if (id === 'foodName') {
      item.name = value.trim()
      item.rate = reference(item.name)?.[1] ?? null
      delete item.fixed
    } else {
      adjustQuantity(value === '' ? null : round(Number(value)*(unit ? itemUnit(item)[1] : 1)))
    }
    $('#kcal').value = energy(item) ?? ''
    document.querySelectorAll('[data-act=portion]').forEach(b => b.classList.toggle('active',Number(b.dataset.val) === item.grams))
    basis()
  }
  if (id === 'kcal') {
    if (value === '') delete editor.item.fixed
    else editor.item.fixed = Number(value)
    basis()
  }
})
document.addEventListener('keydown',event => {
  if (event.key === 'Escape') {
    if (overlay.firstElementChild) $('.sheet header button').click()
    else if (draft) confirmLeave()
    else if (sheet) home()
  }
  if (event.key === 'Enter' && event.target.matches('input')) {
    const target = {query:'newFood',newTag:'customTag',water:'setWater',foodName:'apply',quantity:'apply',kcal:'apply',hour:'setTime',minute:'setTime'}[event.target.id]
    if (target) {event.preventDefault(); ($(`[data-act="${target}"]`) || $('[data-act=customFood]'))?.click()}
  }
  if (event.key === 'Tab' && overlay.firstElementChild) {
    const controls = overlay.querySelectorAll('button,input,a')
    const first = controls[0], last = controls[controls.length - 1]
    if (event.shiftKey && document.activeElement === first) {event.preventDefault(); last.focus()}
    else if (!event.shiftKey && document.activeElement === last) {event.preventDefault(); first.focus()}
  }
})
function onAction(action, value) {
  const n = Number(value)
  if (action === 'undo') {
    undo?.()
    dismiss()
    return render(true)
  }
  dismiss()
  if (['demo-photo','demo-old','demo-more','reset'].includes(action) && draft && !value) {
    return popup('离开这次编辑？', `<p class="hint">切换场景会丢弃未确认的修改。</p>
      <div class="pair">${btn('close','继续编辑','link')+btn(action,'确认切换','primary','yes')}</div>`)
  }
  switch(action) {
    case 'reset':
      rows = samples()
      serial = rows.length
      water = {[today]:1200,[yesterday]:1400}
      newest = true
      home(today)
      return toast('已恢复示例')
    case 'demo-photo': home(today); return onAction('photo')
    case 'demo-more':
      home(yesterday)
      start()
      draft.time = '21:30'
      draft.label = '加餐'
      return render()
    case 'demo-old':
      home(yesterday)
      if (rows.some(r=>r.id === 5)) return edit(5)
      return toast('旧早餐已被删除，可重置示例')
    case 'research': return research()
    case 'more': return more()
    case 'large': close(); $('.phone').classList.toggle('large'); return render(true)
    case 'details': return details()
    case 'day': case 'home': return home(value || day)
    case 'close': return close()
    case 'cancel': return draft.items.length || draft.id ? confirmLeave() : home()
    case 'order': newest = !newest; return render(true)
    case 'cup': return setWater((water[day] || 0) + 200)
    case 'water':
      return popup('当天饮水',`<label class="field">合计<input id="water" aria-label="饮水毫升数" type="number" min="0" max="99999" inputmode="numeric" value="${water[day] || 0}">mL</label>
        ${btn('setWater','保存','primary wide')}`)
    case 'setWater': return setWater($('#water').valueAsNumber)
    case 'month': return dayPicker(value)
    case 'dates': return dayPicker()
    case 'time': return timePicker()
    case 'now': case 'setTime': {
      const h = $('#hour').value, m = $('#minute').value
      if (action === 'setTime' && (!/^\d{1,2}$/.test(h) || !/^\d{1,2}$/.test(m) || +h>23 || +m>59)) return toast('请输入 00:00 到 23:59 的时间')
      draft.time = action === 'now' ? clock() : pad(h)+':'+pad(m)
      close()
      return render(true)
    }
    case 'pick':
      if (!draft) return home(value)
      draft.date = value
      close()
      return render(true)
    case 'photo': plate = 'dinner'; sheet = 'camera'; return render()
    case 'plate': plate = value; return render(true)
    case 'recognize': return start(plate)
    case 'manual': return start()
    case 'edit': return edit(n)
    case 'label': return labels()
    case 'tag': case 'customTag':
      draft.label = action === 'tag' ? value : $('#newTag').value.trim()
      close()
      return render(true)
    case 'fraction':
      draft.items.forEach(f => {
        if (f.estimate) { f.grams = round(f.estimate*n); delete f.fixed }
      })
      return render(true)
    case 'item': return itemEditor(n,draft.items[n].name)
    case 'find': swapIndex = null; return find()
    case 'backFind': return find()
    case 'swap': swapIndex = editor.index; return find()
    case 'newFood': case 'customFood':
      return itemEditor(swapIndex, action === 'newFood' ? value : $('#query').value.trim(), action === 'customFood', swapIndex != null)
    case 'portion': adjustQuantity(n); return editorView()
    case 'unit': editor.unit = value === 'u'; return editorView()
    case 'apply': return apply()
    case 'drop': draft.items.splice(editor.index,1); close(); return render(true)
    case 'save': return save()
    case 'copy':
      delete draft.id
      delete draft.legacy
      draft.date = today
      draft.time = clock()
      render()
      return toast('已复制到今天，确认后记为新的一笔')
    case 'remove':
      return popup('删除这次记录？',`<div class="pair">${btn('close','保留','secondary')+btn('delete','确认删除','danger')}</div>`)
    case 'delete': {
      const old = rows.find(r=>r.id === draft.id)
      rows = rows.filter(r=>r.id !== draft.id)
      home()
      return toast('已删除记录', () => rows.push(old))
    }
  }
}
document.addEventListener('click', e => {
  const button = e.target.closest('[data-act]')
  if (button) onAction(button.dataset.act,button.dataset.val)
})
$('#examples').innerHTML = scenarios()
render()
