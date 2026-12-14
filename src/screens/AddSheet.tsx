import { useEffect, useRef, useState } from 'react'
import { db, deleteTx, getKV, type Tx, type TxKind } from '../db'
import { useAccounts, useCategories, usePots, useSources, loadBudget, potBalances } from '../data'
import { fmtUnits, parseUnits } from '../lib/assets'
import { addDays, monthLabel, monthOf, addMonths, todayISO } from '../lib/dates'
import { eur, parseAmount, toInput } from '../lib/money'
import { incomeMonthFor } from '../lib/budget'
import { MoneyInput, Sheet, catColor, toast, Seg, stagger, useCloseRef, type ToastAction } from '../ui/kit'
import { buzz, fx } from '../lib/fx'

/** withdraw : ouvre l'épargne en mode « Retirer ». */
export type AddPreset = Partial<Tx> & { kind?: TxKind; withdraw?: boolean }

const KINDS: { k: TxKind; label: string }[] = [
  { k: 'expense', label: 'Dépense' },
  { k: 'income', label: 'Revenu' },
  { k: 'saving', label: 'Épargne' },
  { k: 'transfer', label: 'Virement' },
]

type Advance = 'none' | 'gave' | 'got'

export function AddSheet({ preset, onClose }: { preset?: AddPreset; onClose: () => void }) {
  const closeRef = useCloseRef()
  const close = () => (closeRef.current ?? onClose)()
  const editing = preset?.id != null
  const accounts = useAccounts() ?? []
  const categories = (useCategories() ?? []).filter((c) => !c.archived || c.id === preset?.categoryId)
  const sources = useSources() ?? []
  const pots = usePots() ?? []

  const [kind, setKind] = useState<TxKind>(preset?.kind ?? 'expense')
  const [amt, setAmt] = useState(toInput(Math.abs(preset?.amount ?? 0)))
  /** Dépense négative : de l'argent rendu (commerçant, pote…). */
  const [refund, setRefund] = useState((preset?.amount ?? 0) < 0)
  /** Épargne : retrait (l'argent revient sur le compte et dans le budget du mois). */
  const [withdraw, setWithdraw] = useState(preset?.withdraw ?? (preset?.kind === 'saving' && (preset?.amount ?? 0) < 0))
  const [date, setDate] = useState(preset?.date ?? todayISO())
  const [categoryId, setCategoryId] = useState(preset?.categoryId)
  const [accountId, setAccountId] = useState(preset?.accountId)
  const [toAccountId, setToAccountId] = useState(preset?.toAccountId)
  const [sourceId, setSourceId] = useState(preset?.sourceId)
  const [month, setMonth] = useState(preset?.month)
  const [potId, setPotId] = useState(preset?.potId)
  const [label, setLabel] = useState(preset?.label ?? '')
  const [advance, setAdvance] = useState<Advance>('none')
  const [person, setPerson] = useState('')
  const [friendPart, setFriendPart] = useState('')
  /** Pot bitcoin : BTC achetés ou vendus avec ce versement (optionnel). */
  const [btc, setBtc] = useState(preset?.units ? fmtUnits(Math.abs(preset.units)) : '')
  /** Solde du pot choisi (pour ne pas retirer plus que ce qu'il contient). */
  const [potBal, setPotBal] = useState<number | null>(null)
  useEffect(() => { setPotBal(null); if (potId != null) potBalances().then((m) => setPotBal(m.get(potId) ?? 0)); else setPotBal(null) }, [potId])

  // compte par défaut
  useEffect(() => {
    if (accountId != null || !accounts.length) return
    // le compte par défaut a pu être supprimé : on retombe sur le premier
    getKV<number | null>('defaultAccountId', null).then((id) => setAccountId((cur) => cur ?? (accounts.some((a) => a.id === id) ? id! : accounts[0].id)))
  }, [accounts.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // revenu ouvert depuis « Reçu » : on propose le compte où il arrive d'habitude
  useEffect(() => {
    if (editing || preset?.sourceId == null) return
    const acc = sources.find((s) => s.id === preset.sourceId)?.accountId
    if (acc != null && accounts.some((a) => a.id === acc)) setAccountId(acc)
  }, [sources.length, accounts.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // avance liée (édition)
  useEffect(() => {
    if (!preset?.iouId) return
    db.ious.get(preset.iouId).then((iou) => {
      if (!iou) return
      setPerson(iou.person)
      setAdvance(iou.direction === 'me' ? 'gave' : 'got')
      setFriendPart(toInput(iou.amount))
    })
  }, [preset?.iouId])

  // mois budgétaire proposé pour un revenu
  const source = sources.find((s) => s.id === sourceId)
  const suggestedMonth = incomeMonthFor(date, source?.rollover ?? false)
  const incomeMonth = month ?? suggestedMonth

  const cents = parseAmount(amt)
  const friend = advance === 'gave' ? parseAmount(friendPart) : 0

  function press(k: string) {
    setAmt((s) => {
      if (k === '⌫') return s.slice(0, -1)
      if (k === ',') return s.includes(',') ? s : (s || '0') + ','
      const [, d] = s.split(',')
      if (d != null && d.length >= 2) return s
      if (s === '0') return k
      return (s + k).slice(0, 9)
    })
  }

  const busy = useRef(false)
  // retrait : pas plus que le solde du pot. En modification, on retire d'abord l'ancienne opération du solde.
  const before = editing && preset?.kind === 'saving' && preset.potId === potId ? (preset.amount ?? 0) : 0
  const overdraw = kind === 'saving' && withdraw && (potBal == null || cents > potBal - before)
  const valid =
    cents > 0 &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    (kind !== 'expense' || (advance !== 'got' ? accountId != null : person.trim() !== '')) &&
    (kind !== 'expense' || advance !== 'gave' || (person.trim() !== '' && friend > 0 && friend <= cents)) &&
    (kind !== 'income' || sourceId != null) &&
    (kind !== 'saving' || potId != null) &&
    (kind !== 'transfer' || (accountId != null && toAccountId != null && accountId !== toAccountId)) &&
    !overdraw

  /** Ce qui manque pour pouvoir valider (affiché sous le bouton). */
  const missing =
    !(cents > 0) ? 'Tape un montant.'
      : kind === 'income' && sourceId == null ? (sources.length ? 'Choisis d’où vient ce revenu.' : 'Ajoute d’abord une source de revenu dans Réglages.')
      : kind === 'saving' && potId == null ? (pots.length ? 'Choisis un pot.' : 'Crée d’abord un pot dans l’onglet Épargne.')
      : kind === 'transfer' && (toAccountId == null || accountId === toAccountId) ? (accounts.length < 2 ? 'Il faut au moins deux comptes (Réglages).' : 'Choisis le compte de destination.')
      : kind === 'expense' && advance !== 'none' && !person.trim() ? 'Indique le prénom.'
      : kind === 'expense' && advance === 'gave' && !(friend > 0 && friend <= cents) ? 'Indique sa part (au plus le total).'
      : kind !== 'transfer' && accountId == null && !(kind === 'expense' && advance === 'got') ? 'Ajoute d’abord un compte dans Réglages.'
      : overdraw ? (potBal == null ? 'Calcul du solde du pot…' : `Le pot ne contient que ${eur(potBal - before)}.`)
      : null

  async function save() {
    if (!valid || busy.current) return
    busy.current = true // pas de double ajout si on tape deux fois
    const base: Tx = {
      kind, date, amount: cents, share: 0, month: monthOf(date), label: label.trim() || undefined,
      createdAt: preset?.createdAt ?? Date.now(),
      importKey: preset?.importKey, // une opération importée reste reconnue au prochain import
    }
    if (kind === 'expense') {
      base.categoryId = categoryId
      base.accountId = advance === 'got' ? undefined : accountId
      base.share = cents - friend
      if (refund) { base.amount = -cents; base.share = -cents; base.accountId = accountId }
    } else if (kind === 'income') {
      base.sourceId = sourceId
      base.accountId = accountId
      base.month = incomeMonth
    } else if (kind === 'saving') {
      base.potId = potId
      base.accountId = accountId
      if (withdraw) base.amount = -cents
      const u = pots.find((p) => p.id === potId)?.asset === 'btc' ? parseUnits(btc) : 0
      if (u > 0) base.units = withdraw ? -u : u
    } else {
      base.accountId = accountId
      base.toAccountId = toAccountId
    }

    let newId: number | undefined
    await db.transaction('rw', db.txs, db.ious, async () => {
      // une avance déjà remboursée le reste quand on modifie la dépense
      const old = preset?.iouId ? await db.ious.get(preset.iouId) : undefined
      if (preset?.iouId) await db.ious.delete(preset.iouId)
      if (kind === 'expense' && advance !== 'none' && !refund) {
        const direction = advance === 'gave' ? 'me' : 'them'
        const amount = advance === 'gave' ? friend : cents
        // ce qui était déjà remboursé reste acquis, dans le même sens et sans dépasser le nouveau montant
        const same = old?.direction === direction
        const paid = same ? Math.min(old!.paid ?? (old!.settled ? old!.amount : 0), amount) : 0
        base.iouId = await db.ious.add({
          person: person.trim(), direction, amount, date,
          note: label.trim() || categories.find((c) => c.id === categoryId)?.name,
          settled: same && paid >= amount, // part augmentée : il reste quelque chose à rembourser
          paid: paid || undefined,
        })
      }
      if (editing) await db.txs.put({ ...base, id: preset!.id })
      else newId = await db.txs.add(base)
    })
    // nouvelle opération : « Annuler » dans le message la retire (avec son avance)
    const undo: ToastAction | undefined = newId != null
      ? { label: 'Annuler', run: async () => { await deleteTx({ ...base, id: newId }); toast('Saisie annulée.') } }
      : undefined

    buzz(kind === 'expense' ? 18 : [10, 40, 10])
    if (kind === 'expense' && !refund) { fx.emit({ type: 'spend', amount: cents }); await alertIfOver(date, undo) }
    else if (kind === 'saving' && withdraw && !editing) toast(`Retiré de ${pots.find((p) => p.id === potId)?.name ?? 'l’épargne'}. +${eur(cents)} dans ton budget du mois.`, 'ok', undo)
    else toast(editing ? 'Modifié.' : kind === 'income' ? 'Revenu ajouté, budget recalculé.' : 'Ajouté.', 'ok', undo)
    close()
  }

  async function remove() {
    if (!preset?.id || busy.current) return
    if (!confirm('Supprimer cette opération ?')) return
    busy.current = true
    await deleteTx(preset as Tx)
    toast('Supprimé.')
    close()
  }

  const title = editing ? 'Modifier' : 'Ajouter'
  return (
    <Sheet title={title} onClose={onClose} closeRef={closeRef}
      canClose={() => (amt === toInput(Math.abs(preset?.amount ?? 0)) && label === (preset?.label ?? '')) || confirm('Abandonner cette saisie ?')}>
      <Seg label="Type">
        {KINDS.map((x) => (
          <button key={x.k} aria-pressed={kind === x.k} onClick={() => setKind(x.k)}>{x.label}</button>
        ))}
      </Seg>

      <div className={`amount-display ${amt ? '' : 'empty-amt'}`} aria-live="polite"><span key={amt} className={amt ? 'bump' : ''}>{amt || '0'}</span> €</div>
      <div className="keypad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', '⌫'].map((k, i) => (
          <button key={k} style={{ ['--k' as string]: i }} onClick={() => { press(k); buzz(6) }} aria-label={k === '⌫' ? 'Effacer' : k}>{k}</button>
        ))}
      </div>

      {kind === 'expense' && (
        <>
          <div className="chips" role="group" aria-label="Catégorie" style={{ marginBottom: 'var(--s4)' }}>
            {categories.map((c) => (
              <button key={c.id} className="chip" style={{ ['--c' as string]: catColor(c.hue) }} aria-pressed={categoryId === c.id} onClick={() => setCategoryId(categoryId === c.id ? undefined : c.id)}>
                <i className="dot" style={{ background: catColor(c.hue) }} />{c.name}
              </button>
            ))}
          </div>
          <label className="check" style={{ marginBottom: 'var(--s4)' }}>
            <input type="checkbox" checked={refund} onChange={(e) => { setRefund(e.target.checked); setAdvance('none') }} />
            <span>C’est un remboursement (de l’argent qu’on m’a rendu)</span>
          </label>
          {!refund && <Seg label="Avance" style={{ marginBottom: 'var(--s4)' }}>
            <button aria-pressed={advance === 'none'} onClick={() => setAdvance('none')}>Pour moi</button>
            <button aria-pressed={advance === 'gave'} onClick={() => setAdvance('gave')}>J’ai avancé</button>
            <button aria-pressed={advance === 'got'} onClick={() => setAdvance('got')}>On m’a avancé</button>
          </Seg>}
          {advance !== 'none' && (
            <div className={advance === 'gave' ? 'grid2' : ''}>
              <label className="field"><span>{advance === 'gave' ? 'Pour qui' : 'Qui a payé'}</span>
                <input className="input" value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Prénom" />
              </label>
              {advance === 'gave' && (
                <label className="field"><span>Sa part</span><MoneyInput value={friendPart} onChange={setFriendPart} label="Sa part" /></label>
              )}
            </div>
          )}
          {advance === 'gave' && friend > 0 && friend < cents && (
            <p className="muted">Compte dans ton budget : <span className="num">{eur(cents - friend)}</span> · {person || 'ton pote'} te doit <span className="num">{eur(friend)}</span>.</p>
          )}
          {advance === 'got' && <p className="muted">Ça compte dans ton budget, et tu lui dois ce montant.</p>}
        </>
      )}

      {kind === 'income' && (
        <>
          <div className="chips" role="group" aria-label="Source" style={{ marginBottom: 'var(--s4)' }}>
            {sources.map((s) => (
              <button key={s.id} className="chip" aria-pressed={sourceId === s.id} onClick={() => {
                setSourceId(s.id); setMonth(undefined)
                if (!editing && s.accountId != null && accounts.some((a) => a.id === s.accountId)) setAccountId(s.accountId)
              }}>{s.name}</button>
            ))}
          </div>
          {sourceId != null && (
            <label className="field"><span>Compte pour le budget de</span>
              <select className="input" value={incomeMonth} onChange={(e) => setMonth(e.target.value)}>
                {[-1, 0, 1].map((n) => {
                  const m = addMonths(monthOf(date), n)
                  return <option key={m} value={m}>{monthLabel(m)}</option>
                })}
              </select>
            </label>
          )}
        </>
      )}

      {kind === 'saving' && pots.length > 0 && (
        <Seg label="Sens" style={{ marginBottom: 'var(--s4)' }}>
          <button aria-pressed={!withdraw} onClick={() => setWithdraw(false)}>Verser</button>
          <button aria-pressed={withdraw} onClick={() => setWithdraw(true)}>Retirer</button>
        </Seg>
      )}
      {kind === 'saving' && (
        <div className="chips" role="group" aria-label="Pot" style={{ marginBottom: 'var(--s4)' }}>
          {pots.length === 0 && <p className="muted">Crée d’abord un pot dans l’onglet Épargne.</p>}
          {pots.map((p) => (
            <button key={p.id} className="chip" style={{ ['--c' as string]: 'var(--cyan)' }} aria-pressed={potId === p.id} onClick={() => setPotId(p.id)}>{p.name}</button>
          ))}
        </div>
      )}

      {!(kind === 'expense' && advance === 'got') && (
        <div className={kind === 'transfer' ? 'grid2' : ''}>
          <label className="field"><span>{kind === 'transfer' ? 'De' : kind === 'income' ? 'Arrivé sur' : kind === 'saving' && withdraw ? 'Revenu sur' : 'Compte'}</span>
            <select className="input" value={accountId ?? ''} onChange={(e) => {
              const id = Number(e.target.value)
              setAccountId(id)
              if (toAccountId === id) setToAccountId(undefined) // « Vers » ne peut pas être le même compte
            }}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          {kind === 'transfer' && (
            <label className="field"><span>Vers</span>
              <select className="input" value={toAccountId != null && toAccountId !== accountId ? toAccountId : ''} onChange={(e) => setToAccountId(Number(e.target.value))}>
                <option value="" disabled>Choisir</option>
                {accounts.filter((a) => a.id !== accountId).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
      {kind === 'saving' && pots.find((p) => p.id === potId)?.asset === 'btc' && (
        <label className="field"><span>{withdraw ? 'BTC vendus' : 'BTC achetés'} (optionnel)</span>
          <input className="input num" inputMode="decimal" placeholder="0,00012" value={btc} onChange={(e) => setBtc(e.target.value.replace(/[^\d,.]/g, ''))} />
        </label>
      )}
      {kind === 'transfer' && <p className="muted">Un virement entre tes comptes ne compte pas comme une dépense.</p>}
      {kind === 'saving' && withdraw && (
        <p className="muted">L’argent sort du pot et revient sur ce compte : il s’ajoute à ton budget du mois{cents > 0 ? <> (<span className="num">+{eur(cents)}</span>)</> : ''}. Ton épargne prévue reste la même.</p>
      )}

      <div className="grid2">
        <label className="field"><span>Date</span>
          <input className="input" type="date" value={date} onChange={(e) => { setDate(e.target.value); setMonth(undefined) }} />
        </label>
        <label className="field"><span>Note</span>
          <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Optionnel" />
        </label>
      </div>
      {!editing && date === todayISO() && (
        <p style={{ marginTop: '-8px' }}><button className="link" onClick={() => setDate(addDays(todayISO(), -1))}>C’était hier</button></p>
      )}

      <div className="sheet-foot">
        <button className="btn block" disabled={!valid} onClick={save}>{editing ? 'Enregistrer' : 'Ajouter'}</button>
        {!valid && missing && <p className="foot-hint">{missing}</p>}
      </div>
      {editing && <button className="link danger-link" onClick={remove}>Supprimer cette opération</button>}
    </Sheet>
  )
}

/** Alerte dépassement, au moment de la saisie. */
async function alertIfOver(date: string, undo?: ToastAction) {
  const today = todayISO()
  const { result: r } = await loadBudget(monthOf(date), today)
  if (r.monthLeft < 0) {
    toast(`Budget du mois dépassé de ${eur(-r.monthLeft)}. L’épargne prévue n’est pas touchée.`, 'warn', undo)
  } else if (monthOf(date) === monthOf(today) && r.todayLeft < 0) {
    buzz([30, 60, 30])
    toast(`Tu dépasses de ${eur(-r.todayLeft)} aujourd’hui.${r.daysLeft > 1 ? ` À partir de demain : ${eur(r.tomorrowDaily)} par jour.` : ''}`, 'warn', undo)
  } else if (monthOf(date) === monthOf(today)) {
    toast(`Ajouté. Reste aujourd’hui : ${eur(r.todayLeft)}.`, 'ok', undo)
  } else toast('Ajouté.', 'ok', undo)
}
