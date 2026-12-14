import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV, setKV, type Pot } from '../db'
import { loadBudget, potBalances, useCategories } from '../data'
import { addMonths, daysInMonth, monthLabel, monthOf, todayISO } from '../lib/dates'
import { eur } from '../lib/money'
import { sum } from '../lib/budget'
import { byCategory, recurring, savingsIdea, topExpenses } from '../lib/report'
import { Neon, Sheet, catColor, stagger, toast } from '../ui/kit'

const endOf = (m: string) => `${m}-${String(daysInMonth(m)).padStart(2, '0')}`

async function loadReport(month: string, today: string) {
  const current = month === monthOf(today)
  const { result, monthTxs, pots } = await loadBudget(month, current ? today : endOf(month))
  const prev = addMonths(month, -1)
  const [prevTxs, prev2Txs, balances] = await Promise.all([
    db.txs.where('month').equals(prev).toArray(),
    db.txs.where('month').equals(addMonths(month, -2)).toArray(),
    potBalances(),
  ])
  // marge des mois terminés (jusqu'à 3), pour la proposition d'épargne
  const done = [addMonths(month, -2), prev, month].filter((m) => m < monthOf(today))
  const leftovers: number[] = []
  for (const m of done) {
    const has = await db.txs.where('month').equals(m).count()
    if (!has) continue
    // la proposition d'épargne ne se fonde que sur des mois dont les revenus ont vraiment été notés
    const r = m === month ? result : (await loadBudget(m, endOf(m))).result
    if (r.pending === 0) leftovers.push(r.monthLeft)
  }
  const raised = (await getKV<string | null>('lastSavingsRaise', null)) === month
  return { current, result, monthTxs, prevTxs, prev2Txs, pots, balances, leftovers, raised }
}

