const agent = require('../../utils/agent')
const store = require('../../utils/store')
const family = require('../../utils/family')
const { toast } = require('../../utils/media')

const { headerTop } = require('../../utils/layout')
const { uid } = require('../../utils/seed')

const feeding = '分析今日喂养与睡眠'
const photoMeal = '拍照识别这顿月子餐并入账'
const growth = '解读宝宝生长曲线'
const pump = '吸奶器与亲喂怎么安排'
const starters = {
  home: [feeding, pump, photoMeal, growth],
  meals: [photoMeal, '估算今天月子餐的蛋白质、铁、钙和膳食纤维', '结合六餐记录给我哺乳期饮食建议'],
  growth: [growth, '结合近期喂养解读体重变化', '整理这次儿保的实测数据']
}
Page({
  data: {
    top: 0, large: false, babyName: '', contextError: '', prompts: [], draft: '', photos: [],
    messages: [], sending: false, picking: false, chatError: '', scrollTo: ''
  },
  onLoad(options = {}) {
    this._serial = 0
    this._sessionId = uid()
    const scene = ['meals', 'growth'].includes(options.scene) ? options.scene : 'home'
    this.setData({ top: headerTop(), prompts: starters[scene], draft: scene === 'growth' ? growth : '' })
  },
  back() {
    if (getCurrentPages().length > 1) wx.navigateBack()
    else wx.switchTab({ url: '/pages/home/index' })
  },
  onShow() {
    if (this.refreshTarget()) agent.warm()
    if (!this._unsubscribe) this._unsubscribe = family.subscribe(() => this.refreshTarget())
  },
  onHide() {
    this._unsubscribe?.()
    this._unsubscribe = null
  },
  onUnload() {
    this.onHide()
    this._sessionId = null
    this._turn = null
  },
  resetChat() {
    this._sessionId = uid()
    this._turn = null
    this.setData({ messages: [], draft: '', photos: [], chatError: '', sending: false, picking: false, scrollTo: '' })
  },
  refreshTarget() {
    try {
      const target = agent.journalTarget()
      if (this._target && !agent.sameBaby(this._target, target)) this.resetChat()
      this._target = target
      this.setData({ babyName: target.name, large: store.load().large, contextError: '' })
      return target
    } catch (e) {
      this.resetChat()
      this._target = null
      this.setData({ babyName: '', contextError: '请先选择宝宝的手记' })
    }
  },
  editDraft(e) { this.setData({ draft: e.detail.value, chatError: '' }) },
  starter(e) {
    if (this.data.sending || this.data.picking) return
    const draft = e.currentTarget.dataset.prompt
    this.setData({ draft, chatError: '' })
    if (draft === photoMeal && !this.data.photos.length) return this.addPhotos()
    return this.send()
  },
  async addPhotos() {
    if (this.data.picking || this.data.sending || this.data.photos.length >= 3) return
    const target = this._target, session = this._sessionId
    this.setData({ picking: true, chatError: '' })
    try {
      const paths = await agent.choosePhotos(3 - this.data.photos.length)
      if (session === this._sessionId && agent.sameBaby(target, this._target))
        this.setData({ photos: [...new Set(this.data.photos.concat(paths))].slice(0, 3) })
    } catch (e) {
      if (session === this._sessionId && !/cancel/i.test(e.errMsg || '')) this.setData({ chatError: '未能选择照片，请稍后重试或检查微信隐私授权' })
    } finally {
      if (session === this._sessionId) this.setData({ picking: false })
    }
  },
  removePhoto(e) {
    if (!this.data.sending) this.setData({ photos: this.data.photos.filter((p) => p !== e.currentTarget.dataset.path) })
  },
  previewPhoto(e) {
    const path = e.currentTarget.dataset.path
    wx.previewImage({ current: path, urls: [path] })
  },
  async send() {
    if (this.data.sending || this.data.picking) return
    const target = this.refreshTarget()
    const { draft, photos } = this.data, message = draft.trim()
    if (!target || (!message && !photos.length)) return
    const turn = {}, now = Date.now()
    this._turn = turn
    this.setData({ sending: true, chatError: '' })
    try {
      const babyContext = { ...agent.babyContext(store.baby(), target.day), familyCode: target.family }
      const images = photos.length ? await agent.imagePayload(photos) : []
      if (this._turn !== turn || !agent.sameBaby(target, this.refreshTarget())) return
      const reply = await agent.chat({ sessionId: this._sessionId, activeBabyId: target.babyId, day: target.day, message, images, babyContext })
      if (this._turn !== turn || !agent.sameBaby(target, this.refreshTarget())) return
      const id = 'reply-' + (++this._serial)
      const actions = (reply.proposedActions || []).map((a, i) => ({
        ...agent.journalCard(a, target, now), id: id + '-' + i
      }))
      const badges = ['已结合宝宝手记']
      if (images.length) badges.push('已识别附图')
      this._sessionId = reply.sessionId || this._sessionId
      const i = this.data.messages.length
      this.setData({
        ['messages[' + i + ']']: { id: 'ask-' + this._serial, role: 'user', text: message, photos },
        ['messages[' + (i + 1) + ']']: { id, role: 'assistant', text: reply.message, badges, actions },
        draft: '', photos: [], scrollTo: id
      })
    } catch (e) {
      if (this._turn === turn) this.setData({ chatError: e.message || '芽芽暂时没能回复，请稍后再试' })
    } finally {
      if (this._turn === turn) {
        this._turn = null
        this.setData({ sending: false })
      }
    }
  },
  commitCard(e) {
    const { message, card } = e.currentTarget.dataset
    const action = this.data.messages[message]?.actions?.[card]
    if (!action || action.committed) return
    try {
      agent.commitAction(action)
      this.setData({ ['messages[' + message + '].actions[' + card + '].committed']: true })
      toast('已记入手记')
    } catch (e) { toast(e.message) }
  }
})
