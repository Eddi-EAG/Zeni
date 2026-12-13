/**
 * Appli Android : prévient quand une nouvelle version de l'APK est publiée sur GitHub.
 * Le numéro de build (versionCode) = numéro de compilation GitHub = fin du tag « v1.0.N ».
 */
import { useEffect, useState } from 'react'
import { isNative } from './native'

export const APK_URL = 'https://github.com/Eddi-EAG/Zeni/releases/latest/download/Zeni.apk'
const LATEST = 'https://api.github.com/repos/Eddi-EAG/Zeni/releases/latest'
const CACHE = 'zeni.update' // { at, latest } — on ne demande à GitHub qu'une fois toutes les 3 h
const EVERY = 3 * 3600_000

export interface UpdateInfo { current: string; latest: string }

/** Compare « v1.0.12 » au build installé. Exporté pour les tests. */
export function newer(tag: string, build: number) {
  const n = Number(/(\d+)$/.exec(tag)?.[1])
  return Number.isFinite(n) && n > build
}

async function latestTag(): Promise<string | null> {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE) ?? 'null') as { at: number; latest: string } | null
    if (c && Date.now() - c.at < EVERY) return c.latest
  } catch { /* cache abîmé : on redemande */ }
  const r = await fetch(LATEST, { headers: { Accept: 'application/vnd.github+json' } })
  if (!r.ok) return null
  const { tag_name } = await r.json() as { tag_name?: string }
  if (!tag_name) return null
  localStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), latest: tag_name }))
  return tag_name
}

export async function checkUpdate(): Promise<UpdateInfo | null> {
  if (!isNative()) return null // la version web se met à jour toute seule
  const { App } = await import('@capacitor/app')
  const info = await App.getInfo()
  const tag = await latestTag()
  return tag && newer(tag, Number(info.build)) ? { current: info.version, latest: tag.replace(/^v/, '') } : null
}

/** Ouvre le téléchargement dans Chrome (le lien sort de l'appli, Android prend le relais). */
export function downloadUpdate() {
  localStorage.removeItem(CACHE)
  window.location.href = APK_URL
}

/** Vérifie au lancement et à chaque retour dans l'appli. */
export function useUpdate() {
  const [u, setU] = useState<UpdateInfo | null>(null)
  useEffect(() => {
    if (!isNative()) return
    const run = () => checkUpdate().then(setU, () => {})
    run()
    const onVis = () => { if (document.visibilityState === 'visible') run() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])
  return u
}
