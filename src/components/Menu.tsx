/**
 * Menus do jogo:
 *  - Tela título: logo e grade de modos (Carreira, Campeonatos, Rei da Praia, Exibição,
 *    2 a 4 jogadores, Minigames, Online, Treino, Minha ficha, Opções), navegável por
 *    mouse, teclado (setas + Enter, Esc volta) e controle (direcional + A, B volta).
 *  - Páginas de cada modo (carreira com capítulos e diálogos, campeonatos, lobby online…).
 *  - Seleção de duplas: os 4 personagens em 3D na beira da quadra (Lineup) e o elenco embaixo.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useHud, ARENA_KEY, CAM_KEY, savePref, type CamMode, type Page } from '../game/store'
import { session, startMatch, type MatchConfig, type MatchKind } from '../game/session'
import { ensureAudio, setSfxVolume } from '../game/audio'
import type { Difficulty, Mode } from '../game/types'
import { CHARACTERS, charById, cycleChar, pickChar, portraitUrl, saveChars, type Chars4 } from '../game/characters'
import { Icon, PadPhoto, SpotifyLogo } from './Icons'
import { TEAMS } from '../game/constants'
import { SLOT_ORDER, selectLayout } from '../game/selectLayout'
import { spinEnd, spinMove, spinStart } from '../game/spin'
import { enterLandscape, isTouch } from '../game/touch'
import { ARENAS, arenaById } from '../game/arenas'
import { DEVICE_LABEL, KEY_HINT, gamepadsConnected, type Device } from '../game/input'
import {
  CUPS, KING_GAMES, KING_POINTS, MINIGAMES, ROUNDS, SPEAKERS,
  speakerName, startCup, startKing, startMinigame, startTraining, type Line,
} from '../game/modes'
import { NIVEIS, SEASONS, faseAtual, nivelById, setsLabel, sideLabel, loadCareer, oldPair, playSeason, rivals, rulesFor, saveCareer, seasonCtx, temVantagem, temporadaAtual, trophyUrl, type Career, type Season } from '../game/carreira'
import { loadStats, miniBest } from '../game/stats'
import { setMusic } from '../game/music'
import { GAME_VOICE, narratorVoiceName, narratorVoices, setNarrator, setNarratorVoice, say } from '../game/narrator'
import {
  clearSlot, defaultServer, hostRoom, joinRoom, leave, lobbyChanged, pickSlot, setLobby, startOnline, useNet,
} from '../game/net'

const DIFFS: [Difficulty, string][] = [['easy', 'Fácil'], ['normal', 'Normal'], ['hard', 'Difícil']]

/* ------------------------------------------------------------------ partida pendente (seleção de duplas) */

/** o que a seleção de duplas vai começar: modo, quem é humano e com que dispositivo */
let pending: { kind: MatchKind; mode: Mode; control: number[]; devices?: Device[][]; title?: string } = {
  kind: 'exibicao', mode: 'fute-cpu', control: [0, -1, -1, -1],
}

/** vai para a seleção de duplas */
export function launch(mode: Mode, opts: Partial<typeof pending> = {}) {
  ensureAudio()
  pending = { kind: 'exibicao', mode, control: mode === 'fute-2p' ? [0, 1, -1, -1] : [0, -1, -1, -1], ...opts }
  useHud.getState().set({ screen: 'select', selMode: mode, selSlot: 0 })
}

function startSelected() {
  ensureAudio()
  void enterLandscape()
  const h = useHud.getState()
  const cfg: MatchConfig = {
    kind: pending.kind, mode: pending.mode, diff: h.diff, control: pending.control, devices: pending.devices,
    narrate: true, title: pending.title,
  }
  startMatch(cfg)
}

function slotLabel(slot: number) {
  const pad = pending.control[slot] ?? -1
  if (pad >= 0) {
    const humans = pending.control.filter((c) => c >= 0).length
    return humans === 1 ? 'VOCÊ · J1' : `J${pad + 1}`
  }
  const mateHuman = pending.control.some((c, i) => c >= 0 && i % 2 === slot % 2)
  return mateHuman ? 'PARCEIRO · CPU' : 'CPU'
}

/* ------------------------------------------------------------------ navegação espacial (teclado/controle nas páginas) */

function spatialNav(dir: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight') {
  const root = document.getElementById('menu-root')
  if (!root) return
  const all = [...root.querySelectorAll<HTMLElement>('button:not([disabled]), input, select')].filter((b) => b.offsetParent !== null)
  if (!all.length) return
  const cur = document.activeElement as HTMLElement | null
  if (!cur || !all.includes(cur)) { all[0].focus(); return }
  const r0 = cur.getBoundingClientRect()
  const cx = r0.left + r0.width / 2, cy = r0.top + r0.height / 2
  let best: HTMLElement | null = null, bestD = Infinity
  for (const b of all) {
    if (b === cur) continue
    const r = b.getBoundingClientRect()
    const x = r.left + r.width / 2, y = r.top + r.height / 2
    const dx = x - cx, dy = y - cy
    const ok = dir === 'ArrowUp' ? dy < -4 : dir === 'ArrowDown' ? dy > 4 : dir === 'ArrowLeft' ? dx < -4 : dx > 4
    if (!ok) continue
    const along = dir === 'ArrowUp' || dir === 'ArrowDown' ? Math.abs(dy) : Math.abs(dx)
    const across = dir === 'ArrowUp' || dir === 'ArrowDown' ? Math.abs(dx) : Math.abs(dy)
    const d = along + across * 2.5
    if (d < bestD) { bestD = d; best = b }
  }
  best?.focus()
}

/** teclas das páginas: setas navegam, Enter (do controle) clica, Esc volta */
function usePageKeys(back: () => void) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || (e.code === 'Backspace' && !(e.target instanceof HTMLInputElement))) { e.preventDefault(); back(); return }
      if (e.code.startsWith('Arrow') && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); spatialNav(e.code as 'ArrowUp'); return }
      // Enter real já clica o botão focado; o sintético (controle) precisa clicar
      if (e.code === 'Enter' && !e.isTrusted) {
        const a = document.activeElement as HTMLElement | null
        if (a && a.tagName === 'BUTTON') a.click()
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [back])
}

/* ------------------------------------------------------------------ */

export default function Menu() {
  const screen = useHud((h) => h.screen)
  if (screen === 'menu') return <TitleScreen />
  if (screen === 'select') return <SelectScreen />
  return null
}

/* ------------------------------------------------------------------ logo */

/** bola minimalista (círculo com as costuras) usada na marca FTV GAME */
function BallMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden>
      <circle cx="20" cy="20" r="17" fill="#fde047" />
      <path d="M20 20Q29 11 35 15M20 20Q8 21 5 29M20 20Q19 32 27 36M20 20Q16 9 9 7" stroke="#0b1530" strokeWidth="2" fill="none" strokeLinecap="round" />
      <circle cx="20" cy="20" r="17" fill="none" stroke="#0b1530" strokeWidth="1.5" />
    </svg>
  )
}

/** marca FTV GAME */
function Logo({ small = false, big = false }: { small?: boolean; big?: boolean }) {
  if (small) {
    return (
      <h1 className="flex items-center gap-2 text-2xl font-black italic leading-none tracking-tight text-white">
        <BallMark size={22} />FTV<span className="font-light not-italic tracking-[0.3em] text-white/70 empe:hidden">GAME</span>
      </h1>
    )
  }
  return (
    <div className={`menu-in flex flex-col ${big ? 'items-center' : 'items-start'}`}>
      <BallMark size={big ? 54 : 36} />
      <h1 className={`mt-2 font-black italic leading-[0.85] tracking-tight text-white drop-shadow-[0_6px_24px_rgba(0,0,0,.45)] ${big ? 'pr-3 text-[9rem] baixa:text-[6rem] empe:text-[7rem]' : 'text-7xl baixa:text-5xl empe:text-5xl'}`}>FTV</h1>
      <div className={`mt-2 font-light tracking-[0.7em] text-white/85 ${big ? 'pl-[0.7em] text-3xl' : 'pl-1 text-lg'}`}>GAME</div>
    </div>
  )
}

/** tela inicial: cenário parado, marca e "aperte qualquer botão" */
function PressStart() {
  useEffect(() => {
    // ignora o mesmo toque que voltou ao título (primeiros 250 ms)
    const t0 = performance.now()
    const go = () => { if (performance.now() - t0 > 250) useHud.getState().set({ page: 'home' }) }
    const key = (e: KeyboardEvent) => { if (!e.repeat) { e.preventDefault(); go() } }
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', go)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', go) }
  }, [])
  return (
    <div className="absolute inset-0 flex cursor-pointer flex-col items-center justify-center">
      <div className="pointer-events-none absolute inset-0 bg-[#06101f]/25 backdrop-blur-[3px]" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_35%,rgba(4,10,22,.55))]" />
      <div className="relative flex flex-col items-center">
        <Logo big />
        <div className="mt-10 animate-pulse text-center text-sm font-semibold uppercase tracking-[0.5em] text-white/90 baixa:mt-5">{isTouch ? 'Toque para jogar' : 'Aperte qualquer botão'}</div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ botão do menu (estilo da grade) */

function MenuButton({ label, sub, on, onClick, onHover, disabled }: { label: string; sub?: string; on?: boolean; onClick: () => void; onHover?: () => void; disabled?: boolean }) {
  return (
    <button
      onMouseEnter={onHover}
      onFocus={onHover}
      onClick={onClick}
      disabled={disabled}
      className={`fv-btn group relative -skew-x-12 overflow-hidden text-left transition-all duration-150 disabled:opacity-40 ${on ? 'translate-x-4' : ''}`}
    >
      <div className={`absolute inset-0 transition-colors ${on ? 'bg-gradient-to-r from-yellow-300 to-amber-400' : 'bg-white/[0.07] group-hover:bg-white/[0.12]'}`} />
      <div className={`absolute inset-y-0 left-0 w-1.5 ${on ? 'bg-white' : 'bg-yellow-300/60'}`} />
      <div className="relative skew-x-12 px-6 py-[7px]">
        <div className={`arcade-text text-xl uppercase leading-tight tracking-wider ${on ? 'text-slate-900' : 'text-white'}`}>{label}</div>
        {sub && on && <div className="truncate text-[11px] font-semibold text-slate-800">{sub}</div>}
      </div>
    </button>
  )
}

/* ------------------------------------------------------------------ tela título */

