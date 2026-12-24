const care = require('./care')
const family = require('./family')
const { dateKey, timeKey, shift, days, prettyDay, addMonths, validDay, clock } = require('./date')
const visits = require('./visits')
const prenatal = require('./prenatal')
const collab = require('./collaboration')
const calendar = require('./care-calendar')
const pregnancyDay = require('./pregnancy-day')
const media = require('./media')
const { nursingDuration } = require('./records')
const { art, icon } = require('./icons')
const { tones } = require('./catalog')

const dailyTypes = new Set(['movement', 'contraction', 'weight', 'pressure', 'glucose', 'water', 'mood', 'note', 'question'])
const pregnancy = {
  movement: '数胎动',
  contraction: '记宫缩',
  weight: '体重',
  pressure: '血压',
  glucose: '血糖',
  mood: '感受',
  visit: '产检单',
  note: '手记',
  task: '新安排'
}
const parenting = {
  breast: '亲喂',
  bottle: '瓶喂',
  diaper: '换尿布',
  sleep: '睡眠',
  pump: '吸奶',
  temp: '体温',
  growth: '身高体重',
  vaccine: '接种',
  note: '手记'
}
const labels = {
  ...pregnancy,
  ...parenting,
  handoff: '家庭交班留言',
  due: '孕期档案',
  water: '饮水',
  question: '就诊问题',
  recovery: '恢复感受'
}
const icons = {
  movement: 'baby',
  contraction: 'clock',
  weight: 'chart',
  pressure: 'heart',
  glucose: 'drop',
  mood: 'sun',
  water: 'water',
  question: 'list',
  visit: 'list',
  task: 'cal',
  note: 'diary'
}
const drawings = { pump: 'breast', temp: 'health', vaccine: 'health', diaper: 'pee' }
function tiles(types) {
  return types.map((kind, i) => {
    const key = drawings[kind] || kind
    return {
      kind,
      label: labels[kind],
      image: icons[kind] ? icon(icons[kind]) : art(key),
      nightImage: icons[kind] ? icon(icons[kind], '#f3efe8') : '',
      tone: tones[key] || ['var(--wheat)', 'var(--peach)', 'var(--sage)', 'var(--sky)', 'var(--lilac)'][i % 5]
    }
  })
}

// Elapsed time belongs to today's log only. Never count a pumping session as a feed.
function feedSummary(records, day, now = Date.now()) {
  const today = dateKey(now)
  const live = today === day
  let last
  for (const r of records) {
    if (r.type !== 'bottle' && !(r.type === 'breast' && r.way !== '吸奶器')) continue
    if (r.at > now || (!live && dateKey(r.at) !== day)) continue
    if (!last || r.at > last.at) last = r
  }
  if (!last) return null
  const minutes = Math.floor((now - last.at) / 60000)
  const stamp = timeKey(last.at)
  const date = dateKey(last.at)
  const prefix = date === today ? '' : date === shift(today, -1) ? '昨天 ' : prettyDay(date) + ' '
  const detail = last.type === 'bottle' ? '瓶喂 ' + last.ml + ' mL' : '亲喂 ' + nursingDuration(last.duration)
  return {
    stamp, detail, prefix, metric: last.type === 'breast' ? '亲喂' : '瓶喂',
    elapsed: !live || minutes >= 1440 ? '' : !minutes ? '刚刚' :
      (minutes >= 60 ? Math.floor(minutes / 60) + ' 小时 ' : '') + (minutes % 60) + ' 分钟'
  }
}

