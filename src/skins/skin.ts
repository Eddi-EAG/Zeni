import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { Capacitor } from '@capacitor/core'

/**
 * Skins : l'apparence complète de l'appli (couleurs, polices, fond, animations, page d'accueil).
 * Le choix est gardé sur le téléphone (localStorage, lu avant le premier affichage : pas de flash).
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

const KEY = 'zeni.skin'
const subs = new Set<() => void>()

function read(): SkinId {
  try {
    const v = localStorage.getItem(KEY) as SkinId | null
    if (v && SKINS.some((s) => s.id === v)) return v
  } catch { /* stockage indisponible */ }
  return 'neon'
}

let current: SkinId = read()

function apply(id: SkinId) {
  document.documentElement.dataset.skin = id
  // « calme » = toutes les skins sans néon : on y retire lueurs et halos
  if (id === 'neon') delete document.documentElement.dataset.calm
  else document.documentElement.dataset.calm = ''
  const info = SKINS.find((s) => s.id === id)!
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', info.theme)
  // appli Android : l'appli passe sous la barre d'état, on règle la couleur de l'heure et de la batterie
  if (Capacitor.isNativePlatform()) {
    import('@capacitor/status-bar')
      .then(async ({ StatusBar, Style }) => {
        // fond de la barre (anciens Android, avant l'affichage bord à bord) puis couleur des icônes
        await StatusBar.setBackgroundColor({ color: info.theme }).catch(() => {})
        await StatusBar.setStyle({ style: id === 'lavande' ? Style.Light : Style.Dark })
      })
      .catch(() => { /* rien : barre d'état laissée telle quelle */ })
  }
}
apply(current)

export function getSkin() { return current }

/** Change de skin, avec un fondu entre les deux quand le navigateur sait le faire. */
export function setSkin(id: SkinId) {
  if (id === current) return
  const swap = () => {
    current = id
    try { localStorage.setItem(KEY, id) } catch { /* rien */ }
    apply(id)
    flushSync(() => subs.forEach((f) => f()))
  }
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { skipTransition(): void } }
  if (doc.startViewTransition && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const t = doc.startViewTransition(swap)
    // pendant le fondu l'écran ne répond pas : s'il traîne (appli en arrière-plan…), on le termine
    setTimeout(() => t.skipTransition(), 1200)
  } else swap()
}

export function useSkin(): SkinId {
  return useSyncExternalStore(
    (f) => { subs.add(f); return () => { subs.delete(f) } },
    () => current,
  )
}
