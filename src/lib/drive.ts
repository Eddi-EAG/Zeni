/**
 * Sauvegarde dans TON Google Drive, dans le dossier caché réservé à l'appli (appDataFolder) :
 * invisible dans Drive, aucune autre appli n'y a accès, et Zeni ne voit rien d'autre de ton Drive.
 *
 * Une sauvegarde par jour (zeni-AAAA-MM-JJ.json, remplacée dans la journée), on garde les 30 dernières.
 * Connexion : Google Identity Services (navigateur). Le jeton dure ~1 h et reste en mémoire seulement.
 */
import Dexie from 'dexie'
import { useSyncExternalStore } from 'react'
import { backupSummary, exportAll, importAll, stripIbans } from '../db'
import { todayISO } from './dates'
import { isNative } from './native'
import { toast } from '../ui/kit'

export const GOOGLE_CLIENT_ID = '508549834636-si129oqkg734uvvp9akglfd9m8e7b993.apps.googleusercontent.com'
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const KEEP = 30

export interface DriveState { linked: boolean; lastBackup: number | null; dirty: boolean; error: string | null }
/** État propre à CET appareil (pas dans la base, donc pas dans les sauvegardes ni dans la détection de changements). */
const LS = { linked: 'zeni.drive.linked', last: 'zeni.drive.last', dirty: 'zeni.drive.dirty', error: 'zeni.drive.error' }
const ls = {
  get: (k: string) => localStorage.getItem(k),
  set: (k: string, v: string | null) => { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v) },
}
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((f) => f())
export const onDriveState = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export const getDriveState = (): DriveState => ({
  linked: ls.get(LS.linked) === '1',
  lastBackup: ls.get(LS.last) ? Number(ls.get(LS.last)) : null,
  dirty: ls.get(LS.dirty) === '1',
  error: ls.get(LS.error),
})

/** « Tout effacer » : cet appareil n'est plus relié à rien. */
export function forgetDevice() {
  clearTimeout(timer)
  silent = true
  token = null
  for (const k of Object.values(LS)) ls.set(k, null)
  changed()
}

/** safety : copie faite juste avant une restauration (pour pouvoir revenir en arrière). */
export interface Backup { id: string; name: string; date: string; modifiedTime: string; size: number; txs: number | null; safety: boolean }

/** Trop de différence : la sauvegarde existante a nettement plus d'opérations que cet appareil. */
export class ShrinkError extends Error {
  constructor(public local: number, public remote: number) {
    super(`Ton Drive contient déjà une sauvegarde d’aujourd’hui avec ${remote} opérations, cet appareil n’en a que ${local}.`)
  }
}

/* ── Jeton d'accès ─────────────────────────── */
let token: { value: string; exp: number } | null = null
const valid = () => token && token.exp > Date.now() + 60_000

type GisTokenClient = { requestAccessToken: (o?: { prompt?: string }) => void }
type Gis = { accounts: { oauth2: { initTokenClient: (c: object) => GisTokenClient; revoke: (t: string, cb?: () => void) => void } } }
declare global { interface Window { google?: Gis } }

let gisLoad: Promise<void> | null = null
function loadGis() {
  gisLoad ??= new Promise<void>((res, rej) => {
    if (window.google?.accounts) return res()
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => res()
    s.onerror = () => { gisLoad = null; rej(new Error('Impossible de joindre Google. Vérifie ta connexion.')) }
    document.head.appendChild(s)
  })
  return gisLoad
}

