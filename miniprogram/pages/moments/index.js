const appearance = require('../../utils/appearance')
const store = require('../../utils/store')
const family = require('../../utils/family')
const records = require('../../utils/records')
const media = require('../../utils/media')
const { dateKey, timeKey, days } = require('../../utils/date')
const { options } = require('../../utils/catalog')
const { art, icon } = require('../../utils/icons')
const { headerTop } = require('../../utils/layout')
const recorder = require('../../utils/recorder')

const VOICE_COMMENT_MAX_MS = 60000
const clock = (sec) => Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')

function voiceSeconds(value) {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? Math.min(60, Math.max(1, n)) : 1
}

function canManageMoment(r, me, isViewer) {
  if (!isViewer) return true
  if (!r || !me) return false
  return Boolean((r.byId && r.byId === me.id) || (!r.byId && r.by && (r.by === me.nickname || r.by === me.role)))
}

function card(r, birth, b, me, isViewer, failed) {
  const day = dateKey(r.at)
  const cells = records.photoCells(r.photos, r.id, failed)
  const columns = cells.length === 1 ? 1 : [2, 4].includes(cells.length) ? 2 : 3
  const likes = Object.values(b?.reactions || {})
    .filter((v) => v && v.recordId === r.id)
    .sort((a, c) => (a.at || 0) - (c.at || 0))
  const comments = Object.values(b?.comments || {})
    .filter((v) => v && v.recordId === r.id)
    .sort((a, c) => (a.at || 0) - (c.at || 0))
    .map((c) => {
      const voice = Boolean(c.audio && typeof c.audio === 'string')
      const duration = voice ? voiceSeconds(c.duration) : 0
      const src = voice ? family.mediaSource(c.audio) : ''
      return {
        id: c.id,
        by: c.by || '家人',
        text: voice ? '' : c.text || '',
        voice,
        duration,
        // Bubble width grows with length like WeChat voice messages, capped to stay inside 390px.
        voiceWidth: voice ? Math.min(100, 46 + duration * 2) : 0,
        voicePending: voice && src.startsWith('cloud://'),
        timeLabel: dateKey(c.at).slice(5) + ' ' + timeKey(c.at),
        canDelete: !isViewer || Boolean(me?.id && c.memberId === me.id)
      }
    })
  return {
    id: r.id,
    day,
    time: timeKey(r.at),
    age: birth && day >= birth ? days(birth, day) + 1 : 0,
    by: r.by || '',
    text: r.text || '',
    tags: r.tags || [],
    photos: cells.map(cell => cell.src),
    cells,
    columns,
    canManage: canManageMoment(r, me, isViewer),
    likeCount: likes.length,
    liked: Boolean(me?.id && likes.some((l) => l.memberId === me.id)),
    likeNames: likes.map((l) => l.by).filter(Boolean).join('、'),
    comments,
    previewComments: comments.slice(-2),
    commentCount: comments.length
  }
}

function buildPhotoWall(cards) {
  // Use the timeline's slots, including pending ones, in the same order.
  const months = new Map()
  for (const { day, cells } of cards) {
    if (!cells.length) continue
    const monthKey = day.slice(0, 7)
    if (!months.has(monthKey)) {
      months.set(monthKey, {
        monthKey, monthLabel: day.slice(0, 4) + '年' + day.slice(5, 7) + '月',
        count: 0, photos: []
      })
    }
    const group = months.get(monthKey)
    group.count += cells.length
    for (const cell of cells) group.photos.push({ ...cell, day })
  }
  return Array.from(months.values())
}

