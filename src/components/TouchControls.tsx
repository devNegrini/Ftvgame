/**
 * Controles de toque da partida (celular): analógico virtual que nasce onde o polegar encosta, na
 * metade esquerda, e à direita ATACAR, DEFENDER e um botão que muda com a jogada (game/touchPad).
 */
import { Icon } from './Icons'
import { useEffect, useRef, useState, type PointerEvent as RPE, type RefObject } from 'react'
import { touchButton, touchStick } from '../game/input'
import { PAD_CTX, padDown, padUp, resetPad, tickPad, type PadAction, type PadCtx } from '../game/touchPad'
import { useHud, CAM_KEY, CAM_MODES, savePref } from '../game/store'
import { session } from '../game/session'
import { enterLandscape, isTouch } from '../game/touch'
import { togglePause } from './HUD'

const R = 46 // curso do analógico (px)
const DEAD = 0.14

/** solta tudo se o sistema tirar o dedo de nós sem avisar (gesto do Safari, troca de aba, ligação) */
function useLost(release: () => void) {
  const f = useRef(release)
  f.current = release
  useEffect(() => {
    const on = () => f.current()
    const vis = () => { if (document.hidden) on() }
    addEventListener('blur', on); addEventListener('pagehide', on); document.addEventListener('visibilitychange', vis)
    return () => { removeEventListener('blur', on); removeEventListener('pagehide', on); document.removeEventListener('visibilitychange', vis) }
  }, [])
}

function Stick() {
  const area = useRef<HTMLDivElement>(null)
  const base = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  const id = useRef<number | null>(null)
  const o = useRef({ x: 0, y: 0 })
  // sem os gestos do navegador em cima do analógico (voltar pela borda, lupa, rolagem)
  useEffect(() => {
    const el = area.current
    if (!el) return
    const stop = (e: TouchEvent) => { if (e.cancelable) e.preventDefault() }
    el.addEventListener('touchstart', stop, { passive: false })
    el.addEventListener('touchmove', stop, { passive: false })
    return () => { el.removeEventListener('touchstart', stop); el.removeEventListener('touchmove', stop) }
  }, [])
  const move = (e: RPE) => {
    if (id.current !== e.pointerId || !area.current) return
    let ex = e.clientX - o.current.x, ey = e.clientY - o.current.y
    // o centro segue o dedo que passou do curso: inverter a direção responde na hora
    const far = Math.hypot(ex, ey)
    if (far > R) {
      const k = (far - R) / far
      o.current.x += ex * k; o.current.y += ey * k
      ex -= ex * k; ey -= ey * k
    }
    // perto da borda da tela sobra pouco espaço: ali um movimento curto já vale o curso inteiro
    const r = area.current.getBoundingClientRect()
    const left = Math.max(16, Math.min(R, o.current.x - r.left - 4)), down = Math.max(16, Math.min(R, r.bottom - o.current.y - 4))
    let dx = ex / (ex < 0 ? left : R), dy = ey / (ey > 0 ? down : R)
    const m = Math.hypot(dx, dy)
    if (m > 1) { dx /= m; dy /= m }
    if (knob.current) knob.current.style.transform = `translate(${dx * R}px, ${dy * R}px)`
    const n = Math.min(1, m)
    if (n < DEAD) touchStick(0, 0)
    else { const k = (n - DEAD) / (1 - DEAD) / n; touchStick(dx * k, -dy * k) }
  }
  const down = (e: RPE) => {
    if (!area.current || !base.current) return
    // (o último dedo manda: um "soltar" perdido não deixa o analógico preso)
    id.current = e.pointerId
    try { area.current.setPointerCapture(e.pointerId) } catch { /* o dedo já saiu */ }
    const r = area.current.getBoundingClientRect()
    // o centro é onde o dedo encostou: tocar nunca move o jogador. Só o desenho é que não sai da tela
    o.current = { x: e.clientX, y: e.clientY }
    base.current.style.left = `${Math.max(R + 6, e.clientX - r.left)}px`
    base.current.style.top = `${Math.min(r.height - R - 6, e.clientY - r.top)}px`
    base.current.style.opacity = '1'
    if (knob.current) knob.current.style.transform = ''
    touchStick(0, 0)
  }
  const release = () => {
    id.current = null
    touchStick(0, 0)
    if (knob.current) knob.current.style.transform = ''
    if (base.current) { base.current.style.opacity = '.3'; base.current.style.left = ''; base.current.style.top = '' }
  }
  const up = (e: RPE) => { if (id.current === e.pointerId) release() }
  useLost(release)
  return (
    <div ref={area} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onContextMenu={(e) => e.preventDefault()}
      className="pointer-events-auto absolute bottom-0 left-0 top-[20%] w-[45%]" style={{ touchAction: 'none' }}>
      <div ref={base} className="pointer-events-none absolute left-[calc(78px+env(safe-area-inset-left))] top-[calc(100%-72px)] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/40 bg-black/25"
        style={{ width: R * 2, height: R * 2, opacity: 0.3 }}>
        <div ref={knob} className="absolute left-1/2 top-1/2 -ml-[22px] -mt-[22px] h-11 w-11 rounded-full bg-white/80 shadow-lg" />
      </div>
    </div>
  )
}

