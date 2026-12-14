import { useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getKV, iouLeft, setKV, type Account, type Category, type Iou, type Pot, type Tx } from '../db'
import { useAccounts, useCategories, usePots } from '../data'
import { dayLabel, monthOf, todayISO } from '../lib/dates'
import { eur } from '../lib/money'
import { sum } from '../lib/budget'
import { readPdf } from '../lib/importer/pdf'
import { isTradeRepublic, parseTradeRepublic, type Statement, type StatementRow } from '../lib/importer/tradeRepublic'
import { classify, importKeyOf, ruleKey, type ImportKind, type Rules } from '../lib/importer/classify'
import { Sheet, Seg, catColor, stagger, toast, useCloseRef } from '../ui/kit'
import { buzz } from '../lib/fx'

interface Line {
  row: StatementRow
  key: string // importKey
  kind: ImportKind
  categoryId?: number
  potId?: number
  otherId?: number // l'autre compte d'un virement entre tes comptes
  iouId?: number // l'avance que ce virement rembourse
  label: string
  merchant: string
  why: string
  learned: boolean
  /** 'imported' = déjà importée avant ; 'manual' = ressemble à une saisie à la main. */
  dup?: 'imported' | 'manual'
}

const KIND_LABEL: Record<ImportKind, string> = {
  expense: 'Dépense', refund: 'Remboursement', settle: 'Rembourse une avance', 'transfer-in': 'Virement reçu', 'transfer-out': 'Virement envoyé', saving: 'Épargne', skip: 'Ignorée',
}
/** Une ligne d'épargne qui arrive sur le compte = un retrait du pot. */
const kindLabel = (k: ImportKind, amount: number) => (k === 'saving' && amount > 0 ? 'Retrait d’épargne' : KIND_LABEL[k])

