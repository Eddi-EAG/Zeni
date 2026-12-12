import '@fontsource-variable/bricolage-grotesque'
import '@fontsource/martian-mono/400.css'
import '@fontsource/martian-mono/600.css'
import '@fontsource/martian-mono/700.css'
import './lab.css'

/* ── Données de démo (centimes) ─────────────────────────── */
const DIM = 31
const TODAY = 12
const FREE = 128000
const PAST = [1800, 4200, 900, 2600, 0, 5100, 1200, 3300, 700, 2400, 6100]

class Budget {
  spentToday = 0
  listeners: (() => void)[] = []
  get spentBefore() { return PAST.reduce((a, b) => a + b, 0) }
  get daily() { return Math.floor((FREE - this.spentBefore) / (DIM - TODAY + 1)) }
  get left() { return this.daily - this.spentToday }
  get week() { return this.daily * 2 - this.spentToday }
  get month() { return FREE - this.spentBefore - this.spentToday }
  remainingAt(d: number) {
    let r = FREE
    for (let i = 1; i <= d; i++) r -= i < TODAY ? PAST[i - 1] ?? 0 : i === TODAY ? this.spentToday : 0
    return r
  }
  spend(c: number) { this.spentToday += c; this.listeners.forEach((f) => f()) }
  reset() { this.spentToday = 0; this.listeners.forEach((f) => f()) }
  on(f: () => void) { this.listeners.push(f) }
}

const fmtInt = (c: number) => new Intl.NumberFormat('fr-FR').format(Math.floor(Math.abs(c) / 100))
const dec = (c: number) => String(Math.abs(c) % 100).padStart(2, '0')
const eur0 = (c: number) => `${c < 0 ? '−' : ''}${fmtInt(c)} €`

/* ── Odomètre : les chiffres roulent ────────────────────── */
function odo(el: HTMLElement, text: string) {
  const sig = text.replace(/\d/g, '0')
  if (el.dataset.sig !== sig) {
    el.dataset.sig = sig
    el.innerHTML = ''
    for (const ch of text) {
      if (/\d/.test(ch)) {
        const col = document.createElement('span')
        col.className = 'col'
        col.innerHTML = '0123456789'.split('').map((d) => `<span>${d}</span>`).join('')
        el.appendChild(col)
      } else {
        const s = document.createElement('span')
        s.textContent = ch
        el.appendChild(s)
      }
    }
  }
  let i = 0
  for (const ch of text) {
    const node = el.children[i++] as HTMLElement
    if (/\d/.test(ch)) node.style.transform = `translateY(${-Number(ch)}em)`
  }
}

function bigNumber(cls = 'big') {
  const el = document.createElement('div')
  el.className = cls
  el.innerHTML = `<span class="sg"></span><span class="odo i"></span><span class="dec">,<span class="odo d"></span></span><span class="cur">€</span>`
  const set = (c: number) => {
    el.classList.toggle('over', c < 0)
    el.querySelector<HTMLElement>('.sg')!.textContent = c < 0 ? '−' : ''
    odo(el.querySelector<HTMLElement>('.odo.i')!, fmtInt(c))
    odo(el.querySelector<HTMLElement>('.odo.d')!, dec(c))
  }
  return { el, set }
}

/* ── Squelette commun d'un téléphone ───────────────────── */
function phone(id: string, opts: { hero?: boolean; label?: string } = {}) {
  const root = document.getElementById(id)!
  const canvas = document.createElement('canvas')
  canvas.className = 'bg'
  root.appendChild(canvas)
  const ui = document.createElement('div')
  ui.className = 'ui'
  ui.innerHTML = `<div class="brand">zeni</div>`
  root.appendChild(ui)
  const b = new Budget()
  const big = bigNumber()
  if (opts.hero !== false) {
    const label = document.createElement('div')
    label.className = 'label'
    label.textContent = opts.label ?? 'Tu peux encore dépenser aujourd’hui'
    ui.append(label, big.el)
    const pair = document.createElement('div')
    pair.className = 'pair'
    pair.innerHTML = `<div><div class="k">Cette semaine</div><div class="v w"></div></div><div><div class="k">Ce mois</div><div class="v m"></div></div>`
    ui.appendChild(pair)
  }
  const slot = document.createElement('div')
  ui.appendChild(slot)
  const spacer = document.createElement('div')
  spacer.className = 'spacer'
  ui.appendChild(spacer)
  const btn = document.createElement('button')
  btn.className = 'btn'
  btn.textContent = 'Dépenser 12 €'
  btn.onclick = () => { b.spend(1200); navigator.vibrate?.(18) }
  const reset = document.createElement('button')
  reset.className = 'reset'
  reset.textContent = 'Remettre à zéro'
  reset.onclick = () => b.reset()
  ui.append(btn, reset)

  const sync = () => {
    big.set(b.left)
    const w = ui.querySelector('.w'); if (w) w.textContent = eur0(b.week)
    const m = ui.querySelector('.m'); if (m) m.textContent = eur0(b.month)
    btn.classList.toggle('over', b.left < 0)
  }
  b.on(sync)
  sync()

  const ctx = canvas.getContext('2d')!
  const W = 300, H = 610
  const dpr = Math.min(devicePixelRatio || 1, 2)
  canvas.width = W * dpr
  canvas.height = H * dpr
  ctx.scale(dpr, dpr)
  return { root, ui, slot, b, ctx, W, H, big }
}

