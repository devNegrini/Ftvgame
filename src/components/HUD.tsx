import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useHud } from '../game/store'
import { SERVE, TEAMS } from '../game/constants'
import { charById, portraitUrl } from '../game/characters'
import { banner, nomeJogador, nomeTime, restartMatch, session, startSession } from '../game/session'
import type { Player } from '../game/types'
import { activeDevice, gamepadsConnected, hintFor, type Device } from '../game/input'
import { hostBackToLobby, leave, netPause, padOnline, setNetMenuHook, startOnline, useNet } from '../game/net'
import { ALT_TRICKS, setModesMenuHook } from '../game/modes'
import { trophyUrl } from '../game/carreira'
import { worth } from '../game/altinha'
import { isTouch } from '../game/touch'
import { TouchControls } from './TouchControls'
import { Visor } from './Visor'
import { Gear, Icon, PadPhoto, SpotifyLogo } from './Icons'
import { ControlsPage, DialogueBox, OptionsPage } from './Menu'

/** dispositivo ativo do pad (o usado por último; um controle recém-conectado vira o ativo) */
const mainDevice = (pad: number): Device => activeDevice(session.devices[pad] ?? [pad === 1 ? 'kb2' : 'kb1'])

/** re-renderiza quando o dispositivo ativo de algum jogador muda (troca automática teclado ↔ controle) */
function useActiveDevices() {
  const [, setSig] = useState('')
  useEffect(() => {
    const t = setInterval(() => setSig(session.devices.map((_, i) => mainDevice(i) + hintFor(mainDevice(i)).touch).join(',')), 300)
    return () => clearInterval(t)
  }, [])
}

/** cor dos botões do controle, como no aparelho (A verde · X azul · Y amarelo · ✕ □ △) */
const PAD_KEY_COLOR: Record<string, string> = { A: '#3ecf5c', X: '#3f8cff', Y: '#f4c430', B: '#ff4d4d', '✕': '#6f9bff', '□': '#ff7ad9', '△': '#3ee0b0', '○': '#ff5b5b' }
function PadKey({ k }: { k: string }) {
  const c = PAD_KEY_COLOR[k]
  if (!c) return <Key>{k}</Key>
  return <span className="inline-flex h-[1.35rem] w-[1.35rem] items-center justify-center rounded-full text-[11px] font-black text-white shadow" style={{ background: c }}>{k}</span>
}

/** o jogador é controlado neste aparelho (no online, os outros humanos estão longe) */
const isLocal = (p?: Player) => !!p && p.pad >= 0 && (session.remote ? p.pad === padOnline(0) || p.pad === padOnline(1) : !!session.devices[p.pad]?.length)

/** aviso rápido ao conectar / desconectar um controle */
function GamepadToast() {
  const [msg, setMsg] = useState<boolean | null>(null)
  useEffect(() => {
    let prev = gamepadsConnected().filter(Boolean).length
    let hide: ReturnType<typeof setTimeout> | undefined
    const t = setInterval(() => {
      const n = gamepadsConnected().filter(Boolean).length
      if (n !== prev) {
        setMsg(n > prev)
        clearTimeout(hide); hide = setTimeout(() => setMsg(null), 3000)
        prev = n
      }
    }, 300)
    return () => { clearInterval(t); clearTimeout(hide) }
  }, [])
  if (msg === null) return null
  return (
    <div className="pointer-events-none absolute inset-x-0 top-28 flex justify-center">
      <div className="rounded-xl bg-black/70 px-4 py-2 text-sm font-bold text-white">{msg ? <><PadPhoto /> Controle conectado: comandos do controle na tela</> : <><Icon n="teclado" size="md" /> Controle desconectado: comandos do teclado</>}</div>
    </div>
  )
}
/** online: a conexão caiu e está voltando sozinha */
function NetToast() {
  const on = useNet((n) => n.retrying)
  if (!on) return null
  return (
    <div className="pointer-events-none absolute inset-x-0 top-28 flex justify-center baixa:top-12">
      <div className="animate-pulse rounded-xl bg-black/70 px-4 py-2 text-sm font-bold text-yellow-200">Reconectando à sala…</div>
    </div>
  )
}
const PAD_COLOR = ['#ffd23f', '#3bff9a', '#ff5bd6', '#5bc8ff']

function Key({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex min-w-[1.6rem] items-center justify-center rounded-md border-b-2 border-slate-900/60 bg-white/90 px-1.5 py-0.5 text-[11px] font-black text-slate-800 shadow">
      {children}
    </span>
  )
}