export function ImportSheet({ onClose }: { onClose: () => void }) {
  const closeRef = useCloseRef()
  const accounts = useAccounts() ?? []
  const categories = (useCategories() ?? []).filter((c) => !c.archived)
  const pots = usePots() ?? []
  const ious = useLiveQuery(() => db.ious.filter((i) => i.direction === 'me' && !i.settled).toArray(), []) ?? []
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [st, setSt] = useState<Statement | null>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [accountId, setAccountId] = useState<number>()
  const [open, setOpen] = useState<number | null>(null)
  const [view, setView] = useState<'todo' | 'all'>('all')
  /** Lignes figées à l'ouverture de « À vérifier » : une ligne classée reste visible jusqu'au prochain changement. */
  const [todoKeys, setTodoKeys] = useState<Set<string>>(new Set())
  const fileRef = useRef<HTMLInputElement>(null)
  const saving = useRef(false)

  async function pick(file: File) {
    setError(null); setBusy('Lecture du relevé…')
    try {
      const pages = await readPdf(await file.arrayBuffer())
      if (!isTradeRepublic(pages)) throw new Error('Ce PDF ne ressemble pas à un relevé Trade Republic.')
      const s = parseTradeRepublic(pages)
      if (!s.rows.length) throw new Error('Aucune opération trouvée dans ce relevé.')
      const acc = accounts.find((a) => /trade/i.test(a.name)) ?? accounts[0]
      setAccountId(acc?.id)
      setLines(await prepare(s, acc?.id, accounts, categories, pots, ious))
      setSt(s)
      setView('all')
      buzz([10, 40, 10])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Impossible de lire ce fichier.')
    } finally { setBusy(null) }
  }

  const valid = (l: Line) =>
    l.dup === 'imported' || l.kind === 'skip' ||
    ((l.kind === 'expense' || l.kind === 'refund') ? true :
      l.kind === 'saving' ? l.potId != null : l.kind === 'settle' ? l.iouId != null : l.otherId != null && l.otherId !== accountId)
  const todo = (l: Line) => l.dup !== 'imported' && (!valid(l) || ((l.kind === 'expense' || l.kind === 'refund') && l.categoryId == null) || l.dup === 'manual')

  const stats = useMemo(() => {
    const live = lines.filter((l) => l.dup !== 'imported' && l.kind !== 'skip')
    return {
      count: live.length,
      spent: sum(live.filter((l) => l.kind === 'expense' || l.kind === 'refund').map((l) => -l.row.amount)),
      todo: lines.filter(todo).length,
      invalid: lines.filter((l) => !valid(l)).length,
      already: lines.filter((l) => l.dup === 'imported').length,
    }
  }, [lines, accountId]) // eslint-disable-line react-hooks/exhaustive-deps

  const upd = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))

  /** Crée un pot d'épargne long terme et le donne à toutes les lignes du même commerçant qui n'en ont pas. */
  async function createPot(i: number, name: string) {
    const id = await db.pots.add({ name, type: 'long', monthly: 0, initial: 0 })
    setLines((ls) => ls.map((l, j) => (j === i || (l.kind === 'saving' && l.potId == null && suggestPot(l) === name) ? { ...l, potId: id } : l)))
    toast(`Pot « ${name} » créé. Règle son montant mensuel dans l’onglet Épargne.`)
  }

  async function commit() {
    if (!st || accountId == null || stats.invalid || saving.current) return
    saving.current = true
    const now = Date.now()
    const txs: Tx[] = []
    const rules = await getKV<Rules>('importRules', {})
    // lignes déjà traitées sans créer d'opération (ignorées, avances soldées) : pour ne pas les reproposer
    const seen = new Set(await getKV<string[]>('importSeen', []))
    const settles: { iouId: number; amount: number; line: Line }[] = []
    for (const l of lines) {
      if (l.dup === 'imported') continue
      // on retient le choix pour ce commerçant, dans ce sens (sauf virements entre tes comptes et avances, reconnus tout seuls).
      // Une dépense sans catégorie n'apprend rien : la prochaine fois, les mots-clés auront leur chance.
      const category = categories.find((c) => c.id === l.categoryId)?.name
      if (!l.kind.startsWith('transfer') && l.kind !== 'settle' && l.dup !== 'manual' && !((l.kind === 'expense' || l.kind === 'refund') && !category)) {
        rules[ruleKey(l.merchant, l.row.amount)] = { kind: l.kind, category, potId: l.potId }
      }
      if (l.kind === 'skip' || l.dup === 'manual' || l.kind === 'settle') seen.add(l.key)
      if (l.kind === 'settle' && l.dup !== 'manual') settles.push({ iouId: l.iouId!, amount: Math.abs(l.row.amount), line: l })
      if (l.kind === 'skip' || l.dup === 'manual' || l.kind === 'settle') continue
      const a = Math.abs(l.row.amount)
      const base = { date: l.row.date, month: monthOf(l.row.date), label: l.label, importKey: l.key, createdAt: now, share: 0 }
      if (l.kind === 'expense') txs.push({ ...base, kind: 'expense', amount: a, share: a, categoryId: l.categoryId, accountId })
      else if (l.kind === 'refund') txs.push({ ...base, kind: 'expense', amount: -a, share: -a, categoryId: l.categoryId, accountId })
      // épargne : sortie du compte = versement ; arrivée sur le compte = retrait du pot
      else if (l.kind === 'saving') txs.push({ ...base, kind: 'saving', amount: l.row.amount < 0 ? a : -a, potId: l.potId, accountId })
      else if (l.kind === 'transfer-in') txs.push({ ...base, kind: 'transfer', amount: a, accountId: l.otherId, toAccountId: accountId })
      else txs.push({ ...base, kind: 'transfer', amount: a, accountId, toAccountId: l.otherId })
    }
    try {
      await db.transaction('rw', db.txs, db.kv, db.ious, async () => {
        for (const s of settles) {
          const iou = await db.ious.get(s.iouId)
          const left = iou && !iou.settled ? iouLeft(iou) : 0
          if (iou && s.amount < left) { await db.ious.update(iou.id!, { paid: (iou.paid ?? 0) + s.amount }); continue }
          if (iou && !iou.settled) await db.ious.update(iou.id!, { settled: true, paid: iou.amount })
          // il t'a rendu plus que ce qu'il restait (ou l'avance était déjà soldée) : le surplus compte comme un remboursement
          const extra = s.amount - left
          if (extra > 0) {
            const l = s.line
            txs.push({ kind: 'expense', date: l.row.date, month: monthOf(l.row.date), amount: -extra, share: -extra, accountId, label: left ? `${l.label} (en plus de l’avance)` : l.label, importKey: `${l.key}:surplus`, createdAt: now })
          }
        }
        await db.txs.bulkAdd(txs)
        await setKV('importRules', rules)
        await setKV('importSeen', [...seen])
      })
    } catch {
      saving.current = false
      toast('L’import a échoué, rien n’a été enregistré. Réessaie.', 'warn')
      return
    }
    buzz([10, 40, 10])
    toast(`${txs.length} opération${txs.length > 1 ? 's' : ''} importée${txs.length > 1 ? 's' : ''}${settles.length ? `, ${settles.length} remboursement${settles.length > 1 ? 's' : ''} d’avance` : ''}. Tes choix sont retenus pour la prochaine fois.`)
    closeRef.current?.()
  }

  const today = todayISO()
  const shown = lines.map((l, i) => ({ l, i })).filter(({ l }) => view === 'all' || todoKeys.has(l.key))

  return (
    <Sheet title="Importer un relevé" onClose={onClose} closeRef={closeRef}
      canClose={() => !st || !lines.length || confirm('Abandonner cet import ? Tes choix sur ce relevé seront perdus.')}>
      <input ref={fileRef} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pick(f) }} />

      {!st && (
        <div className="import-drop st" style={stagger(0)}>
          <p className="big-q" style={{ margin: 0 }}>Relevé Trade Republic</p>
          <p className="muted">Dans l’appli Trade Republic : Profil → Documents → Relevés de compte, télécharge le PDF du mois, puis choisis-le ici. Rien ne quitte ton téléphone.</p>
          <button className="btn block" disabled={!!busy} onClick={() => fileRef.current?.click()}>{busy ?? 'Choisir le PDF'}</button>
          {error && <p className="import-err" role="alert">{error}</p>}
        </div>
      )}

      {st && (
        <>
          <div className="panel import-head st" style={stagger(0)}>
            <div className="import-title">
              <span>{st.from && st.to ? `${dayLabel(st.from)} → ${dayLabel(st.to)}` : 'Relevé'}</span>
              <span className={`import-badge ${st.balanced ? 'ok' : 'warn'}`}>{st.balanced ? '✓ soldes vérifiés' : '⚠ soldes à vérifier'}</span>
            </div>
            <div className="totals" style={{ marginTop: 0 }}>
              <div><span>Opérations à ajouter</span><span className="num">{stats.count}</span></div>
              <div><span>Dépenses (net)</span><span className="num">{eur(stats.spent)}</span></div>
              {stats.already > 0 && <div><span>Déjà importées</span><span className="num">{stats.already}</span></div>}
            </div>
            <label className="field" style={{ marginTop: 'var(--s3)', marginBottom: 0 }}><span>Sur le compte</span>
              <select className="input" value={accountId ?? ''} onChange={(e) => setAccountId(Number(e.target.value))}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          </div>

          <Seg label="Afficher" style={{ margin: 'var(--s4) 0 var(--s3)' }}>
            <button aria-pressed={view === 'all'} onClick={() => { setOpen(null); setView('all') }}>Tout ({lines.length})</button>
            <button aria-pressed={view === 'todo'} onClick={() => { setTodoKeys(new Set(lines.filter(todo).map((l) => l.key))); setOpen(null); setView('todo') }}>À vérifier ({stats.todo})</button>
          </Seg>

          <ul className="list import-list" key={view}>
            {shown.length === 0 && <li className="empty">Rien à vérifier, tout est classé.</li>}
            {shown.map(({ l, i }, n) => (
              <ImportRow key={l.key} line={l} index={n} today={today} open={open === i} onToggle={() => setOpen(open === i ? null : i)}
                onChange={(p) => upd(i, p)} onCreatePot={(name) => createPot(i, name)} ious={ious} categories={categories} pots={pots} accounts={accounts.filter((a) => a.id !== accountId)} needs={todo(l)} />
            ))}
          </ul>

          <div className="import-foot">
            {stats.invalid > 0 && <p className="import-err">{stats.invalid} ligne{stats.invalid > 1 ? 's' : ''} à compléter (pot ou compte manquant).</p>}
            <button className="btn block" disabled={stats.invalid > 0 || accountId == null || stats.count === 0} onClick={commit}>
              {stats.count === 0 ? 'Rien de nouveau dans ce relevé' : `Importer ${stats.count} opération${stats.count > 1 ? 's' : ''}`}
            </button>
            <button className="link" style={{ display: 'block', margin: 'var(--s3) auto 0' }} onClick={() => { setSt(null); setLines([]) }}>Choisir un autre relevé</button>
          </div>
        </>
      )}
    </Sheet>
  )
}

