import { createGame, type GameOpts } from './engine'
import { useHud } from './store'
import { crowdCheer, sfx } from './audio'
import { COURT, TEAMS } from './constants'
import { charById, matchChars } from './characters'
import { resetInput, type CtrlBasis, type Device } from './input'
import { clearReplay, onPointForReplay, replay } from './replay'
import { N, say, stopNarrator } from './narrator'
import { arenaById } from './arenas'
import { STYLES } from './pose'
import { bumpStats } from './stats'
import type { Difficulty, Game, GameEvent, Mode } from './types'

/** personagem de cada jogador da partida atual */
export const playerChars = () => matchChars(useHud.getState().chars, session.g?.players.length ?? 2)
export const nomeJogador = (id: number) => (id >= 4 ? useHud.getState().extras[id - 4]?.nome : undefined) ?? charById(playerChars()[id] ?? playerChars()[0]).nome
/** nome da dupla (placar, em maiúsculas) */
export const nomeTime = (t: 0 | 1) => {
  const g = session.g
  if (!g || g.players.length <= 2) return charById(useHud.getState().chars[t]).nome.toUpperCase()
  // times maiores: a dupla principal e quantos mais
  return g.players.filter((p) => p.team === t && p.slot < 2).map((p) => nomeJogador(p.id)).join(' & ').toUpperCase() + (g.rules.side > 2 ? ` +${g.rules.side - 2}` : '')
}
/** nome da dupla para o narrador */
export const nomeDupla = (t: 0 | 1) => {
  const g = session.g
  if (!g) return ''
  return g.players.filter((p) => p.team === t && p.slot < 2).map((p) => nomeJogador(p.id)).join(' e ')
}

/** tipo de partida (define as telas de fim de jogo e o que conta na ficha) */
export type MatchKind = 'exibicao' | 'local' | 'online' | 'carreira' | 'campeonato' | 'rei' | 'treino' | 'mini'

export interface MatchConfig extends GameOpts {
  kind: MatchKind
  mode: Mode
  diff: Difficulty
  /** dispositivos de cada pad humano (J1..J4) nesta máquina */
  devices?: Device[][]
  /** subtítulo do placar (ex.: "Carreira · Cap. 3") */
  title?: string
  /** nome do lugar falado pelo narrador (carreira); sem isso, o nome da arena */
  local?: string
  /** narrador comenta esta partida */
  narrate?: boolean
  /** fim da partida (vencedor e placar) */
  onEnd?: (winner: 0 | 1, score: [number, number]) => void
}

/** Singleton mutável com o estado do jogo atual (lido por useFrame, sem re-render). */
export const session: {
  g: Game
  listeners: Set<(e: GameEvent) => void>
  debug: boolean
  /** base da câmera de controle (o direcional da tela vira direção no mundo) */
  ctrl: CtrlBasis
  /** base só do sacador humano mirando no plano de TV (os outros seguem em ctrl) */
  serveCtrl: CtrlBasis | null
  servePad: number
  /** direita e frente da câmera desenhada, no chão (para a seta do vento na HUD) */
  view: CtrlBasis
  /** câmera lenta (segundos reais restantes) e escala de tempo */
  slowT: number
  slowScale: number
  /** partida atual (para reiniciar e para as telas de fim) */
  match: MatchConfig
  /** dispositivos lidos por cada pad humano desta máquina (vazio = pad remoto ou sem uso) */
  devices: Device[][]
  /** online (host): repassa os eventos do motor aos clientes */
  forward: ((e: GameEvent) => void) | null
  /** online (cliente): o motor não roda aqui, o estado vem do host */
  remote: boolean
  /** arena escolhida pelo jogador, guardada enquanto a altinha usa uma praia */
  arenaBack: string | null
} = {
  g: null as unknown as Game,
  listeners: new Set(),
  /** mostra a hitbox dinâmica (pé / tórax / cabeça) — tecla F9 */
  debug: false,
  ctrl: { rx: 1, rz: 0, fx: 0, fz: -1 },
  serveCtrl: null,
  servePad: -1,
  view: { rx: 1, rz: 0, fx: 0, fz: -1 },
  slowT: 0,
  slowScale: 1,
  match: { kind: 'exibicao', mode: 'fute-cpu', diff: 'normal' },
  devices: [],
  forward: null,
  remote: false,
  arenaBack: null,
}

