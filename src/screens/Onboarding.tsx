import { useEffect, useRef, useState } from 'react'
import { db, ensureCategories, getKV, setKV, type AccountKind, type PotType } from '../db'
import { daysInMonth, monthOf, parseDay, todayISO } from '../lib/dates'
import { eur, parseAmount, toInput } from '../lib/money'
import { incomeMonthFor, sum } from '../lib/budget'
import { MoneyInput } from '../ui/kit'
import { POT_TYPES } from './Savings'

type Acc = { id?: number; name: string; kind: AccountKind; on: boolean }
/** acc : index du compte où il arrive (-1 = compte habituel). */
type Src = { id?: number; name: string; rollover: boolean; amount: string; received: boolean; acc: number }
type Chg = { id?: number; name: string; amount: string; day: string }
type PotD = { id?: number; name: string; type: PotType; monthly: string; initial: string; target: string; on: boolean }

const PRESET_ACCOUNTS: Acc[] = [
  { name: 'Revolut', kind: 'courant', on: true },
  { name: 'Trade Republic', kind: 'courant', on: true },
  { name: 'Boursorama (LEP)', kind: 'epargne', on: true },
  { name: 'Espèces', kind: 'especes', on: true },
]
const CHARGE_IDEAS = ['Loyer', 'Forfait mobile', 'Internet', 'Électricité', 'Assurance', 'Transport (abonnement)', 'Streaming']
const STEP_TITLES = ['Tes comptes', 'Tes revenus', 'Tes charges fixes', 'Ton épargne']

