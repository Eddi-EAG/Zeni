import { describe, expect, it } from 'vitest'
import { byCategory, recurring, savingsIdea, topExpenses, type TxLite } from './report'

const e = (month: string, day: string, share: number, label: string, categoryId = 1): TxLite =>
  ({ kind: 'expense', date: `${month}-${day}`, month, amount: share, share, label, categoryId })

describe('bilan du mois', () => {
  const oct = [e('2026-10', '03', 1299, 'Google YouTube', 5), e('2026-10', '05', 6000, 'Leclerc', 1)]
  const nov = [
    e('2026-11', '29', 1299, 'Google YouTube', 5),
    e('2026-11', '02', 2000, 'Leclerc', 1), e('2026-11', '10', 3000, 'Leclerc', 1), e('2026-11', '20', 2500, 'Leclerc', 1),
    e('2026-11', '24', 100000, 'Hôtel', 7),
    { ...e('2026-11', '14', -660, 'Planity', 10) },
  ]

  it('dépenses par catégorie, remboursements déduits, avec le mois précédent', () => {
    const c = byCategory(nov, oct)
    expect(c[0]).toMatchObject({ categoryId: 7, spent: 100000, prev: 0 })
    expect(c.find((x) => x.categoryId === 1)).toMatchObject({ spent: 7500, prev: 6000 })
    expect(c.find((x) => x.categoryId === 10)).toBeUndefined() // que du remboursement : pas affiché
  })

  it('plus grosses dépenses', () => {
    expect(topExpenses(nov, 2).map((t) => t.label)).toEqual(['Hôtel', 'Leclerc'])
  })

  it('repère un abonnement, pas les courses répétées', () => {
    const r = recurring('2026-11', [...oct, ...nov])
    expect(r.map((x) => x.name)).toEqual(['Google YouTube'])
    expect(r[0]).toMatchObject({ monthly: 1299, months: 2 })
  })

  it('proposition d’épargne : la moitié de la marge moyenne, arrondie à 5 €', () => {
    expect(savingsIdea([20000, 10000])).toEqual({ leftover: 10000, raise: 7500 })
    expect(savingsIdea([-5000])).toEqual({ leftover: -5000, raise: 0 })
    expect(savingsIdea([800])).toEqual({ leftover: 800, raise: 0 })
  })
})