const wellness = require('../../utils/wellness-page')
const shared = require('../../utils/page').create(2, { view:() => ({}) })
Page({
  ...shared,
  data: {
    night: appearance.read(),
    ...shared.data,
    top: 0, babyName: '', birth: '', today: '', large: false, isViewer: false,
    momentArt: art('moment'),
    downIcon: icon('down', '#696e6b'),
    heartIcon: icon('heart', '#c96b59'),
    heartMutedIcon: icon('heart', '#696e6b'),
    feedIcon: icon('list', '#506c5b'),
    feedActiveIcon: icon('list', '#28634f'),
    gridIcon: icon('photo', '#506c5b'),
    gridActiveIcon: icon('photo', '#28634f'),
    albumView: 'feed',
    momentCount: 0, photoCount: 0, tags: [], filter: '', rows: [],
    photoMonths: [], photoLoading: false, error: '',
    sheet: '', editId: '', detailId: '', detailMoment: null,
    commentDraft: '', quickComments: ['真可爱', '长胖啦', '乖宝贝', '想宝宝了'],
    commentVoice: false, voiceRecording: false, voiceHold: false, voiceLabel: '0:00', playingComment: '',
    micIcon: icon('mic', '#28634f'), keyboardIcon: icon('keyboard', '#28634f'),
    playIcon: icon('play', '#28634f'), stopIcon: icon('stop', '#b64e3e'),
    draft: null, picked: [], picking: false, tagChoices: [], textLength: 0
  },
  onLoad(query = {}) {
    this._query = query
    this.setData({ top: headerTop() })
  },
  onShow() {
    appearance.apply(this)
    this.syncCareClock()
    this.refresh()
    if (!this._unsubscribe) this._unsubscribe = family.subscribe(() => this.refresh())
    if (family.needsMediaSync()) this.retryPhotos()
  },
  onHide() {
    this._photoState = null
    this.stopCareClock()
    wellness.hidden.call(this)
    this._unsubscribe?.()
    this._unsubscribe = null
    this.cancelVoiceComment()
    this.stopCommentAudio()
  },
  onUnload() {
    wellness.closed.call(this)
    this.onHide()
    this._form = null
  },
  syncBar() {
    const bar = this.getTabBar && this.getTabBar()
    if (bar?.sync) bar.sync()
  },
  back() {
    if (getCurrentPages().length > 1) wx.navigateBack()
    else {
      const global = typeof getApp === 'function' ? getApp().globalData : null
      const target = global?.momentsReturnTab && global.momentsReturnTab !== 'moments' ? global.momentsReturnTab : 'home'
      if (global?.momentsReturnTab) global.momentsReturnTab = ''
      wx.switchTab({ url: '/pages/' + target + '/index' })
    }
  },
  refresh() {
    try {
      const state = store.load(), b = store.album(state), space = family.info(), me = space.member
      const viewMode = state.viewMode || 'caregiver'
      const isViewer = viewMode === 'viewer'
      const scope = space.familyCode + '/' + me.id + '/' + b.id
      if (this._scope && this._scope !== scope) {
        this.closeSheet()
        this.setData({ filter: '' })
      }
      if (!this._photoState || this._scope !== scope) {
        this._photoState = { failed: new Set(), attempted: false, loading: false }
      }
      const { failed, loading } = this._photoState
      this._scope = scope
      const all = records.recentMoments(b.records)
      const tags = [...new Set(all.flatMap((r) => r.tags || []))]
      const filter = tags.includes(this.data.filter) ? this.data.filter : ''
      const filteredRows = all.filter((r) => !filter || r.tags?.includes(filter))
      const rows = filteredRows.map((r) => card(r, b.birth, b, me, isViewer, failed))
      const patch = {
        ...require('../../utils/journey').view(this,b,dateKey(),2), day:dateKey(), babyId:b.id,
        babyName: b.name, birth: b.birth, today: dateKey(), large: state.large, isViewer, error: '',
        ...records.momentCounts(all), tags, filter, rows, photoMonths: buildPhotoWall(rows), photoLoading: loading
      }
      if (this.data.sheet === 'compose' && this.data.draft?.photos) {
        patch.picked = records.photoCells(this.data.draft.photos, 'draft', failed)
      }
      if (this.data.sheet === 'detail' && this.data.detailId) {
        const detailRow = all.find((r) => r.id === this.data.detailId)
        if (detailRow) patch.detailMoment = rows.find(r => r.id === detailRow.id) || card(detailRow, b.birth, b, me, isViewer, failed)
        else this.closeSheet()
      }
      this.setData(patch)
      this.syncBar()
      const global = typeof getApp === 'function' ? getApp().globalData : null
      const query = this._query && (this._query.edit || this._query.detail || this._query.focus || this._query.compose) ? this._query : null
      const globalIntent = global?.momentsIntent || null
      this._query = null
      if (global && global.momentsIntent) global.momentsIntent = null
      const intent = query || globalIntent
      if (intent?.edit) this.openForm(intent.edit)
      else if (intent?.detail || intent?.focus) this.openDetail(intent.detail || intent.focus)
      else if (intent?.compose === true || intent?.compose === '1') this.openForm()
    } catch (e) {
      this.closeSheet()
      this.setData({ error: e.message, rows: [], photoMonths: [] })
    }
  },
  switchAlbumView(e) {
    const view = e.currentTarget.dataset.view === 'grid' ? 'grid' : 'feed'
    if (view === this.data.albumView) return
    this.setData({ albumView: view })
    this.refresh()
    if (family.needsMediaSync()) return this.retryPhotos()
  },
  selectTag(e) {
    this.setData({ filter: e.currentTarget.dataset.tag || '' })
    this.refresh()
  },
  assertCanManage(id) {
    if (!id) return true
    const state = store.load(), b = store.album(state), space = family.info()
    const isViewer = (state.viewMode || 'caregiver') === 'viewer'
    const row = b.records.find((r) => r.id === id && r.type === 'moment')
    if (row && !canManageMoment(row, space.member, isViewer)) {
      media.toast('仅可编辑自己发布的照片记录')
      return false
    }
    return true
  },
  compose() { this.openForm() },
  edit(e) {
    const id = e.currentTarget.dataset.id
    if (!this.assertCanManage(id)) return
    this.openForm(id)
  },
  openDetail(idOrEvent) {
    const id = typeof idOrEvent === 'string' ? idOrEvent : idOrEvent?.currentTarget?.dataset?.id
    if (!id) return
    const state = store.load(), b = store.album(state), me = family.info().member
    const isViewer = (state.viewMode || 'caregiver') === 'viewer'
    const row = b.records.find((r) => r.id === id && r.type === 'moment')
    if (!row) return media.toast('这条成长记录已不存在')
    this._form = null
    if (id !== this.data.detailId) {
      this.cancelVoiceComment()
      this.stopCommentAudio()
    }
    this.setData({
      sheet: 'detail',
      detailId: id,
      detailMoment: card(row, b.birth, b, me, isViewer, this._photoState?.failed),
      commentDraft: '',
      editId: '',
      draft: null,
      picked: [],
      picking: false
    })
    this.syncBar()
  },
  openComments(e) {
    this.openDetail(e)
  },
  editDetail() {
    if (!this.data.detailId || !this.assertCanManage(this.data.detailId)) return
    this.openForm(this.data.detailId)
  },
  deleteDetail() {
    if (!this.data.detailId || !this.assertCanManage(this.data.detailId)) return
    this.setData({ sheet: 'delete', editId: this.data.detailId })
    this.syncBar()
  },
  openForm(id = '') {
    const state = store.load(), b = store.album(state), me = family.info().member
    const isViewer = (state.viewMode || 'caregiver') === 'viewer'
    const row = b.records.find((r) => r.id === id && r.type === 'moment')
    if (id && !row) return media.toast('这条成长记录已不存在')
    if (id && !canManageMoment(row, me, isViewer)) return media.toast('仅可编辑自己发布的照片记录')
    const day = getApp().globalData.day, today = dateKey()
    const d = row ? records.editable(b, row) :
      records.draft(b, 'moment', (!b.birth || day >= b.birth) && day <= today ? day : today)
    this.cancelVoiceComment()
    this.stopCommentAudio()
    this._form = {}
    this.setData({
      sheet: 'compose', editId: id, detailId: '', detailMoment: null, commentDraft: '', draft: d, picking: false,
      textLength: Array.from(d.text).length,
      tagChoices: [...new Set([...options.momentTags, ...d.tags])]
    })
    this.setPhotos(d.photos)
    this.syncBar()
  },
  dismissAlbum() {
    if (this.data.sheet === 'wellness') return this.dismissWell()
    if (this.data.sheet === 'care') return this.dismissForm()
    this.closeSheet()
  },
  closeSheet() {
    this.stopCareClock()
    if (this.data.sheet === 'wellness') wellness.closed.call(this)
    this._form = null
    this.cancelVoiceComment()
    this.stopCommentAudio()
    this.setData({
      sheet: '', form:{}, request:{}, changed:false, careTimer:null, careElapsed:'', prep:[], editId: '', detailId: '', detailMoment: null, commentDraft: '',
      draft: null, picked: [], picking: false
    })
    this.syncBar()
  },
  field(e) {
    const field = e.currentTarget.dataset.field, value = e.detail.value
    this.setData({
      ['draft.' + field]: value,
      ...(field === 'text' ? { textLength: Array.from(value).length } : {})
    })
  },
  toggleTag(e) {
    const { tags } = this.data.draft, tag = e.detail.value
    if (!tags.includes(tag) && tags.length >= 8) return media.toast('每次最多选择 8 个标签')
    this.setData({ 'draft.tags': tags.includes(tag) ? tags.filter((v) => v !== tag) : [...tags, tag] })
  },
  setPhotos(photos) {
    const rawPhotos = (photos || []).map((p) => family.rawMediaPath(p))
    this.setData({
      'draft.photos': rawPhotos,
      picked: records.photoCells(rawPhotos, 'draft', this._photoState?.failed)
    })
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
  async retryPhotos() {
    const state = this._photoState
    if (!state || state.loading) return
    state.loading = true
    this.refresh()
    try {
      await family.sync()
    } finally {
      if (this._photoState === state) {
        state.loading = false
        state.failed.clear()
        this.refresh()
      }
    }
  },
  photoError(e) {
    const { src } = e.currentTarget.dataset
    const state = this._photoState
    if (!state || !src || state.failed.has(src)) return
    const { rows, picked, detailMoment } = this.data
    if (!rows.some(r => r.photos.includes(src)) && !picked.some(p => p.src === src) &&
      !detailMoment?.photos.includes(src)) return
    state.failed.add(src)
    // One automatic retry per visit, even if several thumbnails fail together.
    if (!state.attempted && !state.loading) {
      state.attempted = true
      return this.retryPhotos()
    }
    this.refresh()
  },
  preview(e) {
    if (!this.checkTarget()) return
    const { id, index, mode } = e.currentTarget.dataset
    if (family.needsMediaSync()) this.refresh()
    const { rows, detailMoment, picked } = this.data
    const row = mode === 'detail' ? detailMoment : rows.find(r => r.id === id)
    const cells = mode === 'draft' ? picked : row?.cells
    const photo = cells?.[index]
    if (!photo || photo.id !== id) return
    if (!photo.src) return this.retryPhotos()
    const urls = mode === 'grid' ? rows.flatMap(r => r.photos) : cells.map(cell => cell.src)
    wx.previewImage({ current: photo.src, urls: urls.filter(Boolean) })
  },
  toggleLike(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    try {
      store.toggleMomentLike(id)
      media.tactile()
      this.refresh()
    } catch (err) { media.toast(err.message) }
  },
  commentInput(e) {
    this.setData({ commentDraft: e.detail.value })
  },
  quickCommentTap(e) {
    const text = e.currentTarget.dataset.text
    if (!this.data.detailId || !text) return
    try {
      store.addMomentComment(this.data.detailId, text)
      media.tactile()
      media.toast('留言已发送')
      this.refresh()
    } catch (err) { media.toast(err.message) }
  },
  sendComment() {
    if (!this.data.detailId) return
    try {
      store.addMomentComment(this.data.detailId, this.data.commentDraft)
      this.setData({ commentDraft: '' })
      media.tactile()
      media.toast('留言已发送')
      this.refresh()
    } catch (err) { media.toast(err.message) }
  },
  toggleCommentVoice() {
    if (this.data.voiceRecording) return
    this.setData({ commentVoice: !this.data.commentVoice })
  },
  clearVoiceTimer() {
    if (this._voiceTimer) {
      clearInterval(this._voiceTimer)
      this._voiceTimer = null
    }
  },
  async startVoiceComment() {
    if (this.data.voiceRecording || this._startingVoice || !this.data.detailId) return false
    if (!wx.getRecorderManager) {
      media.toast('当前环境不支持录音，请改用文字留言')
      return false
    }
    this._startingVoice = true
    const target = this.data.detailId
    this.stopCommentAudio()
    try {
      await media.permission()
      if (wx.authorize) await media.call((opts) => wx.authorize(opts), { scope: 'scope.record' })
      if (this.data.sheet !== 'detail' || this.data.detailId !== target || !this.data.commentVoice) return false
      this._voiceTarget = target
      this._voiceStartedAt = Date.now()
      this._voiceSession = recorder.start({
        duration: VOICE_COMMENT_MAX_MS,
        format: 'mp3',
        sampleRate: 16000,
        numberOfChannels: 1,
        encodeBitRate: 48000,
        onStop: (path, res) => this.finishVoiceComment(path, res),
        onError: () => {
          this.resetVoiceState()
          media.toast('录音中断，请检查麦克风权限后重试')
        }
      })
      this.clearVoiceTimer()
      this._voiceTimer = setInterval(() => {
        const sec = Math.min(60, Math.floor((Date.now() - this._voiceStartedAt) / 1000))
        this.setData({ voiceLabel: clock(sec) })
      }, 500)
      this.setData({ voiceRecording: true, voiceLabel: '0:00' })
      media.tactile()
      return true
    } catch (err) {
      this.resetVoiceState()
      if (!/cancel/i.test(err?.errMsg || '')) media.toast('未能开启麦克风，请允许录音权限后重试')
      return false
    } finally {
      this._startingVoice = false
    }
  },
  resetVoiceState() {
    this.clearVoiceTimer()
    this._voiceSession = null
    this._voiceTarget = ''
    this._voiceHoldAt = 0
    if (this.data.voiceRecording || this.data.voiceHold) this.setData({ voiceRecording: false, voiceHold: false, voiceLabel: '0:00' })
  },
  // Hold to talk like WeChat; a short tap toggles recording for caregivers who cannot hold.
  holdVoiceStart() {
    if (this.data.voiceRecording) return
    this._voiceHoldAt = Date.now()
    this._suppressVoiceTap = true
    this.setData({ voiceHold: true })
    void this.startVoiceComment()
  },
  holdVoiceEnd() {
    if (!this._voiceHoldAt) return
    const held = Date.now() - this._voiceHoldAt
    this._voiceHoldAt = 0
    if (held >= 450 && this.data.voiceRecording) this._voiceSession?.stop()
    this.setData({ voiceHold: false })
    setTimeout(() => { this._suppressVoiceTap = false }, 60)
  },
  tapVoiceComment() {
    if (this._suppressVoiceTap) return
    if (this.data.voiceRecording) return this._voiceSession?.stop()
    return this.startVoiceComment()
  },
  cancelVoiceComment() {
    this._suppressVoiceTap = false
    this._voiceSession?.cancel()
    this.resetVoiceState()
  },
  finishVoiceComment(path, res) {
    const target = this._voiceTarget
    const elapsed = Date.now() - (this._voiceStartedAt || Date.now())
    this.resetVoiceState()
    if (!target || target !== this.data.detailId || this.data.sheet !== 'detail') return
    const duration = Number(res?.duration) > 0 ? Number(res.duration) : elapsed
    try {
      store.addMomentVoiceComment(target, path, duration)
      media.tactile()
      media.toast('语音留言已发送')
      this.refresh()
    } catch (err) { media.toast(err.message) }
  },
  stopCommentAudio() {
    media.stop(this)
  },
  playComment(e) {
    const cid = e.currentTarget.dataset.cid
    if (!cid) return
    if (this.data.playingComment === cid) return this.stopCommentAudio()
    const comment = store.album()?.comments?.[cid]
    if (!comment?.audio) return media.toast('这条留言已不存在')
    if (family.mediaSource(comment.audio).startsWith('cloud://')) {
      if (family.needsMediaSync()) family.sync()
      return media.toast('语音同步中，请稍后再听')
    }
    media.play(this, comment.audio, () => {
      if (this.data.playingComment === cid) this.setData({ playingComment: '' })
    })
    if (this._audio) this.setData({ playingComment: cid })
  },
  removeComment(e) {
    const cid = e.currentTarget.dataset.cid
    if (!cid) return
    try {
      if (cid === this.data.playingComment) this.stopCommentAudio()
      store.deleteMomentComment(cid)
      media.tactile()
      media.toast('留言已删除')
      this.refresh()
    } catch (err) { media.toast(err.message) }
  },
  checkTarget() {
    if (this._scope === family.info().familyCode + '/' + family.info().member.id + '/' + store.album().id) return true
    this.refresh()
    media.toast('宝宝档案已切换，请重新打开记录')
    return false
  },
  save() {
    if (!this._form || this.data.picking || !this.checkTarget()) return
    try {
      const cleanDraft = {
        ...this.data.draft,
        photos: (this.data.draft.photos || []).map((p) => family.rawMediaPath(p))
      }
      store.saveRecord(cleanDraft, this.data.editId)
      this.closeSheet()
      this.setData({ filter: '' })
      this.refresh()
      media.tactile()
      media.toast('成长记录已保存')
    } catch (e) { media.toast(e.message) }
  },
  confirmDelete(e) {
    const id = e.currentTarget.dataset.id
    if (!this.assertCanManage(id)) return
    this.setData({ sheet: 'delete', editId: id })
    this.syncBar()
  },
  deleteRecord() {
    if (this.data.sheet !== 'delete' || !this.checkTarget()) return
    if (!this.assertCanManage(this.data.editId)) return
    try {
      store.deleteRecord(this.data.editId)
      this.closeSheet()
      this.refresh()
      media.toast('成长记录已删除')
    } catch (e) { media.toast(e.message) }
  }
})
