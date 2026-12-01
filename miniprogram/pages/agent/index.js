const agent = require('../../utils/agent')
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

const cardIcons = {}
for (const key of ['meal', 'growth', 'moment', 'breast', 'bottle', 'sleep', 'poop', 'pee', 'care', 'health', 'inventory'])
  cardIcons[key] = art(key === 'inventory' ? 'pack' : key)
const tools = {
  back: icon('left'),
  newChat: icon('plus'),
  camera: icon('cam'),
  history: icon('clock'),
  switch: icon('down'),
  lock: icon('shield', '#6e5236')
}
const availableScenarios = workbench.scenarios.map(({ id, title, hint, art }) => ({ id, title, hint, art }))
function render(message) {
  if (message.role === 'user') return message
  return {
    ...message,
    blocks: markdown.blocks(message.text),
    remaining: (message.actions || []).filter((a) => !a.committed).length
  }
}
Page({
  data: {
    top: 0, navHeight: 32, inset: 100, large: false, scene: 'home', babyName: '', ageLabel: '', summary: [],
    babies: [], babyIndex: 0, tools, cardIcons, scenarios: availableScenarios, prompts: [],
    models: workbench.models, currentModel: workbench.models[0],
    thinkingEfforts: workbench.thinkingEfforts, thinkingEffort: 'medium', currentEffort: workbench.thinkingEfforts[2], thinking: true,
    familyCode: '', aiEnabled: true, refreshingAi: false,
    keyboardHeight: 0, inputFocused: false,
    messages: [], draft: '', photos: [], sending: false, picking: false, focusDraft: false,
    sheet: '', history: [], latestDone: -1, activeId: '', contextError: '', chatError: '', scrollTo: '', away: false
  },
  onLoad(options = {}) {
    this._scene = Object.prototype.hasOwnProperty.call(workbench.scenes, options.scene) ? options.scene : ''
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
  },
  onReady() { this.measureScroll() },
  onResize() { this.measureScroll() },
  measureScroll() {
    this.createSelectorQuery?.().select('.conversation').boundingClientRect((r) => {
      if (r?.height) this._viewport = r.height
    }).exec()
  },
  onHide() {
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
    this.stop()
    this.onHide()
    this._session = null
  },
  persist() {
    if (!this._session || !this._target) return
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
      const target = agent.journalTarget(), state = store.load(), baby = store.baby(state)
      const familyCode = target.family || family.code()
      const aiEnabled = Boolean(familyCode) && family.isAiEnabled(familyCode)
      if (!agent.sameBaby(this._target, target)) {
        this.stop()
        this.persist()
        this._target = target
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
        aiEnabled,
        babyName: target.name,
        babies: state.babies.map((b) => ({ id: b.id, name: b.name })),
        babyIndex: state.babies.findIndex((b) => b.id === target.babyId),
        large: state.large,
        contextError: '',
        ...workbench.context(baby, this.data.scene)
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
    wx.switchTab({ url: '/pages/home/index' })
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
      media.toast('请先前往首页创建或加入家庭空间')
      return false
    }
    if (!this.data.aiEnabled) {
      this.setData({ scrollTo: 'ai-gate-card' })
      media.toast('当前家庭尚未开启芽芽 AI 助手')
      return false
    }
    return true
  },
  switchBaby(e) {
    const baby = this.data.babies[Number(e.detail.value)]
    if (baby && baby.id !== this._target?.babyId) {
      store.switchBaby(baby.id)
      this.refreshTarget()
    }
  },
  resetChat() {
    if (!this._target) return
    this.stop()
    this.persist()
    this.display(sessions.blank(this.data.scene))
    this.persist()
  },
  openHistory() {
    if (!this._target) return
    this.persist()
    this.setData({ sheet: 'history', history: sessions.history(this._target) })
  },
  closeSheet() { this.setData({ sheet: '' }) },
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
  updatePreferences(currentModel, effortOrThinking) {
    const thinkingEffort = workbench.normalizeThinkingEffort(effortOrThinking)
    const currentEffort = workbench.thinkingEfforts.find((e) => e.id === thinkingEffort) || workbench.thinkingEfforts[2]
    const thinking = thinkingEffort !== 'off'
    this.setData({ currentModel, thinkingEffort, currentEffort, thinking, sheet: '' })
    try { workbench.savePreferences(currentModel.id, thinkingEffort) }
    catch (_) { this.setData({ chatError: '本机空间不足，模型偏好暂未保存' }) }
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
    const scenario = workbench.scenarios.find((s) => s.id === e.currentTarget.dataset.id)
    if (!scenario) return
    if (scenario.id === 'log') {
      this.setData({ draft: this.data.draft || scenario.prompt, focusDraft: true, inputFocused: true })
      return
    }
    if (scenario.id === 'routine') return this.submit(scenario.prompt, [], scenario.title, dateKey())
    const paths = await this.pick(3)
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
  submit(text, photos, title, day, clearDraft = false) {
    if (this.data.sending || this.data.picking || !this._target || (!text && !photos.length)) return
    if (!this.guardAiAccess()) return
    const current = agent.journalTarget()
    if (!agent.sameBaby(this._target, current)) return this.refreshTarget()
    const ask = {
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
      target, index, text: '', reasoning: '', reasoningOpen: false,
      stage: ask.photoCount ? stages.photo : stages.journal, timer: null
    }
    this._turn = turn
    const replyId = this.data.messages[index]?.id || 'reply-' + uid()
    this.setData({
      [prefix]: {
        id: replyId, role: 'assistant', state: 'pending', stage: turn.stage,
        reasoning: '', reasoningOpen: false, text: '', blocks: [], actions: []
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
      const images = ask.photos.length ? await agent.imagePayload(ask.photos) : []
      if (!current()) return
      const babyContext = { ...agent.babyContext(store.baby(), target.day), familyCode: target.family }
      const request = agent.startChat({
        sessionId: this._session.remoteId || this._session.id,
        activeBabyId: target.babyId,
        day: target.day,
        message: ask.text,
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
          this.schedulePaint(turn)
        },
        reasoning: (text) => {
          if (this._turn !== turn || !thinking || !text) return
          if (!turn.text) {
            turn.stage = stages.thinking
            if (!turn.reasoning) turn.reasoningOpen = true
          }
          turn.reasoning += text
          this.schedulePaint(turn)
        },
        delta: (text) => {
          if (this._turn !== turn || !text) return
          if (!turn.text) turn.reasoningOpen = false
          turn.stage = stages.writing
          turn.text += text
          this.schedulePaint(turn)
        }
      })
      turn.abort = request.abort
      const reply = await request.promise
      if (!current()) return
      if (typeof reply?.message !== 'string') throw Error('芽芽暂时没能回复，请重试')
      const { actions, notice } = agent.replyCards(reply.proposedActions, target, ask.sentAt || Date.now(), replyId)
      this._session.remoteId = reply.sessionId || this._session.remoteId
      const answered = workbench.models.find((m) => m.provider === reply.provider && m.model === reply.model)
      const badges = [answered?.label || reply.model || currentModel.label, '已结合宝宝手记']
      if (images.length) badges.push('已识别附图')
      const reasoning = thinking ? (turn.reasoning || (typeof reply.reasoning === 'string' ? reply.reasoning : '')) : ''
      this.setData({
        [prefix]: render({
          id: replyId, role: 'assistant', state: 'done', text: reply.message,
          reasoning, reasoningOpen: false, actions, badges, notice,
          followUps: workbench.followUps(reply.followUps, ask.text, actions, this.data.scene)
        }),
        latestDone: Math.max(index, this.data.latestDone),
        ...this.anchor()
      })
    } catch (e) {
      if (this._turn === turn) {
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
      if (this._turn === turn) {
        clearTimeout(turn.timer)
        this._turn = null
        this.setData({ sending: false })
        const actual = this.refreshTarget()
        if (agent.sameBaby(target, actual)) this.persist()
      }
    }
  },
  streamedFields(turn, reasoningOpen = turn.reasoningOpen) {
    const prefix = 'messages[' + turn.index + ']', shown = this.data.messages[turn.index]
    const fields = { [prefix + '.stage']: turn.stage, [prefix + '.reasoningOpen']: reasoningOpen }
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
      if (!action || action.committed) continue
      try {
        agent.commitAction(action)
        actions[i] = { ...action, committed: true }
        count++
      } catch (e) { error = e.message }
    }
    this.setData({
      ['messages[' + index + '].actions']: actions,
      ['messages[' + index + '].remaining']: actions.filter((a) => !a.committed).length
    })
    this.persist()
    this.refreshTarget()
    if (error || count) media.toast(error || (count === 1 ? '已记入手记' : '已记入 ' + count + ' 项手记'))
  }
})
