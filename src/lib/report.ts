/**
 * Bilan d'un mois : où est parti l'argent, ce qui revient chaque mois, et combien tu aurais pu mettre de côté.
 * Fonctions pures, testées. Rien ici n'est du conseil financier : uniquement du calcul sur tes propres chiffres.
 */
import { sum } from './budget'

export interface TxLite {
  kind: 'expense' | 'income' | 'transfer' | 'saving'
  date: string
  month: string
  amount: number
  share: number
  categoryId?: number
  potId?: number
  label?: string
}

export interface CatLine { categoryId?: number; spent: number; prev: number; share: number }
export interface Recurring { name: string; monthly: number; months: number; categoryId?: number }

/** Dépenses nettes par catégorie (remboursements déduits), comparées au mois précédent. */
export function byCategory(month: TxLite[], prev: TxLite[]): CatLine[] {
  const tally = (list: TxLite[]) => {
    const m = new Map<number | undefined, number>()
    for (const t of list) if (t.kind === 'expense') m.set(t.categoryId, (m.get(t.categoryId) ?? 0) + t.share)
    return m
  }
  const now = tally(month)
  const before = tally(prev)
  const total = sum([...now.values()].filter((v) => v > 0))
  return [...now.entries()]
    .filter(([, v]) => v > 0)
    .map(([categoryId, spent]) => ({ categoryId, spent, prev: Math.max(0, before.get(categoryId) ?? 0), share: total ? spent / total : 0 }))
    .sort((a, b) => b.spent - a.spent)
}

/** Les plus grosses dépenses du mois. */
export function topExpenses(month: TxLite[], n = 5) {
  return month.filter((t) => t.kind === 'expense' && t.share > 0).sort((a, b) => b.share - a.share).slice(0, n)
}

/** Libellé ramené à l'essentiel pour reconnaître le même commerçant d'un mois à l'autre. */
export const normName = (s?: string) =>
  (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * Abonnements probables : même libellé payé sur au moins 2 mois différents (parmi le mois et les 2 d'avant),
 * avec un montant proche (±20 %). Les petits achats répétés au même endroit (courses) sont écartés
 * s'il y en a plus de 2 par mois.
 */
export function recurring(month: string, txs: TxLite[]): Recurring[] {
  const groups = new Map<string, TxLite[]>()
  for (const t of txs) {
    if (t.kind !== 'expense' || t.share <= 0) continue
    const k = normName(t.label)
    if (!k) continue
    groups.set(k, [...(groups.get(k) ?? []), t])
  }
  const out: Recurring[] = []
  for (const list of groups.values()) {
    const months = new Set(list.map((t) => t.month))
    if (months.size < 2 || !months.has(month)) continue
    const perMonth = [...months].map((m) => list.filter((t) => t.month === m))
    if (perMonth.some((l) => l.length > 2)) continue // trop fréquent : ce sont des achats, pas un abonnement
    const amounts = perMonth.map((l) => sum(l.map((t) => t.share)))
    const avg = sum(amounts) / amounts.length
    if (amounts.some((a) => Math.abs(a - avg) > avg * 0.2)) continue
    const last = list.filter((t) => t.month === month)
    out.push({ name: last[0].label ?? '', monthly: sum(last.map((t) => t.share)), months: months.size, categoryId: last[0].categoryId })
  }
  return out.sort((a, b) => b.monthly - a.monthly)
}

export interface SavingsIdea {
  /** Ce qui restait du budget libre à la fin du mois (négatif = dépassement). */
  leftover: number
  /** Proposition de hausse de l'épargne mensuelle (arrondie à 5 €), 0 si rien à proposer. */
  raise: number
}

/**
 * Proposition : la moitié de la marge moyenne des derniers mois (pas tout, pour garder du mou),
 * arrondie à 5 € en dessous. Rien si la moyenne est négative ou trop faible.
 */
export function savingsIdea(leftovers: number[]): SavingsIdea {
  const leftover = leftovers[leftovers.length - 1] ?? 0
  const avg = leftovers.length ? sum(leftovers) / leftovers.length : 0
  const raise = Math.floor((avg / 2) / 500) * 500
  return { leftover, raise: raise >= 500 ? raise : 0 }
}
