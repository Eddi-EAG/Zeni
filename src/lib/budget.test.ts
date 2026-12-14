import { describe, expect, it } from 'vitest'
import { computeBudget, incomeMonthFor, type BudgetInput } from './budget'

const base: BudgetInput = {
  month: '2026-12',
  today: '2026-12-01',
  sources: [
    { id: 1, name: 'Salaire', estimate: 0 },
    { id: 2, name: 'CAF', estimate: 0 },
  ],
  incomes: [
    { sourceId: 1, amount: 180000, month: '2026-12' },
    { sourceId: 2, amount: 20000, month: '2026-11' },
  ],
  charges: 80000,
  savings: 7000,
  expenses: [],
}

describe('computeBudget', () => {
  it('mois où l’on commence Zeni : le repère par jour ne compte que les jours suivis', () => {
    const r = computeBudget({ ...base, today: '2026-12-14', start: '2026-12-14' })
    expect(r.startDay).toBe(14)
    expect(r.baseline).toBe(Math.floor(113000 / 18))
    expect(r.daily).toBe(Math.floor(113000 / 18))
  })

  it('suivi commencé un mois plus tôt : tout le mois compte', () => {
    const r = computeBudget({ ...base, today: '2026-12-14', start: '2026-11-20' })
    expect(r.startDay).toBe(1)
    expect(r.baseline).toBe(Math.floor(113000 / 31))
  })

  it('retrait d’épargne : l’argent repris revient dans le budget libre', () => {
    const r = computeBudget({ ...base, fromSavings: 20000 })
    expect(r.fromSavings).toBe(20000)
    expect(r.free).toBe(200000 - 80000 - 7000 + 20000)
  })

  it('épargne d’abord : revenus − charges − épargne = budget libre', () => {
    const r = computeBudget(base)
    expect(r.income).toBe(200000)
    expect(r.free).toBe(200000 - 80000 - 7000)
    expect(r.daily).toBe(Math.floor(113000 / 31))
  })

  it('CAF pas encore reçue : montant du mois précédent, marqué « prévu »', () => {
    const r = computeBudget(base)
    const caf = r.incomeLines.find((l) => l.sourceId === 2)!
    expect(caf).toMatchObject({ amount: 20000, status: 'expected' })
    expect(r.pending).toBe(20000)
  })

  it('revenu reçu remplace le prévu', () => {
    const r = computeBudget({ ...base, incomes: [...base.incomes, { sourceId: 2, amount: 25000, month: '2026-12' }] })
    expect(r.income).toBe(205000)
    expect(r.pending).toBe(0)
  })

  it('premier mois : utilise l’estimation, sinon inconnu', () => {
    const r = computeBudget({ ...base, incomes: [], sources: [{ id: 1, name: 'Salaire', estimate: 150000 }, { id: 2, name: 'CAF', estimate: 0 }] })
    expect(r.income).toBe(150000)
    expect(r.incomeLines[1].status).toBe('unknown')
  })

  it('un dépassement est réparti sur les jours suivants', () => {
    // 31 jours, libre = 3100 € → 100 €/jour
    const b = { ...base, incomes: [{ sourceId: 1, amount: 310000, month: '2026-12' }], charges: 0, savings: 0 }
    const r1 = computeBudget({ ...b, today: '2026-12-01', expenses: [{ date: '2026-12-01', share: 13000 }] })
    expect(r1.daily).toBe(10000)
    expect(r1.todayLeft).toBe(-3000)
    expect(r1.tomorrowDaily).toBe(Math.floor((310000 - 13000) / 30)) // 9900
    const r2 = computeBudget({ ...b, today: '2026-12-02', expenses: [{ date: '2026-12-01', share: 13000 }] })
    expect(r2.daily).toBe(9900)
    expect(r2.monthLeft).toBe(297000)
  })

  it('semaine : jours restants jusqu’à dimanche, sans déborder du mois', () => {
    const b = { ...base, incomes: [{ sourceId: 1, amount: 310000, month: '2026-12' }], charges: 0, savings: 0 }
    // 2026-12-30 est un mercredi : il reste 2 jours dans le mois
    const r = computeBudget({ ...b, today: '2026-12-30' })
    expect(r.daysLeft).toBe(2)
    expect(r.weekLeft).toBe(r.daily * 2)
    // 2026-12-07 est un lundi : 7 jours
    const r2 = computeBudget({ ...b, today: '2026-12-07', expenses: [{ date: '2026-12-07', share: 500 }] })
    expect(r2.weekLeft).toBe(r2.daily * 7 - 500)
  })

  it('une dépense datée plus tard dans le mois est déjà retirée du budget par jour', () => {
    const b = { ...base, incomes: [{ sourceId: 1, amount: 310000, month: '2026-12' }], charges: 0, savings: 0 }
    const r = computeBudget({ ...b, today: '2026-12-01', expenses: [{ date: '2026-12-20', share: 31000 }] })
    expect(r.daily).toBe(Math.floor((310000 - 31000) / 31))
    expect(r.monthLeft).toBe(279000)
  })

  it('mois passé : plus de budget par jour', () => {
    const r = computeBudget({ ...base, today: '2027-01-03' })
    expect(r.daysLeft).toBe(0)
    expect(r.todayLeft).toBe(0)
    expect(r.days.every((d) => d.state === 'past')).toBe(true)
  })
})

describe('incomeMonthFor', () => {
  it('salaire reçu après le 25 → mois suivant', () => {
    expect(incomeMonthFor('2026-11-28', true)).toBe('2026-12')
    expect(incomeMonthFor('2026-12-31', true)).toBe('2027-01')
    expect(incomeMonthFor('2026-12-03', true)).toBe('2026-12')
    expect(incomeMonthFor('2026-11-28', false)).toBe('2026-11')
  })
})
