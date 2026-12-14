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

const MESSAGES = [
  'T’as noté tes dépenses du jour ?',
  'Petit tour sur Zeni avant de dormir ?',
  'Une dépense oubliée aujourd’hui ? 10 secondes pour la noter.',
  'Ton budget de demain dépend de ce que tu notes ce soir.',
]

/**
 * (Re)programme le rappel du soir pour les 7 prochains jours.
 * Pas de rappel aujourd'hui si tu as déjà noté quelque chose aujourd'hui.
 * À appeler au lancement, au retour dans l'appli, et après chaque ajout.
 */
export async function scheduleReminders() {
  if (!isNative() || !(await getKV('onboarded', false))) return
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  const pending = await LocalNotifications.getPending()
  const ours = pending.notifications.filter((n) => n.id >= BASE_ID && n.id < BASE_ID + 50)
  if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) })

  const prefs = await getReminder()
  if (!prefs.on) return
  const perm = await LocalNotifications.checkPermissions()
  if (perm.display !== 'granted') return

  const today = todayISO()
  const notedToday = (await db.txs.where('date').equals(today).count()) > 0
  const now = new Date()
  const notifications = []
  for (let d = 0; d < DAYS_AHEAD; d++) {
    const iso = addDays(today, d)
    if (d === 0 && notedToday) continue
    const [y, m, day] = iso.split('-').map(Number)
    const at = new Date(y, m - 1, day, prefs.hour, prefs.minute)
    if (at <= now) continue
    notifications.push({
      id: BASE_ID + d,
      title: 'Zeni',
      body: MESSAGES[(day + m) % MESSAGES.length],
      schedule: { at, allowWhileIdle: true },
      smallIcon: 'ic_stat_zeni',
      iconColor: '#4dffb4',
    })
  }
  if (notifications.length) await LocalNotifications.schedule({ notifications })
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
