const { create } = require('../../utils/page')
const store = require('../../utils/store')
const inv = require('../../utils/inventory')
const { latestMeasure } = require('../../utils/records')
const { dateKey, round, clamp } = require('../../utils/date')
const { art } = require('../../utils/icons')
const cloud = require('../../utils/cloud')
const media = require('../../utils/media')
const { canonical } = require('../../utils/jd-html')

function applySpec(d, cat, consumed, size, unit) {
  const previous = inv.specs[d.cat]
  const defaults = inv.specs[cat]
  if (cat !== d.cat && size == null && !d.id && Number(d.size) === previous.size && d.unit === previous.unit) {
    size = defaults.size
    unit = defaults.unit
  }
  if (cat !== d.cat && (d.id || cat === '奶粉') && !unit) unit = defaults.unit
  d.cat = cat
  if (unit) d.unit = unit
  if (size != null) {
    d.size = size
    d.remaining = Math.max(0, round(d.qty * size - consumed, 2))
  }
}
function fillDraft(current, parsed, consumed, original = current) {
  const d = { ...current }
  for (const key of ['name', 'brand', 'diaperSize', 'price']) {
    if (parsed[key] !== undefined && parsed[key] !== '' && d[key] === original[key]) d[key] = parsed[key]
  }
  if (d.cat === original.cat) {
    if (d.size === original.size && d.unit === original.unit) {
      applySpec(d, parsed.cat || d.cat, consumed, parsed.size, parsed.unit)
    } else if (parsed.cat) d.cat = parsed.cat
  }
  return d
}
Page(
  create(3, {
    data: {
      categories: ['全部', ...inv.categories],
      itemCats: inv.categories,
      category: '全部',
      query: '',
      itemDraft: {},
      presets: inv.presets.map((p) => p.brand + ' ' + (p.diaperSize || p.size + p.unit)),
      diapers: inv.diapers,
      units: ['g', 'ml', '片', '粒', '个', '次'],
      importText: '',
      resolvingJd: false,
      moreFields: false
    },
    view(b) {
      const q = this.data.query.trim().toLowerCase(),
        cat = this.data.category
      const weight = latestMeasure(b, 'weight', Date.now())
      const items = b.items
        .filter(
          (i) =>
            !i.deleted &&
            (cat === '全部' || i.cat === cat) &&
            [i.name, i.cat, i.brand, i.note].join(' ').toLowerCase().includes(q)
        )
        .map((i) => {
          const v = inv.describe(i, weight && weight.weight)
          return { ...v, art: art(v.visual) }
        })
      return { items, latestWeight: weight ? weight.weight : null }
    },
    search(e) {
      this.setData({ query: e.detail.value })
      this.refresh()
    },
    categoryTap(e) {
      this.setData({ category: e.currentTarget.dataset.value })
      this.refresh()
    },
    itemEdit(e) {
      const id = e.currentTarget.dataset.id
      const i = id ? store.baby().items.find((v) => v.id === id) : null
      const d = i ? { ...i } : inv.blank()
      this._consumed = round(d.size * d.qty - d.remaining, 2)
      this._itemSession = {}
      this._importJob = null
      this.showSheet('item', id ? '编辑物品' : '登记物品', {
        itemDraft: d, importText: '', resolvingJd: false,
        moreFields: Boolean(i && (i.temp || i.url || i.price === 0 || i.price || i.note))
      })
    },
    newFromLogger(pending) {
      this._returnLog = pending
      this.itemEdit({ currentTarget: { dataset: {} } })
    },
    backToLogger(id) {
      const back = this._returnLog
      this._returnLog = null
      if (!back) return
      const global = getApp().globalData
      global.day = back.day
      global.pending = {
        page: back.source,
        kind: 'log',
        type: 'bottle',
        id: back.id,
        values: { ...back.values, milk: '配方奶', ...(id ? { itemId: id } : {}) }
      }
      if (back.source === 'inventory') this.onShow()
      else wx.switchTab({ url: '/pages/' + back.source + '/index' })
    },
    closed() {
      this._itemSession = null
      this._importJob = null
      if (this._returnLog) this.backToLogger()
    },
    preset(e) {
      this._importJob = null
      const p = inv.presets[Number(e.currentTarget.dataset.index)]
      const previous = this.data.itemDraft
      const d = { ...inv.blank(), ...p, id: previous.id || '', remaining: p.size }
      if (previous.id) {
        d.qty = previous.qty
        d.url = previous.url
        d.openDate = previous.openDate
        d.opened = previous.opened
        d.remaining = Math.max(0, round(d.qty * d.size - this._consumed, 2))
      } else this._consumed = 0
      this.setData({ itemDraft: d, resolvingJd: false })
    },
    changeField(key, value) {
      const d = { ...this.data.itemDraft }
      if (key === 'cat') applySpec(d, value, this._consumed)
      else d[key] = value
      if (key === 'url') {
        this._importJob = null
        Object.assign(d, inv.purchase({ url: value }))
        this.setData({ resolvingJd: false })
      }
      if (key === 'size' || key === 'qty')
        d.remaining = Math.max(0, round((Number(d.size) || 0) * (Number(d.qty) || 0) - this._consumed, 2))
      if (key === 'remaining') this._consumed = Math.max(0, round(d.size * d.qty - Number(value), 2))
      if (key === 'opened' && value && !d.openDate) d.openDate = dateKey()
      this.setData({ itemDraft: d })
    },
    itemField(e) {
      this.changeField(e.detail.field || e.currentTarget.dataset.field, e.detail.value)
    },
    unitPick(e) {
      this.changeField('unit', this.data.units[Number(e.detail.value)])
    },
    qtyStep(e) {
      this.changeField(
        'qty',
        clamp((Number(this.data.itemDraft.qty) || 1) + Number(e.currentTarget.dataset.by), 1, 9999)
      )
    },
    importInput(e) {
      if (e.detail.value !== this.data.importText) {
        this._importJob = null
        this.setData({ importText: e.detail.value, resolvingJd: false })
      }
    },
    toggleMoreFields() {
      this.setData({ moreFields: !this.data.moreFields })
    },
    parseText(raw) {
      const text = String(raw || '')
      if (this._importJob?.text === text) return this._importJob.promise
      const job = { text }
      this._importJob = job
      job.promise = this.fillImport(job).finally(() => {
        if (this._importJob === job) {
          this._importJob = null
          if (this.data.resolvingJd) this.setData({ resolvingJd: false })
        }
      })
      return job.promise
    },
    async fillImport(job) {
      const parsed = inv.parseProduct(job.text)
      const resolve = !parsed.name && parsed.platform === '京东' && /^https?:\/\//i.test(parsed.url)
      this.setData({ importText: job.text, resolvingJd: resolve })
      if (!parsed.url) return media.toast('没有识别到商品链接或口令')
      const initial = fillDraft(this.data.itemDraft, parsed, this._consumed)
      Object.assign(initial, { url: parsed.url, jdSku: parsed.jdSku, platform: parsed.platform })
      this.setData({ itemDraft: initial })
      let nextDraft = initial
      if (resolve) {
        const result = await cloud.resolveJdProduct(parsed.url)
        if (this.data.sheet !== 'item' || this._importJob !== job) return
        const sku = result.sku || parsed.jdSku
        const url = canonical(sku) || parsed.url
        const enriched = result.title ? inv.parseProduct('【京东】' + url + ' 「' + result.title + '」') : {}
        nextDraft = { ...fillDraft(this.data.itemDraft, enriched, this._consumed, initial), url, jdSku: sku }
        this.setData({ itemDraft: nextDraft })
      }
      if (nextDraft.name || nextDraft.brand) media.toast('已填入商品信息')
      else if (nextDraft.jdSku) media.toast('已识别京东 SKU ' + nextDraft.jdSku + '，请补充品牌名称')
      else media.toast('已填入链接，请补充品牌名称')
      return nextDraft
    },
    jdExample() { return this.parseText(inv.jdExample) },
    paste(e) {
      if (e?.type === 'confirm') this.importInput(e)
      return this.data.importText.trim() ? this.parseText(this.data.importText) : this.clipboardPaste()
    },
    async clipboardPaste() {
      const session = this._itemSession, text = this.data.importText
      try {
        await media.permission()
        const result = await media.call((opts) => wx.getClipboardData(opts))
        if (this.data.sheet === 'item' && session === this._itemSession && text === this.data.importText)
          return this.parseText(result.data)
      } catch (_) { media.toast('请将商品链接或口令粘贴到输入框') }
    },
    async saveItem() {
      let d = this.data.itemDraft
      if (!d.name && !d.brand && this.data.importText.trim()) {
        const session = this._itemSession
        const filled = await this.paste()
        if (!filled || this.data.sheet !== 'item' || session !== this._itemSession) return
        d = this.data.itemDraft
        if (!d.name && !d.brand) return
      }
      if (this._returnLog && d.cat !== '奶粉') return media.toast('请选择奶粉品类')
      let id
      if (
        !this.run(() => {
          id = store.saveItem(d)
        }, '物品已保存')
      )
        return
      const back = this._returnLog
      this._returnLog = null
      this.closeSheet()
      if (back) {
        this._returnLog = back
        this.backToLogger(id)
      }
    },
    action(e) {
      const { id, action } = e.currentTarget.dataset
      const i = store.baby().items.find((v) => v.id === id)
      if (!i) return
      if (action === 'buy') {
        const selectedItem = { ...i, ...inv.purchase(i) }
        this.showSheet('buy', '购买链接', { selectedItem })
        if (selectedItem.platform !== '京东' && i.url) media.copy(i.url, '购买链接或口令已复制')
      } else if (action === 'delete')
        this.showSheet('deleteItem', '删除这件物品？', { selectedItem: { ...i } })
      else if (action === 'restock')
        this.showSheet('restock', '补货', { selectedItem: { ...i }, restockQty: 1 })
      else if (action === 'open' && i.openDate) this.itemEdit(e)
      else this.run(() => store.itemAction(id, action), action === 'use' ? '已扣减库存' : '已登记开封')
    },
    restockChange(e) {
      this.setData({ restockQty: e.detail.value })
    },
    restockSave() {
      if (
        this.run(
          () => store.itemAction(this.data.selectedItem.id, 'restock', this.data.restockQty),
          '已补货'
        )
      )
        this.closeSheet()
    },
    deleteItem() {
      if (this.run(() => store.itemAction(this.data.selectedItem.id, 'delete'), '物品已删除'))
        this.closeSheet()
    },
    openJd() {
      const i = this.data.selectedItem
      const fallback = () => media.copy(i.url, '未打开京东，链接已复制')
      if (!wx.navigateToMiniProgram) return fallback()
      try {
        wx.navigateToMiniProgram({ appId: 'wx91d27dbf599dff74',
          path: i.jdSku ? 'pages/item/detail/detail?sku=' + i.jdSku : 'pages/index/index', fail: fallback })
      } catch (_) { fallback() }
    },
    copyLink() {
      if (this.data.selectedItem.url) media.copy(this.data.selectedItem.url, '已复制')
    }
  })
)
