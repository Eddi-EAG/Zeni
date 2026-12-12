/**
 * Lecture d'un relevé de compte Trade Republic (PDF), à partir des morceaux de texte positionnés
 * que donne pdf.js. Fonction pure : testable sans PDF.
 *
 * Le relevé contient une ligne par opération avec le solde après l'opération : chaque montant est
 * vérifié par différence de solde, ce qui donne aussi le sens (entrée ou sortie) sans ambiguïté.
 */
export interface PdfItem { x: number; y: number; str: string }
export type PdfPage = PdfItem[]

export interface StatementRow {
  date: string // AAAA-MM-JJ
  type: string // « Avoir », « Virement », « Prelevement bancaire »…
  desc: string
  /** Centimes, signé : négatif = sortie d'argent. */
  amount: number
  /** Solde après l'opération, centimes. */
  balance: number
  /** false si le montant lu ne colle pas avec la différence de solde. */
  checked: boolean
}

export interface Statement {
  bank: 'traderepublic'
  owner: string
  iban?: string
  from?: string
  to?: string
  opening: number
  closing: number
  rows: StatementRow[]
  /** Solde d'ouverture + opérations = solde de clôture. */
  balanced: boolean
}

const MONTHS: Record<string, string> = {
  janv: '01', jan: '01', févr: '02', fevr: '02', fév: '02', fev: '02', mars: '03', mar: '03', avr: '04', mai: '05', juin: '06',
  juil: '07', août: '08', aout: '08', sept: '09', sep: '09', oct: '10', nov: '11', déc: '12', dec: '12',
}

const MONEY = /(-?\d[\d\s  .]*,\d{2})\s*€/g

export function parseMoney(s: string): number {
  const n = Number(s.replace(/[\s  .€]/g, '').replace(',', '.'))
  return Math.round(n * 100)
}

export function parseFrDate(s: string): string | undefined {
  const m = s.trim().toLowerCase().match(/^(\d{1,2})\s+([a-zéû]+)\.?\s+(\d{4})/)
  if (!m) return undefined
  const mm = MONTHS[m[2]] ?? MONTHS[m[2].slice(0, 4)] ?? MONTHS[m[2].slice(0, 3)]
  return mm ? `${m[3]}-${mm}-${m[1].padStart(2, '0')}` : undefined
}

const near = (a: number, b: number, tol = 2.5) => Math.abs(a - b) <= tol
const find = (page: PdfPage, text: string) => page.find((i) => i.str.trim() === text)

export function isTradeRepublic(pages: PdfPage[]) {
  return pages.some((p) => p.some((i) => /TRADE REPUBLIC/i.test(i.str)))
}

/**
 * Le PDF peut contenir plusieurs relevés à la suite (PEA puis compte courant).
 * On ne garde que le compte courant : les mouvements du PEA sont internes.
 */
