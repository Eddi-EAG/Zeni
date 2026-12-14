import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Odo } from './Odo'
import { splitEur } from '../lib/money'
import { useSkin } from '../skins/skin'

/* ── Toast global ─────────────────────────── */
/** action : un bouton dans le message (ex. « Annuler »), qui reste affiché un peu plus longtemps. */
export type ToastAction = { label: string; run: () => unknown }
type ToastMsg = { text: string; tone?: 'ok' | 'warn'; id: number; action?: ToastAction }
let push: ((t: ToastMsg) => void) | null = null
let seq = 0
export function toast(text: string, tone: 'ok' | 'warn' = 'ok', action?: ToastAction) {
  push?.({ text, tone, id: ++seq, action })
}
export function ToastHost() {
  const [msg, setMsg] = useState<ToastMsg | null>(null)
  useEffect(() => {
    push = setMsg
    return () => { push = null }
  }, [])
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(() => setMsg(null), msg.action ? 6000 : msg.tone === 'warn' ? 6000 : 2600)
    return () => clearTimeout(t)
  }, [msg])
  if (!msg) return null
  return (
    <div key={msg.id} className={`toast ${msg.tone === 'warn' ? 'warn' : ''} ${msg.action ? 'has-action' : ''}`} role="status" onClick={() => setMsg(null)}>
      <span>{msg.text}</span>
      {msg.action && (
        <button className="toast-action" onClick={(e) => { e.stopPropagation(); setMsg(null); msg.action!.run() }}>{msg.action.label}</button>
      )}
    </div>
  )
}

/* ── Feuille (monte en ressort, redescend à la fermeture) ── */
export type CloseRef = { current: (() => void) | null }
export function useCloseRef(): CloseRef { return useRef<(() => void) | null>(null) }

/** Feuilles ouvertes, de la plus ancienne à celle du dessus (pour le bouton retour du téléphone). */
const openSheets: (() => void)[] = []
/** Ferme la feuille du dessus. Renvoie false s'il n'y en a aucune. */
export function closeTopSheet() {
  const top = openSheets[openSheets.length - 1]
  if (!top) return false
  top()
  return true
}

/**
 * canClose : appelé avant toute fermeture (fond, glisser, retour, « Fermer ») ;
 * renvoyer false garde la feuille ouverte (ex. travail en cours non enregistré).
 */
