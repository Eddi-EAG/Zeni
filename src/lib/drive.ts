/**
 * Sauvegarde dans TON Google Drive, dans le dossier caché réservé à l'appli (appDataFolder) :
 * invisible dans Drive, aucune autre appli n'y a accès, et Zeni ne voit rien d'autre de ton Drive.
 *
 * Une sauvegarde par jour (zeni-AAAA-MM-JJ.json, remplacée dans la journée), on garde les 30 dernières.
 * Connexion : Google Identity Services (navigateur). Le jeton dure ~1 h et reste en mémoire seulement.
 */
import Dexie from 'dexie'
import { useSyncExternalStore } from 'react'
import { exportAll, importAll } from '../db'
import { todayISO } from './dates'
import { isNative } from './native'

export const GOOGLE_CLIENT_ID = '508549834636-si129oqkg734uvvp9akglfd9m8e7b993.apps.googleusercontent.com'
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const KEEP = 30

export interface DriveState { linked: boolean; lastBackup: number | null; dirty: boolean }
/** État propre à CET appareil (pas dans la base, donc pas dans les sauvegardes ni dans la détection de changements). */
const LS = { linked: 'zeni.drive.linked', last: 'zeni.drive.last', dirty: 'zeni.drive.dirty' }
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
})

export interface Backup { id: string; name: string; date: string; modifiedTime: string; size: number }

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
  ls.set(LS.linked, null); changed()
}

async function call(path: string, init: RequestInit = {}, base = API) {
  const t = await connect()
  const r = await fetch(`${base}${path}`, { ...init, headers: { Authorization: `Bearer ${t}`, ...(init.headers ?? {}) } })
  if (r.status === 401) { token = null; throw new Error('Connexion Google expirée : reconnecte-toi.') }
  if (!r.ok) throw new Error(`Google Drive a refusé (${r.status}).`)
  return r
}

/* ── Sauvegardes ───────────────────────────── */
export async function listBackups(): Promise<Backup[]> {
  const q = new URLSearchParams({ spaces: 'appDataFolder', fields: 'files(id,name,modifiedTime,size)', orderBy: 'name desc', pageSize: '100' })
  const { files } = await (await call(`/files?${q}`)).json() as { files: { id: string; name: string; modifiedTime: string; size?: string }[] }
  return files
    .filter((f) => /^zeni-\d{4}-\d{2}-\d{2}\.json$/.test(f.name))
    .map((f) => ({ ...f, date: f.name.slice(5, 15), size: Number(f.size ?? 0) }))
}

let running: Promise<void> | null = null
/** Envoie la sauvegarde du jour (remplace celle déjà faite aujourd'hui), puis fait le ménage. */
export function backupNow() {
  running ??= (async () => {
    try {
      const body = JSON.stringify(await exportAll())
      const name = `zeni-${todayISO()}.json`
      const list = await listBackups()
      const same = list.find((f) => f.name === name)
      if (same) {
        await call(`/files/${same.id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body }, UPLOAD)
      } else {
        const meta = { name, parents: ['appDataFolder'], mimeType: 'application/json' }
        const boundary = 'zeni' + Math.random().toString(36).slice(2)
        const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`
        await call('/files?uploadType=multipart', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart }, UPLOAD)
        for (const old of list.slice(KEEP - 1)) await call(`/files/${old.id}`, { method: 'DELETE' }).catch(() => {})
      }
      ls.set(LS.last, String(Date.now())); ls.set(LS.dirty, null); changed()
    } finally { running = null }
  })()
  return running
}

export async function restore(b: Backup) {
  const json = await (await call(`/files/${b.id}?alt=media`)).json()
  silent = true
  try {
    await importAll(json)
  } finally { silent = false }
  ls.set(LS.dirty, null); changed()
}

/* ── Sauvegarde automatique ────────────────── */
let silent = false
let timer: ReturnType<typeof setTimeout> | undefined

/**
 * Après chaque modification : sauvegarde 1 min plus tard si Google est connecté (jeton encore valide),
 * sinon on note qu'une sauvegarde est à faire (proposée sur l'accueil). Et une dernière en quittant l'appli.
 */
export function startAutoBackup() {
  const onChange = () => {
    if (silent) return
    if (ls.get(LS.dirty) !== '1') { ls.set(LS.dirty, '1'); changed() }
    clearTimeout(timer)
    timer = setTimeout(() => { if (valid()) backupNow().catch(() => {}) }, 60_000)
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
