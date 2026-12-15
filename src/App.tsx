import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, ensureCategories, scrubImportKeys, getKV, setKV } from './db'
import { startAutoBackup } from './lib/drive'
import { askNotificationPermission, isNative, notificationStatus, onBackButton, scheduleReminders } from './lib/native'
import { recordPlan, useToday } from './data'
import { monthOf } from './lib/dates'
import { Icon, ToastHost, closeTopSheet } from './ui/kit'
import { Backdrop } from './ui/Backdrop'
import { Home } from './screens/Home'
import { History } from './screens/History'
import { Savings } from './screens/Savings'
import { Ious } from './screens/Ious'
import { Settings } from './screens/Settings'
import { Onboarding } from './screens/Onboarding'
import { AddSheet, type AddPreset } from './screens/AddSheet'
import { ImportSheet } from './screens/ImportSheet'
import { ReportSheet } from './screens/ReportSheet'
import { useDark, useSkin } from './skins/skin'
import { SkinBackdrop } from './skins/SkinBackdrop'
import { SkinPicker } from './skins/SkinPicker'

type Tab = 'home' | 'history' | 'savings' | 'ious' | 'settings'
const ORDER: Record<Tab, number> = { home: 0, history: 1, savings: 2, ious: 3, settings: 4 }
/** Colonne de la barre du bas (la 3e est le bouton +). */
const COL: Partial<Record<Tab, number>> = { home: 0, history: 1, savings: 3, ious: 4 }

