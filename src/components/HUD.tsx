import { useEffect, useRef, useState } from 'react'
import { useHud } from '../game/store'
import { SERVE, TEAMS, WIN_SCORE } from '../game/constants'
import { charById, portraitUrl } from '../game/characters'
import { nomeJogador, nomeTime, session, startSession } from '../game/session'

function Key({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex min-w-[1.6rem] items-center justify-center rounded-md border-b-2 border-slate-900/60 bg-white/90 px-1.5 py-0.5 text-[11px] font-black text-slate-800 shadow">
      {children}
    </span>
  )
}

const CAM_LABEL = { tv: 'TV', lateral: 'LATERAL', fundo: 'FUNDO' } as const

function Controls() {
  const mode = useHud((s) => s.mode)
  const camMode = useHud((s) => s.camMode)
  const two = mode.endsWith('2p')
  return (
    <div className="pointer-events-none absolute bottom-3 left-0 right-0 flex justify-center gap-3 px-3 text-white/90">
      <div className="flex items-center gap-1.5 rounded-xl bg-black/35 px-3 py-1.5 text-[11px] font-semibold backdrop-blur">
        <span className="font-black" style={{ color: TEAMS[0].color }}>J1</span>
        <Key>W</Key><Key>A</Key><Key>S</Key><Key>D</Key> mover <Key>ESPAÇO</Key> cabeçada <Key>F</Key> Shark <Key>Q</Key> levantar <Key>E</Key> mandar
      </div>
      {two ? (
        <div className="flex items-center gap-1.5 rounded-xl bg-black/35 px-3 py-1.5 text-[11px] font-semibold backdrop-blur">
          <span className="font-black" style={{ color: TEAMS[1].color }}>J2</span>
          <Key>↑</Key><Key>←</Key><Key>↓</Key><Key>→</Key> mover <Key>SHIFT DIR.</Key> cabeçada <Key>ENTER</Key> Shark <Key>.</Key> levantar <Key>;</Key> mandar
        </div>
      ) : (
        <div className="flex items-center gap-1.5 rounded-xl bg-black/35 px-3 py-1.5 text-[11px] font-semibold backdrop-blur">
          setas · <Key>SHIFT DIR.</Key> · <Key>ENTER</Key> também funcionam
        </div>
      )}
      <div className="flex items-center gap-1.5 rounded-xl bg-black/35 px-3 py-1.5 text-[11px] font-semibold backdrop-blur">
        <Key>C</Key> câmera: {CAM_LABEL[camMode]} <Key>P</Key> pausa <Key>M</Key> som
      </div>
    </div>
  )
}

/**
 * Barra de força do saque (lê o estado do motor a cada quadro, sem re-render do React
 * a 60 fps): faixa verde entra, à esquerda bate na rede, à direita sai.
 */