export function ReportSheet({ month, today, onClose }: { month: string; today: string; onClose: () => void }) {
  const data = useLiveQuery(() => loadReport(month, today), [month, today])
  const categories = useCategories() ?? []
  const cat = (id?: number) => categories.find((c) => c.id === id)

  if (!data) return <Sheet title={`Bilan · ${monthLabel(month)}`} onClose={onClose}><p className="muted">Calcul…</p></Sheet>
  const { current, result: r, monthTxs, prevTxs, prev2Txs, pots, balances, leftovers, raised } = data

  const spentNet = r.spent
  const cats = byCategory(monthTxs, prevTxs)
  const top = topExpenses(monthTxs)
  const subs = recurring(month, [...monthTxs, ...prevTxs, ...prev2Txs])
  const subsTotal = sum(subs.map((s) => s.monthly))
  const saved = (p: Pot) => sum(monthTxs.filter((t) => t.kind === 'saving' && t.potId === p.id).map((t) => t.amount))
  const savedTotal = sum(pots.map(saved))
  const idea = savingsIdea(leftovers)
  // le pot à renflouer en premier : précaution pas encore à son objectif, sinon le premier pot
  const target = pots.find((p) => p.type === 'precaution' && (!p.target || (balances.get(p.id!) ?? 0) < p.target)) ?? pots[0]
  const maxCat = Math.max(1, ...cats.map((c) => c.spent))

  async function applyIdea() {
    if (!target || !idea.raise) return
    await db.pots.update(target.id!, { monthly: target.monthly + idea.raise })
    await setKV('lastSavingsRaise', month)
    toast(`${target.name} : ${eur(target.monthly + idea.raise)} par mois à partir de maintenant.`)
  }

  const over = r.monthLeft < 0
  return (
    <Sheet title={`Bilan · ${monthLabel(month)}`} onClose={onClose}>
      <section className={`report-hero st ${over ? 'over' : ''}`} style={stagger(0)}>
        <span className="hero-label">{over ? (current ? 'Déjà dépassé ce mois-ci de' : 'Budget dépassé de') : current ? 'Reste ce mois-ci (en cours)' : 'Marge à la fin du mois'}</span>
        <Neon cents={Math.abs(r.monthLeft)} />
        <p className="muted">
          {over
            ? 'L’épargne prévue n’a pas été touchée, mais le budget libre a débordé.'
            : current ? `Encore ${r.daysLeft} jour${r.daysLeft > 1 ? 's' : ''} à tenir.` : 'Tout ce qui reste ici, tu aurais pu le mettre de côté.'}
        </p>
      </section>

      <div className="panel totals st" style={stagger(1)}>
        <div><span>{r.pending > 0 ? (current ? 'Revenus (dont attendus)' : 'Revenus (estimés, non notés)') : 'Revenus'}</span><span className="num">{eur(r.income)}</span></div>
        <div><span>Charges fixes</span><span className="num">{r.charges ? '−' : ''}{eur(r.charges)}</span></div>
        <div><span>Épargne prévue</span><span className="num">−{eur(r.savings)}</span></div>
        {r.fromSavings > 0 && <div><span>Repris de l’épargne</span><span className="num">+{eur(r.fromSavings)}</span></div>}
        <div className="sum"><span>Budget libre</span><span className="num">{eur(r.free)}</span></div>
        <div><span>Dépensé (net)</span><span className="num">−{eur(spentNet)}</span></div>
        <div className="sum"><span>{over ? 'Dépassement' : 'Marge'}</span><span className={`num ${over ? 'neg' : 'pos'}`}>{eur(r.monthLeft)}</span></div>
      </div>

      {cats.length > 0 && (
        <section className="st" style={stagger(2)}>
          <h2>Où est parti l’argent</h2>
          <ul className="bars">
            {cats.map((c, i) => {
              const k = cat(c.categoryId)
              const diff = c.prev ? Math.round(((c.spent - c.prev) / c.prev) * 100) : null
              return (
                <li key={c.categoryId ?? 'none'} style={{ ['--c' as string]: catColor(k?.hue), ['--w' as string]: c.spent / maxCat, ...stagger(i) }}>
                  <div className="bar-top">
                    <span>{k?.name ?? 'Sans catégorie'}</span>
                    <span className="num">{eur(c.spent)}</span>
                  </div>
                  <i className="bar" />
                  <span className="bar-meta">
                    {Math.round(c.share * 100)} % des dépenses
                    {diff != null && <> · {diff === 0 ? 'stable' : <b className={diff > 0 ? 'neg' : 'pos'}>{diff > 0 ? '▲' : '▼'} {Math.abs(diff)} %</b>} vs {monthLabel(addMonths(month, -1)).split(' ')[0]}</>}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {top.length > 0 && (
        <section className="st" style={stagger(3)}>
          <h2>Les plus grosses dépenses</h2>
          <ul className="list">
            {top.map((t, i) => (
              <li key={i} className="report-line"><i className="dot" style={{ background: catColor(cat(t.categoryId)?.hue) }} />
                <span>{t.label ?? cat(t.categoryId)?.name ?? 'Dépense'}</span><span className="num">{eur(t.share)}</span></li>
            ))}
          </ul>
        </section>
      )}

      <section className="st" style={stagger(4)}>
        <h2>Épargne versée</h2>
        {pots.length === 0 ? <p className="muted">Aucun pot d’épargne.</p> : (
          <ul className="list">
            {pots.map((p) => (
              <li key={p.id} className="report-line"><i className="dot" style={{ background: 'var(--cyan)' }} />
                <span>{p.name}<small className="muted"> · prévu {eur(p.monthly)}</small></span>
                <span className="num" style={{ color: saved(p) >= p.monthly && p.monthly > 0 ? 'var(--mint)' : undefined }}>{eur(saved(p))}</span></li>
            ))}
            {r.fromSavings > 0 && <li className="report-line"><span className="muted">dont repris ce mois</span><span className="num muted">−{eur(r.fromSavings)}</span></li>}
            <li className="report-line sum"><span>Total versé (net)</span><span className="num">{eur(savedTotal)}</span></li>
          </ul>
        )}
      </section>

      <section className="st" style={stagger(5)}>
        <h2>Ce qui revient chaque mois</h2>
        {subs.length === 0
          ? <p className="muted">Rien de repéré pour l’instant : il faut au moins deux mois d’historique avec le même libellé.</p>
          : (
            <>
              <ul className="list">
                {subs.map((s) => (
                  <li key={s.name} className="report-line"><i className="dot" style={{ background: catColor(cat(s.categoryId)?.hue) }} />
                    <span>{s.name}<small className="muted"> · {s.months} mois</small></span><span className="num">{eur(s.monthly)}</span></li>
                ))}
                <li className="report-line sum"><span>Par mois</span><span className="num">{eur(subsTotal)}</span></li>
              </ul>
              <p className="muted">Soit {eur(subsTotal * 12)} par an. Si tu n’utilises plus l’un d’eux, c’est l’économie la plus facile.</p>
            </>
          )}
      </section>

      {!current && (
        <section className="panel report-idea st" style={stagger(6)}>
          <h2 style={{ marginTop: 0 }}>Et le mois prochain ?</h2>
          {raised ? (
            <p>C’est fait : ton épargne a été augmentée à partir de ce bilan.</p>
          ) : idea.raise > 0 && target ? (
            <>
              <p>{leftovers.length > 1 ? `Sur tes ${leftovers.length} derniers mois, il t’est resté en moyenne ${eur(sum(leftovers) / leftovers.length)}.` : `Ce mois, il t’est resté ${eur(leftovers[0])}.`}
                Tu pourrais mettre <b className="num">{eur(idea.raise)}</b> de plus par mois sur <b>{target.name}</b>, et garder l’autre moitié comme marge.</p>
              <button className="btn block" onClick={applyIdea}>Passer {target.name} à {eur(target.monthly + idea.raise)} par mois</button>
            </>
          ) : leftovers.length === 0 ? (
            <p>Note tes vrais revenus de ce mois (onglet + → Revenu) pour avoir une proposition fiable.</p>
          ) : over || idea.leftover < 0 ? (
            <p>Ce mois a débordé : garde ton épargne prévue telle quelle et regarde les catégories qui ont le plus augmenté.</p>
          ) : (
            <p>Pas assez de marge pour proposer plus d’épargne. Ton plan actuel tient la route.</p>
          )}
          <p className="faint" style={{ fontSize: 12, marginBottom: 0 }}>Calcul fait sur tes propres chiffres, pas un conseil financier.</p>
        </section>
      )}
    </Sheet>
  )
}