function loop(draw: (t: number, dt: number) => void) {
  let last = performance.now()
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  const f = (t: number) => {
    const dt = Math.max(0, Math.min(0.05, (t - last) / 1000))
    last = t
    draw(t / 1000, dt)
    if (!reduce) requestAnimationFrame(f)
  }
  requestAnimationFrame(f)
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const MINT = '77,255,180', PINK = '255,79,154', CYAN = '70,230,255', AMBER = '255,200,87'

function grid(ctx: CanvasRenderingContext2D, W: number, H: number, cell: number, off = 0, a = 0.07) {
  ctx.lineWidth = 1
  for (let x = -(off % cell); x < W; x += cell) {
    ctx.strokeStyle = `rgba(150,130,230,${a})`
    ctx.beginPath(); ctx.moveTo(Math.round(x) + .5, 0); ctx.lineTo(Math.round(x) + .5, H); ctx.stroke()
  }
  for (let y = 0; y < H; y += cell) {
    ctx.strokeStyle = `rgba(150,130,230,${a})`
    ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(W, y + .5); ctx.stroke()
  }
}

function glowStroke(ctx: CanvasRenderingContext2D, rgb: string, width: number, alpha = 1) {
  ctx.strokeStyle = `rgba(${rgb},${0.18 * alpha})`; ctx.lineWidth = width * 5; ctx.stroke()
  ctx.strokeStyle = `rgba(${rgb},${0.45 * alpha})`; ctx.lineWidth = width * 2.2; ctx.stroke()
  ctx.strokeStyle = `rgba(${rgb},${alpha})`; ctx.lineWidth = width; ctx.stroke()
}

/* ═══ A · Salle des marchés ═════════════════════════════ */
{
  const p = phone('ticker')
  const tape = document.createElement('div')
  tape.className = 'tape'
  const items = [['Courses', -2400, 'dn'], ['Salaire', 165000, 'up'], ['Resto & bars', -4000, 'dn'], ['LEP', 10000, 'sv'], ['Transport', -1690, 'dn'], ['Ciné', -1150, 'dn']] as const
  const html = (list: readonly (readonly [string, number, string])[]) =>
    list.map(([n, c, k]) => `<span class="${k}">${n} ${c < 0 ? '▼' : '▲'} ${c < 0 ? '−' : '+'}${fmtInt(c)},${dec(c)}</span>`).join('')
  let list = [...items] as (readonly [string, number, string])[]
  tape.innerHTML = `<div class="tape-in">${html(list)}${html(list)}</div>`
  p.slot.appendChild(tape)
  p.b.on(() => {
    if (p.b.spentToday === 0) list = [...items]
    else list = [['Dépense', -1200, 'dn'] as const, ...list].slice(0, 8)
    tape.innerHTML = `<div class="tape-in">${html(list)}${html(list)}</div>`
    tape.classList.remove('flash'); void tape.offsetWidth; tape.classList.add('flash')
  })

  const top = 300, bottom = 515, left = 20, right = 280
  const X = (d: number) => left + (d / DIM) * (right - left)
  const Y = (r: number) => top + (1 - r / FREE) * (bottom - top)
  let shown = p.b.remainingAt(TODAY)
  let reveal = 0
  loop((t, dt) => {
    const { ctx, W, H } = p
    ctx.clearRect(0, 0, W, H)
    grid(ctx, W, H, 26, t * 6, 0.06)
    reveal = Math.min(1, reveal + dt / 1.6)
    const ease = 1 - Math.pow(1 - reveal, 3)
    shown = lerp(shown, p.b.remainingAt(TODAY), 0.08)

    // ligne idéale
    ctx.setLineDash([4, 6]); ctx.beginPath(); ctx.moveTo(X(0), Y(FREE)); ctx.lineTo(X(DIM), Y(0))
    ctx.strokeStyle = 'rgba(163,156,196,.35)'; ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([])
    ctx.fillStyle = 'rgba(163,156,196,.6)'; ctx.font = '11px "Bricolage Grotesque Variable"'; ctx.fillText('rythme idéal', X(DIM) - 64, Y(0) - 8)

    // courbe réelle, dessinée progressivement à l'ouverture
    const lastD = TODAY * ease
    const pts: [number, number][] = []
    for (let d = 0; d <= Math.floor(lastD); d++) pts.push([X(d), Y(d === TODAY ? shown : p.b.remainingAt(d))])
    const over = p.b.left < 0
    const rgb = over ? PINK : MINT
    // zone sous la courbe
    ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    const lx = pts[pts.length - 1][0]
    ctx.lineTo(lx, bottom); ctx.lineTo(X(0), bottom); ctx.closePath()
    const g = ctx.createLinearGradient(0, top, 0, bottom); g.addColorStop(0, `rgba(${rgb},.16)`); g.addColorStop(1, `rgba(${rgb},0)`)
    ctx.fillStyle = g; ctx.fill()
    ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.lineJoin = 'round'
    glowStroke(ctx, rgb, 1.8)

    if (reveal >= 1) {
      // projection au rythme actuel
      const spent = FREE - shown
      const pace = spent / TODAY
      const endR = FREE - pace * DIM
      ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(X(TODAY), Y(shown)); ctx.lineTo(X(DIM), Y(Math.max(endR, -FREE * 0.15)))
      ctx.strokeStyle = `rgba(${endR < 0 ? PINK : CYAN},.7)`; ctx.lineWidth = 1.2; ctx.stroke(); ctx.setLineDash([])
      ctx.fillStyle = `rgba(${endR < 0 ? PINK : CYAN},.9)`; ctx.font = '600 11px "Martian Mono"'
      ctx.fillText(`fin du mois ≈ ${eur0(endR)}`, X(TODAY) + 8, Math.min(bottom + 16, Y(Math.max(endR, -FREE * 0.15)) + 18))
      // point en direct
      const hx = X(TODAY), hy = Y(shown), pulse = 0.5 + 0.5 * Math.sin(t * 3)
      ctx.fillStyle = `rgba(${rgb},${0.25 * pulse})`; ctx.beginPath(); ctx.arc(hx, hy, 7 + pulse * 6, 0, 7); ctx.fill()
      ctx.fillStyle = `rgb(${rgb})`; ctx.beginPath(); ctx.arc(hx, hy, 3, 0, 7); ctx.fill()
      ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(W, hy); ctx.strokeStyle = `rgba(${rgb},.35)`; ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([])
    }
  })
}

/* ═══ B · Horizon ═══════════════════════════════════════ */
{
  const p = phone('horizon')
  let phase = 0, boost = 0, overMix = 0, pulse = 0
  p.b.on(() => { boost += 2.2; pulse = 1 })
  loop((t, dt) => {
    const { ctx, W, H } = p
    ctx.clearRect(0, 0, W, H)
    const hor = H * 0.6
    overMix = lerp(overMix, p.b.left < 0 ? 1 : 0, 0.05)
    const mix = (a: number[], b: number[]) => a.map((v, i) => Math.round(lerp(v, b[i], overMix))).join(',')
    const rgb = mix([77, 255, 180], [255, 79, 154])
    boost *= Math.pow(0.25, dt)
    pulse *= Math.pow(0.1, dt)
    phase += dt * (0.35 + boost)

    // ciel : halo derrière l'horizon
    const sky = ctx.createRadialGradient(W / 2, hor, 10, W / 2, hor, W * 0.9)
    sky.addColorStop(0, `rgba(${rgb},${0.22 + pulse * 0.2})`); sky.addColorStop(1, 'rgba(13,10,28,0)')
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, hor)
    // sol
    ctx.fillStyle = 'rgba(8,6,18,.9)'; ctx.fillRect(0, hor, W, H - hor)
    const N = 14
    for (let i = 0; i < N; i++) {
      const pp = ((i + (phase % 1)) / N)
      const y = hor + (H - hor) * pp * pp
      ctx.strokeStyle = `rgba(${rgb},${0.08 + 0.5 * pp})`; ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke()
    }
    for (let j = -10; j <= 10; j++) {
      ctx.beginPath(); ctx.moveTo(W / 2 + j * 5, hor); ctx.lineTo(W / 2 + j * 70, H)
      const gl = ctx.createLinearGradient(0, hor, 0, H); gl.addColorStop(0, `rgba(${rgb},0)`); gl.addColorStop(1, `rgba(${rgb},.55)`)
      ctx.strokeStyle = gl; ctx.lineWidth = 1; ctx.stroke()
    }
    // ligne d'horizon
    ctx.beginPath(); ctx.moveTo(0, hor); ctx.lineTo(W, hor); glowStroke(ctx, rgb, 1.5 + pulse * 1.5)
    // brume de vitesse
    ctx.fillStyle = `rgba(${rgb},${Math.min(0.12, boost * 0.04)})`; ctx.fillRect(0, hor, W, H - hor)
  })
}

