/** Tous les montants sont en centimes (entiers). */
const fmt = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })
const fmt0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })

export const eur = (cents: number) => fmt.format(cents / 100)
export const eur0 = (cents: number) => fmt0.format(Math.round(cents / 100))

export function parseAmount(s: string): number {
  const n = Number(s.replace(/\s/g, '').replace(',', '.'))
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
