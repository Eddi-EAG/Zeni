const pad = (n: number) => String(n).padStart(2, '0')

export const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const todayISO = () => toISO(new Date())
export const monthOf = (iso: string) => iso.slice(0, 7)
export const dayOf = (iso: string) => Number(iso.slice(8, 10))

export function daysInMonth(ym: string) {
  const [y, m] = ym.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

export function addMonths(ym: string, n: number) {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

export function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number)
  return toISO(new Date(y, m - 1, d + n))
}

/** Jour du mois tapé (1 à 31), ou rien. */
export const parseDay = (s: string) => { const d = Number(s); return s !== '' && Number.isInteger(d) && d >= 1 && d <= 31 ? d : undefined }

/** 0 = lundi … 6 = dimanche */
export function weekdayMon0(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return (new Date(y, m - 1, d).getDay() + 6) % 7
}

const monthFmt = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })
const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })

export function monthLabel(ym: string) {
  const [y, m] = ym.split('-').map(Number)
  return monthFmt.format(new Date(y, m - 1, 1))
}

export function dayLabel(iso: string, today = todayISO()) {
  if (iso === today) return 'Aujourd’hui'
  if (iso === addDays(today, -1)) return 'Hier'
  const [y, m, d] = iso.split('-').map(Number)
  const s = dayFmt.format(new Date(y, m - 1, d))
  return s.charAt(0).toUpperCase() + s.slice(1)
}
