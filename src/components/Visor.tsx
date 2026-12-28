/**
 * Visor da linha: quando a bola cai rente à fita, uma janela com vista de cima dá zoom no ponto da
 * queda e mostra se ela foi dentro ou fora (e por quanto). Desenho 2D em metros da quadra, com a mesma
 * conta da regra (lineGap), então o visor nunca contradiz o ponto.
 */
import { useEffect, useRef } from 'react'
import { BALL_R, COURT, LINE_W } from '../game/constants'
import { lineGap } from '../game/geom'
import { session } from '../game/session'
import { useHud } from '../game/store'

/** queda da bola + zoom, e quando sai o resultado (s) */
const ZOOM = 1.05
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

/** grãos fixos no chão (m, em volta da queda) */
const GRAOS = Array.from({ length: 420 }, (_, i) => {
  const r = (k: number) => { const v = Math.sin((i + 1) * k) * 43758.5453; return v - Math.floor(v) }
  return [(r(12.9898) - 0.5) * 7, (r(78.233) - 0.5) * 7, 0.008 + r(37.719) * 0.02, r(4.581) > 0.5] as const
})

function draw(c: CanvasRenderingContext2D, S: number, t: number, bx: number, bz: number, ax: [number, number, number, number]) {
  const { halfW, halfD } = COURT
  // ponto da linha mais perto da bola
  let lx = clamp(bx, -halfW, halfW), lz = clamp(bz, -halfD, halfD)
  if (Math.abs(bx) < halfW && Math.abs(bz) < halfD) {
    if (halfW - Math.abs(bx) < halfD - Math.abs(bz)) lx = Math.sign(bx) * halfW
    else lz = Math.sign(bz) * halfD
  }
  const k = clamp(t / ZOOM, 0, 1), e = k * k * (3 - 2 * k)
  const span = 5 * Math.pow(1.15 / 5, e) // metros na janela
  const cx = lx + (bx - lx) * (0.5 + 0.2 * e), cz = lz + (bz - lz) * (0.5 + 0.2 * e)
  const [rx, rz, fx, fz] = ax
  const px = S / span

  c.setTransform(1, 0, 0, 1, 0, 0)
  c.fillStyle = '#c9a468'; c.fillRect(0, 0, S, S)
  // mundo → tela: direita e "para cima" da câmera da partida
  c.setTransform(rx * px, -fx * px, rz * px, -fz * px, S / 2 - (cx * rx + cz * rz) * px, S / 2 + (cx * fx + cz * fz) * px)
  c.fillStyle = '#e6cb94'; c.fillRect(-halfW, -halfD, halfW * 2, halfD * 2)
  for (const [x, z, r, dark] of GRAOS) {
    c.fillStyle = dark ? 'rgba(110,78,36,.35)' : 'rgba(255,244,214,.5)'
    c.beginPath(); c.arc(lx + x, lz + z, r, 0, 7); c.fill()
  }
  c.lineWidth = LINE_W; c.strokeStyle = '#1b49c4'
  c.strokeRect(-halfW, -halfD, halfW * 2, halfD * 2)

  // bola caindo: sombra encosta nela no instante da queda
  const h = Math.pow(1 - k, 2) * 2.2, r = BALL_R * (1 + h * 0.35)
  const ox = (rx * 0.35 - fx * 0.35) * h, oz = (rz * 0.35 - fz * 0.35) * h
  c.fillStyle = `rgba(50,30,8,${0.5 - 0.12 * h})`
  c.beginPath(); c.arc(bx + ox * 0.6, bz + oz * 0.6, BALL_R * 1.04, 0, 7); c.fill()
  c.save()
  c.translate(bx - ox * 0.4, bz - oz * 0.4); c.rotate(h * 2.5)
  c.beginPath(); c.arc(0, 0, r, 0, 7); c.clip()
  c.fillStyle = '#ffcf24'; c.fillRect(-r, -r, r * 2, r * 2)
  c.strokeStyle = '#1c5cd8'; c.lineWidth = r * 0.42
  for (let i = 0; i < 3; i++) { c.rotate((Math.PI * 2) / 3); c.beginPath(); c.arc(r * 0.95, 0, r * 0.75, 2, 4.4); c.stroke() }
  const sh = c.createRadialGradient(0, 0, r * 0.3, 0, 0, r)
  sh.addColorStop(0, 'rgba(255,255,255,.25)'); sh.addColorStop(0.6, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,.4)')
  c.fillStyle = sh; c.fillRect(-r, -r, r * 2, r * 2)
  c.restore()

  if (k < 1) return
  // resultado: contorno da bola na cor da decisão e, fora, a distância até a fita
  const p = clamp((t - ZOOM) / 0.25, 0, 1), gap = lineGap(bx, bz), col = gap <= 0 ? '#16c257' : '#ff2f2f'
  c.strokeStyle = col; c.lineWidth = 0.016
  c.beginPath(); c.arc(bx, bz, BALL_R + 0.008 + (1 - p) * 0.12, 0, 7); c.stroke()
  if (gap > 0.01) {
    const dx = bx - lx, dz = bz - lz, d = Math.hypot(dx, dz) || 1, a = d - BALL_R
    c.setLineDash([0.03, 0.02]); c.lineWidth = 0.012
    c.beginPath(); c.moveTo(lx + (dx / d) * (a - gap), lz + (dz / d) * (a - gap)); c.lineTo(lx + (dx / d) * a, lz + (dz / d) * a); c.stroke()
    c.setLineDash([])
  }
}

