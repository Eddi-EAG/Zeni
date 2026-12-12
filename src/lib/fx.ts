/** Petit bus d'effets visuels : l'ajout d'une dépense fait réagir le fond, le graphique, etc. */
export type FxEvent = { type: 'spend'; amount: number } | { type: 'mood'; over: boolean }
const subs = new Set<(e: FxEvent) => void>()

export const fx = {
  emit(e: FxEvent) { subs.forEach((f) => f(e)) },
  on(f: (e: FxEvent) => void) { subs.add(f); return () => { subs.delete(f) } },
}

/** Vibration courte (Android). Ignorée là où ce n'est pas possible. */
export function buzz(pattern: number | number[] = 18) {
  // le navigateur refuse (et râle en console) tant qu'on n'a pas touché l'écran
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return
  try { navigator.vibrate?.(pattern) } catch { /* rien */ }
}
