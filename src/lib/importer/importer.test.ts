import { describe, expect, it } from 'vitest'
import { parseFrDate, parseMoney, parseTradeRepublic, type PdfItem } from './tradeRepublic'
import { bankFromIban, classify, cleanLabel, importKeyOf, merchantKey, ruleKey } from './classify'

/** Faux relevé (données inventées) qui reprend la mise en page Trade Republic. */
function row(y: number, day: string, type: string, desc: string, amount: string, isIn: boolean, balance: string): PdfItem[] {
  return [
    { x: 74, y: y + 8, str: day }, { x: 74, y, str: 'nov.' }, { x: 74, y: y - 8, str: '2026' },
    { x: 100, y, str: type }, { x: 145, y, str: desc },
    { x: isIn ? 415 : 450, y, str: amount }, { x: 490, y, str: balance },
  ]
}
const header = (y: number): PdfItem[] => [
  { x: 74, y, str: 'DATE' }, { x: 100, y, str: 'TYPE' }, { x: 145, y, str: 'DESCRIPTION' },
  { x: 415, y: y + 3, str: 'ENTRÉE' }, { x: 450, y: y + 3, str: 'SORTIE' }, { x: 502, y, str: 'SOLDE' },
]
const pea: PdfItem[] = [
  { x: 74, y: 732, str: 'TRADE REPUBLIC BANK GMBH, BRANCH FRANCE' },
  { x: 74, y: 580, str: 'Compte PEA' }, { x: 145, y: 580, str: '0,00 €' }, { x: 500, y: 580, str: '0,00 €' },
  ...header(492),
  ...row(465, '02', 'Virement', 'Versement PEA', '30,00 €', true, '30,00 €'),
]
const page1: PdfItem[] = [
  { x: 75, y: 697, str: 'JEAN TEST DUPONT' },
  { x: 387, y: 697, str: 'DATE' }, { x: 427, y: 697, str: '01 nov. 2026 - 30 nov. 2026' },
  { x: 404, y: 688, str: 'FR7631233123450000000000001' },
  { x: 74, y: 580, str: 'Compte courant' }, { x: 161, y: 580, str: '100,00 €' }, { x: 271, y: 580, str: '1 250,00 €' }, { x: 491, y: 580, str: '1 185,40 €' },
  ...header(492),
  ...row(465, '01', 'Virement', 'Incoming transfer from Jean Dupont (FR7628233000010000000000001)', '1 200,00 €', true, '1 300,00 €'),
  ...row(426, '03', 'Avoir', 'LECLERC DRIVE', '42,10 €', false, '1 257,90 €'),
  ...row(387, '04', 'Avoir', 'RAILWAY, 5,00 $, exchange rate: 0,894, ECB rate: 0,89, markup:', '4,47 €', false, '1 253,43 €'),
  { x: 74, y: 200, str: 'APERÇU DU SOLDE' }, { x: 74, y: 180, str: '12 nov. 2026' }, // ne doit pas être lu
]
const page2: PdfItem[] = [
  ...header(492),
  ...row(465, '14', 'Avoir', 'WWW.PLANITY.COM', '6,60 €', true, '1 260,03 €'),
  ...row(426, '20', 'Avoir', 'BITSTACK* BITSTACK FC', '24,63 €', false, '1 235,40 €'),
  ...row(387, '27', 'Virement', 'Incoming transfer from MLE MARTIN ALICE (FR7613506100000000000000001)', '50,00 €', true, '1 285,40 €'),
  ...row(348, '28', 'Prelevement bancaire', 'Sepa Direct Debit transfer to DIRECTION GENERALE DES FINANCES PUBLIQUES', '100,00 €', false, '1 185,40 €'),
]

describe('lecture du relevé Trade Republic', () => {
  const s = parseTradeRepublic([pea, page1, page2])

  it('ne garde que le compte courant, sur toutes les pages', () => {
    expect(s.rows).toHaveLength(7)
    expect(s.rows.every((r) => r.checked)).toBe(true)
  })
  it('vérifie les soldes et donne le sens de chaque montant', () => {
    expect(s.opening).toBe(10000)
    expect(s.closing).toBe(118540)
    expect(s.balanced).toBe(true)
    expect(s.rows.map((r) => r.amount)).toEqual([120000, -4210, -447, 660, -2463, 5000, -10000])
  })
  it('lit les dates, le titulaire, l’IBAN et la période', () => {
    expect(s.rows[0].date).toBe('2026-11-01')
    expect(s.owner).toBe('JEAN TEST DUPONT')
    expect(s.iban).toBe('FR7631233123450000000000001')
    expect([s.from, s.to]).toEqual(['2026-11-01', '2026-11-30'])
  })
})

