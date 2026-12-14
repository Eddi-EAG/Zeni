import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Account, type Category, type IncomeSource, type Pot, type Tx, type TxKind } from '../db'
import { useCategories, usePots, useSources } from '../data'
import { addMonths, dayLabel, monthLabel, monthOf } from '../lib/dates'
import { eur } from '../lib/money'
import { sum } from '../lib/budget'
import { catColor, Icon, Seg, stagger } from '../ui/kit'
import { Odo } from '../ui/Odo'
import type { AddPreset } from './AddSheet'

export function TxRow({ tx, categories, accounts, sources, pots, today, onOpen, showDate }: {
  tx: Tx; categories: Category[]; accounts: Account[]; sources: IncomeSource[]; pots: Pot[]; today: string; onOpen: () => void; showDate?: boolean
}) {
  const cat = categories.find((c) => c.id === tx.categoryId)
  const acc = (id?: number) => accounts.find((a) => a.id === id)?.name ?? '?'
  let title = tx.label ?? ''
  let meta = ''
  let cls = ''
  let sign = '−'
  let color = catColor(cat?.hue)
  if (tx.kind === 'expense') {
    title ||= cat?.name ?? 'Dépense'
    meta = tx.accountId ? acc(tx.accountId) : 'Avancé par quelqu’un'
    if (tx.share !== tx.amount) meta += ` · ta part ${eur(tx.share)}`
    if (tx.amount < 0) { meta = `Remboursement · ${meta}`; cls = 'in'; sign = '+' }
  } else if (tx.kind === 'income') {
    title ||= sources.find((s) => s.id === tx.sourceId)?.name ?? 'Revenu'
    meta = `${acc(tx.accountId)}${tx.month !== monthOf(tx.date) ? ` · budget de ${monthLabel(tx.month)}` : ''}`
    cls = 'in'; sign = '+'; color = 'var(--mint)'
  } else if (tx.kind === 'saving') {
    title ||= pots.find((p) => p.id === tx.potId)?.name ?? 'Épargne'
    meta = `Épargne · ${acc(tx.accountId)}`
    cls = 'sav'; sign = '→'; color = 'var(--cyan)'
    if (tx.amount < 0) { meta = `Retrait d’épargne · vers ${acc(tx.accountId)}`; cls = 'in'; sign = '+' }
  } else {
    title ||= `${acc(tx.accountId)} → ${acc(tx.toAccountId)}`
    meta = 'Virement interne'
    cls = 'tr'; sign = ''; color = 'var(--faint)'
  }
  if (showDate) meta = `${dayLabel(tx.date, today)} · ${meta}`
  return (
    <button className="row" onClick={onOpen}>
      <i className="dot" style={{ background: color }} />
      <span className="main">
        <span className="title" style={{ display: 'block' }}>{title}</span>
        <span className="meta">{meta}</span>
      </span>
      <span className={`amt ${cls}`}>{sign}{eur(Math.abs(tx.amount))}</span>
    </button>
  )
}

const FILTERS: { k: TxKind | 'all'; label: string }[] = [
  { k: 'all', label: 'Tout' },
  { k: 'expense', label: 'Dépenses' },
  { k: 'income', label: 'Revenus' },
  { k: 'saving', label: 'Épargne' },
  { k: 'transfer', label: 'Virements' },
]

