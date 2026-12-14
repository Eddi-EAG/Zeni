/**
 * Propose un type et une catégorie pour chaque ligne d'un relevé.
 * Priorité : ce que tu as choisi les fois précédentes (règles apprises), puis des mots-clés connus.
 */
import type { StatementRow } from './tradeRepublic'

/** settle = un pote te rembourse une avance (l'avance est soldée, rien ne compte dans le budget). */
export type ImportKind = 'expense' | 'refund' | 'settle' | 'transfer-in' | 'transfer-out' | 'saving' | 'skip'

export interface Rule { kind: ImportKind; category?: string; potId?: number }
/** Clé « COMMERÇANT:out » (sortie) ou « COMMERÇANT:in » (entrée) : un choix appris dans un sens ne s'applique pas à l'autre. */
export type Rules = Record<string, Rule>
/** Identifiant d'une ligne de relevé : date, montant et solde après l'opération (jamais l'IBAN). */
export const importKeyOf = (row: { date: string; amount: number; balance: number }) => `tr:${row.date}:${row.amount}:${row.balance}`
export const ruleKey = (merchant: string, amount: number) => `${merchant}:${amount < 0 ? 'out' : 'in'}`

export interface Proposal {
  kind: ImportKind
  /** Nom de catégorie (on la retrouve par son nom, l'utilisateur peut les renommer). */
  category?: string
  /** Banque de l'autre compte pour un virement entre tes comptes (d'après l'IBAN). */
  otherBank?: string
  label: string
  key: string
  why: string
  learned: boolean
  /** Pot retenu la dernière fois (épargne). */
  potId?: number
}

/** Mots-clés par catégorie (en majuscules, cherchés dans le libellé nettoyé). */
const KEYWORDS: [string, string[]][] = [
  ['Courses', ['LECLERC', 'CARREFOUR', 'U EXPRESS', 'SUPER U', 'HYPER U', 'INTERMARCHE', 'AUCHAN', 'LIDL', 'ALDI', 'MONOPRIX', 'FRANPRIX', 'CASINO', 'SPAR', 'PICARD', 'BIOCOOP', 'NETTO', 'GRAND FRAIS', 'COLRUYT', 'NATURALIA']],
  ['Resto & bars', ['UBER EATS', 'DELIVEROO', 'JUST EAT', 'MCDONALD', 'BURGER', 'KFC', 'SUSHI', 'MAKI', 'PIZZ', 'RESTAU', 'BRASSERIE', 'BISTRO', 'CAFE', 'BAR ', 'BOULANG', 'GOURMET', 'COMPTOIR', 'CROQ', 'STARBUCKS', 'KEBAB', 'TACOS', 'CREPERIE']],
  ['Transport', ['UBER TRIP', 'UBER BV', 'BOLT', 'NAVIGO', 'RATP', 'SNCF', 'OUIGO', 'TGV', 'BLABLACAR', 'TOTAL', 'ESSO', 'SHELL', 'AVIA', 'PEAGE', 'VINCI', 'APRR', 'SANEF', 'PARKING', 'INDIGO', 'LIME', 'E-BILLETS', 'TRAINLINE', 'HEETCH', 'G7']],
  ['Abonnements', ['GOOGLE PLAY', 'YOUTUBE', 'NETFLIX', 'SPOTIFY', 'DISNEY', 'DEEZER', 'CANAL', 'PRIME VIDEO', 'GOOGLE WORKSPACE', 'APPLE.COM', 'ICLOUD', 'NITROSERV', 'RAILWAY', 'FREE MOBILE', 'FREE TELECOM', 'SFR', 'ORANGE', 'BOUYGUES', 'SOSH', 'RED BY', 'DOMICILIATION', 'OPENAI', 'CHATGPT', 'ANTHROPIC', 'CLAUDE.AI', 'SKOOL', 'BASIC FIT', 'FITNESS']],
  ['Loisirs', ['STEAM', 'KINGUIN', 'PLAYSTATION', 'NINTENDO', 'XBOX', 'ROBERTS SPACE', 'INSTANT GAMING', 'EPIC GAMES', 'CINEMA', 'PATHE', 'UGC', 'GAUMONT', 'HEADOUT', 'OPERA', 'MUSEE', 'TICKETMASTER', 'FNAC SPECTACLES', 'BOWLING']],
  ['Shopping', ['AMAZON', 'FNAC', 'DARTY', 'BOULANGER', 'ZALANDO', 'DECATHLON', 'IKEA', 'ACTION', 'H&M', 'ZARA', 'PRIMARK', 'SHEIN', 'VINTED', 'LEBONCOIN', 'CDISCOUNT', 'ALIEXPRESS', 'SEPHORA', 'NOCIBE']],
  ['Santé', ['PHARMA', 'DOCTOLIB', 'MEDECIN', 'DOCTEUR', 'DENTIST', 'OPTIC', 'LABO', 'KINE', 'HOPITAL', 'CLINIQUE', 'MUTUELLE']],
  ['Logement', ['EDF', 'ENGIE', 'TOTALENERGIES', 'LOYER', 'VEOLIA', 'SUEZ', 'FONCIA', 'NEXITY']],
  ['Divers', ['FINANCES PUBLIQUES', 'DGFIP', 'IMPOTS', 'PLANITY', 'COIFF', 'LA POSTE', 'AMENDE', 'ANTAI']],
]

