import { create } from 'zustand'
import type { Difficulty, Mode, Phase } from './types'
import { loadChars, type Chars4 } from './characters'

export interface Banner { id: number; text: string; sub?: string; color: string }

interface Hud {
  screen: 'menu' | 'select' | 'game'
  /** modo escolhido na tela título, aguardando a seleção de duplas */
  selMode: Mode
  /** slot sendo escolhido na seleção de duplas (índice em chars) */
  selSlot: number
  mode: Mode
  diff: Difficulty
  scores: [number, number]
  server: 0 | 1
  /** jogador que saca (índice em game.players) */
  serverId: number
  phase: Phase
  touches: [number, number]
  lastTouch: -1 | 0 | 1
  paused: boolean
  muted: boolean
  matchWinner: 0 | 1 | null
  banner: Banner | null
  /** personagens: [azul · J1, laranja · J2/CPU, parceiro azul, parceiro laranja] */
  chars: Chars4
  /** cenário: praia ou ginásio (arena coberta) */
  arena: Arena
  /** câmera: tv (diretor com cortes), lateral (transmissão fixa) ou fundo (atrás do seu time) */
  camMode: CamMode
  /** qualidade gráfica: alto (pós-processamento) ou leve */
  graphics: 'alto' | 'leve'
  /** estado do WebGL: ok, perdido (GPU reiniciou) ou falhou ao iniciar */
  gl: 'ok' | 'perdido' | 'falhou'
  /** incrementa para recriar o Canvas */
  glEpoch: number
  /** replay em câmera lenta passando */
  replay: boolean
  set: (p: Partial<Hud>) => void
}

export type Arena = 'praia' | 'ginasio'
export type CamMode = 'tv' | 'lateral' | 'fundo'
export const CAM_MODES: CamMode[] = ['tv', 'lateral', 'fundo']
const loadPref = <T extends string>(key: string, ok: readonly T[], def: T): T => {
  try { const v = localStorage.getItem(key) as T; return ok.includes(v) ? v : def } catch { return def }
}
export const savePref = (key: string, v: string) => { try { localStorage.setItem(key, v) } catch { /* ignore */ } }
export const ARENA_KEY = 'futevolei-3d-arena'
export const CAM_KEY = 'futevolei-3d-camera'


export const useHud = create<Hud>((set) => ({
  screen: 'menu',
  selMode: 'fute-cpu',
  selSlot: 0,
  mode: 'fute-cpu',
  diff: 'normal',
  scores: [0, 0],
  server: 0,
  serverId: 0,
  phase: 'ready',
  touches: [0, 0],
  lastTouch: -1,
  paused: false,
  muted: false,
  matchWinner: null,
  banner: null,
  chars: loadChars(),
  arena: loadPref<Arena>(ARENA_KEY, ['praia', 'ginasio'], 'ginasio'),
  camMode: loadPref<CamMode>(CAM_KEY, CAM_MODES, 'tv'),
  // sem preferência salva começa no leve; a detecção da GPU pode subir para alto
  graphics: (() => { try { return localStorage.getItem('futevolei-3d-graficos') === 'alto' ? 'alto' : 'leve' } catch { return 'leve' } })(),
  gl: 'ok',
  glEpoch: 0,
  replay: false,
  set: (p) => set(p),
}))