describe('classement automatique', () => {
  const s = parseTradeRepublic([pea, page1, page2])
  const c = s.rows.map((r) => classify(r, s.owner, {}))

  it('reconnaît un virement entre tes propres comptes et sa banque', () => {
    expect(c[0]).toMatchObject({ kind: 'transfer-in', otherBank: 'Revolut' })
  })
  it('classe les commerçants connus', () => {
    expect(c[1]).toMatchObject({ kind: 'expense', category: 'Courses', label: 'Leclerc Drive' })
    expect(c[2]).toMatchObject({ kind: 'expense', category: 'Abonnements', label: 'Railway' })
    expect(c[6]).toMatchObject({ kind: 'expense', label: 'Impôts' })
  })
  it('argent rendu = remboursement ; virement d’un tiers = remboursement', () => {
    expect(c[3]).toMatchObject({ kind: 'refund', label: 'Planity' })
    expect(c[5]).toMatchObject({ kind: 'refund', label: 'Virement de Martin Alice' })
  })
  it('placement automatique = épargne', () => {
    expect(c[4]).toMatchObject({ kind: 'saving', label: 'Bitstack Fc' })
  })
  it('les règles apprises passent devant les mots-clés', () => {
    const r = classify(s.rows[1], s.owner, { [merchantKey(s.rows[1].desc)]: { kind: 'expense', category: 'Loisirs' } })
    expect(r).toMatchObject({ category: 'Loisirs', learned: true })
  })
})

describe('outils', () => {
  it('montants et dates', () => {
    expect(parseMoney('1 234,56 €')).toBe(123456)
    expect(parseMoney('-34,53 €')).toBe(-3453)
    expect(parseFrDate('02 févr. 2027')).toBe('2027-02-02')
    expect(parseFrDate('1 déc. 2026')).toBe('2026-12-01')
  })
  it('libellés et clés', () => {
    expect(cleanLabel('U EXPRESS 9238724')).toBe('U Express')
    expect(cleanLabel("CAPTAIN'S")).toBe("Captain's")
    expect(merchantKey('UBER *TRIP')).not.toBe(merchantKey('UBER* EATS'))
    expect(merchantKey('BITSTACK* BITSTACK 33')).toBe(merchantKey('BITSTACK* BITSTACK FC'))
    expect(bankFromIban('FR7640618000000000000000001')).toBe('Boursorama')
  })
})

describe('règles apprises et identifiants', () => {
  const r = (desc: string, amount: number) => ({ date: '2026-11-03', type: 'Virement', desc, amount, balance: 10000, checked: true })
  it('une règle apprise sur une entrée ne s’applique pas à une sortie', () => {
    const k = merchantKey('BITSTACK SAS')
    const rules = { [ruleKey(k, 5000)]: { kind: 'skip' as const } }
    expect(classify(r('BITSTACK SAS', 5000), 'Jean Test', rules).kind).toBe('skip')
    expect(classify(r('BITSTACK SAS', -5000), 'Jean Test', rules).kind).not.toBe('skip')
  })
  it('l’identifiant d’une ligne ne contient pas d’IBAN', () => {
    expect(importKeyOf({ date: '2026-11-03', amount: -1250, balance: 10000 })).toBe('tr:2026-11-03:-1250:10000')
  })
})

describe('aucun IBAN gardé', () => {
  it('retire l’IBAN des anciens identifiants dans une sauvegarde', async () => {
    const { stripIbans } = await import('../../db')
    const txt = JSON.stringify({ txs: [{ importKey: 'tr:FR7612345678901234567890123:2026-11-03:-1250:10000' }], kv: [{ key: 'importSeen', value: ['tr:DE89370400440532013000:2026-11-04:500:9000', 'tr:2026-11-05:1:2'] }] })
    const out = stripIbans(txt)
    expect(out).not.toMatch(/FR76|DE89/)
    expect(out).toContain('"tr:2026-11-03:-1250:10000"')
    expect(out).toContain('"tr:2026-11-05:1:2"')
  })
  it('un libellé fait seulement d’un IBAN ne le garde pas', () => {
    expect(cleanLabel('FR76 3000 6000 0112 3456 7890 189')).not.toMatch(/\d{4}/)
  })
})