const COLOR: Record<PadAction, string> = { atk: '#e11d48', def: '#2563eb', esp: '#d97706' }

function Btn({ a, label, hot, ready, size, pos, ring }: {
  a: PadAction; label: string; hot: boolean; ready?: boolean; size: number; pos: { right: number; bottom: number }; ring?: RefObject<HTMLDivElement>
}) {
  const [on, setOn] = useState(false)
  const id = useRef<number | null>(null)
  const down = (e: RPE) => {
    if (id.current !== null) padUp(a) // "soltar" que não chegou
    id.current = e.pointerId
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* o dedo já saiu */ }
    setOn(true); padDown(a)
    navigator.vibrate?.(8)
  }
  const up = (e: RPE) => {
    if (id.current !== e.pointerId) return
    id.current = null
    setOn(false); padUp(a)
  }
  useLost(() => { if (id.current !== null) { id.current = null; setOn(false); padUp(a) } })
  // a área de toque passa um pouco do desenho: o polegar não precisa olhar
  const pad = 7
  return (
    <div role="button" aria-label={label} onPointerDown={down} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onContextMenu={(e) => e.preventDefault()}
      className="pointer-events-auto absolute" style={{ width: size + pad * 2, height: size + pad * 2, right: `calc(${pos.right - pad}px + env(safe-area-inset-right))`, bottom: pos.bottom - pad, touchAction: 'none' }}>
      {ring && <div ref={ring} className="absolute rounded-full" style={{ inset: pad - 5, opacity: 0 }} />}
      <div className={`absolute flex items-center justify-center rounded-full border-2 font-black text-white transition-[transform,opacity] duration-100 ${on ? 'scale-90 brightness-125' : ''} ${ready ? 'pad-now' : ''}`}
        style={{ inset: pad, background: ready ? '#16a34a' : COLOR[a], opacity: on || hot ? 0.95 : 0.55, borderColor: hot ? '#fff' : 'rgba(255,255,255,.45)', fontSize: Math.max(7.5, Math.min(size * 0.17, (size * 1.22) / label.length)), boxShadow: hot ? `0 0 16px ${ready ? '#4ade80' : COLOR[a]}` : 'none' }}>
        {label}
      </div>
    </div>
  )
}

/** CURTO: um toque arma, outro desarma; aceso enquanto o próximo ataque vai sair curto */
function ShortBtn({ on, hot, size, pos }: { on: boolean; hot: boolean; size: number; pos: { right: number; bottom: number } }) {
  const pad = 6
  return (
    <div role="button" aria-label="Ataque curto" aria-pressed={on} onContextMenu={(e) => e.preventDefault()}
      onPointerDown={() => { touchButton('short', true); touchButton('short', false); navigator.vibrate?.(8) }}
      className="pointer-events-auto absolute" style={{ width: size + pad * 2, height: size + pad * 2, right: `calc(${pos.right - pad}px + env(safe-area-inset-right))`, bottom: pos.bottom - pad, touchAction: 'none' }}>
      <div className="absolute flex items-center justify-center rounded-full border-2 font-black active:scale-90"
        style={{ inset: pad, background: on ? '#fde047' : '#475569', color: on ? '#111' : '#fff', opacity: on || hot ? 0.95 : 0.5, borderColor: on ? '#fff' : 'rgba(255,255,255,.45)', fontSize: Math.max(8, size * 0.2), boxShadow: on ? '0 0 14px #fde047' : 'none' }}>
        CURTO
      </div>
    </div>
  )
}

