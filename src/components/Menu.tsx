/**
 * Menus do jogo (só futevôlei 2×2):
 *  - Tela título: logo, menu navegável pelo teclado (↑/↓ + Enter) e painéis de Opções e Controles.
 *  - Seleção de duplas: os 4 personagens em 3D na beira da quadra (Lineup, no Canvas do jogo),
 *    cartões dos dois times nas laterais e o elenco embaixo. Escolhe-se os 2 de cada dupla.
 */
import { useEffect, useState } from 'react'
import { useHud, ARENA_KEY, CAM_KEY, savePref, type Arena, type CamMode } from '../game/store'
import { startSession } from '../game/session'
import { ensureAudio } from '../game/audio'
import type { Difficulty, Mode } from '../game/types'
import { CHARACTERS, charById, cycleChar, pickChar, portraitUrl, saveChars } from '../game/characters'
import { TEAMS } from '../game/constants'

const DIFFS: [Difficulty, string][] = [['easy', 'Fácil'], ['normal', 'Normal'], ['hard', 'Difícil']]
/** ordem dos slots na navegação: azul (J1, parceiro), laranja (capitão, parceiro) */
const SLOT_ORDER = [0, 2, 1, 3]

/** vai da tela título para a seleção de duplas */
export function launch(mode: Mode) {
  ensureAudio()
  useHud.getState().set({ screen: 'select', selMode: mode, selSlot: 0 })
}

function startMatch() {
  ensureAudio()
  const h = useHud.getState()
  startSession(h.selMode, h.diff)
}

function slotLabel(mode: Mode, slot: number) {
  if (slot === 0) return mode === 'fute-2p' ? 'J1' : 'VOCÊ · J1'
  if (slot === 1) return mode === 'fute-2p' ? 'J2' : 'CPU'
  return mode === 'fute-2p' || slot === 2 ? 'PARCEIRO · CPU' : 'CPU'
}

/* ------------------------------------------------------------------ */

export default function Menu() {
  const screen = useHud((h) => h.screen)
  if (screen === 'menu') return <TitleScreen />
  if (screen === 'select') return <SelectScreen />
  return null
}

/* ------------------------------------------------------------------ Tela título */

type Item = { id: string; title: string; sub: string; mode?: Mode }
const ITEMS: Item[] = [
  { id: 'cpu', title: 'PARTIDA', sub: 'Você e um parceiro da CPU contra uma dupla da CPU', mode: 'fute-cpu' },
  { id: '2p', title: '2 JOGADORES', sub: 'J1 contra J2 no mesmo teclado · cada um com parceiro CPU', mode: 'fute-2p' },
  { id: 'opt', title: 'OPÇÕES', sub: 'Dificuldade, cenário, câmera e gráficos' },
  { id: 'ctl', title: 'CONTROLES', sub: 'Teclas e fundamentos' },
]

