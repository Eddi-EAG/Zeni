import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { Capacitor } from '@capacitor/core'

/**
 * Skins : l'apparence complète de l'appli (couleurs, polices, fond, animations, page d'accueil).
 * Le choix est gardé sur le téléphone (localStorage, lu avant le premier affichage : pas de flash).
 *
 * Mode soir : Lavande est la seule skin claire. Aux heures choisies, elle passe toute seule en sombre
 * (Lavande sombre, ou une autre skin sombre au choix), puis revient le matin.
 */
export type SkinId = 'neon' | 'givre' | 'lavande' | 'mosaique'

export interface SkinInfo {
  id: SkinId
  name: string
  tag: string
  blurb: string
  /** couleur de la barre du navigateur / de l'appli installée */
  theme: string
}

export const SKINS: SkinInfo[] = [
  { id: 'neon', name: 'Néon', tag: 'Classique', blurb: 'Salle des marchés : courbe du mois, bandeau défilant, chiffres qui grésillent.', theme: '#0d0a1c' },
  { id: 'givre', name: 'Givré sombre', tag: 'Verre', blurb: 'Cartes en verre dépoli sur la nuit, taches de couleur qui dérivent, anneau du jour.', theme: '#0e0f1a' },
  { id: 'lavande', name: 'Lavande', tag: 'Clair', blurb: 'Clair et doux : chiffre en dégradé, barres des 7 derniers jours.', theme: '#efeaff' },
  { id: 'mosaique', name: 'Mosaïque', tag: 'Pixel', blurb: 'Grille en pointillés et pixels violets : chaque jour du mois est une colonne.', theme: '#09080f' },
]
/** Couleur de barre de Lavande sombre. */
const LAVANDE_DARK_THEME = '#15121f'

/** Ce qui remplace Lavande le soir : 'lavande' = Lavande en version sombre. */
export type NightAs = SkinId
export interface NightPrefs {
  on: boolean
  /** minutes depuis minuit */
  from: number
  to: number
  as: NightAs
}
export const NIGHT_DEFAULT: NightPrefs = { on: true, from: 20 * 60, to: 7 * 60, as: 'lavande' }

const KEY = 'zeni.skin'
const NKEY = 'zeni.night'
const subs = new Set<() => void>()

function read(): SkinId {
  try {
    const v = localStorage.getItem(KEY) as SkinId | null
    if (v && SKINS.some((s) => s.id === v)) return v
  } catch { /* stockage indisponible */ }
  return 'neon'
}
function readNight(): NightPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(NKEY) ?? 'null') as Partial<NightPrefs> | null
    if (v) return { ...NIGHT_DEFAULT, ...v }
  } catch { /* rien */ }
  return NIGHT_DEFAULT
}

/** Vrai si l'heure tombe dans la plage du soir (qui peut passer minuit : 20 h → 7 h). */
export function inNight(p: NightPrefs, d = new Date()) {
  if (p.from === p.to) return false
  const m = d.getHours() * 60 + d.getMinutes()
  return p.from > p.to ? m >= p.from || m < p.to : m >= p.from && m < p.to
}

/** Skin réellement affichée : celle choisie, ou sa remplaçante du soir. */
function resolve(chosen: SkinId, night: NightPrefs, d = new Date()): { skin: SkinId; dark: boolean } {
  if (chosen !== 'lavande' || !night.on || !inNight(night, d)) return { skin: chosen, dark: false }
  return night.as === 'lavande' ? { skin: 'lavande', dark: true } : { skin: night.as, dark: false }
}

let chosen: SkinId = read()
let night: NightPrefs = readNight()
let shown = resolve(chosen, night)

function apply({ skin: id, dark }: { skin: SkinId; dark: boolean }) {
  const root = document.documentElement
  root.dataset.skin = id
  if (dark) root.dataset.dark = ''
  else delete root.dataset.dark
  // « calme » = toutes les skins sans néon : on y retire lueurs et halos
  if (id === 'neon') delete root.dataset.calm
  else root.dataset.calm = ''
  const theme = dark ? LAVANDE_DARK_THEME : SKINS.find((s) => s.id === id)!.theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme)
  // appli Android : l'appli passe sous la barre d'état, on règle la couleur de l'heure et de la batterie
  if (Capacitor.isNativePlatform()) {
    import('@capacitor/status-bar')
      .then(async ({ StatusBar, Style }) => {
        // fond de la barre (anciens Android, avant l'affichage bord à bord) puis couleur des icônes
        await StatusBar.setBackgroundColor({ color: theme }).catch(() => {})
        await StatusBar.setStyle({ style: id === 'lavande' && !dark ? Style.Light : Style.Dark })
      })
      .catch(() => { /* rien : barre d'état laissée telle quelle */ })
  }
}
apply(shown)

/** Applique un changement, avec un fondu quand le navigateur sait le faire. */
function update(change: () => void) {
  const next = () => {
    change()
    const s = resolve(chosen, night)
    const same = s.skin === shown.skin && s.dark === shown.dark
    shown = s
    if (!same) apply(s)
    flushSync(() => subs.forEach((f) => f()))
  }
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { skipTransition(): void } }
  if (doc.startViewTransition && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const t = doc.startViewTransition(next)
    // pendant le fondu l'écran ne répond pas : s'il traîne (appli en arrière-plan…), on le termine
    setTimeout(() => t.skipTransition(), 1200)
  } else next()
}

/** Vérifie l'heure : passe en mode soir (ou en sort) si besoin. */
function tick() {
  const s = resolve(chosen, night)
  if (s.skin !== shown.skin || s.dark !== shown.dark) update(() => {})
}
setInterval(tick, 60_000)
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick() })

export function getSkin() { return shown.skin }

/** Change de skin (choix de l'utilisateur). */
export function setSkin(id: SkinId) {
  if (id === chosen) return
  update(() => {
    chosen = id
    try { localStorage.setItem(KEY, id) } catch { /* rien */ }
  })
}

export function setNight(p: NightPrefs) {
  update(() => {
    night = p
    try { localStorage.setItem(NKEY, JSON.stringify(p)) } catch { /* rien */ }
  })
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
/** Skin affichée en ce moment (celle du soir si le mode soir est actif). */
export function useSkin(): SkinId { return useSyncExternalStore(subscribe, () => shown.skin) }
/** Lavande en version sombre ? */
export function useDark(): boolean { return useSyncExternalStore(subscribe, () => shown.dark) }
/** Skin choisie par l'utilisateur (celle de la journée). */
export function useChosenSkin(): SkinId { return useSyncExternalStore(subscribe, () => chosen) }
export function useNight(): NightPrefs { return useSyncExternalStore(subscribe, () => night) }