const CAM_LABEL = { diagonal: 'DIAGONAL', tv: 'TV', lateral: 'LATERAL', fundo: 'FUNDO' } as const

function Controls() {
  useActiveDevices()
  const replay = useHud((s) => s.replay)
  const mode = useHud((s) => s.mode)
  const camMode = useHud((s) => s.camMode)
  const net = useHud((s) => s.net)
  // pads humanos desta máquina com as teclas de cada um
  const pads = session.devices.map((d, i) => ({ i, d })).filter((x) => x.d.length > 0)
  const solo = pads.length === 1 && net !== 'client'
  if (replay) return null // a repetição fica com a tela livre
  return (
    <div className="pointer-events-none absolute bottom-3 left-0 right-0 flex flex-wrap justify-center gap-2 px-3 text-white/90">
      {net === 'client' && <div className="flex items-center gap-1.5 rounded-xl bg-black/35 px-3 py-1.5 text-[11px] font-semibold backdrop-blur">Online · <Key>WASD</Key>/<Key>SETAS</Key>/controle · <Key>K</Key>/<Key>A</Key> tocar <Key>J</Key>/<Key>X</Key> colocar <Key>I</Key>/<Key>Y</Key> devolver <Key>L</Key>/<Key>B</Key> curto</div>}
      {pads.map(({ i }) => {
        const dev = mainDevice(i)
        const k = hintFor(dev)
        return (
          <div key={i} className="flex items-center gap-1.5 rounded-xl bg-black/35 px-3 py-1.5 text-[11px] font-semibold backdrop-blur">
            <span className="font-black" style={{ color: PAD_COLOR[i] }}>J{i + 1}{dev.startsWith('gp') && <> <PadPhoto /></>}</span>
            {mode === 'altinha'
              ? <><Key>{k.move}</Key> para quem vai <PadKey k={k.touch} /> tocar <PadKey k={k.place} /> levantar <PadKey k={k.ret} /> manobra · segure e solte no <b className="text-emerald-300">verde</b></>
              : <><Key>{k.move}</Key> <PadKey k={k.touch} /> tocar <PadKey k={k.place} /> colocar <PadKey k={k.ret} /> devolver <PadKey k={k.short} /> curto</>}
          </div>
        )
      })}
      {solo && mode !== 'fute-mini' && mode !== 'altinha' && !mainDevice(pads[0]?.i ?? 0).startsWith('gp') && (
        <div className="flex items-center gap-1.5 rounded-xl bg-black/35 px-3 py-1.5 text-[11px] font-semibold backdrop-blur">
          setas · <Key>SHIFT DIR.</Key> · <Key>ENTER</Key> · controle também funcionam
        </div>
      )}
      <div className="flex items-center gap-1.5 rounded-xl bg-black/35 px-3 py-1.5 text-[11px] font-semibold backdrop-blur">
        {mode !== 'altinha' && <><Key>C</Key> câmera: {CAM_LABEL[camMode]}</>} <Key>P</Key> pausa <Key>M</Key> som
      </div>
    </div>
  )
}

/**
 * Barra de força do saque (lê o estado do motor a cada quadro, sem re-render do React
 * a 60 fps): faixa verde entra, à esquerda bate na rede, à direita sai.
 */
