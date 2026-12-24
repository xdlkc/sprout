const reports = require('../../utils/visit-review')
const cloud = require('../../utils/cloud')
const agent = require('../../utils/agent')
const media = require('../../utils/media')
const care = require('../../utils/care')

function summarize(options, photos) {
  const chosen = options.filter(r => r.selected)
  const requiresPhoto = chosen.some(r => !r.hasText)
  return {
    count: chosen.length, pictures: chosen.filter(r => r.hasPhoto).length,
    requiresPhoto, photos
  }
}

module.exports = {
  receiveVisit(ref) {
    if (!this._target) {
      this._pendingVisit = ref
      return
    }
    if (care.current().key === ref.key && this._target.scope === ref.scope)
      this.beginReview('', [ref])
  },
  toVisits() {
    if (!this.data.canReview) return
    getApp().globalData.careIntent = { page: 'trends', section: '产检', key: care.current().key }
    wx.switchTab({ url: '/pages/trends/index' })
  },
  openReports() {
    if (this.data.photos.length) return media.toast('请先发送或移除已选照片')
    this.beginReview(this.data.draft.trim(), null, true)
  },
  beginReview(question, refs, fromDraft = false) {
    if (this.data.sending || this.data.picking || this.data.recording || this.data.transcribing || !this.guardAiAccess()) return
    if (!this._target?.personal) {
      if (!this.data.canReview) return
      return wx.showModal({
        title: '允许芽芽引用本人资料？',
        content: '请在偏好里开启「允许引用本人近期测量」。每次发送产检资料前都可以核对日期和原图。',
        confirmText: '去偏好',
        success: ({ confirm }) => {
          if (!confirm || this._unloaded) return
          getApp().globalData.careIntent = { page: 'mine', section: '偏好', key: care.current().key }
          wx.switchTab({ url: '/pages/mine/index' })
        }
      })
    }
    try {
      const { options, hint } = reports.choices(this._target, question, refs)
      const photos = !refs || refs.some(ref => ref.includePhoto !== false)
      this.dismissKeyboard()
      this.setData({
        sheet: 'reports', source: null,
        review: { question, options, hint, fromDraft, cleartext: cloud.cleartext(), ...summarize(options, photos) }
      })
    } catch (e) { media.toast(e.message) }
  },
  editQuestion(e) { this.setData({ 'review.question': e.detail.value }) },
  chooseVisit(e) {
    const r = this.data.review
    const index = Number(e.currentTarget.dataset.index)
    if (!r.options[index].selected && r.count >= 3) return media.toast('一次最多对比 3 次产检')
    if (!r.photos && !r.options[index].selected && !r.options[index].hasText)
      return media.toast('这条只有原图，请先开启附图')
    const options = r.options.map((v, i) => i === index ? { ...v, selected: !v.selected } : v)
    this.setData({ review: { ...r, options, hint: '', ...summarize(options, r.photos || !options.some(v => v.selected && v.hasPhoto)) } })
  },
  attachOriginals(e) { this.setData({ 'review.photos': e.detail.value }) },
  confirmReview(e) {
    if (this.data.sheet !== 'reports' || !this.guardAiAccess()) return
    const r = this.data.review
    const skip = !!e.currentTarget.dataset.skip
    if (!skip && !r.cleartext && cloud.cleartext()) {
      this.setData({ 'review.cleartext': true })
      return media.toast('连接已变更，请重新确认')
    }
    if (skip && !r.question.trim()) return media.toast('请填写要问的问题')
    const question = r.question.trim() || (r.count > 1
      ? '请对比这几次产检的变化，整理下次要问医生的问题。'
      : '帮我看这次产检结果，整理报告要点、医嘱和复诊安排。')
    const sources = skip ? [] : r.options.filter(v => v.selected)
      .sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time))
      .map(({ id, stamp, day, time, title, hasPhoto }) => ({
        id, stamp, day, time, title, includePhoto: hasPhoto && r.photos
      }))
    if (!skip) {
      try { reports.resolve(this._target, sources) }
      catch (err) { this.closeSheet(); return media.toast(err.message) }
    }
    this.closeSheet()
    return this.submit(question, [], '', undefined, r.fromDraft, sources)
  },
  sourceRefs(e) {
    return this.data.messages[e.currentTarget.dataset.message - 1]?.sources
  },
  followVisit(e) {
    if (this.data.photos.length) return media.toast('请先发送或移除已选照片')
    const refs = this.sourceRefs(e)
    if (refs) this.beginReview(this.data.draft.trim(), refs, true)
  },
  showVisit(e) {
    try {
      const ref = this.sourceRefs(e)[e.currentTarget.dataset.index]
      const [row] = reports.resolve(this._target, [ref])
      this.dismissKeyboard()
      this.setData({ sheet: 'source', source: { ref, text: row.text, photo: !!row.photo } })
    } catch (err) { media.toast(err.message) }
  },
  async previewVisit() {
    const { source } = this.data, target = this._target
    try {
      const [row] = reports.resolve(target, [source.ref])
      const path = await reports.original(row)
      reports.resolve(target, [source.ref])
      if (!this._unloaded && this.data.sheet === 'source' && this.data.source?.ref.id === row.id)
        wx.previewImage({ current: path, urls: [path] })
    } catch (_) { media.toast('原件暂时无法打开，请重新核对') }
  }
}