function TitleScreen() {
  const [sel, setSel] = useState(0)
  const [panel, setPanel] = useState<'opt' | 'ctl' | null>(null)

  const activate = (i: number) => {
    const it = ITEMS[i]
    if (it.mode) launch(it.mode)
    else setPanel((p) => (p === it.id ? null : (it.id as 'opt' | 'ctl')))
  }

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); setSel((s) => (s + 1) % ITEMS.length) }
      else if (e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); setSel((s) => (s + ITEMS.length - 1) % ITEMS.length) }
      else if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); activate(sel) }
      else if (e.code === 'Digit1' || e.code === 'Numpad1') launch('fute-cpu')
      else if (e.code === 'Digit2' || e.code === 'Numpad2') launch('fute-2p')
      else if (e.code === 'Escape') setPanel(null)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })

  return (
    <div className="absolute inset-0 select-none overflow-hidden">
      {/* vinheta: escurece a esquerda (menu) e a base, deixa a arena aparecendo */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#050b18]/95 via-[#050b18]/55 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[#050b18]/85 to-transparent" />

      <div className="relative flex h-full flex-col justify-center pl-[6vw] pr-6">
        {/* logo */}
        <div className="menu-in mb-10">
          <div className="mb-2 flex items-center gap-3">
            <span className="h-[3px] w-10 bg-yellow-300" />
            <span className="text-xs font-black tracking-[0.55em] text-yellow-300">CIRCUITO 2×2 · ARENA</span>
          </div>
          <h1 className="arcade-text -skew-x-6 text-6xl italic leading-[0.9] text-white drop-shadow-[0_6px_18px_rgba(0,0,0,.6)] md:text-8xl">
            FUTE<span className="text-yellow-300">VÔLEI</span>
          </h1>
          <div className="arcade-text mt-1 -skew-x-6 text-xl italic tracking-[0.35em] text-white/70 md:text-2xl">ARCADE 3D</div>
        </div>

        {/* menu */}
        <nav className="flex w-[min(460px,90vw)] flex-col gap-2">
          {ITEMS.map((it, i) => {
            const on = i === sel
            return (
              <button
                key={it.id}
                onMouseEnter={() => setSel(i)}
                onClick={() => activate(i)}
                className={`group relative -skew-x-12 overflow-hidden text-left transition-all duration-150 ${on ? 'translate-x-4' : ''}`}
              >
                <div className={`absolute inset-0 transition-colors ${on ? 'bg-gradient-to-r from-yellow-300 to-amber-400' : 'bg-white/[0.07] group-hover:bg-white/[0.12]'}`} />
                <div className={`absolute inset-y-0 left-0 w-1.5 ${on ? 'bg-white' : 'bg-yellow-300/60'}`} />
                <div className="relative skew-x-12 px-6 py-3">
                  <div className={`arcade-text text-2xl tracking-wider ${on ? 'text-slate-900' : 'text-white'}`}>{it.title}</div>
                  <div className={`text-xs font-semibold ${on ? 'text-slate-800' : 'text-white/55'}`}>{it.sub}</div>
                </div>
              </button>
            )
          })}
        </nav>

        <div className="mt-8 flex items-center gap-4 text-[11px] font-bold tracking-wider text-white/50">
          <span><Kbd>↑</Kbd><Kbd>↓</Kbd> navegar</span>
          <span><Kbd>ENTER</Kbd> selecionar</span>
          <span><Kbd>1</Kbd><Kbd>2</Kbd> atalhos</span>
        </div>
      </div>

      {panel && (
        <div className="absolute right-[5vw] top-1/2 w-[min(440px,90vw)] -translate-y-1/2">
          <div key={panel} className="menu-in rounded-2xl border border-white/10 bg-[#0a1428]/85 p-6 text-white shadow-2xl backdrop-blur-md">
            {panel === 'opt' ? <OptionsPanel /> : <ControlsPanel />}
            <button onClick={() => setPanel(null)} className="mt-5 text-xs font-bold tracking-widest text-white/50 hover:text-white">FECHAR (ESC)</button>
          </div>
        </div>
      )}
    </div>
  )
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <span className="mx-0.5 inline-flex min-w-[1.5rem] items-center justify-center rounded border border-white/25 bg-white/10 px-1.5 py-0.5 text-[10px] font-black text-white">{children}</span>
}

