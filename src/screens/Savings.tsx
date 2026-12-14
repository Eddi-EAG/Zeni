import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Pot, type PotType } from '../db'
import { potBalances, useAccounts } from '../data'
import { monthOf } from '../lib/dates'
import { eur, parseAmount, toInput } from '../lib/money'
import { sum } from '../lib/budget'
import { MoneyInput, Sheet, toast, Seg, stagger, useCloseRef } from '../ui/kit'
import { Odo } from '../ui/Odo'
import type { AddPreset } from './AddSheet'

export const POT_TYPES: { k: PotType; label: string; help: string }[] = [
  { k: 'precaution', label: 'Précaution', help: 'Ton matelas de sécurité (LEP). Vise environ 3 mois de dépenses.' },
  { k: 'objectif', label: 'Objectif', help: 'Un achat ou un projet avec un montant et une date.' },
  { k: 'long', label: 'Long terme', help: 'Ce que tu verses sur PEA, ETF ou crypto. On compte seulement tes versements.' },
]

function monthsUntil(from: string, deadline: string) {
  const [y1, m1] = from.split('-').map(Number)
  const [y2, m2] = deadline.split('-').map(Number)
  return Math.max(1, (y2 - y1) * 12 + (m2 - m1))
}

export function Savings({ today, onAdd }: { today: string; onAdd: (p: AddPreset) => void }) {
  const pots = useLiveQuery(() => db.pots.toArray(), []) ?? []
  const balances = useLiveQuery(potBalances, []) ?? new Map<number, number>()
  const month = monthOf(today)
  const savedThisMonth = useLiveQuery(() => db.txs.where('month').equals(month).filter((t) => t.kind === 'saving').toArray(), [month]) ?? []
  const [edit, setEdit] = useState<Partial<Pot> | null>(null)

  const planned = sum(pots.map((p) => p.monthly))
  const done = sum(savedThisMonth.filter((t) => t.amount > 0).map((t) => t.amount))
  const taken = -sum(savedThisMonth.filter((t) => t.amount < 0).map((t) => t.amount))
  const total = sum([...balances.values()])

  return (
    <>
      <header className="top">
        <h1>Épargne</h1>
        <button className="btn small ghost" onClick={() => setEdit({ type: 'objectif', monthly: 0, initial: 0 })}>Nouveau pot</button>
      </header>

      <div className="panel totals st" style={{ marginTop: 0 }}>
        <div><span>Total épargné</span><span className="num savings-total" aria-label={eur(total)}><Odo text={eur(total)} /></span></div>
        <div><span className="muted">Prévu ce mois (déjà retiré du budget)</span><span className="num muted">{eur(planned)}</span></div>
        <div><span className="muted">Versé ce mois</span><span className="num muted" aria-label={eur(done)}><Odo text={eur(done)} /></span></div>
        {taken > 0 && <div><span className="muted">Repris ce mois (ajouté au budget)</span><span className="num muted">+{eur(taken)}</span></div>}
      </div>
      {planned > done && <p className="muted st" style={{ marginTop: 'var(--s3)', ...stagger(1) }}>Il reste <span className="num">{eur(planned - done)}</span> à virer vers tes pots ce mois-ci.</p>}

      {pots.length === 0 && <div className="empty">Pas encore de pot. Commence par ton LEP en « Précaution ».</div>}
      {(() => { let n = 2; return POT_TYPES.map((t) => {
        const list = pots.filter((p) => p.type === t.k)
        if (!list.length) return null
        return (
          <section key={t.k}>
            <h2 className="st" style={stagger(n++)}>{t.label}</h2>
            {list.map((p) => {
              const i = n++
              const bal = balances.get(p.id!) ?? p.initial
              const pct = p.target ? Math.max(0, Math.min(100, (bal / p.target) * 100)) : 0
              const late = !!p.deadline && p.deadline < month && bal < (p.target ?? 0)
              const need = p.target && p.deadline && !late ? Math.ceil(Math.max(0, p.target - bal) / monthsUntil(month, p.deadline)) : 0
              return (
                <div className="pot st" key={p.id} style={stagger(i)}>
                  <div className="pot-head">
                    <button className="link pot-name" style={{ color: 'var(--text)' }} onClick={() => setEdit(p)}>{p.name}</button>
                    <span className="pot-bal" aria-label={eur(bal)}><Odo text={eur(bal)} /></span>
                  </div>
                  {p.target ? (
                    <>
                      <div className="gauge" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%`, ...stagger(i) }} /></div>
                      <div className="muted" style={{ fontSize: 14 }}>
                        {Math.round(pct)} % de {eur(p.target)}
                        {need > 0 && <> · il faut {eur(need)} par mois pour tenir la date</>}
                        {late && <> · date dépassée</>}
                      </div>
                    </>
                  ) : null}
                  <div className="inline" style={{ justifyContent: 'space-between', marginTop: 'var(--s3)' }}>
                    <span className="muted" style={{ fontSize: 14 }}>{eur(p.monthly)} par mois</span>
                    <span className="inline">
                      {bal > 0 && <button className="btn ghost small" onClick={() => onAdd({ kind: 'saving', potId: p.id, withdraw: true, accountId: undefined })}>Retirer</button>}
                      <button className="btn cyan small" onClick={() => onAdd({ kind: 'saving', potId: p.id, amount: p.monthly, accountId: undefined })}>Verser</button>
                    </span>
                  </div>
                </div>
              )
            })}
          </section>
        )
      }) })()}

      {edit && <PotEditor pot={edit} onClose={() => setEdit(null)} />}
    </>
  )
}

export function PotEditor({ pot, onClose }: { pot: Partial<Pot>; onClose: () => void }) {
  const closeRef = useCloseRef()
  const close = () => (closeRef.current ?? onClose)()
  const accounts = useAccounts() ?? []
  const [name, setName] = useState(pot.name ?? '')
  const [type, setType] = useState<PotType>(pot.type ?? 'objectif')
  const [monthly, setMonthly] = useState(toInput(pot.monthly ?? 0))
  const [target, setTarget] = useState(toInput(pot.target ?? 0))
  const [deadline, setDeadline] = useState(pot.deadline ?? '')
  const [initial, setInitial] = useState(toInput(pot.initial ?? 0))
  const [accountId, setAccountId] = useState(pot.accountId)

  const busy = useRef(false)
  async function save() {
    if (busy.current) return
    busy.current = true // pas de pot en double si on tape deux fois
    const p: Pot = {
      name: name.trim(), type, monthly: parseAmount(monthly), initial: parseAmount(initial),
      // objectif et date ne valent que pour les types qui les affichent
      target: type !== 'long' ? parseAmount(target) || undefined : undefined,
      deadline: type === 'objectif' ? deadline || undefined : undefined, accountId,
    }
    if (pot.id) await db.pots.put({ ...p, id: pot.id })
    else await db.pots.add(p)
    toast('Pot enregistré. Budget recalculé.')
    close()
  }
  async function remove() {
    if (!pot.id) return
    if (!confirm(`Supprimer le pot « ${pot.name} » ? Les versements restent dans l’historique.`)) return
    await db.pots.delete(pot.id)
    toast(`Pot « ${pot.name} » supprimé.`)
    close()
  }

  return (
    <Sheet title={pot.id ? 'Modifier le pot' : 'Nouveau pot'} onClose={onClose} closeRef={closeRef}>
      <Seg label="Type de pot" style={{ marginBottom: 'var(--s2)' }}>
        {POT_TYPES.map((t) => <button key={t.k} aria-pressed={type === t.k} onClick={() => setType(t.k)}>{t.label}</button>)}
      </Seg>
      <p className="muted" style={{ fontSize: 14 }}>{POT_TYPES.find((t) => t.k === type)!.help}</p>
      <label className="field"><span>Nom</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={type === 'precaution' ? 'LEP' : type === 'long' ? 'PEA' : 'Vacances'} /></label>
      <div className="grid2">
        <label className="field"><span>Mis de côté chaque mois</span><MoneyInput value={monthly} onChange={setMonthly} /></label>
        <label className="field"><span>Déjà dessus</span><MoneyInput value={initial} onChange={setInitial} /></label>
      </div>
      {type !== 'long' && (
        <div className="grid2">
          <label className="field"><span>Objectif</span><MoneyInput value={target} onChange={setTarget} placeholder="Optionnel" /></label>
          {type === 'objectif' && <label className="field"><span>Pour quand</span><input className="input" type="month" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></label>}
        </div>
      )}
      <label className="field"><span>Compte</span>
        <select className="input" value={accountId ?? ''} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : undefined)}>
          <option value="">Aucun</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
      <div className="sheet-foot">
        <button className="btn cyan block" disabled={!name.trim()} onClick={save}>Enregistrer</button>
        {!name.trim() && <p className="foot-hint">Donne un nom au pot.</p>}
      </div>
      {pot.id && <button className="link danger-link" onClick={remove}>Supprimer ce pot</button>}
    </Sheet>
  )
}
