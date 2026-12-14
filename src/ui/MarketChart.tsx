import { useEffect, useRef } from 'react'
import type { DayCell } from '../lib/budget'
import { dayLabel } from '../lib/dates'
import { eur, eur0 } from '../lib/money'

/**
 * Le budget du mois façon graphique boursier :
 * courbe = ce qu'il te reste, pointillés = rythme idéal, barres du bas = « volume » dépensé chaque jour.
 * Glisse le doigt dessus pour lire un jour précis.
 */
export interface ChartData {
  free: number
  baseline: number
  /** Premier jour suivi (le mois où l'on commence Zeni) : avant, pas de courbe. */
  startDay?: number
  days: DayCell[]
  today: string
}

const MINT = '77,255,180'
const PINK = '255,79,154'
const CYAN = '70,230,255'
const MUTED = '163,156,196'
const H = 270
const RIGHT = 62 // place pour l'axe des montants
const TOP = 18
const VOL = 46 // hauteur des barres de volume
const BOTTOM = VOL + 26

export function MarketChart({ data }: { data: ChartData }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const dataRef = useRef(data)
  dataRef.current = data
  const kickRef = useRef<() => void>(() => {})
  // nouvelles données : on anime le changement, puis le graphique se fige
  useEffect(() => { kickRef.current() }, [data.free, data.baseline, data.days, data.today, data.startDay])

  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    let W = 0
    let raf = 0
    let reveal = reduce ? 1 : 0
    let last = performance.now()
    let shownHead: number | null = null
    let shock = 0
    let prevHead: number | null = null
    let pointer: number | null = null // x du doigt

    const resize = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2)
      W = canvas.clientWidth
      canvas.width = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    /*
     * Économie de batterie : on ne redessine que pendant une animation (entrée, changement de données,
     * doigt posé) puis on s'arrête. Au repos, le graphique est une image fixe.
     */
    let running = false
    let activeUntil = 0
    const kick = (ms = 1800) => {
      activeUntil = Math.max(activeUntil, performance.now() + ms)
      if (running || document.hidden) return
      running = true
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }
    kickRef.current = () => kick()
    const ro = new ResizeObserver(() => { resize(); kick(300) })
    ro.observe(canvas)
    resize()

    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect()
      pointer = e.clientX - r.left
      kick(600)
    }
    const onLeave = () => { pointer = null; kick(300) }
    const onUp = (e: PointerEvent) => { if (e.pointerType !== 'mouse') onLeave() }
    const onVisible = () => { if (!document.hidden) kick(300) }
    canvas.addEventListener('pointerdown', onMove)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerleave', onLeave)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onLeave)
    document.addEventListener('visibilitychange', onVisible)

    function frame(t: number) {
      if (document.hidden) { running = false; return }
      const dt = Math.max(0, Math.min(0.05, (t - last) / 1000))
      last = t
      if (reduce) draw(0, 1)
      else draw(t / 1000, dt)
      // on continue tant que l'animation n'est pas finie ou qu'un doigt est posé
      if (t < activeUntil || pointer != null || reveal < 1 || shock > 0.01) raf = requestAnimationFrame(frame)
      else running = false
    }

    function draw(time: number, dt: number) {
      const { free, baseline, days, today } = dataRef.current
      const dim = days.length
      // jours avant le début du suivi : ni courbe, ni rythme (index de la courbe où elle démarre)
      const s0 = Math.max(0, Math.min(dim - 1, (dataRef.current.startDay ?? 1) - 1))
      const todayIdx = days.findIndex((d) => d.date === today)
      const lastIdx = todayIdx >= 0 ? todayIdx : days.every((d) => d.state === 'past') ? dim - 1 : -1

      // reste après chaque jour (index 0 = début du mois)
      const rem: number[] = [free]
      for (const d of days) rem.push(rem[rem.length - 1] - d.spent)
      const headDay = lastIdx + 1
      const headVal = rem[headDay]
      if (shownHead == null) shownHead = headVal
      if (prevHead != null && headVal < prevHead - 1) shock = 1
      prevHead = headVal
      shownHead += (headVal - shownHead) * Math.min(1, dt * 7)
      shock = Math.max(0, shock - dt * 1.4)
      reveal = Math.min(1, reveal + dt / 1.5)
      const ease = 1 - Math.pow(1 - reveal, 3)

      const spentSoFar = free - headVal
      // rythme mesuré sur les jours vraiment suivis seulement
      const tracked = headDay - s0
      const pace = tracked > 0 ? spentSoFar / tracked : 0
      const endVal = headVal - pace * (dim - headDay)
      // pas de projection sur 1 ou 2 jours de données : elle serait faussée par une seule grosse dépense
      const projected = tracked >= 3 && headDay < dim

      const plotR = W - RIGHT
      const yTop = TOP
      const yBot = H - BOTTOM
      const vmax = Math.max(free, 1)
      const vmin = Math.min(0, projected ? endVal : 0, ...rem.slice(s0, headDay + 1))
      const X = (d: number) => (d / dim) * plotR
      const Y = (v: number) => yTop + (1 - (v - vmin) / (vmax - vmin)) * (yBot - yTop)
      const over = headVal < 0
      const rgb = over ? PINK : MINT

      ctx.clearRect(0, 0, W, H)

      // grille + axe des montants
      ctx.font = '500 10px "Martian Mono", monospace'
      ctx.textBaseline = 'middle'
      const mid = (vmax + vmin) / 2
      const ticks = [vmax, vmin < 0 ? 0 : vmin, ...(vmin < 0 ? [vmin] : [])]
      // le repère du milieu seulement s'il ne chevauche pas un autre montant
      if (ticks.every((v) => Math.abs(Y(v) - Y(mid)) > 16)) ticks.splice(1, 0, mid)
      for (const v of ticks) {
        const y = Math.round(Y(v)) + 0.5
        ctx.strokeStyle = `rgba(150,130,230,${v === 0 ? 0.22 : 0.09})`
        ctx.lineWidth = 1
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(plotR, y); ctx.stroke()
        ctx.fillStyle = `rgba(${MUTED},.55)`
        ctx.fillText(eur0(v), plotR + 6, y)
      }
      for (let d = 0; d <= dim; d += 7) {
        const x = Math.round(X(d)) + 0.5
        ctx.strokeStyle = 'rgba(150,130,230,0.06)'
        ctx.beginPath(); ctx.moveTo(x, yTop); ctx.lineTo(x, H - 18); ctx.stroke()
      }

      // rythme idéal
      ctx.setLineDash([4, 6])
      ctx.beginPath(); ctx.moveTo(X(s0), Y(free)); ctx.lineTo(X(dim), Y(0))
      ctx.strokeStyle = `rgba(${MUTED},.35)`; ctx.lineWidth = 1; ctx.stroke()
      ctx.setLineDash([])

      // volumes (dépenses par jour)
      const vMax = Math.max(baseline * 2, ...days.map((d) => d.spent), 1) // un jour de remboursement peut être négatif
      const bw = Math.max(2, plotR / dim - 3)
      days.forEach((d, i) => {
        const x = X(i + 0.5) - bw / 2
        const isToday = i === todayIdx
        if (d.state === 'future' || i < s0) {
          ctx.fillStyle = 'rgba(150,130,230,.10)'
          ctx.fillRect(x, H - 22 - 2, bw, 2)
          return
        }
        const grow = Math.min(1, Math.max(0, ease * dim - i * 0.6) / 3)
        const h = Math.max(2, (Math.max(0, d.spent) / vMax) * VOL) * grow
        const hot = d.spent > baseline && baseline > 0
        const flash = isToday ? shock : 0
        ctx.fillStyle = hot ? `rgba(${PINK},${0.85 + flash * 0.15})` : `rgba(${MINT},${0.45 + flash * 0.5})`
        ctx.fillRect(x, H - 22 - h, bw, h)
        if (isToday) {
          ctx.strokeStyle = `rgba(${MINT},.9)`; ctx.lineWidth = 1
          ctx.strokeRect(x - 2.5, H - 22 - h - 2.5, bw + 5, h + 5)
        }
      })
      ctx.fillStyle = `rgba(${MUTED},.5)`; ctx.textBaseline = 'alphabetic'
      ctx.fillText('1', X(0.2), H - 5)
      ctx.fillText(String(dim), X(dim) - 14, H - 5)
      if (todayIdx >= 0) { ctx.fillStyle = `rgba(${MINT},.85)`; ctx.fillText('auj.', X(todayIdx + 0.5) - 12, H - 5) }
      if (s0 > 0) {
        // début du suivi : un repère discret, les jours d'avant restent vides
        const x = Math.round(X(s0)) + 0.5
        ctx.setLineDash([2, 4]); ctx.strokeStyle = `rgba(${MUTED},.3)`; ctx.lineWidth = 1
        ctx.beginPath(); ctx.moveTo(x, yTop); ctx.lineTo(x, H - 22); ctx.stroke(); ctx.setLineDash([])
        if (todayIdx < 0 || Math.abs(X(todayIdx + 0.5) - x) > 44) {
          ctx.fillStyle = `rgba(${MUTED},.55)`; ctx.fillText('début', Math.max(14, x - 16), H - 5)
        }
      }

      if (headDay < 0 || headDay < s0) return
      // courbe réelle, tracée progressivement à l'ouverture
      const upto = s0 + (headDay - s0) * ease
      const pts: [number, number][] = []
      for (let d = s0; d <= Math.floor(upto); d++) pts.push([X(d), Y(d === headDay ? shownHead : rem[d])])
      if (upto % 1 > 0 && Math.floor(upto) < headDay) {
        const d = Math.floor(upto), k = upto % 1
        const a = rem[d], b = d + 1 === headDay ? shownHead : rem[d + 1]
        pts.push([X(upto), Y(a + (b - a) * k)])
      }
      const [hx, hy] = pts[pts.length - 1]

      const area = ctx.createLinearGradient(0, yTop, 0, yBot)
      area.addColorStop(0, `rgba(${rgb},.22)`); area.addColorStop(1, `rgba(${rgb},0)`)
      ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.lineTo(hx, yBot); ctx.lineTo(X(s0), yBot); ctx.closePath(); ctx.fillStyle = area; ctx.fill()

      ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.lineJoin = 'round'
      ctx.strokeStyle = `rgba(${rgb},.16)`; ctx.lineWidth = 9; ctx.stroke()
      ctx.strokeStyle = `rgba(${rgb},.4)`; ctx.lineWidth = 4; ctx.stroke()
      ctx.strokeStyle = `rgb(${rgb})`; ctx.lineWidth = 1.8; ctx.stroke()

      if (reveal < 1) return

      // projection au rythme actuel
      if (projected) {
        const endRgb = endVal < 0 ? PINK : CYAN
        ctx.setLineDash([2, 4])
        ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(X(dim), Y(endVal))
        ctx.strokeStyle = `rgba(${endRgb},.75)`; ctx.lineWidth = 1.3; ctx.stroke(); ctx.setLineDash([])
        ctx.fillStyle = `rgba(${endRgb},.95)`; ctx.font = '600 10px "Martian Mono", monospace'
        const label = `fin du mois ≈ ${eur0(endVal)}`
        const lw = ctx.measureText(label).width
        const ly = Math.min(yBot - 6, Math.max(yTop + 10, Y(endVal) + (endVal < headVal ? 14 : -10)))
        ctx.fillText(label, Math.max(4, plotR - lw - 4), ly)
      }

      // tête « en direct » : onde de choc à chaque dépense, point qui pulse, ligne de cours, étiquette
      const pulse = 0.5 + 0.5 * Math.sin(time * 3.2)
      if (shock > 0) {
        ctx.strokeStyle = `rgba(${rgb},${shock})`; ctx.lineWidth = 2
        ctx.beginPath(); ctx.arc(hx, hy, 6 + (1 - shock) * 46, 0, Math.PI * 2); ctx.stroke()
      }
      ctx.fillStyle = `rgba(${rgb},${0.22 * pulse + 0.08})`
      ctx.beginPath(); ctx.arc(hx, hy, 7 + pulse * 7, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hx, hy, 2.6, 0, Math.PI * 2); ctx.fill()
      ctx.strokeStyle = `rgb(${rgb})`; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(hx, hy, 4, 0, Math.PI * 2); ctx.stroke()
      ctx.setLineDash([2, 3]); ctx.strokeStyle = `rgba(${rgb},.5)`; ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(plotR, hy); ctx.stroke(); ctx.setLineDash([])
      tag(ctx, plotR + 2, hy, eur0(shownHead), rgb)

      // lecture au doigt
      if (pointer != null) {
        const d = Math.max(0, Math.min(dim - 1, Math.floor((pointer / plotR) * dim)))
        const cell = days[d]
        const x = X(d + 0.5)
        ctx.strokeStyle = 'rgba(239,236,249,.5)'; ctx.lineWidth = 1
        ctx.beginPath(); ctx.moveTo(x, yTop); ctx.lineTo(x, H - 22); ctx.stroke()
        const before = d < s0
        const known = !before && d + 1 <= headDay
        const v = known ? rem[d + 1] : null
        if (v != null) {
          ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(X(d + 1), Y(v), 3, 0, Math.PI * 2); ctx.fill()
        }
        const lines = [dayLabel(cell.date, today), before ? 'pas encore suivi' : known ? `dépensé ${eur(cell.spent)}` : 'à venir', v != null ? `reste ${eur0(v)}` : '']
          .filter(Boolean)
        ctx.font = '500 11px "Bricolage Grotesque Variable", sans-serif'
        const bw2 = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16
        const bx = Math.min(plotR - bw2, Math.max(0, x - bw2 / 2))
        ctx.fillStyle = 'rgba(30,24,56,.94)'
        roundRect(ctx, bx, yTop, bw2, lines.length * 15 + 10, 8); ctx.fill()
        ctx.fillStyle = '#efecf9'; ctx.textBaseline = 'top'
        lines.forEach((l, i) => ctx.fillText(l, bx + 8, yTop + 6 + i * 15))
      }
    }

    kick(reduce ? 100 : 2500)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      canvas.removeEventListener('pointerdown', onMove)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerleave', onLeave)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onLeave)
      document.removeEventListener('visibilitychange', onVisible)
      kickRef.current = () => {}
    }
  }, [])

  return <canvas ref={ref} className="market" style={{ height: H }} role="img" aria-label="Graphique du budget du mois : ce qu’il te reste chaque jour, comparé au rythme idéal. Glisse le doigt pour lire un jour." />
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath()
}

/** Étiquette de cours sur l'axe de droite, comme sur une appli de trading. */
function tag(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, rgb: string) {
  ctx.font = '700 10px "Martian Mono", monospace'
  const w = ctx.measureText(text).width + 10
  ctx.fillStyle = `rgb(${rgb})`
  roundRect(ctx, x, y - 9, w, 18, 4); ctx.fill()
  ctx.fillStyle = rgb === MINT ? '#062317' : '#2b0414'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + 5, y + 0.5)
}