/** Appli Android : connexion par le système Google du téléphone (une page web de connexion y est interdite). */
let nativeInit: Promise<void> | null = null
async function connectNative(): Promise<string> {
  const { SocialLogin } = await import('@capgo/capacitor-social-login')
  nativeInit ??= SocialLogin.initialize({ google: { webClientId: GOOGLE_CLIENT_ID } }).catch((e) => { nativeInit = null; throw e })
  await nativeInit
  let res
  try {
    res = await SocialLogin.login({ provider: 'google', options: { scopes: [SCOPE], style: 'bottom', autoSelectEnabled: true } })
  } catch (e) {
    const msg = String((e as Error)?.message ?? e)
    if (/cancel/i.test(msg)) throw new Error('Connexion Google annulée.')
    throw new Error(`Connexion Google impossible (${msg.slice(0, 80)}).`)
  }
  const r = res.result as { accessToken?: { token?: string } | null }
  const t = r.accessToken?.token
  if (!t) throw new Error('Google n’a pas donné l’accès au Drive. Réessaie et accepte l’accès.')
  token = { value: t, exp: Date.now() + 55 * 60_000 }
  ls.set(LS.linked, '1'); changed()
  return t
}

/** Demande un jeton. À appeler depuis un appui (sinon le navigateur bloque la fenêtre Google). */
export async function connect(first = false): Promise<string> {
  if (valid()) return token!.value
  if (isNative()) return connectNative()
  await loadGis()
  return new Promise((res, rej) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: async (r: { access_token?: string; expires_in?: number; error?: string }) => {
        if (!r.access_token) return rej(new Error(r.error === 'access_denied' ? 'Connexion refusée.' : 'Connexion Google impossible.'))
        token = { value: r.access_token, exp: Date.now() + (r.expires_in ?? 3600) * 1000 }
        ls.set(LS.linked, '1'); changed()
        res(token.value)
      },
      error_callback: (e: { type?: string }) =>
        rej(new Error(e.type === 'popup_failed_to_open' ? 'La fenêtre Google a été bloquée : autorise les fenêtres pour ce site.' : 'Connexion Google annulée.')),
    })
    client.requestAccessToken({ prompt: first ? 'consent' : '' })
  })
}

export async function disconnect() {
  if (isNative()) {
    const { SocialLogin } = await import('@capgo/capacitor-social-login')
    await SocialLogin.logout({ provider: 'google' }).catch(() => {})
  } else if (token && window.google) window.google.accounts.oauth2.revoke(token.value)
  token = null
  ls.set(LS.linked, null); ls.set(LS.error, null); changed()
}

async function call(path: string, init: RequestInit = {}, base = API) {
  const t = await connect()
  const r = await fetch(`${base}${path}`, { ...init, headers: { Authorization: `Bearer ${t}`, ...(init.headers ?? {}) } })
  if (r.status === 401) { token = null; throw new Error('Connexion Google expirée : reconnecte-toi.') }
  if (!r.ok) throw new Error(`Google Drive a refusé (${r.status}).`)
  return r
}

/* ── Sauvegardes ───────────────────────────── */
const DAILY = /^zeni-(\d{4}-\d{2}-\d{2})\.json$/
const SAFETY = /^zeni-avant-restauration-(\d{4}-\d{2}-\d{2})/
type RawFile = { id: string; name: string; modifiedTime: string; size?: string; appProperties?: { txs?: string } }

/** Sauvegardes du Drive, les plus récentes d'abord (quotidiennes et copies d'avant restauration). */
export async function listBackups(): Promise<Backup[]> {
  const q = new URLSearchParams({ spaces: 'appDataFolder', fields: 'files(id,name,modifiedTime,size,appProperties)', orderBy: 'modifiedTime desc', pageSize: '200' })
  const { files } = await (await call(`/files?${q}`)).json() as { files: RawFile[] }
  return files.flatMap((f) => {
    const m = DAILY.exec(f.name) ?? SAFETY.exec(f.name)
    if (!m) return []
    const txs = f.appProperties?.txs != null ? Number(f.appProperties.txs) : null
    return [{ id: f.id, name: f.name, modifiedTime: f.modifiedTime, date: m[1], size: Number(f.size ?? 0), txs, safety: SAFETY.test(f.name) }]
  })
}

