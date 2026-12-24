const appearance = require('../../utils/appearance')
const reports = require('../../utils/visit-review')
const review = require('../../utils/care-review')
const agent = require('../../utils/agent')
const care = require('../../utils/care')
const workbench = require('../../utils/agent-workbench')
const sessions = require('../../utils/agent-sessions')
const markdown = require('../../utils/markdown')
const { stages } = require('../../utils/agent-stream')
const { art, icon } = require('../../utils/icons')
const { dateKey } = require('../../utils/date')
const { headerTop } = require('../../utils/layout')
const { uid } = require('../../utils/seed')
const store = require('../../utils/store')
const family = require('../../utils/family')
const media = require('../../utils/media')
const recorder = require('../../utils/recorder')

const cardIcons = {weight:icon('chart'),pressure:icon('heart'),report:icon('list'),question:icon('diary')}
for (const key of ['meal', 'growth', 'moment', 'breast', 'bottle', 'sleep', 'poop', 'pee', 'care', 'health', 'inventory'])
  cardIcons[key] = art(key === 'inventory' ? 'pack' : key)
const tools = {
  back: icon('left'),
  newChat: icon('plus'),
  camera: icon('cam'),
  mic: icon('mic'),
  micActive: icon('mic', '#294f3c'),
  keyboard: icon('keyboard'),
  volume: icon('volume', '#28634f'),
  wave: icon('wave', '#814936'),
  stop: icon('stop', '#814936'),
  history: icon('clock'),
  switch: icon('down'),
  lock: icon('shield', '#6e5236')
}
function entryText(value) {
  if (typeof value !== 'string' || !value) return ''
  let text = value
  try { text = decodeURIComponent(value) } catch (_) {}
  return Array.from(text.trim()).slice(0, 60).join('')
}
function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec || 0))
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0')
}
const thinkingFrames = ['·', '··', '···', '✦', '···', '··']
const availableScenarios = workbench.scenarios.map(({ id, title, hint, art }) => ({ id, title, hint, art }))
function render(message) {
  if (message.role === 'user') return message
  return {
    ...message,
    blocks: markdown.blocks(message.text),
    remaining: (message.actions || []).filter((a) => !a.committed && a.selected !== false).length
  }
}
Page({
  ...require('./visits'),
  data: {
    night: appearance.read(),
    top: 0, navHeight: 32, inset: 100, large: false, scene: 'home', babyName: '', ageLabel: '', summary: [],
    babies: [], babyIndex: 0, tools, cardIcons, scenarios: availableScenarios, prompts: [],
    models: workbench.models, currentModel: workbench.models[0],
    thinkingEfforts: workbench.thinkingEfforts, thinkingEffort: 'medium', currentEffort: workbench.thinkingEfforts[2], thinking: true,
    autoSpeak: false, voiceMode: false, recording: false, recordingLabel: '00:00', transcribing: false,
    speakingId: '', speakingLoadingId: '',
    familyCode: '', aiEnabled: true, refreshingAi: false,
    keyboardHeight: 0, inputFocused: false,
    messages: [], draft: '', photos: [], sending: false, picking: false, focusDraft: false,
    sheet: '', history: [], latestDone: -1, activeId: '', contextError: '', chatError: '', scrollTo: '', away: false
  },
  onLoad(options = {}) {
    this._unloaded = false
    if (options.review === '1') this.getOpenerEventChannel?.()?.on('visit', ref => this.receiveVisit(ref))
    this._speechSeq = 0
    this._ttsFiles = new Map()
    this._scene = Object.prototype.hasOwnProperty.call(workbench.scenes, options.scene) ? options.scene : ''
    this._entry = { voice: options.voice === '1', ask: entryText(options.ask) }
    const capsule = wx.getMenuButtonBoundingClientRect?.(), win = wx.getWindowInfo?.()
    this.setData({
      top: capsule?.top || Math.max(0, headerTop() - 32),
      navHeight: capsule?.height || 32,
      inset: capsule?.left && win?.windowWidth ? win.windowWidth - capsule.left + 6 : 100
    })
  },
  back() {
    if (getCurrentPages().length > 1) wx.navigateBack()
    else wx.switchTab({ url: '/pages/home/index' })
  },
  onShow() {
    appearance.apply(this)
    this.setData(workbench.preferences())
    const target = this.refreshTarget()
    if (target) {
      if (this.data.aiEnabled) agent.warm()
      if (family.isLinked(target.family) && !family.hasAiStatus(target.family)) family.sync()
    }
    if (!this._kbListener && wx.onKeyboardHeightChange) {
      this._kbListener = (res) => this.applyKeyboardHeight(res?.height || 0)
      wx.onKeyboardHeightChange(this._kbListener)
    }
    if (!this._unsubscribe) this._unsubscribe = family.subscribe(() => this.refreshTarget())
    this.applyEntry()
    if (this._pendingVisit && target) {
      const ref = this._pendingVisit
      this._pendingVisit = null
      this.receiveVisit(ref)
    }
  },
  // The Home "问芽芽" bar opens straight into voice mode or with its suggested question as a draft.
  applyEntry() {
    const entry = this._entry
    this._entry = null
    if (!entry || !this.data.familyCode || !this.data.aiEnabled || this.data.contextError) return
    if (entry.voice) this.setData({ voiceMode: true, chatError: '' })
    else if (entry.ask && !this.data.draft) this.setData({ voiceMode: false, draft: entry.ask, focusDraft: true, inputFocused: true })
  },
  onReady() { this.measureScroll() },
  onResize() { this.measureScroll() },
  measureScroll() {
    this.createSelectorQuery?.().select('.conversation').boundingClientRect((r) => {
      if (r?.height) this._viewport = r.height
    }).exec()
  },
  onHide() {
    this.cancelVoice()
    this.stopSpeech()
    this.stopThinkingPulse(this._turn)
    this.stopReveal(this._turn)
    if (this._kbListener && wx.offKeyboardHeightChange) wx.offKeyboardHeightChange(this._kbListener)
    this._kbListener = null
    if (this.data.keyboardHeight || this.data.inputFocused || this.data.focusDraft) {
      this.setData({ keyboardHeight: 0, inputFocused: false, focusDraft: false })
    }
    this._unsubscribe?.()
    this._unsubscribe = null
    this.persist()
  },
  onUnload() {
    this._unloaded = true
    this.stop()
    this.onHide()
    this._ttsFiles?.clear()
    this._session = null
  },
  persist() {
    if (!this._session || !this._target || !this._target.enabled || !this._target.history) return
    const { messages, draft, photos } = this.data
    try { sessions.save(this._target, { ...this._session, messages, draft, photos }) }
    catch (_) { this.setData({ chatError: '本机空间不足，对话暂未保存' }) }
  },
  display(thread) {
    this._session = thread
    this._follow = true
    this._scrollTop = 0
    const messages = thread.messages.map(render)
    this.setData({
      source: null, review: null,
      activeId: thread.id, scene: thread.scene, messages,
      latestDone: messages.map((m) => m.state).lastIndexOf('done'),
      draft: thread.draft, photos: thread.photos,
      chatError: '', picking: false, sending: false, focusDraft: false, inputFocused: false,
      sheet: '', history: [], away: false,
      scrollTo: messages.length ? 'msg-bottom' : ''
    })
    this.measureScroll()
  },
  refreshTarget() {
    try {
      const target = agent.journalTarget(), state = store.load(), baby = store.target(state)
      const familyCode = target.family || family.code()
      const aiEnabled = Boolean(familyCode) && target.enabled
      const c = care.current()
      const canReview = Boolean(c.pregnancy && c.owner && aiEnabled && state.viewMode !== 'viewer')
      if (!canReview && (this.data.source || this.data.review)) this.closeSheet()
      if (this.data.source) {
        try { reports.resolve(target, [this.data.source.ref]) } catch (_) { this.closeSheet() }
      }
      const options = [...state.babies,...care.pregnancies()]
      if (this._target?.actor?.startsWith('local-') && family.info().wechatAuth && this._target.family === target.family &&
          this._target.babyId === target.babyId && this._target.scope === target.scope) {
        this._target.actor = target.actor
        if (this._turn) this._turn.target.actor = target.actor
      }
      if (this._target && !agent.sameBaby(this._target,target)) {
        this.cancelVoice()
        this.stopSpeech()
        this._ttsFiles.clear()
      }
      if (!agent.sameBaby(this._target, target)) {
        this.stop()
        this.persist()
        this._target = target
        this.setData({insight:null})
        const book = sessions.read(target), freshScene = this._scene
        this._scene = ''
        const saved = !freshScene && book.threads.find((t) => t.id === book.active)
        const thread = saved || sessions.blank(freshScene || book.scene || 'home')
        if (!freshScene && !saved && book.active) thread.id = book.active
        this.display(thread)
        if (freshScene) this.persist()
      }
      this._target = target
      this.setData({
        familyCode,
        aiEnabled, canReview,
        babyName: target.name,
        babies: options.map((b) => ({ id: b.id, name: b.name })),
        babyIndex: options.findIndex((b) => b.id === target.babyId),
        large: state.large,
        contextError: '',
        pregnant:Boolean(c.pregnancy), keepHistory:target.history,
        scenarios:c.pregnancy ? workbench.pregnancyScenarios.filter(s => target.personal || ['pack','prepare'].includes(s.id)) : availableScenarios,
        ...(c.pregnancy ? { ageLabel:care.gestation(c.pregnancy.due).label, summary:[target.personal ? '本人授权测量' : '仅共享安排'],
          prompts:target.personal ? workbench.scenes.pregnancy : ['产检前还要准备什么？','请核对待产包'] } : workbench.context(baby, this.data.scene))
      })
      return target
    } catch (_) {
      const familyCode = family.code()
      this.stop()
      this._target = null
      this.display(sessions.blank())
      this.setData({
        familyCode,
        aiEnabled: Boolean(familyCode) && family.isAiEnabled(familyCode),
        babyName: '',
        babies: [],
        summary: [],
        prompts: [],
        contextError: familyCode ? '请先选择宝宝的手记' : '请先创建或加入家庭空间'
      })
    }
  },
  goFamilySetup() {
    wx.switchTab({ url: '/pages/mine/index' })
  },
  copyGateCode() {
    if (this.data.familyCode) media.copy(this.data.familyCode, '家庭码已复制')
  },
  async refreshAiStatus() {
    if (this.data.refreshingAi) return
    this.setData({ refreshingAi: true, chatError: '' })
    try {
      await family.sync({ force: true })
      this.refreshTarget()
      if (this.data.aiEnabled) {
        agent.warm()
        media.toast('芽芽 AI 已开启，现在可以提问啦')
      } else {
        media.toast('暂未检测到开通状态，请确认管理员已在后台开启')
      }
    } catch (_) {
      media.toast('网络暂未连接，请稍后重试')
    } finally {
      this.setData({ refreshingAi: false })
    }
  },
  guardAiAccess() {
    if (!this.data.familyCode) {
      media.toast('请先前往「我的」页创建或加入家庭空间')
      return false
    }
    if (!this.data.aiEnabled || !agent.journalTarget().enabled) {
      this.setData({ scrollTo: 'ai-gate-card' })
      media.toast('当前家庭尚未开启芽芽 AI 助手')
      return false
    }
    return true
  },
  openBabySheet() {
    if (this.data.babies.length < 2) return
    this.dismissKeyboard()
    this.setData({ sheet: 'babies' })
  },
  switchBaby(e) {
    const id = e.currentTarget?.dataset?.id
    const baby = id ? this.data.babies.find(b => b.id === id) : this.data.babies[Number(e.detail.value)]
    this.closeSheet()
    if (baby && baby.id !== this._target?.babyId) {
      this.cancelVoice()
      this.stopSpeech()
      care.select(baby.id)
      this.refreshTarget()
    }
  },
  resetChat() {
    if (!this._target) return
    this.cancelVoice()
    this.stopSpeech()
    this.stop()
    this.persist()
    this.display(sessions.blank(this.data.scene))
    this.persist()
  },
  openHistory() {
    if (!this._target?.history || !this.guardAiAccess()) return
    this.persist()
    this.setData({ sheet: 'history', history: sessions.history(this._target) })
  },
  closeSheet() { this.setData({ sheet: '', review: null, source: null }) },
  openModelSheet() {
    this.dismissKeyboard()
    this.setData({ sheet: 'model' })
  },
  openThinkingSheet() {
    this.dismissKeyboard()
    this.setData({ sheet: 'thinking' })
  },
  chooseModel(e) {
    const model = workbench.models.find((m) => m.id === e.currentTarget.dataset.id)
    if (model) this.updatePreferences(model, this.data.thinkingEffort)
  },
  chooseThinkingEffort(e) {
    const id = e.currentTarget.dataset.effort || e.currentTarget.dataset.id
    const effort = workbench.thinkingEfforts.find((item) => item.id === id)
    if (effort) this.updatePreferences(this.data.currentModel, effort.id)
  },
  toggleThinking() {
    const next = this.data.thinkingEffort === 'off' ? 'medium' : 'off'
    this.updatePreferences(this.data.currentModel, next)
  },
  updatePreferences(currentModel, effortOrThinking, autoSpeak = this.data.autoSpeak) {
    const thinkingEffort = workbench.normalizeThinkingEffort(effortOrThinking)
    const currentEffort = workbench.thinkingEfforts.find((e) => e.id === thinkingEffort) || workbench.thinkingEfforts[2]
    const thinking = thinkingEffort !== 'off'
    this.setData({ currentModel, thinkingEffort, currentEffort, thinking, autoSpeak: Boolean(autoSpeak), sheet: '' })
    try { workbench.savePreferences(currentModel.id, thinkingEffort, Boolean(autoSpeak)) }
    catch (_) { this.setData({ chatError: '本机空间不足，模型偏好暂未保存' }) }
  },
  toggleAutoSpeak() {
    const next = !this.data.autoSpeak
    if (!next) this.stopSpeech()
    this.updatePreferences(this.data.currentModel, this.data.thinkingEffort, next)
    media.toast(next ? '已开启回复自动播报' : '已关闭回复自动播报')
  },
  toggleVoiceMode() {
    if (!this.guardAiAccess()) return
    const next = !this.data.voiceMode
    if (!next) this.cancelVoice()
    this.dismissKeyboard()
    this.setData({ voiceMode: next, chatError: '' })
  },
  clearRecordTimer() {
    if (this._recordTimer) {
      clearInterval(this._recordTimer)
      this._recordTimer = null
    }
  },
  async startVoiceRecord() {
    if (this.data.recording || this.data.transcribing || this.data.sending || this.data.picking) return false
    if (!this.guardAiAccess()) return false
    if (!wx.getRecorderManager) {
      this.setData({ chatError: '当前环境不支持语音输入，请切换键盘提问' })
      return false
    }
    if (this._startingVoice) return false
    this._startingVoice = true
    this.stopSpeech()
    try {
      await media.permission()
      if (wx.authorize) await media.call((opts) => wx.authorize(opts), { scope: 'scope.record' })
      if (this._unloaded || !this.data.voiceMode || this.data.recording || this.data.sending) return false
      this._recordStartedSec = 0
      this._recordSession = recorder.start({
        duration: 60000,
        format: 'mp3',
        sampleRate: 16000,
        numberOfChannels: 1,
        encodeBitRate: 48000,
        onStop: (tempFilePath) => this.handleRecordedVoice(tempFilePath),
        onError: () => {
          this.clearRecordTimer()
          this._recordSession = null
          this._voiceAction = ''
          this.setData({ recording: false, recordingLabel: '00:00', chatError: '录音中断，请检查麦克风权限后重试' })
        }
      })
      this.clearRecordTimer()
      this._recordTimer = setInterval(() => {
        this._recordStartedSec = (this._recordStartedSec || 0) + 1
        this.setData({ recordingLabel: formatDuration(this._recordStartedSec) })
      }, 1000)
      this.setData({ recording: true, recordingLabel: '00:00', chatError: '' })
      media.tactile()
      return true
    } catch (_) {
      this.clearRecordTimer()
      this._recordSession = null
      this.setData({ recording: false, recordingLabel: '00:00', chatError: '未能开启麦克风，请允许录音权限后重试' })
      return false
    } finally {
      this._startingVoice = false
    }
  },
  holdVoiceStart() {
    if (this.data.recording || this.data.transcribing || this.data.sending || this.data.picking) return
    this._holdStartAt = Date.now()
    this._suppressVoiceTap = true
    this._voiceAction = 'send'
    void this.startVoiceRecord()
  },
  holdVoiceEnd() {
    if (!this._holdStartAt) return
    const heldMs = Date.now() - this._holdStartAt
    this._holdStartAt = 0
    if (heldMs >= 450 && this.data.recording) {
      this._voiceAction = 'send'
      this._recordSession?.stop()
    }
    setTimeout(() => { this._suppressVoiceTap = false }, 60)
  },
  tapVoiceTalk() {
    if (this._suppressVoiceTap) return
    if (this.data.recording) {
      this._voiceAction = 'send'
      this._recordSession?.stop()
      return
    }
    this._voiceAction = 'send'
    return this.startVoiceRecord()
  },
  voiceToDraft() {
    if (!this.data.recording) return
    this._voiceAction = 'draft'
    this._recordSession?.stop()
  },
  cancelVoice() {
    this._holdStartAt = 0
    this._suppressVoiceTap = false
    this._voiceAction = ''
    this.clearRecordTimer()
    this._recordSession?.cancel()
    this._recordSession = null
    if (this.data.recording) this.setData({ recording: false, recordingLabel: '00:00' })
  },
  async handleRecordedVoice(tempFilePath) {
    this.clearRecordTimer()
    this._recordSession = null
    const action = this._voiceAction || 'send'
    this._voiceAction = ''
    const session = this._session, target = this._target
    if (!tempFilePath) {
      this.setData({ recording: false, recordingLabel: '00:00', chatError: '未录到声音，请再试一次' })
      return
    }
    this.setData({ recording: false, recordingLabel: '00:00', transcribing: true, chatError: '' })
    try {
      const text = await agent.transcribeAudio(tempFilePath)
      if (this._unloaded || session !== this._session || !agent.sameBaby(target, this._target)) return
      this.setData({ transcribing: false })
      if (!text) {
        this.setData({ chatError: '未听清说话内容，请靠近麦克风再试一次' })
        return
      }
      if (action === 'draft' || target.stage === 'pregnancy' || /[，,、].*(奶|睡|尿布|血压)/.test(text)) {
        const nextDraft = this.data.draft ? this.data.draft + ' ' + text : text
        this.setData({ draft: nextDraft, voiceMode: false, focusDraft: true, inputFocused: true })
        this.persist()
        return
      }
      return this.submit(text, this.data.photos, '', undefined, true)
    } catch (e) {
      if (this._unloaded || session !== this._session) return
      const isAiGate = e?.code === 'AI_NOT_ENABLED'
      if (isAiGate) family.setAiEnabled(false, target?.family || this.data.familyCode)
      this.setData({
        transcribing: false,
        ...(isAiGate ? { aiEnabled: false, scrollTo: 'ai-gate-card' } : {}),
        chatError: e?.message || '语音识别失败，请稍后重试'
      })
    }
  },
  stopSpeech() {
    this._speechSeq = (this._speechSeq || 0) + 1
    if (this._speechAudio) {
      const audio = this._speechAudio
      this._speechAudio = null
      try { audio.offCanplay?.() } catch (_) {}
      try { audio.offPlay?.() } catch (_) {}
      try { audio.offEnded?.() } catch (_) {}
      try { audio.offStop?.() } catch (_) {}
      try { audio.offError?.() } catch (_) {}
      try { audio.stop?.() } catch (_) {}
      try { audio.destroy?.() } catch (_) {}
    }
    if (this.data.speakingId || this.data.speakingLoadingId) {
      this.setData({ speakingId: '', speakingLoadingId: '' })
    }
  },
  speakReply(e) {
    const msg = this.data.messages[Number(e.currentTarget.dataset.message)]
    if (!msg || msg.role !== 'assistant' || !msg.text) return
    if (this.data.speakingId === msg.id || this.data.speakingLoadingId === msg.id) {
      this.stopSpeech()
      return
    }
    if (!this.guardAiAccess()) return
    return this.playReplyAudio(msg.id, msg.text)
  },
  async playReplyAudio(replyId, rawText, options = {}) {
    const silentError = Boolean(options.silentError)
    this.stopSpeech()
    if (!wx.createInnerAudioContext) {
      if (!silentError) media.toast('当前环境无法播放语音')
      return
    }
    const seq = this._speechSeq
    if (!this._ttsFiles) this._ttsFiles = new Map()
    let src = this._ttsFiles.get(replyId) || ''
    if (src && agent.hasCachedSpeech && !agent.hasCachedSpeech(src)) {
      this._ttsFiles.delete(replyId)
      src = ''
    }
    if (!src) {
      const plainText = markdown.plain(rawText) || String(rawText || '').trim()
      if (!plainText) {
        if (!silentError) media.toast('暂无可朗读内容')
        return
      }
      this.setData({ speakingLoadingId: replyId })
      try {
        src = await agent.synthesizeSpeech(plainText, replyId)
        if (seq !== this._speechSeq || this._unloaded) return
        this._ttsFiles.set(replyId, src)
      } catch (e) {
        if (seq !== this._speechSeq || this._unloaded) return
        const isAiGate = e?.code === 'AI_NOT_ENABLED'
        if (isAiGate) family.setAiEnabled(false, this.data.familyCode)
        this.setData({
          speakingLoadingId: '',
          ...(isAiGate ? { aiEnabled: false, scrollTo: 'ai-gate-card' } : {})
        })
        if (!silentError) media.toast(e?.message || '语音播报暂不可用，请稍后再试')
        return
      }
    }
    if (seq !== this._speechSeq || this._unloaded) return
    try {
      wx.setInnerAudioOption?.({ obeyMuteSwitch: false, speakerOn: true, fail() {} })
    } catch (_) {}
    const audio = wx.createInnerAudioContext()
    audio.obeyMuteSwitch = false
    this._speechAudio = audio
    let started = false
    const finish = (failed = false, err = null) => {
      if (this._speechAudio !== audio) return
      this._speechAudio = null
      try { audio.offCanplay?.() } catch (_) {}
      try { audio.offPlay?.() } catch (_) {}
      try { audio.offEnded?.() } catch (_) {}
      try { audio.offStop?.() } catch (_) {}
      try { audio.offError?.() } catch (_) {}
      try { audio.destroy?.() } catch (_) {}
      if (!this._unloaded && (this.data.speakingId === replyId || this.data.speakingLoadingId === replyId)) {
        this.setData({ speakingId: '', speakingLoadingId: '' })
      }
      if (failed) {
        this._ttsFiles?.delete(replyId)
        agent.dropCachedSpeech?.(src)
        const detail = err?.errMsg || err?.message || ''
        if (!silentError) {
          media.toast(/10003|10004|file|format|decode/i.test(detail)
            ? '语音文件异常，请再点一次重新合成'
            : '语音播放中断，请重试')
        }
      }
    }
    audio.onPlay?.(() => { started = true })
    audio.onCanplay?.(() => {
      if (!started && this._speechAudio === audio) {
        started = true
        try { audio.play?.() } catch (_) {}
      }
    })
    audio.onEnded?.(() => finish(false))
    audio.onStop?.(() => finish(false))
    audio.onError?.((err) => finish(true, err))
    this.setData({ speakingLoadingId: '', speakingId: replyId })
    audio.src = src
    try {
      audio.play()
    } catch (err) {
      finish(true, err)
    }
  },
  toggleReasoning(e) {
    const i = Number(e.currentTarget.dataset.message), message = this.data.messages[i]
    if (!message?.reasoning) return
    const prefix = 'messages[' + i + ']', open = !message.reasoningOpen
    if (this._turn?.index === i) this._turn.reasoningOpen = open
    this.setData({ [prefix + '.reasoningOpen']: open })
  },
  chooseThread(e) {
    const id = e.currentTarget.dataset.id
    if (id === this.data.activeId) return this.closeSheet()
    this.cancelVoice()
    this.stopSpeech()
    this.stop()
    this.persist()
    const thread = sessions.read(this._target).threads.find((t) => t.id === id)
    if (!thread) return this.closeSheet()
    this.display(thread)
    this.persist()
    this.refreshTarget()
  },
  deleteThread(e) {
    const id = e.currentTarget.dataset.id, target = this._target
    wx.showModal({
      title: '删除这段本机对话？', content: '已经记入的手记会保留。', confirmText: '删除',
      success: ({ confirm }) => {
        if (!confirm || !agent.sameBaby(target, this._target)) return
        if (id === this.data.activeId) { this.stop(); this.display(sessions.blank(this.data.scene)) }
        sessions.remove(target, id)
        this.setData({ sheet: 'history', history: sessions.history(target) })
      }
    })
  },
  onKeyboardHeightChange(e) {
    this.applyKeyboardHeight(e?.detail?.height || 0)
  },
  applyKeyboardHeight(rawHeight) {
    const height = Math.max(0, Math.round(Number(rawHeight) || 0))
    if (height === this.data.keyboardHeight) return
    const patch = { keyboardHeight: height }
    if (height > 0) {
      this._follow = true
      if (this.data.messages.length) {
        patch.away = false
        patch.scrollTo = this.data.scrollTo === 'msg-bottom' ? 'thread-end-a' : 'msg-bottom'
      }
    }
    this.setData(patch, () => this.measureScroll())
  },
  focusInput() {
    if (!this.guardAiAccess()) return
    this.setData({ inputFocused: true })
  },
  editDraft(e) { this.setData({ draft: e.detail.value, chatError: '' }) },
  blurDraft() { this.setData({ focusDraft: false, inputFocused: false, keyboardHeight: 0 }) },
  dismissKeyboard() {
    if (this.data.keyboardHeight > 0 || this.data.inputFocused) {
      wx.hideKeyboard?.()
      this.setData({ keyboardHeight: 0, inputFocused: false, focusDraft: false })
    }
  },
  tapComposerBox() {
    if (!this.data.familyCode || !this.data.aiEnabled) this.guardAiAccess()
  },
  starter(e) {
    if (this.data.sending || this.data.picking) return
    if (!this.guardAiAccess()) return
    const prompt = e.currentTarget.dataset.prompt
    return this.submit(prompt, [])
  },
  async scenario(e) {
    if (this.data.sending || this.data.picking) return
    if (!this.guardAiAccess()) return
    const scenario = (this.data.pregnant ? this.data.scenarios : workbench.scenarios).find((s) => s.id === e.currentTarget.dataset.id)
    if (!scenario) return
    if (scenario.id === 'log') {
      this.cancelVoice()
      this.setData({ voiceMode: false, draft: this.data.draft || scenario.prompt, focusDraft: true, inputFocused: true })
      return
    }
    if (['pack','prepare'].includes(scenario.id)) return this.submit(scenario.prompt,[],scenario.title)
    if (scenario.id === 'routine') return this.submit(scenario.prompt, [], scenario.title, dateKey())
    const paths = await this.pick(scenario.id === 'report' ? 1 : 3)
    if (paths?.length) return this.submit(scenario.prompt, paths, scenario.title)
  },
  async pick(count) {
    if (this.data.picking || this.data.sending || !this._target || count <= 0) return
    const session = this._session
    this.setData({ picking: true, chatError: '' })
    try {
      const paths = await agent.choosePhotos(count)
      if (session === this._session && agent.sameBaby(this._target, agent.journalTarget())) return paths
    } catch (e) {
      if (session === this._session && !/cancel/i.test(e.errMsg || ''))
        this.setData({ chatError: '未能选择照片，请检查微信隐私授权后重试' })
    } finally {
      if (session === this._session) this.setData({ picking: false })
    }
  },
  async addPhotos() {
    if (!this.guardAiAccess()) return
    const paths = await this.pick(3 - this.data.photos.length)
    if (paths) this.setData({ photos: [...new Set(this.data.photos.concat(paths))].slice(0, 3) })
  },
  removePhoto(e) { this.setData({ photos: this.data.photos.filter((p) => p !== e.currentTarget.dataset.path) }) },
  missingPhoto(e) {
    const { message, path } = e.currentTarget.dataset
    const ask = this.data.messages[message]
    if (ask?.role !== 'user' || !ask.photos.includes(path)) return
    this.setData({ ['messages[' + message + '].photos']: ask.photos.filter((p) => p !== path) })
  },
  previewPhoto(e) {
    const path = e.currentTarget.dataset.path
    wx.previewImage({ current: path, urls: e.currentTarget.dataset.urls || [path] })
  },
  send() {
    if (!this.guardAiAccess()) return
    return this.submit(this.data.draft.trim(), this.data.photos, '', undefined, true)
  },
  submit(text, photos, title, day, clearDraft = false, sources) {
    if (this.data.sending || this.data.picking || !this._target || (!text && !photos.length)) return
    if (!this.guardAiAccess()) return
    this.stopSpeech()
    const current = agent.journalTarget()
    if (!agent.sameBaby(this._target, current)) return this.refreshTarget()
    if (sources === undefined && this.data.canReview && !photos.length && reports.requested(text))
      return this.beginReview(text, null, clearDraft)
    const ask = {
      ...(sources?.length ? { sources } : {}),
      id: 'ask-' + uid(), role: 'user', text, photos, photoCount: photos.length, sentAt: Date.now(),
      day: day || (/今天|今日/.test(text) ? dateKey() : current.day)
    }
    const index = this.data.messages.length
    if (!this._session.title) this._session.title = (title || text || '照片提问').slice(0, 24)
    this.setData({
      ['messages[' + index + ']']: ask,
      ...(clearDraft ? { draft: '', photos: [], focusDraft: false } : {})
    })
    this._follow = true
    return this.answer(index + 1, ask)
  },
  async retry(e) {
    if (this.data.sending || this.data.picking) return
    if (!this.guardAiAccess()) return
    const i = Number(e.currentTarget.dataset.message), msg = this.data.messages[i], ask = this.data.messages[i - 1]
    if (!ask || !['failed', 'stopped'].includes(msg?.state)) return
    if (msg.needsPhotos || ask.photos.length < ask.photoCount) {
      const photos = await this.pick(ask.photoCount || 3)
      if (!photos?.length) return
      this.setData({ ['messages[' + (i - 1) + '].photos']: photos, ['messages[' + (i - 1) + '].photoCount']: photos.length })
    }
    return this.answer(i, this.data.messages[i - 1])
  },
  async answer(index, ask) {
    const target = { ...this._target, day: ask.day }
    const { currentModel } = this.data
    const effort = workbench.normalizeThinkingEffort(this.data.thinkingEffort)
    const thinking = effort !== 'off'
    const prefix = 'messages[' + index + ']'
    const turn = {
      target, index, text: '', pendingText: '', reasoning: '', reasoningOpen: false,
      thinkingTick: 0, thinkingTimer: null,
      revealTimer: null, scrollTick: 0,
      stage: ask.photoCount || ask.sources?.some(r => r.includePhoto) ? stages.photo : stages.journal, timer: null
    }
    this._turn = turn
    const replyId = this.data.messages[index]?.id || 'reply-' + uid()
    this.setData({
      [prefix]: {
        id: replyId, role: 'assistant', state: 'pending', stage: turn.stage,
        reasoning: '', reasoningOpen: false, thinkingDots: thinkingFrames[0], text: '', blocks: [], actions: []
      },
      sending: true, chatError: '', ...this.anchor()
    })
    this._session.updated = Date.now()
    this.persist()
    const current = () => this._turn === turn && agent.sameBaby(target, agent.journalTarget())
    try {
      // Let WeChat paint the optimistic pair before file reads, JSON encoding or journal projection.
      if (wx.nextTick) await new Promise((resolve) => wx.nextTick(resolve))
      if (!current()) return
      // Selected reports form an isolated, read-only turn. No other visits, tasks or chat history.
      const { images, message } = ask.sources ? await reports.attachment(target, ask)
        : { images: ask.photos.length ? await agent.imagePayload(ask.photos) : [], message: ask.text }
      if (!current()) return
      if (ask.sources) reports.resolve(target, ask.sources)
      const babyContext = agent.requestContext(target, ask.sources ? '' : ask.text)
      if (ask.sources) babyContext.careScope.history = false
      const request = agent.startChat({
        sessionId: this._session.remoteId || this._session.id,
        activeBabyId: target.babyId,
        day: target.day,
        message,
        images,
        babyContext,
        provider: currentModel.provider,
        model: currentModel.model,
        thinking,
        thinkingEffort: effort
      }, {
        status: (stage) => {
          if (this._turn !== turn || (stage === stages.thinking && !thinking)) return
          turn.stage = stage
          if (stage === stages.thinking && !turn.text && !turn.pendingText) this.startThinkingPulse(turn)
          this.schedulePaint(turn)
        },
        reasoning: (text) => {
          if (this._turn !== turn || !thinking || !text) return
          if (!turn.text && !turn.pendingText) {
            turn.stage = stages.thinking
            this.startThinkingPulse(turn)
          }
          turn.reasoning += text
          this.schedulePaint(turn)
        },
        delta: (text) => {
          if (this._turn !== turn || !text) return
          if (!turn.text && !turn.pendingText) {
            turn.reasoningOpen = false
            this.stopThinkingPulse(turn)
          }
          turn.stage = stages.writing
          turn.pendingText += text
          this.scheduleReveal(turn)
        }
      })
      turn.abort = request.abort
      const reply = await request.promise
      if (!current() || !agent.journalTarget().enabled) return
      this.stopThinkingPulse(turn)
      this.flushPendingText(turn)
      if (typeof reply?.message !== 'string') throw Error('芽芽暂时没能回复，请重试')
      const readOnly = ask.sources || (reply.triage && target.stage === 'pregnancy') || reply.status === 'max_steps'
      const { actions, notice } = readOnly ? { actions: [], notice: '' } :
        agent.replyCards(reply.proposedActions, target, ask.sentAt || Date.now(), replyId, ask.text, ask.photos)
      this._session.remoteId = reply.sessionId || this._session.remoteId
      const answered = workbench.models.find((m) => m.provider === reply.provider && m.model === reply.model)
      const badges = [answered?.label || reply.model || currentModel.label, target.stage === 'pregnancy' ? '孕期档案' : '已结合宝宝手记']
      if (images.length) badges.push(ask.sources ? '已附原图 ' + images.length + ' 张' : '已识别附图')
      const reasoning = thinking ? (turn.reasoning || (typeof reply.reasoning === 'string' ? reply.reasoning : '')) : ''
      this.setData({
        [prefix]: render({
          id: replyId, role: 'assistant', state: 'done', text: reply.message,
          reasoning, reasoningOpen: false, actions, badges, notice,
          followUps: ask.sources ? [] : workbench.followUps(reply.followUps, ask.text, actions, this.data.scene)
        }),
        latestDone: Math.max(index, this.data.latestDone),
        ...this.anchor()
      })
      if (this.data.autoSpeak && reply.message.trim()) {
        void this.playReplyAudio(replyId, reply.message, { silentError: true })
      }
    } catch (e) {
      if (this._turn === turn) {
        this.flushPendingText(turn)
        const isAiGate = e?.code === 'AI_NOT_ENABLED'
        if (isAiGate) family.setAiEnabled(false, target.family)
        this.setData({
          ...(isAiGate ? { aiEnabled: false, scrollTo: 'ai-gate-card' } : {}),
          ...this.streamedFields(turn, false),
          [prefix + '.state']: 'failed',
          [prefix + '.error']: e.message || '回复中断，请重试',
          [prefix + '.needsPhotos']: Boolean(e.needsPhotos)
        })
      }
    } finally {
      this.stopThinkingPulse(turn)
      this.stopReveal(turn)
      if (this._turn === turn) {
        clearTimeout(turn.timer)
        this._turn = null
        this.setData({ sending: false })
        const actual = this.refreshTarget()
        if (agent.sameBaby(target, actual)) this.persist()
      }
    }
  },
  startThinkingPulse(turn) {
    if (!turn || this._turn !== turn || turn.text || turn.pendingText) return
    turn.thinkingTick = ((turn.thinkingTick || 0) + 1) % thinkingFrames.length
    if (turn.thinkingTimer) return
    turn.thinkingTimer = setInterval(() => {
      if (this._turn !== turn || turn.text || turn.pendingText) return this.stopThinkingPulse(turn)
      turn.thinkingTick = ((turn.thinkingTick || 0) + 1) % thinkingFrames.length
      this.schedulePaint(turn)
    }, 420)
  },
  stopThinkingPulse(turn) {
    if (!turn?.thinkingTimer) return
    clearInterval(turn.thinkingTimer)
    turn.thinkingTimer = null
  },
  stopReveal(turn) {
    if (!turn?.revealTimer) return
    clearTimeout(turn.revealTimer)
    turn.revealTimer = null
  },
  flushPendingText(turn) {
    if (!turn) return
    this.stopReveal(turn)
    if (turn.pendingText) {
      turn.text += turn.pendingText
      turn.pendingText = ''
    }
  },
  scheduleReveal(turn) {
    if (!turn || turn.revealTimer) return
    turn.revealTimer = setTimeout(() => {
      turn.revealTimer = null
      if (this._turn !== turn) return
      if (!agent.sameBaby(turn.target, agent.journalTarget())) return this.refreshTarget()
      if (!turn.pendingText) return
      const len = turn.pendingText.length
      let step = len <= 12 ? len : Math.max(6, Math.ceil(len / 5))
      // Avoid splitting closing/opening ** or __ Markdown delimiters mid-pair.
      while (step < len && /[*_#`~\[]/.test(turn.pendingText[step - 1] || '')) step += 1
      const piece = turn.pendingText.slice(0, step)
      turn.pendingText = turn.pendingText.slice(step)
      turn.text += piece
      turn.scrollTick = (turn.scrollTick || 0) + 1
      const shouldAnchor = turn.scrollTick === 1 || piece.includes('\n') || turn.scrollTick % 3 === 0 || !turn.pendingText
      this.setData({ ...this.streamedFields(turn), ...(shouldAnchor ? this.anchor() : {}) })
      if (turn.pendingText) this.scheduleReveal(turn)
    }, 36)
  },
  streamedFields(turn, reasoningOpen = turn.reasoningOpen) {
    const prefix = 'messages[' + turn.index + ']', shown = this.data.messages[turn.index]
    const fields = { [prefix + '.stage']: turn.stage, [prefix + '.reasoningOpen']: reasoningOpen }
    const nextDots = thinkingFrames[(turn.thinkingTick || 0) % thinkingFrames.length]
    if (!turn.text && !turn.pendingText && shown.thinkingDots !== nextDots) fields[prefix + '.thinkingDots'] = nextDots
    if (turn.reasoning !== shown.reasoning) fields[prefix + '.reasoning'] = turn.reasoning
    if (turn.text !== shown.text) {
      fields[prefix + '.text'] = turn.text
      fields[prefix + '.blocks'] = markdown.blocks(turn.text)
    }
    return fields
  },
  schedulePaint(turn) {
    if (turn.timer) return
    turn.timer = setTimeout(() => {
      turn.timer = null
      if (this._turn !== turn) return
      if (!agent.sameBaby(turn.target, agent.journalTarget())) return this.refreshTarget()
      this.setData({ ...this.streamedFields(turn), ...this.anchor() })
    }, 72)
  },
  stop() {
    const turn = this._turn
    if (!turn) return
    this._turn = null
    clearTimeout(turn.timer)
    this.stopThinkingPulse(turn)
    this.flushPendingText(turn)
    turn.abort?.()
    this.setData({ ...this.streamedFields(turn, false), sending: false, ['messages[' + turn.index + '].state']: 'stopped' })
    this.persist()
  },
  anchor() {
    if (!this._follow) return {}
    return { away: false, scrollTo: this.data.scrollTo === 'msg-bottom' ? 'thread-end-a' : 'msg-bottom' }
  },
  scroll(e) {
    const { scrollTop, scrollHeight } = e.detail
    if (scrollTop < this._scrollTop - 2) this._follow = false
    else if (this._viewport && scrollHeight - scrollTop - this._viewport < 40) this._follow = true
    this._scrollTop = scrollTop
    if (this.data.away === this._follow) this.setData({ away: !this._follow })
  },
  jumpToLatest() { this._follow = true; this.setData(this.anchor()) },
  copyReply(e) {
    const msg = this.data.messages[e.currentTarget.dataset.message]
    if (msg?.text) media.copy(markdown.plain(msg.text), '回复已复制')
  },
  insight(e) {
    const target = agent.journalTarget()
    if (!target.enabled || target.stage !== 'baby' || !agent.sameBaby(target,this._target)) return
    const insight = review.insight(target.day,e.currentTarget.dataset.mode)
    this.setData({insight,scrollTo:'insight'})
  },
  inspect(e) {
    const target = agent.journalTarget()
    if (!target.enabled || !agent.sameBaby(target,this._target)) return
    const {mode,day,message,card} = e.currentTarget.dataset
    const value = this.data.insight
    if (mode === 'copy') return media.copy(value.text,'摘要已复制')
    const dest = {key:care.current().key,scope:target.scope,page:'trends',section:'日历',origin:{page:'agent'},day,filter:value?.mode === 'compare' ? '喂养' : ''}
    if (mode === 'handoff' && value?.mode === 'handoff') {
      const fresh = review.insight(value.day,'handoff')
      Object.assign(dest,{page:'meals',section:'任务',day:value.day,draft:fresh})
    }
    if (mode === 'report') {
      const a = this.data.messages[message]?.actions[card]
      if (!target.personal || !agent.sameBaby(a,target) || a.type !== 'report') return
      if (family.hasCareReceipt(a.id)) return media.toast('这条产检单已处理')
      Object.assign(dest,{section:'产检',draft:{...a.fields,mode,proposalId:a.id,time:a.time},day:a.day})
    }
    getApp().globalData.careIntent = dest
    wx.switchTab({url:'/pages/'+dest.page+'/index'})
  },
  changeCard(e) {
    const {message,card,field} = e.currentTarget.dataset
    const msg = this.data.messages[message], a = msg?.actions[card]
    if (msg?.state !== 'done' || !a || a.committed || !agent.sameBaby(a,agent.journalTarget())) return
    let next = {...a,error:''}
    if (field === 'select') next.selected = a.selected === false
    else if (field === 'review') next.reviewed = a.warning
    else next = agent.revise(next,field,e.detail.value)
    const actions = msg.actions.slice()
    actions[card] = next
    this.setData({['messages['+message+']']:render({...msg,actions})})
    this.persist()
  },
  commitCard(e) { this.commit(e.currentTarget.dataset.message, [e.currentTarget.dataset.card]) },
  commitAll(e) {
    const i = e.currentTarget.dataset.message
    this.commit(i, this.data.messages[i].actions.map((_, n) => n))
  },
  commit(index, indices) {
    const msg = this.data.messages[index]
    if (msg?.state !== 'done') return
    let count = 0, error = ''
    const actions = msg.actions.slice()
    for (const i of indices) {
      const action = actions[i]
      if (!action || action.committed || action.selected === false) continue
      try {
        agent.commitAction(action)
        actions[i] = { ...action, committed: true }
        count++
      } catch (e) {
        error = e.message
        actions[i] = {...action,error,warning:agent.sameBaby(action,agent.journalTarget()) ? review.warning(action) : ''}
      }
    }
    this.setData({
      ['messages[' + index + ']']: render({...msg,actions}), insight:null
    })
    this.persist()
    this.refreshTarget()
    if (error || count) media.toast(error || (count === 1 ? '已记入手记' : '已记入 ' + count + ' 项手记'))
  }
})