/** Placement / épargne automatique : ce n'est pas une dépense. */
const SAVING_WORDS = ['BITSTACK', 'VERSEMENT PEA', 'YOMONI', 'NALO', 'LINXEA']

/** Code banque (5 chiffres après FRkk) → nom de banque. */
const BANKS: Record<string, string> = {
  '28233': 'Revolut', '40618': 'Boursorama', '30004': 'BNP', '30003': 'Société Générale', '30002': 'LCL',
  '20041': 'La Banque Postale', '16958': 'Hello bank', '17515': 'Caisse d’Épargne', '12548': 'Axa', '18206': 'Crédit Agricole',
  '10278': 'Crédit Mutuel', '30066': 'CIC', '14518': 'Fortuneo', '15589': 'Crédit Mutuel Arkéa', '10907': 'Banque Populaire',
  '16798': 'Shine', '17418': 'Nickel', '31233': 'Trade Republic',
}

export function bankFromIban(iban?: string) {
  if (!iban || !/^FR\d{2}/.test(iban)) return undefined
  return BANKS[iban.slice(4, 9)]
}

/** Libellé lisible : sans les références chiffrées ni le détail de change. */
const NICE: [RegExp, string][] = [
  [/FINANCES PUBLIQUES|DGFIP/i, 'Impôts'],
  [/^Savings plan execution/i, 'Plan d’investissement'],
  [/^Saveback/i, 'Saveback'],
  [/^Interest payment/i, 'Intérêts'],
]

export function cleanLabel(desc: string) {
  const nice = NICE.find(([re]) => re.test(desc))
  if (nice) return nice[1]
  let s = desc
    .replace(/,\s*\d[\d.,]*\s*\$.*$/, '') // « RAILWAY, 5,00 $, exchange rate… »
    .replace(/\(FR[\dA-Z]+\)/g, '')
    .replace(/^(Incoming transfer from|Outgoing transfer for|Sepa Direct Debit transfer to)\s+/i, '')
    .replace(/^(M|MR|MME|MLE|MLLE)\.?\s+/i, '')
    .replace(/^WWW\./i, '').replace(/\.(COM|FR|NET|IO)\b/gi, '')
    .replace(/\s*\*\s*/g, ' ')
  const words = s.split(/\s+/).filter((w) => w && !/\d{2,}/.test(w) && !/^[A-Z]?\d$/.test(w)) // références et codes
  s = words.filter((w, i) => w.toUpperCase() !== words[i - 1]?.toUpperCase()).join(' ').trim() // « BITSTACK BITSTACK »
  if (!s) return desc.replace(IBAN_RE, '').trim() || 'Virement' // jamais d'IBAN dans un libellé
  // tout en majuscules → Majuscule Initiale (sans toucher l'apostrophe : « Captain's »)
  return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s./-])([a-zà-ü])/g, (_, a, b) => a + b.toUpperCase()) : s
}

/** Clé de commerçant pour retenir tes choix : deux premiers mots, sans codes. */
/** Un IBAN (FR76 1234 …, avec ou sans espaces). */
const IBAN_RE = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/g

