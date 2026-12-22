import { createGame } from './engine'
import { BEST_KEY, loadBest, useHud } from './store'
import { sfx } from './audio'
import { TEAMS } from './constants'
import type { Difficulty, Game, GameEvent, Mode } from './types'

/** Singleton mutável com o estado do jogo atual (lido por useFrame, sem re-render). */
export const session: { g: Game; listeners: Set<(e: GameEvent) => void>; debug: boolean } = {
  g: null as unknown as Game,
  listeners: new Set(),
  /** mostra a hitbox dinâmica (pé / tórax / cabeça) — tecla H */
  debug: false,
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
        scores: [...g.score] as [number, number], server: g.server, phase: g.phase,
        touches: [...g.touches] as [number, number], lastTouch: g.lastTouch,
        combo: g.combo, best: g.best, windLevel: g.wind.level, windDir: g.wind.dir,
        matchWinner: g.matchWinner, altRecord: g.altRecord,
      })
      break
    case 'point':
      banner(`PONTO ${TEAMS[e.winner].name}!`, TEAMS[e.winner].color, e.reason)
      break
    case 'wind':
      banner('RAJADA DE VENTO!', '#7fe3ff', `Nível ${e.level} · gravidade e vento aumentam`)
      break
    case 'altinhaEnd':
      if (e.record) { try { localStorage.setItem(BEST_KEY, String(e.best)) } catch { /* ignore */ } }
      banner(e.record ? 'NOVO RECORDE!' : 'CAIU!', e.record ? '#ffd23f' : '#ff6b6b', `${e.combo} toques seguidos`)
      break
    case 'ready':
      if (g.mode.startsWith('fute') && (g.score[0] + g.score[1] > 0)) banner('PREPARAR…', '#ffffff', `Saque: ${TEAMS[g.server].name}`)
      else if (!g.mode.startsWith('fute')) banner('ALTINHA!', '#ffd23f', 'Mantenha a bola no ar')
      else banner('PARTIDA!', '#ffffff', 'Primeiro a 12 (diferença de 2)')
      break
  }
}

export function startSession(mode: Mode, diff: Difficulty, demo = false) {
  booting = true
  const g = createGame(mode, diff, { demo, best: loadBest(), emit: onEvent })
  booting = false
  session.g = g
  const hud = useHud.getState()
  hud.set({
    screen: demo ? 'menu' : 'game', mode, diff, paused: false, banner: null, matchWinner: null,
    scores: [0, 0], touches: [0, 0], lastTouch: -1, combo: 0, windLevel: 0, altRecord: false,
    best: loadBest(), phase: 'ready', server: 0,
  })
  if (!demo) onEvent({ type: 'ready' })
  return g
}

export function startDemo() {
  startSession('fute-cpu', 'hard', true)
}