export function Onboarding({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [step, setStep] = useState(0)
  useEffect(() => { window.scrollTo(0, 0) }, [step])
  const [accounts, setAccounts] = useState<Acc[]>(PRESET_ACCOUNTS)
  const [defaultIdx, setDefaultIdx] = useState(1)
  const [sources, setSources] = useState<Src[]>([
    { name: 'Salaire', rollover: true, amount: '', received: false, acc: 0 },
    { name: 'CAF', rollover: false, amount: '', received: false, acc: -1 },
  ])
  const [charges, setCharges] = useState<Chg[]>([])
  const [pots, setPots] = useState<PotD[]>([
    { name: 'LEP', type: 'precaution', monthly: '', initial: '', target: '', on: true },
    { name: 'Projet', type: 'objectif', monthly: '', initial: '', target: '', on: false },
    { name: 'PEA / ETF', type: 'long', monthly: '', initial: '', target: '', on: false },
  ])
  const [rerun, setRerun] = useState(false)

  // relance de l'assistant : on part des données existantes
  useEffect(() => {
    ;(async () => {
      const [a, s, c, p, def] = await Promise.all([db.accounts.toArray(), db.sources.toArray(), db.charges.toArray(), db.pots.toArray(), getKV<number | null>('defaultAccountId', null)])
      if (!a.length) return
      setRerun(true)
      setAccounts(a.map((x) => ({ id: x.id, name: x.name, kind: x.kind, on: true })))
      setDefaultIdx(Math.max(0, a.findIndex((x) => x.id === def)))
      if (s.length) setSources(s.map((x) => ({ id: x.id, name: x.name, rollover: x.rollover, amount: toInput(x.estimate), received: false, acc: a.findIndex((y) => y.id === x.accountId) })))
      setCharges(c.map((x) => ({ id: x.id, name: x.name, amount: toInput(x.amount), day: x.day ? String(x.day) : '' })))
      if (p.length) setPots(p.map((x) => ({ id: x.id, name: x.name, type: x.type, monthly: toInput(x.monthly), initial: toInput(x.initial), target: toInput(x.target ?? 0), on: true })))
    })()
  }, [])

  const income = sum(sources.map((s) => parseAmount(s.amount)))
  const chargeTotal = sum(charges.map((c) => parseAmount(c.amount)))
  const saveTotal = sum(pots.filter((p) => p.on).map((p) => parseAmount(p.monthly)))
  const free = income - chargeTotal - saveTotal
  const today = todayISO()
  // même calcul que l'accueil : réparti sur les jours qui restent, aujourd'hui compris
  const perDay = Math.floor(free / (daysInMonth(monthOf(today)) - Number(today.slice(8)) + 1))

  const upd = <T,>(set: React.Dispatch<React.SetStateAction<T[]>>, i: number, patch: Partial<T>) =>
    set((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)))

  const busy = useRef(false)
  const [saving, setSaving] = useState(false)
  async function finish() {
    if (busy.current) return // un double appui ne doit pas tout créer deux fois
    busy.current = true; setSaving(true)
    try { await doFinish() } finally { busy.current = false; setSaving(false) }
  }
  async function doFinish() {
    // pots décochés qui ont déjà des versements : on demande avant de les supprimer
    const dropped = pots.filter((p) => !p.on && p.id)
    let keepPots = new Set<number>()
    if (dropped.length) {
      const used = (await db.txs.where('kind').equals('saving').toArray()).map((t) => t.potId)
      const withTx = dropped.filter((p) => used.includes(p.id))
      if (withTx.length && !confirm(`Supprimer ${withTx.map((p) => `« ${p.name} »`).join(', ')} ? Ses versements resteront dans l’historique mais ne compteront plus dans ton épargne.`)) {
        keepPots = new Set(withTx.map((p) => p.id!))
      }
    }
    await ensureCategories()
    await db.transaction('rw', [db.accounts, db.sources, db.charges, db.pots, db.txs, db.kv], async () => {
      // comptes
      const keptAcc: number[] = []
      for (const a of accounts.filter((x) => x.on && x.name.trim())) {
        const row = { name: a.name.trim(), kind: a.kind }
        keptAcc.push(a.id ? (await db.accounts.update(a.id, row), a.id) : await db.accounts.add(row))
      }
      for (const old of await db.accounts.toArray()) {
        if (!keptAcc.includes(old.id!) && !(await db.txs.filter((t) => t.accountId === old.id || t.toAccountId === old.id).count())) await db.accounts.delete(old.id!)
      }
      const enabled = accounts.filter((x) => x.on && x.name.trim())
      const defAcc = accounts[defaultIdx]
      const defId = keptAcc[Math.max(0, enabled.indexOf(defAcc))]
      await setKV('defaultAccountId', defId ?? keptAcc[0] ?? null)

      // revenus
      for (const s of sources.filter((x) => x.name.trim())) {
        // compte choisi (s'il est gardé), sinon aucun : le compte habituel sera proposé
        const k = s.acc >= 0 ? enabled.indexOf(accounts[s.acc]) : -1
        const accountId = k >= 0 ? keptAcc[k] : undefined
        const row = { name: s.name.trim(), rollover: s.rollover, estimate: parseAmount(s.amount), accountId }
        const id = s.id ? (await db.sources.update(s.id, row), s.id) : await db.sources.add(row)
        if (s.received && row.estimate > 0) {
          await db.txs.add({ kind: 'income', date: today, month: incomeMonthFor(today, s.rollover), amount: row.estimate, share: 0, sourceId: id, accountId: accountId ?? defId ?? keptAcc[0], createdAt: Date.now() })
        }
      }
      // charges
      const keptChg: number[] = []
      for (const c of charges.filter((x) => x.name.trim() && parseAmount(x.amount) > 0)) {
        const row = { name: c.name.trim(), amount: parseAmount(c.amount), day: parseDay(c.day) }
        keptChg.push(c.id ? (await db.charges.update(c.id, row), c.id) : await db.charges.add(row))
      }
      for (const old of await db.charges.toArray()) if (!keptChg.includes(old.id!)) await db.charges.delete(old.id!)
      // pots
      for (const p of pots) {
        const row = { name: p.name.trim() || 'Pot', type: p.type, monthly: parseAmount(p.monthly), initial: parseAmount(p.initial), target: parseAmount(p.target) || undefined }
        if (p.on) p.id ? await db.pots.update(p.id, row) : await db.pots.add(row)
        else if (p.id && !keepPots.has(p.id)) await db.pots.delete(p.id)
      }
      await setKV('onboarded', true)
      // jour où le suivi commence (les jours d'avant, ce mois-ci, ne sont pas suivis)
      if (!(await getKV<string | null>('startedAt', null))) await setKV('startedAt', today)
    })
    try { await navigator.storage?.persist?.() } catch { /* pas grave */ }
    onDone()
  }

  return (
    <div className="app" style={{ paddingBottom: 'var(--s7)' }}>
      <header className="top">
        <span className="brand">zeni</span>
        <span className="sub">Étape {step + 1} sur 4</span>
      </header>
      <div className="steps" aria-hidden>{STEP_TITLES.map((_, i) => <i key={i} className={i <= step ? 'on' : ''} />)}</div>

      {step === 0 && (
        <>
          <h1 className="big-q">Où est ton argent ?</h1>
          <p className="muted">Décoche ce que tu n’utilises pas. Les virements entre ces comptes ne compteront jamais comme des dépenses.</p>
          <ul className="list">
            {accounts.map((a, i) => (
              <li key={i} className="row">
                <input type="checkbox" checked={a.on} aria-label={`Utiliser ${a.name}`} onChange={(e) => upd(setAccounts, i, { on: e.target.checked })} style={{ width: 22, height: 22, accentColor: 'var(--mint)' }} />
                <input className="input" value={a.name} onChange={(e) => upd(setAccounts, i, { name: e.target.value })} aria-label="Nom" />
                <select className="input" style={{ width: 120 }} value={a.kind} aria-label="Type" onChange={(e) => upd(setAccounts, i, { kind: e.target.value as AccountKind })}>
                  <option value="courant">Courant</option><option value="epargne">Épargne</option><option value="invest">Invest.</option><option value="especes">Espèces</option>
                </select>
              </li>
            ))}
          </ul>
          <button className="link" onClick={() => setAccounts([...accounts, { name: '', kind: 'courant', on: true }])}>Ajouter un compte</button>
          <label className="field" style={{ marginTop: 'var(--s5)' }}><span>Avec quel compte payes-tu le plus souvent ?</span>
            <select className="input" value={defaultIdx} onChange={(e) => setDefaultIdx(Number(e.target.value))}>
              {accounts.map((a, i) => a.on && a.name && <option key={i} value={i}>{a.name}</option>)}
            </select>
          </label>
        </>
      )}

      {step === 1 && (
        <>
          <h1 className="big-q">Combien rentre ce mois-ci ?</h1>
          <p className="muted">Une estimation suffit. Tu mettras le vrai montant quand il tombe. Dans le doute, mets moins : c’est plus prudent.</p>
          {sources.map((s, i) => (
            <div key={i} className="panel" style={{ marginBottom: 'var(--s3)' }}>
              <div className="grid2">
                <label className="field"><span>Revenu</span><input className="input" value={s.name} onChange={(e) => upd(setSources, i, { name: e.target.value })} /></label>
                <label className="field"><span>Montant</span><MoneyInput value={s.amount} onChange={(v) => upd(setSources, i, { amount: v })} /></label>
              </div>
              <label className="field"><span>Arrive sur</span>
                <select className="input" value={accounts[s.acc]?.on ? s.acc : -1} onChange={(e) => upd(setSources, i, { acc: Number(e.target.value) })}>
                  <option value={-1}>Mon compte habituel</option>
                  {accounts.map((a, j) => a.on && a.name.trim() && <option key={j} value={j}>{a.name}</option>)}
                </select>
              </label>
              {!rerun && <label className="check"><input type="checkbox" checked={s.received} onChange={(e) => upd(setSources, i, { received: e.target.checked })} /><span>Déjà reçu ce mois-ci</span></label>}
              {s.rollover && <p className="faint" style={{ fontSize: 13, margin: 0 }}>Reçu après le 25 ? Il comptera pour le mois suivant.</p>}
            </div>
          ))}
          <button className="link" onClick={() => setSources([...sources, { name: '', rollover: false, amount: '', received: false, acc: -1 }])}>Ajouter un revenu</button>
        </>
      )}

      {step === 2 && (
        <>
          <h1 className="big-q">Qu’est-ce qui part tout seul chaque mois ?</h1>
          <p className="muted">Loyer, forfait, abonnements… Ils sont retirés d’office, tu n’auras pas à les saisir. Le jour du prélèvement est facultatif : il sert à voir ce qui doit encore partir.</p>
          <ul className="list">
            {charges.map((c, i) => (
              <li key={i} className="row">
                <input className="input" style={{ flex: 2, minWidth: 0 }} value={c.name} aria-label="Charge" onChange={(e) => upd(setCharges, i, { name: e.target.value })} />
                <span style={{ flex: 1, minWidth: 0 }}><MoneyInput value={c.amount} onChange={(v) => upd(setCharges, i, { amount: v })} label="Montant" /></span>
                <input className="input num day-input" inputMode="numeric" placeholder="le …" aria-label="Jour de prélèvement" value={c.day} onChange={(e) => upd(setCharges, i, { day: e.target.value.replace(/\D/g, '').slice(0, 2) })} />
                <button className="link" style={{ color: 'var(--pink)' }} aria-label="Retirer" onClick={() => setCharges(charges.filter((_, j) => j !== i))}>×</button>
              </li>
            ))}
          </ul>
          <div className="chips" style={{ marginTop: 'var(--s3)' }}>
            {CHARGE_IDEAS.filter((n) => !charges.some((c) => c.name === n)).map((n) => (
              <button key={n} className="chip" onClick={() => setCharges([...charges, { name: n, amount: '', day: '' }])}>+ {n}</button>
            ))}
            <button className="chip" onClick={() => setCharges([...charges, { name: '', amount: '', day: '' }])}>+ Autre</button>
          </div>
          <p className="muted" style={{ marginTop: 'var(--s4)' }}>Total : <span className="num">{eur(chargeTotal)}</span> par mois</p>
        </>
      )}

      {step === 3 && (
        <>
          <h1 className="big-q">Combien mets-tu de côté d’abord ?</h1>
          <p className="muted">Cette somme sort du budget dès le début du mois. Pour renflouer le LEP, mieux vaut un petit montant tenu qu’un gros abandonné.</p>
          {pots.map((p, i) => (
            <div key={i} className="panel" style={{ marginBottom: 'var(--s3)', opacity: p.on ? 1 : 0.6 }}>
              <label className="check" style={{ paddingTop: 0 }}>
                <input type="checkbox" checked={p.on} onChange={(e) => upd(setPots, i, { on: e.target.checked })} />
                <input className="input" value={p.name} aria-label="Nom du pot" onChange={(e) => upd(setPots, i, { name: e.target.value })} />
              </label>
              <p className="faint" style={{ fontSize: 13 }}>{POT_TYPES.find((t) => t.k === p.type)!.help}</p>
              {p.on && (
                <div className="grid2">
                  <label className="field"><span>Par mois</span><MoneyInput value={p.monthly} onChange={(v) => upd(setPots, i, { monthly: v })} /></label>
                  <label className="field"><span>Déjà dessus</span><MoneyInput value={p.initial} onChange={(v) => upd(setPots, i, { initial: v })} /></label>
                  {p.type !== 'long' && <label className="field"><span>Objectif</span><MoneyInput value={p.target} onChange={(v) => upd(setPots, i, { target: v })} placeholder="Optionnel" /></label>}
                </div>
              )}
            </div>
          ))}
          <div className="panel totals">
            <div><span>Revenus</span><span className="num">{eur(income)}</span></div>
            <div><span className="muted">Charges fixes</span><span className="num muted">−{eur(chargeTotal)}</span></div>
            <div><span style={{ color: 'var(--cyan)' }}>Épargne</span><span className="num" style={{ color: 'var(--cyan)' }}>−{eur(saveTotal)}</span></div>
            <div className="sum"><span>Budget libre</span><span className={`num ${free < 0 ? 'neg' : ''}`}>{eur(free)}</span></div>
            <div><span className="muted">Soit par jour</span><span className="num muted">{eur(Math.max(0, perDay))}</span></div>
          </div>
          {free < 0 && <div className="alert">Ça dépasse tes revenus : baisse l’épargne prévue pour commencer.</div>}
        </>
      )}

      <div className="wiz-foot">
        {step > 0 && <button className="btn ghost" onClick={() => setStep(step - 1)}>Retour</button>}
        {step === 0 && rerun && onCancel && <button className="btn ghost" onClick={onCancel}>Annuler</button>}
        {step < 3 && <button className="btn" onClick={() => setStep(step + 1)}>Continuer</button>}
        {step === 3 && <button className="btn" disabled={saving} onClick={finish}>C’est parti</button>}
      </div>
    </div>
  )
}