/* ═══ C · Réacteur ══════════════════════════════════════ */
{
  const p = phone('reactor', { hero: false })
  const center = document.createElement('div')
  center.className = 'reactor-center'
  const big = bigNumber()
  const sub = document.createElement('div'); sub.className = 'sub'
  const box = document.createElement('div'); box.append(big.el, sub)
  center.appendChild(box)
  p.root.appendChild(center); center.style.zIndex = '2'
  const sync = () => { big.set(p.b.left); sub.textContent = `sur ${fmtInt(p.b.daily)},${dec(p.b.daily)} € aujourd’hui` }
  p.b.on(sync); sync()

  const cx = 150, cy = 233, R = 104
  let shown = 0
  type Spark = { x: number; y: number; vx: number; vy: number; life: number }
  const sparks: Spark[] = []
  const flows = Array.from({ length: 26 }, (_, i) => ({ a: i / 26, s: 0.06 + Math.random() * 0.05 }))
  let flicker = 0
  p.b.on(() => {
    const f = Math.max(0, Math.min(1, p.b.left / p.b.daily))
    const ang = -Math.PI / 2 + f * Math.PI * 2
    for (let i = 0; i < 34; i++) {
      const a = ang + (Math.random() - 0.5) * 0.6, v = 40 + Math.random() * 120
      sparks.push({ x: cx + Math.cos(ang) * R, y: cy + Math.sin(ang) * R, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, life: 1 })
    }
    flicker = 1
  })
  loop((t, dt) => {
    const { ctx, W, H } = p
    ctx.clearRect(0, 0, W, H)
    // trame de points
    ctx.fillStyle = 'rgba(150,130,230,.16)'
    for (let x = 9; x < W; x += 18) for (let y = 9; y < H; y += 18) ctx.fillRect(x, y, 1.2, 1.2)
    const target = Math.max(0, Math.min(1, p.b.left / p.b.daily))
    shown = lerp(shown, target, 0.07)
    const over = p.b.left < 0
    const rgb = over ? PINK : shown > 0.35 ? MINT : shown > 0.15 ? AMBER : PINK
    flicker *= Math.pow(0.05, dt)
    const fl = flicker > 0.05 ? (Math.random() < 0.5 ? 0.35 : 1) : 1

    // graduations
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2 - Math.PI / 2, r1 = R + 16, r2 = R + (i % 4 ? 20 : 25)
      ctx.strokeStyle = `rgba(163,156,196,${i % 4 ? 0.2 : 0.45})`; ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); ctx.stroke()
    }
    // piste
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(150,130,230,.12)'; ctx.lineWidth = 10; ctx.stroke()
    if (over) {
      ctx.setLineDash([6, 8]); ctx.lineDashOffset = -t * 30
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); glowStroke(ctx, PINK, 3, 0.6 + 0.4 * Math.sin(t * 6)); ctx.setLineDash([])
    } else if (shown > 0.002) {
      const end = -Math.PI / 2 + shown * Math.PI * 2
      ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, end); ctx.lineCap = 'round'; glowStroke(ctx, rgb, 4, fl); ctx.lineCap = 'butt'
      // énergie qui circule dans l'anneau
      for (const f of flows) {
        f.a = (f.a + f.s * dt) % 1
        if (f.a > shown) continue
        const a = -Math.PI / 2 + f.a * Math.PI * 2
        ctx.fillStyle = `rgba(255,255,255,${0.7 * fl})`; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * R, cy + Math.sin(a) * R, 1.4, 0, 7); ctx.fill()
      }
    }
    // étincelles
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]
      s.vy += 260 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt * 1.3
      if (s.life <= 0) { sparks.splice(i, 1); continue }
      ctx.strokeStyle = `rgba(${over ? PINK : AMBER},${s.life})`; ctx.lineWidth = 1.5
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 0.03, s.y - s.vy * 0.03); ctx.stroke()
    }
  })
}

