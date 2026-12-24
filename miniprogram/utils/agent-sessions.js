const { uid } = require('./seed')
const { dateKey, timeKey, shift } = require('./date')

const maxThreads = 20, maxMessages = 32, byteBudget = 256 * 1024
function key(target) {
  if (!target?.family || !target.babyId) throw Error('请选择宝宝手记')
  if (!target.actor || !target.stage) throw Error('请确认会话归属')
  return 'anxinya.agent.v2.scoped.' + [target.family,target.actor,target.stage,target.babyId,target.scope].map(encodeURIComponent).join('/')
}
function read(target) {
  if (!target.history || !target.enabled) return { active:'',threads:[] }
  const value = wx.getStorageSync(key(target))
  return Array.isArray(value?.threads) ? value : { active: '', threads: [] }
}
function blank(scene = 'home') {
  return { id: uid(), scene, title: '', updated: Date.now(), messages: [], draft: '', photos: [] }
}
function localPhotos(paths = []) {
  return paths.filter((p) => typeof p === 'string' && p.length <= 512 &&
    /^(?:wxfile:\/\/|https?:\/\/(?:tmp|usr|store)\/|\/(?!\/))/.test(p)).slice(0, 3)
}
function compact(message) {
  const { id, role, day, sentAt, photoCount, photos, state, actions, badges, followUps, error, needsPhotos } = message
  const text = (message.text || '').slice(0, role === 'user' ? 8000 : 24000)
  if (role === 'user') return { id, role, text, day, sentAt, photos: localPhotos(photos), photoCount,
    ...(message.sources ? { sources: message.sources } : {}) }
  return { id, role, text, state: state === 'pending' ? 'stopped' : state,
    reasoning: (message.reasoning || '').slice(0, 24000), reasoningOpen: false,
    badges, actions: (actions || []).slice(), followUps, error, needsPhotos, notice: message.notice }
}
function size(v) {
  // Three bytes per UTF-16 code unit is a conservative upper bound for UTF-8 storage.
  return JSON.stringify(v).length * 3
}
function save(target, thread) {
  if (!target.history || !target.enabled) return
  const book = read(target)
  const latest = { ...thread, draft: thread.draft.slice(0, 8000), photos: localPhotos(thread.photos), messages: thread.messages.slice(-maxMessages).map(compact) }
  while (latest.messages.length > 2 && size(latest) > byteBudget) latest.messages.splice(0, 2)
  const keep = latest.messages.length || latest.draft || latest.photos.length
  book.threads = book.threads.filter((t) => t.id !== thread.id)
  if (keep) book.threads.push(latest)
  book.threads.sort((a, b) => b.updated - a.updated || Number(b.id === latest.id) - Number(a.id === latest.id))
  book.active = thread.id
  book.scene = thread.scene
  book.threads = book.threads.slice(0, maxThreads)
  while (book.threads.length > 1 && size(book) > byteBudget) {
    const last = book.threads.length - 1
    book.threads.splice(book.threads[last].id === thread.id ? last - 1 : last, 1)
  }
  // A single turn with many unusually large proposals can itself exceed the budget.
  const last = latest.messages[latest.messages.length - 1]
  if (last?.role === 'assistant' && size(book) > byteBudget) {
    last.text = last.text.slice(0, 12000)
    last.notice = '这段回复较长，本机仅保留部分内容。'
    while (last.actions.length && size(book) > byteBudget) last.actions.pop()
  }
  wx.setStorageSync(key(target), book)
}
function remove(target, id) {
  const book = read(target)
  book.threads = book.threads.filter((t) => t.id !== id)
  if (book.active === id) book.active = ''
  wx.setStorageSync(key(target), book)
}
function history(target, now = Date.now()) {
  return read(target).threads.map(({ id, title, draft, updated, messages }) => {
    const day = dateKey(updated)
    const when = day === dateKey(now) ? '今天' : day === shift(dateKey(now), -1) ? '昨天' : day
    return { id, title: title || draft.slice(0, 24) || '照片草稿', when: when + ' ' + timeKey(updated), count: messages.length }
  })
}
module.exports = { key, blank, read, save, remove, history }