type HomeItem = { id: string; label: string; sub: string; go: () => void }

function homeItems(): HomeItem[] {
  const set = useHud.getState().set
  const page = (p: Page) => () => set({ page: p })
  return [
    { id: 'carreira', label: 'Carreira', sub: 'A história do futevôlei, de 1965 a hoje: um campeonato por ano', go: page('carreira') },
    { id: 'campeonato', label: 'Campeonatos', sub: 'Quartas, semi e final valendo taça', go: page('campeonato') },
    { id: 'rei', label: 'Rei da Praia', sub: '3 jogos trocando de dupla: quem soma mais é o rei', go: page('rei') },
    { id: 'exibicao', label: 'Exibição', sub: 'Partida rápida contra a CPU', go: () => launch('fute-cpu') },
    { id: 'local', label: '2 a 4 jogadores', sub: 'No mesmo PC: teclado e controles', go: page('local') },
    { id: 'mini', label: 'Minigames', sub: 'Saque no alvo, altinha e ataque no alvo', go: page('mini') },
    { id: 'online', label: 'Online', sub: 'Até 4 aparelhos na mesma partida', go: page('online') },
    { id: 'treino', label: 'Treino', sub: 'Jogo livre contra a CPU fácil, sem placar final', go: () => { ensureAudio(); startTraining() } },
    { id: 'comojogar', label: 'Como jogar', sub: 'Os 3 botões, força, bloqueio, bicicleta e pedir a bola', go: page('controles') },
    { id: 'ficha', label: 'Minha ficha', sub: 'Vitórias, Sharks, títulos e recordes', go: page('ficha') },
    { id: 'opcoes', label: 'Opções', sub: 'Arena, som, narrador, música e Spotify', go: page('opcoes') },
  ]
}

function TitleScreen() {
  const page = useHud((h) => h.page)
  if (page === 'title') return <div id="menu-root" className="absolute inset-0 select-none overflow-hidden"><PressStart /></div>
  return (
    <div id="menu-root" className="absolute inset-0 select-none overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#050b18]/95 via-[#050b18]/55 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[#050b18]/85 to-transparent" />
      {page === 'home' ? <Home /> : <SubPage page={page} />}
    </div>
  )
}

function Home() {
  const items = useMemo(homeItems, [])
  const [sel, setSel] = useState(0)
  const n = items.length
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); setSel((sel + 1) % n) }
      else if (e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); setSel((sel + n - 1) % n) }
      else if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); ensureAudio(); items[sel].go() }
      else if (e.code === 'Escape' || e.code === 'Backspace') { e.preventDefault(); useHud.getState().set({ page: 'title' }) }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [sel, items, n])
  return (
    <div className="no-bar relative flex h-full flex-col overflow-y-auto py-4 pl-[max(6vw,env(safe-area-inset-left))] pr-6">
      <div className="mb-6 mt-auto baixa:hidden empe:mb-4"><Logo /></div>
      <div className="mb-3 mt-auto hidden baixa:block"><Logo small /></div>
      <nav className="flex w-[min(460px,90vw)] flex-col gap-1.5 baixa:grid baixa:w-full baixa:max-w-[640px] baixa:grid-cols-2 baixa:gap-x-5 empe:w-full">
        {items.map((it, i) => (
          <MenuButton key={it.id} label={it.label} sub={it.sub} on={i === sel} onHover={() => setSel(i)} onClick={() => { ensureAudio(); it.go() }} />
        ))}
      </nav>
      <div className="mb-auto mt-6 flex flex-wrap items-center gap-4 text-[11px] font-bold tracking-wider text-white/50 toque:invisible toque:mt-0 toque:h-0">
        <span><Kbd>↑</Kbd><Kbd>↓</Kbd> navegar</span>
        <span><Kbd>ENTER</Kbd> / <Kbd>A</Kbd> selecionar</span>
        <span><Kbd>ESC</Kbd> / <Kbd>B</Kbd> voltar</span>
        <GamepadStatus />
      </div>
    </div>
  )
}

function GamepadStatus() {
  const [c, setC] = useState<boolean[]>([false, false, false, false])
  useEffect(() => { const t = setInterval(() => setC(gamepadsConnected()), 600); return () => clearInterval(t) }, [])
  const n = c.filter(Boolean).length
  return <span className={n ? 'text-emerald-300' : ''}><PadPhoto size="md" /> {n ? `${n} controle${n > 1 ? 's' : ''} conectado${n > 1 ? 's' : ''}` : 'conecte um controle e aperte um botão'}</span>
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <span className="mx-0.5 inline-flex min-w-[1.5rem] items-center justify-center rounded border border-white/25 bg-white/10 px-1.5 py-0.5 text-[10px] font-black text-white">{children}</span>
}

/* ------------------------------------------------------------------ páginas */

const PAGE_TITLE: Record<Page, string> = {
  title: '', home: '', carreira: 'Carreira', campeonato: 'Campeonatos', rei: 'Rei da Praia', local: '2 a 4 jogadores', mini: 'Minigames',
  online: 'Online', ficha: 'Minha ficha', opcoes: 'Opções', controles: 'Como jogar', arena: 'Arenas',
}

function SubPage({ page }: { page: Page }) {
  const back = useMemo(() => () => {
    const h = useHud.getState()
    if (page === 'arena') h.set({ page: 'opcoes' })
    else if (page === 'carreira' && h.careerAno !== null) h.set({ careerAno: null })
    else h.set({ page: 'home' })
  }, [page])
  usePageKeys(back)
  return (
    <div className="safe-x relative flex h-full flex-col py-6 baixa:py-3 empe:py-3" style={{ ['--px' as string]: '5vw' }}>
      <div className="mb-4 flex items-center gap-4 pr-24 toque:pr-12 baixa:mb-2 empe:gap-2">
        <Logo small />
        <span className="h-6 w-[3px] bg-yellow-300" />
        <div className="text-sm font-black tracking-[0.45em] text-yellow-300 empe:text-xs empe:tracking-widest">{PAGE_TITLE[page].toUpperCase()}</div>
        <button onClick={back} className="ml-auto flex items-center gap-2 text-xs font-black tracking-widest text-white/70 hover:text-white toque:py-3">
          <span className="toque:hidden"><Kbd>ESC</Kbd></span> VOLTAR
        </button>
      </div>
      <div key={page} className="menu-in min-h-0 flex-1 overflow-y-auto pr-2">
        {page === 'carreira' && <CareerPage />}
        {page === 'campeonato' && <CupPage />}
        {page === 'rei' && <KingPage />}
        {page === 'local' && <LocalPage />}
        {page === 'mini' && <MiniPage />}
        {page === 'online' && <OnlinePage />}
        {page === 'ficha' && <StatsPage />}
        {page === 'opcoes' && <OptionsPage />}
        {page === 'controles' && <ControlsPage />}
        {page === 'arena' && <div className="max-w-5xl"><ArenaPicker /></div>}
      </div>
    </div>
  )
}

const panel = 'rounded-2xl border border-white/10 bg-[#0a1428]/85 p-5 text-white shadow-2xl backdrop-blur-md'
const bigBtn = 'arcade-text -skew-x-12 bg-gradient-to-r from-yellow-300 to-amber-400 px-8 py-3 text-xl text-slate-900 shadow-[0_8px_30px_rgba(250,204,21,.35)] transition hover:scale-105 active:scale-95 disabled:opacity-40'
const softBtn = 'rounded-md bg-white/10 px-4 py-2 text-sm font-black text-white transition hover:bg-white/20 focus:outline focus:outline-2 focus:outline-yellow-300'

