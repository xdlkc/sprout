const model = require('./wellness')
const care = require('./care')
const family = require('./family')
const store = require('./store')
const media = require('./media')
const agent = require('./agent')
const cloud = require('./cloud')
const recorder = require('./recorder')
const { preferences } = require('./agent-workbench')
const { dateKey, timeKey } = require('./date')
const { svgURI } = require('./icons')

const chartFields = { eaten: '摄入', burned: '消耗', minutes: '分钟', steps: '步数', water: '饮水' }
const running = svgURI(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" fill="none" stroke="#ad682e" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="25" cy="7" r="3"/><path d="M9 15l8-4 5 2 5 6h7M22 13l-6 10 8 4-1 9M15 24l-4 6H4"/></svg>'
)
const diary = {
  healthTab: '全部',
  healthTabs: ['全部', '饮食', '运动', '趋势'],
  chartFields: Object.keys(chartFields).map((key) => ({ key, title: chartFields[key] })),
  metric: 'eaten',
  span: 7,
  showFamily: false,
  personalWater: 0,
  wellRows: [],
  wellTrend: {},
  wellSummary: {}
}
const editor = {
  activities: model.activities.map((a) => a[0]),
  durations: [10, 20, 30, 45],
  mealNames: ['早餐', '午餐', '晚餐', '加餐'],
  fractions: [0.5, 1, 1.5, 2],
  running,
  well: {},
  portion: {},
  wellParts: [],
  wellQuery: '',
  wellStep: '',
  wellPhoto: '',
  wellVoice: '',
  wellSearch: {},
  wellInfo: '',
  wellPreview: {},
  wellBusy: ''
}
const data = { ...diary, ...editor }
const input = (e) => e.currentTarget.dataset
const display = (n) => (n == null ? '—' : String(n))
function view(b, day) {
  const c = care.current(),
    allowed = !c.pregnancy || c.owner
  const reset = this._wellKey !== c.key
  if (reset) {
    cancel.call(this)
    this._wellKey = c.key
  }
  if (!allowed) return { ...data, canWell: false }
  const rows = model.personal(c)
  const { entries, ...daily } = model.summary(b, day, rows)
  const tab = reset ? '全部' : this.data.healthTab
  const list = entries.filter(
    (r) =>
      tab === '全部' || (tab === '饮食' && r.category === 'food') || (tab === '运动' && r.category === 'sport')
  )
  const bodyRows = c.pregnancy ? care.rows('water') : []
  const trend = tab === '趋势' ? model.trends(b, day, rows, this.data.span, this.data.metric, bodyRows) : {}
  return {
    ...(reset ? data : {}),
    canWell: true,
    personalWater: model.personalWater(bodyRows, day),
    wellSummary: {
      ...daily,
      eaten: display(daily.eaten),
      burned: display(daily.burned),
      steps: display(daily.steps)
    },
    wellTrend: trend,
    wellRows: list.map((r) => model.display(r, b))
  }
}
function cancel() {
  this._wellOp = null
  this._wellRec?.cancel()
  this._wellRec = null
}
function hidden() {
  if (!this._wellRec) return
  this._wellRec.cancel()
  this._wellRec = null
  this.setData({ wellBusy: '' })
}
function closed() {
  cancel.call(this)
  if (this.data.well.key)
    this.setData({
      well: {},
      portion: {},
      wellBusy: '',
      wellVoice: '',
      wellSearch: {},
      wellPhoto: '',
      wellParts: [],
      wellPreview: {},
      wellInfo: '',
      wellQuery: '',
      wellStep: ''
    })
}
function live(page, op) {
  if (!op || page._wellOp !== op || page.data.sheet !== 'wellness') return false
  try {
    return op.key === care.current().key
  } catch (_) {
    return false
  }
}
function preview(d) {
  const wellParts = d.items.map((f, index) => ({
    index,
    name: f.name,
    quantity: model.amountText(f),
    energy: display(model.kcal(f)),
    origin: f.origin
  }))
  const totals = model.intake(d.items, d.total)
  let sport = {}
  try {
    sport = model.exercise(d)
  } catch (_) {}
  return {
    wellParts,
    wellReady: d.category === 'steps' ? model.present(d.steps)
      : d.category === 'sport' ? Boolean(d.name.trim() && Number(d.minutes) > 0)
        : Boolean(d.photo || d.items.length || d.legacy || model.present(d.total)),
    wellPreview: {
      energy: display(d.category === 'sport' ? sport.kcal : totals.kcal),
      missing: totals.missing,
      pace: sport.pace || '',
      hasPhotoItems: d.items.some((f) => model.present(f.initial)),
      manual: model.present(d.total)
    }
  }
}
function update(page, patch, extra = {}) {
  if (page._wellOp) page._wellOp.version++
  const well = { ...page.data.well, ...patch }
  page.setData({ well, changed: true, wellInfo: '', ...preview(well), ...extra })
}
function portionView(f, index) {
  const [unit, weight] = model.size(f.name)
  const base = f.initial || weight
  let energy = null
  try {
    energy = model.kcal(model.item(f))
  } catch (_) {}
  return {
    portion: f,
    portionIndex: index,
    portionBase: base,
    portionUnit: f.unit === 'ml' || base !== weight ? '份' : unit,
    portionEnergy: display(energy),
    wellStep: 'portion',
    portionDetails: !f.ref || model.present(f.fixed) || f.origin === '包装',
    wellInfo: ''
  }
}
function start(page, row) {
  cancel.call(page)
  const d = { ...model.blank(row.category, page.data.day), ...row }
  model.check(d)
  const op = { key: d.key, version: 0 }
  page._wellOp = op
  const title = d.category === 'steps' ? '当天步数' : d.category === 'sport' ? '记运动' : '记饮食'
  page.showSheet('wellness', title, {
    well: d,
    wellWhen: false,
    wellExtra: Boolean(d.text || (d.name && d.category === 'food') || d.kg),
    wellAssist: false,
    wellReviewed: false,
    wellStep: '',
    wellPhoto: d.photo && !d.photo.startsWith('cloud://') ? d.photo : '',
    wellInfo: '',
    wellBusy: '',
    wellVoice: '',
    changed: false,
    ...preview(d)
  })
}
function allowedAI(page, op) {
  if (!live(page, op) || !agent.journalTarget().enabled) throw Error('芽芽暂不可用，请手动记录')
  const c = model.check(page.data.well)
  if (c.pregnancy && c.prefs.personal !== true) throw Error('请先在偏好中允许芽芽使用本人资料')
  return c
}
async function original(d) {
  return d.photo.startsWith('cloud://') ? cloud.readOriginal(d.id, d.photo) : d.photo
}
function parseFood(f, mode) {
  const known = mode === 'food' && model.foods.has(f.name) && f.unit === '克'
  return model.item(
    model.food(f.name, mode === 'label' ? null : f.amount, {
      rate: known ? null : f.rate,
      unit: f.unit,
      origin: mode === 'label' ? '包装' : '芽芽估算',
      initial: mode === 'food' ? f.amount : null
    })
  )
}
function applySuggestion(page, mode, fields) {
  const patch = {}
  if (fields.time && /^([01]\d|2[0-3]):[0-5]\d$/.test(fields.time)) patch.time = fields.time
  if (mode === 'sport') {
    const { name, minutes, total } = fields
    if (!name || typeof name !== 'string') throw Error('请手动填写运动')
    Object.assign(patch, {
      name,
      minutes: minutes ?? '',
      total: model.present(page.data.well.total) ? page.data.well.total : (total ?? '')
    })
    model.exercise(patch)
  } else {
    if (!Array.isArray(fields.items) || !fields.items.length) throw Error('未识别食物，请手动添加')
    const added = fields.items.map((f) => parseFood(f, mode))
    if (mode === 'label') {
      const value = { ...added[0], amount: '' }
      page.setData({ ...portionView(value, -1), wellInfo: '核对每 100 克或毫升热量，填入实际吃下的量。' })
      return
    }
    // Keep manual additions; re-running recognition replaces prior suggestions only.
    const kept = page.data.well.items.filter((f) => f.origin !== '芽芽估算')
    const confirmed = new Set(kept.filter((f) => model.present(f.initial)).map((f) => f.name))
    patch.items = kept.concat(added.filter((f) => !confirmed.has(f.name)))
  }
  update(page, patch, { wellReviewed: true, wellAssist: false, wellInfo: '芽芽已整理，请核对后保存。' })
}
const methods = {
  wellTab(e) {
    this.setData({ healthTab: input(e).tab })
    this.refresh()
  },
  wellChart(e) {
    const { span, metric } = input(e)
    this.setData(span ? { span: Number(span) } : { metric })
    this.refresh()
  },
  wellJump(e) {
    this.setData({ healthTab: '全部' })
    this.selectDay(input(e).day)
  },
  wellFamily() {
    this.setData({ showFamily: !this.data.showFamily })
  },
  wellOpen(e) {
    const { category, key, camera, day = this.data.day } = input(e)
    try {
      if (key) {
        const row = model.ledger(store.target(), day, model.personal()).find((r) => (r.id || r.legacy) === key)
        if (!row) throw Error('记录已更新，请刷新')
        start(this, row)
      } else {
        const steps =
          category === 'steps' &&
          model
            .personal()
            .filter((r) => r.category === 'steps' && r.day === day)
            .sort((a, b) => b.updated - a.updated)[0]
        start(this, steps || { category, day })
        if (camera) return this.wellPickPhoto()
      }
    } catch (err) {
      media.toast(err.message)
    }
  },
  wellToggle(e) {
    const { panel } = input(e)
    if (panel === 'wellAssist') return this.setData({ wellAssist: !this.data.wellAssist, wellReviewed: false })
    if (['wellWhen', 'wellExtra', 'portionDetails'].includes(panel))
      this.setData({ [panel]: !this.data[panel] })
  },
  wellCopy() {
    const d = this.data.well
    start(this, {
      category: d.category,
      day: dateKey(),
      time: timeKey(),
      name: d.name,
      items: d.items,
      kg: d.kg,
      minutes: d.minutes,
      text: d.text,
      total: d.total
    })
    this.setData({ changed: true, wellInfo: '已复制到今天。确认后会新增一笔，不复制照片。' })
  },
  wellField(e) {
    const { field, value } = input(e)
    const patch = { [field]: value ?? e.detail.value }
    if (field === 'steps') patch.fromWechat = false
    update(this, patch)
  },
  wellFind() {
    this.setData({
      wellStep: 'search',
      wellQuery: '',
      wellInfo: '',
      wellSearch: model.search('', model.personal())
    })
  },
  wellSearchInput(e) {
    const wellQuery = e.detail.value
    this.setData({ wellQuery, wellSearch: model.search(wellQuery, model.personal()) })
  },
  wellMore() {
    this.setData({
      wellSearch: model.search(this.data.wellQuery, model.personal(), this.data.wellSearch.results.length + 40)
    })
  },
  wellPortion(e) {
    const { index, find, custom } = input(e)
    let f,
      at = -1
    if (custom) f = model.food(this.data.wellQuery.trim())
    else if (find) {
      const { name, prior } = this.data.wellSearch.results[index]
      f = prior
        ? { ...prior, origin: '', initial: '' }
        : model.food(name, model.foods.has(name) ? model.size(name)[1] : '')
    } else {
      at = Number(index)
      f = { ...this.data.well.items[at] }
    }
    this.setData(portionView(f, at))
  },
  wellPortionField(e) {
    const { field, value, ratio } = input(e),
      index = this.data.portionIndex
    const f = { ...this.data.portion }
    if (field === 'unit' && f.unit === value) return
    if (ratio) f.amount = model.rounded(this.data.portionBase * Number(ratio))
    else f[field] = value ?? e.detail.value
    if ((field === 'name' && !['包装', '手填'].includes(f.origin)) || field === 'unit') {
      const fresh = model.food(f.name, f.amount, { unit: f.unit })
      f.rate = fresh.rate
      f.ref = fresh.ref
      f.initial = ''
      f.origin = ''
    }
    if (field === 'rate') {
      f.ref = ''
      f.origin = '手填'
    }
    if (field !== 'fixed' && field !== 'name') f.fixed = ''
    this.setData({ ...portionView(f, index), portionDetails: this.data.portionDetails || !f.ref })
  },
  wellApply(e) {
    const items = this.data.well.items.slice(),
      i = this.data.portionIndex
    try {
      if (input(e).remove) items.splice(i, 1)
      else {
        const f = model.item(this.data.portion)
        f.origin = f.origin === '芽芽估算' ? '已核对' : f.origin
        if (i < 0) items.push(f)
        else items[i] = f
      }
      update(this, { items }, { wellStep: '', portion: {} })
    } catch (err) {
      this.setData({ wellInfo: err.message })
    }
  },
  wellBack() {
    if (this.data.wellStep === 'portion' && this.data.portionIndex < 0 && this.data.portion.origin !== '包装')
      return this.wellFind()
    this.setData({ wellStep: '', wellInfo: '' })
  },
  wellFraction(e) {
    const ratio = Number(input(e).ratio)
    const items = this.data.well.items.map((f) =>
      !model.present(f.initial) ? f : { ...f, amount: model.rounded(f.initial * ratio), fixed: '' }
    )
    update(this, { items })
  },
  async wellPickPhoto() {
    const op = this._wellOp
    try {
      const [photo] = await agent.choosePhotos(1)
      if (live(this, op) && photo) update(this, { photo }, { wellPhoto: photo, wellReviewed: false })
    } catch (err) {
      if (live(this, op)) media.photoError(err)
    }
  },
  wellClearPhoto() {
    update(this, { photo: '' }, { wellPhoto: '', wellReviewed: false })
  },
  async wellLook() {
    const op = this._wellOp
    try {
      const url = await original(this.data.well)
      if (live(this, op)) wx.previewImage({ current: url, urls: [url] })
    } catch (_) {
      if (live(this, op)) media.toast('原图暂时无法打开，请同步后重试')
    }
  },
  wellSpeak() {
    if (this._wellRec) return this._wellRec.stop()
    const op = this._wellOp
    const error = () => {
      if (live(this, op)) {
        this._wellRec = null
        this.setData({ wellBusy: '', wellInfo: '未能录音，可检查麦克风权限或直接打字。' })
      }
    }
    try {
      allowedAI(this, op)
      this._wellRec = recorder.start({
        duration: 30000,
        onError: error,
        onStop: async (path) => {
          if (!live(this, op)) return
          this._wellRec = null
          this.setData({ wellBusy: '转写中' })
          try {
            allowedAI(this, op)
            const text = await agent.transcribeAudio(path)
            if (!text) throw Error('没听清，请再说一次')
            if (live(this, op))
              this.setData({ wellBusy: '', wellVoice: text, changed: true, wellInfo: '核对文字后，点芽芽整理。' })
          } catch (err) {
            if (live(this, op)) this.setData({ wellBusy: '', wellInfo: err.message })
          }
        }
      })
      this.setData({ wellBusy: '录音中', wellInfo: '' })
    } catch (err) {
      this.setData({ wellInfo: err.message })
    }
  },
  wellText(e) {
    if (this._wellOp) this._wellOp.version++
    this.setData({ wellVoice: e.detail.value, changed: true, wellInfo: '' })
  },
  async wellRecognize(e) {
    if (this.data.wellBusy) return
    const op = this._wellOp,
      d = this.data.well,
      text = this.data.wellVoice.trim()
    const mode = input(e).mode || d.category
    try {
      if (!d.photo && !text) throw Error('先选照片，或描述这次饮食或运动')
      if (mode === 'label' && !d.photo) throw Error('请先添加包装营养成分表照片')
      const c = allowedAI(this, op),
        version = op.version
      this.setData({ wellBusy: '芽芽正在整理', wellInfo: '' })
      const images = d.photo ? await agent.imagePayload([await original(d)]) : []
      if (!live(this, op) || allowedAI(this, op).key !== c.key) return
      const { currentModel } = preferences()
      const reply = await agent.chat({
        activeBabyId: c.id,
        day: d.day,
        message: text || '整理这张照片',
        images,
        thinkingEffort: 'off',
        provider: currentModel.provider,
        model: currentModel.model,
        babyContext: {
          familyCode: family.code(),
          careScope: { stage: c.stage, scope: 'wellness', personal: !!c.pregnancy, history: false, wellness: mode }
        }
      })
      if (!live(this, op)) return
      allowedAI(this, op)
      const card = reply.proposedActions?.[0]
      if (!card || card.type !== mode || card.babyId !== c.id)
        throw Error(reply.message?.slice(0, 140) || '请手动填写')
      if (version !== op.version || this.data.wellStep) throw Error('草稿已更新，未覆盖你的修改')
      applySuggestion(this, mode, card.fields)
    } catch (err) {
      if (live(this, op)) this.setData({ wellInfo: err.message || '识别失败，请手动填写' })
    } finally {
      if (live(this, op)) this.setData({ wellBusy: '' })
    }
  },
  async wellWeRun() {
    if (this.data.wellBusy) return
    const op = this._wellOp,
      identity = family.wechatSubject()
    try {
      if (!wx.getWeRunData || !wx.login || !identity) throw Error('请在已连接家庭的微信小程序里读取，或手填步数')
      const day = this.data.well.day
      this.setData({ wellBusy: '读取中', wellInfo: '' })
      const { code } = await media.call((opts) => wx.login(opts))
      if (!live(this, op)) return
      const { encryptedData, iv } = await media.permission((opts) => wx.getWeRunData(opts))
      if (!live(this, op) || identity !== family.wechatSubject()) return
      const result = await cloud.call(
        'readWeRun',
        { familyCode: family.code(), provider_code: code, day, encryptedData, iv },
        identity
      )
      if (!live(this, op) || identity !== family.wechatSubject()) return
      if (!Number.isInteger(result.steps) || result.steps < 0 || result.steps > 999999)
        throw Error('没有这一天的步数')
      update(this, { steps: result.steps, fromWechat: true }, { wellInfo: '已读取当天步数，核对后保存。' })
    } catch (err) {
      if (live(this, op)) this.setData({ wellInfo: err.message || '微信运动未授权或不可用，可以手填。' })
    } finally {
      if (live(this, op)) this.setData({ wellBusy: '' })
    }
  },
  wellSave() {
    if (this.data.wellBusy || this.data.sheet !== 'wellness' || this.data.wellStep) return
    const d = this.data.well
    try {
      if (this.data.birth && d.day < this.data.birth) throw Error('请选择当前档案开始之后的日期')
      model.save(d)
      this.closeSheet()
      const tab = this.data.healthTab
      const relevant = d.category === 'food' ? '饮食' : '运动'
      this.setData({
        ...(tab ? { healthTab: tab === relevant ? tab : '全部' } : {}),
        selectedDay: d.day,
        careFilter: ''
      })
      this.selectDay(d.day)
      media.toast('已保存 · 仅本人可见')
    } catch (err) {
      this.setData({ wellInfo: err.message })
    }
  },
  wellDelete() {
    const op = this._wellOp,
      d = this.data.well
    wx.showModal({
      title: d.legacy ? '移除个人补充，保留家庭餐单？' : '删除这笔记录？',
      confirmText: '删除',
      success: ({ confirm }) => {
        if (confirm && live(this, op) && this.run(() => model.remove(d), '已删除')) this.closeSheet()
      }
    })
  },
  dismissWell() {
    if (this.data.sheet !== 'wellness') return this.dismissForm()
    if (this.data.wellStep) return this.wellBack()
    if (!this.data.changed && !this.data.wellBusy) return this.closeSheet()
    const op = this._wellOp
    wx.showModal({
      title: '放弃未保存的内容？',
      confirmText: '放弃',
      cancelText: '继续填写',
      success: ({ confirm }) => {
        if (confirm && live(this, op)) this.closeSheet()
      }
    })
  }
}
module.exports = { data, editor, view, methods, closed, hidden }