export function parseTradeRepublic(pages: PdfPage[]): Statement {
  let mode: 'courant' | 'autre' = 'autre'
  let owner = ''
  let iban: string | undefined
  let period: string[] = []
  let opening = 0
  let closing = 0
  let prev: number | null = null
  const rows: StatementRow[] = []

  for (const page of pages) {
    // nouveau relevé : la synthèse dit de quel produit il s'agit
    const product = page.find((i) => /^Compte (courant|PEA|titres)/i.test(i.str.trim()))
    if (product) {
      mode = /courant/i.test(product.str) ? 'courant' : 'autre'
      if (mode === 'courant') {
        const line = page.filter((i) => near(i.y, product.y) && i !== product).sort((a, b) => a.x - b.x)
        const nums = line.filter((i) => /€/.test(i.str)).map((i) => parseMoney(i.str))
        if (nums.length >= 2) { opening = nums[0]; closing = nums[nums.length - 1] }
        prev = opening
        const ib = page.find((i) => /^FR\d{2}[\dA-Z]{10,}$/.test(i.str.replace(/\s/g, '')) )
        iban = ib?.str.replace(/\s/g, '')
        const dateLbl = page.find((i) => i.str.trim() === 'DATE' && i.y > 600)
        const range = dateLbl && page.find((i) => near(i.y, dateLbl.y, 3) && /\d{4}\s*-\s*\d/.test(i.str))
        if (range) period = range.str.split(/\s+-\s+/).map((s) => parseFrDate(s) ?? '')
        // le titulaire : premier bloc en haut à gauche, en majuscules
        const who = page.filter((i) => i.x < 120 && i.y > 650 && i.y < 720 && /^[A-ZÀ-Ü' -]{4,}$/.test(i.str.trim())).sort((a, b) => b.y - a.y)[0]
        if (who) owner = who.str.trim()
      }
    }
    if (mode !== 'courant') continue

    // en-tête du tableau des transactions
    const hDate = page.filter((i) => i.str.trim() === 'DATE').find((d) => page.some((i) => i.str.trim() === 'TYPE' && near(i.y, d.y)))
    if (!hDate) continue
    const hType = page.find((i) => i.str.trim() === 'TYPE' && near(i.y, hDate.y))!
    const hDesc = find(page, 'DESCRIPTION') ?? hType
    const hIn = page.find((i) => /^ENTRÉE/i.test(i.str.trim()) && near(i.y, hDate.y, 6))
    const hOut = page.find((i) => /^SORTIE/i.test(i.str.trim()) && near(i.y, hDate.y, 6))
    const amountX = Math.min(hIn?.x ?? 9999, hOut?.x ?? 9999) - 12

    // fin du tableau : premier titre de section sous l'en-tête, sinon le pied de page
    const stops = page.filter((i) => i.y < hDate.y && /^(APERÇU|REMARQUES|SYNTHÈSE)/.test(i.str.trim())).map((i) => i.y)
    const bottom = stops.length ? Math.max(...stops) : 100

    const zone = page.filter((i) => i.y < hDate.y - 4 && i.y > bottom + 2 && i.str.trim())
    const anchors = zone
      .filter((i) => i.x < hType.x - 1 && /^\d{1,2}(\s|$)/.test(i.str.trim()))
      .sort((a, b) => b.y - a.y)

    anchors.forEach((a, k) => {
      const top = a.y + 3
      const low = k + 1 < anchors.length ? anchors[k + 1].y + 3 : bottom + 2
      const cell = zone.filter((i) => i.y <= top && i.y > low).sort((p, q) => q.y - p.y || p.x - q.x)
      const dateTxt = cell.filter((i) => i.x < hType.x - 1).map((i) => i.str.trim()).join(' ')
      const typeTxt = cell.filter((i) => i.x >= hType.x - 1 && i.x < hDesc.x - 1).map((i) => i.str.trim()).join(' ')
      const descItems = cell.filter((i) => i.x >= hDesc.x - 1 && i.x < amountX)
      const amountItems = cell.filter((i) => i.x >= amountX)

      // montants : ceux des colonnes de droite, plus un éventuel montant collé à la fin de la description
      const moneys: { v: number; x: number }[] = []
      for (const it of amountItems) for (const m of it.str.matchAll(MONEY)) moneys.push({ v: parseMoney(m[1]), x: it.x })
      let desc = descItems.map((i) => i.str.trim()).join(' ')
      if (moneys.length < 2) {
        const tail = desc.match(/\s(-?\d[\d\s]*,\d{2})\s*€\s*$/)
        if (tail) { moneys.unshift({ v: parseMoney(tail[1]), x: amountX }); desc = desc.slice(0, tail.index).trim() }
      }
      const date = parseFrDate(dateTxt)
      if (!date || moneys.length < 2) return

      const balance = moneys[moneys.length - 1].v
      const raw = moneys[moneys.length - 2]
      const isIn = hIn && hOut ? Math.abs(raw.x - hIn.x) < Math.abs(raw.x - hOut.x) : false
      let amount = isIn ? Math.abs(raw.v) : -Math.abs(raw.v)
      let checked = true
      if (prev != null) {
        const diff = balance - prev
        if (Math.abs(diff) === Math.abs(raw.v)) amount = diff
        else checked = false
      }
      prev = balance
      rows.push({ date, type: typeTxt, desc: desc.replace(/\s+/g, ' '), amount, balance, checked })
    })
  }

  const total = rows.reduce((s, r) => s + r.amount, 0)
  return {
    bank: 'traderepublic', owner, iban, from: period[0] || undefined, to: period[1] || undefined,
    opening, closing, rows, balanced: rows.length > 0 && opening + total === closing,
  }
}
