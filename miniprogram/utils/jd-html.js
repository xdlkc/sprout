const hosts = new Set([
  '3.cn', 'u.jd.com', 'item.m.jd.com', 'item.jd.com', 'item.m.jd.hk', 'm.jd.com',
  'mitem.jd.com', 'union-click.jd.com', 'pro.m.jd.com', 'wqs.jd.com', 'wq.jd.com'
])
const skuPattern = /(?:\/(?:product\/)?|[?&](?:wareId|sku)=)(\d{6,16})(?=\.html|[&#/?]|$)/i
const skuOf = (url) => (url.match(skuPattern) || [])[1] || ''
const canonical = (sku) => /^\d{6,16}$/.test(sku) ? 'https://item.jd.com/' + sku + '.html' : ''
const mobile = (sku) => 'https://item.m.jd.com/product/' + sku + '.html'

// The Mini Program logic layer does not always provide the browser URL constructor.
function allowed(raw, base) {
  let url = String(raw || '').trim()
  if (!url || /[\s\\\u0000-\u001f]/.test(url)) return ''
  if (base && !/^[a-z][\w+.-]*:/i.test(url)) {
    if (url.startsWith('//')) url = 'https:' + url
    else if (url.startsWith('/')) url = base.match(/^https:\/\/[^/]+/)[0] + url
    else if (/^[?#]/.test(url)) url = base.split(/[?#]/)[0] + url
    else url = base.split(/[?#]/)[0].replace(/\/[^/]*$/, '/') + url
  }
  const match = url.match(/^https?:\/\/([a-z\d.-]+)(?=[/?#]|$)(.*)$/i)
  if (!match || !hosts.has(match[1].toLowerCase())) return ''
  const path = match[2]
  return 'https://' + match[1].toLowerCase() + (path.startsWith('/') ? path : '/' + path)
}

function cleanTitle(raw) {
  const title = raw
    .replace(/\s*【[^】]*(?:图片|价格|品牌|评论|行情|报价|评测|正品|导购|参数)[^】]*】\s*/g, ' ')
    .replace(/\s*[-—_|｜【]\s*京东.*$/i, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
  return /^(?:京东(?:商城)?(?:\s*[（(]?\s*JD\.COM\s*[)）]?)?|京东登录|京东安全验证|JD\.COM|30[12378](?:\s+.*)?|(?:正在|页面)?跳转中?[….\s]*)$/i.test(title)
    ? '' : title
}
function titleOf(body) {
  const meta = {}
  for (const tag of body.match(/<meta\b[^>]*>/gi) || []) {
    const key = tag.match(/\s(?:name|property)\s*=\s*(["'])(og:title|keywords)\1/i)
    const value = key && tag.match(/\scontent\s*=\s*(["'])([\s\S]*?)\1/i)
    if (value) meta[key[2].toLowerCase()] = value[2]
  }
  const title = (body.match(/<title\b[^>]*>([^<]*)<\/title>/i) || [])[1] || ''
  return cleanTitle(title) || cleanTitle(meta['og:title'] || '') ||
    cleanTitle((meta.keywords || '').replace(/\s*[,，]\s*京东\s*$/, ''))
}
function bodyRedirect(body) {
  const js = body.match(/(?:\blocation(?:\.href)?\s*=|\blocation\.(?:replace|assign)\s*\()\s*["']([^"']+)["']/i)
  const refresh = body.match(/<meta\b[^>]*http-equiv\s*=\s*["']refresh["'][^>]*\burl\s*=\s*([^"'>\s]+)/i)
  const product = body.match(/(?:https?:)?\/\/(?:item(?:\.m)?\.jd\.com|item\.m\.jd\.hk)\/(?:product\/)?\d{6,16}\.html\b/i)
  return ((js || refresh || [])[1] || (product || [])[0] || '').replace(/&amp;/g, '&')
}

async function resolve(raw, fetchPage) {
  let url = allowed(raw)
  let sku = skuOf(url), title = ''
  if (sku) url = mobile(sku)
  const visited = new Set()
  try {
    while (url && !visited.has(url) && visited.size < 5) {
      visited.add(url)
      const page = await fetchPage(url)
      const body = typeof page.body === 'string' ? page.body : ''
      const bodySku = (body.match(/\b(?:skuId|wareId)["']?\s*:\s*["']?(\d{6,16})(?!\d)/i) || [])[1]
      const redirect = page.location || (!sku && !bodySku && bodyRedirect(body))
      const next = redirect ? allowed(redirect, url) : ''
      if (redirect && !next) break
      sku = sku || skuOf(next) || bodySku || ''
      if (!page.location) title = titleOf(body)
      if (title) break
      url = sku && !visited.has(mobile(sku)) ? mobile(sku) : next
    }
  } catch (_) {
    // Keep a known SKU available for manual entry if the product page is unavailable.
  }
  return { sku, title, url: canonical(sku) }
}
module.exports = { resolve, canonical, skuOf }
