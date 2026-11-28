const { ui, tiles, icon } = require('../../utils/icons')
const { play, stop } = require('../../utils/media')
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: { rows: Array },
  data: { ui, trash: icon('trash', '#a45e50'), visuals: Object.fromEntries(tiles.map((i) => [i.type, i])) },
  lifetimes: {
    detached() {
      stop(this)
    }
  },
  methods: {
    action(e) {
      this.triggerEvent('action', e.currentTarget.dataset)
    },
    play(e) {
      play(this, e.currentTarget.dataset.src)
    }
  }
})
