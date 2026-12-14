import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { backupSummary, checkBackup, db, exportAll, getKV, importAll, setKV, wipeAll, type AccountKind } from '../db'
import { eur, parseAmount, plural, toInput } from '../lib/money'
import { sum } from '../lib/budget'
import { parseDay, todayISO } from '../lib/dates'
import { MoneyInput, catColor, toast } from '../ui/kit'
import { ago, backupWithCheck, disconnect, firstConnect, forgetDevice, listBackups, restore, useDriveState, type Backup } from '../lib/drive'
import { askNotificationPermission, getReminder, isNative, notificationStatus, saveReminder, testNotification, type ReminderPrefs } from '../lib/native'

const KIND_LABEL: Record<AccountKind, string> = { courant: 'Courant', epargne: 'Épargne', invest: 'Investissement', especes: 'Espèces' }

/** Champ texte/montant qui enregistre quand on quitte le champ. */
function useDraft<T>(value: T) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return [v, setV] as const
}

function AccountRow({ id, name, kind, isDefault }: { id: number; name: string; kind: AccountKind; isDefault: boolean }) {
  const [n, setN] = useDraft(name)
  async function remove() {
    const used = await db.txs.filter((t) => t.accountId === id || t.toAccountId === id).count()
    if (used) return toast(`Ce compte a ${used} opération(s) : il ne peut pas être supprimé.`, 'warn')
    if (await db.pots.filter((p) => p.accountId === id).count()) return toast('Un pot d’épargne est rattaché à ce compte : change-le d’abord.', 'warn')
    if (!confirm(`Supprimer le compte ${name} ?`)) return
    await db.accounts.delete(id)
  }
  return (
    <li className="row" style={{ flexWrap: 'wrap' }}>
      <input className="input" style={{ flex: '1 1 100%' }} value={n} aria-label="Nom du compte" onChange={(e) => setN(e.target.value)} onBlur={() => n.trim() && db.accounts.update(id, { name: n.trim() })} />
      <select className="input" style={{ flex: 1 }} value={kind} aria-label="Type" onChange={(e) => db.accounts.update(id, { kind: e.target.value as AccountKind })}>
        {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <button className="link icon-btn" aria-pressed={isDefault} aria-label="Compte par défaut" style={{ color: isDefault ? 'var(--mint)' : 'var(--faint)' }} onClick={() => setKV('defaultAccountId', id)}>★</button>
      <button className="link icon-btn" style={{ color: 'var(--pink)' }} aria-label={`Supprimer ${name}`} onClick={remove}>×</button>
    </li>
  )
}

function SourceRow({ id, name, estimate, rollover, accountId, accounts }: { id: number; name: string; estimate: number; rollover: boolean; accountId?: number; accounts: { id?: number; name: string }[] }) {
  const [n, setN] = useDraft(name)
  const [e, setE] = useDraft(toInput(estimate))
  return (
    <li className="row" style={{ flexWrap: 'wrap' }}>
      <input className="input" style={{ flex: 2 }} value={n} aria-label="Nom" onChange={(ev) => setN(ev.target.value)} onBlur={() => n.trim() && db.sources.update(id, { name: n.trim() })} />
      <span style={{ flex: 1 }} onBlur={() => db.sources.update(id, { estimate: parseAmount(e) })}><MoneyInput value={e} onChange={setE} label="Estimation" /></span>
      <button className="link icon-btn" style={{ color: 'var(--pink)' }} aria-label={`Supprimer ${name}`} onClick={async () => {
        if (await db.txs.where('kind').equals('income').filter((t) => t.sourceId === id).count()) return toast('Cette source a déjà des revenus enregistrés.', 'warn')
        if (!confirm(`Supprimer la source ${name} ? Son estimation ne comptera plus dans ton budget.`)) return
        db.sources.delete(id)
      }}>×</button>
      <label className="check" style={{ width: '100%', fontSize: 14 }}>
        <input type="checkbox" checked={rollover} onChange={(ev) => db.sources.update(id, { rollover: ev.target.checked })} />
        <span className="muted">Reçu après le 25 → compte pour le mois suivant (salaire)</span>
      </label>
      <label className="field" style={{ width: '100%', marginBottom: 0 }}><span>Arrive sur</span>
        <select className="input" value={accountId ?? ''} onChange={(ev) => db.sources.update(id, { accountId: ev.target.value ? Number(ev.target.value) : undefined })}>
          <option value="">Mon compte habituel (★)</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
    </li>
  )
}

function ChargeRow({ id, name, amount, day }: { id: number; name: string; amount: number; day?: number }) {
  const [n, setN] = useDraft(name)
  const [a, setA] = useDraft(toInput(amount))
  const [d, setD] = useDraft(day ? String(day) : '')
  return (
    <li className="row">
      <input className="input" style={{ flex: 2, minWidth: 0 }} value={n} aria-label="Charge" onChange={(e) => setN(e.target.value)} onBlur={() => n.trim() && db.charges.update(id, { name: n.trim() })} />
      <span style={{ flex: 1, minWidth: 0 }} onBlur={() => db.charges.update(id, { amount: parseAmount(a) })}><MoneyInput value={a} onChange={setA} label="Montant" /></span>
      <input className="input num day-input" inputMode="numeric" placeholder="le …" aria-label={`Jour de prélèvement de ${name}`} value={d}
        onChange={(e) => setD(e.target.value.replace(/\D/g, '').slice(0, 2))} onBlur={() => db.charges.update(id, { day: parseDay(d) })} />
      <button className="link icon-btn" style={{ color: 'var(--pink)' }} aria-label={`Supprimer ${name}`} onClick={() => confirm(`Supprimer la charge « ${name} » ? Ton budget sera recalculé.`) && db.charges.delete(id)}>×</button>
    </li>
  )
}

function CategoryRow({ id, name, hue, archived }: { id: number; name: string; hue: number; archived?: boolean }) {
  const [n, setN] = useDraft(name)
  return (
    <li className="row" style={{ opacity: archived ? 0.5 : 1 }}>
      <i className="dot" style={{ background: catColor(hue) }} />
      <input className="input" value={n} aria-label="Catégorie" onChange={(e) => setN(e.target.value)} onBlur={() => n.trim() && db.categories.update(id, { name: n.trim() })} />
      <button className="link" onClick={() => db.categories.update(id, { archived: !archived })}>{archived ? 'Réactiver' : 'Masquer'}</button>
    </li>
  )
}

function BackupList({ list, busy, run, onDone }: { list: Backup[]; busy: string | null; run: (l: string, f: () => Promise<unknown>) => void; onDone: () => void }) {
  return (
    <ul className="list drive-list">
      {list.length === 0 && <li className="empty">Aucune sauvegarde dans ton Drive.</li>}
      {list.map((b, i) => (
        <li key={b.id} className="row st" style={{ ['--i' as string]: i }}>
          <span className="main">
            <span className="title" style={{ display: 'block' }}>{new Date(b.modifiedTime).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</span>
            <span className="meta">{b.safety ? 'Copie faite avant une restauration · ' : ''}{b.txs != null ? `${plural(b.txs, 'opération')} · ` : ''}{Math.max(1, Math.round(b.size / 1024))} Ko</span>
          </span>
          <button className="btn small ghost" disabled={!!busy} onClick={async () => {
            const here = await db.txs.count()
            if (!confirm(`Remplacer les données de cet appareil (${plural(here, 'opération')}) par cette sauvegarde${b.txs != null ? ` (${plural(b.txs, 'opération')})` : ''} ?\n\nL’état actuel est d’abord copié dans ton Drive, tu pourras revenir en arrière.`)) return
            run('Restauration…', async () => { await restore(b); onDone(); toast('Sauvegarde restaurée.') })
          }}>Restaurer</button>
        </li>
      ))}
    </ul>
  )
}

/** Sauvegarde Google Drive. */
function DriveSection() {
  const st = useDriveState()
  const [busy, setBusy] = useState<string | null>(null)
  const [list, setList] = useState<Backup[] | null>(null)
  const run = async (label: string, f: () => Promise<unknown>) => {
    setBusy(label)
    try { await f() } catch (e) { toast(e instanceof Error ? e.message : 'Échec.', 'warn') } finally { setBusy(null) }
  }
  return (
    <>
      <h2>Sauvegarde Google Drive</h2>
      {!st.linked ? (
        <>
          <p className="muted" style={{ fontSize: 14 }}>Une copie de tes données dans un dossier caché de ton Drive, réservé à Zeni : invisible dans Drive, et Zeni ne voit rien d’autre. Une sauvegarde par jour, les 30 dernières gardées.</p>
          <button className="btn small" disabled={!!busy} onClick={() => run('Connexion…', async () => {
            const found = await firstConnect()
            if (!found.length) return toast('Drive connecté, première sauvegarde faite.')
            // des sauvegardes existent déjà (autre appareil) : on n'écrase rien, on propose de restaurer
            setList(found)
            toast('Drive connecté. Tu as déjà des sauvegardes : choisis-en une ci-dessous pour retrouver tes données.')
          })}>{busy ?? 'Connecter Google Drive'}</button>
          {list && <BackupList list={list} busy={busy} run={run} onDone={() => setList(null)} />}
        </>
      ) : (
        <>
          <p className="muted" style={{ fontSize: 14 }}>
            Dernière sauvegarde : <b>{ago(st.lastBackup)}</b>{st.dirty ? ' · des changements ne sont pas encore sauvegardés' : ''}.
            Elle se fait toute seule après chaque modification tant que Google est connecté (environ 1 h après la connexion).
          </p>
          <div className="inline" style={{ flexWrap: 'wrap' }}>
            <button className="btn small" disabled={!!busy} onClick={() => run('Sauvegarde…', () => backupWithCheck())}>{busy === 'Sauvegarde…' ? busy : 'Sauvegarder maintenant'}</button>
            <button className="btn small ghost" disabled={!!busy} onClick={() => run('Liste…', async () => setList(await listBackups()))}>Restaurer…</button>
            <button className="btn small ghost" disabled={!!busy} onClick={() => confirm('Déconnecter Google Drive ? Tes sauvegardes restent dans ton Drive.') && run('…', disconnect)}>Déconnecter</button>
          </div>
          {st.error && <p className="warn-text">Dernier essai échoué : {st.error}</p>}
          {list && <BackupList list={list} busy={busy} run={run} onDone={() => setList(null)} />}
        </>
      )}
    </>
  )
}

/** Rappel du soir (appli Android uniquement). */
function ReminderSection() {
  const [p, setP] = useState<ReminderPrefs | null>(null)
  const [perm, setPerm] = useState<string | null>(null)
  useEffect(() => {
    getReminder().then(setP)
    const check = () => notificationStatus().then(setPerm)
    check()
    document.addEventListener('visibilitychange', check) // retour depuis les réglages Android
    return () => document.removeEventListener('visibilitychange', check)
  }, [])
  if (!p) return null
  async function allow() {
    if (await askNotificationPermission()) { setPerm('granted'); await saveReminder(p!); toast('Notifications activées.') }
    else { setPerm('denied'); toast('Android les bloque : Réglages du téléphone → Applis → Zeni → Notifications → Autoriser.', 'warn') }
  }
  const time = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
  async function update(next: ReminderPrefs) {
    if (next.on && !(await askNotificationPermission())) {
      toast('Autorise les notifications de Zeni dans les réglages Android.', 'warn')
      return
    }
    setP(next)
    await saveReminder(next)
  }
  return (
    <>
      <h2>Rappel du soir</h2>
      <p className="muted" style={{ fontSize: 14 }}>Une notification chaque soir pour penser à noter tes dépenses (à quelques minutes près).</p>
      {perm && perm !== 'granted' && (
        <div className="panel" style={{ marginBottom: 'var(--s3)' }}>
          <p className="warn-text" style={{ marginTop: 0 }}>Les notifications de Zeni sont bloquées sur ce téléphone : aucun rappel ne peut arriver.</p>
          <button className="btn small" onClick={allow}>Autoriser les notifications</button>
        </div>
      )}
      <label className="check">
        <input type="checkbox" checked={p.on} onChange={(e) => update({ ...p, on: e.target.checked })} />
        <span>Me le rappeler à</span>
        <input className="input" type="time" value={time} style={{ maxWidth: 130 }} disabled={!p.on}
          onChange={(e) => { const [h, m] = e.target.value.split(':').map(Number); if (!Number.isNaN(h)) update({ ...p, hour: h, minute: m || 0 }) }} />
      </label>
      {perm === 'granted' && (
        <button className="btn small ghost" onClick={() => testNotification().then(() => toast('Notification d’essai dans 5 secondes.')).catch(() => toast('Impossible d’envoyer l’essai.', 'warn'))}>Envoyer une notification d’essai</button>
      )}
    </>
  )
}

export function Settings({ onRestart, onImport }: { onRestart: () => void; onImport: () => void }) {
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? []
  const sources = useLiveQuery(() => db.sources.toArray(), []) ?? []
  const charges = useLiveQuery(() => db.charges.toArray(), []) ?? []
  const categories = useLiveQuery(() => db.categories.orderBy('order').toArray(), []) ?? []
  const defaultId = useLiveQuery(() => getKV<number | null>('defaultAccountId', null), [])
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => { navigator.storage?.persisted?.().then(setPersisted) }, [])

  async function doExport() {
    try {
      const name = `zeni-${todayISO()}.json`
      const text = JSON.stringify(await exportAll())
      if (isNative()) {
        // dans l'appli Android, un lien de téléchargement ne fait rien : on écrit le fichier puis on le partage
        const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
        const { Share } = await import('@capacitor/share')
        const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 })
        await Share.share({ title: 'Sauvegarde Zeni', files: [uri], dialogTitle: 'Enregistrer la sauvegarde' })
      } else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
        a.download = name
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 2000)
        toast(`Fichier ${name} enregistré dans tes téléchargements.`)
      }
      await setKV('lastExport', Date.now())
    } catch (e) {
      if (!/cancel/i.test(String((e as Error)?.message))) toast('Export impossible.', 'warn')
    }
  }
  async function doImport(f: File) {
    try {
      let json: unknown
      try { json = JSON.parse(await f.text()) } catch { throw new Error('Fichier illisible : choisis un fichier de sauvegarde Zeni (.json).') }
      checkBackup(json) // on vérifie le fichier avant de demander quoi que ce soit
      const file = backupSummary(json)
      const here = await db.txs.count()
      if (!confirm(`Remplacer les données de cet appareil (${plural(here, 'opération')}) par celles du fichier (${plural(file.txs, 'opération')}) ?`)) return
      await importAll(json)
      toast('Sauvegarde restaurée.')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Fichier illisible.', 'warn')
    }
  }

  return (
    <>
      <header className="top"><h1>Réglages</h1></header>

      <h2>Comptes</h2>
      <p className="muted" style={{ fontSize: 14 }}>★ = compte proposé par défaut quand tu ajoutes une dépense.</p>
      <ul className="list">{accounts.map((a) => <AccountRow key={a.id} id={a.id!} name={a.name} kind={a.kind} isDefault={defaultId === a.id} />)}</ul>
      <button className="link" onClick={() => db.accounts.add({ name: 'Nouveau compte', kind: 'courant' })}>Ajouter un compte</button>

      <h2>Revenus</h2>
      <p className="muted" style={{ fontSize: 14 }}>Le montant sert d’estimation tant que tu n’as pas d’historique. Ensuite, un revenu pas encore reçu est compté avec le montant du mois précédent.</p>
      <ul className="list">{sources.map((s) => <SourceRow key={s.id} id={s.id!} name={s.name} estimate={s.estimate} rollover={s.rollover} accountId={s.accountId} accounts={accounts} />)}</ul>
      <button className="link" onClick={() => db.sources.add({ name: 'Autre revenu', estimate: 0, rollover: false })}>Ajouter une source</button>

      <h2>Charges fixes <span className="num muted" style={{ fontWeight: 400 }}>{eur(sum(charges.map((c) => c.amount)))}/mois</span></h2>
      <p className="muted" style={{ fontSize: 14 }}>Retirées du budget dès le début du mois. Ne les saisis pas en dépense. Indique le jour du prélèvement (« le 5 ») pour voir sur l’accueil ce qui doit encore partir.</p>
      <ul className="list">{charges.map((c) => <ChargeRow key={c.id} id={c.id!} name={c.name} amount={c.amount} day={c.day} />)}</ul>
      <button className="link" onClick={() => db.charges.add({ name: 'Nouvelle charge', amount: 0 })}>Ajouter une charge</button>

      <h2>Catégories</h2>
      <ul className="list">{categories.map((c) => <CategoryRow key={c.id} id={c.id!} name={c.name} hue={c.hue} archived={c.archived} />)}</ul>
      <button className="link" onClick={() => db.categories.add({ name: 'Nouvelle catégorie', hue: Math.floor(Math.random() * 360), order: categories.length })}>Ajouter une catégorie</button>

      {isNative() && <ReminderSection />}

      <h2>Relevés bancaires</h2>
      <p className="muted" style={{ fontSize: 14 }}>Importe le relevé PDF de Trade Republic : les dépenses sont classées toutes seules, et l’appli retient tes corrections.</p>
      <button className="btn small" onClick={onImport}>Importer un relevé</button>

      <DriveSection />

      <h2>Tes données</h2>
      <p className="muted" style={{ fontSize: 14 }}>
        Tout reste sur ce téléphone.{' '}
        {!isNative() && persisted === false && <>Le navigateur peut effacer les données s’il manque de place. <button className="link" onClick={async () => setPersisted(await navigator.storage.persist())}>Protéger les données</button></>}
        {persisted === true && 'Stockage protégé : le navigateur ne les effacera pas tout seul.'}
      </p>
      <div className="inline" style={{ flexWrap: 'wrap' }}>
        <button className="btn small" onClick={doExport}>Exporter un fichier</button>
        <button className="btn small ghost" onClick={() => fileRef.current?.click()}>Restaurer un fichier</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) doImport(f) }} />
      </div>

      <h2>Recommencer</h2>
      <div className="inline" style={{ flexWrap: 'wrap' }}>
        <button className="btn small ghost" onClick={onRestart}>Relancer l’assistant</button>
        <button className="btn small danger" onClick={async () => {
          if (!confirm('Effacer toutes les données de Zeni sur ce téléphone ? C’est définitif (exporte un fichier avant).')) return
          forgetDevice()
          await wipeAll()
          location.reload()
        }}>Tout effacer</button>
      </div>
      <p className="faint" style={{ fontSize: 13, marginTop: 'var(--s6)' }}>Zeni ne donne pas de conseil financier : les propositions sont de simples calculs sur tes propres chiffres.</p>
    </>
  )
}
