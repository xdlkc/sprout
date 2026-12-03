const { ui, tiles, icon, art } = require('../../utils/icons')
const { tones } = require('../../utils/catalog')
const { play, stop, previewPhotos } = require('../../utils/media')
const visuals = Object.fromEntries(tiles.map((i) => [i.type, i]))
visuals.moment = { art: art('moment'), tone: tones.moment }
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    rows: Array,
    readonly: { type: Boolean, value: false }
  },
  data: { ui, trash: icon('trash', '#a45e50'), visuals },
  lifetimes: {
    detached() {
      stop(this)
    }
  },
  methods: {
    preview(e) {
      const ds = e.currentTarget.dataset
      const row = (this.data.rows || []).find((r) => r.id === ds.id)
      if (row?.unresolved?.[Number(ds.index)]) {
        if (this.data.readonly) {
          wx.showToast({ title: '该照片暂未同步完成', icon: 'none' })
          return
        }
        return this.triggerEvent('action', { id: ds.id, action: 'edit' })
      }
      previewPhotos(this.data.rows, ds)
    },
    action(e) {
      if (this.data.readonly) return
      this.triggerEvent('action', e.currentTarget.dataset)
    },
    play(e) {
      play(this, e.currentTarget.dataset.src)
    }
  }
})
