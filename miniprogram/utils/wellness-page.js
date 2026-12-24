const model = require('./wellness')
const library = require('./food-book')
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
const emptyBook = {
  wellGroup: '常用', bookEntry: {}, bookDirty: false, bookShortcuts: [], portionArt: {}, bookTop: 0,
  wellSearch: {}, wellQuery: '', portionBrowse: false
}
const editor = {
  foodImageErrors: {},
  ...emptyBook,
  bookGroups: library.groups,
  activities: model.activities.map((a) => a[0]),
  durations: [10, 20, 30, 45],
  mealNames: ['早餐', '午餐', '晚餐', '加餐'],
  fractions: [0.5, 1, 1.5, 2],
  running,
  well: {},
  portion: {},
  wellParts: [],
  wellStep: '',
  wellPhoto: '',
  wellVoice: '',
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
    wellRows: list.map((r) => {
      const row = model.display(r, b)
      if (!row.photo && r.category === 'food') row.picture = library.picture(r.items?.[0]?.name)
      return row
    })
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
      ...emptyBook,
      wellPhoto: '',
      wellParts: [],
      wellPreview: {},
      wellInfo: '',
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
function loadBook(page, d, personal) {
  const book = library.index(model.personal(), personal || library.read(d))
  page._wellOp.book = book
  return library.search(book, '', '常用', 4).results
}
function selection(search, parts) {
  return { ...search, results: search.results.map((item) => {
    // Older meals can have repeated names. Edit and remove the first matching serving.
    const f = parts.find((part) => part.name === item.name)
    return { ...item, selected: f ? { quantity: f.quantity, energy: f.energy } : null }
  }) }
}
function browse(page, group = '常用', query = '', start = 0, offset = 0) {
  const op = page._wellOp
  if (!live(page, op)) return
  // scroll-top must change even when the list was scrolled by hand.
  if (!offset && op.scroll) page.setData({ bookTop: op.scroll })
  op.scroll = offset
  const wellSearch = selection(library.search(op.book, query, group, 24, start), page.data.wellParts)
  page.setData({
    wellStep: 'search', sheetTitle: '选择食物', wellGroup: group, wellQuery: query, wellSearch,
    bookGroupId: 'book-group-' + library.groups.indexOf(group),
    wellInfo: '', bookTop: offset, bookEntry: {}, bookDirty: false
  })
}
function backToMeal(page) {
  page.setData({ sheetTitle: '记饮食', wellStep: '', wellInfo: '', portion: {}, bookEntry: {}, bookDirty: false })
}
function preview(d, book) {
  const wellParts = d.items.map((f, index) => ({
    index,
    name: f.name,
    art: library.picture(f.name, book?.mine.get(f.name)?.photo),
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
  const next = preview(well, page._wellOp?.book)
  if (page.data.wellStep === 'search') next.wellSearch = selection(page.data.wellSearch, next.wellParts)
  page.setData({ well, changed: true, wellInfo: '', ...next, ...extra })
}
function portionView(f, index, own) {
  const [unit, weight] = model.size(f.name)
  const base = f.initial || (own?.unit === f.unit && own.amount) || weight
  let energy = null
  try {
    energy = model.kcal(model.item(f))
  } catch (_) {}
  return {
    sheetTitle: '调整份量',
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
  let bookShortcuts = [], error = ''
  if (d.category === 'food') {
    try {
      bookShortcuts = loadBook(page, d)
    } catch (_) {
      bookShortcuts = loadBook(page, d, [])
      error = '我的食物暂时无法读取，仍可使用内置食物库。'
    }
  }
  page.showSheet('wellness', title, {
    ...emptyBook,
    bookShortcuts,
    well: d,
    wellWhen: false,
    wellExtra: Boolean(d.text || (d.name && d.category === 'food') || d.kg),
    wellAssist: false,
    wellReviewed: false,
    wellStep: '',
    wellPhoto: d.photo && !d.photo.startsWith('cloud://') ? d.photo : '',
    wellInfo: error,
    wellBusy: '',
    wellVoice: '',
    changed: false,
    ...preview(d, op.book)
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
      page._wellOp.fromList = false
      page.setData({ ...portionView(value, -1), portionBrowse: false, portionArt: library.picture(value.name), wellInfo: '核对每 100 克或毫升热量，填入实际吃下的量。' })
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
  foodImageError(e) {
    // Cache only packaged paths, never a caregiver's photo. One error covers all
    // visible crops of that sheet. The inline fallback has no error handler.
    const { src } = input(e)
    if (!src?.startsWith('/assets/food/') || this.data.foodImageErrors[src]) return
    this.setData({ foodImageErrors: { ...this.data.foodImageErrors, [src]: library.sheetFallback(src) } })
  },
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
  wellFind(e) {
    if (this.data.wellBusy || !this._wellOp?.book) return
    const { wellQuery, wellSearch, wellGroup } = this.data
    if (e?.currentTarget.dataset.resume && wellSearch.results)
      return browse(this, wellGroup, wellQuery, wellSearch.start, this._wellOp.scroll)
    browse(this, e?.currentTarget.dataset.group || '常用')
  },
  wellSearchInput(e) {
    browse(this, this.data.wellGroup, e.detail.value || '')
  },
  wellScroll(e) {
    if (this._wellOp) this._wellOp.scroll = e.detail.scrollTop
  },
  wellMore(e) {
    const { wellGroup, wellQuery, wellSearch } = this.data
    browse(this, wellGroup, wellQuery, Math.max(0, wellSearch.start + Number(input(e).delta)))
  },
  wellPickFood(e) {
    const op = this._wellOp
    if (!live(this, op) || this.data.wellBusy) return
    const { name } = input(e)
    const items = this.data.well.items.slice()
    const selected = items.findIndex((f) => f.name === name)
    try {
      if (selected >= 0) items.splice(selected, 1)
      else {
        if (items.length >= 50) throw Error('每笔最多 50 项食物')
        const f = library.entry(op.book, name)
        if (!model.present(f.amount) && !model.present(f.fixed)) return this.wellPortion(e)
        items.push(model.item(f))
      }
      update(this, { items })
      media.tactile()
    } catch (err) {
      this.setData({ wellInfo: err.message })
    }
  },
  wellPortion(e) {
    const op = this._wellOp
    if (!live(this, op) || this.data.wellBusy) return
    const { index, find, custom, name } = input(e)
    let f, at = -1
    op.fromList = this.data.wellStep === 'search'
    if (custom) f = model.food(this.data.wellQuery.trim())
    else if (find || name) {
      const target = name || this.data.wellSearch.results[index].name
      at = this.data.well.items.findIndex((row) => row.name === target)
      f = at < 0 ? library.entry(op.book, target) : { ...this.data.well.items[at] }
    } else {
      at = Number(index)
      f = { ...this.data.well.items[at] }
    }
    const own = op.book.mine.get(f.name)
    this.setData({
      ...portionView(f, at, own),
      portionBrowse: op.fromList, portionArt: library.picture(f.name, own?.photo)
    })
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
    this.setData({
      ...portionView(f, index, this._wellOp.book.mine.get(f.name)),
      ...(field === 'name' ? { portionArt: library.picture(f.name) } : {}),
      portionDetails: this.data.portionDetails || !f.ref
    })
  },
  wellApply(e) {
    const items = this.data.well.items.slice(),
      i = this.data.portionIndex
    try {
      if (input(e).remove) items.splice(i, 1)
      else {
        const f = model.item(this.data.portion)
        f.origin = f.origin === '芽芽估算' ? '已核对' : f.origin
        if (i < 0 && items.length >= 50) throw Error('每笔最多 50 项食物')
        if (i < 0) items.push(f)
        else items[i] = f
      }
      if (input(e).more && this._wellOp.fromList) {
        update(this, { items }, { portion: {} })
        this.wellBack()
      } else update(this, { items }, { sheetTitle: '记饮食', wellStep: '', portion: {} })
    } catch (err) {
      this.setData({ wellInfo: err.message })
    }
  },
  wellNewFood(e) {
    const op = this._wellOp
    if (!live(this, op) || this.data.wellBusy) return
    const { name } = input(e)
    const current = op.book.mine.get(name)
    op.fromList = this.data.wellStep === 'search'
    const value = op.fromList ? this.data.wellQuery.trim() : ''
    this.setData({
      bookEntry: current || { name: value, unit: '克', amount: '', rate: '', photo: '' },
      wellStep: 'book', bookDirty: false, wellInfo: '', sheetTitle: current ? '编辑我的食物' : '新建食物'
    })
  },
  wellBookField(e) {
    const { field, value } = input(e)
    const f = { ...this.data.bookEntry, [field]: value ?? e.detail.value }
    if (field === 'unit' && f.unit !== this.data.bookEntry.unit) f.rate = ''
    this.setData({ bookEntry: f, bookDirty: true, wellInfo: '' })
  },
  async wellBookPhoto(e) {
    const op = this._wellOp, entry = this.data.bookEntry
    try {
      const photo = input(e).remove ? '' : await media.choosePhoto()
      if (live(this, op) && entry === this.data.bookEntry && this.data.wellStep === 'book' && photo != null)
        this.setData({ bookEntry: { ...entry, photo }, bookDirty: true })
    } catch (err) {
      if (live(this, op)) media.photoError(err)
    }
  },
  wellBookSave(e) {
    const op = this._wellOp
    if (!live(this, op) || this.data.wellStep !== 'book') return
    const { add, remove } = input(e)
    const { well, bookEntry } = this.data
    const commit = () => {
      if (!live(this, op) || this.data.bookEntry !== bookEntry) return
      try {
        if (add && well.items.length >= 50) throw Error('每笔最多 50 项食物')
        const rows = library.change(well, bookEntry, !!remove)
        const bookShortcuts = loadBook(this, well, rows)
        if (add) {
          const items = well.items.concat(library.entry(op.book, rows[0].name))
          update(this, { items }, { bookShortcuts })
          backToMeal(this)
        } else {
          this.setData({ bookShortcuts, ...preview(well, op.book) })
          browse(this, '我的食物')
        }
        media.toast(remove ? '已从我的食物移除' : add ? '已存入食物库并加入这餐' : '已存入我的食物')
      } catch (err) {
        this.setData({ wellInfo: err.message })
      }
    }
    if (!remove) return commit()
    wx.showModal({
      title: '从我的食物移除？', content: '已记录的饮食和当前这餐都会保留。', confirmText: '移除',
      success: ({ confirm }) => { if (confirm) commit() }
    })
  },
  wellBack() {
    const op = this._wellOp
    const { wellStep, wellGroup, wellQuery, wellSearch, bookDirty } = this.data
    const back = () => {
      if (!live(this, op)) return
      if (wellStep !== 'search' && op.fromList)
        return browse(this, wellGroup, wellQuery, wellSearch.start, op.scroll)
      backToMeal(this)
    }
    if (wellStep !== 'book' || !bookDirty) return back()
    wx.showModal({
      title: '放弃未保存的食物？', confirmText: '放弃', cancelText: '继续编辑',
      success: ({ confirm }) => { if (confirm) back() }
    })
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
