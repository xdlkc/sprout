// Dispatch through the event names, datasets and slot ownership in the shipped WXML.
import fs from 'node:fs'
import path from 'node:path'
import { parseDocument } from 'htmlparser2'
import { mp, tap } from './runtime.mjs'
const cache = new Map(),
  expressions = new Map()
function template(base) {
  if (!cache.has(base))
    cache.set(
      base,
      parseDocument(fs.readFileSync(path.join(mp, base + '.wxml'), 'utf8'), { xmlMode: true }).children
    )
  return cache.get(base)
}
function expr(code, scope) {
  if (!expressions.has(code))
    expressions.set(code, new Function('scope', 'with(scope){return (' + code + ')}'))
  // Missing WXML data properties and null property chains render empty.
  try {
    return expressions.get(code)(scope)
  } catch (e) {
    if (e instanceof TypeError || e instanceof ReferenceError) return undefined
    throw e
  }
}
function value(raw, scope) {
  const exact = raw.match(/^\{\{((?:(?!\}\})[\s\S])*)\}\}$/)
  return exact
    ? expr(exact[1], scope)
    : raw.replace(/\{\{([\s\S]*?)\}\}/g, (_, code) => expr(code, scope) ?? '')
}
export function renderer(h) {
  const children = new Map()
  function render(page) {
    const live = new Set(), nodes = [], mounted = []
    page.selectComponent = (selector) =>
      nodes.find((n) => n.owner === page && n.props.id && '#' + n.props.id === selector)?.component || null
    function each(list, owner, scope, base, id, slot) {
      let branch = false
      list.forEach((el, i) => {
        if (!el.attribs) return
        const a = el.attribs,
          nextId = id + '/' + i
        if ('wx:if' in a) {
          branch = Boolean(value(a['wx:if'], scope))
          if (!branch) return
        } else if ('wx:elif' in a) {
          if (branch) return
          branch = Boolean(value(a['wx:elif'], scope))
          if (!branch) return
        } else if ('wx:else' in a) {
          if (branch) return
        } else branch = false
        const list = 'wx:for' in a ? value(a['wx:for'], scope) || [] : [null]
        list.forEach((item, index) => {
          const ctx =
            'wx:for' in a
              ? { ...scope, [a['wx:for-item'] || 'item']: item, [a['wx:for-index'] || 'index']: index }
              : scope
          const local = nextId + '/' + index,
            props = {},
            dataset = {},
            events = {}
          if (el.name === 'slot') {
            if (slot) slot()
            return
          }
          if (el.name === 'include') {
            const target = path.posix.join(path.posix.dirname(base), a.src).replace(/\.wxml$/, '')
            each(template(target), owner, ctx, target, local, slot)
            return
          }
          for (const [key, raw] of Object.entries(a)) {
            if (key.startsWith('wx:')) continue
            if (/^(?:bind|catch)/.test(key))
              events[key.replace(/^(?:bind|catch):?/, '')] = (e) =>
                owner[raw]({ ...e, currentTarget: { dataset } })
            else if (key.startsWith('data-')) dataset[key.slice(5)] = value(raw, ctx)
            else props[key] = raw === '' ? true : value(raw, ctx)
          }
          const node = {
            tag: el.name,
            text: (el.children || []).filter((child) => child.type === 'text')
              .map((child) => value(child.data, ctx)).join('').trim(),
            props,
            dataset,
            events,
            owner,
            fire(type = 'tap', detail = {}) {
              if (props.disabled) return
              if (!events[type]) throw Error(el.name + ' has no ' + type + ' listener')
              return events[type]({ ...tap(dataset), type, detail })
            }
          }
          nodes.push(node)
          if (fs.existsSync(path.join(mp, 'components', el.name, 'index.json'))) {
            live.add(local)
            let child = children.get(local)
            if (!child || child.base !== 'components/' + el.name + '/index') {
              child?.detach()
              child = h.component(el.name, props, events)
              children.set(local, child)
              mounted.push(child)
            } else {
              child.events = events
              const changes = Object.fromEntries(
                Object.entries(props).filter(
                  ([k, v]) => JSON.stringify(child.data[k]) !== JSON.stringify(v)
                )
              )
              if (Object.keys(changes).length) child.setData(changes)
            }
            node.component = child
            each(template(child.base), child, child.data, child.base, local + ':c', () =>
              each(el.children, owner, ctx, base, local + ':s', slot)
            )
          } else each(el.children || [], owner, ctx, base, local, slot)
        })
      })
    }
    each(template(page.base), page, page.data, page.base, page.base)
    for (const child of mounted) child.ready()
    for (const [id, child] of children)
      if (!live.has(id)) {
        child.detach()
        children.delete(id)
      }
    return nodes
  }
  return {
    render,
    find(page, predicate) {
      const el = render(page).find(predicate)
      if (!el) throw Error('未找到模板控件 ' + predicate)
      return el
    }
  }
}
