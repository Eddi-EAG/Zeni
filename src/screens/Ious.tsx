import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, iouLeft, type Iou } from '../db'
import { dayLabel, todayISO } from '../lib/dates'
import { eur, parseAmount, toInput } from '../lib/money'
import { sum } from '../lib/budget'
import { MoneyInput, Sheet, toast, Seg, stagger, useCloseRef, reducedMotion } from '../ui/kit'
import { Odo } from '../ui/Odo'
import { buzz } from '../lib/fx'

export function Ious({ today }: { today: string }) {
  const ious = useLiveQuery(() => db.ious.toArray(), []) ?? []
  const [adding, setAdding] = useState(false)
  const [showSettled, setShowSettled] = useState(false)
  const [leaving, setLeaving] = useState<number | null>(null)
  const [settling, setSettling] = useState<Iou | null>(null)
  const open = ious.filter((i) => !i.settled)
  const owedToMe = sum(open.filter((i) => i.direction === 'me').map(iouLeft))
  const iOwe = sum(open.filter((i) => i.direction === 'them').map(iouLeft))

  // regroupé par personne
  const people = new Map<string, Iou[]>()
  // « Paul » et « paul » : la même personne
  const names = new Map<string, string>()
  for (const i of open) {
    const k = i.person.trim().toLocaleLowerCase('fr')
    if (!names.has(k)) names.set(k, i.person.trim())
    const name = names.get(k)!
    people.set(name, [...(people.get(name) ?? []), i])
  }

  /** amount : ce qui vient d'être remboursé (tout ce qui reste, ou une partie). */
  async function settle(i: Iou, amount: number) {
    if (leaving != null) return
    const before = { settled: i.settled, paid: i.paid }
    const paid = Math.min(i.amount, (i.paid ?? 0) + amount)
    const full = paid >= i.amount
    if (full) {
      // la ligne s'envole, puis l'avance passe en soldée
      setLeaving(i.id!)
      buzz([12, 50, 12])
      await new Promise((r) => setTimeout(r, reducedMotion() ? 0 : 420))
      setLeaving(null)
    } else buzz(12)
    await db.ious.update(i.id!, { settled: full, paid })
    const left = i.amount - paid
    const text = i.direction === 'me'
      ? full ? `${i.person} t’a remboursé. Ça ne compte pas comme un revenu.` : `${i.person} t’a rendu ${eur(amount)}. Il reste ${eur(left)}.`
      : full ? `Remboursé à ${i.person}.` : `Tu as rendu ${eur(amount)} à ${i.person}. Il reste ${eur(left)}.`
    toast(text, 'ok', { label: 'Annuler', run: () => db.ious.update(i.id!, before) })
  }

  return (
    <>
      <header className="top">
        <h1>Avances</h1>
        <button className="btn small ghost" onClick={() => setAdding(true)}>Ajouter</button>
      </header>
      <div className="pair st" style={{ marginTop: 0 }}>
        <div><div className="k">On te doit</div><div className="v owed" aria-label={eur(owedToMe)}><Odo text={eur(owedToMe)} /></div></div>
        <div><div className="k">Tu dois</div><div className="v" aria-label={eur(iOwe)}><Odo text={eur(iOwe)} /></div></div>
      </div>
      <p className="muted st" style={{ marginTop: 'var(--s4)', fontSize: 14, ...stagger(1) }}>
        Quand tu payes pour quelqu’un, choisis « J’ai avancé » en ajoutant la dépense : seule ta part compte dans ton budget.
      </p>

      {open.length === 0 && <div className="empty st" style={stagger(2)}>Personne ne te doit rien, et tu ne dois rien à personne.</div>}
      {(() => { let n = 2; return [...people.entries()].map(([person, list]) => {
        const net = sum(list.map((i) => (i.direction === 'me' ? iouLeft(i) : -iouLeft(i))))
        return (
          <section key={person}>
            <div className="day-head st" style={stagger(n++)}><span style={{ color: 'var(--text)', fontWeight: 700 }}>{person}</span>
              <span className="num" style={{ color: net >= 0 ? 'var(--amber)' : 'var(--text)' }}>{net === 0 ? 'quittes' : net > 0 ? `te doit ${eur(net)}` : `tu lui dois ${eur(-net)}`}</span>
            </div>
            <ul className="list">
              {list.map((i) => (
                <li key={i.id} className={`row st ${leaving === i.id ? 'row-out' : ''}`} style={stagger(n++)}>
                  <span className="main">
                    <span className="title" style={{ display: 'block' }}>{i.note || (i.direction === 'me' ? 'Avance' : 'Il/elle a payé')}</span>
                    <span className="meta">{dayLabel(i.date, today)} · {i.direction === 'me' ? 'te doit' : 'tu dois'} <span className="num">{eur(iouLeft(i))}</span>{i.paid ? <> (sur {eur(i.amount)})</> : null}</span>
                  </span>
                  <button className={`btn small ghost ${leaving === i.id ? 'done-pop' : ''}`} onClick={() => setSettling(i)}>{leaving === i.id ? '✓ ' : ''}{i.direction === 'me' ? 'Remboursé' : 'J’ai remboursé'}</button>
                </li>
              ))}
            </ul>
          </section>
        )
      }) })()}

      {ious.some((i) => i.settled) && (
        <p style={{ marginTop: 'var(--s5)' }}><button className="link" onClick={() => setShowSettled(!showSettled)}>{showSettled ? 'Masquer' : 'Voir'} les avances soldées</button></p>
      )}
      {showSettled && (
        <ul className="list">
          {ious.filter((i) => i.settled).map((i) => (
            <li key={i.id} className="row st">
              <span className="main"><span className="title faint" style={{ display: 'block' }}>{i.person}{i.note ? ` · ${i.note}` : ''}</span><span className="meta">{dayLabel(i.date, today)}</span></span>
              <span className="amt tr">{eur(i.amount)}</span>
              {/* rouvrir remet tout le montant à rembourser */}
              <button className="link" onClick={() => db.ious.update(i.id!, { settled: false, paid: undefined })}>Rouvrir</button>
              <button className="link icon-btn" style={{ color: 'var(--pink)' }} aria-label={`Supprimer l’avance de ${i.person}`} onClick={() => {
                if (confirm(`Supprimer définitivement cette avance (${i.person}, ${eur(i.amount)}) ?`)) { db.ious.delete(i.id!); toast('Avance supprimée.') }
              }}>×</button>
            </li>
          ))}
        </ul>
      )}

      {adding && <IouEditor onClose={() => setAdding(false)} />}
      {settling && <SettleSheet iou={settling} onClose={() => setSettling(null)} onSettle={(c) => settle(settling, c)} />}
    </>
  )
}

