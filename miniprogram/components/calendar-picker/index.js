const { activities, buildCalendar } = require('../../utils/calendar')
const { addMonths, dateKey, validDay } = require('../../utils/date')
const navigation = require('../../utils/month-navigation')
const store = require('../../utils/store')
const family = require('../../utils/family')

function journalFor({ journal, profile }) {
  if (!journal) return null
  return profile ? store.load().babies.find((b) => b.id === profile) : store.baby()
}

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    value: String, start: String, end: String, profile: String,
    summary: { type: Boolean, value: true }, compact: Boolean,
    journal: { type: Boolean, value: true }
  },
  data: { calendar: null, activities },
  observers: {
    'value,start,end,journal,profile'() {
      if (this._attached) this.renderMonth('', this.data.value)
    }
  },
  lifetimes: {
    attached() {
      this._attached = true
      this.renderMonth('', this.data.value)
      this._unsubscribe = family.subscribe(() => {
        if (this._baby !== journalFor(this.data)) {
          const { month, selectedDay } = this.data.calendar
          this.renderMonth(month, selectedDay)
        }
      })
    },
    detached() {
      this._attached = false
      this._unsubscribe()
    }
  },
  methods: {
    ...navigation.methods,
    jumpMonth(month) {
      this.renderMonth(month, this.data.calendar.selectedDay)
    },
    renderMonth(month, day) {
      const { start, end } = this.data
      this._baby = journalFor(this.data)
      const today = dateKey()
      const calendar = buildCalendar(this._baby, month, day, start || this._baby?.birth, end || today, today)
      // An empty date field opens on today's month without implying a selection.
      if (this.data.compact && !this.data.value) {
        for (const cell of calendar.grid) if (cell.isSelected) cell.isSelected = false
      }
      this.setData({
        calendar,
        monthNav: navigation.header(calendar.month, calendar),
        todayAvailable: today >= calendar.start && today <= calendar.end
      })
    },
    stepMonth(e) {
      const by = Number(e.currentTarget.dataset.by)
      const { month, selectedDay, canPrev, canNext } = this.data.calendar
      if ((by === -1 && canPrev) || (by === 1 && canNext))
        this.renderMonth(addMonths(month + '-01', by).slice(0, 7), selectedDay)
    },
    goToday() {
      if (!this.data.todayAvailable) return
      const day = dateKey()
      this.renderMonth(day.slice(0, 7), day)
      if (this.data.compact || !this.data.summary) this.triggerEvent('change', { value: day })
    },
    pick(e) {
      const day = e.currentTarget.dataset.day
      const { month, selectedDay, start, end } = this.data.calendar
      if (!validDay(day) || day < start || day > end || day.slice(0, 7) !== month) return
      if (this.data.compact || !this.data.summary) {
        this.renderMonth(month, day)
        this.triggerEvent('change', { value: day })
      } else if (selectedDay === day) this.confirm()
      else this.renderMonth(month, day)
    },
    confirm() {
      this.triggerEvent('select', { value: this.data.calendar.selectedDay })
    }
  }
})