function ServeMeter() {
  const [vis, setVis] = useState<{ pad: number; stage: string } | null>(null)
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
      const on = g.mode.startsWith('fute') && !g.demo && g.phase === 'ready' && !!p && !p.cpu && isLocal(p) &&
        (s.stage === 'aim' || s.stage === 'charge' || s.stage === 'runup')
      const key = on ? `${p.pad}:${s.stage}` : ''
      if (key !== last.current) {
        last.current = key
        setVis(on ? { pad: p.pad, stage: s.stage } : null)
      }
      if (on && needle.current) needle.current.style.left = `${(s.stage === 'aim' ? 0 : s.power) * 100}%`
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  if (!vis) return null
  const hk = session.remote ? { touch: 'K / A', place: 'J / X', ret: 'I / Y', short: 'L / B' } : hintFor(mainDevice(vis.pad))
  const kick = hk.touch
  const [g0, g1] = SERVE.good
  return (
    <div className="pointer-events-none absolute bottom-28 right-5 w-[360px] toque:bottom-auto toque:left-1/2 toque:right-auto toque:top-[2.6rem] toque:w-[230px] toque:text-center toque:-translate-x-1/2 toque:rounded-xl toque:px-3 toque:py-1.5 rounded-2xl bg-black/50 p-3 text-white backdrop-blur">
      <div className="mb-1.5 flex items-center justify-between text-[11px] font-black tracking-widest toque:mb-1 toque:justify-center toque:tracking-normal">
        <span className="toque:hidden" style={{ color: PAD_COLOR[vis.pad] ?? '#fff' }}>SAQUE · J{vis.pad + 1}</span>
        <span className="text-white/80">
          {vis.stage === 'aim' && isTouch && <>segure SACAR e solte no verde</>}
          {vis.stage === 'aim' && !isTouch && <>segure <Key>{kick}</Key> forte · <Key>{hk.place}</Key> viagem · <Key>{hk.ret}</Key> fraco</>}
          {vis.stage === 'charge' && <>saque {SERVE_NAME[session.g?.serve.kind ?? 'forte']} · solte no verde!</>}
          {vis.stage === 'runup' && <>correndo para a bola…</>}
        </span>
      </div>
      <div className="relative h-4 overflow-hidden rounded-full bg-white/15">
        <div className="absolute inset-y-0 left-0 bg-red-500/70" style={{ width: `${g0 * 100}%` }} />
        <div className="absolute inset-y-0 bg-emerald-400/80" style={{ left: `${g0 * 100}%`, width: `${(g1 - g0) * 100}%` }} />
        <div className="absolute inset-y-0 right-0 bg-red-500/70" style={{ width: `${(1 - g1) * 100}%` }} />
        <div ref={needle} className="absolute -top-0.5 h-5 w-1.5 -translate-x-1/2 rounded bg-white shadow-[0_0_6px_#fff]" style={{ left: 0 }} />
      </div>
      <div className="mt-1 flex justify-between text-[10px] font-bold text-white/70 toque:hidden">
        <span>rede</span><span>curto ← entra → fundo</span><span>fora</span>
      </div>
    </div>
  )
}

/**
 * Vento: seta apontando para onde o vento sopra, na perspectiva da câmera atual, e a
 * velocidade em km/h. Atualiza fora do React (rAF), sem re-render a cada quadro.
 */
function WindBadge() {
  const box = useRef<HTMLDivElement>(null)
  const arrow = useRef<HTMLDivElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const g = session.g
      if (!g || !box.current) return
      const w = g.wind
      const on = w.level > 0.2
      box.current.style.display = on ? 'flex' : 'none'
      if (!on) return
      const wx = Math.cos(w.dir), wz = Math.sin(w.dir)
      const v = session.view
      const sx = wx * v.rx + wz * v.rz, sy = wx * v.fx + wz * v.fz
      if (arrow.current) arrow.current.style.transform = `rotate(${Math.atan2(sx, sy)}rad)`
      const kmh = Math.round(w.level * 3.6)
      if (label.current && label.current.textContent !== `${kmh}`) label.current.textContent = `${kmh}`
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <div ref={box} className="pointer-events-none absolute left-[max(1rem,env(safe-area-inset-left))] top-4 hidden items-center gap-2 baixa:top-3 baixa:px-2 baixa:py-1 rounded-xl bg-black/45 px-3 py-1.5 text-white backdrop-blur">
      <div ref={arrow} className="flex h-6 w-6 items-center justify-center text-yellow-300 transition-transform duration-300">
        <svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 2 L19 13 H14 V22 H10 V13 H5 Z" fill="currentColor" /></svg>
      </div>
      <div className="text-sm font-black">Vento <span ref={label}>0</span> km/h</div>
    </div>
  )
}

/** selo de replay (câmera lenta) */
function ReplayBadge() {
  const on = useHud((h) => h.replay)
  if (!on) return null
  return (
    <div className="pointer-events-none absolute left-5 top-28 flex items-center gap-2 rounded-xl bg-black/55 px-3 py-1.5 text-white backdrop-blur">
      <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />
      <span className="arcade-text text-sm tracking-widest">REPLAY</span>
      <span className="text-[10px] font-bold text-white/70">{isTouch ? 'toque num botão para pular' : 'K / A pula'}</span>
    </div>
  )
}