function view(page, b, day, tab, isViewer) {
  const c = care.current(),
    p = c.pregnancy
  const sections =
    [
      ['宝宝', '妈妈', '爸爸'],
      ['日历', p ? '产检' : '成长', '趋势', '手记'],
      ['任务', '物品', '饮食', '相册'],
      [],
      ['档案', '成员', '偏好']
    ][tab] || []
  const section = sections.includes(page.data.section) ? page.data.section : sections[0] || ''
  const grid = tiles(Object.keys(p ? pregnancy : parenting))
  const entries = care.rows()
  const appointments = p ? visits.list() : []
  const today = dateKey()
  const dailyHome = tab === 0 && p && c.owner && section === '宝宝' && !isViewer
  const askReady = family.isAiEnabled()
  const askEnabled = c.prefs.ai !== false
  const guideVisible = p && p.status !== 'archived' && c.owner && !isViewer
  const schedule = tab === 1 ? calendar.view(b, c, page.data, entries, section) : {}
  const plan = guideVisible && ((dailyHome && day === today) || (tab === 1 && section === '产检'))
    ? prenatal.guide(p.due, today, appointments) : null
  const feed = !p && tab === 0 ? feedSummary(b.records, day) : null
  const age = p
    ? care.gestation(p.due, day)
    : {
        label: '出生 ' + days(b.birth, day) + ' 天',
        countdown: feed ? '上次喂养 ' + feed.prefix + feed.stamp : '记下宝宝的第一笔照护'
      }
  return {
    ...schedule,
    checkReference: guideVisible && tab === 1 && section === '日历'
      ? prenatal.forDay(schedule.selectedDay, schedule.ageSelected) : '',
    todayBottle:
      !p && tab === 0
        ? b.records
            .filter((r) => r.type === 'bottle' && dateKey(r.at) === day)
            .reduce((sum, r) => sum + r.ml, 0)
        : 0,
    pregnancyLink: b.pregnancyId || '',
    birthGrams: b.birthGrams || '',
    birthTime: b.birthTime || '',
    visits: appointments,
    checkHint: dailyHome ? plan?.primary || null : null,
    checkPlan: tab === 1 ? plan : null,
    ...(tab === 1 ? {
      plannedVisits: appointments.filter((v) => !v.archived && v.day >= today),
      pastVisits: appointments.filter((v) => v.archived || v.day < today).reverse()
    } : {}),
    todayVisits: appointments.filter((v) => v.day === day),
    ...(tab === 0 ? { pregnancyDay: dailyHome ? pregnancyDay.overview(c, b, day, entries, appointments) : null } : {}),
    ...collab.summary(c, page.data.taskFilter),
    hasBag: Boolean(b.pregnancyId),
    diaperItems: b.items.filter((i) => i.cat === '纸尿裤' && !i.deleted),
    diaperItem: b.diaperItem || '',
    section,
    sections,
    pregnant: Boolean(p),
    pageTitle: ['今天', '记录', '家庭', '物品', '我的'][tab],
    feed,
    phase: p ? '孕期' : '育儿期',
    owner: c.owner,
    age,
    selectedDate: prettyDay(day, true),
    pregnancyProfiles: care.pregnancies(),
    due: p?.due || '',
    archived: p?.status === 'archived',
    grid,
    shortcuts: grid.filter((t) => ['movement', 'contraction', 'weight', 'visit'].includes(t.kind)),
    momTiles: tiles(
      p ? ['weight', 'pressure', 'glucose', 'mood', 'water', 'question'] : ['recovery', 'pump', 'water', 'task']
    ),
    askReady, askEnabled, canAsk: askReady && askEnabled,
    ...(p && tab === 0 ? { askHint: '' } : {}),
    headerAsk: tab !== 0 || Boolean(p) || section !== '宝宝',
    carePrefs: c.prefs,
    careConflicts: c.conflicts,
    dayNotes: entries.filter((r) => r.day === day && r.mine && labels[r.kind]),
    careEnd: shift(dateKey(), 730)
  }
}
function origin(page) {
  return {
    page: page.route.split('/')[1],
    section: page.data.section,
    day: page.route === 'pages/trends/index' ? page.data.selectedDay || page.data.day : page.data.day,
    filter: page.data.careFilter || '',
    scroll: page._scroll || 0,
    metric: page.data.metricName || ''
  }
}
function apply(page, dest) {
  const data = {
    section: dest.section === '孕周' ? '日历' : dest.section,
    showWeeks: dest.section === '孕周',
    fullPlan: false,
    source: dest.origin || null
  }
  if (dest.day) {
    data.selectedDay = dest.day
    if (dest.day <= dateKey() && (!page.data.birth || dest.day >= page.data.birth)) data.day = dest.day
  }
  data.careFilter = dest.filter || ''
  if (dest.metric) data.metricName = dest.metric
  if (dest.week != null) data.weekMode = dest.week
  if (dest.page === 'meals') {
    data.logisticsTab = dest.section === '物品' ? 'inventory' : 'meals'
    if (dest.section === '饮食') data.healthTab = '全部'
    getApp().globalData.lastLogisticsTab = data.logisticsTab
  }
  if (dest.section === '成长') data.viewIndex = 2
  if (dest.section === '趋势' && page.data.viewIndex > 1) data.viewIndex = 0
  page.setData(data)
  if (dest.scroll != null || dest.origin) wx.nextTick?.(() => wx.pageScrollTo?.({ scrollTop: dest.scroll || 0, duration: 0 }))
}
function consume(page, c) {
  const app = getApp().globalData
  const dest = app.careIntent
  if (!dest || dest.page !== page.route.split('/')[1]) return
  app.careIntent = null
  if (dest.key !== c.key) return media.toast('档案已切换，请重新选择')
  if (dest.scope && (dest.scope !== (c.prefs.scope || 'base') || c.prefs.ai === false || !family.isAiEnabled()))
    return
  apply(page, dest)
  const d = dest.draft
  if (!d) return
  const report = d.mode === 'report'
  if (report && (!c.owner || !c.prefs.personal)) return
  page.careForm({ currentTarget: { dataset: { kind: report ? 'visit' : 'handoff', day: dest.day } } })
  const fields = report
    ? {
        photo: d.photo,
        proposalId: d.proposalId,
        day: d.day,
        time: d.time,
        archived: true,
        share: false,
        followDay: d.followDay
      }
    : { refs: d.refs }
  page.setData({ form: { ...page.data.form, ...fields, text: d.text }, changed: true })
}
// Only the active date can be confirmed. Keep the other input in this sheet's draft.
function activeDue(form) {
  return form.byLmp ? care.dueFromLmp(form.lmp, dateKey(), form.cycleDays) : form.manualDue
}
function dueDraft(form) {
  const due = activeDue(form)
  return { form: { ...form, due }, duePreview: due ? care.gestation(due) : null, formError: '' }
}
const methods = {
  ackConflict() {
    const rows = family.careState().rows
    const text = this.data.careConflicts
      .map((v) => rows.find((r) => r.id === v.id))
      .filter(Boolean)
      .map((r) => [r.name, r.birth, r.due, r.title, r.day, r.time, r.place, r.text].filter(Boolean).join(' · '))
      .join('\n')
    wx.showModal({
      title: '请核对已同步的内容',
      content: text || '请刷新后查看',
      confirmText: '已核对',
      success: ({ confirm }) => {
        if (confirm) this.run(() => family.changeCare({ dismiss: true }))
      }
    })
  },
  onPageScroll(e) {
    this._scroll = e.scrollTop
  },
  careGo(e) {
    const dest = e.currentTarget.dataset
    if (this.data.isViewer && dest.page === 'trends') return
    if (this.data.sheet === 'stat') this.closeSheet()
    this.goSection({ ...dest, day: dest.today ? dateKey() : dest.day || this.data.day, origin: origin(this) })
  },
  goSection(dest) {
    if (dest.page === 'agent') return this.openAgent()
    if (dest.page === 'moments') {
      getApp().globalData.momentsReturnTab = this.route.split('/')[1]
    } else if (dest.page === this.route.split('/')[1]) {
      apply(this, dest)
      return this.refresh()
    } else getApp().globalData.careIntent = { ...dest, key: care.current().key }
    wx.switchTab({ url: '/pages/' + dest.page + '/index' })
  },
  sectionTap(e) {
    const section = e.currentTarget.dataset.section
    this.goSection({
      page: section === '相册' ? 'moments' : this.route.split('/')[1],
      section,
      ...(this.data.pregnant && this.route === 'pages/home/index' ? { scroll: 0 } : {}),
      filter: this.data.careFilter
    })
  },
  careBack() {
    if (this.data.source) this.goSection(this.data.source)
  },
  familyStory() {
    if (this.data.changed) return media.toast('请先保存或放弃私人草稿')
    this.openLog('moment', {}, '', this.data.form.day)
  },
  beginBirth() {
    const c = care.current()
    if (!c.pregnancy || !c.owner || c.pregnancy.babyId) return media.toast('请核对已关联的宝宝档案')
    this.showSheet('care', '宝宝出生啦', {
      dailyForm: false, timing: false, careTimer: null,
      changed: false,
      formError: '',
      form: {
        kind: 'birth',
        key: c.key,
        stamp: c.pregnancy.stamp,
        pregnancyId: c.id,
        day: dateKey(),
        time: '',
        name: c.name,
        sex: 'girls',
        delivery: '顺产',
        gest: Math.min(42, Math.max(22, care.gestation(c.pregnancy.due).weeks))
      }
    })
  },
  async chooseOriginal() {
    const key = this.data.form.key
    try {
      const photo = await media.choosePhoto()
      if (photo && key === care.current().key && this.data.sheet === 'care')
        this.setData({ 'form.photo': photo, changed: true })
    } catch (err) {
      media.photoError(err)
    }
  },
  askAboutVisit() {
    const c = care.current(), { form, changed, isViewer } = this.data
    if (changed) return media.toast('请先保存更改，再打开这次产检')
    if (!this.data.reviewable || !c.owner || isViewer || !form.id || form.key !== c.key || !this.data.canAsk) return
    const ref = { id: form.id, stamp: form.stamp, key: c.key, scope: c.prefs.scope || 'base' }
    wx.navigateTo({
      url: '/pages/agent/index?scene=pregnancy&review=1',
      success: ({ eventChannel }) => eventChannel.emit('visit', ref)
    })
  },
  async viewOriginal() {
    const d = this.data.form
    try {
      const path = d.photo.startsWith('cloud://')
        ? await require('./cloud').readOriginal(d.id, d.photo)
        : d.photo
      if (d.key === care.current().key && this.data.sheet === 'care')
        wx.previewImage({ urls: [path], current: path })
    } catch (_) {
      media.toast('原件暂时无法打开，请同步后重试')
    }
  },
  aiPreference(e) {
    const field = e.currentTarget.dataset.field
    const on = Boolean(e.detail.value)
    if (field === 'ai' && on && !family.isAiEnabled()) return media.toast('家庭尚未开通芽芽')
    if (field === 'personal' && !care.current().owner) return
    this.run(() => family.changeCare({ prefs: { [field]: on, scope: require('./seed').uid() } }))
  },
  shareSchedule(e) {
    const on = e.detail.value
    if (on) return this.run(() => visits.setSharing(true))
    wx.showModal({
      title: '撤回已共享的孕期日程？',
      content: '同步后家人将看不到预约和关联清单，已读内容无法收回。',
      success: ({ confirm }) => {
        if (confirm) this.run(() => visits.setSharing(false))
        else this.refresh()
      }
    })
  },
  followUp(e) {
    const parent = e.currentTarget.dataset.id
    const follow = care.rows('visit').find((r) => r.parent === parent)
    this.careForm({ currentTarget: { dataset: { kind: 'visit', id: follow?.id } } })
    if (!follow) this.setData({ 'form.parent': parent, 'form.day': '', sheetTitle: '核对复诊日期' })
  },
  linkDiaper(e) {
    const id = e.currentTarget.dataset.id
    this.run(() => require('./store').bindDiaper(this.data.diaperItem === id ? '' : id))
  },
  toggleTask(e) {
    if (this.run(() => collab.toggle(e.currentTarget.dataset.id)) && this.data.prep)
      this.setData({ prep: care.rows('task').filter((r) => r.source && r.source === this.data.form.visitId) })
  },
  taskFilterTap(e) {
    this.setData({ taskFilter: e.currentTarget.dataset.value })
    this.refresh()
  },
  saveHandoff(e) {
    const d = this.data.form
    const publish = Boolean(e.currentTarget.dataset.publish)
    if (d.key !== care.current().key) return media.toast('档案已切换')
    if (
      this.run(
        () => collab.handoff(d.text, d.stamp, publish, d.day, d.refs),
        publish ? '交班已更新' : '已保存草稿'
      )
    )
      this.closeSheet()
  },
  calendarAction(e) {
    const { action, date, label, by, name } = e.currentTarget.dataset
    const d = this.data
    const patch = {}
    if (action === 'range') patch.monthly = !d.monthly
    if (action === 'week') patch.weekMode = !d.weekMode
    if (action === 'weeks') patch.showWeeks = !d.showWeeks
    if (action === 'metric') patch.metricName = name
    if (action === 'filter') patch.careFilter = d.careFilter === label ? '' : label
    if (action === 'point')
      return this.goSection({
        page: 'trends',
        section: '日历',
        day: date,
        filter: d.legends.some((t) => t.label === label) ? label : '',
        origin: origin(this)
      })
    if (date || by || action === 'today') {
      const day =
        date ||
        (action === 'today'
          ? dateKey()
          : (d.section === '趋势' ? !d.monthly : d.weekMode)
            ? shift(d.selectedDay, 7 * Number(by))
            : addMonths(d.selectedDay, Number(by)))
      if (!validDay(day)) return
      patch.selectedDay = day
      if (day <= dateKey() && (!d.birth || day >= d.birth)) patch.day = day
      if (d.showWeeks && date) Object.assign(patch, { showWeeks: false, weekMode: true })
      const list = calendar.index(require('./store').target(), care.rows())[day] || []
      if (action === 'today' || !list.some((r) => r.category === d.careFilter)) patch.careFilter = ''
    }
    this.setData(patch)
    this.refresh()
  },
  openDailyEntry(e) {
    const { id, kind, category } = e.currentTarget.dataset
    if (kind !== 'wellness') return this.careForm(e)
    this.wellOpen({ currentTarget: { dataset: { key: category === 'steps' ? '' : id, category } } })
  },
  editAgenda(e) {
    const { kind, id, type, day, action } = e.currentTarget.dataset
    const category = e.currentTarget.dataset.wellness
    if (kind === 'food' && category && this.data.pregnant && this.data.owner)
      return this.wellOpen({ currentTarget: { dataset: { key: category === 'steps' ? '' : id, category, day } } })
    if (kind === 'food')
      return this.careGo({ currentTarget: { dataset: { page: 'meals', section: '饮食', day } } })
    if (type) return this.recordAction({ detail: { action: action || 'edit', id } })
    this.careForm(e)
  },
  removeCare() {
    const d = this.data.form
    wx.showModal({
      title: '删除这条记录？',
      confirmText: '删除',
      success: ({ confirm }) => {
        if (
          confirm &&
          d.key === care.current().key &&
          this.run(() =>
            d.kind === 'visit' ? visits.save({ ...d, deleted: true }) : care.remove(d.id, d.stamp)
          )
        )
          this.closeSheet()
      }
    })
  },
  stopCareClock() {
    clearInterval(this._careInterval)
    this._careInterval = null
  },
  syncCareClock() {
    this.stopCareClock()
    const timer = this.data.careTimer
    if (!timer || this.data.sheet !== 'care') return
    const tick = () => this.setData({ careElapsed: clock((timer.end || Date.now()) - timer.start) })
    tick()
    if (!timer.end) this._careInterval = setInterval(tick, 1000)
  },
  toggleCarePanel(e) {
    const { panel } = e.currentTarget.dataset
    if (panel === 'fullPlan') return this.setData({ fullPlan: !this.data.fullPlan })
    if (panel === 'timerManual') return this.setData({ timerManual: e.currentTarget.dataset.manual })
    if (['careWhen', 'careMore', 'visitDetails'].includes(panel))
      this.setData({ [panel]: !this.data[panel] })
  },
  track(e) {
    const d = this.data.form
    if (d.key !== care.current().key || (d.day !== dateKey() && !this.data.careTimer))
      return media.toast('历史日期请手动补记')
    try {
      const timer = care.timer(d.kind, e.currentTarget.dataset.action)
      const seconds = timer && Math.max(1, Math.round(((timer.end || Date.now()) - timer.start) / 1000))
      const form = timer
        ? {
            ...d,
            time: timeKey(timer.start),
            day: dateKey(timer.start),
            timed: true,
            seconds,
            value: d.kind === 'movement' ? timer.count : seconds
          }
        : { ...d, day: dateKey(), time: timeKey(), timed: false, seconds: '', value: '' }
      this.setData({ form, careTimer: timer || null, formError: '', changed: !!form.text, careElapsed: '', careWhen: false })
      // A reset clears careTimer, but the home shortcut still needs to be removed.
      this._refreshOnClose = true
      this.syncCareClock()
    } catch (err) {
      media.toast(err.message)
    }
  },
  toggleLmp() {
    const form = this.data.form
    this.setData(dueDraft({ ...form, byLmp: !form.byLmp }))
  },
  stepCycle(e) {
    const form = this.data.form
    const step = Number(e.currentTarget.dataset.by)
    if (form.kind !== 'due' || !form.byLmp || Math.abs(step) !== 1) return
    const cycleDays = form.cycleDays + step
    if (cycleDays < care.cycle.min || cycleDays > care.cycle.max) return
    this.setData({ ...dueDraft({ ...form, cycleDays }), changed: true })
  },
  careField(e) {
    const key = e.currentTarget.dataset.field || e.detail.field
    const value = e.currentTarget.dataset.value ?? e.detail.value
    const form = this.data.form
    if (key === 'lmp' || key === 'due') {
      if (form.kind !== 'due' || form.byLmp !== (key === 'lmp')) return
      const draft = dueDraft({ ...form, [form.byLmp ? 'lmp' : 'manualDue']: validDay(value) ? value : '' })
      if (!draft.form.due && form.byLmp) {
        draft.form.lmp = ''
        draft.formError = '请选择今天或之前的末次月经第一天'
      }
      return this.setData({ ...draft, changed: true })
    }
    this.setData({ ['form.' + key]: value, changed: true, formError: '' })
    if (key === 'categoryName' && value === '个人提醒') this.setData({ 'form.assignee': care.current().actor })
  },
  careForm(e) {
    const { kind, id, day, edit, result, check } = e.currentTarget.dataset
    const c = care.current()
    const logDay = day || this.data.day
    if (kind === 'diaper') return this.openLog('pee', { changeKind: '小便' }, '', logDay)
    if (!c.pregnancy && ['breast', 'bottle', 'sleep', 'pump', 'temp', 'growth', 'vaccine'].includes(kind)) {
      if (kind === 'pump') return this.openLog('breast', { way: '吸奶器' }, '', logDay)
      if (kind === 'temp') return this.openLog('health', { sub: '量体温' }, '', logDay)
      if (kind !== 'vaccine') return this.openLog(kind, {}, '', logDay)
    }
    const row = id && (kind === 'task' ? collab.targetRows('task') : care.rows()).find((r) => r.id === id)
    if (kind === 'task' && row?.source) {
      const visit = visits.list().find((v) => v.visitId === row.source)
      if (visit) return this.careForm({ currentTarget: { dataset: { kind: visit.kind, id: visit.id } } })
      return media.toast('请切换到孕期档案查看原安排')
    }
    if (kind === 'visit' || kind === 'appointment') {
      const visitId = row?.kind === 'appointment' ? id.slice('appointment-'.length) : id
      this.setData({ prep: visitId ? care.rows('task').filter((r) => r.source === visitId) : [] })
      if (!c.owner) {
        if (!row) return media.toast('仅本人可创建预约')
        return this.showSheet('care', '陪诊准备', { careTimer: null, form: { ...row, visitId, key: c.key }, changed: false })
      }
    }
    if (kind === 'handoff') {
      const text = e.currentTarget.dataset.draft ? this.data.draftHandoff?.text : this.data.published?.text
      return this.showSheet('care', labels.handoff, {
        careTimer: null,
        form: { kind, day: logDay, key: c.key, text: text || '', stamp: this.data.published?.stamp },
        changed: false,
        formError: ''
      })
    }
    if (kind === 'task' && row && row.owner !== c.actor) return media.toast('请由创建人更改，家人可勾选完成')
    if (id && !row) return media.toast('记录已更新，请重新选择')
    const checkId = kind === 'visit' && (row ? row.checkId : check)
    const checkTitle = checkId && prenatal.title(checkId)
    if (checkTitle && !row && (!c.pregnancy || c.pregnancy.status === 'archived'))
      return media.toast('请选择当前孕期档案')
    const timing = kind === 'movement' || kind === 'contraction'
    const timer = timing && !id && logDay === dateKey() && c.prefs.timers?.[c.id + '/' + kind]
    const firstDue = kind === 'due' && this.data.onboarding && !edit
    const form = {
      visitId: id || '',
      share: !result && Boolean(c.prefs.share),
      assignee: 'all',
      categoryName: '家庭安排',
      text: row?.title || '',
      day: logDay,
      time: timeKey(),
      kind,
      unit: care.units[kind] || '',
      ...(kind === 'due' ? { byLmp: false, lmp: '', cycleDays: care.cycle.standard, manualDue: edit ? c.pregnancy.due : '' } : {}),
      ...(edit ? { correct: true, nickname: c.pregnancy.name, stamp: c.pregnancy.stamp } : {}),
      ...row,
      ...(checkTitle ? { checkId } : {}),
      ...(kind === 'visit' ? { archived: !!(result || row?.archived) } : {}),
      key: c.key
    }
    const title = kind === 'visit' ? checkTitle || '产检' : firstDue ? '宝宝的预产期' : labels[kind] || '记录'
    this.showSheet('care', title, {
      dailyForm: Boolean(c.pregnancy && dailyTypes.has(kind)),
      careWhen: false,
      careElapsed: '',
      careMore: !!row?.text,
      reviewable: Boolean(kind === 'visit' && row?.archived && (row.text?.trim() || row.photo)),
      visitDetails: Boolean(row?.questions || row?.remind || (!row?.archived && (row?.text || row?.photo))),
      timerManual: Boolean(timing && (id || logDay !== dateKey())),
      timing,
      careTimer: timer || null,
      changed: false,
      ...(kind === 'due' ? { ...dueDraft(form), cycleRange: care.cycle } : { form, formError: '', duePreview: null })
    })
    if (timer) {
      const seconds = Math.max(1, Math.round(((timer.end || Date.now()) - timer.start) / 1000))
      this.setData({
        form: {
          ...form,
          day: dateKey(timer.start),
          time: timeKey(timer.start),
          timed: true,
          seconds,
          value: kind === 'movement' ? timer.count : seconds
        }
      })
      this.syncCareClock()
    }
  },
  dismissForm() {
    if (!this.data.changed || this.data.sheet !== 'care') return this.closeSheet()
    wx.showModal({
      title: '放弃未保存的修改？',
      confirmText: '放弃',
      cancelText: '继续填写',
      success: ({ confirm }) => {
        if (confirm) this.closeSheet()
      }
    })
  },
  careSave() {
    const d = this.data.form
    try {
      if (d.key !== care.current().key) throw Error('档案已切换，请重新填写')
      if (d.timed && this.data.careTimer && !this.data.careTimer.end) throw Error('请先结束计时')
      if (d.kind === 'birth') {
        care.birth(d)
        this.closeSheet()
        this.refresh()
        getApp().globalData.day = d.day
        return this.goSection({ page: 'home', section: '宝宝', day: d.day })
      }
      let visitId
      if (d.kind === 'visit') visitId = visits.save(d)
      else if (d.kind === 'task') collab.task(d)
      else if (d.kind === 'vaccine') {
        if (!d.plan) return this.openLog('health', { sub: '打针疫苗' }, '', d.day)
        collab.task({ ...d, categoryName: '接种预约' })
      } else if (d.kind === 'due') {
        const due = activeDue(d)
        if (d.byLmp && !due) throw Error('请选择末次月经第一天')
        if (d.correct) care.correct(due, d.nickname, d.stamp)
        else care.create({ due, nickname: d.nickname })
      } else care.save(d)
      if (d.kind !== 'due') {
        const log = dailyTypes.has(d.kind) && this.data.pregnant && d.day <= dateKey()
        this.setData({ selectedDay: d.day, careFilter: '', ...(log ? { day: d.day } : {}) })
      }
      this.closeSheet()
      this.refresh()
      if (visitId && d.archived && d.followDay) {
        this.followUp({ currentTarget: { dataset: { id: visitId } } })
        this.setData({ 'form.day': d.followDay, 'form.share': false })
      }
      media.toast(d.remind ? '安排已保存，未开启通知' : '已保存')
    } catch (e) {
      this.setData({ formError: e.message })
    }
  }
}
module.exports = { feedSummary, view, methods, consume, labels }
