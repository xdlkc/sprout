const store = require('../../utils/store')
const family = require('../../utils/family')
const records = require('../../utils/records')
const media = require('../../utils/media')
const { dateKey, days } = require('../../utils/date')
const { options } = require('../../utils/catalog')
const { art } = require('../../utils/icons')
const { headerTop } = require('../../utils/layout')

function card(r, birth) {
  const day = dateKey(r.at), { time, momentText, photos, photoIndexes } = records.describe(r)
  const columns = photos.length === 1 ? 1 : [2, 4].includes(photos.length) ? 2 : 3
  return { id: r.id, day, time, age: days(birth, day) + 1, by: r.by || '',
    text: momentText, tags: r.tags || [], photos, photoIndexes, columns }
}

Page({
  data: {
    top: 0, babyName: '', birth: '', today: '', large: false, momentArt: art('moment'),
    momentCount: 0, photoCount: 0, tags: [], filter: '', rows: [], error: '',
    sheet: '', editId: '', draft: null, picked: [], picking: false, tagChoices: [], textLength: 0
  },
  onLoad(query = {}) {
    this._query = query
    this.setData({ top: headerTop() })
  },
  onShow() {
    this.refresh()
    if (!this._unsubscribe) this._unsubscribe = family.subscribe(() => this.refresh())
  },
  onHide() {
    this._unsubscribe?.()
    this._unsubscribe = null
  },
  onUnload() {
    this.onHide()
    this._form = null
  },
  back() {
    if (getCurrentPages().length > 1) wx.navigateBack()
    else wx.switchTab({ url: '/pages/home/index' })
  },
  refresh() {
    try {
      const state = store.load(), b = store.baby(state)
      const scope = family.info().familyCode + '/' + b.id
      if (this._scope && this._scope !== scope) {
        this.closeSheet()
        this.setData({ filter: '' })
      }
      this._scope = scope
      const all = b.records.filter((r) => r.type === 'moment').sort((a, z) => z.at - a.at || z.id.localeCompare(a.id))
      const tags = [...new Set(all.flatMap((r) => r.tags || []))]
      const filter = tags.includes(this.data.filter) ? this.data.filter : ''
      this.setData({
        babyName: b.name, birth: b.birth, today: dateKey(), large: state.large, error: '',
        ...records.momentCounts(all), tags, filter,
        rows: all.filter((r) => !filter || r.tags?.includes(filter)).map((r) => card(r, b.birth))
      })
      const query = this._query
      this._query = null
      if (query?.edit) this.openForm(query.edit)
      else if (query?.compose === '1') this.openForm()
    } catch (e) {
      this.closeSheet()
      this.setData({ error: e.message, rows: [] })
    }
  },
  selectTag(e) {
    this.setData({ filter: e.currentTarget.dataset.tag || '' })
    this.refresh()
  },
  compose() { this.openForm() },
  edit(e) { this.openForm(e.currentTarget.dataset.id) },
  openForm(id = '') {
    const b = store.baby(), row = b.records.find((r) => r.id === id && r.type === 'moment')
    if (id && !row) return media.toast('这条成长记录已不存在')
    const day = getApp().globalData.day, today = dateKey()
    const d = row ? records.editable(b, row) :
      records.draft(b, 'moment', day >= b.birth && day <= today ? day : today)
    this._form = {}
    this.setData({ sheet: 'compose', editId: id, draft: d, picking: false,
      textLength: Array.from(d.text).length,
      tagChoices: [...new Set([...options.momentTags, ...d.tags])] })
    this.setPhotos(d.photos)
  },
  closeSheet() {
    this._form = null
    this.setData({ sheet: '', editId: '', draft: null, picked: [], picking: false })
  },
  field(e) {
    const field = e.currentTarget.dataset.field, value = e.detail.value
    this.setData({ ['draft.' + field]: value,
      ...(field === 'text' ? { textLength: Array.from(value).length } : {}) })
  },
  toggleTag(e) {
    const { tags } = this.data.draft, tag = e.detail.value
    if (!tags.includes(tag) && tags.length >= 8) return media.toast('每次最多选择 8 个标签')
    this.setData({ 'draft.tags': tags.includes(tag) ? tags.filter((v) => v !== tag) : [...tags, tag] })
  },
  setPhotos(photos) {
    this.setData({ 'draft.photos': photos, picked: photos.map((p, index) => ({ src: family.mediaSource(p), index })) })
  },
  async addPhotos() {
    const form = this._form
    if (!form || this.data.picking || this.data.picked.length >= 9) return
    this.setData({ picking: true })
    try {
      const paths = await media.choosePhotos(9 - this.data.picked.length)
      if (this._form === form) this.setPhotos(this.data.draft.photos.concat(paths))
    } catch (e) {
      if (this._form === form) media.photoError(e)
    } finally {
      if (this._form === form) this.setData({ picking: false })
    }
  },
  removePhoto(e) {
    const index = Number(e.currentTarget.dataset.index)
    this.setPhotos(this.data.draft.photos.filter((_, i) => i !== index))
  },
  preview(e) { media.previewPhotos(this.data.rows, e.currentTarget.dataset) },
  checkTarget() {
    if (this._scope === family.info().familyCode + '/' + store.baby().id) return true
    this.refresh()
    media.toast('宝宝档案已切换，请重新打开记录')
    return false
  },
  save() {
    if (!this._form || this.data.picking || !this.checkTarget()) return
    try {
      store.saveRecord(this.data.draft, this.data.editId)
      this.closeSheet()
      this.setData({ filter: '' })
      this.refresh()
      media.tactile()
      media.toast('成长记录已保存')
    } catch (e) { media.toast(e.message) }
  },
  confirmDelete(e) {
    this.setData({ sheet: 'delete', editId: e.currentTarget.dataset.id })
  },
  deleteRecord() {
    if (this.data.sheet !== 'delete' || !this.checkTarget()) return
    try {
      store.deleteRecord(this.data.editId)
      this.closeSheet()
      this.refresh()
      media.toast('成长记录已删除')
    } catch (e) { media.toast(e.message) }
  }
})
