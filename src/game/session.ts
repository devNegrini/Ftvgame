import { createGame } from './engine'
import { useHud } from './store'
import { sfx } from './audio'
import { TEAMS } from './constants'
import { charById, matchChars } from './characters'
import type { CtrlBasis } from './input'
import { clearReplay, onPointForReplay } from './replay'

/** personagem de cada jogador da partida atual */
export const playerChars = () => matchChars(useHud.getState().chars, session.g?.players.length ?? 2)
export const nomeJogador = (id: number) => charById(playerChars()[id] ?? playerChars()[0]).nome
/** nome da dupla */
export const nomeTime = (t: 0 | 1) => {
  const g = session.g
  if (!g || g.players.length <= 2) return charById(useHud.getState().chars[t]).nome.toUpperCase()
  return g.players.filter((p) => p.team === t).map((p) => nomeJogador(p.id)).join(' & ').toUpperCase()
}
import type { Difficulty, Game, GameEvent, Mode } from './types'

/** Singleton mutável com o estado do jogo atual (lido por useFrame, sem re-render). */
export const session: {
  g: Game
  listeners: Set<(e: GameEvent) => void>
  debug: boolean
  /** base da câmera de controle (o direcional da tela vira direção no mundo) */
  ctrl: CtrlBasis
  /** câmera lenta (segundos reais restantes) e escala de tempo */
  slowT: number
  slowScale: number
} = {
  g: null as unknown as Game,
  listeners: new Set(),
  /** mostra a hitbox dinâmica (pé / tórax / cabeça) — tecla H */
  debug: false,
  ctrl: { rx: 1, rz: 0, fx: 0, fz: -1 },
  slowT: 0,
  slowScale: 1,
}

let bannerId = 0
const banner = (text: string, color: string, sub?: string) =>
  useHud.getState().set({ banner: { id: ++bannerId, text, sub, color } })

let booting = false

function onEvent(e: GameEvent) {
  if (booting) return
  const g = session.g
  const hud = useHud.getState()
  for (const l of session.listeners) l(e)
  if (g.demo) {
    if (e.type === 'hit' || e.type === 'land' || e.type === 'net') sfx(e, 0.35)
    return
  }
  sfx(e, 1)
  switch (e.type) {
    case 'hud':
      hud.set({
        scores: [...g.score] as [number, number], server: g.server, serverId: g.serverId, phase: g.phase,
        touches: [...g.touches] as [number, number], lastTouch: g.lastTouch,
        matchWinner: g.matchWinner,
      })
      break
    case 'point':
      banner(`PONTO ${nomeTime(e.winner)}!`, TEAMS[e.winner].color, e.reason)
      onPointForReplay(g)
      break
    case 'block':
      banner('BLOQUEIO!', TEAMS[g.players[e.player]?.team ?? 0].color, nomeJogador(e.player))
      break
    case 'defense':
      if (e.perfect && !g.players[e.player]?.cpu) banner('DEFESA!', '#7fe3ff', 'no tempo certo')
      break
    case 'ready':
      if (g.score[0] + g.score[1] > 0) banner('PREPARAR…', '#ffffff', `Saque: ${nomeJogador(g.serverId)}`)
      else banner('PARTIDA 2×2!', '#ffffff', 'Até 12 · 3 toques por lado · ninguém toca 2× seguidas')
      break
  }
}

export function startSession(mode: Mode, diff: Difficulty, demo = false) {
  clearReplay()
  useHud.getState().set({ replay: false })
  booting = true
  const g = createGame(mode, diff, { demo, emit: onEvent })
  booting = false
  session.g = g
  const hud = useHud.getState()
  hud.set({
    screen: demo ? 'menu' : 'game', mode, diff, paused: false, banner: null, matchWinner: null,
    scores: [0, 0], touches: [0, 0], lastTouch: -1,
    phase: 'ready', server: 0, serverId: g.serverId,
  })
  if (!demo) onEvent({ type: 'ready' })
  return g
}

export function startDemo() {
  startSession('fute-cpu', 'hard', true)
}