export default function App() {
  const today = useToday()
  const onboarded = useLiveQuery(() => getKV('onboarded', false), [])
  const [tab, setTab] = useState<Tab>('home')
  const [sheet, setSheet] = useState<AddPreset | null>(null)
  const [wizard, setWizard] = useState(false)
  const [dir, setDir] = useState<'l' | 'r' | 'none'>('none')
  const [boom, setBoom] = useState(0)
  const [importing, setImporting] = useState(false)
  const [report, setReport] = useState<string | null>(null)
  const [skinsOpen, setSkinsOpen] = useState(false)
  const skin = useSkin()
  const dark = useDark()
  const bg = (curves: boolean) => (skin === 'neon' ? <Backdrop curves={curves} /> : <SkinBackdrop key={`${skin}${dark ? '-nuit' : ''}`} skin={skin} dark={dark} />)
  const openReport = (m: string) => { setReport(m); if (m < monthOf(today)) setKV('reportSeen', m) }

  useEffect(() => { ensureCategories(); scrubImportKeys() }, [])
  useEffect(() => startAutoBackup(), [])
  // fige charges et épargne prévues du mois en cours (pour des bilans passés stables)
  const planSig = useLiveQuery(async () => JSON.stringify([await db.charges.toArray(), (await db.pots.toArray()).map((p) => p.monthly)]), [])
  useEffect(() => { if (onboarded && planSig) recordPlan(monthOf(today)) }, [planSig, today, onboarded])

  // appli Android : rappel du soir reprogrammé dès qu'on note quelque chose aujourd'hui
  const notedToday = useLiveQuery(() => db.txs.where('date').equals(today).count(), [today])
  useEffect(() => { if (onboarded) scheduleReminders() }, [notedToday, onboarded])
  useEffect(() => {
    if (!onboarded || !isNative()) return
    // demandé une fois au premier lancement, et une fois de plus avec cette version (les rappels n'arrivaient pas)
    getKV('notifAsked2', false).then(async (asked) => {
      if (asked) return
      await setKV('notifAsked2', true)
      if ((await notificationStatus()) !== 'granted' && !(await askNotificationPermission())) return
      scheduleReminders()
    })
  }, [onboarded])

  // bouton retour du téléphone : ferme la feuille ouverte, sinon revient à l'accueil, sinon quitte
  const back = useRef<() => boolean>(() => false)
  useEffect(() => {
    let off = () => {}
    onBackButton(() => back.current()).then((f) => { off = f })
    // test en développement : simuler le bouton retour depuis la console
    if (import.meta.env.DEV) (window as unknown as { zeniBack?: () => boolean }).zeniBack = () => back.current()
    return () => off()
  }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [tab])

  if (onboarded === undefined) return null
  if (!onboarded || wizard) {
    // pendant l'assistant relancé, retour = l'annuler ; au tout premier lancement, retour = quitter
    back.current = () => { if (wizard) { setWizard(false); return true } return false }
  }
  if (!onboarded || wizard) return <>{bg(true)}<Onboarding onDone={() => { setWizard(false); setTab('home') }} onCancel={wizard ? () => setWizard(false) : undefined} /></>

  back.current = () => {
    if (closeTopSheet()) return true // toute feuille ouverte, même depuis un écran (pot, avance…), avec son animation
    if (tab !== 'home') { setDir('l'); setTab('home'); return true }
    return false
  }
  const open = (p?: AddPreset) => setSheet(p ?? {})
  const go = (t: Tab) => {
    if (t === tab) return window.scrollTo({ top: 0, behavior: 'smooth' })
    setDir(ORDER[t] > ORDER[tab] ? 'r' : 'l')
    setTab(t)
  }
  const nav: { k: Tab; label: string; icon: ReactNode }[] = [
    { k: 'home', label: 'Accueil', icon: Icon.home },
    { k: 'history', label: 'Historique', icon: Icon.list },
    { k: 'savings', label: 'Épargne', icon: Icon.jar },
    { k: 'ious', label: 'Avances', icon: Icon.people },
  ]

  return (
    <>
      {bg(tab !== 'home')}
      <main className={`app screen-in-${dir}`} key={tab}>
        {tab === 'home' && <Home today={today} onAdd={open} onReport={openReport} />}
        {tab === 'history' && <History today={today} onOpen={open} onImport={() => setImporting(true)} onReport={openReport} />}
        {tab === 'savings' && <Savings today={today} onAdd={open} />}
        {tab === 'ious' && <Ious today={today} />}
        {tab === 'settings' && <Settings onRestart={async () => { await setKV('onboarded', true); setWizard(true) }} onImport={() => setImporting(true)} />}
      </main>

      <nav className="nav" aria-label="Navigation">
        <div className="nav-in">
          {nav.slice(0, 2).map((n) => (
            <button key={n.k} aria-current={tab === n.k ? 'page' : undefined} onClick={() => go(n.k)}>{n.icon}{n.label}</button>
          ))}
          <button className={`add ${sheet ? 'is-open' : ''}`} aria-label="Ajouter une dépense" onClick={() => { setBoom((b) => b + 1); open() }}>
            {Icon.plus}
            {boom > 0 && <span key={boom} className="add-ring" aria-hidden="true" />}
          </button>
          {nav.slice(2).map((n) => (
            <button key={n.k} aria-current={tab === n.k ? 'page' : undefined} onClick={() => go(n.k)}>{n.icon}{n.label}</button>
          ))}
          <span className="nav-pill" aria-hidden="true" style={{ ['--col' as string]: COL[tab] ?? 0, opacity: COL[tab] == null ? 0 : 1 }} />
        </div>
      </nav>
      <button className={`link gear ${tab === 'settings' ? 'on' : ''}`} onClick={() => go('settings')} aria-label="Réglages"
        style={{ position: 'fixed', top: 'calc(var(--sat) + 18px)', right: 'max(16px, calc(50% - 244px))', color: tab === 'settings' ? 'var(--text)' : 'var(--faint)', width: 28, height: 28, zIndex: 26 }}>
        {Icon.gear}
      </button>
      <button className="link skin-btn" onClick={() => setSkinsOpen(true)} aria-label="Changer de skin"
        style={{ position: 'fixed', top: 'calc(var(--sat) + 18px)', right: 'max(56px, calc(50% - 204px))', color: 'var(--faint)', width: 28, height: 28, zIndex: 26 }}>
        {Icon.skin}
      </button>

      {sheet && <AddSheet key={sheet.id ?? 'new'} preset={sheet} onClose={() => setSheet(null)} />}
      {report && <ReportSheet month={report} today={today} onClose={() => setReport(null)} />}
      {importing && <ImportSheet onClose={() => setImporting(false)} />}
      {skinsOpen && <SkinPicker onClose={() => setSkinsOpen(false)} />}
      <ToastHost />
    </>
  )
}
