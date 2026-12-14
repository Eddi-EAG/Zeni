/**
 * Ce qui ne marche que dans l'appli Android : rappel du soir à heure fixe, bouton retour du téléphone.
 * Dans le navigateur, tout est ignoré sans erreur.
 */
import { Capacitor } from '@capacitor/core'
import { db, getKV, setKV } from '../db'
import { addDays, todayISO } from './dates'

export const isNative = () => Capacitor.isNativePlatform()

export interface ReminderPrefs { on: boolean; hour: number; minute: number }
export const DEFAULT_REMINDER: ReminderPrefs = { on: true, hour: 21, minute: 0 }
export const getReminder = () => getKV<ReminderPrefs>('reminder', DEFAULT_REMINDER)

const DAYS_AHEAD = 7 // on programme une semaine d'avance : ça marche même sans ouvrir l'appli
const BASE_ID = 100
const VALUE_ID = 200 // rappel mensuel : mettre à jour la valeur d'un placement (PEA…)
const TEST_ID = 299
const CHANNEL = 'rappels'

/**
 * Canal Android dédié, en importance haute (bannière + son). Sans canal créé par l'appli,
 * certains téléphones rangent les notifications en silencieux.
 */
async function ensureChannel() {
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  await LocalNotifications.createChannel({ id: CHANNEL, name: 'Rappels', description: 'Rappel du soir et rappels mensuels', importance: 4, visibility: 1, vibration: true }).catch(() => {})
}

/**
 * Notification « à peu près à l'heure » (à quelques minutes près) : Android 12+ réserve les alarmes
 * exactes aux réveils et agendas. Demander l'heure exacte ouvrait un écran de réglages à chaque
 * programmation, et sans cette autorisation le rappel pouvait ne jamais partir.
 */
const base = { smallIcon: 'ic_stat_zeni', iconColor: '#4dffb4', channelId: CHANNEL, isExactNotification: false }

const DONE_MESSAGES = [
  'Déjà noté aujourd’hui : rien d’oublié depuis ?',
  'Bien joué pour aujourd’hui. Une dernière dépense à ajouter ?',
]
const MESSAGES = [
  'T’as noté tes dépenses du jour ?',
  'Petit tour sur Zeni avant de dormir ?',
  'Une dépense oubliée aujourd’hui ? 10 secondes pour la noter.',
  'Ton budget de demain dépend de ce que tu notes ce soir.',
]

/**
 * (Re)programme le rappel du soir pour les 7 prochains jours (un par jour ; le message change si tu as
 * déjà noté quelque chose), et le rappel du 1er du mois pour les placements à mettre à jour.
 * À appeler au lancement, au retour dans l'appli, et après chaque ajout.
 */
export async function scheduleReminders() {
  if (!isNative() || !(await getKV('onboarded', false))) return
  try { await doSchedule() } catch (e) { console.warn('Rappels non programmés', e) }
}

async function doSchedule() {
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  const pending = await LocalNotifications.getPending()
  const ours = pending.notifications.filter((n) => (n.id >= BASE_ID && n.id < BASE_ID + 50) || n.id === VALUE_ID)
  if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) })

  const prefs = await getReminder()
  if (!prefs.on) return
  const perm = await LocalNotifications.checkPermissions()
  if (perm.display !== 'granted') return
  await ensureChannel()

  const today = todayISO()
  const notedToday = (await db.txs.where('date').equals(today).count()) > 0
  const now = new Date()
  const notifications = []
  for (let d = 0; d < DAYS_AHEAD; d++) {
    const iso = addDays(today, d)
    const [y, m, day] = iso.split('-').map(Number)
    const at = new Date(y, m - 1, day, prefs.hour, prefs.minute)
    if (at <= now) continue
    notifications.push({
      ...base,
      id: BASE_ID + d,
      title: 'Zeni',
      body: d === 0 && notedToday ? DONE_MESSAGES[day % DONE_MESSAGES.length] : MESSAGES[(day + m) % MESSAGES.length],
      schedule: { at, allowWhileIdle: true },
    })
  }
  // le 1er du mois : mettre à jour la valeur des placements saisis à la main (PEA…)
  const manual = await db.pots.filter((p) => p.asset === 'manual').toArray()
  if (manual.length) {
    const [y, m] = today.split('-').map(Number)
    let at = new Date(y, m - 1, 1, prefs.hour, prefs.minute)
    if (at <= now) at = new Date(y, m, 1, prefs.hour, prefs.minute)
    notifications.push({
      ...base,
      id: VALUE_ID,
      title: 'Zeni · tes placements',
      body: `Nouveau mois : note la valeur actuelle de ${manual.map((p) => p.name).join(', ')} (onglet Épargne).`,
      schedule: { at, allowWhileIdle: true },
    })
  }
  if (notifications.length) await LocalNotifications.schedule({ notifications })
}

/** État de l'autorisation des notifications : 'granted', 'denied' (refusée) ou 'prompt' (pas encore demandée). */
export async function notificationStatus() {
  if (!isNative()) return 'granted'
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  return (await LocalNotifications.checkPermissions()).display
}

/** Envoie une notification d'essai dans 5 secondes. */
export async function testNotification() {
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  await ensureChannel()
  await LocalNotifications.schedule({ notifications: [{
    ...base, id: TEST_ID, title: 'Zeni', body: 'Essai réussi : les rappels arrivent bien sur ce téléphone.',
    schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true },
  }] })
}

/** Demande l'autorisation d'afficher des notifications (Android 13+). */
export async function askNotificationPermission() {
  if (!isNative()) return false
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  const r = await LocalNotifications.requestPermissions()
  return r.display === 'granted'
}

export async function saveReminder(p: ReminderPrefs) {
  await setKV('reminder', p)
  await scheduleReminders()
}

/**
 * Branche le bouton retour : ferme d'abord ce qui est ouvert (feuille), sinon revient à l'accueil,
 * sinon quitte l'appli. Renvoie une fonction pour débrancher.
 */
export async function onBackButton(handler: () => boolean) {
  if (!isNative()) return () => {}
  const { App } = await import('@capacitor/app')
  const sub = await App.addListener('backButton', () => { if (!handler()) App.minimizeApp() }) // comme Android : l'appli passe en arrière-plan sans être fermée
  const resume = await App.addListener('resume', () => { scheduleReminders() })
  return () => { sub.remove(); resume.remove() }
}
