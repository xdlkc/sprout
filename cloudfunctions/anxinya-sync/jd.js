const https = require('https')
const hosts = new Set([
  '3.cn',
  'u.jd.com',
  'item.m.jd.com',
  'item.jd.com',
  'item.m.jd.hk',
  'm.jd.com',
  'mitem.jd.com',
  'union-click.jd.com',
  'pro.m.jd.com'
])
function allowed(raw, base) {
  const u = new URL(raw, base)
  if (
    !hosts.has(u.hostname) ||
    u.username ||
    u.password ||
    u.port ||
    !['http:', 'https:'].includes(u.protocol)
  )
    throw Error('非京东商品链接')
  u.protocol = 'https:'
  return u
}
function request(url, timeout) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      { headers: { 'Accept-Encoding': 'identity', 'User-Agent': 'Mozilla/5.0 (iPhone)' } },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          resolve({ location: res.headers.location })
          res.destroy()
          return
        }
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (part) => {
          body += part
          if (body.length >= 98304) {
            resolve({ body })
            res.destroy()
          }
        })
        res.on('end', () => resolve({ body }))
        res.on('error', reject)
      }
    )
    const timer = setTimeout(() => req.destroy(Error('timeout')), timeout)
    req.on('error', reject)
    req.on('close', () => clearTimeout(timer))
  })
}
async function resolveJdProduct(raw, fetch = request) {
  let url,
    sku = '',
    title = ''
  const deadline = Date.now() + 2500
  try {
    url = allowed(raw)
    for (let n = 0; n < 5 && Date.now() < deadline; n++) {
      const match = url.href.match(/(?:\/(?:product\/)?|[?&](?:wareId|sku)=)(\d{6,16})(?=\.html|[&#/]|$)/i)
      if (match) sku = match[1]
      const page = await fetch(url, Math.max(1, deadline - Date.now()))
      if (page.location) {
        url = allowed(page.location, url)
        continue
      }
      const body = page.body || ''
      const header =
        body.match(/<meta\s+[^>]*(?:property|name)=["']og:title["'][^>]*content=["']([^"']+)["']/i) ||
        body.match(/<title[^>]*>([^<]+)<\/title>/i)
      if (!sku) sku = (body.match(/["'](?:skuId|wareId)["']\s*:\s*["']?(\d{6,16})(?!\d)/i) || [])[1] || ''
      if (header)
        title = header[1]
          .replace(/\s*[-【]\s*京东.*$/, '')
          .replace(/&amp;/g, '&')
          .trim()
          .slice(0, 120)
      break
    }
  } catch (_) {
    /* Short links remain usable offline or when JD requires login. */
  }
  return { sku, title, url: sku ? 'https://item.jd.com/' + sku + '.html' : '' }
}
module.exports = { resolveJdProduct }
