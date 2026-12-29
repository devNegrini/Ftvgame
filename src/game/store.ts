import { create } from 'zustand'
import type { Difficulty, Mode, Phase } from './types'
import { loadChars, type Chars4 } from './characters'
import { migrateArena } from './arenas'
import { RULES } from './constants'
import type { PostMatch } from './modes'

export interface Banner { id: number; text: string; sub?: string; color: string }

interface Hud {
  screen: 'menu' | 'select' | 'game'
  /** página da tela título (submenus) */
  page: Page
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
  /** arena (id em ARENAS: praia ou ginásio com clima próprio) */
  arena: Arena
  /** música ambiente, narrador e volumes */
  music: boolean
  musicVol: number
  narrator: boolean
  sfxVol: number
  /** painel do Spotify aberto */
  spotify: boolean
  /** tocando no Spotify (a trilha do jogo abaixa) */
  spotifyPlaying: boolean
  /** cena de diálogo do modo história sobre a partida */
  dialog: boolean
  /** carreira: jogadores 4 em diante dos times maiores e o reserva da trinca */
  extras: { id: string; nome: string }[]
  reserva: string | null
  /** metade do comprimento da quadra, sets vencidos e placar dos sets encerrados */
  halfW: number
  /** jogadores de cada lado nesta partida */
  side: number
  sets: [number, number]
  setLog: [number, number][]
  /** carreira: temporada aberta na tela (índice), ou null = linha do tempo */
  careerAno: number | null
  /** altura da rede desta partida (muda com a época na carreira) */
  netH: number
  /** o Shark já existe na época desta partida */
  shark: boolean
  /** resultado do minigame atual (placar próprio) */
  mini: MiniHud | null
  /** altinha: quantas vezes o jogador fez cada manobra nesta apresentação */
  altDone: Record<string, number>
  /** tela de fim de partida do modo (carreira, campeonato, minigame…) */
  post: PostMatch | null
  /** partida online: papel desta máquina */
  net: 'off' | 'host' | 'client'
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
  /** bola rente à linha: visor com o zoom da queda */
  visor: { id: number; x: number; z: number } | null
  set: (p: Partial<Hud>) => void
}

export type Arena = string
export type Page = 'title' | 'home' | 'carreira' | 'campeonato' | 'rei' | 'local' | 'mini' | 'online' | 'ficha' | 'opcoes' | 'controles' | 'arena'
export interface MiniHud { title: string; score: number; left: string; info: string; best: number }
export type CamMode = 'diagonal' | 'tv' | 'lateral' | 'fundo'
export const CAM_MODES: CamMode[] = ['diagonal', 'tv', 'lateral', 'fundo']
const loadPref = <T extends string>(key: string, ok: readonly T[], def: T): T => {
  try { const v = localStorage.getItem(key) as T; return ok.includes(v) ? v : def } catch { return def }
}
export const savePref = (key: string, v: string) => { try { localStorage.setItem(key, v) } catch { /* ignore */ } }
export const ARENA_KEY = 'futevolei-3d-arena'
// v2: a câmera diagonal virou o padrão (a preferência antiga não vale mais)
export const CAM_KEY = 'futevolei-3d-camera-v2'


export const useHud = create<Hud>((set) => ({
  screen: 'menu',
  page: 'title',
  music: loadPref('futevolei-3d-musica', ['on', 'off'], 'on') === 'on',
  musicVol: (() => { try { const v = parseFloat(localStorage.getItem('futevolei-3d-musica-vol') ?? ''); return isFinite(v) ? v : 0.5 } catch { return 0.5 } })(),
  narrator: loadPref('futevolei-3d-narrador', ['on', 'off'], 'on') === 'on',
  sfxVol: (() => { try { const v = parseFloat(localStorage.getItem('futevolei-3d-sfx-vol') ?? ''); return isFinite(v) ? v : 0.8 } catch { return 0.8 } })(),
  spotify: false,
  spotifyPlaying: false,
  dialog: false,
  careerAno: null,
  netH: RULES.netH,
  halfW: RULES.halfW,
  side: RULES.side,
  extras: [],
  reserva: null,
  sets: [0, 0],
  setLog: [],
  shark: true,
  mini: null,
  altDone: {},
  net: 'off',
  post: null,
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
  arena: (() => { try { return migrateArena(localStorage.getItem(ARENA_KEY)) } catch { return 'circuito' } })(),
  camMode: loadPref<CamMode>(CAM_KEY, CAM_MODES, 'diagonal'),
  // sem preferência salva começa no leve; a detecção da GPU pode subir para alto
  graphics: (() => { try { return localStorage.getItem('futevolei-3d-graficos') === 'alto' ? 'alto' : 'leve' } catch { return 'leve' } })(),
  gl: 'ok',
  glEpoch: 0,
  replay: false,
  visor: null,
  set: (p) => set(p),
}))
