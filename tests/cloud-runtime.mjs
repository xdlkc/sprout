import Module, { createRequire } from 'node:module'
import { AsyncLocalStorage } from 'node:async_hooks'
const require = createRequire(import.meta.url)
const copy = structuredClone
// A snapshot transaction retries if another caller committed while its callback was suspended.
export function service() {
  let tables = {},
    revision = 0,
    conflicts = 0
  const identity = new AsyncLocalStorage()
  const init = [],
    collections = []
  function collection(name, state) {
    const table = state[name]
    return {
      doc(id) {
        return {
          async get() {
            return { data: copy(table[id] || null) }
          },
          async set({ data }) {
            table[id] = { ...copy(data), _id: id }
          }
        }
      },
      where(filter) {
        let skip = 0,
          limit = 100
        let fields
        const matched = () =>
          Object.values(table).filter((r) =>
            Object.entries(filter).every(([k, v]) =>
              typeof v === 'object' ? Object.hasOwn(r, k) === v.exists : r[k] === v
            )
          )
        const query = {
          field(mask) {
            fields = mask
            return query
          },
          async count() {
            return { total: matched().length }
          },
          orderBy() {
            return query
          },
          skip(n) {
            skip = n
            return query
          },
          limit(n) {
            limit = n
            return query
          },
          async get() {
            return {
              data: copy(
                matched()
                  .sort((a, b) => a._id.localeCompare(b._id))
                  .slice(skip, skip + limit)
                  .map((row) =>
                    fields
                      ? Object.fromEntries(Object.entries(row).filter(([k]) => fields[k] || k === '_id'))
                      : row
                  )
              )
            }
          }
        }
        return query
      }
    }
  }
  const db = {
    command: { exists: (exists) => ({ exists }) },
    async createCollection(name) {
      collections.push(name)
      if (tables[name]) throw Error('collection already exists')
      tables[name] = {}
    },
    collection: (name) => collection(name, tables),
    async runTransaction(fn) {
      for (;;) {
        const start = revision,
          next = copy(tables)
        const res = await fn({ collection: (name) => collection(name, next) })
        if (start === revision) {
          tables = next
          revision++
          return res
        }
        conflicts++
      }
    }
  }
  const sdk = {
    DYNAMIC_CURRENT_ENV: 'dynamic',
    init: (o) => init.push(o),
    database: () => db,
    getTempFileURL: async ({ fileList }) => ({
      fileList: fileList.map((fileID) => ({
        fileID,
        tempFileURL: 'https://signed.example/' + fileID.split('/').pop()
      }))
    }),
    getWXContext: () => ({ OPENID: identity.getStore() })
  }
  const original = Module._load
  const path = require.resolve('../cloudfunctions/anxinya-sync/index.js')
  let main
  try {
    Module._load = function (name, ...args) {
      return name === 'wx-server-sdk' ? sdk : original.call(this, name, ...args)
    }
    delete require.cache[path]
    main = require(path).main
  } finally {
    Module._load = original
  }
  return {
    init,
    collections,
    conflicts: () => conflicts,
    call: (id, action, data = {}) => identity.run(id, () => main({ ...data, action })),
    client(id) {
      return {
        init() {},
        callFunction: async ({ data }) => ({ result: await identity.run(id, () => main(data)) }),
        uploadFile: async ({ cloudPath }) => ({ fileID: 'cloud://environment/' + cloudPath })
      }
    }
  }
}
