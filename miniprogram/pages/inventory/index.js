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
  const previous = inv.specs[d.cat] || inv.specs.奶粉
  const defaults = inv.specs[cat] || inv.specs.奶粉
  const untouched = !d.id && size == null && Number(d.size) === previous.size && d.unit === previous.unit
  if (untouched && (cat !== d.cat || (unit && unit !== d.unit))) {
    unit = unit || defaults.unit
    size = unit === defaults.unit ? defaults.size : 1
  }
  if (cat !== d.cat && (d.id || cat === '奶粉') && !unit) unit = defaults.unit
  if (cat !== d.cat) delete d.consumable
  if (cat !== '衣物床品') d.clothSize = ''
  d.cat = cat
  if (unit) d.unit = unit
  if (size != null) {
    d.size = size
    d.remaining = Math.max(0, round(d.qty * size - consumed, 2))
  }
}

function fillDraft(current, parsed, consumed, original = current) {
  const d = { ...current }
  for (const key of ['name', 'brand', 'diaperSize', 'clothSize', 'price']) {
    if (parsed[key] !== undefined && parsed[key] !== '' && d[key] === original[key]) d[key] = parsed[key]
  }
  if (parsed.name && parsed.name !== original.name) delete d.consumable
  if (parsed.qty != null && !d.id && d.qty === original.qty && Number(d.qty) === 1) {
    d.qty = parsed.qty
  }
  const explicitCat = parsed.name ? inv.classifyCategory(parsed.name) : parsed.cat || ''
  const nextCat =
    !explicitCat && parsed.cat === '洗浴日用' && d.cat !== '奶粉'
      ? d.cat
      : parsed.cat || (!d.id && parsed.name && d.cat === '奶粉' ? '洗浴日用' : d.cat)
  const nextUnit = !explicitCat && parsed.cat === '洗浴日用' && d.cat !== '奶粉' && parsed.size == null ? undefined : parsed.unit
  if (d.cat === original.cat) {
    if (d.size === original.size && d.unit === original.unit) {
      applySpec(d, nextCat, consumed, parsed.size, nextUnit)
    } else if (nextCat) {
      if (nextCat !== d.cat) delete d.consumable
      d.cat = nextCat
    }
  }
  if (parsed.qty != null && !d.id && d.qty === parsed.qty && parsed.size == null) {
    d.remaining = Math.max(0, round((Number(d.size) || 0) * d.qty - consumed, 2))
  }
  return d
}

function draftMeta(d, units) {
  return {
    itemDraft: d,
    itemDraftConsumable: inv.isConsumable(d),
    catPresets: inv.categoryPresets[d.cat] || [],
    unitIndex: Math.max(0, units.indexOf(d.unit))
  }
}

const batchRowId = (index) => 'batch-' + index

function formatBatchRow(draft, idx, resolving = false) {
  const consumable = inv.isConsumable(draft)
  const sizeTag =
    draft.cat === '纸尿裤' && draft.diaperSize
      ? draft.diaperSize + '码 · '
      : draft.clothSize
        ? draft.clothSize + ' · '
        : ''
  return {
    uid: batchRowId(idx),
    draft,
    brand: draft.brand,
    name: draft.name || (resolving ? '正在识别商品…' : draft.jdSku ? '京东商品 ' + draft.jdSku : '待补充商品'),
    cat: draft.cat,
    spec: sizeTag + draft.size + draft.unit + ' × ' + draft.qty,
    consumable,
    resolving
  }
}

