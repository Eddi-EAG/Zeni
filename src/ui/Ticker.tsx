import { useEffect, useRef } from 'react'
import type { Category, IncomeSource, Pot, Tx } from '../db'

/** Bandeau défilant des dernières opérations, comme un ticker de bourse. */
export function Ticker({ txs, categories, sources, pots }: { txs: Tx[]; categories: Category[]; sources: IncomeSource[]; pots: Pot[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const newest = txs[0]?.id
  const prev = useRef(newest)
  useEffect(() => {
    if (prev.current !== undefined && newest !== prev.current && ref.current) {
      ref.current.classList.remove('flash')
      void ref.current.offsetWidth
      ref.current.classList.add('flash')
    }
    prev.current = newest
  }, [newest])

  if (!txs.length) return null
  const items = txs.map((t) => {
    const fmt = (c: number) => new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(c / 100)
    if (t.kind === 'expense' && t.share < 0) return { k: 'up', text: `${t.label ?? 'Remboursement'} ▲ +${fmt(-t.share)}` }
    if (t.kind === 'expense') {
      const name = t.label ?? categories.find((c) => c.id === t.categoryId)?.name ?? 'Dépense'
      // avancé en entier pour quelqu'un : rien sur ton budget, on montre le montant avancé
      if (t.share === 0) return { k: 'dn', text: `${name} ⇢ avancé ${fmt(t.amount)}` }
      return { k: 'dn', text: `${name} ▼ −${fmt(t.share)}` }
    }
    if (t.kind === 'income') return { k: 'up', text: `${t.label ?? sources.find((s) => s.id === t.sourceId)?.name ?? 'Revenu'} ▲ +${fmt(t.amount)}` }
    if (t.kind === 'saving' && t.amount < 0) return { k: 'up', text: `${pots.find((p) => p.id === t.potId)?.name ?? 'Épargne'} ◇ retrait +${fmt(-t.amount)}` }
    if (t.kind === 'saving') return { k: 'sv', text: `${pots.find((p) => p.id === t.potId)?.name ?? 'Épargne'} ◆ ${fmt(t.amount)}` }
    return { k: 'tr', text: `Virement ⇄ ${fmt(t.amount)}` }
  })
  const row = items.map((it, i) => <span key={i} className={it.k}>{it.text}</span>)
  return (
    <div className="tape" ref={ref} aria-label="Dernières opérations">
      <div className="tape-in" style={{ animationDuration: `${Math.max(14, items.length * 4)}s` }}>
        {row}
        <span aria-hidden="true" style={{ display: 'contents' }}>{row}</span>
      </div>
    </div>
  )
}