let bannerId = 0
export const banner = (text: string, color: string, sub?: string) =>
  useHud.getState().set({ banner: { id: ++bannerId, text, sub, color } })

let booting = false
/** sequência de pontos seguidos (narrador) */
let streak = { team: -1, n: 0 }
let ended = false
/** o último bloqueio espirrou para o próprio campo (amortecido) */
let softBlock = false
/** lado das duplas no último saque anunciado (avisa quando a quadra virou) */
let lastFlip = false
/** set já anunciado (com vantagem, o placar pode ficar em 0 a 0 por vários ralis) */
let openSet = -1

/** dispositivos padrão por pad quando a partida não diz */
function defaultDevices(control: number[], mode: Mode): Device[][] {
  const humans = control.filter((c) => c >= 0).length
  if (humans <= 1) return [['kb1', 'kb2', 'gp0', 'gp1', 'gp2', 'gp3', 'toque']]
  if (mode === 'fute-2p' || humans === 2) return [['kb1', 'gp0', 'toque'], ['kb2', 'gp1'], ['kb3', 'gp2'], ['gp3']]
  return [['kb1', 'gp0', 'toque'], ['kb2', 'gp1'], ['kb3', 'gp2'], ['gp3']]
}

/** trata um evento do motor (também chamado no cliente online com os eventos do host) */
export function handleEvent(e: GameEvent) {
  if (booting) return
  const g = session.g
  const hud = useHud.getState()
  for (const l of session.listeners) l(e)
  session.forward?.(e)
  if (g.demo) {
    if (e.type === 'hit' || e.type === 'land' || e.type === 'net') sfx(e, 0.35)
    return
  }
  sfx(e, 1)
  const m = session.match
  const talk = m.narrate !== false && m.kind !== 'mini'
  switch (e.type) {
    case 'hud':
      if (session.remote) break // no cliente o placar vem do estado do host
      hud.set({
        scores: [...g.score] as [number, number], server: g.server, serverId: g.serverId, phase: g.phase,
        touches: [...g.touches] as [number, number], lastTouch: g.lastTouch,
        matchWinner: g.matchWinner, sets: [...g.sets] as [number, number], setLog: [...g.setLog],
      })
      break
    case 'point': {
      if (m.kind === 'mini') break
      if (e.value === 0) banner('RECUPEROU O SAQUE', TEAMS[e.winner].color, `${e.reason} · sem ponto: com vantagem, só marca quem saca`)
      else banner(`${e.value === 2 ? '2 PONTOS' : 'PONTO'} ${nomeTime(e.winner)}!`, TEAMS[e.winner].color, e.reason)
      if (!session.remote) onPointForReplay(g)
      crowdCheer(g.lastAttack !== 'none' ? 1 : 0.6)
      streak = streak.team === e.winner ? { team: e.winner, n: streak.n + 1 } : { team: e.winner, n: 1 }
      const who = g.lastPlayer >= 0 ? nomeJogador(g.lastPlayer) : nomeDupla(e.winner)
      const lastTeam = g.lastPlayer >= 0 ? g.players[g.lastPlayer]?.team : -1
      const ace = g.rallyHits === 1 && e.winner === lastTeam && /areia/i.test(e.reason)
      // ficha: pontos do time azul quando ele tem humano nesta máquina
      if (!session.remote && m.kind !== 'treino' && g.players.some((p) => p.team === 0 && p.pad >= 0) && e.winner === 0) {
        bumpStats((s) => {
          s.pontos += e.value
          if (lastTeam === 0 && g.lastAttack === 'shark') s.sharks++
          if (lastTeam === 0 && g.lastAttack === 'cabeca') s.cabecadas++
          if (lastTeam === 0 && g.lastAttack === 'bloqueio') s.bloqueios++
          if (ace) s.aces++
        })
      }
      if (!talk) break
      const [a, b] = g.score
      const ws = g.winScore
      if (g.matchWinner !== null) break // o 'over' narra o fim
      const sp = g.rules.sets[g.setNo], lead = a > b ? 0 : 1
      // bola de jogo: no último set que falta e, com vantagem, só para quem está sacando
      const decide = (g.rules.sets.length < 2 || g.sets[lead] === 1) && (!sp?.sideOut || g.server === lead)
      if (g.setOver) break
      if (decide && ws > 0 && Math.max(a, b) >= ws - 1 && Math.abs(a - b) >= 1 && (e.winner === 0 ? a : b) > (e.winner === 0 ? b : a)) {
        say(N.matchPoint(nomeDupla(a > b ? 0 : 1)), 3)
      } else if (ws > 0 && a === b && a >= ws - 2) say(N.deuce, 3)
      else if (streak.n >= 3 && Math.random() < 0.7) say(N.streak(nomeDupla(e.winner), streak.n), 2)
      else if (g.lastAttack === 'shark' && lastTeam === e.winner) say(N.shark(who), 2)
      else if (g.lastAttack === 'cabeca' && lastTeam === e.winner) say(N.header(who), 2)
      else if (g.lastAttack === 'bloqueio' && lastTeam === e.winner) say(N.block(who), 2)
      else if (ace) say(N.ace(who), 2)
      else if (/saque/i.test(e.reason)) say(N.serveFault, 2)
      else if (/fora/i.test(e.reason)) say(N.out, 2)
      else if (/toque|vez|seguid/i.test(e.reason)) say(N.fault, 2)
      else if (Math.random() < 0.6) say(N.sand(nomeDupla(e.winner)), 2)
      break
    }
    case 'close':
      // o visor é o replay deste lance
      if (m.kind === 'mini') break
      replay.pending = false
      hud.set({ visor: { id: performance.now(), x: e.x, z: e.z } })
      break
    case 'blockSoft':
      softBlock = true
      break
    case 'block':
      // amortecido: a bola fica no próprio campo e a dupla recomeça os 3 toques
      banner('BLOQUEIO!', TEAMS[g.players[e.player]?.team ?? 0].color,
        softBlock ? `${nomeJogador(e.player)} amorteceu · o bloqueio não conta como toque` : nomeJogador(e.player))
      softBlock = false
      break
    case 'defense':
      if (e.perfect && !g.players[e.player]?.cpu) {
        banner('DEFESA!', '#7fe3ff', 'no tempo certo')
        if (talk) say(N.defense, 1)
      }
      break
    case 'set': {
      const [a, b] = g.setLog[g.setLog.length - 1]
      setTimeout(() => { if (session.g === g) banner(`${g.setNo + 1}º SET: ${Math.max(a, b)} A ${Math.min(a, b)}`, TEAMS[e.winner].color, `${nomeTime(e.winner)} fecha o set · sets ${g.sets[0]} a ${g.sets[1]}`) }, 1200)
      crowdCheer(1)
      break
    }
    case 'sides':
      // avisa antes: depois do anúncio do ponto, a troca acontece no próximo saque
      setTimeout(() => { if (session.g === g && g.switchPending) banner('TROCA DE LADO', '#7fe3ff', 'as duplas viram a quadra no próximo saque') }, 1100)
      break
    case 'ready':
      if (hud.visor) hud.set({ visor: null })
      if (m.kind === 'mini') break
      if (g.setNo === openSet && g.flip !== lastFlip) { lastFlip = g.flip; banner('LADOS TROCADOS', '#7fe3ff', `Saque: ${nomeJogador(g.serverId)}`) }
      else if (g.setNo === openSet) banner('PREPARAR…', '#ffffff', `Saque: ${nomeJogador(g.serverId)}`)
      else if (g.setNo > 0) banner(`${g.setNo + 1}º SET`, '#ffffff', `até ${g.winScore} · saque: ${nomeJogador(g.serverId)}`)
      else {
        const r = g.rules, sp = r.sets[0]
        if (sp) banner(`PARTIDA ${r.side}×${r.side}!`, '#ffffff', `${r.sets.length > 1 ? `Melhor de 3 sets de ${sp.to}` : `Até ${sp.to}`}${sp.sideOut ? ' com vantagem: só pontua quem saca' : ''} · rede a ${r.netH.toFixed(2).replace('.', ',')} m${r.minTouches > 1 ? ' · 2 ou 3 toques' : ''}${r.shark ? '' : ' · sem Shark'}`)
        else banner('PARTIDA 2×2!', '#ffffff', g.winScore > 0 ? `Até ${g.winScore} · 3 toques por lado · ninguém toca 2× seguidas` : 'Treino livre · sem placar final')
        if (talk) say(N.start(nomeDupla(0), nomeDupla(1), m.local ?? arenaById(hud.arena).nome), 2)
      }
      openSet = g.setNo
      lastFlip = g.flip
      break
    case 'over': {
      if (hud.visor) hud.set({ visor: null })
      const [a, b] = g.score
      if (talk) say(N.win(nomeDupla(e.winner), Math.max(a, b), Math.min(a, b)), 3)
      crowdCheer(1)
      if (ended) break
      ended = true
      if (!session.remote && m.kind !== 'mini' && m.kind !== 'treino' && m.kind !== 'online' && g.players.some((p) => p.team === 0 && p.pad >= 0)) {
        bumpStats((s) => { s.jogos++; if (e.winner === 0) s.vitorias++ })
      }
      m.onEnd?.(e.winner, [a, b])
      break
    }
  }
}

