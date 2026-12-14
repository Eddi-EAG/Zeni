import { useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV } from '../db'
import { useBudget, useCategories, usePots, useSources } from '../data'
import { addMonths, dayOf, monthLabel, monthOf } from '../lib/dates'
import { eur, eur0 } from '../lib/money'
import { fx } from '../lib/fx'
import { Neon, stagger, toast } from '../ui/kit'
import { Odo } from '../ui/Odo'
import { MarketChart } from '../ui/MarketChart'
import { Ticker } from '../ui/Ticker'
import type { AddPreset } from './AddSheet'
import { TxRow } from './History'
import { ago, backupWithCheck, useDriveState } from '../lib/drive'
import { downloadUpdate, useUpdate } from '../lib/update'
import { useSkin } from '../skins/skin'
import { GivreHero, LavandeHero, MosaiqueHero } from '../skins/heroes'

export function Home({ today, onAdd, onReport }: { today: string; onAdd: (p?: AddPreset) => void; onReport: (month: string) => void }) {
  const month = monthOf(today)
  const last = addMonths(month, -1)
  // la première semaine du mois, on propose le bilan du mois d'avant (s'il y a eu de l'activité et qu'il n'a pas été vu)
  const showReport = useLiveQuery(async () => dayOf(today) <= 7 && (await getKV('reportSeen', '')) !== last && (await db.txs.where('month').equals(last).count()) > 0, [today, last])
  const data = useBudget(month, today)
  const categories = useCategories() ?? []
  const recent = useLiveQuery(() => db.txs.orderBy('date').reverse().limit(30).toArray(), []) ?? []
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? []
  const sources = useSources() ?? []
  const pots = usePots() ?? []
  const charges = useLiveQuery(() => db.charges.toArray(), []) ?? []
  const drive = useDriveState()
  const update = useUpdate()
  const skin = useSkin()
  const over = data ? data.result.todayLeft < 0 || data.result.monthLeft < 0 : false
  useEffect(() => { fx.emit({ type: 'mood', over }) }, [over])

  if (!data) return null
  const r = data.result
  const latest = [...recent].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).slice(0, 5)
  const pending = r.incomeLines.filter((l) => l.status !== 'received')
  // charges dont le jour de prélèvement n'est pas encore passé ce mois-ci
  const upcoming = charges.filter((c) => c.day && c.day > dayOf(today)).sort((a, b) => a.day! - b.day!)
  const upcomingTotal = upcoming.reduce((s, c) => s + c.amount, 0)
  const datedCharges = charges.some((c) => c.day)
  const sorted = [...recent].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
  const ratio = r.free > 0 ? r.spent / r.free : 1
  // part du mois écoulée, comptée depuis le premier jour suivi
  const tracked = r.daysInMonth - r.startDay + 1
  const dayRatio = (r.daysInMonth - r.daysLeft + 1 - (r.startDay - 1)) / tracked
  // après un dépassement aujourd'hui, le rythme qui compte est celui de demain
  const fromTomorrow = r.todayLeft < 0 && r.daysLeft > 1
  const pace = fromTomorrow ? r.tomorrowDaily : r.daily

  return (
    <>
      <header className="top">
        <span className="brand" aria-label="Zeni">zeni</span>
        <span className="sub">{monthLabel(month)}</span>
      </header>

      {skin === 'neon' && (
      <section className="hero" aria-label="Reste à dépenser">
        <div className="hero-label">{r.todayLeft >= 0 ? 'Tu peux encore dépenser aujourd’hui' : 'Dépassé aujourd’hui'}</div>
        <Neon cents={r.todayLeft} />
        <div className="pair">
          <div>
            <div className="k">Cette semaine</div>
            <div className={`v ${r.weekLeft < 0 ? 'neg' : ''}`} aria-label={eur0(r.weekLeft)}><Odo text={eur0(r.weekLeft)} /></div>
          </div>
          <div>
            <div className="k">Ce mois</div>
            <div className={`v ${r.monthLeft < 0 ? 'neg' : ''}`} aria-label={eur0(r.monthLeft)}><Odo text={eur0(r.monthLeft)} /></div>
          </div>
        </div>
      </section>
      )}
      {skin === 'givre' && <GivreHero r={r} />}
      {skin === 'lavande' && <LavandeHero r={r} today={today} />}
      {skin === 'mosaique' && <MosaiqueHero r={r} today={today} onAdd={() => onAdd()} />}

      {update && (
        <button className="report-card update-card st" onClick={downloadUpdate}>
          <span><b>Nouvelle version disponible</b>Zeni {update.latest} (tu as la {update.current}). Touche pour la télécharger, puis ouvre le fichier et choisis « Mettre à jour ». Tes données sont gardées.</span>
          <span className="go" aria-hidden="true">↓</span>
        </button>
      )}
      {drive.linked && drive.dirty && (!drive.lastBackup || Date.now() - drive.lastBackup > 86400000 || drive.error) && (
        <button className="report-card st" onClick={() => backupWithCheck().catch((e) => toast(e instanceof Error ? e.message : 'Échec.', 'warn'))}>
          <span><b>Sauvegarde Drive à faire</b>Dernière : {ago(drive.lastBackup)}. {drive.error ?? 'Touche pour sauvegarder.'}</span>
          <span className="go" aria-hidden="true">↑</span>
        </button>
      )}
      {showReport && (
        <button className="report-card st" onClick={() => onReport(last)}>
          <span><b>Ton bilan de {monthLabel(last).split(' ')[0]} est prêt</b>Où est parti l’argent, tes abonnements, ton épargne.</span>
          <span className="go" aria-hidden="true">›</span>
        </button>
      )}

      {(skin === 'neon' || skin === 'mosaique') && <Ticker txs={sorted.slice(0, 12)} categories={categories} sources={sources} pots={pots} />}

      {skin === 'neon' && <section className="chart" aria-label="Le mois en graphique">
        <MarketChart data={{ free: r.free, baseline: r.baseline, startDay: r.startDay, days: r.days, today }} />
        <div className="chart-legend">
          <span><i className="lg-line" />reste</span>
          <span><i className="lg-dash" />idéal</span>
          <span className="num">{eur(pace > 0 ? pace : 0)}/j{fromTomorrow ? ' dès demain' : ` · ${r.daysLeft} j restants`}</span>
        </div>
      </section>}

      {r.free <= 0 && (
        <div className="alert">{r.income === 0
          ? 'Aucun revenu compté ce mois : ajoute ton salaire (ou son montant habituel dans Réglages) pour calculer ton budget.'
          : 'Tes charges et ton épargne prévue dépassent tes revenus du mois. Revois l’épargne dans l’onglet Épargne ou ajoute tes revenus.'}</div>
      )}
      {r.free > 0 && r.todayLeft < 0 && r.daysLeft > 1 && (
        <div className="alert">À partir de demain : <span className="num">{eur(r.tomorrowDaily)}</span> par jour pour finir le mois. Ton épargne n’est pas touchée.</div>
      )}
      {r.free > 0 && r.todayLeft >= 0 && ratio > dayRatio + 0.1 && r.monthLeft >= 0 && dayOf(today) - r.startDay >= 4 && (
        <div className="alert">Tu as utilisé {Math.round(ratio * 100)} % du budget du mois alors qu’on n’en est qu’à {Math.round(dayRatio * 100)} %.</div>
      )}


      {pending.map((l) => (
        <div className="pending st" key={l.sourceId} style={stagger(2)}>
          <div>
            <div className="t">{l.name} en attente</div>
            <div className="d">{l.status === 'unknown' ? 'Pas encore de montant : compté 0 €.' : <>Compté <span className="num">{eur(l.amount)}</span> en attendant le vrai montant.</>}</div>
          </div>
          <button className="btn amber small" onClick={() => onAdd({ kind: 'income', sourceId: l.sourceId })}>Reçu</button>
        </div>
      ))}

      <h2>Le mois en clair</h2>
      <div className="panel totals st" style={stagger(3)}>
        <div><span>Revenus{r.pending ? ' (dont prévus)' : ''}</span><span className="num">{eur(r.income)}</span></div>
        <div><span className="muted">Charges fixes</span><span className="num muted">{r.charges ? '−' : ''}{eur(r.charges)}</span></div>
        {datedCharges && (
          <div className="sub-line"><span>{upcoming.length
            ? <>dont à venir : {upcoming.slice(0, 3).map((c) => `${c.name} le ${c.day}`).join(', ')}{upcoming.length > 3 ? '…' : ''}</>
            : 'toutes déjà prélevées ce mois-ci'}</span>{upcoming.length > 0 && <span className="num">{eur(upcomingTotal)}</span>}</div>
        )}
        <div><span style={{ color: 'var(--cyan)' }}>Épargne mise de côté</span><span className="num" style={{ color: 'var(--cyan)' }}>−{eur(r.savings)}</span></div>
        {r.fromSavings > 0 && <div><span className="muted">Repris de l’épargne</span><span className="num muted">+{eur(r.fromSavings)}</span></div>}
        <div className="sum"><span>Budget libre</span><span className="num">{eur(r.free)}</span></div>
        <div><span className="muted">Déjà dépensé</span><span className="num muted">{eur(r.spent)}</span></div>
      </div>

      <h2>Dernières opérations</h2>
      {latest.length === 0 ? (
        <div className="empty">Rien pour l’instant. Ajoute ta première dépense avec le bouton +.</div>
      ) : (
        <ul className="list">
          {latest.map((t, i) => (
            <li key={t.id} className="st" style={stagger(i + 3)}><TxRow tx={t} categories={categories} accounts={accounts} sources={sources} pots={pots} today={today} onOpen={() => onAdd(t)} showDate /></li>
          ))}
        </ul>
      )}
    </>
  )
}
