import { useHud } from '../game/store'
import { TEAMS, WIN_SCORE } from '../game/constants'
import { startSession } from '../game/session'

function Key({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex min-w-[1.6rem] items-center justify-center rounded-md border-b-2 border-slate-900/60 bg-white/90 px-1.5 py-0.5 text-[11px] font-black text-slate-800 shadow">
      {children}
    </span>
  )
}

function Controls() {
  const mode = useHud((s) => s.mode)
  const two = mode.endsWith('2p')
  return (
    <div className="pointer-events-none absolute bottom-3 left-0 right-0 flex justify-center gap-3 px-3 text-white/90">
      <div className="flex items-center gap-1.5 rounded-xl bg-black/35 px-3 py-1.5 text-[11px] font-semibold backdrop-blur">
        <span className="font-black" style={{ color: TEAMS[0].color }}>J1</span>
        <Key>A</Key><Key>D</Key> mover <Key>W</Key> pular <Key>ESPAÇO</Key> {mode.startsWith('altinha') ? 'chutão' : 'Shark Attack'}
      </div>
      {two ? (
        <div className="flex items-center gap-1.5 rounded-xl bg-black/35 px-3 py-1.5 text-[11px] font-semibold backdrop-blur">
          <span className="font-black" style={{ color: TEAMS[1].color }}>J2</span>
          <Key>←</Key><Key>→</Key> mover <Key>↑</Key> pular <Key>ENTER</Key> {mode.startsWith('altinha') ? 'chutão' : 'ataque'}
        </div>
      ) : (
        <div className="flex items-center gap-1.5 rounded-xl bg-black/35 px-3 py-1.5 text-[11px] font-semibold backdrop-blur">
          <Key>←</Key><Key>→</Key><Key>↑</Key><Key>ENTER</Key> também funcionam
        </div>
      )}
      <div className="flex items-center gap-1.5 rounded-xl bg-black/35 px-3 py-1.5 text-[11px] font-semibold backdrop-blur">
        <Key>P</Key> pausa <Key>M</Key> som
      </div>
    </div>
  )
}

function Scoreboard() {
  const { scores, server, mode, diff, phase } = useHud()
  const vsCpu = mode === 'fute-cpu'
  const names = ['AZUL', vsCpu ? `CPU · ${({ easy: 'FÁCIL', normal: 'NORMAL', hard: 'DIFÍCIL' } as const)[diff]}` : 'LARANJA']
  return (
    <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2">
      <div className="flex items-stretch overflow-hidden rounded-2xl shadow-2xl ring-2 ring-white/30">
        {[0, 1].map((i) => (
          <div key={i} className={`flex items-center gap-3 px-5 py-2 ${i === 1 ? 'flex-row-reverse' : ''}`} style={{ background: `linear-gradient(${i ? 270 : 90}deg, ${TEAMS[i].color}, ${TEAMS[i].color}cc)` }}>
            <div className={`flex flex-col ${i ? 'items-end' : 'items-start'}`}>
              <span className="arcade-text text-[11px] tracking-widest text-white/95">{names[i]}</span>
              <span className={`h-1.5 w-1.5 rounded-full ${server === i ? 'bg-yellow-300 shadow-[0_0_8px_#ffe066]' : 'bg-transparent'}`} />
            </div>
            <span key={scores[i]} className="arcade-text bump text-5xl leading-none text-white">{scores[i]}</span>
          </div>
        ))}
      </div>
      <div className="mt-1 text-center text-[11px] font-bold tracking-wider text-white/85 drop-shadow">
        Até {WIN_SCORE} · diferença de 2 {phase === 'ready' && <span className="ml-2 text-yellow-200">● saque {TEAMS[server].name}</span>}
      </div>
    </div>
  )
}

function WindGauge() {
  const { windLevel, windDir } = useHud()
  return (
    <div className="pointer-events-none absolute right-4 top-4 w-44 rounded-2xl bg-black/35 p-3 text-white backdrop-blur">
      <div className="mb-1 text-[11px] font-black tracking-widest text-cyan-200">VENTO</div>
      {windLevel === 0 ? (
        <div className="text-xs font-semibold text-white/70">Calmaria… chega no 10º toque</div>
      ) : (
        <div className="flex items-center gap-2">
          <span className="arcade-text text-3xl text-cyan-200" style={{ display: 'inline-block', transform: `scaleX(${windDir})` }}>➜</span>
          <div className="flex-1">
            <div className="text-xs font-bold">Nível {windLevel}</div>
            <div className="mt-1 flex gap-0.5">
              {Array.from({ length: 8 }).map((_, i) => (
                <span key={i} className={`h-2 flex-1 rounded-sm ${i < Math.min(8, windLevel + 1) ? 'bg-cyan-300' : 'bg-white/20'}`} />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function AltinhaHUD() {
  const { combo, best } = useHud()
  const record = Math.max(best, combo)
  return (
    <>
      <div className="pointer-events-none absolute left-5 top-4">
        <div className="arcade-text text-xs tracking-[0.3em] text-white/90">TOQUES SEGUIDOS</div>
        <div key={combo} className="arcade-text bump origin-left text-8xl leading-none text-yellow-300" style={{ WebkitTextStroke: '3px #b45309' }}>{combo}</div>
        <div className="mt-1 inline-block rounded-full bg-black/40 px-4 py-1 text-sm font-black tracking-wider text-white backdrop-blur">
          🏆 RECORDE: <span className="text-yellow-300">{record}</span>
          {combo > best && combo > 0 && <span className="ml-2 text-emerald-300">NOVO!</span>}
        </div>
      </div>
      <WindGauge />
    </>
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
  const { paused, phase, mode, matchWinner, combo, best, altRecord } = useHud()
  const fute = mode.startsWith('fute')
  if (phase === 'over') {
    const win = matchWinner
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-sm">
        <div className="rounded-3xl bg-slate-900/85 p-8 text-center shadow-2xl ring-2 ring-white/20">
          {fute && win !== null ? (
            <>
              <div className="arcade-text text-xs tracking-[0.4em] text-white/70">FIM DE JOGO</div>
              <div className="arcade-text text-6xl italic" style={{ color: TEAMS[win].color }}>
                {mode === 'fute-cpu' ? (win === 0 ? 'VOCÊ VENCEU!' : 'A CPU VENCEU') : `${TEAMS[win].name} VENCEU!`}
              </div>
              <div className="arcade-text mt-2 text-4xl text-white">{useHud.getState().scores[0]} × {useHud.getState().scores[1]}</div>
            </>
          ) : (
            <>
              <div className="arcade-text text-xs tracking-[0.4em] text-white/70">ALTINHA</div>
              <div className="arcade-text text-7xl text-yellow-300">{combo}</div>
              <div className="text-lg font-bold text-white">toques seguidos</div>
              <div className="mt-1 font-black text-white/80">{altRecord ? '🏆 NOVO RECORDE!' : `Recorde: ${best}`}</div>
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
      {mode.startsWith('fute') ? <Scoreboard /> : <AltinhaHUD />}
      <Banner />
      <Controls />
      <div className="absolute bottom-3 right-3 rounded-lg bg-black/35 px-2 py-1 text-xs font-bold text-white/80">{muted ? '🔇' : '🔊'}</div>
      <Overlay />
    </div>
  )
}
