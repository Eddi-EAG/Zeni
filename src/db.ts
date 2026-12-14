import Dexie, { type Table } from 'dexie'

export type AccountKind = 'courant' | 'epargne' | 'invest' | 'especes'
export interface Account { id?: number; name: string; kind: AccountKind }
export interface Category { id?: number; name: string; hue: number; order: number; archived?: boolean }
/** rollover : reçu après le 25 → compte pour le mois suivant. estimate : utilisé s'il n'y a aucun historique. */
export interface IncomeSource { id?: number; name: string; rollover: boolean; estimate: number
  /** Compte où ce revenu arrive d'habitude (proposé quand on le note). */
  accountId?: number }
/** day : jour du mois où elle est prélevée (optionnel), pour savoir ce qui doit encore partir. */
export interface Charge { id?: number; name: string; amount: number; day?: number }
export type PotType = 'precaution' | 'objectif' | 'long'
export interface Pot { id?: number; name: string; type: PotType; monthly: number; target?: number; deadline?: string; initial: number; accountId?: number
  /** Placement dont la valeur bouge : 'btc' = prix suivi tout seul, 'manual' = valeur tapée de temps en temps. */
  asset?: 'btc' | 'manual'
  /** Bitcoin : quantité de base (les achats notés sur les versements s'y ajoutent). */
  units?: number
  /** Valeur saisie à la main (centimes) et sa date. */
  value?: number
  valuedAt?: string }
/** direction 'me' = on me doit ; 'them' = je dois. */
export interface Iou { id?: number; person: string; direction: 'me' | 'them'; amount: number; date: string; note?: string; settled: boolean
  /** Déjà remboursé en partie (le montant d'origine reste dans amount). */
  paid?: number }
/** Ce qu'il reste à rembourser sur une avance. */
export const iouLeft = (i: Iou) => Math.max(0, i.amount - (i.paid ?? 0))
export type TxKind = 'expense' | 'income' | 'transfer' | 'saving'
export interface Tx {
  id?: number
  kind: TxKind
  date: string
  /** Mois budgétaire (peut différer du mois de la date pour un salaire). */
  month: string
  amount: number
  /** Montant. Épargne négative = retrait d'épargne (revient dans le budget du mois). */
  share: number
  categoryId?: number
  accountId?: number
  toAccountId?: number
  sourceId?: number
  potId?: number
  /** Versement sur un pot bitcoin : BTC achetés (négatif = vendus). */
  units?: number
  iouId?: number
  label?: string
  /** Identifiant de la ligne de relevé d'où vient l'opération (évite les doublons à l'import). */
  importKey?: string
  createdAt: number
}
export interface KV { key: string; value: unknown }

class ZeniDB extends Dexie {
  accounts!: Table<Account, number>
  categories!: Table<Category, number>
  sources!: Table<IncomeSource, number>
  charges!: Table<Charge, number>
  pots!: Table<Pot, number>
  ious!: Table<Iou, number>
  txs!: Table<Tx, number>
  kv!: Table<KV, string>
  constructor() {
    super('zeni')
    this.version(1).stores({
      accounts: '++id',
      categories: '++id, order',
      sources: '++id',
      charges: '++id',
      pots: '++id',
      ious: '++id',
      txs: '++id, date, month, kind',
      kv: 'key',
    })
  }
}

export const db = new ZeniDB()

export const DEFAULT_CATEGORIES = [
  'Courses', 'Resto & bars', 'Transport', 'Logement', 'Abonnements',
  'Shopping', 'Loisirs', 'Santé', 'Cadeaux', 'Divers',
]
const HUES = [150, 25, 200, 265, 300, 340, 50, 175, 0, 230]

export async function getKV<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key)
  return row ? (row.value as T) : fallback
}
export const setKV = (key: string, value: unknown) => db.kv.put({ key, value })

let catInit: Promise<void> | null = null
/** Crée les catégories par défaut une seule fois (transaction = pas de doublons même en parallèle). */
export function ensureCategories() {
  catInit ??= db.transaction('rw', db.categories, async () => {
    if ((await db.categories.count()) === 0) {
      await db.categories.bulkAdd(DEFAULT_CATEGORIES.map((name, i) => ({ name, hue: HUES[i % HUES.length], order: i })))
    }
  })
  return catInit
}

export async function deleteTx(tx: Tx) {
  await db.transaction('rw', db.txs, db.ious, async () => {
    if (tx.iouId) await db.ious.delete(tx.iouId)
    if (tx.id) await db.txs.delete(tx.id)
  })
}

const TABLES = ['accounts', 'categories', 'sources', 'charges', 'pots', 'ious', 'txs', 'kv'] as const

export async function exportAll() {
  const data: Record<(typeof TABLES)[number], unknown[]> = {} as never
  // une seule lecture cohérente de toutes les tables
  await db.transaction('r', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) data[t] = await db.table(t).toArray()
  })
  return { app: 'zeni', version: 1, exportedAt: new Date().toISOString(), data }
}

/** Compte ce que contient une sauvegarde (pour la confirmation avant restauration). */
export function backupSummary(json: unknown) {
  const d = (json as { data?: Record<string, unknown[]> })?.data
  return { txs: d?.txs?.length ?? 0, pots: d?.pots?.length ?? 0 }
}

/** Vérifie qu'un fichier est une sauvegarde Zeni complète (lève une erreur lisible sinon). */
export function checkBackup(json: unknown) {
  const j = json as { app?: string; version?: number; data?: Record<string, unknown[]> }
  if (j?.app !== 'zeni' || !j.data) throw new Error('Ce fichier n’est pas une sauvegarde Zeni.')
  if ((j.version ?? 1) > 1) throw new Error('Cette sauvegarde vient d’une version plus récente de Zeni : mets l’appli à jour d’abord.')
  // un fichier incomplet ne doit jamais vider une table
  if (TABLES.some((t) => !Array.isArray(j.data![t]))) throw new Error('Sauvegarde incomplète : rien n’a été modifié.')
  return j as { data: Record<string, unknown[]> }
}

export async function importAll(json: unknown) {
  const j = checkBackup(json)
  // une ancienne sauvegarde peut encore contenir des IBAN dans les identifiants d'import : on les retire avant d'écrire
  const data = JSON.parse(stripIbans(JSON.stringify(j.data))) as Record<string, unknown[]>
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) {
      await db.table(t).clear()
      if (data[t].length) await db.table(t).bulkAdd(data[t])
    }
  })
  catInit = null
}

/**
 * Une fois : retire l'IBAN des identifiants d'import (opérations et lignes déjà vues).
 * Les anciennes versions l'y mettaient ; on ne veut le garder nulle part.
 */
/** Retire l'IBAN de tous les identifiants « tr:IBAN:date:… » d'un texte (sauvegarde entière). */
export const stripIbans = (text: string) => text.replace(/"tr:[A-Z0-9]+:(?=\d{4}-\d{2}-\d{2}:)/g, '"tr:')

export async function scrubImportKeys() {
  const strip = (k: string) => k.replace(/^tr:[A-Z0-9]*:(?=\d{4}-\d{2}-\d{2}:)/, 'tr:')
  await db.transaction('rw', db.txs, db.kv, async () => {
    const old = await db.txs.filter((t) => !!t.importKey && strip(t.importKey) !== t.importKey).toArray()
    for (const t of old) await db.txs.update(t.id!, { importKey: strip(t.importKey!) })
    const seen = await getKV<string[] | null>('importSeen', null)
    if (seen?.some((k) => strip(k) !== k)) await setKV('importSeen', seen.map(strip))
  })
}

export async function wipeAll() {
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) await db.table(t).clear()
  })
}
