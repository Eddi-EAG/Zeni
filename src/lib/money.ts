/** Tous les montants sont en centimes (entiers). */
const fmt = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })
const fmt0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })

export const eur = (cents: number) => fmt.format(cents / 100)
/** « 1 opération », « 3 opérations » */
export const plural = (n: number, word: string) => `${n} ${word}${Math.abs(n) > 1 ? 's' : ''}`
export const eur0 = (cents: number) => fmt0.format(Math.floor(cents / 100) || 0) // vers le bas : jamais un reste plus grand que la réalité, ni « -0 € »

export function parseAmount(s: string): number {
  let t = s.replace(/[\s\u202f\u00a0€]/g, '')
  // « 1.234,56 » (milliers à la française) : les points sont des séparateurs de milliers
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  const n = Number(t)
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}

export const toInput = (cents: number) => (cents ? (cents / 100).toFixed(2).replace('.', ',').replace(/,00$/, '') : '')

/** Sépare un montant en partie entière et décimale pour l'affichage en grand. */
export function splitEur(cents: number) {
  const neg = cents < 0
  const abs = Math.abs(cents)
  const int = new Intl.NumberFormat('fr-FR').format(Math.floor(abs / 100))
  const dec = String(abs % 100).padStart(2, '0')
  return { sign: neg ? '−' : '', int, dec }
}