/** dica da regra 2×2 (some depois dos primeiros pontos) */
function RulesHint() {
  useActiveDevices()
  const { scores, mode, replay } = useHud()
  // teclas do jogador 1 conforme o dispositivo ativo (teclado ou controle)
  const k = hintFor(mainDevice(session.devices.findIndex((d) => d.length > 0) >= 0 ? session.devices.findIndex((d) => d.length > 0) : 0))
  const pad = k.move === 'ANALÓG.'
  const treino = session.match.kind === 'treino'
  if (replay || mode === 'fute-mini' || mode === 'altinha' || (!treino && scores[0] + scores[1] > 2)) return null
  // com 3+ jogadores a barra de teclas ocupa duas linhas
  const many = session.devices.filter((d) => d.length).length > 2
  return (
    <div className={`pointer-events-none absolute left-0 right-0 flex justify-center ${many ? 'bottom-[5.5rem]' : 'bottom-12'}`}>
      <div className="rounded-xl bg-black/40 px-4 py-1.5 text-center text-[11px] font-semibold text-white/90 backdrop-blur">
        <b>Segure</b> para encher a <b>barra de força</b> (<b>{pad ? 'o analógico' : k.move}</b> move a mira na quadra deles) e <b>solte antes da bola chegar</b>: o atleta corre e executa. <PadKey k={k.touch} /> passe · ataque forte · <PadKey k={k.place} /> levanta · colocado · <PadKey k={k.ret} /> manda direto · largada · <PadKey k={k.short} /> antes de <PadKey k={k.touch} /> ou <PadKey k={k.place} /> = <b>ataque curto</b><br />
        <span className="text-sky-300">Círculo azul</span> na rede: segure <PadKey k={k.touch} /> ou <PadKey k={k.place} /> e solte quando o rival bater = <b>bloqueio</b> · Defesa no anel <span className="text-emerald-300">verde</span> · Bola do parceiro: aperte para <b>pedir</b>{session.g?.rules.shark !== false ? <> · <PadKey k={k.touch} /> no máximo perto da rede = <b>bicicleta</b></> : session.g.rules.minTouches > 1 ? <> · a primeira bola <b>não volta direto</b></> : null}
      </div>
    </div>
  )
}

/** placar dos minigames */
function MiniBoard() {
  const mini = useHud((h) => h.mini)
  if (!mini) return null
  return (
    <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 text-center baixa:top-1.5 baixa:origin-top baixa:scale-[.7]">
      <div className="flex items-stretch overflow-hidden rounded-2xl shadow-2xl ring-2 ring-white/30">
        <div className="bg-gradient-to-r from-[#141d5c] to-[#22309a] px-5 py-2 text-left">
          <div className="fv-title text-sm italic text-yellow-300">{mini.title.toUpperCase()}</div>
          <div className="text-xs font-bold text-white/85">{mini.left}</div>
        </div>
        <div className="bg-gradient-to-r from-yellow-300 to-amber-400 px-5 py-1">
          <span key={mini.score} className="fv-title bump inline-block text-5xl leading-none text-[#141d5c]">{mini.score}</span>
        </div>
      </div>
      <div className="mt-1 text-[11px] font-bold text-white/85 drop-shadow">{mini.info} · recorde {mini.best}</div>
    </div>
  )
}

/** altinha: manobras da apresentação, como fazer cada uma e quais já valeram cheio */
const ALT_HOW: Record<string, [string, string]> = {
  letra: ['', 'bola baixa'], corte: ['touch', 'bola alta'], shark: ['↑', 'bola alta'], bike: ['', 'bola alta'], voleio: ['← →', ''], escorpiao: ['↓', ''],
}
function AltPanel() {
  useActiveDevices()
  const done = useHud((h) => h.altDone)
  const k = hintFor(mainDevice(0))
  if (isTouch) return null
  return (
    <div className="pointer-events-none absolute right-4 top-24 w-60 rounded-2xl bg-black/40 p-3 text-white backdrop-blur">
      <div className="mb-1.5 text-[11px] font-black tracking-widest text-yellow-300">MANOBRAS {Object.keys(done).length}/{ALT_TRICKS.length}</div>
      {ALT_TRICKS.map((t) => {
        const ok = !!done[t.id], [how, when] = ALT_HOW[t.id] ?? ['', '']
        return (
          <div key={t.id} className={`flex items-center gap-1.5 py-[3px] text-xs font-bold ${ok ? 'text-emerald-300' : 'text-white/90'}`}>
            <span className="w-3.5 text-center">{ok ? '✓' : ''}</span>
            <span className="flex-1 leading-tight">{t.nome}{when && <span className="block text-[9px] font-semibold text-white/60">{when}</span>}</span>
            {how && how !== 'touch' && <Key>{how}</Key>}
            <PadKey k={how === 'touch' ? k.touch : k.ret} />
            <span className="w-5 text-right tabular-nums text-white/70">{worth(t.id, done[t.id] ?? 0)}</span>
          </div>
        )
      })}
    </div>
  )
}

