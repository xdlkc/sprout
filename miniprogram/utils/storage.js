// Commit the manifest last. A quota error or interrupted write leaves the last journal intact.
const HEAD = 'anxinya.journal.v1'
const CHUNK = 60000
function read(head = HEAD) {
  const manifest = wx.getStorageSync(head)
  if (!manifest) return null
  if (!Array.isArray(manifest.keys)) throw Error('本机手记索引无法读取')
  const body = manifest.keys
    .map((key) => {
      const part = wx.getStorageSync(key)
      if (typeof part !== 'string' || !part) throw Error('本机手记数据不完整')
      return part
    })
    .join('')
  return JSON.parse(body)
}
function removeQuietly(key) {
  try {
    wx.removeStorageSync(key)
  } catch (_) {
    /* The next write can reuse this slot. */
  }
}
function write(state, head = HEAD) {
  const old = (wx.getStorageSync(head) || {}).keys || []
  const body = JSON.stringify(state)
  const keys = []
  const written = []
  try {
    for (let start = 0; start < body.length; start += CHUNK) {
      const i = keys.length
      const chunk = body.slice(start, start + CHUNK)
      if (old[i] && wx.getStorageSync(old[i]) === chunk) {
        keys.push(old[i])
        continue
      }
      const base = head + '.' + i + '.'
      const key = base + (old[i] === base + 'a' ? 'b' : 'a')
      wx.setStorageSync(key, chunk)
      written.push(key)
      keys.push(key)
    }
    wx.setStorageSync(head, { keys })
  } catch (error) {
    written.forEach(removeQuietly)
    throw Error('保存失败，请检查本机存储空间后重试')
  }
  old.filter((key) => !keys.includes(key)).forEach(removeQuietly)
}
function remove(head) {
  const manifest = wx.getStorageSync(head)
  if (manifest) {
    wx.removeStorageSync(head)
    manifest.keys.forEach(removeQuietly)
  }
}
module.exports = { read, write, remove }
