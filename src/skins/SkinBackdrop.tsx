import { useEffect, useRef } from 'react'
import { fx } from '../lib/fx'
import type { SkinId } from './skin'

/**
 * Fond des skins autres que Néon.
 * Givré / Lavande : taches de couleur qui dérivent, dessinées dans une toute petite image (1/10 de l'écran)
 * étirée en plein écran — les dégradés restent lisses et ça ne coûte presque rien.
 * Mosaïque : pointillés et pixels en CSS fixe.
 * Une dépense fait « respirer » le fond ; un dépassement fait apparaître une tache chaude.
 */
export function SkinBackdrop({ skin, dark }: { skin: Exclude<SkinId, 'neon'>; dark?: boolean }) {
  return skin === 'mosaique' ? <MosaicBg /> : <BlobBg skin={skin === 'lavande' && dark ? 'lavandeNuit' : skin} />
}

type Blob = { rgb: string; a: number; x: number; y: number; r: number; dx: number; dy: number; period: number; phase: number }

type BlobSkin = 'givre' | 'lavande' | 'lavandeNuit'
const BLOBS: Record<BlobSkin, { bg: string; blobs: Blob[]; warm: Blob }> = {
  givre: {
    bg: '#0e0f1a',
    blobs: [
      { rgb: '106,60,255', a: 0.55, x: 0.05, y: 0.08, r: 0.75, dx: 0.14, dy: 0.1, period: 26, phase: 0 },
      { rgb: '255,106,141', a: 0.38, x: 0.95, y: 0.45, r: 0.62, dx: -0.12, dy: 0.14, period: 32, phase: 1.7 },
      { rgb: '31,181,201', a: 0.34, x: 0.2, y: 1.0, r: 0.7, dx: 0.18, dy: -0.1, period: 29, phase: 3.1 },
    ],
    warm: { rgb: '255,70,100', a: 0.5, x: 0.9, y: 0.9, r: 0.85, dx: -0.1, dy: -0.08, period: 24, phase: 0.6 },
  },
  lavande: {
    bg: '#efeaff',
    blobs: [
      { rgb: '200,193,255', a: 0.95, x: 0.0, y: 0.3, r: 0.75, dx: 0.14, dy: 0.1, period: 26, phase: 0 },
      { rgb: '255,200,230', a: 0.9, x: 0.95, y: 0.05, r: 0.65, dx: -0.12, dy: 0.14, period: 32, phase: 1.7 },
      { rgb: '184,230,255', a: 0.9, x: 0.6, y: 1.0, r: 0.65, dx: 0.18, dy: -0.1, period: 29, phase: 3.1 },
    ],
    warm: { rgb: '255,170,170', a: 0.85, x: 0.9, y: 0.85, r: 0.8, dx: -0.1, dy: -0.08, period: 24, phase: 0.6 },
  },
  // Lavande sombre : mêmes taches, en lueurs discrètes sur un violet très foncé (lisible au lit, sans éblouir)
  lavandeNuit: {
    bg: '#15121f',
    blobs: [
      { rgb: '124,92,255', a: 0.34, x: 0.0, y: 0.3, r: 0.75, dx: 0.14, dy: 0.1, period: 26, phase: 0 },
      { rgb: '255,122,184', a: 0.2, x: 0.95, y: 0.05, r: 0.65, dx: -0.12, dy: 0.14, period: 32, phase: 1.7 },
      { rgb: '90,150,255', a: 0.18, x: 0.6, y: 1.0, r: 0.65, dx: 0.18, dy: -0.1, period: 29, phase: 3.1 },
    ],
    warm: { rgb: '255,80,120', a: 0.3, x: 0.9, y: 0.85, r: 0.8, dx: -0.1, dy: -0.08, period: 24, phase: 0.6 },
  },
}

const SCALE = 0.1 // l'image fait 1/10 de l'écran
const FRAME = 50 // ms entre deux images (20 par seconde suffisent pour une dérive lente)

function BlobBg({ skin }: { skin: BlobSkin }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const { bg, blobs, warm } = BLOBS[skin]
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    let w = 0, h = 0, raf = 0, last = 0
    let overTarget = fx.over ? 1 : 0
    let overMix = overTarget
    let pulse = 0
    const t0 = performance.now() - 8000 // départ au milieu du mouvement

    const resize = () => {
      w = Math.max(8, Math.ceil(innerWidth * SCALE))
      h = Math.max(8, Math.ceil(innerHeight * SCALE))
      canvas.width = w
      canvas.height = h
      draw(performance.now())
    }
    const blob = (b: Blob, t: number, alpha: number) => {
      if (alpha <= 0.005) return
      // va-et-vient doux (sinus) : comme l'« alternate » d'une animation CSS
      const k = (1 - Math.cos((t / b.period) * Math.PI * 2 + b.phase)) / 2
      const m = Math.max(w, h)
      const x = (b.x + b.dx * k) * w
      const y = (b.y + b.dy * k) * h
      const r = b.r * m * (0.94 + 0.12 * k)
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, `rgba(${b.rgb},${Math.min(1, alpha)})`)
      g.addColorStop(1, `rgba(${b.rgb},0)`)
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
    }
    function draw(now: number) {
      const t = (now - t0) / 1000
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, w, h)
      const boost = 1 + pulse * 0.6
      blobs.forEach((b, i) => blob(b, t, b.a * boost * (i === 2 ? 1 - overMix * 0.6 : 1)))
      blob(warm, t, warm.a * overMix * boost)
    }
    function frame(now: number) {
      raf = requestAnimationFrame(frame)
      if (now - last < FRAME) return
      const dt = Math.min(0.2, (now - last) / 1000)
      last = now
      pulse = Math.max(0, pulse - dt * 1.2)
      overMix += (overTarget - overMix) * Math.min(1, dt * 1.5)
      draw(now)
    }
    // pause quand l'appli est cachée ou qu'une feuille recouvre l'écran (comme le fond néon)
    const sync = () => {
      cancelAnimationFrame(raf)
      if (!document.hidden && !reduce && !document.querySelector('body > .sheet')) {
        last = performance.now()
        raf = requestAnimationFrame(frame)
      } else draw(performance.now())
    }
    const off = fx.on((e) => {
      if (e.type === 'spend') pulse = 1
      else overTarget = e.over ? 1 : 0
      if (reduce) { overMix = overTarget; draw(performance.now()) }
    })
    resize()
    sync()
    addEventListener('resize', resize)
    document.addEventListener('visibilitychange', sync)
    const mo = new MutationObserver(sync)
    mo.observe(document.body, { childList: true })
    return () => {
      off()
      cancelAnimationFrame(raf)
      removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', sync)
      mo.disconnect()
    }
  }, [skin])
  return <canvas ref={ref} className="skbg skbg-blobs" aria-hidden="true" />
}

function MosaicBg() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.classList.toggle('over', fx.over)
    let timer = 0
    const off = fx.on((e) => {
      if (e.type === 'spend') {
        el.classList.remove('pulse')
        void el.offsetWidth
        el.classList.add('pulse')
        clearTimeout(timer)
        timer = window.setTimeout(() => el.classList.remove('pulse'), 900)
      } else el.classList.toggle('over', e.over)
    })
    return () => { off(); clearTimeout(timer) }
  }, [])
  return (
    <div ref={ref} className="skbg skbg-mosaique" aria-hidden="true">
      <i className="mz-glow" />
      <i className="mz-lines" />
      <i className="mz-pix" />
    </div>
  )
}