const pageDef = create(3, {
    data: {
      logisticsTab: 'inventory',
      categories: ['全部', ...inv.categories],
      categoryTabs: [{ name: '全部', count: 0 }, ...inv.categories.map((name) => ({ name, count: 0 }))],
      itemCats: inv.categories,
      category: '全部',
      query: '',
      itemDraft: {},
      itemDraftConsumable: true,
      catPresets: inv.categoryPresets.奶粉,
      presets: inv.presets.map((p) => p.brand + ' ' + (p.diaperSize || p.size + p.unit)),
      diapers: inv.diapers,
      clothingSizes: inv.clothingSizes,
      units: inv.units,
      unitIndex: 0,
      importText: '',
      batchItems: [],
      resolvingJd: false,
      moreFields: false
    },
    shown() {
      const app = typeof getApp === 'function' && getApp()
      if (app?.globalData) app.globalData.lastLogisticsTab = 'inventory'
    },
    switchLogistics(e) {
      const tab = e.currentTarget.dataset.tab
      if (tab && tab !== this.data.logisticsTab) wx.switchTab({ url: '/pages/' + tab + '/index' })
    },
    view(b) {
      const q = this.data.query.trim().toLowerCase(),
        cat = this.data.category
      const weight = latestMeasure(b, 'weight', Date.now())
      const activeItems = b.items.filter((i) => !i.deleted)
      const counts = {}
      for (const i of activeItems) counts[i.cat] = (counts[i.cat] || 0) + 1
      const categoryTabs = [
        { name: '全部', count: activeItems.length },
        ...inv.categories.map((name) => ({ name, count: counts[name] || 0 }))
      ]
      const items = activeItems
        .filter((i) => {
          if (cat !== '全部' && i.cat !== cat) return false
          if (!q) return true
          const sizeTerms = [
            i.clothSize || '',
            i.cat === '纸尿裤' && i.diaperSize ? i.diaperSize + ' ' + i.diaperSize + '码' : ''
          ]
          return [i.name, i.cat, i.brand, i.note, ...sizeTerms].join(' ').toLowerCase().includes(q)
        })
        .map((i) => {
          const v = inv.describe(i, weight && weight.weight)
          return { ...v, art: art(v.visual) }
        })
      return { items, categoryTabs, latestWeight: weight ? weight.weight : null }
    },
    search(e) {
      this.setData({ query: e.detail.value })
      this.refresh()
    },
    clearSearch() {
      this.setData({ query: '' })
      this.refresh()
    },
    categoryTap(e) {
      this.setData({ category: e.currentTarget.dataset.value })
      this.refresh()
    },
    itemEdit(e) {
      const id = e.currentTarget.dataset.id
      const i = id ? store.baby().items.find((v) => v.id === id) : null
      const base = inv.blank()
      const defaultCat = !i && this.data.category !== '全部' && !this._returnLog ? this.data.category : base.cat
      if (!i && defaultCat !== base.cat) applySpec(base, defaultCat, 0)
      const d = i ? { ...inv.blank(), ...i } : base
      this._consumed = round((Number(d.size) || 0) * (Number(d.qty) || 1) - (Number(d.remaining) || 0), 2)
      this._itemSession = {}
      this._importJob = null
      this.showSheet('item', id ? '编辑物品' : '登记物品', {
        ...draftMeta(d, this.data.units),
        importText: '',
        batchItems: [],
        resolvingJd: false,
        moreFields: Boolean(i && (i.temp || i.url || i.price === 0 || i.price || i.note || i.minStock))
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
      if (!p) return
      const previous = this.data.itemDraft
      const d = { ...inv.blank(), ...p, id: previous.id || '', remaining: p.size }
      if (previous.id) {
        d.qty = previous.qty
        d.url = previous.url
        d.openDate = previous.openDate
        d.opened = previous.opened
        d.remaining = Math.max(0, round(d.qty * d.size - this._consumed, 2))
      } else this._consumed = 0
      this.setData({ ...draftMeta(d, this.data.units), batchItems: [], resolvingJd: false })
    },
    catPresetTap(e) {
      this._importJob = null
      const previous = this.data.itemDraft
      const cat = previous.cat || '奶粉'
      const list = inv.categoryPresets[cat] || []
      const p = list[Number(e.currentTarget.dataset.index)]
      if (!p) return
      const d = {
        ...inv.blank(),
        cat,
        brand: p.brand || previous.brand || '',
        name: p.name,
        size: p.size,
        unit: p.unit,
        consumable: p.consumable,
        ...(p.ratio ? { ratio: p.ratio } : {}),
        ...(p.scoop ? { scoop: p.scoop } : {}),
        ...(p.diaperSize ? { diaperSize: p.diaperSize } : {}),
        ...(p.maxWeight ? { maxWeight: p.maxWeight } : {}),
        clothSize: p.clothSize || (cat === '衣物床品' ? previous.clothSize || '' : ''),
        id: previous.id || '',
        qty: previous.id ? previous.qty : 1,
        url: previous.url || '',
        note: previous.note || '',
        price: previous.price ?? ''
      }
      if (previous.id) {
        d.openDate = previous.openDate
        d.opened = previous.opened
        d.remaining = Math.max(0, round(d.qty * d.size - this._consumed, 2))
      } else {
        this._consumed = 0
        d.remaining = round(d.qty * d.size, 2)
      }
      this.setData({ ...draftMeta(d, this.data.units), batchItems: [], resolvingJd: false })
    },
    clothSizeTap(e) {
      const size = e.currentTarget.dataset.size
      const next = this.data.itemDraft.clothSize === size ? '' : size
      this.changeField('clothSize', next)
    },
    changeField(key, value) {
      const d = { ...this.data.itemDraft }
      if (key === 'cat') applySpec(d, value, this._consumed)
      else {
        d[key] = value
        if (key === 'name' || key === 'unit') delete d.consumable
      }
      if (key === 'url') {
        this._importJob = null
        Object.assign(d, inv.purchase({ url: value }))
        this.setData({ resolvingJd: false })
      }
      if (key === 'size' || key === 'qty')
        d.remaining = Math.max(0, round((Number(d.size) || 0) * (Number(d.qty) || 0) - this._consumed, 2))
      if (key === 'remaining') this._consumed = Math.max(0, round(d.size * d.qty - Number(value), 2))
      if (key === 'opened' && value && !d.openDate) d.openDate = dateKey()
      this.setData(draftMeta(d, this.data.units))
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
    async fillBatchImport(job, entries) {
      const parsedList = entries.map((raw) => inv.parseProduct(raw)).filter((p) => p.url || p.name)
      if (!parsedList.length) return media.toast('没有识别到商品链接或口令')
      const states = parsedList.map((parsed, index) => {
        const draft = fillDraft(inv.blank(), parsed, 0)
        Object.assign(draft, { url: parsed.url, jdSku: parsed.jdSku, platform: parsed.platform })
        if (!draft.name) applySpec(draft, '洗浴日用', 0, 1, '个')
        const resolve = !parsed.name && parsed.platform === '京东' && /^https?:\/\//i.test(parsed.url)
        return { parsed, draft, resolve, index }
      })
      const removed = (job.removedBatchRows = new Set())
      const anyResolve = states.some((s) => s.resolve)
      this.setData({
        importText: job.text,
        resolvingJd: anyResolve,
        batchItems: states.map((s) => formatBatchRow(s.draft, s.index, s.resolve))
      })
      if (anyResolve) {
        const queue = states.filter((s) => s.resolve)
        let cursor = 0
        const workers = Array.from({ length: Math.min(6, queue.length) }, async () => {
          while (cursor < queue.length) {
            const s = queue[cursor++]
            const result = await cloud.resolveJdProduct(s.parsed.url)
            if (this.data.sheet !== 'item' || this._importJob !== job) return
            const sku = result.sku || s.parsed.jdSku
            const url = canonical(sku) || s.parsed.url
            const enriched = result.title ? inv.parseProduct('【京东】' + url + ' 「' + result.title + '」') : {}
            const next = result.title
              ? { ...fillDraft(inv.blank(), enriched, 0), url, jdSku: sku, platform: '京东' }
              : { ...s.draft, url, jdSku: sku, platform: '京东', name: sku ? '京东商品 ' + sku : '待补充商品' }
            if (next.cat === '奶粉' && !next.brand) next.brand = '待补充品牌'
            s.draft = next
            s.resolve = false
          }
        })
        await Promise.all(workers)
        if (this.data.sheet !== 'item' || this._importJob !== job) return
      }
      for (const s of states) {
        if (!s.draft.name) s.draft.name = s.draft.jdSku ? '京东商品 ' + s.draft.jdSku : '待补充商品'
        if (s.draft.cat === '奶粉' && !s.draft.brand) s.draft.brand = '待补充品牌'
      }
      const batchItems = states
        .filter((s) => !removed.has(batchRowId(s.index)))
        .map((s) => formatBatchRow(s.draft, s.index, false))
      this.setData({ batchItems, resolvingJd: false })
      media.toast('已识别 ' + batchItems.length + ' 件物品')
      return batchItems
    },
    async fillImport(job) {
      const entries = !this.data.itemDraft.id && !this._returnLog ? inv.splitImportEntries(job.text) : []
      if (entries.length >= 2) {
        const parsedCount = entries.map((raw) => inv.parseProduct(raw)).filter((p) => p.url || p.name).length
        if (parsedCount >= 2) return this.fillBatchImport(job, entries)
      }
      const parsed = inv.parseProduct(job.text)
      const resolve = !parsed.name && parsed.platform === '京东' && /^https?:\/\//i.test(parsed.url)
      this.setData({ importText: job.text, batchItems: [], resolvingJd: resolve })
      if (!parsed.url) return media.toast('没有识别到商品链接或口令')
      const initial = fillDraft(this.data.itemDraft, parsed, this._consumed)
      Object.assign(initial, { url: parsed.url, jdSku: parsed.jdSku, platform: parsed.platform })
      this.setData(draftMeta(initial, this.data.units))
      let nextDraft = initial
      if (resolve) {
        const result = await cloud.resolveJdProduct(parsed.url)
        if (this.data.sheet !== 'item' || this._importJob !== job) return
        const sku = result.sku || parsed.jdSku
        const url = canonical(sku) || parsed.url
        const enriched = result.title ? inv.parseProduct('【京东】' + url + ' 「' + result.title + '」') : {}
        nextDraft = { ...fillDraft(this.data.itemDraft, enriched, this._consumed, initial), url, jdSku: sku }
        this.setData(draftMeta(nextDraft, this.data.units))
      }
      if (nextDraft.name || nextDraft.brand) media.toast('已填入商品信息')
      else if (nextDraft.jdSku) media.toast('已识别京东 SKU ' + nextDraft.jdSku + '，请补充品牌名称')
      else media.toast('已填入链接，请补充品牌名称')
      return nextDraft
    },
    removeBatchItem(e) {
      const { uid } = e.currentTarget.dataset
      const rows = this.data.batchItems || []
      const next = rows.filter((row) => row.uid !== uid)
      if (next.length === rows.length) return
      if (!next.length) {
        // Do not let the regular Save action reparse a fully dismissed batch.
        this._importJob = null
        this.setData({ batchItems: [], importText: '', resolvingJd: false })
        return
      }
      this._importJob?.removedBatchRows?.add(uid)
      this.setData({ batchItems: next })
    },
    clearBatchItems() {
      this._importJob = null
      this.setData({ batchItems: [], resolvingJd: false })
    },
    async saveBatchItems() {
      if (this._importJob?.promise) await this._importJob.promise
      const list = this.data.batchItems || []
      if (!list.length) return
      const ids = []
      if (
        !this.run(() => {
          for (const row of list) ids.push(store.saveItem(row.draft))
        }, '已批量保存 ' + list.length + ' 件物品')
      )
        return
      this.closeSheet()
      return ids
    },
    jdExample() {
      return this.parseText(inv.jdExample)
    },
    paste(e) {
      if (e?.type === 'confirm') this.importInput(e)
      return this.data.importText.trim() ? this.parseText(this.data.importText) : this.clipboardPaste()
    },
    async clipboardPaste() {
      const session = this._itemSession,
        text = this.data.importText
      try {
        const result = await media.permission((opts) => wx.getClipboardData(opts))
        if (this.data.sheet === 'item' && session === this._itemSession && text === this.data.importText)
          return this.parseText(result.data)
      } catch (_) {
        media.toast('请将商品链接或口令粘贴到输入框')
      }
    },
    async saveItem() {
      if (this.data.batchItems?.length) return this.saveBatchItems()
      let d = this.data.itemDraft
      if (!d.name && !d.brand && this.data.importText.trim()) {
        const session = this._itemSession
        const filled = await this.paste()
        if (!filled || this.data.sheet !== 'item' || session !== this._itemSession) return
        if (this.data.batchItems?.length) return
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
      const consumable = inv.isConsumable(i)
      if (action === 'buy') {
        const selectedItem = { ...i, ...inv.purchase(i) }
        this.showSheet('buy', '购买链接', { selectedItem })
        if (selectedItem.platform !== '京东' && i.url) media.copy(i.url, '购买链接或口令已复制')
      } else if (action === 'delete')
        this.showSheet('deleteItem', '删除这件物品？', { selectedItem: { ...i } })
      else if (action === 'restock')
        this.showSheet('restock', '补货', { selectedItem: { ...i }, restockQty: 1 })
      else if (action === 'incQty' || action === 'decQty') {
        const delta = action === 'incQty' ? 1 : -1
        const nextQty = clamp((Number(i.qty) || 1) + delta, 1, 9999)
        if (nextQty === i.qty) return
        const unitLabel = i.size > 1 || ['ml', 'g'].includes(i.unit) ? '件' : i.unit
        this.run(
          () => store.saveItem({ ...i, qty: nextQty, remaining: Math.max(0, round(nextQty * i.size, 2)) }),
          '数量已更新为 ' + nextQty + ' ' + unitLabel
        )
      } else if (action === 'open' && (i.openDate || (!consumable && i.opened))) this.itemEdit(e)
      else
        this.run(
          () => store.itemAction(id, action),
          action === 'use' ? '已扣减库存' : consumable ? '已登记开封' : '已标记在用'
        )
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
        wx.navigateToMiniProgram({
          appId: 'wx91d27dbf599dff74',
          path: i.jdSku ? 'pages/item/detail/detail?sku=' + i.jdSku : 'pages/index/index',
          fail: fallback
        })
      } catch (_) {
        fallback()
      }
    },
    copyLink() {
      if (this.data.selectedItem.url) media.copy(this.data.selectedItem.url, '已复制')
    }
})
pageDef.syncBar = function () {
  const bar = this.getTabBar && this.getTabBar()
  if (bar) bar.setData({ selected: 3, large: store.load().large, covered: Boolean(this.data.sheet) })
}
Page(pageDef)