function IouEditor({ onClose }: { onClose: () => void }) {
  const closeRef = useCloseRef()
  const close = () => (closeRef.current ?? onClose)()
  const [person, setPerson] = useState('')
  const [direction, setDirection] = useState<'me' | 'them'>('me')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const cents = parseAmount(amount)
  const busy = useRef(false)
  async function save() {
    if (busy.current) return
    busy.current = true // pas d'avance en double si on tape deux fois
    await db.ious.add({ person: person.trim(), direction, amount: cents, date: todayISO(), note: note.trim() || undefined, settled: false })
    toast(direction === 'me' ? `${person.trim()} te doit ${eur(cents)}.` : `Tu dois ${eur(cents)} à ${person.trim()}.`)
    close()
  }
  return (
    <Sheet title="Nouvelle avance" onClose={onClose} closeRef={closeRef}>
      <p className="muted" style={{ fontSize: 14 }}>Pour un prêt d’argent sans dépense liée (ex. tu as viré 50 € à un pote). Ça ne touche pas ton budget.</p>
      <Seg label="Choix" style={{ marginBottom: 'var(--s4)' }}>
        <button aria-pressed={direction === 'me'} onClick={() => setDirection('me')}>On me doit</button>
        <button aria-pressed={direction === 'them'} onClick={() => setDirection('them')}>Je dois</button>
      </Seg>
      <div className="grid2">
        <label className="field"><span>Qui</span><input className="input" value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Prénom" /></label>
        <label className="field"><span>Montant</span><MoneyInput value={amount} onChange={setAmount} /></label>
      </div>
      <label className="field"><span>Note</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optionnel" /></label>
      <button className="btn amber block" disabled={!person.trim() || cents <= 0} onClick={save}>Ajouter</button>
    </Sheet>
  )
}

/** Remboursement : tout ce qui reste (proposé) ou seulement une partie. */
function SettleSheet({ iou, onClose, onSettle }: { iou: Iou; onClose: () => void; onSettle: (cents: number) => void }) {
  const closeRef = useCloseRef()
  const left = iouLeft(iou)
  const [amount, setAmount] = useState(toInput(left))
  const cents = parseAmount(amount)
  const me = iou.direction === 'me'
  const ok = cents > 0 && cents <= left
  return (
    <Sheet title={me ? `${iou.person} t’a remboursé` : `Tu rembourses ${iou.person}`} onClose={onClose} closeRef={closeRef}>
      <p className="muted" style={{ fontSize: 14 }}>{me ? 'Combien t’a-t-on rendu ?' : 'Combien as-tu rendu ?'} Il reste <span className="num">{eur(left)}</span>{iou.note ? ` (${iou.note})` : ''}.</p>
      <label className="field"><span>Montant</span><MoneyInput value={amount} onChange={setAmount} label="Montant remboursé" /></label>
      {cents > 0 && cents < left && <p className="muted" style={{ fontSize: 14 }}>Remboursement partiel : il restera <span className="num">{eur(left - cents)}</span>.</p>}
      <div className="sheet-foot">
        <button className="btn amber block" disabled={!ok} onClick={() => { onSettle(cents); (closeRef.current ?? onClose)() }}>{cents >= left ? 'Tout est remboursé' : 'Valider'}</button>
        {!ok && <p className="foot-hint">{cents > left ? `Au plus ${eur(left)}.` : 'Tape un montant.'}</p>}
      </div>
    </Sheet>
  )
}
