import Module, { createRequire } from 'node:module'
import { AsyncLocalStorage } from 'node:async_hooks'
const require = createRequire(import.meta.url)
const copy = structuredClone
export const testCloudConfig = Object.freeze({
  envId: 'env-sprout-test',
  baseUrl: 'https://env-sprout-test.api.tcloudbasegateway.com',
  bucket: 'anxinya',
  cloudRunService: 'anxinya-harness',
  wxProviderId: 'wx0000000000000001',
  publishableKey: 'pk_test_sprout_anonymous_client_key'
})
export const testHarnessUrl = testCloudConfig.baseUrl + '/v1/cloudrun/' + testCloudConfig.cloudRunService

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
        id,
        rpc: (action, payload) => identity.run(id, () => main({ ...payload, action })),
        upload: async () => ({})
      }
    }
  }
}

// Run the production PostgreSQL client against a journal service fixture. Dedicated auth tests
// exercise the token exchange, expiry, refresh and credential changes over the same HTTP API.
export function connectPg(device, client) {
  const cloud = device.util('cloud'), env = cloud.defaultEnv()
  const id = client.id || 'offline-fixture'
  wx.setStorageSync('anxinya.cloud.pg_session.v1.' + env, {
    accessToken: 'fixture-access', refreshToken: 'fixture-refresh', sub: id, expiresAt: Date.now() + 3600000
  })
  wx.login = ({ success }) => success({ code: 'fixture-code' })
  const fs = wx.getFileSystemManager()
  wx.getFileSystemManager = () => ({ ...fs, readFileSync: () => new Uint8Array([1]).buffer })
  wx.request = (request) => {
    const { origin, pathname: path } = new URL(request.url)
    async function dispatch() {
      if (origin !== testCloudConfig.baseUrl) throw Error('Unexpected fixture gateway')
      if (path.includes('/object/sign/')) return request.data.paths.map((p) => ({ signedURL: '/signed/' + p }))
      if (path.includes('/storages/object/')) return client.upload()
      if (!path.endsWith('/rpc/anxinya_rpc') || request.header.Authorization !== 'Bearer fixture-access')
        throw Error('Unexpected fixture route or authorization')
      const payload = request.data.payload
      const action = ['getFamilyState', 'saveFamilySnapshot'].includes(payload.action) ? 'syncFamily' : payload.action
      const reply = await client.rpc(action, payload)
      return { ...reply, mediaFiles: Object.keys(reply.mediaUrls || {}) }
    }
    dispatch().then((data) => request.success({ statusCode: 200, data }), request.fail)
  }
  cloud.init()
}
