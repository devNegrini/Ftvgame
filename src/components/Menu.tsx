import { useHud } from '../game/store'
import { startSession } from '../game/session'
import { ensureAudio } from '../game/audio'
import type { Difficulty, Mode } from '../game/types'

const MODES: { id: Mode; key: string; title: string; sub: string; emoji: string; grad: string }[] = [
  { id: 'fute-cpu', key: '1', title: 'Futevôlei 1v1', sub: 'Você contra a CPU', emoji: '🏐', grad: 'from-sky-500 to-blue-700' },
  { id: 'fute-2p', key: '2', title: 'Futevôlei 1v1', sub: '2 jogadores local', emoji: '🤝', grad: 'from-orange-400 to-red-600' },
  { id: 'altinha-cpu', key: '3', title: 'Altinha', sub: 'Cooperativo com a CPU · recorde', emoji: '🦶', grad: 'from-emerald-400 to-teal-600' },
  { id: 'altinha-2p', key: '4', title: 'Altinha', sub: 'Cooperativo 2 jogadores · recorde', emoji: '👥', grad: 'from-fuchsia-500 to-purple-700' },
]

export function launch(mode: Mode) {
  ensureAudio()
  startSession(mode, useHud.getState().diff)
}

export default function Menu() {
  const { screen, diff, best, set } = useHud()
  if (screen !== 'menu') return null
  const diffs: [Difficulty, string][] = [['easy', 'Fácil'], ['normal', 'Normal'], ['hard', 'Difícil']]
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-sky-900/55 via-sky-900/25 to-amber-900/55 p-4">
      <div className="w-full max-w-3xl text-center">
        <div className="arcade-text text-sm tracking-[0.5em] text-yellow-200">ARCADE 3D</div>
        <h1 className="arcade-text text-5xl italic leading-tight text-white md:text-7xl" style={{ WebkitTextStroke: '2px rgba(8,40,90,.6)' }}>
          FUTEVÔLEI <span className="text-yellow-300">&amp;</span> ALTINHA
        </h1>
        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {MODES.map((m) => (
            <button
              key={m.id}
              onClick={() => launch(m.id)}
              className={`group flex items-center gap-4 rounded-2xl bg-gradient-to-br ${m.grad} p-4 text-left text-white shadow-xl ring-2 ring-white/25 transition hover:scale-[1.03] hover:ring-white/70 active:scale-95`}
            >
              <span className="text-4xl drop-shadow">{m.emoji}</span>
              <span className="flex-1">
                <span className="arcade-text block text-xl">{m.title}</span>
                <span className="block text-xs font-semibold text-white/85">{m.sub}</span>
              </span>
              <span className="rounded-md bg-black/30 px-2 py-1 text-xs font-black">{m.key}</span>
            </button>
          ))}
        </div>

        <div className="mt-4 flex items-center justify-center gap-2 text-white">
          <span className="text-xs font-black tracking-widest text-white/80">DIFICULDADE DA CPU</span>
          {diffs.map(([d, label]) => (
            <button
              key={d}
              onClick={() => set({ diff: d })}
              className={`rounded-full px-4 py-1 text-sm font-black transition ${diff === d ? 'bg-yellow-300 text-slate-900 shadow-lg' : 'bg-black/35 hover:bg-black/50'}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mx-auto mt-5 grid max-w-2xl grid-cols-1 gap-3 rounded-2xl bg-black/40 p-4 text-left text-xs font-semibold text-white backdrop-blur sm:grid-cols-2">
          <div>
            <div className="arcade-text mb-1 text-sm" style={{ color: '#7fb0ff' }}>JOGADOR 1</div>
            <div><b>A / D</b> mover · <b>W</b> pular</div>
            <div><b>ESPAÇO</b> Shark Attack (diagonal para baixo)</div>
          </div>
          <div>
            <div className="arcade-text mb-1 text-sm" style={{ color: '#ffb066' }}>JOGADOR 2 (local)</div>
            <div><b>← / →</b> mover · <b>↑</b> pular</div>
            <div><b>ENTER</b> ataque</div>
          </div>
          <div className="text-white/80 sm:col-span-2">
            Futevôlei: 3 toques por lado, até 12 pontos (diferença de 2). Altinha: sem rede — a cada 10 toques entram rajadas de vento e a gravidade aumenta. Recorde atual: <b className="text-yellow-300">{best}</b>
          </div>
        </div>
      </div>
    </div>
  )
}