function ServeMeter() {
  const [vis, setVis] = useState<{ pad: 0 | 1; stage: string } | null>(null)
  const needle = useRef<HTMLDivElement>(null)
  const last = useRef('')
  useEffect(() => {
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const g = session.g
      if (!g) return
      const s = g.serve
      const p = g.players[g.serverId]
      const on = g.mode.startsWith('fute') && !g.demo && g.phase === 'ready' && !!p && !p.cpu && p.pad >= 0 &&
        (s.stage === 'aim' || s.stage === 'charge' || s.stage === 'runup')
      const key = on ? `${p.pad}:${s.stage}` : ''
      if (key !== last.current) {
        last.current = key
        setVis(on ? { pad: p.pad as 0 | 1, stage: s.stage } : null)
      }
      if (on && needle.current) needle.current.style.left = `${(s.stage === 'aim' ? 0 : s.power) * 100}%`
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  if (!vis) return null
  const kick = vis.pad === 0 ? 'F' : 'ENTER'
  const [g0, g1] = SERVE.good
  return (
    <div className="pointer-events-none absolute bottom-28 right-5 w-[360px] rounded-2xl bg-black/50 p-3 text-white backdrop-blur">
      <div className="mb-1.5 flex items-center justify-between text-[11px] font-black tracking-widest">
        <span style={{ color: TEAMS[vis.pad].color }}>SAQUE · J{vis.pad + 1}</span>
        <span className="text-white/80">
          {vis.stage === 'aim' && <>direcional mira · <Key>{kick}</Key> força</>}
          {vis.stage === 'charge' && <><Key>{kick}</Key> de novo para chutar!</>}
          {vis.stage === 'runup' && <>correndo para a bola…</>}
        </span>
      </div>
      <div className="relative h-4 overflow-hidden rounded-full bg-white/15">
        <div className="absolute inset-y-0 left-0 bg-red-500/70" style={{ width: `${g0 * 100}%` }} />
        <div className="absolute inset-y-0 bg-emerald-400/80" style={{ left: `${g0 * 100}%`, width: `${(g1 - g0) * 100}%` }} />
        <div className="absolute inset-y-0 right-0 bg-red-500/70" style={{ width: `${(1 - g1) * 100}%` }} />
        <div ref={needle} className="absolute -top-0.5 h-5 w-1.5 -translate-x-1/2 rounded bg-white shadow-[0_0_6px_#fff]" style={{ left: 0 }} />
      </div>
      <div className="mt-1 flex justify-between text-[10px] font-bold text-white/70">
        <span>rede</span><span>curto ← entra → fundo</span><span>fora</span>
      </div>
    </div>
  )
}

/** selo de replay (câmera lenta) */
function ReplayBadge() {
  const on = useHud((h) => h.replay)
  if (!on) return null
  return (
    <div className="pointer-events-none absolute left-5 top-24 flex items-center gap-2 rounded-xl bg-black/55 px-3 py-1.5 text-white backdrop-blur">
      <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />
      <span className="arcade-text text-sm tracking-widest">REPLAY</span>
      <span className="text-[10px] font-bold text-white/70">Espaço pula</span>
    </div>
  )
}

/** dica da regra 2×2 (some depois dos primeiros pontos) */
function RulesHint() {
  const { scores, mode } = useHud()
  if (!mode.startsWith('fute') || scores[0] + scores[1] > 2) return null
  return (
    <div className="pointer-events-none absolute bottom-12 left-0 right-0 flex justify-center">
      <div className="rounded-xl bg-black/40 px-4 py-1.5 text-center text-[11px] font-semibold text-white/90 backdrop-blur">
        Você controla só o seu jogador (o parceiro é CPU). <b>Sem botão a bola passa</b>: <b>Q</b> levantar · <b>E</b> mandar de primeira/de segunda ·
        anel pulsando = bola sua · <span className="text-red-300">vermelho</span> = não pode tocar de novo<br />
        Ataque: <b>Espaço</b> no tempo certo = cabeçada (mais fácil) · <b>F</b> = Shark (janela curta, mais forte) · Defesa: aperte <b>Espaço/F</b> no anel <span className="text-emerald-300">verde</span> · <b>F</b> colado na rede junto com o ataque = <b>bloqueio</b>
      </div>
    </div>
  )
}

function Scoreboard() {
  const { scores, server, serverId, mode, diff, phase, chars } = useHud()
  const vsCpu = mode === 'fute-cpu'
  const names = [nomeTime(0), nomeTime(1) + (vsCpu ? ` · CPU ${({ easy: 'FÁCIL', normal: 'NORMAL', hard: 'DIFÍCIL' } as const)[diff]}` : '')]
  return (
    <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2">
      <div className="flex items-stretch overflow-hidden rounded-2xl shadow-2xl ring-2 ring-white/30">
        {[0, 1].map((i) => (
          <div key={i} className={`flex items-center gap-3 px-5 py-2 ${i === 1 ? 'flex-row-reverse' : ''}`} style={{ background: `linear-gradient(${i ? 270 : 90}deg, ${TEAMS[i].color}, ${TEAMS[i].color}cc)` }}>
            <img src={portraitUrl(chars[i])} alt="" className="-my-2 h-12 w-12 object-cover object-top drop-shadow" />
            <div className={`flex flex-col ${i ? 'items-end' : 'items-start'}`}>
              <span className="arcade-text text-[11px] tracking-widest text-white/95">{names[i]}</span>
              <span className={`h-1.5 w-1.5 rounded-full ${server === i ? 'bg-yellow-300 shadow-[0_0_8px_#ffe066]' : 'bg-transparent'}`} />
            </div>
            <span key={scores[i]} className="arcade-text bump text-5xl leading-none text-white">{scores[i]}</span>
          </div>
        ))}
      </div>
      <div className="mt-1 text-center text-[11px] font-bold tracking-wider text-white/85 drop-shadow">
        Até {WIN_SCORE} · diferença de 2 {phase === 'ready' && <span className="ml-2 text-yellow-200">● saque {nomeJogador(serverId)}</span>}
      </div>
    </div>
  )
}

function Banner() {
  const banner = useHud((s) => s.banner)
  if (!banner) return null
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[28%] flex justify-center">
      <div key={banner.id} className="banner-pop text-center">
        <div className="arcade-text text-6xl italic md:text-7xl" style={{ color: banner.color, WebkitTextStroke: '2px rgba(0,0,0,.45)' }}>{banner.text}</div>
        {banner.sub && <div className="mt-1 text-lg font-extrabold text-white drop-shadow-[0_2px_4px_rgba(0,0,0,.6)]">{banner.sub}</div>}
      </div>
    </div>
  )
}

const btn = 'pointer-events-auto rounded-xl px-6 py-3 text-lg font-black tracking-wide text-white shadow-lg transition hover:scale-105 active:scale-95'

export function goMenu() {
  useHud.getState().set({ screen: 'menu', paused: false, banner: null })
  startSession('fute-cpu', 'hard', true)
}

export function restart() {
  const h = useHud.getState()
  startSession(h.mode, h.diff)
}

function Overlay() {
  const { paused, phase, mode, matchWinner } = useHud()
  if (phase === 'over') {
    const win = matchWinner
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-sm">
        <div className="rounded-3xl bg-slate-900/85 p-8 text-center shadow-2xl ring-2 ring-white/20">
          {win !== null && (
            <>
              <div className="arcade-text text-xs tracking-[0.4em] text-white/70">FIM DE JOGO</div>
              <div className="arcade-text text-6xl italic" style={{ color: TEAMS[win].color }}>
                {mode === 'fute-cpu' ? (win === 0 ? 'VOCÊ VENCEU!' : `${nomeTime(1)} (CPU) VENCEU`) : `${nomeTime(win)} VENCEU!`}
              </div>
              <div className="arcade-text mt-2 text-4xl text-white">{useHud.getState().scores[0]} × {useHud.getState().scores[1]}</div>
            </>
          )}
          <div className="mt-6 flex justify-center gap-3">
            <button className={`${btn} bg-emerald-500`} onClick={restart}>Jogar de novo <span className="text-xs opacity-80">(Enter)</span></button>
            <button className={`${btn} bg-slate-600`} onClick={goMenu}>Menu <span className="text-xs opacity-80">(Esc)</span></button>
          </div>
        </div>
      </div>
    )
  }
  if (paused) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-sm">
        <div className="rounded-3xl bg-slate-900/85 p-8 text-center shadow-2xl ring-2 ring-white/20">
          <div className="arcade-text text-5xl text-white">PAUSADO</div>
          <div className="mt-5 flex flex-col gap-3">
            <button className={`${btn} bg-emerald-500`} onClick={() => useHud.getState().set({ paused: false })}>Continuar <span className="text-xs opacity-80">(P)</span></button>
            <button className={`${btn} bg-amber-500`} onClick={restart}>Reiniciar <span className="text-xs opacity-80">(R)</span></button>
            <button className={`${btn} bg-slate-600`} onClick={goMenu}>Menu <span className="text-xs opacity-80">(Q)</span></button>
          </div>
        </div>
      </div>
    )
  }
  return null
}

export default function HUD() {
  const { screen, mode, muted } = useHud()
  if (screen !== 'game') return null
  return (
    <div className="pointer-events-none absolute inset-0 select-none">
      <Scoreboard />
      <Banner />
      <RulesHint />
      <ServeMeter />
      <ReplayBadge />
      <Controls />
      <div className="absolute bottom-3 right-3 rounded-lg bg-black/35 px-2 py-1 text-xs font-bold text-white/80">{muted ? '🔇' : '🔊'}</div>
      <Overlay />
    </div>
  )
}