function Choice<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="mb-4">
      <div className="mb-1.5 text-[10px] font-black tracking-[0.3em] text-white/50">{label}</div>
      <div className="flex gap-1.5">
        {options.map(([v, l]) => (
          <button
            key={v}
            onClick={() => onPick(v)}
            className={`flex-1 -skew-x-12 py-2 text-sm font-black transition ${value === v ? 'bg-yellow-300 text-slate-900' : 'bg-white/10 text-white hover:bg-white/20'}`}
          >
            <span className="inline-block skew-x-12">{l}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function OptionsPanel() {
  const { diff, arena, camMode, graphics, set } = useHud()
  return (
    <>
      <div className="arcade-text mb-5 text-2xl">OPÇÕES</div>
      <Choice label="DIFICULDADE DA CPU" value={diff} options={DIFFS} onPick={(d) => set({ diff: d })} />
      <Choice label="CENÁRIO" value={arena} options={[['ginasio', 'Ginásio'], ['praia', 'Praia']] as [Arena, string][]} onPick={(a) => { set({ arena: a }); savePref(ARENA_KEY, a) }} />
      <Choice label="CÂMERA (C)" value={camMode} options={[['tv', 'TV'], ['lateral', 'Lateral'], ['fundo', 'Fundo']] as [CamMode, string][]} onPick={(c) => { set({ camMode: c }); savePref(CAM_KEY, c) }} />
      <Choice label="GRÁFICOS (G)" value={graphics} options={[['alto', 'Alto'], ['leve', 'Leve']]} onPick={(gq) => { set({ graphics: gq }); savePref('futevolei-3d-graficos', gq) }} />
    </>
  )
}

function ControlsPanel() {
  const row = (k: string, d: string) => (
    <div className="flex items-baseline justify-between gap-4 border-b border-white/5 py-1.5 text-sm">
      <span className="font-black text-yellow-200">{k}</span><span className="text-right text-white/80">{d}</span>
    </div>
  )
  return (
    <>
      <div className="arcade-text mb-3 text-2xl">CONTROLES</div>
      <div className="mb-1 text-[10px] font-black tracking-[0.3em]" style={{ color: TEAMS[0].color }}>JOGADOR 1</div>
      {row('W A S D', 'mover')}
      {row('Q', 'levantar para o parceiro')}
      {row('E', 'mandar (de primeira / de segunda)')}
      {row('ESPAÇO', 'cabeçada · no tempo certo = ataque')}
      {row('F', 'Shark Attack · colado na rede = bloqueio')}
      {row('ESPAÇO / F', 'defesa no anel verde')}
      {row('F · F', 'saque: força · chute')}
      <div className="mb-1 mt-4 text-[10px] font-black tracking-[0.3em]" style={{ color: TEAMS[1].color }}>JOGADOR 2</div>
      {row('SETAS', 'mover')}
      {row('.  /  ;', 'levantar / mandar')}
      {row('SHIFT DIR. / ENTER', 'cabeçada / Shark')}
      <div className="mt-4 text-xs text-white/60">Sem apertar nenhum botão a bola passa. 3 toques por lado, ninguém toca 2× seguidas; o bloqueio não conta como toque.</div>
    </>
  )
}

/* ------------------------------------------------------------------ Seleção de duplas */

function SelectScreen() {
  const { chars, selSlot, selMode, diff, set } = useHud()

  const pick = (id: string) => {
    const c = pickChar(chars, selSlot, id)
    set({ chars: c })
    saveChars(c)
  }

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const h = useHud.getState()
      const i = SLOT_ORDER.indexOf(h.selSlot)
      if (e.code === 'ArrowRight' || e.code === 'KeyD') { e.preventDefault(); pickCycle(1) }
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') { e.preventDefault(); pickCycle(-1) }
      else if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'Tab') { e.preventDefault(); h.set({ selSlot: SLOT_ORDER[(i + 1) % 4] }) }
      else if (e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); h.set({ selSlot: SLOT_ORDER[(i + 3) % 4] }) }
      else if (e.code === 'Enter') { e.preventDefault(); startMatch() }
      else if (e.code === 'Escape' || e.code === 'Backspace') h.set({ screen: 'menu' })
      else if (/^Digit[1-5]$/.test(e.code)) {
        const c = CHARACTERS[+e.code.slice(5) - 1]
        if (c) { const nc = pickChar(h.chars, h.selSlot, c.id); h.set({ chars: nc }); saveChars(nc) }
      }
    }
    const pickCycle = (dir: number) => {
      const h = useHud.getState()
      // pula os personagens já usados em outros slots
      let id = h.chars[h.selSlot]
      for (let n = 0; n < CHARACTERS.length; n++) {
        id = cycleChar(id, dir)
        if (!h.chars.includes(id) || id === h.chars[h.selSlot]) break
      }
      const nc = pickChar(h.chars, h.selSlot, id)
      h.set({ chars: nc }); saveChars(nc)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  const active = charById(chars[selSlot])
  const team = selSlot % 2

  return (
    <div className="absolute inset-0 select-none">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-[#050b18]/90 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-[#050b18]/95 via-[#050b18]/70 to-transparent" />

      {/* cabeçalho */}
      <div className="menu-in absolute inset-x-0 top-0 flex items-center justify-between px-8 pt-6">
        <button onClick={() => useHud.getState().set({ screen: 'menu' })} className="flex items-center gap-2 text-xs font-black tracking-widest text-white/60 hover:text-white">
          <Kbd>ESC</Kbd> VOLTAR
        </button>
        <div className="text-center">
          <div className="arcade-text -skew-x-6 text-3xl italic text-white md:text-4xl">SELEÇÃO DE DUPLAS</div>
          <div className="text-[11px] font-black tracking-[0.4em] text-yellow-300">{selMode === 'fute-2p' ? '2 JOGADORES' : `PARTIDA · CPU ${DIFFS.find((d) => d[0] === diff)![1].toUpperCase()}`}</div>
        </div>
        <div className="w-24" />
      </div>

      {/* times */}
      <TeamPanel team={0} side="left" />
      <TeamPanel team={1} side="right" />

      {/* destaque do personagem ativo */}
      <div className="pointer-events-none absolute inset-x-0 bottom-[226px] text-center">
        <div className="text-[11px] font-black tracking-[0.4em]" style={{ color: TEAMS[team].color }}>
          {TEAMS[team].name} · {slotLabel(selMode, selSlot)}
        </div>
        <div key={active.id} className="menu-in arcade-text -skew-x-6 text-5xl italic text-white drop-shadow-[0_4px_12px_rgba(0,0,0,.7)]">{active.nome.toUpperCase()}</div>
        <div className="text-sm font-semibold text-white/70">{active.estilo}</div>
      </div>

      {/* elenco */}
      <div className="absolute inset-x-0 bottom-[64px] flex justify-center gap-3 px-4">
        {CHARACTERS.map((c, i) => {
          const at = chars.indexOf(c.id)
          const mine = at === selSlot
          return (
            <button
              key={c.id}
              onClick={() => pick(c.id)}
              className={`group relative w-[116px] -skew-x-6 overflow-hidden transition-all duration-150 ${mine ? '-translate-y-3 scale-105' : 'hover:-translate-y-1'}`}
              style={{ boxShadow: mine ? `0 0 0 3px ${TEAMS[team].color}, 0 10px 30px ${TEAMS[team].color}66` : '0 0 0 1px rgba(255,255,255,.15)' }}
            >
              <div className="absolute inset-0" style={{ background: `linear-gradient(180deg, ${c.cor}55, #08122a 85%)` }} />
              <img src={portraitUrl(c.id)} alt={c.nome} draggable={false} className={`relative aspect-[3/4] w-full skew-x-6 scale-110 object-cover object-top transition ${at >= 0 && !mine ? 'opacity-60' : ''}`} />
              <div className="absolute inset-x-0 bottom-0 skew-x-6 bg-gradient-to-t from-black/90 to-transparent px-2 pb-1.5 pt-4 text-left">
                <div className="text-[13px] font-black leading-tight text-white">{c.nome}</div>
              </div>
              <div className="absolute left-1.5 top-1 skew-x-6 text-[10px] font-black text-white/60">{i + 1}</div>
              {at >= 0 && (
                <div className="absolute right-1 top-1 skew-x-6 rounded px-1 text-[9px] font-black text-white" style={{ background: TEAMS[at % 2].color }}>
                  {at % 2 === 0 ? 'AZ' : 'LJ'}{at < 2 ? 1 : 2}
                </div>
              )}
            </button>
          )
        })}
      </div>

      {/* rodapé: teclas, dificuldade e começar */}
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-4 px-8 pb-4 text-[11px] font-bold text-white/55">
        <div className="flex flex-wrap items-center gap-3">
          <span><Kbd>←</Kbd><Kbd>→</Kbd> personagem</span>
          <span><Kbd>↑</Kbd><Kbd>↓</Kbd> jogador</span>
          <span><Kbd>1</Kbd>–<Kbd>5</Kbd> escolher</span>
        </div>
        {selMode === 'fute-cpu' && (
          <div className="flex items-center gap-1.5">
            <span className="mr-1 tracking-widest">CPU</span>
            {DIFFS.map(([d, l]) => (
              <button key={d} onClick={() => set({ diff: d })} className={`-skew-x-12 px-3 py-1 font-black ${diff === d ? 'bg-yellow-300 text-slate-900' : 'bg-white/10 text-white hover:bg-white/20'}`}>
                <span className="inline-block skew-x-12">{l}</span>
              </button>
            ))}
          </div>
        )}
        <button onClick={startMatch} className="group relative -skew-x-12 bg-gradient-to-r from-yellow-300 to-amber-400 px-8 py-3 shadow-[0_8px_30px_rgba(250,204,21,.35)] transition hover:scale-105 active:scale-95">
          <span className="arcade-text inline-block skew-x-12 text-xl text-slate-900">COMEÇAR <span className="text-xs">(ENTER)</span></span>
        </button>
      </div>
    </div>
  )
}

function TeamPanel({ team, side }: { team: 0 | 1; side: 'left' | 'right' }) {
  const { chars, selSlot, selMode, set } = useHud()
  const color = TEAMS[team].color
  const slots = team === 0 ? [0, 2] : [1, 3]
  return (
    <div className={`menu-in absolute top-28 w-[min(300px,28vw)] ${side === 'left' ? 'left-8' : 'right-8'}`}>
      <div className="-skew-x-12 px-4 py-1.5" style={{ background: `linear-gradient(90deg, ${color}, ${color}99)` }}>
        <div className={`arcade-text skew-x-12 text-lg tracking-widest text-white ${side === 'right' ? 'text-right' : ''}`}>TIME {TEAMS[team].name}</div>
      </div>
      <div className="mt-2 flex flex-col gap-2">
        {slots.map((s) => {
          const c = charById(chars[s])
          const on = s === selSlot
          return (
            <button
              key={s}
              onClick={() => set({ selSlot: s })}
              className={`flex items-center gap-3 border-l-4 bg-[#0a1428]/80 p-2 text-left backdrop-blur transition ${on ? 'translate-x-1 bg-[#0f1d3a]/95' : 'opacity-80 hover:opacity-100'} ${side === 'right' ? 'flex-row-reverse border-l-0 border-r-4 text-right' : ''}`}
              style={{ borderColor: on ? color : 'transparent', boxShadow: on ? `0 0 24px ${color}55` : undefined }}
            >
              <img src={portraitUrl(c.id)} alt="" draggable={false} className="h-14 w-14 rounded object-cover object-top" style={{ background: `${c.cor}44` }} />
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-black tracking-[0.2em]" style={{ color }}>{slotLabel(selMode, s)}</div>
                <div className="truncate text-base font-black text-white">{c.nome}</div>
                <div className="truncate text-[11px] text-white/55">{c.estilo}</div>
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
