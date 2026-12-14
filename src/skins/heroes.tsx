import { useEffect, useRef, type CSSProperties } from 'react'
import type { BudgetResult } from '../lib/budget'
import { eur, eur0 } from '../lib/money'
import { fx } from '../lib/fx'
import { Neon } from '../ui/kit'
import { Odo } from '../ui/Odo'

/** Ajoute la classe « hit » un instant à chaque dépense (pour une petite réaction visuelle). */
function useSpendHit<T extends HTMLElement | SVGElement>() {
  const ref = useRef<T>(null)
  const timer = useRef(0)
  useEffect(() => fx.on((e) => {
    const el = ref.current
    if (e.type !== 'spend' || !el) return
    el.classList.remove('hit')
    void (el as HTMLElement).getBoundingClientRect()
    el.classList.add('hit')
    // on retire la classe ensuite : sinon l'animation de choc remplacerait pour de bon les autres (clignotement…)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => el.classList.remove('hit'), 950)
  }), [])
  useEffect(() => () => clearTimeout(timer.current), [])
  return ref
}

const v = (o: Record<string, string | number>) => o as CSSProperties

/* ───────────── Givré sombre : anneau du jour dans une carte en verre ───────────── */
export function GivreHero({ r }: { r: BudgetResult }) {
  const ring = useSpendHit<HTMLDivElement>()
  const over = r.todayLeft < 0
  const frac = r.daily > 0 ? Math.max(0, Math.min(1, r.todayLeft / r.daily)) : 0
  const R = 92
  const C = 2 * Math.PI * R
  return (
    <section className="gv-hero glass" aria-label="Reste à dépenser">
      <div ref={ring} className={`gv-ring ${over ? 'over' : ''}`}>
        <svg viewBox="0 0 220 220" aria-hidden="true">
          <defs>
            <linearGradient id="gvg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="var(--g1)" />
              <stop offset="1" stopColor="var(--g2)" />
            </linearGradient>
          </defs>
          <circle className="gv-track" cx="110" cy="110" r={R} />
          <circle className="gv-arc" cx="110" cy="110" r={R} strokeDasharray={C}
            style={v({ '--c': C, strokeDashoffset: C * (1 - (over ? 1 : frac)) })} transform="rotate(-90 110 110)" />
        </svg>
        <div className="gv-center">
          <span className="gv-k">{over ? 'Dépassé aujourd’hui' : 'Reste aujourd’hui'}</span>
          <Neon cents={r.todayLeft} />
          <span className="gv-k">sur {eur0(Math.max(0, r.daily))}</span>
        </div>
      </div>
      <div className="gv-chips">
        <span className={r.weekLeft < 0 ? 'neg' : ''}>Semaine · <b className="num" aria-label={eur0(r.weekLeft)}><Odo text={eur0(r.weekLeft)} /></b></span>
        <span className={r.monthLeft < 0 ? 'neg' : ''}>Mois · <b className="num" aria-label={eur0(r.monthLeft)}><Odo text={eur0(r.monthLeft)} /></b></span>
      </div>
    </section>
  )
}