/** começa uma partida com a configuração completa */
export function startMatch(cfg: MatchConfig) {
  session.match = cfg
  return startSession(cfg.mode, cfg.diff, false, cfg)
}

export function startSession(mode: Mode, diff: Difficulty, demo = false, cfg?: MatchConfig) {
  clearReplay()
  if (mode !== 'altinha' && session.arenaBack) { useHud.getState().set({ arena: session.arenaBack }); session.arenaBack = null }
  lastFlip = false
  openSet = -1
  // o Enter/A que confirmou a partida não vira o primeiro toque nem o saque
  if (!demo) resetInput()
  stopNarrator()
  useHud.getState().set({ replay: false, visor: null, mini: null, post: null })
  if (demo) session.match = { kind: 'exibicao', mode, diff }
  else if (!cfg) session.match = { ...session.match, mode, diff }
  const m = session.match
  booting = true
  const wind = arenaById(useHud.getState().arena).vento
  const g = createGame(mode, diff, demo ? { demo, emit: handleEvent, wind } : { wind, ...m, demo: false, emit: handleEvent })
  booting = false
  session.g = g
  // cada personagem com o seu jeito de se mexer
  {
    const h = useHud.getState(), cs = matchChars(h.chars, g.players.length)
    for (const p of g.players) p.anim.style = STYLES[(p.id >= 4 ? h.extras[p.id - 4]?.id : undefined) ?? cs[p.id % cs.length]] ?? p.anim.style
  }
  session.devices = demo ? [] : m.devices ?? defaultDevices(g.players.map((p) => p.pad), mode)
  streak = { team: -1, n: 0 }
  ended = false
  const hud = useHud.getState()
  hud.set({
    screen: demo ? 'menu' : 'game', mode, diff, paused: false, banner: null, matchWinner: null,
    scores: [0, 0], touches: [0, 0], lastTouch: -1,
    phase: g.phase, server: 0, serverId: g.serverId, netH: COURT.netH, halfW: COURT.halfW, side: g.rules.side, shark: g.rules.shark, sets: [0, 0], setLog: [],
  })
  if (!demo) handleEvent({ type: 'ready' })
  return g
}

/** reinicia a partida atual com a mesma configuração (os ganchos de minigame são recriados por quem os fez) */
export function restartMatch() {
  const m = session.match
  if (m.kind === 'mini' && restartHook) { restartHook(); return }
  startMatch(m)
}
let restartHook: (() => void) | null = null
export const setRestartHook = (f: (() => void) | null) => { restartHook = f }

export function startDemo() {
  startSession('fute-cpu', 'hard', true)
}
