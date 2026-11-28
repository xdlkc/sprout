const { create } = require('../../utils/page')
const store = require('../../utils/store')
const inv = require('../../utils/inventory')
const { latest } = require('../../utils/records')
const { dateKey, round, clamp } = require('../../utils/date')
const { art } = require('../../utils/icons')
const cloud = require('../../utils/cloud')
const media = require('../../utils/media')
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
      importText: ''
    },
    view(b) {
      const q = this.data.query.trim().toLowerCase(),
        cat = this.data.category
      const weight = latest(b, 'growth', Date.now())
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
      this._pasteRequest = {}
      this.showSheet('item', id ? '编辑物品' : '登记物品', { itemDraft: d, importText: '' })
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
      if (this._returnLog) this.backToLogger()
    },
    preset(e) {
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
      this.setData({ itemDraft: d })
    },
    changeField(key, value) {
      const d = { ...this.data.itemDraft, [key]: value }
      if (key === 'url') Object.assign(d, { platform: '', jdSku: '' }, inv.purchase({ url: value }))
      if (key === 'cat') {
        d.unit = { 奶粉: 'g', 纸尿裤: '片', 洗护医药: 'ml', 喂养器具: '个' }[value]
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
      this.setData({ importText: e.detail.value })
    },
    async parseText(raw) {
      const parsed = inv.parseProduct(raw)
      this.setData({ importText: raw })
      if (!parsed.url) return media.toast('没有识别到商品链接或口令')
      const d = { ...this.data.itemDraft, url: parsed.url, jdSku: parsed.jdSku, platform: parsed.platform }
      for (const key of ['name', 'brand', 'cat', 'size', 'unit', 'diaperSize', 'price']) {
        if (parsed[key] !== undefined && parsed[key] !== '') d[key] = parsed[key]
      }
      if (parsed.cat && !parsed.unit) d.unit = { 奶粉: 'g', 纸尿裤: '片', 洗护医药: 'ml', 喂养器具: '个' }[parsed.cat]
      if (parsed.size) d.remaining = Math.max(0, round(d.size * d.qty - this._consumed, 2))
      this.setData({ itemDraft: d })
      if (!parsed.name && /^https?:\/\/(?:3\.cn|u\.jd\.com)\//i.test(parsed.url)) {
        const token = this._pasteRequest, result = await cloud.resolveJdProduct(parsed.url)
        if (this.data.sheet !== 'item' || token !== this._pasteRequest || this.data.importText !== raw || this.data.itemDraft.url !== parsed.url) return
        if (result.sku || result.title) {
          const enriched = inv.parseProduct('【京东】' + (result.url || parsed.url) + (result.title ? ' 「' + result.title + '」' : ''))
          const current = { ...this.data.itemDraft }
          for (const [key, value] of Object.entries(enriched))
            if (value !== '' && current[key] === d[key]) current[key] = value
          if (result.sku) current.jdSku = result.sku
          if (current.remaining === d.remaining && current.size !== d.size) current.remaining = Math.max(0, round(current.size * current.qty - this._consumed, 2))
          this.setData({ itemDraft: current })
        }
      }
      media.toast('已填入商品信息')
    },
    jdExample() { return this.parseText(inv.jdExample) },
    paste() {
      return this.data.importText.trim() ? this.parseText(this.data.importText) : this.readClipboard()
    },
    async readClipboard() {
      const token = this._pasteRequest
      try {
        await media.permission()
        const result = await media.call((opts) => wx.getClipboardData(opts))
        if (this.data.sheet === 'item' && token === this._pasteRequest) return this.parseText(result.data)
      } catch (_) { media.toast('请将商品链接或口令粘贴到输入框') }
    },
    saveItem() {
      const d = this.data.itemDraft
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