async function upload(name: string, body: string, txs: number) {
  const meta = { name, parents: ['appDataFolder'], mimeType: 'application/json', appProperties: { txs: String(txs) } }
  const boundary = 'zeni' + Math.random().toString(36).slice(2)
  const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`
  await call('/files?uploadType=multipart', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart }, UPLOAD)
}

let running: Promise<void> | null = null
/** Numéro de la dernière modification : on ne déclare « tout sauvegardé » que si rien n'a bougé pendant l'envoi. */
let generation = 0

/**
 * Envoie la sauvegarde du jour (remplace celle déjà faite aujourd'hui), puis fait le ménage.
 * Garde-fou : refuse (ShrinkError) d'écraser une sauvegarde du jour qui a nettement plus d'opérations,
 * sauf force=true (l'utilisateur a confirmé).
 */
export function backupNow(force = false) {
  running ??= (async () => {
    try {
      const gen = generation
      const data = await exportAll()
      const txs = data.data.txs.length
      const body = JSON.stringify(data)
      const name = `zeni-${todayISO()}.json`
      const list = await listBackups()
      const same = list.find((f) => f.name === name)
      if (same) {
        // fichier d'une ancienne version (sans le nombre d'opérations) : on le lit pour comparer
        const remote = same.txs ?? (force ? null : await call(`/files/${same.id}?alt=media`).then((r) => r.json()).then(backupSummary).then((x) => x.txs).catch(() => null))
        if (!force && remote != null && remote >= 10 && txs < remote * 0.8) throw new ShrinkError(txs, remote)
        const q = `uploadType=multipart`
        const boundary = 'zeni' + Math.random().toString(36).slice(2)
        const meta = { appProperties: { txs: String(txs) } }
        const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`
        await call(`/files/${same.id}?${q}`, { method: 'PATCH', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart }, UPLOAD)
      } else {
        await upload(name, body, txs)
        const daily = list.filter((f) => !f.safety)
        for (const old of daily.slice(KEEP - 1)) await call(`/files/${old.id}`, { method: 'DELETE' }).catch(() => {})
      }
      ls.set(LS.last, String(Date.now())); ls.set(LS.error, null)
      if (!localStorage.getItem(SCRUBBED)) scrubOldBackups().catch(() => {})
      if (generation === gen) ls.set(LS.dirty, null)
      else schedule() // modifié pendant l'envoi : on renverra
      changed()
    } catch (e) {
      // le garde-fou attend ta confirmation : on le montre (accueil, Réglages) au lieu de rester silencieux
      ls.set(LS.error, e instanceof ShrinkError ? 'Sauvegarde en attente : le Drive a plus d’opérations que cet appareil. Touche « Sauvegarder maintenant » pour choisir.'
        : e instanceof Error ? e.message : 'Échec de la sauvegarde.')
      changed()
      throw e
    } finally { running = null }
  })()
  return running
}

/**
 * Une fois : les sauvegardes Drive faites par les anciennes versions contenaient l'IBAN dans les
 * identifiants d'import. On les réécrit sans (le contenu reste identique par ailleurs).
 */