export function merchantKey(desc: string) {
  const words = cleanLabel(desc).toUpperCase().replace(/[^A-Z0-9À-Ü&' ]/g, ' ').split(/\s+/).filter((w) => w && !/\d/.test(w))
  // les petits codes en fin de libellé (« BITSTACK FC », « BITSTACK DC ») changent d'une fois à l'autre
  const keep = [words[0], ...words.slice(1).filter((w) => w.length > 2)].filter(Boolean)
  return keep.slice(0, 2).join(' ') || desc.replace(IBAN_RE, '').toUpperCase().slice(0, 20)
}

const has = (text: string, words: string[]) => words.some((w) => text.includes(w))

export function classify(row: StatementRow, owner: string, rules: Rules): Proposal {
  const label = cleanLabel(row.desc)
  const key = merchantKey(row.desc)
  const up = ` ${row.desc.toUpperCase().replace(/\*/g, ' ').replace(/\s+/g, ' ')} `
  const type = row.type.toLowerCase()
  const base = { label, key, learned: false }

  // virements de / vers tes propres comptes
  const transfer = row.desc.match(/^(Incoming transfer from|Outgoing transfer for)\s+(.+?)\s*\((FR[\dA-Z]+)\)/i)
  if (transfer) {
    const own = isOwner(transfer[2], owner)
    if (own) {
      return { ...base, kind: row.amount > 0 ? 'transfer-in' : 'transfer-out', otherBank: bankFromIban(transfer[3]), label: `Virement ${bankFromIban(transfer[3]) ?? 'interne'}`, why: 'Virement entre tes comptes' }
    }
  }

  // règle apprise dans le même sens ; les anciennes règles sans sens ne valent que pour dépense (sortie) / remboursement (entrée)
  const old = rules[key]
  const learned = rules[ruleKey(key, row.amount)] ??
    (old && ((old.kind === 'expense' && row.amount < 0) || (old.kind === 'refund' && row.amount > 0) ||
      old.kind === 'skip' || (old.kind === 'saving' && row.amount < 0)) ? old : undefined)
  if (learned) {
    return { ...base, kind: learned.kind, category: learned.category, potId: learned.potId, learned: true, why: 'Comme la dernière fois' }
  }

  // Saveback / intérêts : un gain offert par la banque, réinvesti → pas un revenu du budget.
  // L'achat d'ETF qui suit, lui, fait grossir ton épargne long terme.
  if (/bonus|intérêts|interets/.test(type)) return { ...base, kind: 'skip', why: 'Gain offert par Trade Republic : réinvesti, pas compté comme revenu' }
  if (/exécution d'ordre|execution d'ordre|ordre/.test(type)) return { ...base, kind: row.amount < 0 ? 'saving' : 'skip', label: 'Saveback investi en ETF', why: 'Ton Saveback placé en ETF : de l’épargne' }
  if (has(up, SAVING_WORDS)) return { ...base, kind: row.amount < 0 ? 'saving' : 'skip', why: 'Épargne ou placement' }

  if (transfer && row.amount > 0) {
    return { ...base, kind: 'refund', label: `Virement de ${cleanLabel(transfer[2])}`, why: 'Quelqu’un t’a envoyé de l’argent : compté comme un remboursement' }
  }
  if (transfer && row.amount < 0) {
    return { ...base, kind: 'expense', category: 'Divers', label: `Virement à ${cleanLabel(transfer[2])}`, why: 'Virement à quelqu’un' }
  }

  const norm = ` ${cleanLabel(row.desc).toUpperCase()} ${up}`
  const cat = KEYWORDS.find(([, words]) => has(norm, words))?.[0]
  if (row.amount > 0) return { ...base, kind: 'refund', category: cat, why: 'Argent rendu par le commerçant' }
  return { ...base, kind: 'expense', category: cat, why: cat ? 'Reconnu' : 'À classer' }
}

function isOwner(name: string, owner: string) {
  if (!owner) return false
  const ow = new Set(owner.toUpperCase().split(/\s+/).filter((w) => w.length > 1))
  const words = name.toUpperCase().replace(/^(M|MR|MME|MLE|MLLE)\.?\s+/, '').split(/\s+/).filter((w) => w.length > 1)
  return words.length > 0 && words.filter((w) => ow.has(w)).length >= Math.min(2, words.length)
}
