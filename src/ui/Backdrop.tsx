import { useEffect, useRef } from 'react'
import { fx } from '../lib/fx'

/**
 * Fond animé : quadrillage qui défile + courbes façon cours de bourse.
 * Pause quand l'appli est en arrière-plan,
 * image fixe si le téléphone demande moins d'animations.
 */
type Curve = {
  rgb: string
  alpha: number
  width: number
  base: number // position verticale moyenne (0–1)
  vol: number // agitation
  min: number // bornes verticales (0–1)
  max: number
  fill: boolean
  pts: number[]
}

const STEP = 7 // px entre deux points de courbe
const SPEED = 16 // px par seconde
const CELL = 36 // taille du quadrillage

export function Backdrop({ curves: showCurves = true }: { curves?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const show = useRef(showCurves)
  show.current = showCurves

  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    let w = 0
    let h = 0
    let offset = 0
    let raf = 0
    let last = 0
    let boost = 0 // accélération après une dépense
    let flash = 0
    let overTarget = fx.over ? 1 : 0
    let overMix = overTarget
    const off = fx.on((e) => {
      if (e.type === 'spend') {
        boost = 3.5
        flash = 1
        // les courbes « décrochent » d'un coup
        for (const c of curves) for (let i = c.pts.length - 12; i < c.pts.length; i++) if (i >= 0) c.pts[i] = Math.min(h * c.max, c.pts[i] + 26)
      } else overTarget = e.over ? 1 : 0
    })

    const curves: Curve[] = [
      { rgb: '77,255,180', alpha: 0.75, width: 1.8, base: 0.37, vol: 0.8, min: 0.345, max: 0.4, fill: true, pts: [] },
      { rgb: '70,230,255', alpha: 0.5, width: 1.4, base: 0.66, vol: 0.8, min: 0.55, max: 0.78, fill: false, pts: [] },
      { rgb: '255,79,154', alpha: 0.35, width: 1.2, base: 0.88, vol: 1.1, min: 0.8, max: 0.96, fill: false, pts: [] },
    ]

    // marche aléatoire qui revient vers sa moyenne, avec de temps en temps un « décrochage »
    const next = (c: Curve, prev: number) => {
      const target = c.base * h
      let y = prev + (Math.random() - 0.5) * 9 * c.vol + (target - prev) * 0.035
      if (Math.random() < 0.02) y += (Math.random() - 0.5) * 40 * c.vol
      return Math.max(h * c.min, Math.min(h * c.max, y))
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      w = window.innerWidth
      h = window.innerHeight
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const n = Math.ceil(w / STEP) + 3
      for (const c of curves) {
        let y = c.pts.length ? c.pts[c.pts.length - 1] : c.base * h
        while (c.pts.length < n) c.pts.push((y = next(c, y)))
        c.pts.length = n
      }
    }

    function draw() {
      ctx.clearRect(0, 0, w, h)

      // quadrillage (défile deux fois moins vite que les courbes : effet de profondeur)
      const gx = (offset * 0.5) % CELL
      ctx.lineWidth = 1
      const gr = Math.round(150 + 105 * overMix), gg = Math.round(130 - 51 * overMix), gb = Math.round(230 - 76 * overMix)
      const ga = 1 + flash * 1.8
      for (let i = 0, x = -gx; x < w; x += CELL, i++) {
        ctx.strokeStyle = `rgba(${gr},${gg},${gb},${((i + Math.floor((offset * 0.5) / CELL)) % 4 === 0 ? 0.2 : 0.09) * ga})`
        ctx.beginPath()
        ctx.moveTo(Math.round(x) + 0.5, 0)
        ctx.lineTo(Math.round(x) + 0.5, h)
        ctx.stroke()
      }
      for (let j = 0, y = 0; y < h; y += CELL, j++) {
        ctx.strokeStyle = `rgba(${gr},${gg},${gb},${(j % 4 === 0 ? 0.2 : 0.09) * ga})`
        ctx.beginPath()
        ctx.moveTo(0, Math.round(y) + 0.5)
        ctx.lineTo(w, Math.round(y) + 0.5)
        ctx.stroke()
      }

      const shift = offset % STEP
      const headX = w * 0.84
      if (!show.current) return
      for (const c0 of curves) {
        const c = c0.rgb === '77,255,180' && overMix > 0.01
          ? { ...c0, rgb: `${Math.round(77 + 178 * overMix)},${Math.round(255 - 176 * overMix)},${Math.round(180 - 26 * overMix)}` }
          : c0
        const xs = (i: number) => i * STEP - shift
        // la courbe s'arrête à la « tête » (le cours actuel), à droite de l'écran
        const headI = Math.min(c.pts.length - 1, Math.floor((headX + shift) / STEP))
        ctx.beginPath()
        for (let i = 0; i <= headI; i++) i ? ctx.lineTo(xs(i), c.pts[i]) : ctx.moveTo(xs(i), c.pts[i])

        if (c.fill) {
          ctx.save()
          ctx.lineTo(xs(headI), h)
          ctx.lineTo(xs(0), h)
          ctx.closePath()
          const g = ctx.createLinearGradient(0, c.base * h - 80, 0, h)
          g.addColorStop(0, `rgba(${c.rgb},0.16)`)
          g.addColorStop(1, `rgba(${c.rgb},0)`)
          ctx.fillStyle = g
          ctx.fill()
          ctx.restore()
          ctx.beginPath()
          for (let i = 0; i <= headI; i++) i ? ctx.lineTo(xs(i), c.pts[i]) : ctx.moveTo(xs(i), c.pts[i])
        }
        // halo large + trait fin = effet néon sans shadowBlur (coûteux)
        ctx.strokeStyle = `rgba(${c.rgb},${c.alpha * 0.25})`
        ctx.lineWidth = c.width * 5
        ctx.lineJoin = 'round'
        ctx.stroke()
        ctx.strokeStyle = `rgba(${c.rgb},${c.alpha})`
        ctx.lineWidth = c.width
        ctx.stroke()

        // tête : ligne de cours en pointillés + point qui pulse
        const hy = c.pts[headI]
        const hx = xs(headI)
        ctx.setLineDash([3, 5])
        ctx.strokeStyle = `rgba(${c.rgb},${c.alpha * 0.45})`
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(hx, hy)
        ctx.lineTo(w, hy)
        ctx.stroke()
        ctx.setLineDash([])
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 420 + c.base * 10)
        ctx.fillStyle = `rgba(${c.rgb},${c.alpha * 0.3 * pulse})`
        ctx.beginPath()
        ctx.arc(hx, hy, 6 + pulse * 4, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = `rgba(${c.rgb},${Math.min(1, c.alpha * 1.6)})`
        ctx.beginPath()
        ctx.arc(hx, hy, 2.2, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    function frame(t: number) {
      raf = requestAnimationFrame(frame)
      // 30 images/s suffisent pour un fond qui défile lentement (moitié moins de batterie)
      if (t - last < 32) return
      const dt = Math.max(0, Math.min(0.1, (t - last) / 1000))
      last = t
      boost *= Math.pow(0.3, dt)
      flash = Math.max(0, flash - dt * 1.6)
      overMix += (overTarget - overMix) * Math.min(1, dt * 2)
      const before = Math.floor(offset / STEP)
      offset += SPEED * dt * (1 + boost)
      const steps = Math.floor(offset / STEP) - before
      for (let s = 0; s < steps; s++) {
        for (const c of curves) {
          c.pts.shift()
          c.pts.push(next(c, c.pts[c.pts.length - 1]))
        }
      }
      draw()
    }

    // en pause quand l'appli est cachée ou qu'une feuille recouvre l'écran
    function onVisibility() {
      cancelAnimationFrame(raf)
      if (!document.hidden && !reduce && !document.querySelector('body > .sheet')) {
        last = performance.now()
        raf = requestAnimationFrame(frame)
      }
    }

    resize()
    draw()
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', onVisibility)
    const mo = new MutationObserver(onVisibility)
    mo.observe(document.body, { childList: true })
    onVisibility()
    return () => {
      off()
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', onVisibility)
      mo.disconnect()
    }
  }, [])

  return (
    <>
      <canvas ref={ref} className="backdrop" aria-hidden="true" />
      <div className="backdrop-veil" aria-hidden="true" />
    </>
  )
}