const SCRUBBED = 'zeni.drive.ibanScrubbed'
async function scrubOldBackups() {
  for (const b of await listBackups()) {
    const text = await (await call(`/files/${b.id}?alt=media`)).text()
    const clean = stripIbans(text)
    if (clean !== text) await call(`/files/${b.id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: clean }, UPLOAD)
  }
  localStorage.setItem(SCRUBBED, '1')
}

/** Sauvegarde : si le Drive a nettement plus d'opérations que cet appareil, on demande avant d'écraser. */
export async function backupWithCheck() {
  try {
    await backupNow()
  } catch (e) {
    if (!(e instanceof ShrinkError)) throw e
    if (!confirm(`${e.message}\n\nÉcraser quand même la sauvegarde du jour avec celle de cet appareil ?`)) return
    await backupNow(true)
  }
  toast('Sauvegardé dans ton Drive.')
}

/** Première connexion sur cet appareil : y a-t-il déjà des sauvegardes (d'un autre appareil) ? */
export async function firstConnect(): Promise<Backup[]> {
  await connect(true)
  const list = await listBackups()
  // seules les sauvegardes quotidiennes comptent (les copies « avant restauration » ne disent pas qu'un autre appareil existe)
  const daily = list.filter((b) => !b.safety)
  if (!daily.length) { await backupNow(); return [] }
  // même appareil qui se reconnecte, avec autant ou plus d'opérations : rien à proposer
  const local = (await exportAll()).data.txs.length
  if (local > 0 && daily[0].txs != null && local >= daily[0].txs) { await backupWithCheck().catch(() => {}); return [] }
  return list
}

/**
 * Restaure une sauvegarde. Avant d'écraser, on envoie l'état actuel de l'appareil dans une copie
 * « avant restauration » (gardée à part, jamais purgée avec les quotidiennes) : on peut revenir en arrière.
 */
export async function restore(b: Backup) {
  clearTimeout(timer)
  await running?.catch(() => {}) // une sauvegarde en cours ne doit pas finir après la restauration
  let json: unknown
  try {
    json = await (await call(`/files/${b.id}?alt=media`)).json()
  } catch (e) {
    if (ls.get(LS.dirty) === '1') schedule()
    throw e
  }
  const current = await exportAll()
  if (current.data.txs.length > 0) try {
    const stamp = new Date().toISOString().slice(0, 16).replace(':', 'h')
    await upload(`zeni-avant-restauration-${stamp}.json`, JSON.stringify(current), current.data.txs.length)
    // on garde les 5 dernières copies de sécurité
    const safety = (await listBackups()).filter((f) => f.safety)
    for (const old of safety.slice(5)) await call(`/files/${old.id}`, { method: 'DELETE' }).catch(() => {})
  } catch (e) {
    // sans copie de sécurité, on ne restaure pas
    if (ls.get(LS.dirty) === '1') schedule()
    throw e
  }
  silent = true
  try {
    await importAll(json)
  } catch (e) {
    if (ls.get(LS.dirty) === '1') schedule() // rien n'a changé : la sauvegarde auto reprend
    throw e
  } finally { silent = false }
  // l'appareil a maintenant exactement le contenu de la sauvegarde : rien à renvoyer
  generation++
  ls.set(LS.dirty, null); changed()
}

/* ── Sauvegarde automatique ────────────────── */
let silent = false
let timer: ReturnType<typeof setTimeout> | undefined
function schedule() {
  clearTimeout(timer)
  timer = setTimeout(() => { if (valid() && ls.get(LS.dirty) === '1') backupNow().catch(() => {}) }, 60_000)
}

/**
 * Après chaque modification : sauvegarde 1 min plus tard si Google est connecté (jeton encore valide),
 * sinon on note qu'une sauvegarde est à faire (proposée sur l'accueil). Et une dernière en quittant l'appli.
 */
export function startAutoBackup() {
  const onChange = () => {
    if (silent) return
    generation++
    if (ls.get(LS.dirty) !== '1') { ls.set(LS.dirty, '1'); changed() }
    schedule()
  }
  // Dexie prévient à chaque écriture (toutes tables)
  Dexie.on('storagemutated', onChange)
  const onHide = () => {
    if (document.visibilityState === 'hidden' && valid() && ls.get(LS.dirty) === '1') backupNow().catch(() => {})
  }
  document.addEventListener('visibilitychange', onHide)
  return () => { Dexie.on('storagemutated').unsubscribe(onChange); document.removeEventListener('visibilitychange', onHide); clearTimeout(timer) }
}

export const isConnectedNow = () => !!valid()

/** État Drive pour l'interface, mis à jour en direct. */
let snap = getDriveState()
const sub = (f: () => void) => onDriveState(() => { snap = getDriveState(); f() })
export const useDriveState = () => useSyncExternalStore(sub, () => snap)

/** « il y a 3 h », « hier », « il y a 4 j ». */
export function ago(ts: number | null) {
  if (!ts) return 'jamais'
  const m = Math.round((Date.now() - ts) / 60000)
  if (m < 1) return 'à l’instant'
  if (m < 60) return `il y a ${m} min`
  const h = Math.round(m / 60)
  if (h < 24) return `il y a ${h} h`
  const d = Math.round(h / 24)
  return d === 1 ? 'hier' : `il y a ${d} j`
}
