const care = require('./care')
const family = require('./family')
const { dateKey, timeKey, shift, days, prettyDay } = require('./date')
const media = require('./media')
const { art, icon } = require('./icons')
const { tones } = require('./catalog')

const pregnancy = { movement:'数胎动', contraction:'记宫缩', weight:'体重', pressure:'血压', glucose:'血糖', mood:'感受', visit:'产检单', note:'手记', task:'新安排' }
const parenting = { breast:'亲喂', bottle:'瓶喂', diaper:'换尿布', sleep:'睡眠', pump:'吸奶', temp:'体温', growth:'身高体重', vaccine:'接种', note:'手记' }
const labels = { ...pregnancy, ...parenting, due:'孕期档案', water:'饮水', question:'就诊问题', recovery:'恢复感受' }
const icons = { movement:'baby', contraction:'clock', weight:'chart', pressure:'heart', glucose:'drop', mood:'sun', visit:'list', task:'cal', note:'diary' }
const drawings = { pump:'breast', temp:'health', vaccine:'health', diaper:'pee' }
function tiles(types) {
  return types.map((kind,i) => {
    const key = drawings[kind] || kind
    return { kind, label:labels[kind], image:icons[kind] ? icon(icons[kind]) : art(key),
      tone:tones[key] || ['#faf1de','#faeae1','#e8f0e1','#e3eef4','#f0ebf5'][i%5] }
  })
}

function view(page, b, day, tab) {
  const c = care.current(), p = c.pregnancy
  const sections = [['宝宝','妈妈','爸爸'],['日历',p ? '产检' : '成长','趋势','手记'],['任务','物品','饮食','相册'],[],['档案','成员','偏好']][tab] || []
  const section = sections.includes(page.data.section) ? page.data.section : sections[0] || ''
  const grid = tiles(Object.keys(p ? pregnancy : parenting))
  const entries = care.rows()
  const last = b.records.filter(r => (r.type === 'bottle' || r.type === 'breast' && r.way !== '吸奶器') && dateKey(r.at) <= day)
    .sort((a,b) => b.at-a.at)[0]
  const age = p ? care.gestation(p.due,day) : { label:'出生 ' + days(b.birth,day) + ' 天', countdown:last ? '上次喂养 ' + timeKey(last.at) : '记下宝宝的第一笔照护' }
  return {
    section, sections, pregnant:Boolean(p), phase:p ? '孕期' : '育儿期', owner:c.owner, age, selectedDate:prettyDay(day,true),
    pregnancyProfiles:care.pregnancies(), due:p?.due || '', archived:p?.status === 'archived',
    grid, shortcuts:grid.filter(t => ['movement','contraction','weight','visit'].includes(t.kind)),
    momTiles:tiles(p ? ['weight','pressure','glucose','mood','water','question'] : ['recovery','pump','water','task']),
    canAsk:family.isAiEnabled() && c.prefs.ai !== false,
    carePrefs:c.prefs, careConflicts:c.conflicts,
    dayNotes:entries.filter(r => r.day === day && r.mine && labels[r.kind]),
    careEnd:shift(dateKey(),730)
  }
}
function origin(page) {
  return { page:page.route.split('/')[1], section:page.data.section, day:page.data.selectedDay || page.data.day,
    filter:page.data.careFilter || '', scroll:page._scroll || 0, metric:page.data.metricName || '' }
}
function apply(page, dest) {
  const data = { section:dest.section, source:dest.origin || null }
  if (dest.day) data.selectedDay = dest.day
  data.careFilter = dest.filter || ''
  if (dest.metric) data.metricName = dest.metric
  if (dest.page === 'meals') {
    data.logisticsTab = dest.section === '物品' ? 'inventory' : 'meals'
    getApp().globalData.lastLogisticsTab = data.logisticsTab
  }
  if (dest.section === '成长') data.viewIndex = 2
  if (dest.section === '趋势' && page.data.viewIndex > 1) data.viewIndex = 0
  page.setData(data)
  if (dest.scroll != null) wx.nextTick?.(() => wx.pageScrollTo?.({ scrollTop:dest.scroll, duration:0 }))
}
function consume(page, c) {
  const app = getApp().globalData
  const dest = app.careIntent
  if (!dest || dest.page !== page.route.split('/')[1]) return
  app.careIntent = null
  if (dest.key !== c.key) return media.toast('档案已切换，请重新选择')
  apply(page,dest)
}
const methods = {
  onPageScroll(e) { this._scroll = e.scrollTop },
  careGo(e) {
    const dest = e.currentTarget.dataset
    this.goSection({ ...dest, day:dest.today ? dateKey() : dest.day || this.data.day, origin:origin(this) })
  },
  goSection(dest) {
    if (dest.page === 'moments') {
      getApp().globalData.momentsReturnTab = this.route.split('/')[1]
    } else if (dest.page === this.route.split('/')[1]) {
      apply(this, dest)
      return this.refresh()
    } else getApp().globalData.careIntent = { ...dest, key:care.current().key }
    wx.switchTab({ url:'/pages/' + dest.page + '/index' })
  },
  sectionTap(e) {
    const section = e.currentTarget.dataset.section
    this.goSection({ page:section === '相册' ? 'moments' : this.route.split('/')[1], section, filter:this.data.careFilter })
  },
  careBack() { if (this.data.source) this.goSection(this.data.source) },
  careField(e) {
    const key = e.currentTarget.dataset.field || e.detail.field
    const value = e.currentTarget.dataset.value ?? e.detail.value
    this.setData({ ['form.'+key]:value, changed:true, formError:'' })
    if (key === 'due') this.setData({ duePreview:care.gestation(value) })
  },
  careForm(e) {
    const { kind, id, day } = e.currentTarget.dataset
    const c = care.current()
    const row = id && care.rows().find(r => r.id === id)
    if (id && !row) return media.toast('记录已更新，请重新选择')
    const form = { day:day || this.data.day, time:timeKey(), kind, due:c.pregnancy?.due || shift(dateKey(),140),
      ...row, key:c.key }
    this.showSheet('care', labels[kind] || '记录', { form, changed:false, formError:'', duePreview:care.gestation(form.due) })
  },
  dismissForm() {
    if (!this.data.changed || this.data.sheet !== 'care') return this.closeSheet()
    wx.showModal({ title:'放弃未保存的修改？', confirmText:'放弃', cancelText:'继续填写',
      success:({confirm}) => { if (confirm) this.closeSheet() } })
  },
  careSave() {
    const d = this.data.form
    try {
      if (d.key !== care.current().key) throw Error('档案已切换，请重新填写')
      if (d.kind === 'due') care.create(d)
      else care.save(d)
      this.closeSheet()
      this.refresh()
      media.toast('已保存')
    } catch (e) { this.setData({ formError:e.message }) }
  }
}
module.exports = { view, methods, consume, labels }