/* ═══ D · Enseigne ══════════════════════════════════════ */
{
  const p = phone('sign', { hero: false })
  const wrap = document.createElement('div')
  wrap.className = 'sign-wrap'
  wrap.style.zIndex = '2'
  wrap.innerHTML = `<div class="tube"></div><div class="tube-caption">à dépenser aujourd’hui</div><div class="tube reflect" aria-hidden="true"></div>`
  p.root.appendChild(wrap)
  const tubes = wrap.querySelectorAll<HTMLElement>('.tube')
  const write = () => {
    const c = p.b.left
    tubes.forEach((el) => {
      el.innerHTML = `${c < 0 ? '−' : ''}${fmtInt(c)}<small>,${dec(c)} €</small>`
      el.classList.toggle('over', c < 0)
    })
  }
  const buzz = () => { tubes.forEach((el) => { el.classList.remove('buzz'); void el.offsetWidth; el.classList.add('buzz') }) }
  write(); buzz()
  p.b.on(() => { buzz(); setTimeout(write, 120) })

  // mur : texture de bruit statique, générée une fois
  const wall = document.createElement('canvas'); wall.width = 300; wall.height = 610
  const wctx = wall.getContext('2d')!
  const img = wctx.createImageData(300, 610)
  for (let i = 0; i < img.data.length; i += 4) {
    const n = 16 + Math.random() * 14
    img.data[i] = n; img.data[i + 1] = n * 0.8; img.data[i + 2] = n * 1.7; img.data[i + 3] = 255
  }
  wctx.putImageData(img, 0, 0)
  // joints de briques discrets
  wctx.strokeStyle = 'rgba(0,0,0,.6)'; wctx.lineWidth = 2
  for (let y = 0; y < 330; y += 22) {
    wctx.beginPath(); wctx.moveTo(0, y + .5); wctx.lineTo(300, y + .5); wctx.stroke()
    for (let x = (y / 22) % 2 ? 0 : 30; x < 300; x += 60) { wctx.beginPath(); wctx.moveTo(x + .5, y); wctx.lineTo(x + .5, y + 22); wctx.stroke() }
  }
  let mixOver = 0
  loop((t) => {
    const { ctx, W, H } = p
    ctx.drawImage(wall, 0, 0)
    mixOver = lerp(mixOver, p.b.left < 0 ? 1 : 0, 0.06)
    const rgb = [77 + (255 - 77) * mixOver, 255 - (255 - 79) * mixOver, 180 - (180 - 154) * mixOver].map(Math.round).join(',')
    const hum = 0.92 + 0.08 * Math.sin(t * 50) * Math.sin(t * 3.1)
    // lumière projetée sur le mur
    const spill = ctx.createRadialGradient(150, 190, 10, 150, 190, 220)
    spill.addColorStop(0, `rgba(${rgb},${0.28 * hum})`); spill.addColorStop(1, 'rgba(13,10,28,0)')
    ctx.fillStyle = spill; ctx.fillRect(0, 0, W, H)
    // sol brillant
    const floorY = 330
    const fl = ctx.createLinearGradient(0, floorY, 0, H); fl.addColorStop(0, 'rgba(10,8,20,.85)'); fl.addColorStop(1, 'rgba(5,4,10,1)')
    ctx.fillStyle = fl; ctx.fillRect(0, floorY, W, H - floorY)
    const fs = ctx.createRadialGradient(150, floorY, 5, 150, floorY, 180)
    fs.addColorStop(0, `rgba(${rgb},${0.18 * hum})`); fs.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = fs; ctx.fillRect(0, floorY, W, 200)
    ctx.fillStyle = `rgba(${rgb},.25)`; ctx.fillRect(0, floorY, W, 1)
  })
}
