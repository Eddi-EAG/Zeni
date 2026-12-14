/**
 * Valeur actuelle des placements qui bougent (bitcoin, PEA).
 * Le budget ne s'en sert jamais : seul ce que tu as versé compte. C'est une information en plus.
 */
import { useEffect, useState } from 'react'
import type { Pot, Tx } from '../db'

const CACHE = 'zeni.btcEur'
const FRESH = 10 * 60 * 1000 // 10 min

interface Cached { eur: number; at: number }
const read = (): Cached | null => { try { return JSON.parse(localStorage.getItem(CACHE) ?? 'null') } catch { return null } }

/** Prix d'1 BTC en euros (CoinGecko, sinon Coinbase), gardé 10 min. null si hors ligne et rien en mémoire. */
export async function btcPrice(): Promise<Cached | null> {
  const c = read()
  if (c && Date.now() - c.at < FRESH) return c
  const sources: (() => Promise<number>)[] = [
    async () => (await (await fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=eur')).json()).bitcoin.eur,
    async () => Number((await (await fetch('https://api.coinbase.com/v2/prices/BTC-EUR/spot')).json()).data.amount),
  ]
  for (const get of sources) {
    try {
      const eur = await get()
      if (Number.isFinite(eur) && eur > 0) {
        const v = { eur, at: Date.now() }
        localStorage.setItem(CACHE, JSON.stringify(v))
        return v
      }
    } catch { /* source suivante */ }
  }
  return c // dernier prix connu, même ancien
}

/** Prix du bitcoin, rafraîchi toutes les 10 min tant que l'écran est ouvert. */
export function useBtcPrice(enabled: boolean) {
  const [p, setP] = useState<Cached | null>(() => read())
  useEffect(() => {
    if (!enabled) return
    let live = true
    const load = () => btcPrice().then((v) => { if (live) setP(v) })
    load()
    const t = setInterval(load, FRESH)
    const vis = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', vis)
    return () => { live = false; clearInterval(t); document.removeEventListener('visibilitychange', vis) }
  }, [enabled])
  return p
}

/** Quantité de BTC détenue : base du pot + achats/ventes notés sur les versements. */
export const btcUnits = (pot: Pot, saves: Tx[]) =>
  (pot.units ?? 0) + saves.filter((t) => t.potId === pot.id).reduce((s, t) => s + (t.units ?? 0), 0)

/** Lit une quantité de BTC tapée « 0,0123 » (8 décimales max). */
export function parseUnits(s: string) {
  const n = Number(s.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1e8) / 1e8 : 0
}
export const fmtUnits = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 8 })

/** Valeur saisie à la main trop vieille (plus de 35 jours) ? */
export const staleValue = (pot: Pot, today: string) =>
  pot.asset === 'manual' && (!pot.valuedAt || (Date.parse(today) - Date.parse(pot.valuedAt)) / 86400000 > 35)
