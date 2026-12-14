import { addMonths, daysInMonth, dayOf, monthOf, weekdayMon0 } from './dates'

export interface SourceIn { id: number; name: string; estimate: number }
export interface IncomeIn { sourceId: number; amount: number; month: string }
export interface ExpenseIn { date: string; share: number }

export interface BudgetInput {
  month: string // 'YYYY-MM'
  today: string // 'YYYY-MM-DD'
  sources: SourceIn[]
  /** Revenus du mois et du mois précédent (champ month = mois budgétaire). */
  incomes: IncomeIn[]
  charges: number
  savings: number
  /** Argent repris dans l'épargne ce mois-ci : il revient dans le budget libre. */
  fromSavings?: number
  /** Dépenses du mois, part perso uniquement. */
  expenses: ExpenseIn[]
  /** Premier jour suivi dans Zeni ('YYYY-MM-DD'). Avant ce jour, le mois n'est pas suivi : ni courbe ni rythme. */
  start?: string
}

export type IncomeStatus = 'received' | 'expected' | 'unknown'
export interface IncomeLine { sourceId: number; name: string; amount: number; status: IncomeStatus }

export interface DayCell { date: string; spent: number; state: 'past' | 'today' | 'future' }

export interface BudgetResult {
  incomeLines: IncomeLine[]
  income: number
  pending: number
  charges: number
  savings: number
  fromSavings: number
  free: number
  spent: number
  spentToday: number
  daysInMonth: number
  daysLeft: number
  /** Budget par jour à partir d'aujourd'hui (dépassements passés déjà répartis). */
  daily: number
  todayLeft: number
  weekLeft: number
  monthLeft: number
  /** Budget par jour à partir de demain, si on s'arrête là aujourd'hui. */
  tomorrowDaily: number
  baseline: number
  /** Premier jour suivi de ce mois (1, sauf le mois où l'on a commencé Zeni). */
  startDay: number
  days: DayCell[]
}

const floor = (n: number) => Math.floor(n)

export function computeBudget(i: BudgetInput): BudgetResult {
  const prev = addMonths(i.month, -1)
  const incomeLines: IncomeLine[] = i.sources.map((s) => {
    const mine = i.incomes.filter((x) => x.sourceId === s.id)
    const now = mine.filter((x) => x.month === i.month)
    if (now.length) return { sourceId: s.id, name: s.name, amount: sum(now.map((x) => x.amount)), status: 'received' }
    const before = mine.filter((x) => x.month === prev)
    const amount = before.length ? sum(before.map((x) => x.amount)) : s.estimate
    return { sourceId: s.id, name: s.name, amount, status: amount > 0 ? 'expected' : 'unknown' }
  })
  const income = sum(incomeLines.map((l) => l.amount))
  const pending = sum(incomeLines.filter((l) => l.status !== 'received').map((l) => l.amount))
  const fromSavings = i.fromSavings ?? 0
  const free = income - i.charges - i.savings + fromSavings

  const dim = daysInMonth(i.month)
  const tm = monthOf(i.today)
  // jour courant dans ce mois : avant le mois → 1, après → dim + 1 (mois terminé)
  const todayDay = tm === i.month ? dayOf(i.today) : tm < i.month ? 1 : dim + 1
  const daysLeft = Math.max(0, dim - todayDay + 1)
  // mois où l'on a commencé : les jours d'avant ne sont pas suivis
  const startDay = i.start && monthOf(i.start) === i.month ? Math.min(dayOf(i.start), dim) : 1

  let spentBefore = 0
  let spentToday = 0
  let spentFuture = 0 // dépenses datées plus tard ce mois : déjà engagées
  const perDay = new Array<number>(dim + 1).fill(0)
  for (const e of i.expenses) {
    const d = dayOf(e.date)
    perDay[d] += e.share
    if (d < todayDay) spentBefore += e.share
    else if (d === todayDay) spentToday += e.share
    else spentFuture += e.share
  }
  const spent = sum(i.expenses.map((e) => e.share))

  const daily = daysLeft > 0 ? floor((free - spentBefore - spentFuture) / daysLeft) : 0
  const todayLeft = daysLeft > 0 ? daily - spentToday : 0
  const weekDays = daysLeft > 0 ? Math.min(7 - weekdayMon0(i.today), daysLeft) : 0
  const weekLeft = daily * weekDays - spentToday
  const tomorrowDaily = daysLeft > 1 ? floor((free - spentBefore - spentToday - spentFuture) / (daysLeft - 1)) : 0

  const days: DayCell[] = []
  for (let d = 1; d <= dim; d++) {
    days.push({
      date: `${i.month}-${String(d).padStart(2, '0')}`,
      spent: perDay[d],
      state: d < todayDay ? 'past' : d === todayDay ? 'today' : 'future',
    })
  }

  return {
    incomeLines, income, pending, charges: i.charges, savings: i.savings, fromSavings, free, spent, spentToday,
    daysInMonth: dim, daysLeft, daily, todayLeft, weekLeft, monthLeft: free - spent, tomorrowDaily,
    baseline: floor(free / (dim - startDay + 1)), startDay, days,
  }
}

/** Mois budgétaire proposé pour un revenu : reçu après le 25 → mois suivant. */
export function incomeMonthFor(date: string, rollover: boolean) {
  return rollover && dayOf(date) > 25 ? addMonths(monthOf(date), 1) : monthOf(date)
}

export function sum(a: number[]) {
  let s = 0
  for (const x of a) s += x
  return s
}