/** escolha de personagem por retrato */
function CharPicker({ value, onPick, exclude = [], label }: { value: string; onPick: (id: string) => void; exclude?: string[]; label: string }) {
  return (
    <div>
      <div className="mb-1.5 text-[10px] font-black tracking-[0.3em] text-white/60">{label}</div>
      <div className="flex flex-wrap gap-2">
        {CHARACTERS.map((c) => {
          const on = c.id === value, off = exclude.includes(c.id)
          return (
            <button key={c.id} disabled={off} onClick={() => onPick(c.id)}
              className={`relative w-[88px] overflow-hidden rounded-lg transition disabled:opacity-30 ${on ? 'scale-105 ring-4 ring-yellow-300' : 'ring-1 ring-white/20 hover:ring-white/60'}`}
              style={{ background: `linear-gradient(180deg, ${c.cor}55, #08122a 85%)` }}>
              <img src={portraitUrl(c.id)} alt="" draggable={false} className="aspect-[3/4] w-full object-cover object-top" />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-1.5 pb-1 pt-3 text-left text-[11px] font-black leading-tight">{c.nome}</div>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** escolha de arena por cartões */
function ArenaPicker({ value, onPick, compact }: { value?: string; onPick?: (id: string) => void; compact?: boolean }) {
  const cur = useHud((h) => h.arena)
  const v = value ?? cur
  const pick = onPick ?? ((id: string) => { useHud.getState().set({ arena: id }); savePref(ARENA_KEY, id); lobbyChanged() })
  return (
    <div className={`grid gap-2 ${compact ? 'grid-cols-4' : 'grid-cols-2 md:grid-cols-4'}`}>
      {ARENAS.map((a) => (
        <button key={a.id} onClick={() => pick(a.id)}
          className={`relative overflow-hidden rounded-lg p-3 text-left transition ${v === a.id ? 'ring-4 ring-yellow-300' : 'ring-1 ring-white/15 hover:ring-white/50'}`}
          style={{ background: `linear-gradient(135deg, ${a.cor}cc, #0a1428 75%)` }}>
          <div className="text-[10px] font-black tracking-widest text-white/70"><Icon n={a.base === 'praia' ? 'praia' : 'ginasio'} /> {a.base === 'praia' ? 'PRAIA' : 'GINÁSIO'} · {a.hora.toUpperCase()}</div>
          <div className={`fv-title italic leading-tight text-white ${compact ? 'text-base' : 'text-xl'}`}>{a.nome}</div>
          {!compact && <div className="text-[11px] font-semibold text-white/70">{a.cidade}</div>}
        </button>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ carreira */

function Dialogue({ lines, onDone, doneLabel }: { lines: Line[]; onDone: () => void; doneLabel: string }) {
  const [i, setI] = useState(0)
  const l = lines[Math.min(i, lines.length - 1)]
  const next = () => (i < lines.length - 1 ? setI(i + 1) : onDone())
  useEffect(() => {
    if (l?.who === 'narrador') say(l.text, 1)
  }, [l])
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); next() } }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  })
  if (!l) return null
  return <DialogueBox line={l} footer={<>
    <span className="text-xs font-bold text-white/50">{i + 1}/{lines.length} <span className="toque:hidden"> · Espaço/Enter/A</span></span>
    <button onClick={next} className={i < lines.length - 1 ? softBtn : bigBtn}>{i < lines.length - 1 ? 'Continuar ▸' : doneLabel}</button>
  </>} />
}

export function DialogueBox({ line, footer }: { line: Line; footer?: React.ReactNode }) {
  const sp = SPEAKERS[line.who]
  const c = sp ? null : charById(line.who)
  return (
    <div className="flex items-end gap-4">
      <div className="h-36 w-28 shrink-0 baixa:h-24 baixa:w-20 empe:h-24 empe:w-16 overflow-hidden rounded-xl ring-2 ring-white/30" style={{ background: `linear-gradient(180deg, ${sp?.cor ?? c!.cor}77, #08122a)` }}>
        {c ? <img src={portraitUrl(c.id)} alt="" className="h-full w-full object-cover object-top" /> : <div className="flex h-full items-center justify-center text-6xl"><Icon n={sp!.icon} size="full" /></div>}
      </div>
      <div className={`${panel} min-h-[9rem] flex-1`}>
        <div className="fv-title mb-1 text-lg italic" style={{ color: sp?.cor ?? c!.cor }}>{speakerName(line.who)}</div>
        <div className="text-lg font-semibold leading-snug">{line.text}</div>
        {footer && <div className="mt-3 flex items-center justify-end gap-3">{footer}</div>}
      </div>
    </div>
  )
}

/** troféu do ano (ou do torneio, com `nome`); ainda não conquistado, aparece só a silhueta */
function Trophy({ ano, won, nome, className = '' }: { ano: number | string; won: boolean; nome?: string; className?: string }) {
  return (
    <img src={trophyUrl(ano)} alt={won ? `Troféu: ${nome ?? ano}` : ''} draggable={false} loading="lazy" className={`object-contain ${className}`}
      style={won ? { filter: 'drop-shadow(0 10px 14px rgba(0,0,0,.55))' } : { filter: 'brightness(0) invert(1)', opacity: 0.16 }} />
  )
}

/** regras da época, em etiquetas */
function EraRules({ ano, vantagem }: { ano: number; vantagem: boolean }) {
  const r = rulesFor(ano, 0, vantagem)
  const tag = (t: string, on: boolean) => <span className={`rounded-md px-2 py-1 text-xs font-black ${on ? 'bg-yellow-300 text-slate-900' : 'bg-white/10 text-white/85'}`}>{t}</span>
  return (
    <div className="flex flex-wrap gap-1.5">
      {tag(sideLabel(r), false)}
      {tag('Quadra de 18 × 9 m', false)}
      {tag(r.sets[0].sideOut ? 'Vantagem: só pontua quem saca' : 'Todo rali vale ponto', false)}
      {tag(`Rede a ${r.netH.toFixed(2).replace('.', ',')} m`, false)}
      {tag(r.minTouches > 1 ? '2 ou 3 toques obrigatórios' : 'Vale devolver de primeira', false)}
      {tag(r.shark ? 'Com Shark Attack' : 'Shark ainda não existe', r.shark)}
    </div>
  )
}

/** nível dos rivais na carreira, do Fácil ao Ultimate */
function NivelPicker({ value, onPick }: { value: Difficulty; onPick: (n: Difficulty) => void }) {
  return (
    <div>
      <div className="grid grid-cols-4 gap-2 empe:grid-cols-2" role="radiogroup" aria-label="Nível">
        {NIVEIS.map((n) => {
          const on = n.id === value
          return (
            <button key={n.id} role="radio" aria-checked={on} onClick={() => onPick(n.id)}
              className={`rounded-lg px-3 py-2 text-center text-sm font-black transition ${on ? 'text-slate-900' : 'bg-[#0a1428]/85 text-white ring-1 ring-white/15 hover:ring-white/50'}`}
              style={on ? { background: n.cor } : undefined}>{n.nome}</button>
          )
        })}
      </div>
      <p className="mt-1.5 text-xs font-semibold text-white/80">{nivelById(value).desc}</p>
    </div>
  )
}

function CareerPage() {
  const [career, setCareer] = useState(loadCareer)
  const aberta = useHud((h) => h.careerAno)
  const old = useMemo(oldPair, [])
  const [eu, setEu] = useState(old?.eu ?? 'bruninho')
  const [par, setPar] = useState(old?.par ?? 'zeca')
  const [nivel, setNivel] = useState<Difficulty>('normal')
  const abrir = (s: number | null) => useHud.getState().set({ careerAno: s })
  // vale a partir da próxima partida
  const muda = (f: (c: Career) => void) => { const c = loadCareer(); if (!c) return; f(c); saveCareer(c); setCareer(c) }
  const mudaNivel = (n: Difficulty) => muda((c) => { c.nivel = n })

  if (!career) {
    return (
      <div className={`${panel} max-w-5xl`}>
        <div className="flex gap-6">
          <div className="min-w-0 flex-1">
            <div className="fv-title text-2xl italic">NOVA CARREIRA</div>
            <p className="mb-4 text-sm text-white/75">
              Jogue a história do futevôlei no Brasil, de 1965 até hoje. São {SEASONS.length} campeonatos, cada um com quartas, semi e final, as regras da época e o seu próprio troféu.
              Mudam o número de jogadores, a pontuação e a rede, e o Shark só aparece em 2002.
            </p>
            <div className="flex flex-col gap-4">
              <CharPicker label="SEU JOGADOR" value={eu} onPick={(id) => { setEu(id); if (id === par) setPar(CHARACTERS.find((c) => c.id !== id)!.id) }} />
              <CharPicker label="SUA DUPLA (CPU)" value={par} exclude={[eu]} onPick={setPar} />
            </div>
            <div className="mb-1.5 mt-4 text-[10px] font-black tracking-[0.3em] text-white/60">NÍVEL</div>
            <NivelPicker value={nivel} onPick={setNivel} />
            <button className={`${bigBtn} mt-5`} onClick={() => { const c: Career = { eu, par, aberta: 0, titulos: [], runs: {}, ultima: -1, vantagem: false, nivel, niveis: {} }; saveCareer(c); setCareer(c); abrir(0) }}>COMEÇAR EM 1965</button>
          </div>
          <Trophy ano={2026} won className="hidden h-[380px] self-center md:block baixa:!hidden" />
        </div>
      </div>
    )
  }

  if (aberta !== null && SEASONS[aberta] && aberta <= career.aberta) return <SeasonView key={aberta} career={career} s={aberta} onNivel={mudaNivel} onVantagem={(v) => muda((c) => { c.vantagem = v })} />

  const prox = temporadaAtual(career)
  return (
    <div className="max-w-6xl pb-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <img src={portraitUrl(career.eu)} alt="" className="h-12 w-12 rounded-full object-cover object-top ring-2 ring-yellow-300" />
        <img src={portraitUrl(career.par)} alt="" className="-ml-5 h-12 w-12 rounded-full object-cover object-top ring-2 ring-white/50" />
        <div className="mr-auto">
          <div className="fv-title text-xl italic text-white">{charById(career.eu).nome} & {charById(career.par).nome}</div>
          <div className="text-xs font-bold text-white/70"><Icon n="taca" /> {career.titulos.length} de {SEASONS.length} troféus</div>
        </div>
        <button className={softBtn} onClick={() => { if (confirm('Apagar a carreira atual, com os troféus, e começar outra?')) { saveCareer(null); setCareer(null); abrir(null) } }}>Nova carreira</button>
        <button className={`${bigBtn} !px-6 !py-2 !text-base`} onClick={() => abrir(prox)}>{career.runs[prox] ? `CONTINUAR ${SEASONS[prox].ano}` : `JOGAR ${SEASONS[prox].ano}`}</button>
      </div>
      <div className="mb-4 max-w-2xl"><NivelPicker value={career.nivel} onPick={mudaNivel} /></div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5 baixa:grid-cols-5 empe:grid-cols-2">
        {SEASONS.map((S, i) => {
          const open = i <= career.aberta, won = career.titulos.includes(S.ano), now = i === prox
          return (
            <button key={S.ano} disabled={!open} onClick={() => abrir(i)}
              className={`relative flex flex-col items-center rounded-xl p-3 text-center transition ${now ? 'ring-2 ring-yellow-300' : 'ring-1 ring-white/15'} ${open ? 'hover:ring-yellow-300' : ''}`}
              style={{ background: won ? 'radial-gradient(circle at 50% 38%, #3d5fa8, #0f1d3d 72%)' : 'linear-gradient(180deg, #14213d, #0a1428)' }}>
              <div className={`fv-title text-2xl italic leading-none ${open ? 'text-white' : 'text-white/60'}`}>{S.ano}</div>
              <Trophy ano={S.ano} won={won} className="my-2 h-36 baixa:h-24" />
              <div className={`text-xs font-black leading-tight ${open ? 'text-white' : 'text-white/60'}`}>{S.torneio}</div>
              <div className="mt-0.5 text-[11px] font-semibold text-white/60">
                {won ? <span className="text-yellow-300"><Icon n="certo" /> Campeão{career.niveis[S.ano] && <span style={{ color: nivelById(career.niveis[S.ano]).cor }}> · {nivelById(career.niveis[S.ano]).nome}</span>}</span> : !open ? <><Icon n="cadeado" /> Vença {SEASONS[i - 1].ano}</> : career.runs[i] ? ROUNDS[career.runs[i].fase] : 'Em aberto'}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** uma temporada: o que aconteceu no ano, as regras, a tabela e a conversa antes do jogo */
function SeasonView({ career, s, onNivel, onVantagem }: { career: Career; s: number; onNivel: (n: Difficulty) => void; onVantagem: (v: boolean) => void }) {
  const S: Season = SEASONS[s]
  const fase = faseAtual(career, s)
  const jogar = () => { ensureAudio(); playSeason(s) }
  // abre no topo (a linha do tempo podia estar rolada) e com o foco no botão, sem rolar até ele
  const topo = useRef<HTMLDivElement>(null), botao = useRef<HTMLButtonElement>(null)
  useEffect(() => { topo.current?.scrollIntoView({ block: 'start' }); botao.current?.focus({ preventScroll: true }) }, [])
  return (
    <div ref={topo} className="mx-auto max-w-5xl pb-6">
      <div className="flex gap-5 baixa:gap-3 empe:flex-col empe:items-center">
        <Trophy ano={S.ano} won className="h-[340px] shrink-0 baixa:h-[210px] empe:h-[200px]" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-4">
            <span className="fv-title text-6xl italic leading-none text-yellow-300 baixa:text-4xl">{S.ano}</span>
            <span className="fv-title text-3xl italic text-white baixa:text-xl">{S.torneio}</span>
          </div>
          <div className="mb-3 mt-1 text-sm font-bold text-white/70 baixa:mb-2">{S.cidade}</div>
          <div className={`${panel} !p-4 baixa:!p-3`}>
            <div className="mb-1 text-xs font-black text-yellow-300">Aconteceu de verdade</div>
            <p className="mb-3 text-[15px] font-medium leading-snug text-white/90 baixa:text-sm">{S.fato}</p>
            <EraRules ano={S.ano} vantagem={career.vantagem} />
          </div>
          {S.novidade && (
            <div className="mt-3 rounded-2xl bg-gradient-to-r from-yellow-300 to-amber-400 p-4 text-slate-900 baixa:p-3">
              <div className="text-lg font-black leading-tight">{S.novidade.titulo}</div>
              <p className="mt-1 text-sm font-semibold leading-snug">{S.novidade.texto}</p>
            </div>
          )}
          <div className="mt-3 grid grid-cols-3 gap-2">
            {S.fases.map((F, i) => {
              const [a, b] = rivals(career, s, i), feito = i < fase, agora = i === fase
              return (
                <div key={i} className={`rounded-xl p-2.5 text-white ${agora ? 'bg-[#1a2b52]/95 ring-2 ring-yellow-300' : 'bg-[#0a1428]/85 ring-1 ring-white/10'} ${feito ? 'opacity-60' : ''}`}>
                  <div className="text-xs font-black text-yellow-300">{ROUNDS[i]} {feito && <Icon n="certo" />}</div>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="flex shrink-0 empe:hidden">{[a, b].map((id, k) => <img key={id} src={portraitUrl(id)} alt="" className={`h-9 w-9 rounded-full object-cover object-top ring-1 ring-white/40 ${k ? '-ml-3' : ''}`} />)}</span>
                    <span className="min-w-0 text-xs font-bold leading-tight">{charById(a).nome} e {charById(b).nome}</span>
                  </div>
                  <div className="mt-1 text-[11px] font-semibold text-white/65">{F.local} · {setsLabel(rulesFor(S.ano, i, career.vantagem).sets)}</div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
      <div className="ml-auto mt-3 max-w-2xl"><NivelPicker value={career.nivel} onPick={onNivel} /></div>
      {temVantagem(S.ano) && (
        <button role="switch" aria-checked={career.vantagem} onClick={() => onVantagem(!career.vantagem)}
          className="ml-auto mt-2 flex w-full max-w-2xl items-center gap-3 rounded-lg bg-[#0a1428]/85 px-3 py-2 text-left text-white ring-1 ring-white/15 transition hover:ring-white/50">
          <span className={`relative h-5 w-9 shrink-0 rounded-full transition ${career.vantagem ? 'bg-yellow-300' : 'bg-white/25'}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${career.vantagem ? 'left-[18px]' : 'left-0.5'}`} /></span>
          <span className="text-xs font-semibold leading-snug"><b className="text-sm">Vantagem, como na época</b><br />{career.vantagem ? 'Só marca ponto quem está sacando. Quem ganha o rali na recepção leva apenas o saque.' : 'Desligada: todo rali vale ponto.'}</span>
        </button>
      )}
      <div className="mt-4">
        {fase === 0
          ? <Dialogue lines={S.intro(seasonCtx(career))} doneLabel="JOGAR ▸" onDone={jogar} />
          : <div className="flex justify-end"><button ref={botao} className={bigBtn} onClick={jogar}>JOGAR A {ROUNDS[fase].toUpperCase()} ▸</button></div>}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ campeonatos */

function CupPage() {
  const [cup, setCup] = useState(CUPS[0].id)
  const [eu, setEu] = useState(useHud.getState().chars[0])
  const [par, setPar] = useState(useHud.getState().chars[2])
  const c = CUPS.find((x) => x.id === cup)!
  const tacas = useMemo(() => loadStats().tacas, [])
  const vezes = tacas[c.id] ?? 0
  return (
    <div className="flex max-w-6xl flex-col gap-4 p-1">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {CUPS.map((x) => (
          <button key={x.id} onClick={() => setCup(x.id)}
            className={`flex items-center gap-2 rounded-xl p-3 text-left transition ${cup === x.id ? 'ring-4 ring-yellow-300' : 'ring-1 ring-white/15 hover:ring-white/50'}`}
            style={{ background: `linear-gradient(150deg, ${x.cor}cc, #0a1428 75%)` }}>
            <div className="min-w-0 flex-1">
              <div className="fv-title text-xl italic leading-tight text-white baixa:text-base">{x.nome}</div>
              <div className="mt-1 text-[11px] font-semibold text-white/75 baixa:hidden empe:hidden">{x.desc}</div>
              {!!tacas[x.id] && <div className="mt-1 text-xs font-black text-yellow-300"><Icon n="certo" /> Campeão{tacas[x.id] > 1 && ` ${tacas[x.id]}×`}</div>}
            </div>
            <Trophy ano={x.id} nome={x.nome} won={!!tacas[x.id]} className="h-28 shrink-0 baixa:h-16 empe:h-20" />
          </button>
        ))}
      </div>
      <div className={`${panel} flex items-center gap-6 baixa:items-start baixa:gap-3 empe:flex-col`}>
        <div className="min-w-0 flex-1">
        <div className="mb-3 grid grid-cols-3 gap-2">
          {ROUNDS.map((r, i) => (
            <div key={r} className="rounded-lg bg-white/5 p-2 text-sm">
              <div className="text-[10px] font-black tracking-widest text-yellow-300">{r.toUpperCase()}</div>
              <div className="font-black">{arenaById(c.arenas[i]).nome}</div>
              <div className="text-xs text-white/60">até {c.pontos[i]} · CPU {DIFFS.find((d) => d[0] === c.diffs[i])![1]}</div>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-3">
          <CharPicker label="SEU JOGADOR" value={eu} onPick={(id) => { setEu(id); if (id === par) setPar(CHARACTERS.find((q) => q.id !== id)!.id) }} />
          <CharPicker label="SUA DUPLA (CPU)" value={par} exclude={[eu]} onPick={setPar} />
        </div>
        <button className={`${bigBtn} mt-4`} onClick={() => { ensureAudio(); startCup(cup, eu, par) }}>DISPUTAR {c.art.toUpperCase()} {c.nome.toUpperCase()}</button>
        </div>
        <div className="flex w-[270px] shrink-0 flex-col items-center text-center baixa:w-[150px] empe:order-first empe:w-full">
          <Trophy key={c.id} ano={c.id} nome={c.nome} won className="menu-in h-[370px] baixa:h-[210px] empe:h-[180px]" />
          <div className={`mt-2 text-sm font-black ${vezes ? 'text-yellow-300' : 'text-white/75'}`}>
            {vezes ? <><Icon n="certo" /> {vezes > 1 ? `Campeão ${vezes} vezes` : 'Este troféu é seu'}</> : 'Vença a final e leve este troféu'}
          </div>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ rei da praia */

function KingPage() {
  const [eu, setEu] = useState(useHud.getState().chars[0])
  const [arena, setArena] = useState(useHud.getState().arena)
  return (
    <div className={`${panel} max-w-5xl`}>
      <p className="mb-4 text-sm text-white/75">
        Você e mais 3 jogadores. São <b>{KING_GAMES} jogos até {KING_POINTS}</b>, e a cada jogo você faz dupla com um deles contra os outros dois.
        Cada jogador soma os pontos da sua dupla. Quem tiver mais pontos no fim é coroado <b>Rei da Praia</b>.
      </p>
      <CharPicker label="SEU JOGADOR" value={eu} onPick={setEu} />
      <div className="mb-1.5 mt-4 text-[10px] font-black tracking-[0.3em] text-white/60">ARENA</div>
      <ArenaPicker value={arena} onPick={setArena} compact />
      <button className={`${bigBtn} mt-4`} onClick={() => { ensureAudio(); startKing(eu, arena) }}><Icon n="coroa" /> COMEÇAR</button>
    </div>
  )
}

/* ------------------------------------------------------------------ 2 a 4 jogadores (mesmo PC) */

const POS = [
  { slot: 0, label: 'Azul · jogador 1', team: 0 }, { slot: 2, label: 'Azul · jogador 2', team: 0 },
  { slot: 1, label: 'Laranja · jogador 1', team: 1 }, { slot: 3, label: 'Laranja · jogador 2', team: 1 },
]
const LOCAL_CHOICES: (Device | 'cpu')[] = ['cpu', ...(isTouch ? ['toque' as const] : []), 'kb1', 'kb2', 'kb3', 'gp0', 'gp1', 'gp2', 'gp3']
const PRESETS: { nome: string; v: (Device | 'cpu')[] }[] = [
  { nome: '1 × 1 (J1 contra J2)', v: ['kb1', 'kb2', 'cpu', 'cpu'] },
  { nome: '2 × CPU (J1 e J2 juntos)', v: ['kb1', 'cpu', 'kb2', 'cpu'] },
  { nome: '2 × 2 (teclado + controles)', v: ['kb1', 'kb2', 'gp0', 'gp1'] },
  { nome: '3 jogadores', v: ['kb1', 'kb2', 'gp0', 'cpu'] },
]

function LocalPage() {
  const [dev, setDev] = useState<(Device | 'cpu')[]>(isTouch ? ['toque', 'gp0', 'cpu', 'cpu'] : ['kb1', 'kb2', 'cpu', 'cpu'])
  const [pads, setPads] = useState<boolean[]>([false, false, false, false])
  useEffect(() => { const t = setInterval(() => setPads(gamepadsConnected()), 500); return () => clearInterval(t) }, [])
  const cycle = (slot: number, dir: number) => {
    const used = dev.filter((d, i) => i !== slot && d !== 'cpu')
    let i = LOCAL_CHOICES.indexOf(dev[slot])
    for (let n = 0; n < LOCAL_CHOICES.length; n++) {
      i = (i + dir + LOCAL_CHOICES.length) % LOCAL_CHOICES.length
      if (!used.includes(LOCAL_CHOICES[i] as Device)) break
    }
    const nd = [...dev]; nd[slot] = LOCAL_CHOICES[i]; setDev(nd)
  }
  const humans = dev.filter((d) => d !== 'cpu').length
  const go = () => {
    const control = [-1, -1, -1, -1]
    const devices: Device[][] = []
    let pad = 0
    for (let i = 0; i < 4; i++) if (dev[i] !== 'cpu') { control[i] = pad; devices[pad] = [dev[i] as Device]; pad++ }
    launch('fute-local', { kind: 'local', control, devices, title: `${humans} jogadores · mesmo PC` })
  }
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <div className={panel}>
        <div className="mb-2 text-sm text-white/75">Cada jogador controla <b>um</b> boneco. Escolha quem joga em cada posição e com o quê. Posições sem jogador ficam com a CPU.</div>
        <div className="mb-3 flex flex-wrap gap-2">
          {PRESETS.map((p) => <button key={p.nome} className={softBtn} onClick={() => setDev(p.v)}>{p.nome}</button>)}
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          {POS.map((p) => {
            const d = dev[p.slot]
            const pad = control(dev)[p.slot]
            const gpMissing = d !== 'cpu' && d.startsWith('gp') && !pads[+d.slice(2)]
            return (
              <div key={p.slot} className="flex items-center gap-3 rounded-xl bg-white/5 p-3" style={{ borderLeft: `5px solid ${TEAMS[p.team].color}` }}>
                <img src={portraitUrl(useHud.getState().chars[p.slot])} alt="" className="h-12 w-12 rounded object-cover object-top" />
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-black tracking-widest" style={{ color: TEAMS[p.team].color }}>{p.label.toUpperCase()}</div>
                  <div className="font-black">{d === 'cpu' ? <><Icon n="cpu" /> CPU</> : `${pad >= 0 ? `J${pad + 1} · ` : ''}${DEVICE_LABEL[d]}`}</div>
                  {d !== 'cpu' && d !== 'toque' && <div className="text-[11px] text-white/60">{hintLine(d)}</div>}
                  {gpMissing && <div className="text-[11px] font-bold text-amber-300">controle não detectado: conecte e aperte um botão</div>}
                </div>
                <button className={softBtn} onClick={() => cycle(p.slot, -1)}>◀</button>
                <button className={softBtn} onClick={() => cycle(p.slot, 1)}>▶</button>
              </div>
            )
          })}
        </div>
        <div className="mt-2 text-xs text-white/50">
          Dica: até 2 pessoas cabem no teclado (WASD e setas); a 3ª pode usar o teclado numérico, mas alguns teclados não registram muitas teclas juntas — para 3 ou 4 jogadores, use controles.
        </div>
      </div>
      <div className="flex items-center gap-4">
        <button className={bigBtn} disabled={humans === 0} onClick={go}>ESCOLHER PERSONAGENS ▸</button>
        <span className="text-sm font-bold text-white/60">{humans} jogador{humans === 1 ? '' : 'es'} humano{humans === 1 ? '' : 's'}</span>
      </div>
    </div>
  )
}
const control = (dev: (Device | 'cpu')[]) => { let p = 0; return dev.map((d) => (d === 'cpu' ? -1 : p++)) }
const hintLine = (d: Device) => { const k = KEY_HINT[d]; return `${k.move} mover · ${k.touch} tocar · ${k.place} colocar · ${k.ret} devolver` }

/* ------------------------------------------------------------------ minigames */

function MiniPage() {
  const chars = useHud((h) => h.chars)
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <div className="grid gap-3 md:grid-cols-3">
        {MINIGAMES.map((m) => (
          <button key={m.id} onClick={() => { ensureAudio(); startMinigame(m.id) }}
            className="rounded-2xl p-5 text-left ring-1 ring-white/15 transition hover:scale-[1.02] hover:ring-yellow-300 focus:ring-4 focus:ring-yellow-300"
            style={{ background: `linear-gradient(150deg, ${m.cor}cc, #0a1428 70%)` }}>
            <div className="text-5xl"><Icon n={m.icon} size="full" /></div>
            <div className="fv-title mt-1 text-2xl italic text-white">{m.nome}</div>
            <div className="text-sm font-semibold text-white/85">{m.desc}</div>
            <div className="mt-2 text-xs text-white/65">{m.como}</div>
            <div className="mt-3 inline-block rounded bg-black/30 px-2 py-0.5 text-xs font-black text-yellow-200">Recorde: {miniBest(m.id)}</div>
          </button>
        ))}
      </div>
      <div className={`${panel} flex items-center gap-4`}>
        <div className="text-sm text-white/70">Você joga com <b>{charById(chars[0]).nome}</b> e a dupla é <b>{charById(chars[2]).nome}</b> (troque na Exibição). Arena:</div>
        <div className="flex-1"><ArenaPicker compact /></div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ online */

function OnlinePage() {
  const net = useNet()
  const chars = useHud((h) => h.chars)
  const [name, setName] = useState(() => { try { return localStorage.getItem('futevolei-3d-nome') || 'Jogador' } catch { return 'Jogador' } })
  const [locals, setLocals] = useState(1)
  const [code, setCode] = useState('')
  const [url, setUrl] = useState(defaultServer)
  const [myLocal, setMyLocal] = useState(0)
  const saveName = (n: string) => { setName(n); try { localStorage.setItem('futevolei-3d-nome', n) } catch { /* ignore */ } }

  if (net.status === 'off' || net.status === 'error' || net.status === 'connecting') {
    return (
      <div className="grid max-w-5xl gap-4 md:grid-cols-2">
        <div className={panel}>
          <div className="fv-title mb-3 text-xl italic">{isTouch ? 'SEU APARELHO' : 'SEU PC'}</div>
          <label className="mb-1 block text-[10px] font-black tracking-[0.3em] text-white/60">SEU NOME</label>
          <input value={name} maxLength={16} onChange={(e) => saveName(e.target.value)} className="mb-3 w-full rounded-md bg-white/10 px-3 py-2 font-bold text-white outline-none focus:ring-2 focus:ring-yellow-300" />
          <div className="mb-1 text-[10px] font-black tracking-[0.3em] text-white/60">JOGADORES NESTE {isTouch ? 'APARELHO' : 'PC'}</div>
          <div className="mb-3 flex gap-2">
            {[1, 2].map((n) => <button key={n} onClick={() => setLocals(n)} className={`${softBtn} ${locals === n ? '!bg-yellow-300 !text-slate-900' : ''}`}>{n} {n === 1 ? (isTouch ? '(toque ou controle)' : '(teclado ou controle)') : '(WASD + setas / 2 controles)'}</button>)}
          </div>
          <details className="mb-1" open={!!net.error && url !== defaultServer()}>
          <summary className="mb-1 cursor-pointer text-[10px] font-black tracking-[0.3em] text-white/60">SERVIDOR (AVANÇADO)</summary>
          <input value={url} onChange={(e) => setUrl(e.target.value)} className="mb-1 w-full rounded-md bg-white/10 px-3 py-2 font-mono text-sm text-white outline-none focus:ring-2 focus:ring-yellow-300" />
          <div className="text-[11px] text-white/50">Padrão: o mesmo endereço onde o jogo está aberto.</div>
          </details>
          {net.error && <div className="mt-3 rounded bg-red-500/20 px-3 py-2 text-sm font-bold text-red-200">{net.error}</div>}
          {net.status === 'connecting' && <div className="mt-3 text-sm font-bold text-yellow-200">Conectando…</div>}
        </div>
        <div className="flex flex-col gap-4">
          <div className={panel}>
            <div className="fv-title text-xl italic">CRIAR SALA</div>
            <p className="mb-3 text-sm text-white/70">A partida roda neste aparelho e os outros entram com o código.</p>
            <button className={bigBtn} onClick={() => hostRoom(name, locals, url)}>CRIAR SALA</button>
          </div>
          <div className={panel}>
            <div className="fv-title text-xl italic">ENTRAR NUMA SALA</div>
            <div className="mt-2 flex gap-2">
              <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CÓDIGO" maxLength={4}
                className="w-36 rounded-md bg-white/10 px-3 py-2 text-center font-mono text-2xl font-black tracking-[0.3em] text-white outline-none focus:ring-2 focus:ring-yellow-300" />
              <button className={bigBtn} disabled={code.length !== 4} onClick={() => joinRoom(code, name, locals, url)}>ENTRAR</button>
            </div>
          </div>
          <div className="text-xs leading-relaxed text-white/60">
            <b>Como jogar junto:</b> todos abrem o jogo no mesmo endereço, cada um no seu aparelho (computador ou celular). Um cria a sala e passa o código; os outros digitam o código e entram.
            Dá para misturar: 2 pessoas num PC + 1 em outro, 2 e 2, ou 4 aparelhos com 1 cada. Quem cria a sala deve ter a melhor internet e deixar o jogo aberto na tela.
          </div>
        </div>
      </div>
    )
  }

  const host = net.role === 'host'
  const mine = (s: typeof net.slots[number]) => s.kind === 'human' && s.peer === net.myId
  return (
    <div className="flex max-w-6xl flex-col gap-4">
      <div className={`${panel} flex flex-wrap items-center gap-6`}>
        <div>
          <div className="text-[10px] font-black tracking-[0.3em] text-white/60">CÓDIGO DA SALA</div>
          <div className="font-mono text-5xl font-black tracking-[0.25em] text-yellow-300">{net.code}</div>
        </div>
        <div className="text-sm text-white/75">
          <div>{host ? 'Você é o host. Passe o código para os outros.' : 'Conectado! Aguardando o host começar.'}</div>
          <div className="mt-1 text-xs text-white/55">Aparelhos na sala: {1 + net.peers.length}/4 · {[{ id: 0, name: host ? `${name} (host)` : 'host', locals: 0 }, ...net.peers].map((p) => p.name).join(', ')}</div>
        </div>
        {locals > 1 && (
          <div className="flex items-center gap-2 text-xs font-bold">
            Clicar num lugar coloca:
            {[0, 1].map((l) => <button key={l} onClick={() => setMyLocal(l)} className={`${softBtn} ${myLocal === l ? '!bg-yellow-300 !text-slate-900' : ''}`}>Jogador {l + 1} deste PC</button>)}
          </div>
        )}
        <button className={`${softBtn} ml-auto`} onClick={leave}>Sair da sala</button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {[0, 1].map((team) => (
          <div key={team} className={panel} style={{ borderTop: `4px solid ${TEAMS[team].color}` }}>
            <div className="fv-title mb-2 text-lg italic" style={{ color: TEAMS[team].color }}>TIME {TEAMS[team].name}</div>
            {[team, team + 2].map((slot) => {
              const s = net.slots[slot]
              return (
                <div key={slot} className={`mb-2 flex items-center gap-3 rounded-xl p-2 ${mine(s) ? 'bg-yellow-300/15 ring-2 ring-yellow-300' : 'bg-white/5'}`}>
                  <img src={portraitUrl(chars[slot])} alt="" className="h-14 w-14 rounded object-cover object-top" />
                  <div className="min-w-0 flex-1">
                    <div className="font-black">{s.kind === 'human' ? <><PadPhoto /> {s.name}</> : <><Icon n="cpu" /> CPU</>}</div>
                    <div className="flex items-center gap-1 text-xs text-white/60">
                      {host && <button className="px-1 hover:text-white" onClick={() => { const c = pickChar(chars, slot, cycleChar(chars[slot], -1)); useHud.getState().set({ chars: c }); saveChars(c); lobbyChanged() }}>◀</button>}
                      {charById(chars[slot]).nome}
                      {host && <button className="px-1 hover:text-white" onClick={() => { const c = pickChar(chars, slot, cycleChar(chars[slot], 1)); useHud.getState().set({ chars: c }); saveChars(c); lobbyChanged() }}>▶</button>}
                    </div>
                  </div>
                  <button className={softBtn} onClick={() => pickSlot(slot, myLocal)}>{mine(s) ? 'Sair' : 'Jogar aqui'}</button>
                  {host && s.kind === 'human' && !mine(s) && <button className={softBtn} onClick={() => clearSlot(slot)}>CPU</button>}
                </div>
              )
            })}
          </div>
        ))}
      </div>

      {host ? (
        <div className={`${panel} flex flex-col gap-3`}>
          <div className="flex flex-wrap items-center gap-6">
            <Choice label="PONTOS" value={String(net.winScore)} options={[['6', '6'], ['8', '8'], ['10', '10'], ['12', '12']]} onPick={(v) => setLobby({ winScore: +v })} />
            <Choice label="CPU" value={net.diff} options={DIFFS} onPick={(d) => setLobby({ diff: d })} />
          </div>
          <ArenaPicker compact />
          <button className={bigBtn} onClick={startOnline}>COMEÇAR PARTIDA ▸</button>
        </div>
      ) : (
        <div className={`${panel} text-center text-white/70`}>
          Arena: <b>{arenaById(useHud.getState().arena).nome}</b> · até {net.winScore} · CPU {DIFFS.find((d) => d[0] === net.diff)![1]}<br />
          <span className="text-sm">Escolha seu lugar clicando em "Jogar aqui". O host escolhe arena, personagens e começa a partida.</span>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ minha ficha */

function StatsPage() {
  const s = loadStats()
  const career = loadCareer()
  const box = (label: string, v: string | number, cor = '#ffd23f') => (
    <div className="rounded-xl bg-white/5 p-4">
      <div className="text-[10px] font-black tracking-[0.3em] text-white/60">{label}</div>
      <div className="fv-title text-4xl italic" style={{ color: cor }}>{v}</div>
    </div>
  )
  return (
    <div className="max-w-5xl">
      <div className={`${panel} mb-4 flex items-center gap-4`}>
        <img src={portraitUrl(career?.eu ?? useHud.getState().chars[0])} alt="" className="h-20 w-20 rounded-xl object-cover object-top ring-2 ring-yellow-300" />
        <div>
          <div className="fv-title text-3xl italic">{charById(career?.eu ?? useHud.getState().chars[0]).nome}</div>
          <div className="text-sm text-white/70">Carreira: {career ? `${career.titulos.length}/${SEASONS.length} troféus` : 'não começada'}</div>
          <div className="text-sm text-white/70">Campeonatos: {CUPS.filter((c) => s.tacas[c.id]).length}/{CUPS.length} troféus</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {box('JOGOS', s.jogos, '#ffffff')}
        {box('VITÓRIAS', s.vitorias, '#3bff9a')}
        {box('APROVEITAMENTO', s.jogos ? `${Math.round((s.vitorias / s.jogos) * 100)}%` : '—', '#7fe3ff')}
        {box('PONTOS', s.pontos)}
        {box('SHARK ATTACKS', s.sharks, '#ff8a1f')}
        {box('CABEÇADAS', s.cabecadas, '#ff8a1f')}
        {box('BLOQUEIOS', s.bloqueios, '#ff8a1f')}
        {box('ACES', s.aces, '#ff8a1f')}
        {box('TÍTULOS', s.titulos, '#ffd23f')}
        {box('REI DA PRAIA', s.reiDaPraia, '#ffd23f')}
        {MINIGAMES.map((m) => <div key={m.id}>{box(`RECORDE · ${m.nome.toUpperCase()}`, s.minigames[m.id] ?? 0, m.cor)}</div>)}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ opções */

function Choice<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="mb-3">
      <div className="mb-1.5 text-[10px] font-black tracking-[0.3em] text-white/60">{label}</div>
      <div className="flex gap-1.5">
        {options.map(([v, l]) => (
          <button key={v} onClick={() => onPick(v)}
            className={`min-w-[64px] flex-1 -skew-x-12 px-3 py-2 text-sm font-black transition focus:outline focus:outline-2 focus:outline-yellow-300 ${value === v ? 'bg-yellow-300 text-slate-900' : 'bg-white/10 text-white hover:bg-white/20'}`}>
            <span className="inline-block skew-x-12">{l}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="mb-3">
      <div className="mb-1 flex justify-between text-[10px] font-black tracking-[0.3em] text-white/60"><span>{label}</span><span>{Math.round(value * 100)}%</span></div>
      <input type="range" min={0} max={1} step={0.05} value={value} onChange={(e) => onChange(+e.target.value)} className="w-full accent-yellow-300" />
    </div>
  )
}

/**
 * Opções (menu principal e pausa). Na partida (inGame) some o que só vale para a próxima
 * partida (dificuldade, arena) e "Controles" abre o Como jogar pela pausa.
 */
export function OptionsPage({ inGame = false, onControls }: { inGame?: boolean; onControls?: () => void } = {}) {
  const { diff, camMode, graphics, music, musicVol, narrator, sfxVol, set } = useHud()
  return (
    <div className="grid max-w-6xl gap-4 md:grid-cols-2">
      <div className={panel}>
        <div className="fv-title mb-3 text-xl italic">JOGO</div>
        {!inGame && <Choice label="DIFICULDADE DA CPU" value={diff} options={DIFFS} onPick={(d) => set({ diff: d })} />}
        <Choice label="CÂMERA (C)" value={camMode} options={[['diagonal', 'Diagonal'], ['tv', 'TV'], ['lateral', 'Lateral'], ['fundo', 'Fundo']] as [CamMode, string][]} onPick={(c) => { set({ camMode: c }); savePref(CAM_KEY, c) }} />
        <Choice label="GRÁFICOS (G)" value={graphics} options={[['alto', 'Alto'], ['leve', 'Leve']]} onPick={(gq) => { set({ graphics: gq }); savePref('futevolei-3d-graficos', gq) }} />
        <div className="mt-2 flex gap-2">
          {!inGame && <button className={softBtn} onClick={() => set({ page: 'arena' })}><Icon n="ginasio" /> Arenas ({ARENAS.length})</button>}
          <button className={softBtn} onClick={() => (onControls ? onControls() : set({ page: 'controles' }))}><PadPhoto /> Controles</button>
        </div>
      </div>
      <div className={panel}>
        <div className="fv-title mb-3 text-xl italic">SOM</div>
        <Choice label="MÚSICA AMBIENTE" value={music ? 'on' : 'off'} options={[['on', 'Ligada'], ['off', 'Desligada']]} onPick={(v) => { set({ music: v === 'on' }); savePref('futevolei-3d-musica', v); setMusic({ enabled: v === 'on' }) }} />
        <Slider label="VOLUME DA MÚSICA" value={musicVol} onChange={(v) => { set({ musicVol: v }); savePref('futevolei-3d-musica-vol', String(v)); setMusic({ volume: v }) }} />
        <Slider label="VOLUME DOS EFEITOS E TORCIDA" value={sfxVol} onChange={(v) => { set({ sfxVol: v }); savePref('futevolei-3d-sfx-vol', String(v)); setSfxVolume(v) }} />
        <Choice label="NARRADOR" value={narrator ? 'on' : 'off'} options={[['on', 'Ligado'], ['off', 'Desligado']]} onPick={(v) => { set({ narrator: v === 'on' }); savePref('futevolei-3d-narrador', v); setNarrator(v === 'on'); if (v === 'on') say('Narrador ligado! Bora pro jogo!', 3) }} />
        {narrator && <VoicePicker />}
        <button className={softBtn} onClick={() => set({ spotify: true })}><SpotifyLogo size="md" /> Abrir player do Spotify</button>
        <div className="mt-2 text-xs text-white/55">Com o Spotify tocando, a trilha do jogo abaixa sozinha.</div>
      </div>
    </div>
  )
}

export function ControlsPage() {
  // teclado (J1) e controle lado a lado: os mesmos botões nos dois
  const K = ({ k, pad }: { k: string; pad: string }) => (
    <span className="inline-flex items-center gap-1 whitespace-nowrap align-middle">
      <Kbd>{k}</Kbd><span className="text-[10px] text-white/40">ou</span><Kbd>{pad}</Kbd>
    </span>
  )
  const rows: { k: string; pad: string; cells: string[] }[] = [
    { k: 'K', pad: 'A / ✕', cells: ['Passe, no 1º ou no 2º toque (não levanta)', 'Ataque forte (Shark perto da rede)', 'Forte', 'Bloqueio rápido (Shark)'] },
    { k: 'J', pad: 'X / □', cells: ['Levanta para o parceiro cortar: só este botão levanta', 'Ataque colocado (cabeçada)', 'Viagem: rasante e difícil', 'Bloqueio alto (salto)'] },
    { k: 'I', pad: 'Y / △', cells: ['Manda direto para o outro lado', 'Largada: curtinha na rede, passa por cima do bloqueio', 'Fraco e preciso', '—'] },
    { k: 'L', pad: 'B / ○', cells: ['—', 'Ataque curto: aperte antes e depois K (Shark) ou J (cabeçada)', '—', '—'] },
  ]
  const others: [string, Device][] = [['Teclado J2', 'kb2'], ['Teclado J3', 'kb3']]
  return (
    <div className="grid max-w-5xl gap-4">
      {isTouch && (
        <div className={panel}>
          <div className="fv-title mb-2 text-lg italic text-emerald-300">No celular</div>
          <p className="text-sm text-white/85">Jogue com a tela deitada. O polegar esquerdo, em qualquer ponto da metade esquerda, corre e mira. À direita, <b>ATACAR</b> e <b>DEFENDER</b> mudam de nome com a jogada: <b>DEFENDER</b> recebe, defende o ataque (fica verde na hora certa) e bloqueia na rede; <b>ATACAR</b> saca e corta. Pode apertar antes: segurando, o atleta espera a bola e executa. No ataque e no saque, segure para ganhar força e solte. O botão pequeno levanta para o parceiro ou ataca de cabeça.</p>
        </div>
      )}
      <div className={panel}>
        <p className="mb-2 text-sm text-white/85">
          Você controla <b>um jogador</b>; o parceiro joga sozinho e cobre a parte da quadra que você deixa vazia.
          <K k="WASD" pad="analógico" /> corre e mira.
        </p>
        <p className="mb-3 text-sm text-white/85">
          <b>Segure</b> o botão para ganhar força e <b>solte antes de tocar na bola</b>: o atleta corre e executa na hora certa.
          A <b>barra de força</b> acima do jogador e a seta no chão vão do <span className="text-yellow-300">amarelo</span> ao <span className="text-red-400">vermelho</span> (pisca branco na força máxima), e quanto mais força, menos dá para mudar a mira.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-white/15 text-yellow-200">
                <th className="py-2 pr-3" />
                <th className="py-2 pr-3">Recebendo</th>
                <th className="py-2 pr-3">Bola levantada ou 3º toque</th>
                <th className="py-2 pr-3">No saque</th>
                <th className="py-2">Rivais atacando</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.k} className="border-b border-white/10 align-top">
                  <td className="py-2 pr-3"><K k={r.k} pad={r.pad} /></td>
                  {r.cells.map((c, i) => <td key={i} className="py-2 pr-3 text-white/85">{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 space-y-2 text-sm text-white/85">
          <p><b>Bloqueio:</b> quando o <span className="text-sky-300">círculo azul</span> aparecer na rede, segure <K k="K" pad="A" /> ou <K k="J" pad="X" /> para correr até lá e <b>solte na hora em que o rival bater na bola</b>. <b>O bloqueio não conta como toque:</b> se a bola espirrar para o seu campo, o próximo toque é o 1º (pode ser até de quem bloqueou).</p>
          <p><b>Alvo:</b> nos ataques e nas bolas para o outro lado aparece uma mira na quadra adversária. Enquanto você segura o botão, <K k="WASD" pad="analógico" /> move a mira; com mais força ela anda mais devagar. A bola cai ali (com um pouco de erro, maior com muita força).</p>
          <p><b>Ataque curto:</b> aperte <K k="L" pad="B" /> (no celular, <b>CURTO</b>) antes do ataque e depois escolha: <K k="K" pad="A" /> para o Shark ou <K k="J" pad="X" /> para a cabeçada. A bola cai logo atrás da rede, longe de quem defende no fundo, e passa por cima do bloqueio. Apertar de novo desliga.</p>
          <p><b>Largada:</b> com a bola levantada para você e um rival subindo para bloquear, aperte <K k="I" pad="Y" />: a bola sai curtinha por cima do bloqueio e morre logo atrás da rede.</p>
          <p><b>Bicicleta:</b> com a bola levantada a uns dois metros da rede, segure <K k="K" pad="A" /> até a força máxima. Sai mais rápida que os outros ataques, mas você cai na areia e demora a levantar.</p>
          <p><b>Pedir a bola:</b> quando a bola é do parceiro, aperte <K k="K" pad="A" /> para ele levantar perto da rede, <K k="J" pad="X" /> para levantar mais atrás, ou <K k="I" pad="Y" /> para mandar direto. Se o ataque é dele, o botão escolhe o golpe e a mira escolhe o lado.</p>
          <p><b>Salvar no chão:</b> escolha o toque mesmo que pareça que não dá: se ele for chegar atrasado, longe ou perto, o atleta dá uma rasteira e salva com o pé. Com a bola na frente ele desliza e levanta logo; se ela já passou dele, gira e varre com a perna, e demora um pouco mais para levantar.</p>
          <p><b>Defesa:</b> contra um ataque o atleta corre sozinho; aperte qualquer botão quando o anel ficar <span className="text-emerald-300">verde</span>.</p>
          <p>O aviso <span className="text-emerald-300">▼ ATACAR</span> piscando mostra que a bola foi levantada para você atacar. O círculo laranja mostra onde a bola vai cair. Anel <span className="text-red-400">vermelho</span> = não pode tocar de novo.</p>
          <p>As duplas <b>viram a quadra a cada terço do set</b>, e o jogo avisa antes. No saque, <b>viagem</b> é rasante e difícil de receber, mas pode parar na rede.</p>
        </div>
      </div>
      <div className={panel}>
        <div className="fv-title mb-2 text-lg italic text-emerald-300">Outros teclados e teclas gerais</div>
        <div className="grid gap-1 text-sm text-white/85 md:grid-cols-2">
          {others.map(([t, d]) => { const k = KEY_HINT[d]; return (
            <div key={d}><b>{t}:</b> <Kbd>{k.move}</Kbd> mover · <Kbd>{k.touch}</Kbd> = K · <Kbd>{k.place}</Kbd> = J · <Kbd>{k.ret}</Kbd> = I</div>
          ) })}
          <div><b>Controle:</b> RB/RT também = A · LB = X · B/○ e LT = Y · START pausa</div>
          <div><Kbd>Espaço</Kbd> também = K · <Kbd>C</Kbd> câmera · <Kbd>P</Kbd>/<Kbd>Esc</Kbd> pausa · <Kbd>M</Kbd> som · <Kbd>G</Kbd> gráficos</div>
        </div>
      </div>
    </div>
  )
}

/** voz do narrador: lista as vozes em português do navegador, da mais humana para a mais robótica */
function VoicePicker() {
  const [voices, setVoices] = useState(() => narratorVoices())
  const [cur, setCur] = useState(narratorVoiceName())
  useEffect(() => {
    const s = window.speechSynthesis
    if (!s) return
    const up = () => { setVoices(narratorVoices()); setCur(narratorVoiceName()) }
    s.addEventListener('voiceschanged', up)
    const t = setTimeout(up, 400)
    return () => { s.removeEventListener('voiceschanged', up); clearTimeout(t) }
  }, [])
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-[10px] font-black tracking-[0.3em] text-white/60">VOZ</span>
      <select value={cur} onChange={(e) => { setNarratorVoice(e.target.value); setCur(narratorVoiceName()); say('Que pancada! Ponto para a dupla azul!', 3) }}
        className="max-w-[22rem] rounded-md bg-white/10 px-2 py-1 text-white">
        <option value={GAME_VOICE} className="text-slate-900">Faber · voz do jogo (recomendada)</option>
        {voices.map((v) => <option key={v.name} value={v.name} className="text-slate-900">{v.name} · navegador</option>)}
      </select>
      <span className="text-xs text-white/50">A voz do jogo é gravada e funciona sem internet; as do navegador variam com o sistema.</span>
    </div>
  )
}

/* ------------------------------------------------------------------ seleção de duplas */

const pickSave = (id: string) => {
  const h = useHud.getState()
  const chars = pickChar(h.chars, h.selSlot, id)
  h.set({ chars }); saveChars(chars)
}
/** anda pelo elenco inteiro; quem já está escalado troca de lugar com o atual */
const pickCycle = (dir: number) => {
  const h = useHud.getState()
  pickSave(cycleChar(h.chars[h.selSlot], dir))
}
const leaveSelect = () => useHud.getState().set({ screen: 'menu', page: pending.kind === 'local' ? 'local' : 'home' })

/** tamanho da janela (o mesmo do Canvas) */
function useWindowSize() {
  const [s, setS] = useState(() => ({ w: innerWidth, h: innerHeight }))
  useEffect(() => {
    const on = () => setS({ w: innerWidth, h: innerHeight })
    addEventListener('resize', on)
    return () => removeEventListener('resize', on)
  }, [])
  return s
}

/** passar o mouse (ou arrastar o dedo) sobre o personagem gira ele: atravessar a coluna dá uma volta */
const spinProps = (s: number, col: number) => ({
  onPointerEnter: (e: ReactPointerEvent) => spinStart(s, e.clientX),
  onPointerDown: (e: ReactPointerEvent) => spinStart(s, e.clientX),
  onPointerMove: (e: ReactPointerEvent) => spinMove(s, e.clientX, col),
  onPointerLeave: () => spinEnd(s),
  onPointerCancel: () => spinEnd(s),
})

function SelectScreen() {
  const chars = useHud((h) => h.chars), selSlot = useHud((h) => h.selSlot), diff = useHud((h) => h.diff)
  const { w, h } = useWindowSize()
  const L = selectLayout(w, h, selSlot)

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const h = useHud.getState()
      const i = SLOT_ORDER.indexOf(h.selSlot)
      if (e.code === 'ArrowRight' || e.code === 'KeyD') { e.preventDefault(); pickCycle(1) }
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') { e.preventDefault(); pickCycle(-1) }
      else if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'Tab') { e.preventDefault(); h.set({ selSlot: SLOT_ORDER[(i + 1) % 4] }) }
      else if (e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); h.set({ selSlot: SLOT_ORDER[(i + 3) % 4] }) }
      else if (e.code === 'Enter') { e.preventDefault(); startSelected() }
      else if (e.code === 'Escape' || e.code === 'Backspace') leaveSelect()
      else if (/^Digit[1-5]$/.test(e.code)) {
        const c = CHARACTERS[+e.code.slice(5) - 1]
        if (c) pickSave(c.id)
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  const cpuTeam = [0, 1].some((t) => !pending.control.some((c, i) => c >= 0 && i % 2 === t))
  const humans = pending.control.filter((c) => c >= 0).length
  const cardW = Math.round(Math.min(L.card * (L.compact ? 0.95 : 0.86), (w - 24 - 4 * 8) / 5))

  const diffs = cpuTeam && (
    <div className="flex items-center gap-1.5 text-[11px] font-bold text-white/70">
      <span className="mr-1 tracking-widest">CPU</span>
      {DIFFS.map(([d, l]) => (
        <button key={d} onClick={() => useHud.getState().set({ diff: d })} className={`-skew-x-12 px-3 py-1.5 font-black toque:py-2.5 baixa:px-2 ${diff === d ? 'bg-yellow-300 text-slate-900' : 'bg-white/10 text-white hover:bg-white/20'}`}>
          <span className="inline-block skew-x-12">{l}</span>
        </button>
      ))}
    </div>
  )
  const start = (
    <button onClick={startSelected} className={`${bigBtn} whitespace-nowrap baixa:px-5 baixa:text-lg empe:flex-1 empe:px-4`}>
      COMEÇAR <span className="text-xs toque:hidden">(ENTER)</span>
    </button>
  )
  const roster = (
    <div className="flex justify-center gap-2">
      {CHARACTERS.map((c, i) => {
        const at = chars.indexOf(c.id)
        const mine = at === selSlot
        const team = at >= 0 ? TEAMS[at % 2] : null
        return (
          <button key={c.id} onClick={() => pickSave(c.id)} aria-label={c.nome} aria-pressed={mine}
            className={`relative shrink-0 overflow-hidden rounded-lg transition-transform duration-150 ${mine ? '-translate-y-1.5' : 'hover:-translate-y-1'}`}
            style={{
              width: cardW, height: L.card, background: `linear-gradient(180deg, ${c.cor}66, #08122a 90%)`,
              boxShadow: mine ? `0 0 0 3px ${team!.color}, 0 8px 24px ${team!.color}66` : '0 0 0 1px rgba(255,255,255,.18)',
            }}>
            <img src={portraitUrl(c.id)} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover object-top" />
            {!L.compact && (
              <div className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/90 to-transparent px-1.5 pb-1 pt-4 text-center text-xs font-black text-white empe:text-[10px]">{c.nome}</div>
            )}
            <div className="absolute left-1.5 top-0.5 text-[10px] font-black text-white/70 toque:hidden">{i + 1}</div>
            {team && <div className="absolute right-1 top-1 rounded px-1 text-[9px] font-black text-white" style={{ background: team.color }}>{at % 2 === 0 ? 'AZ' : 'LJ'}{at < 2 ? 1 : 2}</div>}
          </button>
        )
      })}
    </div>
  )

  // faixa de cada time: cobre as duas colunas dele
  const span = (t: 0 | 1) => { const a = L.x[t]!, b = L.x[t + 2]!; return { left: Math.min(a, b) - L.col / 2 + 6, width: L.col * 2 - 12 } }

  return (
    <div className="absolute inset-0 select-none overflow-hidden text-white">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#050b18] to-transparent baixa:h-20" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#050b18] via-[#050b18]/90 to-transparent" style={{ height: h - L.feet + 40 }} />

      {/* cabeçalho: três colunas, o título nunca encosta nos lados */}
      <div className="safe-x absolute inset-x-0 top-0 grid grid-cols-[1fr_auto_1fr] items-center gap-3 pt-5 baixa:pt-1.5 empe:pt-3" style={{ ['--px' as string]: L.portrait || L.compact ? '12px' : '32px' }}>
        <button onClick={leaveSelect} className="flex items-center gap-2 justify-self-start py-2 text-xs font-black tracking-widest text-white/70 hover:text-white">
          <span className="toque:hidden"><Kbd>ESC</Kbd></span><span className="hidden text-lg leading-none toque:inline">‹</span> VOLTAR
        </button>
        <div className="text-center">
          <div className="fv-title -skew-x-6 whitespace-nowrap text-3xl italic lg:text-4xl baixa:text-lg empe:text-lg">{L.portrait ? 'DUPLAS' : 'SELEÇÃO DE DUPLAS'}</div>
          {!L.compact && !L.portrait && <div className="text-[11px] font-black tracking-[0.35em] text-yellow-300">{humans > 1 ? `${humans} JOGADORES` : 'EXIBIÇÃO'}</div>}
        </div>
        {!L.portrait && <div className="justify-self-end pr-28 toque:pr-14"><ArenaCycler /></div>}
      </div>
      {L.portrait && <div className="absolute inset-x-0 top-14 flex justify-center"><ArenaCycler /></div>}

      {!L.portrait && ([0, 1] as const).map((t) => (
        <div key={t} className="fv-title pointer-events-none absolute border-b-4 pb-0.5 text-center text-base tracking-[0.2em] baixa:hidden" style={{ ...span(t), top: L.top - 38, borderColor: TEAMS[t].color }}>
          TIME {TEAMS[t].name}
        </div>
      ))}

      {/* em pé as placas ficam numa grade: a área do personagem serve só para girar */}
      {L.portrait && SLOT_ORDER.map((s) => L.x[s] !== null && (
        <div key={`giro${s}`} {...spinProps(s, L.col)} className="absolute" style={{ left: L.x[s]! - L.col / 2, width: L.col, top: L.top, height: L.feet - L.top, touchAction: 'none' }} />
      ))}
      {/* cada posição é uma coluna clicável: o personagem e a placa dele */}
      {SLOT_ORDER.map((s, i) => {
        const c = charById(chars[s]), on = s === selSlot, color = TEAMS[s % 2].color, x = L.x[s]
        const plate = (
          <>
            <div className="truncate text-[10px] font-black tracking-[0.15em] baixa:text-[9px] baixa:tracking-wider" style={{ color: s % 2 ? '#ffb066' : '#8fb8ff' }}>{slotLabel(s)}</div>
            <div className={`truncate font-black leading-tight ${L.compact || L.portrait ? 'text-sm' : on ? 'fv-title text-xl italic' : 'text-lg'}`}>{c.nome}</div>
            {!L.compact && !L.portrait && <div className="truncate text-[11px] font-semibold text-white/65">{c.estilo}</div>}
          </>
        )
        const plateCls = `rounded-lg border-b-4 px-2 py-1 text-center transition-colors baixa:py-0.5 ${on ? 'bg-[#12264f]' : 'bg-[#0a1428]/85 hover:bg-[#101f40]'}`
        if (L.portrait) {
          // em pé: a dupla ativa fica no palco e as 4 posições numa grade 2×2
          const cw = (w - 24 - 8) / 2
          return (
            <button key={s} onClick={() => useHud.getState().set({ selSlot: s })} aria-pressed={on} className={`${plateCls} absolute`}
              style={{ left: 12 + (i >> 1) * (cw + 8), width: cw, top: L.feet + 16 + (i % 2) * 56, height: 50, borderColor: on ? color : `${color}55` }}>{plate}</button>
          )
        }
        return (
          <div key={s} {...spinProps(s, L.col)} className="absolute" style={{ left: x! - L.col / 2, width: L.col, top: L.top, height: L.feet - L.top + 14 + L.plate, touchAction: 'none' }}>
            <button onClick={() => useHud.getState().set({ selSlot: s })} aria-label={`${slotLabel(s)}: ${c.nome}`} aria-pressed={on} className="absolute inset-0 flex items-end !outline-none">
              <div className={`${plateCls} mx-1.5 min-w-0 flex-1`} style={{ height: L.plate, borderColor: on ? color : `${color}55` }}>{plate}</div>
            </button>
            {on && [-1, 1].map((d) => (
              <button key={d} onClick={() => pickCycle(d)} aria-label={d < 0 ? 'Personagem anterior' : 'Próximo personagem'}
                className={`absolute top-[45%] flex h-11 w-9 items-center justify-center rounded-md bg-black/55 text-sm hover:bg-black/80 ${d < 0 ? 'left-0' : 'right-0'}`}>{d < 0 ? '◀' : '▶'}</button>
            ))}
          </div>
        )
      })}

      {L.compact ? (
        <div className="safe-x absolute inset-x-0 bottom-2 flex items-center justify-between gap-3" style={{ ['--px' as string]: '12px' }}>
          <div className="min-w-0">{diffs}</div>{roster}{start}
        </div>
      ) : (
        <>
          <div className="absolute inset-x-0" style={{ bottom: L.foot + 12 }}>{roster}</div>
          {L.portrait ? (
            <div className="absolute inset-x-3 flex flex-col items-center gap-2" style={{ bottom: 'max(10px, env(safe-area-inset-bottom))' }}>
              {diffs}<div className="flex w-full px-3">{start}</div>
            </div>
          ) : (
            <div className="safe-x absolute inset-x-0 bottom-0 grid grid-cols-[1fr_auto_1fr] items-center gap-4 pb-3 text-[11px] font-bold text-white/60" style={{ ['--px' as string]: '32px' }}>
              <div className="flex items-center gap-3 toque:invisible">
                <span><Kbd>←</Kbd><Kbd>→</Kbd> personagem</span>
                <span><Kbd>↑</Kbd><Kbd>↓</Kbd> jogador</span>
                <span className="hidden xl:inline"><Kbd>1</Kbd>–<Kbd>5</Kbd> escolher</span>
                <span className="hidden xl:inline"><Kbd>mouse</Kbd> girar 360°</span>
              </div>
              <div>{diffs}</div>
              <div className="justify-self-end">{start}</div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function ArenaCycler() {
  const arena = useHud((h) => h.arena)
  const i = ARENAS.findIndex((a) => a.id === arena)
  const go = (d: number) => { const a = ARENAS[(i + d + ARENAS.length) % ARENAS.length].id; useHud.getState().set({ arena: a }); savePref(ARENA_KEY, a) }
  return (
    <div className="flex items-center gap-1 text-xs font-black text-white">
      <button className={softBtn} onClick={() => go(-1)}>◀</button>
      <div className="w-40 text-center leading-tight baixa:w-28 baixa:text-[11px]">
        <div className="text-[9px] tracking-[0.3em] text-white/50">ARENA</div>
        {arenaById(arena).nome}
      </div>
      <button className={softBtn} onClick={() => go(1)}>▶</button>
    </div>
  )
}

/** usado pela HUD para mostrar as teclas certas de cada jogador */
export const pendingDevices = () => session.devices
export type { Chars4 }
