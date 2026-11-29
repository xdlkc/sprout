const agent = require('../../utils/agent')
const store = require('../../utils/store')
const family = require('../../utils/family')
const { toast } = require('../../utils/media')

const feeding = '分析今日喂养与睡眠'
const photoMeal = '拍照识别这顿月子餐并入账'
const growth = '解读宝宝生长曲线'
const pump = '吸奶器与亲喂怎么安排'
const starters = {
  home: [feeding, pump, photoMeal, growth],
  meals: [photoMeal, '估算今天月子餐的蛋白质、铁、钙和膳食纤维', '结合六餐记录给我哺乳期饮食建议'],
  growth: [growth, '结合近期喂养解读体重变化', '整理这次儿保的实测数据']
}
const emptyPanels = { skills: [], skillDoc: null, memoryDocs: [], hits: [], query: '', searched: false, revisions: [] }

Page({
  data: {
    large: false, babyName: '', day: '', contextError: '', prompts: [], draft: '', photos: [],
    messages: [], sending: false, picking: false, chatError: '', scrollTo: '',
    connected: false, connecting: false, provider: '', model: '', providerLabel: '选择模型',
    providers: [], models: [], settings: false, pane: 'models', configBusy: false,
    tabs: [{ id: 'models', name: '模型' }, { id: 'skills', name: 'Skills' },
      { id: 'memory', name: '记忆' }, { id: 'evolution', name: '自进化' }],
    endpointDraft: '', tokenDraft: '', dirty: false, connectionError: '', feedback: '',
    panelBusy: false, panelError: '', ...emptyPanels
  },
  onLoad(options = {}) {
    this._serial = 0
    this._read = 0
    const scene = ['meals', 'growth'].includes(options.scene) ? options.scene : 'home'
    this.setData({ prompts: starters[scene], draft: scene === 'growth' ? growth : '' })
    try { this._config = agent.loadConnection() }
    catch (_) { this._config = { endpoint: agent.DEFAULT_ENDPOINT, token: '' } }
    this.connect()
  },
  onShow() {
    this.refreshTarget()
    if (!this._unsubscribe) this._unsubscribe = family.subscribe(() => this.refreshTarget())
  },
  onHide() {
    this._unsubscribe?.()
    this._unsubscribe = null
  },
  onUnload() {
    this.onHide()
    this._config = null
    this._turn = null
    this._read++
  },
  resetChat() {
    this._sessionId = ''
    this._turn = null
    this.setData({ messages: [], draft: '', photos: [], chatError: '', sending: false, scrollTo: '' })
  },
  refreshTarget() {
    try {
      const target = agent.journalTarget()
      if (this._target && !agent.sameBaby(this._target, target)) this.resetChat()
      this._target = target
      this.setData({ babyName: target.name, day: target.day, large: store.load().large, contextError: '' })
      return target
    } catch (e) {
      this.resetChat()
      this._target = null
      this.setData({ babyName: '', day: '', contextError: e.message })
    }
  },
  connect() {
    if (this._connecting) return this._connecting
    const config = this._config
    this.setData({ connecting: true, connectionError: '' })
    this._connecting = (async () => {
      try {
        const health = await agent.request(config, '/health')
        if (!health.ok || health.service !== 'anxinya-harness' || health.runtime !== 'rust')
          throw Error('该地址没有返回安心芽 Rust Harness 健康状态')
        const view = agent.providerView(await agent.request(config, agent.api + 'providers'))
        if (config !== this._config) return false
        this.setData({ ...view, connected: true })
        return true
      } catch (e) {
        if (config === this._config) this.setData({ connected: false, connectionError: e.message })
        return false
      } finally {
        if (config === this._config) {
          this._connecting = null
          this.setData({ connecting: false })
        }
      }
    })()
    return this._connecting
  },
  openSettings() {
    this.setData({ settings: true, pane: 'models', endpointDraft: this._config.endpoint,
      tokenDraft: this._config.token, dirty: false, feedback: '', panelError: '' })
  },
  closeSettings() {
    this._read++
    this.setData({ settings: false, tokenDraft: '', panelBusy: false })
  },
  showError(field, e) {
    const patch = { [field]: e.message }
    if (e.disconnected) Object.assign(patch, { connected: false, connectionError: e.message })
    this.setData(patch)
  },
  editConnection(e) {
    const field = e.currentTarget.dataset.field, value = e.detail.value
    const patch = { [field]: value, dirty: true }
    if (field === 'endpointDraft' && value !== this._config.endpoint && this.data.tokenDraft === this._config.token)
      patch.tokenDraft = ''
    this.setData(patch)
  },
  async saveEndpoint() {
    if (this.data.sending || this.data.configBusy) return
    try {
      const next = agent.saveConnection(this.data.endpointDraft, this.data.tokenDraft)
      if (next.endpoint !== this._config.endpoint || next.token !== this._config.token) this.resetChat()
      this._config = next
      this._connecting = null
      this._read++
      this.setData({ ...emptyPanels, dirty: false, endpointDraft: next.endpoint, connected: false,
        provider: '', model: '', providerLabel: '选择模型', providers: [], models: [], feedback: '', panelError: '' })
      await this.connect()
    } catch (e) { this.setData({ panelError: e.message }) }
  },
  async modelCommand(path, method, fields) {
    if (this.data.configBusy || this.data.dirty || this.data.sending) return
    const config = this._config
    this.setData({ configBusy: true, feedback: '', panelError: '' })
    try {
      if (!this.data.connected && !(await this.connect())) return
      const v = await agent.request(config, agent.api + 'providers/' + path, method, fields)
      if (config !== this._config) return
      if (path === 'ping') {
        if (!v.ok) throw Error(v.error || '模型暂时不可用')
        this.setData({ feedback: '模型已响应 · ' + v.latencyMs + ' ms' })
      } else {
        this.setData({ ...agent.providerView(v), feedback: path === 'sync-loom' ? '已同步 Loom 模型' : '已切换模型' })
      }
    } catch (e) {
      if (config === this._config) this.showError('panelError', e)
    } finally {
      if (config === this._config) this.setData({ configBusy: false })
    }
  },
  selectModel(e) {
    const { provider, model } = e.currentTarget.dataset
    return this.modelCommand('config', 'PUT', { defaultProvider: provider, defaultModel: model })
  },
  syncModels() { return this.modelCommand('sync-loom', 'POST') },
  pingModel() { return this.modelCommand('ping', 'POST', this.data.model ? { provider: this.data.provider, model: this.data.model } : {}) },
  async readPane(load) {
    const key = ++this._read
    this.setData({ panelBusy: true, panelError: '' })
    try {
      const patch = await load(this._config)
      if (this._read === key) this.setData(patch)
    } catch (e) {
      if (this._read === key) this.showError('panelError', e)
    } finally {
      if (this._read === key) this.setData({ panelBusy: false })
    }
  },
  selectPane(e) {
    const pane = e.currentTarget.dataset.pane
    this._read++
    this.setData({ pane, skillDoc: null, panelError: '', panelBusy: false })
    if (pane === 'skills') return this.readPane(async (c) => ({ skills: await agent.request(c, agent.api + 'skills') }))
    if (pane === 'memory') return this.readPane(async (c) => {
      const docs = await agent.request(c, agent.api + 'memory')
      return { memoryDocs: ['USER.md', 'MEMORY.md'].map((name) => ({ name, content: docs[name] })) }
    })
    if (pane === 'evolution') return this.readPane(async (c) => ({
      revisions: agent.revisions(await agent.request(c, agent.api + 'evolution'))
    }))
  },
  viewSkill(e) {
    const name = e.currentTarget.dataset.name
    return this.readPane(async (c) => ({ skillDoc: await agent.request(c, agent.api + 'skills/' + encodeURIComponent(name)) }))
  },
  closeSkill() { this.setData({ skillDoc: null }) },
  editQuery(e) { this.setData({ query: e.detail.value, searched: false, hits: [] }) },
  searchMemory() {
    const q = this.data.query.trim()
    if (q) return this.readPane(async (c) => {
      const hits = await agent.request(c, agent.api + 'memory/search?q=' + encodeURIComponent(q))
      return this.data.query.trim() === q ? { hits: hits.map((hit, id) => ({ id, summary: hit.summary })), searched: true } : {}
    })
  },
  rollback(e) {
    const id = e.currentTarget.dataset.id
    if (this.data.panelBusy || !this.data.revisions.some((r) => r.id === id && r.canRollback)) return
    return this.readPane(async (c) => {
      await agent.request(c, agent.api + 'evolution/' + id + '/rollback', 'POST')
      return { revisions: agent.revisions(await agent.request(c, agent.api + 'evolution')) }
    })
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
    const target = this._target
    this.setData({ picking: true, chatError: '' })
    try {
      const paths = await agent.choosePhotos(3 - this.data.photos.length)
      if (this._config && agent.sameBaby(target, this._target))
        this.setData({ photos: [...new Set(this.data.photos.concat(paths))].slice(0, 3) })
    } catch (e) {
      if (this._config && !/cancel/i.test(e.errMsg || '')) this.setData({ chatError: e.message || '未能选择照片，请检查微信隐私授权' })
    } finally {
      if (this._config) this.setData({ picking: false })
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
    if (this.data.sending || this.data.configBusy || this.data.picking) return
    const target = this.refreshTarget()
    const { draft, photos } = this.data, message = draft.trim()
    if (!target || (!message && !photos.length)) return
    const turn = {}, now = Date.now(), config = this._config
    this._turn = turn
    this.setData({ sending: true, chatError: '' })
    try {
      const babyContext = agent.babyContext(store.baby(), target.day)
      if (!this.data.connected && !(await this.connect())) throw Error(this.data.connectionError)
      const images = photos.length ? await agent.imagePayload(photos) : []
      if (this._turn !== turn || !agent.sameBaby(target, this.refreshTarget())) return
      const payload = { message, images, babyContext,
        provider: this.data.provider, model: this.data.model }
      if (this._sessionId) payload.sessionId = this._sessionId
      const reply = await agent.request(config, agent.api + 'chat', 'POST', payload)
      if (this._turn !== turn || !agent.sameBaby(target, this.refreshTarget())) return
      if (typeof reply.message !== 'string') throw Error('Harness 回复格式异常')
      const id = 'reply-' + (++this._serial)
      const actions = (reply.proposedActions || []).map((a, i) => ({
        ...agent.journalCard(a, target, now), id: id + '-' + i
      }))
      this._sessionId = reply.sessionId
      const i = this.data.messages.length
      this.setData({
        ['messages[' + i + ']']: { id: 'ask-' + this._serial, role: 'user', text: message, photos },
        ['messages[' + (i + 1) + ']']: { id, role: 'assistant', text: reply.message, badges: agent.traceBadges(reply.trace), actions },
        draft: '', photos: [], scrollTo: id
      })
    } catch (e) {
      if (this._turn === turn) this.showError('chatError', e)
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