export function Visor() {
  const v = useHud((h) => h.visor)
  const cv = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = cv.current, c = el?.getContext('2d')
    if (!v || !el || !c) return
    // mesma orientação da câmera, arredondada para o eixo mais próximo (a linha fica reta na janela)
    const w = session.view
    const ax: [number, number, number, number] = Math.abs(w.fx) > Math.abs(w.fz)
      ? [0, Math.sign(w.fx), Math.sign(w.fx), 0]
      : [-Math.sign(w.fz || -1), 0, 0, Math.sign(w.fz || -1)]
    const t0 = performance.now()
    let raf = 0
    const tick = () => {
      const t = (performance.now() - t0) / 1000
      draw(c, el.width, t, v.x, v.z, ax)
      if (t < ZOOM + 0.4) raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [v])
  if (!v) return null
  const gap = lineGap(v.x, v.z), dentro = gap <= 0
  // a bola ainda encosta na fita enquanto a sobra é menor que o diâmetro dela mais a largura da fita
  const folga = -gap - BALL_R * 2 - LINE_W
  const cm = (m: number) => `${Math.max(1, Math.round(m * 100))} cm`
  return (
    <div key={v.id} className="menu-in pointer-events-none absolute right-5 top-24 w-[270px] overflow-hidden rounded-2xl bg-[#0a1428] text-white shadow-2xl ring-2 ring-white/40 baixa:left-[max(1rem,env(safe-area-inset-left))] baixa:right-auto baixa:top-12 baixa:w-[150px] baixa:rounded-xl">
      <canvas ref={cv} width={540} height={540} className="block aspect-square w-full" />
      <div className="visor-res flex items-center justify-between px-3 py-2 baixa:px-2 baixa:py-1" style={{ background: dentro ? '#0f9d47' : '#d92626', animationDelay: `${ZOOM}s` }}>
        <span className="arcade-text text-2xl baixa:text-sm">{dentro ? 'DENTRO' : 'FORA'}</span>
        <span className="text-right text-sm font-black leading-tight baixa:text-[10px]">{!dentro ? `por ${cm(gap)}` : folga > 0 ? `por ${cm(folga)}` : 'tocou a linha'}</span>
      </div>
    </div>
  )
}