export function Sheet({ title, onClose, children, action, closeRef, canClose }: {
  title: string; onClose: () => void; children: ReactNode; action?: ReactNode; closeRef?: CloseRef; canClose?: () => boolean
}) {
  const [closing, setClosing] = useState(false)
  const sheetEl = useRef<HTMLDivElement>(null)
  useEffect(() => { sheetEl.current?.focus({ preventScroll: true }) }, [])
  const done = useRef(onClose)
  done.current = onClose
  const guard = useRef(canClose)
  guard.current = canClose
  /** Fermeture sans condition (après un enregistrement). */
  const shut = useRef(false)
  const close = useCallback(() => {
    // dès qu'elle se ferme, la feuille quitte la pile : un 2e appui sur retour s'adresse à la suivante
    shut.current = true
    const i = openSheets.lastIndexOf(askRef.current)
    if (i >= 0) openSheets.splice(i, 1)
    setClosing((c) => {
      if (!c) setTimeout(() => done.current(), reducedMotion() ? 0 : 230)
      return true
    })
  }, [])
  /** Fermeture demandée par l'utilisateur : on vérifie d'abord canClose. */
  const ask = useCallback(() => { if (shut.current) return; if (guard.current?.() !== false) close(); else snapBack() }, [close])
  const askRef = useRef(ask)
  askRef.current = ask
  const snapBack = () => {
    const el = sheetEl.current
    if (!el) return
    el.style.transition = 'transform .35s cubic-bezier(.2, 1.3, .4, 1)'
    el.style.transform = ''
  }
  if (closeRef) closeRef.current = close
  useEffect(() => {
    openSheets.push(ask)
    return () => { const i = openSheets.lastIndexOf(ask); if (i >= 0) openSheets.splice(i, 1) }
  }, [ask])
  useEffect(() => {
    // Échap ne ferme que la feuille du dessus
    const k = (e: KeyboardEvent) => e.key === 'Escape' && openSheets[openSheets.length - 1] === ask && ask()
    window.addEventListener('keydown', k)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', k)
      if (!document.querySelector('body > .sheet')) document.body.style.overflow = ''
    }
  }, [ask])
  useSwipeDown(sheetEl, ask)
  // rendue à la racine de la page : toujours au-dessus de la barre du bas, quel que soit l'écran qui l'ouvre
  return createPortal(
    <>
      <div className={`scrim ${closing ? 'closing' : ''}`} onClick={ask} />
      <div ref={sheetEl} tabIndex={-1} className={`sheet ${closing ? 'closing' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-grip" />
        <div className="sheet-head">
          <h3>{title}</h3>
          {action ?? <button className="link sheet-close" onClick={ask}>Fermer</button>}
        </div>
        {children}
      </div>
    </>,
    document.body,
  )
}

/**
 * Glisser la feuille vers le bas pour la fermer. Le geste démarre seulement quand la feuille est
 * tout en haut de son défilement (sinon on fait défiler normalement), et jamais depuis un champ ou un curseur.
 */
function useSwipeDown(ref: { current: HTMLDivElement | null }, close: () => void) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let startY = 0, startT = 0, dy = 0, active = false, armed = false
    const reset = () => { el.style.transition = ''; el.style.transform = '' }
    const down = (e: TouchEvent) => {
      const t = e.target as HTMLElement
      if (e.touches.length !== 1 || t.closest('input, textarea, select, [data-noswipe]')) { armed = false; return }
      armed = el.scrollTop <= 0
      active = false; dy = 0
      startY = e.touches[0].clientY; startT = Date.now()
    }
    const move = (e: TouchEvent) => {
      if (!armed) return
      dy = e.touches[0].clientY - startY
      if (!active) {
        if (dy < 6) { if (dy < -6) armed = false; return } // vers le haut : défilement normal
        if (el.scrollTop > 0) { armed = false; return }
        active = true
      }
      e.preventDefault() // on tire la feuille, la page ne bouge pas
      el.style.transform = `translateY(${Math.max(0, dy)}px)`
    }
    const up = () => {
      if (!active) { armed = false; return }
      const fast = dy / Math.max(1, Date.now() - startT) > 0.6
      active = false; armed = false
      if (dy > Math.min(140, el.offsetHeight * 0.25) || (fast && dy > 40)) {
        el.style.transition = 'transform .2s cubic-bezier(.4, 0, 1, 1)'
        el.style.transform = 'translateY(100%)'
        close() // peut refuser (travail en cours) : la feuille revient alors en place
      } else {
        el.style.transition = 'transform .35s cubic-bezier(.2, 1.3, .4, 1)'
        el.style.transform = ''
        setTimeout(reset, 360)
      }
    }
    el.addEventListener('touchstart', down, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', up)
    el.addEventListener('touchcancel', up)
    return () => {
      el.removeEventListener('touchstart', down)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', up)
      el.removeEventListener('touchcancel', up)
    }
  }, [ref, close])
}

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/* ── Sélecteur segmenté : la pastille glisse vers le choix ── */
export function Seg({ children, label, style }: { children: ReactNode; label: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const place = () => {
      const on = el.querySelector<HTMLElement>('button[aria-pressed="true"]')
      el.style.setProperty('--x', `${on ? on.offsetLeft : 0}px`)
      el.style.setProperty('--w', `${on ? on.offsetWidth : 0}px`)
      el.classList.toggle('has-pill', !!on)
    }
    place()
    if (!el.dataset.ready) requestAnimationFrame(() => { el.dataset.ready = '1' })
    const ro = new ResizeObserver(place)
    ro.observe(el)
    return () => ro.disconnect()
  })
  return <div ref={ref} className="seg" role="group" aria-label={label} style={style}>{children}</div>
}

/** Fait apparaître une liste en cascade : à mettre en style sur chaque élément. */
export const stagger = (i: number): CSSProperties => ({ ['--i' as string]: Math.min(i, 14) })

/* ── Le grand chiffre néon ─────────────────── */
/** Grésille à l'ouverture et à chaque changement ; les chiffres roulent. */
export function Neon({ cents }: { cents: number }) {
  const { sign, int, dec } = splitEur(cents)
  const ref = useRef<HTMLDivElement>(null)
  const first = useRef(true)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (!first.current) {
      el.classList.remove('flicker')
      void el.offsetWidth
    }
    first.current = false
    el.classList.add('flicker')
  }, [cents])
  // Lavande : chiffre en dégradé, qui ne peut pas rouler (le dégradé du texte ignore le masque des colonnes)
  const plain = useSkin() === 'lavande'
  return (
    <div ref={ref} className={`neon ${cents < 0 ? 'over' : ''}`} role="text" aria-label={`${sign}${int},${dec} euros`}>
      <span>{sign}</span>
      {plain ? <span>{int}</span> : <Odo text={int} />}
      <span className="dec">,{plain ? dec : <Odo text={dec} />}</span>
      <span className="cur">€</span>
    </div>
  )
}

/* ── Champ montant (clavier décimal du téléphone) ── */
export function MoneyInput({ value, onChange, placeholder = '0', label }: { value: string; onChange: (s: string) => void; placeholder?: string; label?: string }) {
  return (
    <input
      className="input num"
      inputMode="decimal"
      aria-label={label}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, ''))}
    />
  )
}

/* ── Icônes (traits simples) ───────────────── */
const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
export const Icon = {
  home: <svg viewBox="0 0 24 24" {...P}><path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z" /></svg>,
  list: <svg viewBox="0 0 24 24" {...P}><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /></svg>,
  plus: <svg viewBox="0 0 24 24" {...P} strokeWidth={2.4}><path d="M12 5v14M5 12h14" /></svg>,
  jar: <svg viewBox="0 0 24 24" {...P}><path d="M8 3h8M9 3v3l-3 3v10a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V9l-3-3V3" /><path d="M6 13h12" /></svg>,
  people: <svg viewBox="0 0 24 24" {...P}><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><path d="M16 5a3 3 0 0 1 0 6M18 14c2 .8 3 3 3 6" /></svg>,
  chart: <svg viewBox="0 0 24 24" {...P}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>,
  upload: <svg viewBox="0 0 24 24" {...P}><path d="M12 3v12M7 8l5-5 5 5M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" /></svg>,
  skin: <svg viewBox="0 0 24 24" {...P}><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4-4-7.4-9-7.4z" /><circle cx="7.5" cy="11" r="1.2" /><circle cx="10.5" cy="7" r="1.2" /><circle cx="15.5" cy="7.5" r="1.2" /></svg>,
  gear: <svg viewBox="0 0 24 24" {...P}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>,
}

export const catColor = (hue?: number) => (hue == null ? 'var(--faint)' : `hsl(${hue} var(--cat-s, 95%) var(--cat-l, 64%))`)
