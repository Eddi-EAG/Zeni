import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV, setKV } from './db'
import { addMonths, monthOf, todayISO } from './lib/dates'
import { computeBudget, sum } from './lib/budget'

/** Charges et épargne prévues d'un mois, figées pendant ce mois (les bilans passés ne bougent plus si on change ses réglages). */
export interface Plan { charges: number; savings: number }
export const planKey = (month: string) => `plan:${month}`

/** Enregistre le plan du mois en cours s'il a changé. */
export async function recordPlan(month: string) {
  const [charges, pots] = await Promise.all([db.charges.toArray(), db.pots.toArray()])
  const plan: Plan = { charges: sum(charges.map((c) => c.amount)), savings: sum(pots.map((p) => p.monthly)) }
  const old = await getKV<Plan | null>(planKey(month), null)
  if (!old || old.charges !== plan.charges || old.savings !== plan.savings) await setKV(planKey(month), plan)
}

export async function loadBudget(month: string, today: string) {
  const prev = addMonths(month, -1)
  const past = month < monthOf(todayISO())
  const [sources, charges, pots, monthTxs, prevTxs, plan, start] = await Promise.all([
    db.sources.toArray(),
    db.charges.toArray(),
    db.pots.toArray(),
    db.txs.where('month').equals(month).toArray(),
    db.txs.where('month').equals(prev).toArray(),
    past ? getKV<Plan | null>(planKey(month), null) : null,
    trackingStart(),
  ])
  const incomes = [...monthTxs, ...prevTxs]
    .filter((t) => t.kind === 'income' && t.sourceId != null)
    .map((t) => ({ sourceId: t.sourceId!, amount: t.amount, month: t.month }))
  const result = computeBudget({
    month,
    today,
    sources: sources.map((s) => ({ id: s.id!, name: s.name, estimate: s.estimate })),
    incomes,
    charges: plan?.charges ?? sum(charges.map((c) => c.amount)),
    savings: plan?.savings ?? sum(pots.map((p) => p.monthly)),
    fromSavings: -sum(monthTxs.filter((t) => t.kind === 'saving' && t.amount < 0).map((t) => t.amount)),
    expenses: monthTxs.filter((t) => t.kind === 'expense').map((t) => ({ date: t.date, share: t.share })),
    start,
  })
  return { result, monthTxs, sources, pots }
}

/** Premier jour suivi : le début de Zeni, ou une opération plus ancienne (relevé importé). */
export async function trackingStart() {
  const [started, first] = await Promise.all([getKV<string | null>('startedAt', null), db.txs.orderBy('date').first()])
  const dates = [started, first?.date].filter((d): d is string => !!d)
  return dates.length ? dates.sort()[0] : undefined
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
