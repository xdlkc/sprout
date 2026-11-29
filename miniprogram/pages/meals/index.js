const { create } = require('../../utils/page')
const store = require('../../utils/store')
const family = require('../../utils/family')
const food = require('../../utils/nutrition')
const catalog = require('../../utils/food-catalog')
const media = require('../../utils/media')
const { svgURI } = require('../../utils/icons')
const { dateKey, timeKey, clamp, shift } = require('../../utils/date')

function foodTile(name) {
  const preset = catalog.getFood(name)
  if (!preset) return { name, art: catalog.foods.length, allergen: catalog.hasAllergen(name) }
  return {
    name, art: preset.index, caution: preset.caution, allergen: preset.allergens.length > 0
  }
}
function emptySlot(meal) {
  return !meal.foods.length && !meal.photo && !(meal.status || []).length
}
function selection(foods, recent) {
  const counts = { all: foods.length, recent: 0 }
  const selected = {}
  for (const name of foods) {
    const preset = catalog.getFood(name)
    if (preset) counts[preset.category] = (counts[preset.category] || 0) + 1
    if (recent.has(name)) counts.recent++
    // Prefix free-text keys so custom names such as "constructor" are ordinary entries.
    selected[':' + name] = true
  }
  return { selectedFoods: selected, selectedChips: foods.map(foodTile), foodCounts: counts }
}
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
      momStatus: ['恶露正常', '涨奶', '通畅', '情绪好'],
      // Cards, tabs, search results and selections share one image table across the view bridge.
      foodIcons: catalog.foods.map((preset) => preset.icon).concat(catalog.iconFor('')),
      foodQuery: ''
    },
    view(b, day) {
      const d = store.dayData(b, day)
      const yesterday = store.dayData(b, shift(day, -1))
      const meals = d.meals.map((meal, i) => {
        const empty = emptySlot(meal)
        return {
          ...meal, photo: family.mediaSource(meal.photo), name: food.slots[i],
          chips: meal.foods.map(foodTile), empty, canRepeat: empty && yesterday.meals[i].foods.length > 0
        }
      })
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
      this.run(() => store.transact((b) => { b[field] = value }), '', false)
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
      const baby = store.baby()
      const meal = store.dayData(baby, this.data.day).meals[i]
      const recent = catalog.recentFoods(baby.days)
      this._recent = new Set(recent)
      this._allNames = catalog.foods.map((f) => f.name).concat(recent.filter((name) => !catalog.getFood(name)))
      const tabs = [{ id: 'all', label: '全部', icon: this.data.ui.list }]
      if (recent.length) tabs.unshift({ id: 'recent', label: '最近常吃', icon: this.data.ui.clock })
      for (const { id, label, tone, cover } of catalog.categories) {
        tabs.push({ id, label, tone, art: catalog.getFood(cover).index })
      }
      this.showSheet('meal', food.slots[i] + (emptySlot(meal) ? ' · 添加餐食' : ' · 编辑餐食'), {
        slot: i,
        mealDraft: { ...meal, foods: meal.foods.slice(), status: (meal.status || []).slice() },
        mealPhotoSrc: family.mediaSource(meal.photo),
        foodTabs: tabs,
        ...selection(meal.foods, this._recent),
        ...this.foodResults('', tabs[0].id)
      })
    },
    repeatYesterday(e) {
      const index = Number(e.currentTarget.dataset.index)
      const day = this.data.day, baby = store.baby()
      const previous = store.dayData(baby, shift(day, -1)).meals[index]
      if (!previous.foods.length || !emptySlot(store.dayData(baby, day).meals[index])) return this.refresh()
      this.run(() => store.updateDay(day, (journal) => {
        journal.meals[index].foods = previous.foods.slice()
      }), '已沿用昨日餐食')
    },
    peek(e) {
      const i = e.currentTarget.dataset.index,
        m = this.data.meals[i]
      if (m.photo) this.showSheet('mealPhoto', m.name + '照片', { slot: i, photoPreview: m.photo })
      else this.mealEdit(e)
    },
    foodResults(query, category) {
      const term = query.trim().toLowerCase()
      let names
      if (term) {
        names = this._allNames.filter((name) => {
          const preset = catalog.getFood(name)
          return (preset ? preset.keywords : name.toLowerCase()).includes(term)
        })
      } else if (category === 'recent') names = Array.from(this._recent)
      else if (category === 'all') names = this._allNames
      else names = catalog.foods.filter((f) => f.category === category).map((f) => f.name)
      return {
        foodQuery: query, queryName: query.trim(), foodCategory: category,
        activeFoodTab: term ? 'all' : category, foodTiles: names.map(foodTile),
        // A new scroll target brings the first result back into view after changing the filter.
        foodListStart: this.data.foodListStart === 'food-top-a' ? 'food-top-b' : 'food-top-a',
        canQuickAdd: Boolean(term) && !names.some((name) => name.toLowerCase() === term)
      }
    },
    searchFood(e) {
      this.setData(this.foodResults(e.detail.value, this.data.foodCategory))
    },
    clearSearch() {
      this.setData(this.foodResults('', this.data.foodCategory))
    },
    selectFoodTab(e) {
      this.setData(this.foodResults('', e.currentTarget.dataset.category))
    },
    setFoods(foods, patch = {}) {
      this.setData({ 'mealDraft.foods': foods, ...selection(foods, this._recent), ...patch })
    },
    toggleFood(e) {
      const name = e.currentTarget.dataset.name
      const foods = this.data.mealDraft.foods
      this.setFoods(foods.includes(name) ? foods.filter((f) => f !== name) : foods.concat(name))
    },
    clearFoods() {
      this.setFoods([])
    },
    addQueryFood() {
      if (!this.data.canQuickAdd) return
      const name = this.data.queryName
      this._allNames.push(name)
      this.setFoods(this.data.mealDraft.foods.concat(name), this.foodResults('', this.data.foodCategory))
    },
    pickStatus(e) {
      const value = e.detail.value, status = this.data.mealDraft.status
      this.setData({
        'mealDraft.status': status.includes(value) ? status.filter((s) => s !== value) : status.concat(value)
      })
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
      this.setData({ 'mealDraft.photo': '', mealPhotoSrc: '' })
    },
    saveMeal() {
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