function ImportRow({ line: l, index, today, open, onToggle, onChange, onCreatePot, ious, categories, pots, accounts, needs }: {
  line: Line; index: number; today: string; open: boolean; onToggle: () => void; onChange: (p: Partial<Line>) => void
  onCreatePot: (name: string) => void; ious: Iou[]
  categories: Category[]; pots: Pot[]; accounts: Account[]; needs: boolean
}) {
  const cat = categories.find((c) => c.id === l.categoryId)
  const off = l.dup === 'imported' || l.kind === 'skip' || l.dup === 'manual'
  const color = l.kind === 'expense' || l.kind === 'refund' ? (cat ? catColor(cat.hue) : 'var(--amber)') : l.kind === 'saving' ? 'var(--cyan)' : l.kind === 'settle' ? 'var(--mint)' : 'var(--faint)'
  let meta = l.dup === 'imported' ? 'Déjà importée' : l.dup === 'manual' ? 'Déjà saisie à la main ? Ignorée' : kindLabel(l.kind, l.row.amount)
  if (!l.dup && (l.kind === 'expense' || l.kind === 'refund')) meta = cat ? (l.kind === 'refund' ? `Remboursement · ${cat.name}` : cat.name) : 'À classer'
  if (!l.dup && l.kind === 'saving') meta = pots.find((p) => p.id === l.potId)?.name ?? 'Choisis un pot'
  if (!l.dup && l.kind === 'settle') { const o = ious.find((x) => x.id === l.iouId); meta = o ? `Rembourse l’avance de ${o.person} (${eur(iouLeft(o))})` : 'Choisis l’avance' }
  if (!l.dup && l.kind.startsWith('transfer')) meta = `${l.kind === 'transfer-in' ? 'Depuis' : 'Vers'} ${accounts.find((a) => a.id === l.otherId)?.name ?? '?'}`
  const kinds: ImportKind[] = l.row.amount < 0 ? ['expense', 'saving', 'transfer-out', 'skip'] : ['refund', ...(ious.length || l.kind === 'settle' ? ['settle' as const] : []), 'transfer-in', 'saving', 'skip']
  const potName = suggestPot(l)

  return (
    <li className={`import-row st ${off ? 'off' : ''} ${needs ? 'needs' : ''}`} style={stagger(index)}>
      <button className="row" onClick={onToggle} disabled={l.dup === 'imported'} aria-expanded={open}>
        <i className="dot" style={{ background: color }} />
        <span className="main">
          <span className="title" style={{ display: 'block' }}>{l.label}</span>
          <span className="meta">{dayLabel(l.row.date, today)} · {meta}{l.learned && !l.dup ? ' · retenu' : ''}</span>
        </span>
        <span className={`amt ${l.row.amount > 0 ? 'in' : ''}`}>{l.row.amount > 0 ? '+' : '−'}{eur(Math.abs(l.row.amount))}</span>
      </button>
      {open && (
        <div className="import-edit">
          <p className="muted" style={{ margin: '0 0 var(--s3)' }}>{l.why}. Libellé du relevé : « {l.row.desc} »</p>
          <div className="chips" role="group" aria-label="Type">
            {kinds.map((k) => (
              <button key={k} className="chip" aria-pressed={l.kind === k && l.dup !== 'manual'} onClick={() => onChange({ kind: k, dup: undefined })}>{kindLabel(k, l.row.amount)}</button>
            ))}
          </div>
          {(l.kind === 'expense' || l.kind === 'refund') && (
            <div className="chips" role="group" aria-label="Catégorie" style={{ marginTop: 'var(--s3)' }}>
              {categories.map((c) => (
                <button key={c.id} className="chip" style={{ ['--c' as string]: catColor(c.hue) }} aria-pressed={l.categoryId === c.id} onClick={() => onChange({ categoryId: c.id })}>
                  <i className="dot" style={{ background: catColor(c.hue) }} />{c.name}
                </button>
              ))}
            </div>
          )}
          {l.kind === 'saving' && (
            <div className="chips" role="group" aria-label="Pot" style={{ marginTop: 'var(--s3)' }}>
              {pots.map((p) => <button key={p.id} className="chip" style={{ ['--c' as string]: 'var(--cyan)' }} aria-pressed={l.potId === p.id} onClick={() => onChange({ potId: p.id })}>{p.name}</button>)}
              {!pots.some((p) => p.name === potName) && <button className="chip" style={{ ['--c' as string]: 'var(--cyan)' }} onClick={() => onCreatePot(potName)}>＋ Créer le pot « {potName} »</button>}
            </div>
          )}
          {l.kind === 'settle' && (
            <div className="chips" role="group" aria-label="Avance" style={{ marginTop: 'var(--s3)' }}>
              {ious.map((o) => <button key={o.id} className="chip" style={{ ['--c' as string]: 'var(--mint)' }} aria-pressed={l.iouId === o.id} onClick={() => onChange({ iouId: o.id })}>{o.person} · {eur(iouLeft(o))}{o.note ? ` · ${o.note}` : ''}</button>)}
            </div>
          )}
          {l.kind.startsWith('transfer') && (
            <label className="field" style={{ marginTop: 'var(--s3)' }}><span>{l.kind === 'transfer-in' ? 'Depuis' : 'Vers'}</span>
              <select className="input" value={l.otherId ?? ''} onChange={(e) => onChange({ otherId: Number(e.target.value) })}>
                <option value="" disabled>Choisir</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          )}
          <label className="field" style={{ marginTop: 'var(--s3)', marginBottom: 0 }}><span>Libellé</span>
            <input className="input" value={l.label} onChange={(e) => onChange({ label: e.target.value })} />
          </label>
        </div>
      )}
    </li>
  )
}