export function History({ today, onOpen, onImport, onReport }: { today: string; onOpen: (p: AddPreset) => void; onImport: () => void; onReport: (month: string) => void }) {
  const [month, setMonth] = useState(monthOf(today))
  const [filter, setFilter] = useState<TxKind | 'all'>('all')
  const [catId, setCatId] = useState<number | null>(null)
  const [q, setQ] = useState('')
  const [mdir, setMdir] = useState<'l' | 'r' | 'none'>('none')
  const moveMonth = (n: number) => { setMdir(n > 0 ? 'r' : 'l'); setMonth(addMonths(month, n)) }
  const categories = useCategories() ?? []
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? []
  const sources = useSources() ?? []
  const pots = usePots() ?? []
  // par date réelle (un salaire du 28 apparaît le 28)
  const txs = useLiveQuery(
    () => db.txs.where('date').between(`${month}-01`, `${month}-31`, true, true).toArray(),
    [month],
  ) ?? []

  const shown = useMemo(() => {
    // sans accents ni majuscules : « metro » trouve « Métro »
    const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    const needle = norm(q.trim())
    return txs
      .filter((t) => filter === 'all' || t.kind === filter)
      .filter((t) => catId == null || t.categoryId === catId)
      .filter((t) => {
        if (!needle) return true
        const c = categories.find((x) => x.id === t.categoryId)?.name ?? ''
        const p = pots.find((x) => x.id === t.potId)?.name ?? ''
        const s = sources.find((x) => x.id === t.sourceId)?.name ?? ''
        const a = accounts.filter((x) => x.id === t.accountId || x.id === t.toAccountId).map((x) => x.name).join(' ')
        const amt = (Math.abs(t.amount) / 100).toFixed(2)
        return norm(`${t.label ?? ''} ${c} ${p} ${s} ${a} ${amt} ${amt.replace('.', ',')}`).includes(needle)
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
  }, [txs, filter, catId, q, categories, pots, sources, accounts])

  const byDay = new Map<string, Tx[]>()
  for (const t of shown) byDay.set(t.date, [...(byDay.get(t.date) ?? []), t])

  let n = 0 // index de cascade
  const spent = sum(shown.filter((t) => t.kind === 'expense').map((t) => t.share))

  return (
    <>
      <header className="top">
        <h1>Historique</h1>
      </header>
      {/* sur sa propre ligne : à côté du titre, il passait sous les boutons palette et réglages */}
      <div className="month-nav">
        <button className="link icon-btn" aria-label="Mois précédent" onClick={() => moveMonth(-1)}>‹</button>
        <span className={`sub screen-in-${mdir}`} key={month}>{monthLabel(month)}</span>
        <button className="link icon-btn" aria-label="Mois suivant" onClick={() => moveMonth(1)}>›</button>
      </div>

      <div className="inline" style={{ marginBottom: 'var(--s3)', gap: 'var(--s2)' }}>
        <input className="input" type="search" placeholder="Rechercher" aria-label="Rechercher une note, une catégorie ou un montant" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
        <button className="btn small ghost import-btn" onClick={() => onReport(month)} aria-label={`Bilan de ${monthLabel(month)}`}>{Icon.chart}<span>Bilan</span></button>
        <button className="btn small ghost import-btn" onClick={onImport} aria-label="Importer un relevé PDF">{Icon.upload}<span>PDF</span></button>
      </div>
      <Seg label="Filtrer" style={{ marginBottom: 'var(--s3)' }}>
        {FILTERS.map((f) => <button key={f.k} aria-pressed={filter === f.k} onClick={() => { setFilter(f.k); setCatId(null) }}>{f.label}</button>)}
      </Seg>
      {filter === 'expense' && (
        <div className="chips" style={{ marginBottom: 'var(--s3)' }}>
          {categories.map((c, i) => (
            <button key={c.id} className="chip st" style={{ ['--c' as string]: catColor(c.hue), ...stagger(i) }} aria-pressed={catId === c.id} onClick={() => setCatId(catId === c.id ? null : c.id!)}>
              <i className="dot" style={{ background: catColor(c.hue) }} />{c.name}
            </button>
          ))}
        </div>
      )}
      {(filter === 'expense' || filter === 'all') && shown.length > 0 && (
        <p className="muted">Dépensé (ta part) : <span className="num" aria-label={eur(spent)}><Odo text={eur(spent)} /></span></p>
      )}

      <div key={`${filter}|${catId}|${month}`} className={`screen-in-${mdir === 'none' ? 'r' : mdir}`}>
      {shown.length === 0 && <div className="empty st">{txs.length === 0 ? `Rien de noté en ${monthLabel(month)}.` : q.trim() ? 'Aucune opération ne correspond à ta recherche.' : 'Aucune opération pour ce filtre.'}</div>}
      {[...byDay.entries()].map(([day, list]) => (
        <section key={day}>
          <div className="day-head st" style={stagger(n++)}>
            <span>{dayLabel(day, today)}</span>
            {(filter === 'all' || filter === 'expense') && list.some((t) => t.kind === 'expense') && <span className="num">{eur(sum(list.filter((t) => t.kind === 'expense').map((t) => t.share)))}</span>}
          </div>
          <ul className="list">
            {list.map((t) => <li key={t.id} className="st" style={stagger(n++)}><TxRow tx={t} categories={categories} accounts={accounts} sources={sources} pots={pots} today={today} onOpen={() => onOpen(t)} /></li>)}
          </ul>
        </section>
      ))}
      </div>
    </>
  )
}