/** botões da partida: leem o momento do jogo a cada quadro e só redesenham quando ele muda */
function Pad({ h }: { h: number }) {
  const [v, setV] = useState<{ ctx: PadCtx; ready: boolean; short: boolean }>({ ctx: 'livre', ready: false, short: false })
  const ring = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0, key = ''
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const s = tickPad()
      const k = s.ctx + s.ready + s.short
      if (k !== key) { key = k; setV({ ctx: s.ctx, ready: s.ready, short: s.short }) }
      if (ring.current) {
        ring.current.style.opacity = s.charge > 0.02 ? '1' : '0'
        ring.current.style.background = `conic-gradient(${s.charge > 0.85 ? '#f87171' : '#fde047'} ${s.charge * 360}deg, rgba(0,0,0,.35) 0)`
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])
  const c = PAD_CTX[v.ctx]
  // carreira antes de 1992: a recepção não pode voltar direto, o botão vira passe
  const old = (session.g?.rules.minTouches ?? 1) > 1
  // tudo proporcional à altura útil: no Safari deitado sobram uns 270 px com a barra de abas
  const u = Math.max(58, Math.min(90, h * 0.235))
  const big = u * 1.14, low = Math.max(8, h * 0.035)
  return (
    <>
      <Btn a="atk" label={old && v.ctx === 'recepcao' ? 'PASSAR' : c.label.atk} hot={c.hot === 'atk'} size={big} pos={{ right: 12, bottom: low }} ring={ring} />
      <Btn a="def" label={c.label.def} hot={c.hot === 'def'} ready={v.ready} size={u} pos={{ right: 12 + big + 14, bottom: low }} />
      <Btn a="esp" label={c.label.esp} hot={false} size={u * 0.8} pos={{ right: 12 + big * 0.16, bottom: low + big + 14 }} />
      {!session.g?.alt && <ShortBtn on={v.short} hot={v.ctx === 'ataque' || v.ctx === 'segunda' || v.ctx === 'parceiro'} size={u * 0.72} pos={{ right: 12 + big + 14 + u * 0.14, bottom: low + u + 16 }} />}
    </>
  )
}

const round = 'pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full bg-black/40 text-base text-white active:scale-90 baixa:h-9 baixa:w-9 baixa:text-xs'

export function TouchControls() {
  const paused = useHud((h) => h.paused), over = useHud((h) => h.phase === 'over'), net = useHud((h) => h.net)
  const [tall, setTall] = useState(() => innerHeight > innerWidth)
  const [h, setH] = useState(() => innerHeight)
  useEffect(() => {
    const on = () => { setTall(innerHeight > innerWidth); setH(innerHeight) }
    addEventListener('resize', on)
    return () => { removeEventListener('resize', on); resetPad() }
  }, [])
  const hidden = !isTouch || paused || over
  useEffect(() => { if (hidden || tall) resetPad() }, [hidden, tall])
  // em pé a quadra não cabe: pausa até virar (no online a partida é de todos, só avisa)
  useEffect(() => { if (isTouch && tall && net === 'off' && !over && !useHud.getState().paused) togglePause() }, [tall, net, over])
  if (!isTouch) return null
  if (tall && !over) {
    return (
      <div className="pointer-events-auto absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-[#050b18]/90 p-8 text-center text-white" onClick={enterLandscape}>
        <svg width="84" height="84" viewBox="0 0 84 84" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect x="8" y="10" width="28" height="48" rx="5" opacity=".45" /><rect x="28" y="48" width="48" height="28" rx="5" stroke="#fde047" />
          <path d="M46 16c12 0 20 8 20 20m0 0-7-7m7 7 7-7" />
        </svg>
        <div className="arcade-text text-2xl">VIRE O CELULAR DE LADO</div>
        <div className="text-sm font-semibold text-white/70">A partida é jogada com a tela deitada.</div>
      </div>
    )
  }
  if (hidden) return null
  const cam = () => {
    const h = useHud.getState()
    const camMode = CAM_MODES[(CAM_MODES.indexOf(h.camMode) + 1) % CAM_MODES.length]
    h.set({ camMode }); savePref(CAM_KEY, camMode)
  }
  return (
    <>
      <Stick />
      <Pad h={h} />
      <div className="absolute right-0 top-3 baixa:top-1.5 flex gap-2 safe-x" style={{ ['--px' as string]: '12px' }}>
        <button aria-label="Trocar câmera" className={round} onClick={cam}><Icon n="camera" size="md" /></button>
        <button aria-label="Pausar" className={round} onClick={togglePause}><Icon n="pausa" size="md" /></button>
      </div>
    </>
  )
}
