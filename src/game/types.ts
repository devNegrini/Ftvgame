import type { Pose, Rig } from './rig'

export type Mode = 'fute-cpu' | 'fute-2p' | 'altinha-cpu' | 'altinha-2p'
export type Difficulty = 'easy' | 'normal' | 'hard'
export type Phase = 'ready' | 'play' | 'point' | 'over'

export interface Input {
  left: boolean
  right: boolean
  jump: boolean
  /** borda: true quando o botão de ataque foi pressionado (consumido pelo motor) */
  attack: boolean
}

export interface AIState {
  timer: number
  targetX: number
  err: number
  plan: 'set' | 'send' | 'smash'
  planLand: number
  planSerial: number
  mine: boolean
  /** como a CPU pretende tocar a próxima bola (sem pulo: peito/chapa) */
  style: 'head' | 'chest' | 'foot'
  /** sorteado a cada cortada adversária: a CPU reage a tempo para defender? */
  canDefend: boolean
}

export type HitKind = 'foot' | 'body' | 'head'

/** Movimento de preparação para a bola (biomecânica procedural) */
export type Action = 'none' | 'chapa' | 'peito' | 'cabeca'

export interface Vec2 { x: number; y: number }

/** Estado de animação/rig do jogador (atualizado no passo fixo do motor) */
export interface Anim {
  rig: Rig
  /** pose atual (suavizada) e pose-alvo do passo */
  pose: Pose
  target: Pose
  ang: number
  phase: number
  tilt: number
  air: number
  landT: number
  action: Action
  actW: number
  /** 0..1: quanto a perna da chapa sobe para alcançar a bola */
  reach: number
  /** perna de ataque (0/1) */
  kick: 0 | 1
  z: number
  /** pontos de contato no plano do jogo (getWorldPosition dos ossos/âncoras) */
  c: {
    toe: [Vec2, Vec2]
    instep: [Vec2, Vec2]
    knee: [Vec2, Vec2]
    hip: [Vec2, Vec2]
    chest: Vec2
    head: Vec2
    pelvis: Vec2
    neck: Vec2
    prevToe: Vec2
  }
}

export interface Player {
  id: 0 | 1
  team: 0 | 1
  cpu: boolean
  x: number
  y: number
  vx: number
  vy: number
  onGround: boolean
  face: 1 | -1
  attackT: number
  attackCd: number
  attackBuf: number
  hitCd: number
  hitT: number
  hitKind: HitKind
  speedMul: number
  input: Input
  ai: AIState
  anim: Anim
}

export interface Ball {
  x: number
  y: number
  vx: number
  vy: number
  spin: { x: number; y: number; z: number }
  power: number
}

export type GameEvent =
  | { type: 'hit'; x: number; y: number; power: number; player: number }
  | { type: 'net'; x: number; y: number }
  | { type: 'land'; x: number; y: number; kind: 'ball' | 'player'; power: number }
  | { type: 'jump'; x: number }
  | { type: 'attack'; player: number }
  | { type: 'point'; winner: 0 | 1; reason: string }
  | { type: 'fault'; team: 0 | 1 }
  | { type: 'ready' }
  | { type: 'play' }
  | { type: 'over'; winner: 0 | 1 }
  | { type: 'altinhaEnd'; combo: number; best: number; record: boolean }
  | { type: 'wind'; level: number; dir: number }
  | { type: 'hud' }

export interface Game {
  mode: Mode
  diff: Difficulty
  demo: boolean
  phase: Phase
  phaseT: number
  readyDur: number
  pointDur: number
  time: number
  acc: number
  hitStop: number
  shake: number
  players: [Player, Player]
  ball: Ball
  score: [number, number]
  server: 0 | 1
  touches: [number, number]
  lastTouch: -1 | 0 | 1
  lastTouchT: number
  touchSerial: number
  matchWinner: 0 | 1 | null
  pointWinner: 0 | 1 | null
  reason: string
  // altinha
  combo: number
  best: number
  gravity: number
  wind: { base: number; level: number; dir: number }
  altRecord: boolean
  emit: (e: GameEvent) => void
}
