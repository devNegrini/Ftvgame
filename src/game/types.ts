import type { Pose, Rig } from './rig'

/** só futevôlei 2×2: contra a CPU ou 2 jogadores locais */
export type Mode = 'fute-cpu' | 'fute-2p'
export type Difficulty = 'easy' | 'normal' | 'hard'
export type Phase = 'ready' | 'play' | 'point' | 'over'

export interface Input {
  /** direção desejada no plano da quadra (mundo X/Z, já convertida a partir da câmera), módulo ≤ 1 */
  mx: number
  mz: number
  jump: boolean
  /** borda: true quando o botão de ataque foi pressionado (consumido pelo motor) */
  attack: boolean
  /** borda: botão LEVANTAR (passe para o parceiro) */
  pass: boolean
  /** borda: botão MANDAR (bola para o outro lado de primeira / de segunda) */
  send: boolean
}

export interface AIState {
  timer: number
  targetX: number
  targetZ: number
  err: number
  /** set = passe/levantada para o parceiro · send = mandar para o outro lado · smash = Shark Attack */
  plan: 'set' | 'send' | 'smash' | 'header'
  planLand: number
  planLandZ: number
  planSerial: number
  mine: boolean
  /** como a CPU pretende tocar a próxima bola (sem pulo: peito/chapa) */
  style: 'head' | 'chest' | 'foot'
  /** sorteado a cada cortada adversária: a CPU reage a tempo para defender? */
  canDefend: boolean
  /** vai bloquear o próximo ataque adversário (decidido a cada toque) */
  block: boolean
  blockSerial: number
}

export type HitKind = 'foot' | 'body' | 'head'

/** Movimento de preparação para a bola (biomecânica procedural) */
export type Action = 'none' | 'chapa' | 'peito' | 'cabeca'

export interface Vec3 { x: number; y: number; z: number }
/** @deprecated use Vec3 (mantido para código antigo que só lê x/y) */
export type Vec2 = Vec3

/** Estado de animação/rig do jogador (atualizado no passo fixo do motor) */
export interface Anim {
  rig: Rig
  /** pose atual (suavizada) e pose-alvo do passo */
  pose: Pose
  target: Pose
  /** yaw do corpo (rad): frente = (sin ang, cos ang) no plano X/Z */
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
  /** espelho de player.z (compatibilidade com os componentes visuais) */
  z: number
  /** pontos de contato em coordenadas do mundo (getWorldPosition dos ossos/âncoras) */
  c: {
    toe: [Vec3, Vec3]
    instep: [Vec3, Vec3]
    knee: [Vec3, Vec3]
    hip: [Vec3, Vec3]
    chest: Vec3
    head: Vec3
    pelvis: Vec3
    neck: Vec3
    prevToe: Vec3
  }
}

export interface Player {
  /** índice em game.players */
  id: number
  team: 0 | 1
  /** posição no time: 0 = capitão (personagem escolhido no menu), 1 = parceiro */
  slot: 0 | 1
  /** controle humano do time (0 = J1, 1 = J2) ou -1 se o time é da CPU */
  pad: -1 | 0 | 1
  /** true quando a IA dirige este jogador neste passo (parceiro, ou time da CPU) */
  cpu: boolean
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  onGround: boolean
  /** sentido da rede no eixo X (+1 time da esquerda, −1 time da direita) */
  face: 1 | -1
  attackT: number
  attackCd: number
  attackBuf: number
  hitCd: number
  hitT: number
  hitKind: HitKind
  speedMul: number
  /** tempo desde o início da corrida do saque (−1 = não está sacando) */
  serveT: number
  /** tempo desde a impulsão do pulo (−1 = no chão): mede o tempo do ataque de cabeça */
  jumpT: number
  /** janela de defesa ativa (botão apertado no tempo certo contra um ataque) */
  defT: number
  /** o que o humano escolheu fazer com a próxima bola (Q levantar / E mandar) */
  intent: 'none' | 'set' | 'send'
  /** toque (game.touchSerial) a que a escolha se refere: vale só para a bola que está vindo */
  intentSerial: number
  /** defesa assistida: 0 = não · 1 = correndo sozinho para a bola atacada · 2 = na janela do tempo certo */
  assist: 0 | 1 | 2
  input: Input
  ai: AIState
  anim: Anim
}

export interface Ball {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  spin: { x: number; y: number; z: number }
  power: number
}

export type ServeStage = 'setup' | 'aim' | 'charge' | 'runup' | 'done'

/** Saque no montinho de areia */
export interface ServeState {
  stage: ServeStage
  /** tempo no estágio atual */
  t: number
  /** faixa da largura para onde o sacador mira */
  aimZ: number
  /** força 0..1 (barra que vai e volta) */
  power: number
  pdir: 1 | -1
  /** montinho (onde a bola fica) */
  moundX: number
  moundZ: number
  /** início da corrida */
  startX: number
  startZ: number
  /** CPU: quando saca e com que força */
  cpuAt: number
  cpuPower: number
}

export type GameEvent =
  | { type: 'hit'; x: number; y: number; z: number; power: number; player: number }
  | { type: 'net'; x: number; y: number; z: number }
  | { type: 'land'; x: number; y: number; z: number; kind: 'ball' | 'player'; power: number }
  | { type: 'jump'; x: number; z: number }
  | { type: 'serve'; x: number; z: number; power: number; player: number }
  | { type: 'defense'; player: number; perfect: boolean }
  | { type: 'block'; player: number }
  | { type: 'attack'; player: number }
  | { type: 'point'; winner: 0 | 1; reason: string }
  | { type: 'fault'; team: 0 | 1; player: number; reason: string }
  | { type: 'switch'; team: 0 | 1; player: number }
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
  /** 4 jogadores [time0 capitão, time1 capitão, time0 parceiro, time1 parceiro] */
  players: Player[]
  /** entrada dos controles humanos (J1, J2): o motor entrega ao jogador ativo do time */
  pads: [Input, Input]
  /** jogador controlado por humano em cada time (−1 = time da CPU) */
  active: [number, number]
  /** quem deve jogar a próxima bola em cada time (−1 = ninguém / bola indo para o outro lado) */
  recv: [number, number]
  recvSerial: [number, number]
  ball: Ball
  score: [number, number]
  /** time que saca */
  server: 0 | 1
  /** jogador que saca */
  serverId: number
  /** estado do saque (futevôlei) */
  serve: ServeState
  /** próximo slot a sacar em cada time (o saque alterna entre os parceiros a cada troca) */
  nextSlot: [0 | 1, 0 | 1]
  touches: [number, number]
  lastTouch: -1 | 0 | 1
  /** último jogador que tocou (regra: ninguém toca duas vezes seguidas) */
  lastPlayer: number
  lastTouchT: number
  touchSerial: number
  /** toques desde o saque (o saque precisa passar a rede direto) */
  rallyHits: number
  crossed: boolean
  /** tipo do último toque de ataque (para a câmera, o placar e a defesa) */
  lastAttack: 'none' | 'shark' | 'cabeca' | 'bloqueio'
  /** estado anterior do pulo de cada controle (para detectar o aperto) */
  padJump: [boolean, boolean]
  /** onde a bola caiu no último ponto */
  lastLand: { x: number; z: number }
  matchWinner: 0 | 1 | null
  pointWinner: 0 | 1 | null
  reason: string
  /** gravidade atual */
  gravity: number
  /** vento (sempre parado; mantido para os efeitos visuais) */
  wind: { base: number; level: number; dir: number }
  emit: (e: GameEvent) => void
}
