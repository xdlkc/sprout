// Native text nodes only. Untrusted replies never become WXML, HTML or clickable URLs.
function spans(line) {
  const parts = line.split(/(\*\*|__)/)
  const result = []
  let marker = ''
  for (const part of parts) {
    if (part === '**' || part === '__') marker = marker === part ? '' : part
    else if (part) result.push({ text: part, bold: Boolean(marker) })
  }
  return result
}
function blocks(source) {
  const out = []
  let quoteOpen = false
  for (const raw of String(source || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || /^([-*_])(?:\s*\1){2,}$/.test(line)) { quoteOpen = false; continue }
    let type = 'paragraph', text = line, mark = ''
    const heading = /^#{1,6}(?!#)\s*(.*)/.exec(line)
    const bullet = /^(?:[-*+•]|(\d+)[.)、])\s+(.*)/.exec(line)
    if (heading) { type = 'heading'; text = heading[1] }
    else if (bullet) { type = 'list'; mark = bullet[1] ? bullet[1] + '.' : '•'; text = bullet[2] }
    else if (line.startsWith('>')) {
      text = line.replace(/^>\s*/, '')
      type = /^\[!(?:WARNING|CAUTION)\]|^(?:就医提醒|需要就医)/i.test(text.replace(/^(?:\*\*|__)/, '')) ? 'warning' : 'quote'
      text = text.replace(/^\[!(?:WARNING|CAUTION|NOTE|TIP)\]\s*/i, '')
      const previous = out[out.length - 1]
      if (quoteOpen && type === 'quote') {
        previous.spans.push({ text: previous.spans.length ? '\n' : '', bold: false }, ...spans(text))
        continue
      }
    }
    quoteOpen = type === 'warning' || type === 'quote'
    out.push({ key: out.length, type, mark, spans: spans(text) })
  }
  for (const block of out) block.spans.forEach((span, i) => { span.key = i })
  return out
}
function plain(source) {
  return blocks(source).map((b) => (b.mark ? b.mark + ' ' : '') + b.spans.map((s) => s.text).join('')).join('\n')
}
module.exports = { blocks, plain }