/* ───────────── Lavande : chiffre en dégradé + 7 derniers jours ───────────── */
export function LavandeHero({ r, today }: { r: BudgetResult; today: string }) {
  const bars = useSpendHit<HTMLDivElement>()
  const ti = r.days.findIndex((d) => d.date === today)
  const end = ti >= 0 ? ti : r.days.length - 1
  const week = r.days.slice(Math.max(0, end - 6), end + 1)
  const max = Math.max(r.baseline * 1.6, ...week.map((d) => d.spent), 1)
  const wd = ['D', 'L', 'M', 'M', 'J', 'V', 'S']
  return (
    <section className="lv-hero" aria-label="Reste à dépenser">
      <span className="lv-k">{r.todayLeft >= 0 ? 'Reste aujourd’hui' : 'Dépassé aujourd’hui'}</span>
      <Neon cents={r.todayLeft} />
      <span className="lv-sub">
        Semaine <b className={`num ${r.weekLeft < 0 ? 'neg' : ''}`}>{eur0(r.weekLeft)}</b> · Mois <b className={`num ${r.monthLeft < 0 ? 'neg' : ''}`}>{eur0(r.monthLeft)}</b> · {r.daysLeft} j
      </span>
      <div className="lv-week glass">
        <div className="lv-wh"><span>7 derniers jours</span><span>repère {eur0(r.baseline)}/j</span></div>
        <div ref={bars} className="lv-bars" style={v({ '--lim': Math.min(1, r.baseline / max) })}>
          {week.map((d, i) => {
            const isToday = d.date === today
            const hot = d.spent > r.baseline && r.baseline > 0
            return (
              <div key={d.date} className={`${isToday ? 't' : ''} ${hot ? 'hot' : ''}`} style={v({ '--i': i })}>
                <i style={{ height: `${Math.max(3, (Math.max(0, d.spent) / max) * 100)}%` }} title={eur(d.spent)} />
                <small>{isToday ? 'Auj.' : wd[new Date(d.date + 'T12:00').getDay()]}</small>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

/* ───────────── Mosaïque : une colonne de pixels par jour du mois ───────────── */
export function MosaiqueHero({ r, today, onAdd }: { r: BudgetResult; today: string; onAdd: () => void }) {
  const mos = useSpendHit<HTMLDivElement>()
  const dim = r.days.length
  const maxSpent = Math.max(...r.days.map((d) => d.spent), 0)
  // un pixel = une petite somme ; au plus ~16 pixels de haut
  const unit = Math.max(r.baseline / 8, maxSpent / 16, 100)
  const lim = r.baseline / unit
  return (
    <section className="mz-hero" aria-label="Reste à dépenser">
      <div className="mz-k">Reste aujourd’hui</div>
      <Neon cents={r.todayLeft} />
      <div className="mz-sub">Semaine <b className={`num ${r.weekLeft < 0 ? 'neg' : ''}`}>{eur0(r.weekLeft)}</b> · Mois <b className={`num ${r.monthLeft < 0 ? 'neg' : ''}`}>{eur0(r.monthLeft)}</b></div>

      <div className="mz-mos" aria-label="Dépenses de chaque jour du mois">
        <div ref={mos} className="mz-cols" style={v({ '--n': dim, '--lim': lim })}>
          {r.days.map((d, i) => {
            const n = d.state === 'future' ? 0 : Math.max(d.spent > 0 ? 1 : 0, Math.round(Math.max(0, d.spent) / unit))
            return (
              <div key={d.date} className={`mz-col ${d.state}`} title={`${d.date.slice(8)} : ${eur(d.spent)}`}>
                {d.state === 'future'
                  ? <b className="ghost" />
                  : Array.from({ length: n }, (_, k) => <b key={k} className={k + 1 > lim && r.baseline > 0 ? 'hot' : ''} style={v({ '--d': `${i * 18 + k * 26}ms` })} />)}
              </div>
            )
          })}
          {r.baseline > 0 && <span className="mz-lim" />}
        </div>
        <div className="mz-ax"><span>1</span><span>auj.</span><span>{dim}</span></div>
      </div>

      <WeekCard r={r} today={today} onAdd={onAdd} />
    </section>
  )
}

function WeekCard({ r, today, onAdd }: { r: BudgetResult; today: string; onAdd: () => void }) {
  const t = new Date(today + 'T12:00')
  const monday = new Date(t)
  monday.setDate(t.getDate() - ((t.getDay() + 6) % 7))
  const names = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.']
  const days = names.map((name, i) => {
    const d = new Date(monday)
    d.setDate(monday.getDate() + i)
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return { name, n: d.getDate(), iso, cell: r.days.find((c) => c.date === iso) }
  })
  return (
    <div className="mz-week">
      <div className="mz-wh"><b>Cette semaine</b><span className={`num ${r.weekLeft < 0 ? 'neg' : ''}`}>{eur0(r.weekLeft)} dispo</span></div>
      <div className="mz-days">
        {days.map((d, i) => {
          const on = d.iso === today
          const past = d.cell && d.cell.state !== 'future'
          return (
            <div key={d.iso} className={`${on ? 'on' : ''} ${past ? 'past' : ''}`} style={v({ '--i': i })}>
              {d.name}<b>{d.n}</b>
              <small className="num">{past ? eur0(d.cell!.spent) : '·'}</small>
            </div>
          )
        })}
      </div>
      <button className="btn block mz-add" onClick={onAdd}>+ Ajouter une dépense</button>
    </div>
  )
}
