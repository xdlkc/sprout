const { create } = require('../../utils/page')
const store = require('../../utils/store')
const family = require('../../utils/family')
const food = require('../../utils/nutrition')
const media = require('../../utils/media')
const { svgURI } = require('../../utils/icons')
const { dateKey, timeKey, clamp } = require('../../utils/date')
function glass(ml) {
  const y = 64 - clamp(ml / 2200, 0, 1) * 42
  return svgURI(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 70 78"><defs><clipPath id="cup"><path d="M12 15h40l-4 46q-.5 4-6 4H23q-5 0-5.5-4Z"/></clipPath></defs><ellipse cx="34" cy="71" rx="25" ry="3" fill="#bed5d2"/><g stroke="#596e69" stroke-width="2.2" stroke-linejoin="round"><path d="M49 22q18-3 14 12-1 10-15 11" fill="none"/><path d="M12 15h40l-4 46q-.5 4-6 4H23q-5 0-5.5-4Z" fill="#edf3df"/><path d="M11 ' +
      y +
      'q11-4 20 0t23-1v49H11Z" clip-path="url(#cup)" fill="#96c0c7" stroke="none"/><path d="M12 15h40l-4 46q-.5 4-6 4H23q-5 0-5.5-4Z" fill="none"/><path d="m23 27 2 24" stroke="#fff8da"/><ellipse cx="32" cy="14" rx="21" ry="4" fill="#d7e7d7"/></g></svg>'
  )
}
Page(
  create(2, {
    data: {
      stages: food.stages,
      deliveries: ['顺产', '剖宫产'],
      momStatus: ['恶露正常', '涨奶', '通畅', '情绪好'],
      foodGroups: Object.entries(food.foodGroups).map(([name, choices]) => ({ name, choices })),
      custom: '',
      customFoods: []
    },
    view(b, day) {
      const d = store.dayData(b, day)
      const meals = d.meals.map((m, i) => ({ ...m, photo: family.mediaSource(m.photo), name: food.slots[i], caption: m.foods.join(' · ') }))
      return {
        delivery: b.delivery,
        stage: b.stage,
        advice: food.advice(b.delivery, b.stage),
        water: d.water,
        waterPct: Math.min(100, d.water / 22),
        glass: glass(d.water),
        meals,
        macros: food.macros(d),
        matches: food
          .associations(b, day)
          .map((r) => ({ ...r, key: r.date + r.slot + r.id, when: dateKey(r.at) + ' ' + timeKey(r.at) }))
      }
    },
    preference(e) {
      const { field, value } = e.currentTarget.dataset
      this.run(() =>
        store.transact((b) => {
          b[field] = value
        })
      )
    },
    waterTap(e) {
      const by = Number(e.currentTarget.dataset.by)
      this.run(() =>
        store.updateDay(this.data.day, (d) => {
          d.water = Math.max(0, d.water + by)
        })
      )
    },
    waterEdit() {
      this.showSheet('water', '饮水量', {
        waterDraft: this.data.water,
        waterMax: Math.max(5000, this.data.water)
      })
    },
    waterSet(e) {
      this.setData({ waterDraft: e.detail.value })
    },
    waterSave() {
      if (
        this.run(() =>
          store.updateDay(this.data.day, (d) => {
            d.water = this.data.waterDraft
          })
        )
      )
        this.closeSheet()
    },
    mealEdit(e) {
      const i = Number(e.currentTarget.dataset.index)
      this._mealKey = {}
      const d = JSON.parse(JSON.stringify(store.dayData(store.baby(), this.data.day).meals[i]))
      const known = [].concat(...Object.values(food.foodGroups))
      this.showSheet('meal', food.slots[i] + ' · 添加餐食', {
        slot: i,
        mealDraft: d,
        mealPhotoSrc: family.mediaSource(d.photo),
        custom: '',
        customFoods: d.foods.filter((f) => !known.includes(f))
      })
    },
    peek(e) {
      const i = e.currentTarget.dataset.index,
        m = this.data.meals[i]
      if (m.photo) this.showSheet('mealPhoto', m.name + '照片', { slot: i, photoPreview: m.photo })
      else this.mealEdit(e)
    },
    pickFood(e) {
      const { field, value } = e.detail,
        prev = this.data.mealDraft[field]
      this.setData({
        ['mealDraft.' + field]: prev.includes(value) ? prev.filter((v) => v !== value) : prev.concat(value)
      })
    },
    customInput(e) {
      this.setData({ custom: e.detail.value })
    },
    customAdd() {
      const f = this.data.custom.trim()
      if (!f) return media.toast('请输入食物名称')
      const foods = [...new Set(this.data.mealDraft.foods.concat(f))]
      const customFoods = Object.values(food.foodGroups).some((list) => list.includes(f))
        ? this.data.customFoods
        : [...new Set(this.data.customFoods.concat(f))]
      this.setData({ 'mealDraft.foods': foods, customFoods, custom: '' })
    },
    mealTime(e) {
      this.setData({ 'mealDraft.time': e.detail.value })
    },
    async mealPhoto() {
      const token = this._mealKey
      try {
        const photo = await media.choosePhoto()
        if (token === this._mealKey && this.data.sheet === 'meal')
          this.setData({ 'mealDraft.photo': photo, mealPhotoSrc: photo })
      } catch (e) {
        media.photoError(e)
      }
    },
    removePhoto() {
      this.setData({ 'mealDraft.photo': '' })
    },
    saveMeal() {
      if (this.data.custom.trim()) this.customAdd()
      const { slot, day, mealDraft } = this.data
      const old = store.dayData(store.baby(), day).meals[slot]
      if (
        this.run(
          () =>
            media.commitMedia(mealDraft, old, (next) =>
              store.updateDay(day, (d) => {
                d.meals[slot] = next
              })
            ),
          '餐食已保存'
        )
      )
        this.closeSheet()
    },
    macroTap(e) {
      const macro = this.data.macros[e.currentTarget.dataset.index]
      this.showSheet('macro', macro.name + ' · 估算', { macro })
    },
    allergyTap() {
      this.showSheet('allergy', '母乳敏源关联提示')
    }
  })
)
