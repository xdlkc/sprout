const { dateKey, pad } = require('./date')

// A year or month is a browsing position. Only the host decides when to commit a day.
function header(month, { start = '1000-01', end = '9999-12', period = '' } = {}) {
  const first = start.slice(0, 7), last = end.slice(0, 7)
  return {
    month, start: first, end: last, period, panel: '',
    year: Number(month.slice(0, 4)), number: Number(month.slice(5)),
    canPrev: month > first, canNext: month < last,
    prevLabel: period ? '上一期' : '上个月', nextLabel: period ? '下一期' : '下个月'
  }
}

function choices(nav, panel, year, firstYear) {
  const years = panel === 'years'
  const first = Number(nav.start.slice(0, 4)), last = Number(nav.end.slice(0, 4))
  const start = firstYear ?? Math.min(Math.max(Math.floor(year / 10) * 10, first), last - 11)
  const today = dateKey().slice(0, 7)
  const items = Array.from({ length: 12 }, (_, i) => {
    const value = years ? String(start + i) : year + '-' + pad(i + 1)
    const disabled = years ? start + i < first || start + i > last : value < nav.start || value > nav.end
    return {
      value, label: years ? value : (i + 1) + '月', disabled,
      active: years ? year === start + i : value === nav.month,
      current: years ? today.slice(0, 4) === value : today === value
    }
  })
  return {
    ...nav, panel, year, pageStart: start, items,
    canPrev: years ? start > first : year > first,
    canNext: years ? start + 11 < last : year < last,
    prevLabel: years ? '前12年' : '上一年', nextLabel: years ? '后12年' : '下一年'
  }
}

const methods = {
  periodAction(e) {
    if (this.data.monthNav.period) return this.calendarAction(e)
    this.goToday()
  },
  togglePeriod(e) {
    const { panel } = e.currentTarget.dataset
    const nav = this.data.monthNav
    const next = panel && panel !== nav.panel
      ? choices(nav, panel, nav.year)
      : header(nav.month, nav)
    this.setData({ monthNav: next })
  },
  movePeriod(e) {
    const nav = this.data.monthNav
    const by = Number(e.currentTarget.dataset.by)
    if (!((by === -1 && nav.canPrev) || (by === 1 && nav.canNext))) return
    if (!nav.panel) return this.stepMonth(e)
    const next = nav.panel === 'years'
      ? choices(nav, 'years', nav.year, nav.pageStart + by * 12)
      : choices(nav, 'months', nav.year + by)
    this.setData({ monthNav: next })
  },
  pickPeriod(e) {
    const nav = this.data.monthNav
    const choice = nav.items?.find((item) => item.value === e.currentTarget.dataset.value)
    if (!choice || choice.disabled) return
    if (nav.panel === 'years') {
      this.setData({ monthNav: choices(nav, 'months', Number(choice.value)) })
    } else {
      this.jumpMonth(choice.value)
    }
  }
}

module.exports = { header, methods }