function Scoreboard() {
  const { scores, server, serverId, mode, diff, phase, chars, sets, setLog } = useHud()
  if (mode === 'fute-mini' || mode === 'altinha') return <><MiniBoard />{mode === 'altinha' && <AltPanel />}</>
  const cpuTeam1 = !session.g?.players.some((p) => p.team === 1 && p.pad >= 0)
  const names = [nomeTime(0), nomeTime(1) + (cpuTeam1 ? ` · CPU ${({ easy: 'FÁCIL', normal: 'NORMAL', hard: 'DIFÍCIL', ultimate: 'ULTIMATE' } as const)[diff]}` : '')]
  const ws = session.g?.winScore ?? 12
  const spec = session.g?.rules.sets[session.g.setNo], best3 = (session.g?.rules.sets.length ?? 0) > 1
  const regra = `${best3 ? `${session.g!.setNo + 1}º set · ` : ''}até ${ws}${spec?.sideOut ? ' com vantagem' : ''}`
  // celular: uma faixa fina no topo, só nomes e pontos (a quadra é que precisa da tela)
  if (isTouch) {
    return (
      <div className="pointer-events-none absolute left-1/2 top-1.5 w-max max-w-[62vw] -translate-x-1/2">
        <div className="flex h-7 items-stretch overflow-hidden rounded-lg shadow-lg ring-1 ring-white/30">
          {[0, 1].map((i) => (
            <div key={i} className={`flex items-center gap-1.5 px-2 ${i ? 'flex-row-reverse' : ''}`} style={{ background: `${TEAMS[i].color}e0` }}>
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${server === i ? 'bg-yellow-300' : 'bg-transparent'}`} />
              <span className="truncate text-[10px] font-extrabold tracking-wide text-white">{nomeTime(i as 0 | 1).replace(/MESTRE /g, '')}</span>
              <span key={scores[i]} className="bump min-w-[1.1rem] text-center text-lg font-black leading-none text-white tabular-nums">{scores[i]}</span>
              {best3 && <span className="rounded bg-black/35 px-1 text-[10px] font-black text-yellow-300">{sets[i]}</span>}
            </div>
          ))}
        </div>
        {phase === 'ready' && !isLocal(session.g?.players[serverId]) && <div className="mt-0.5 text-center text-[9px] font-bold text-white/85 drop-shadow">{session.match.title ? `${session.match.title} · ` : ''}{ws > 0 ? `${regra} · ` : ''}saque {nomeJogador(serverId)}</div>}
      </div>
    )
  }
  return (
    <div className="pointer-events-none absolute left-1/2 top-3 w-max -translate-x-1/2 baixa:top-1.5 baixa:origin-top baixa:scale-[.62]">
      <div className="flex items-stretch overflow-hidden rounded-2xl shadow-2xl ring-2 ring-white/30">
        {[0, 1].map((i) => (
          <div key={i} className={`flex items-center gap-3 px-5 py-2 ${i === 1 ? 'flex-row-reverse' : ''}`} style={{ background: `linear-gradient(${i ? 270 : 90}deg, ${TEAMS[i].color}, ${TEAMS[i].color}cc)` }}>
            <img src={portraitUrl(chars[i])} alt="" className="-my-2 h-12 w-12 object-cover object-top drop-shadow" />
            <div className={`flex flex-col ${i ? 'items-end' : 'items-start'}`}>
              <span className="arcade-text whitespace-nowrap text-[11px] tracking-widest text-white/95">{names[i]}</span>
              <span className={`h-1.5 w-1.5 rounded-full ${server === i ? 'bg-yellow-300 shadow-[0_0_8px_#ffe066]' : 'bg-transparent'}`} />
            </div>
            <span key={scores[i]} className="arcade-text bump text-5xl leading-none text-white">{scores[i]}</span>
            {best3 && <span className="rounded-md bg-black/30 px-2 py-0.5 text-center text-lg font-black leading-tight text-yellow-300">{sets[i]}<span className="block text-[9px] leading-none text-white/80">sets</span></span>}
          </div>
        ))}
      </div>
      <div className="mt-1 text-center text-[11px] font-bold tracking-wider text-white/85 drop-shadow">
        {session.match.title && <span className="mr-2 text-yellow-300">{session.match.title} ·</span>}
        {ws <= 0 ? 'Sem placar final' : spec ? <>{regra}{setLog.length > 0 && best3 && <span className="ml-2 text-white">({setLog.map(([a, b]) => `${a}-${b}`).join(' · ')})</span>}</> : <>Até {ws} · diferença de 2</>} {phase === 'ready' && <span className="ml-2 text-yellow-200">● saque {nomeJogador(serverId)}</span>}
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
        <div className="arcade-text text-6xl italic md:text-7xl baixa:text-4xl" style={{ color: banner.color, WebkitTextStroke: '2px rgba(0,0,0,.45)' }}>{banner.text}</div>
        {banner.sub && <div className="mt-1 text-lg font-extrabold text-white drop-shadow-[0_2px_4px_rgba(0,0,0,.6)]">{banner.sub}</div>}
      </div>
    </div>
  )
}

const btn = 'pointer-events-auto rounded-xl px-6 py-3 baixa:py-2 baixa:text-base text-lg font-black tracking-wide text-white shadow-lg transition hover:scale-105 active:scale-95'

/** volta ao menu (na página do modo que estava sendo jogado) */
export function goMenu() {
  const kind = session.match.kind
  if (kind === 'online' && useNet.getState().role) {
    // convidado sai da sala; o host volta ao lobby com todos
    if (useNet.getState().role === 'host') { hostBackToLobby(); return }
    leave()
  }
  const page = ({ carreira: 'carreira', campeonato: 'campeonato', rei: 'rei', mini: 'mini', local: 'local', online: 'online' } as const)[kind as 'carreira'] ?? 'home'
  useHud.getState().set({ screen: 'menu', page, paused: false, banner: null, post: null })
  startSession('fute-cpu', 'hard', true)
}
const toMenu = () => {
  useHud.getState().set({ screen: 'menu', paused: false, banner: null, post: null })
  startSession('fute-cpu', 'hard', true)
}
setNetMenuHook(toMenu)
setModesMenuHook(toMenu)

export function restart() {
  if (session.match.kind === 'online') { if (useNet.getState().role === 'host') startOnline(); return }
  restartMatch()
}

/** pausa (no online o host pausa todos; o convidado só abre o menu) */
export function togglePause() {
  const h = useHud.getState()
  const on = !h.paused
  h.set({ paused: on })
  netPause(on)
}

/** tela de fim do modo (carreira, campeonato, rei da praia, minigame) */
function PostPanel() {
  const post = useHud((h) => h.post)!
  const [i, setI] = useState(0)
  const scores = useHud((h) => h.scores), setLog = useHud((h) => h.setLog)
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.code !== 'Enter' && e.code !== 'Space') return
      e.preventDefault(); e.stopImmediatePropagation()
      if (i < post.lines.length - 1) setI(i + 1)
      else (post.buttons.find((b) => b.primary) ?? post.buttons[0])?.action()
    }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  })
  const line = post.lines[Math.min(i, post.lines.length - 1)]
  return (
    <div className="pointer-events-auto absolute inset-0 flex overflow-y-auto bg-black/50 p-3 backdrop-blur-sm">
      <div className={`menu-in m-auto ${post.trofeu ? 'flex w-[min(1100px,96vw)] items-center gap-6 empe:flex-col empe:gap-2' : 'w-[min(860px,94vw)]'}`}>
        {post.trofeu && (
          <div className="trofeu relative shrink-0">
            <div className="trofeu-luz absolute inset-0" />
            <img src={trophyUrl(post.trofeu)} alt={`Troféu: ${post.sub ?? post.trofeu}`} draggable={false} className="relative h-[min(72vh,620px)] object-contain empe:h-[38vh]" />
          </div>
        )}
        <div className="min-w-0 flex-1">
        <div className="mb-4 text-center">
          <div className="fv-title text-6xl italic baixa:text-4xl" style={{ color: post.color, WebkitTextStroke: '2px rgba(0,0,0,.35)' }}>{post.title}</div>
          {post.sub && <div className="mt-1 text-base font-bold text-white/85">{post.sub}</div>}
          {session.match.kind !== 'mini' && <div className="fv-title mt-1 text-4xl text-white">{setLog.length > 1 ? setLog.map(([a, b]) => `${a} × ${b}`).join('  ·  ') : `${scores[0]} × ${scores[1]}`}</div>}
        </div>
        {line && <DialogueBox line={line} footer={post.lines.length > 1 && i < post.lines.length - 1 ? <button className="rounded-md bg-white/10 px-4 py-2 text-sm font-black text-white hover:bg-white/20" onClick={() => setI(i + 1)}>Continuar ▸</button> : undefined} />}
        {(i >= post.lines.length - 1) && (
          <div className="mt-5 flex justify-center gap-3">
            {post.buttons.map((b) => (
              <button key={b.label} className={`${btn} ${b.primary ? 'bg-gradient-to-r from-yellow-300 to-amber-400 !text-slate-900' : 'bg-slate-600'}`} onClick={b.action}>{b.label}</button>
            ))}
          </div>
        )}
        </div>
      </div>
    </div>
  )
}

type PanelPage = 'none' | 'opcoes' | 'controles'

/**
 * Opções e Como jogar dentro da pausa (as mesmas telas do menu principal). Esc ou B voltam
 * para a pausa sem despausar; R/Q/P ficam bloqueados enquanto o painel está aberto.
 */
function PausePanel({ page, setPage }: { page: PanelPage; setPage: (p: PanelPage) => void }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'Backspace') { e.preventDefault(); e.stopImmediatePropagation(); setPage(page === 'controles' ? 'opcoes' : 'none') }
      else if (e.code === 'KeyR' || e.code === 'KeyQ' || e.code === 'KeyP') e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [page, setPage])
  return (
    <div className="pointer-events-auto absolute inset-0 overflow-y-auto bg-[#050b18]/85 px-[5vw] py-6 backdrop-blur-md">
      <div className="mb-4 flex items-center gap-4">
        <div className="arcade-text text-2xl text-white">{page === 'opcoes' ? <><Gear /> OPÇÕES</> : <><PadPhoto /> COMO JOGAR</>}</div>
        {page === 'opcoes' && <button className="rounded-md bg-white/10 px-3 py-1.5 text-sm font-black text-white hover:bg-white/20" onClick={() => setPage('controles')}><PadPhoto /> Como jogar</button>}
        {page === 'controles' && <button className="rounded-md bg-white/10 px-3 py-1.5 text-sm font-black text-white hover:bg-white/20" onClick={() => setPage('opcoes')}><Gear /> Opções</button>}
        <button className="ml-auto rounded-md bg-white/15 px-4 py-1.5 text-sm font-black text-white hover:bg-white/25" onClick={() => setPage('none')}>← Voltar à pausa <span className="text-xs opacity-70 toque:hidden">(Esc)</span></button>
      </div>
      {page === 'opcoes' ? <OptionsPage inGame onControls={() => setPage('controles')} /> : <ControlsPage />}
    </div>
  )
}

/** trinca: o reserva entra no lugar do parceiro (dá para destrocar) */
function trocaReserva() {
  const h = useHud.getState()
  if (!h.reserva) return
  const chars = [...h.chars] as typeof h.chars, sai = chars[2]
  chars[2] = h.reserva
  h.set({ chars, reserva: sai })
  togglePause()
  banner('SUBSTITUIÇÃO', '#7fe3ff', `entra ${charById(chars[2]).nome}, sai ${charById(sai).nome}`)
}

/** linha do menu de pausa: ícone, nome e a tecla de atalho */
function PauseItem({ icon, label, k, main, onClick }: { icon: ReactNode; label: string; k?: string; main?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick}
      className={`pointer-events-auto flex h-14 items-center gap-3 rounded-xl pl-2 pr-4 text-left text-lg font-black transition active:scale-[.98] baixa:h-11 baixa:text-base ${main ? 'bg-gradient-to-r from-yellow-300 to-amber-400 text-slate-900 shadow-[0_8px_24px_rgba(250,204,21,.3)] hover:brightness-105' : 'bg-white/[0.08] text-white ring-1 ring-inset ring-white/10 hover:bg-white/[0.16] hover:ring-yellow-300/70'}`}>
      <span className="flex w-14 shrink-0 items-center justify-center baixa:w-11">{icon}</span>
      <span className="flex-1">{label}</span>
      {k && <span className={`rounded-md px-2 py-0.5 text-xs font-black toque:hidden ${main ? 'bg-slate-900/15' : 'bg-white/10 text-white/70'}`}>{k}</span>}
    </button>
  )
}

function Overlay() {
  const { paused, phase, mode, matchWinner, post, net, reserva, chars } = useHud()
  const [panelPage, setPanelPage] = useState<PanelPage>('none')
  useEffect(() => { if (!paused) setPanelPage('none') }, [paused])
  const kind = session.match.kind
  if (phase === 'over' && post) return <PostPanel />
  if (phase === 'over') {
    const win = matchWinner
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-sm">
        <div className="rounded-3xl bg-slate-900/85 p-8 text-center baixa:p-4 shadow-2xl ring-2 ring-white/20">
          {win !== null && (
            <>
              <div className="arcade-text text-xs tracking-[0.4em] text-white/70">FIM DE JOGO</div>
              <div className="arcade-text text-6xl italic" style={{ color: TEAMS[win].color }}>
                {mode === 'fute-cpu' && kind === 'exibicao' ? (win === 0 ? 'VOCÊ VENCEU!' : `${nomeTime(1)} (CPU) VENCEU`) : `${nomeTime(win)} VENCEU!`}
              </div>
              <div className="arcade-text mt-2 text-4xl text-white">{useHud.getState().scores[0]} × {useHud.getState().scores[1]}</div>
            </>
          )}
          <div className="mt-6 flex justify-center gap-3">
            {net === 'client' ? (
              <>
                <div className="self-center text-sm font-bold text-white/70">Aguardando o host…</div>
                <button className={`${btn} bg-slate-600`} onClick={goMenu}>Sair da sala</button>
              </>
            ) : (
              <>
                <button className={`${btn} bg-emerald-500`} onClick={restart}>Jogar de novo <span className="text-xs opacity-80 toque:hidden">(Enter)</span></button>
                <button className={`${btn} bg-slate-600`} onClick={goMenu}>{net === 'host' ? 'Voltar ao lobby' : 'Menu'} <span className="text-xs opacity-80 toque:hidden">(Esc)</span></button>
              </>
            )}
          </div>
        </div>
      </div>
    )
  }
  if (paused && panelPage !== 'none') return <PausePanel page={panelPage} setPage={setPanelPage} />
  if (paused) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-sm">
        <div className="menu-in max-h-full w-[min(400px,92vw)] overflow-y-auto rounded-3xl border border-white/15 bg-gradient-to-b from-[#142249]/95 to-[#070d1d]/95 p-6 shadow-[0_30px_80px_rgba(0,0,0,.6)] baixa:w-[min(600px,92vw)] baixa:p-4">
          <div className="mb-5 flex items-center gap-3 baixa:mb-3">
            <span className="h-9 w-1.5 -skew-x-12 bg-yellow-300 baixa:h-6" />
            <div className="arcade-text text-4xl italic text-white baixa:text-2xl">PAUSADO</div>
            {net === 'client' && <div className="ml-auto text-xs font-bold text-white/60">pausado pelo host</div>}
          </div>
          <div className="flex flex-col gap-2 baixa:grid baixa:grid-cols-2">
            {net !== 'client' && <PauseItem main icon={<Icon n="play" size="md" />} label="Continuar" k="P" onClick={togglePause} />}
            {net !== 'client' && <PauseItem icon={<Icon n="reiniciar" size="md" />} label="Reiniciar" k="R" onClick={restart} />}
            {session.g?.rules.reserve && reserva && <PauseItem icon={<img src={portraitUrl(reserva)} alt="" className="h-9 w-9 rounded-full object-cover object-top" />} label={`Entra ${charById(reserva).nome}, sai ${charById(chars[2]).nome}`} onClick={trocaReserva} />}
            <PauseItem icon={<Gear size="lg" />} label="Opções" onClick={() => setPanelPage('opcoes')} />
            <PauseItem icon={<PadPhoto size="lg" />} label="Como jogar" onClick={() => setPanelPage('controles')} />
            <PauseItem icon={<SpotifyLogo size="lg" />} label="Spotify" onClick={() => useHud.getState().set({ spotify: true })} />
            <PauseItem icon={<Icon n="casa" size="md" />} label={net === 'client' ? 'Sair da sala' : net === 'host' ? 'Voltar ao lobby' : 'Menu'} k="Q" onClick={goMenu} />
          </div>
        </div>
      </div>
    )
  }
  return null
}

/** nome do tipo de saque no painel */
const SERVE_NAME = { forte: 'FORTE', viagem: 'VIAGEM', fraco: 'FRACO' } as const

export default function HUD() {
  const { screen, mode, muted } = useHud()
  if (screen !== 'game') return null
  return (
    <div className="pointer-events-none absolute inset-0 select-none">
      <Scoreboard />
      <Banner />
      {!isTouch && <RulesHint />}
      <ServeMeter />
      <Visor />
      <ReplayBadge />
      <WindBadge />
      {!isTouch && <Controls />}
      <GamepadToast />
      <NetToast />
      {!isTouch && <div className="absolute bottom-3 right-3 rounded-lg bg-black/35 px-2 py-1 text-xs font-bold text-white/80"><Icon n={muted ? 'mudo' : 'som'} size="md" /></div>}
      <TouchControls />
      <Overlay />
    </div>
  )
}
