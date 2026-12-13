import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { addMonths, todayISO } from './lib/dates'
import { computeBudget, sum } from './lib/budget'

export async function loadBudget(month: string, today: string) {
  const prev = addMonths(month, -1)
  const [sources, charges, pots, monthTxs, prevTxs] = await Promise.all([
    db.sources.toArray(),
    db.charges.toArray(),
    db.pots.toArray(),
    db.txs.where('month').equals(month).toArray(),
    db.txs.where('month').equals(prev).toArray(),
  ])
  const incomes = [...monthTxs, ...prevTxs]
    .filter((t) => t.kind === 'income' && t.sourceId != null)
    .map((t) => ({ sourceId: t.sourceId!, amount: t.amount, month: t.month }))
  const result = computeBudget({
    month,
    today,
    sources: sources.map((s) => ({ id: s.id!, name: s.name, estimate: s.estimate })),
    incomes,
    charges: sum(charges.map((c) => c.amount)),
    savings: sum(pots.map((p) => p.monthly)),
    fromSavings: -sum(monthTxs.filter((t) => t.kind === 'saving' && t.amount < 0).map((t) => t.amount)),
    expenses: monthTxs.filter((t) => t.kind === 'expense').map((t) => ({ date: t.date, share: t.share })),
  })
  return { result, monthTxs, sources, pots }
}

export function useBudget(month: string, today: string) {
  return useLiveQuery(() => loadBudget(month, today), [month, today])
}

/** Date du jour, remise à jour quand on revient sur l'appli ou à minuit. */
export function useToday() {
  const [today, setToday] = useState(todayISO)
  useEffect(() => {
    const tick = () => setToday(todayISO())
    const id = setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  return today
}

export const useAccounts = () => useLiveQuery(() => db.accounts.toArray(), [])
export const useCategories = () => useLiveQuery(() => db.categories.orderBy('order').toArray(), [])
export const usePots = () => useLiveQuery(() => db.pots.toArray(), [])
export const useSources = () => useLiveQuery(() => db.sources.toArray(), [])

export async function potBalances() {
  const pots = await db.pots.toArray()
  const saves = await db.txs.where('kind').equals('saving').toArray()
  return new Map(pots.map((p) => [p.id!, p.initial + sum(saves.filter((s) => s.potId === p.id).map((s) => s.amount))]))
}