/** Nom de pot proposé pour une ligne d'épargne. */
function suggestPot(l: Line) {
  if (/BITSTACK|BITCOIN|CRYPTO/i.test(l.row.desc)) return 'Bitcoin'
  if (/PEA|ETF|ordre/i.test(`${l.row.desc} ${l.row.type}`)) return 'PEA / ETF'
  return l.label
}

/** Propositions pour chaque ligne + repérage des doublons. */
async function prepare(s: Statement, accountId: number | undefined, accounts: Account[], categories: Category[], pots: Pot[], ious: Iou[]): Promise<Line[]> {
  const rules = await getKV<Rules>('importRules', {})
  const seen = new Set(await getKV<string[]>('importSeen', []))
  const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const existing = await db.txs.toArray()
  const imported = new Set(existing.map((t) => t.importKey).filter(Boolean))
  const byName = (n?: string) => (n ? categories.find((c) => c.name.toLowerCase() === n.toLowerCase())?.id : undefined)
  const longPot = (desc: string) =>
    pots.find((p) => /bit|crypto/i.test(p.name) && /BITSTACK/i.test(desc)) ??
    pots.find((p) => /pea|etf|bourse/i.test(p.name) && /PEA/i.test(desc)) ??
    pots.find((p) => p.type === 'long')
  const used = new Set<number>() // une saisie manuelle ne peut couvrir qu'une ligne

  return s.rows.map((row) => {
    const p = classify(row, s.owner, rules)
    // le solde après l'opération rend chaque ligne unique, même deux tickets identiques le même jour (pas d'IBAN gardé)
    const key = importKeyOf(row)
    const line: Line = { row, key, kind: p.kind, label: p.label, merchant: p.key, why: p.why, learned: p.learned }
    if (p.kind === 'expense' || p.kind === 'refund') line.categoryId = byName(p.category)
    if (p.kind === 'saving') line.potId = (p.learned && p.potId != null && pots.some((x) => x.id === p.potId) ? p.potId : longPot(row.desc)?.id)
    if (p.kind === 'saving' && line.potId == null) line.why += ' : choisis un pot, ou crée-le en un geste'
    // un pote te vire de l'argent et tu lui avais avancé une dépense → ça solde l'avance
    const sender = row.desc.match(/^Incoming transfer from\s+(.+?)\s*\(/i)?.[1]
    if (sender && row.amount > 0 && p.kind === 'refund') {
      const words = fold(sender).split(/\s+/)
      const iou = ious.find((o) => words.includes(fold(o.person).split(/\s+/)[0]))
      if (iou) { line.kind = 'settle'; line.iouId = iou.id; line.why = `${iou.person} te devait ${eur(iouLeft(iou))} : ce virement solde l’avance` }
    }
    if (p.kind.startsWith('transfer')) line.otherId = accounts.find((a) => a.id !== accountId && p.otherBank && a.name.toLowerCase().includes(p.otherBank.toLowerCase()))?.id

    if (imported.has(key) || seen.has(key)) line.dup = 'imported'
    else if (line.kind !== 'skip') {
      const a = Math.abs(row.amount)
      // une saisie à la main dans le même sens sur ce compte : sortie = dépense / versement / virement envoyé,
      // entrée = remboursement / revenu / retrait d'épargne / virement reçu
      const out = row.amount < 0
      const sameWay = (t: Tx) =>
        t.kind === 'transfer' ? (out ? t.accountId === accountId : t.toAccountId === accountId)
          : (t.accountId === accountId || t.accountId == null) && (t.kind === 'income' ? !out : out ? t.amount > 0 : t.amount < 0)
      const twin = existing.find((t) => !t.importKey && !used.has(t.id!) && Math.abs(t.amount) === a && sameWay(t) &&
        Math.abs(Date.parse(t.date) - Date.parse(row.date)) <= 2 * 86400000)
      if (twin) { used.add(twin.id!); line.dup = 'manual'; line.why = `Tu as déjà saisi ${eur(a)} le ${dayLabel(twin.date)}, probablement la même opération` }
    }
    return line
  })
}
