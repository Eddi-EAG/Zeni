/** Petit bus d'effets visuels : l'ajout d'une dépense fait réagir le fond, le graphique, etc. */
export type FxEvent = { type: 'spend'; amount: number } | { type: 'mood'; over: boolean }
const subs = new Set<(e: FxEvent) => void>()

let over = false

export const fx = {
  emit(e: FxEvent) { if (e.type === 'mood') over = e.over; subs.forEach((f) => f(e)) },
  /** Dernier état connu (dépassement ou non) : un fond qui apparaît (changement de skin) démarre dans la bonne couleur. */
  get over() { return over },
  on(f: (e: FxEvent) => void) { subs.add(f); return () => { subs.delete(f) } },
}

/** Vibration courte (Android). Ignorée là où ce n'est pas possible. */
export function buzz(pattern: number | number[] = 18) {
  // le navigateur refuse (et râle en console) tant qu'on n'a pas touché l'écran
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return
  try { navigator.vibrate?.(pattern) } catch { /* rien */ }
}
