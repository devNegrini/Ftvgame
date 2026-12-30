import type { Gait } from './gait'
import type { MoveStyle } from './pose'
import type { Pose, Rig } from './rig'
import type { Rules } from './constants'
import type { AltState } from './altinha'
import type { TrickId } from './manobras'

/**
 * Futevôlei 2×2:
 *  - fute-cpu: você + parceiro CPU contra a CPU · fute-2p: J1 × J2, cada um com parceiro CPU
 *  - fute-local: 2 a 4 humanos no mesmo PC (quem é humano vem de GameOpts.control)
 *  - fute-online: partida em rede (host roda o motor; clientes só recebem o estado)
 *  - altinha: roda de 4 sem rede, por manobras (altinha.ts)
 *  - fute-mini: minigame (regras trocadas pelos ganchos de Game.hooks)
 */
export type Mode = 'fute-cpu' | 'fute-2p' | 'fute-local' | 'fute-online' | 'fute-mini' | 'altinha'
/** 'ultimate' só na carreira */
export type Difficulty = 'easy' | 'normal' | 'hard' | 'ultimate'
export type Phase = 'ready' | 'play' | 'point' | 'over'

export interface Input {
  /** direção desejada no plano da quadra (mundo X/Z, já convertida a partir da câmera), módulo ≤ 1 */
  mx: number
  mz: number
  /** humano: TOCAR seguro · executor (CPU/assistência): pular */
  jump: boolean
  /** humano: borda do TOCAR (✕) · executor: Shark Attack */
  attack: boolean
  /** humano: borda do COLOCAR (□): levantada a qualquer toque / ataque colocado */
  pass: boolean
  /** humano: borda do DEVOLVER (○): bola para o outro lado de primeira / de segunda */
  send: boolean
  /** humano: borda do CURTO: liga/desliga o ataque curto (vale para o próximo Shark, cabeçada ou bola mandada) */
  short: boolean
  /** algum botão de ação seguro (segurar e soltar: a qualidade vem da hora de soltar) */
  hold: boolean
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
  /** humano assistido: escolha a que o plano atual se refere */
  choice: HumanChoice
  /** pedido do humano já aplicado ao plano (parceiro CPU) */
  callSeen: string
  /** tipo do golpe: forte · colocado · curto (largada) · normal */
  shot: 'normal' | 'strong' | 'placed' | 'soft'
}

/** o que o humano escolheu para a próxima bola: TOCAR (✕) · COLOCAR (□) · DEVOLVER (○) */
export type HumanChoice = 'none' | 'touch' | 'place' | 'send'

/** qualidade do segurar e soltar no contato */
export type ReleaseGrade = 'perfect' | 'good' | 'normal' | 'held'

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
  /** velocidade de cada ângulo da pose (mola): os gestos arrancam e param sem tranco */
  vel: Pose
  /** velocidade do giro do corpo (rad/s) */
  angV: number
  /** tempos do último toque: chegada da bola e empurrão (s) */
  touch: { tin: number; tout: number }
  /** yaw do corpo (rad): frente = (sin ang, cos ang) no plano X/Z */
  ang: number
  phase: number
  tilt: number
  /** inclinação para o lado na corrida lateral (−1..1) */
  lean: number
  /** 0..1: postura de espera (joelhos dobrados, pronto para sair) */
  ready: number
  /** pose imposta por cima da automática (manobras da altinha); yaw null = olhar automático */
  over: { w: number; yaw: number | null; pose: Pose }
  /** Shark que acertou a bola: cai de lado na areia (vai cair) e tempo desde a queda (−1 = de pé) */
  falling: boolean
  fall: number
  /** defesa: tempo desde o toque (−1 = nenhuma), tipo e direção da passada (rad, 0 = frente, + = lado 0) */
  def: { t: number; kind: 'passada' | 'carrinho'; dir: number; h: number }
  /** 0..1: base baixa de quem espera o ataque · mãos nos joelhos antes do saque · passo de ajuste (s) */
  guard: number
  wait: number
  split: number
  air: number
  landT: number
  /** pés plantados na areia (gait.ts) */
  gait: Gait
  /** 0..1: armada do Shark · saltinho de comemoração (as pernas seguem a pose) */
  gather: number
  /** jeito de cada um se mexer (pose.ts › STYLES) */
  style: MoveStyle
  /** 0..1: mãos apoiadas nos joelhos */
  knees: number
  /** quanto falta para saltar (s; 9 = nenhum salto à vista) */
  load: number
  /** pé indo até a bola no passe de chapa: peso e ponto (x/z em relação ao jogador) */
  pass: { w: number; x: number; y: number; z: number }
  hop: number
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

/** rasteiras: de frente (desliza sentado, pé na bola) · de lado (gira e varre com a perna do lado da bola, também quando ela já passou) */
export type DiveKind = 'carrinho' | 'lado'

export interface Player {
  /** índice em game.players */
  id: number
  team: 0 | 1
  /** posição no time: 0 = capitão (personagem escolhido no menu), 1 = parceiro (até 5 nos times maiores da carreira) */
  slot: number
  /** controle humano deste jogador (índice em game.pads: 0..3 = J1..J4) ou -1 se é da CPU */
  pad: number
  /** fora do jogo (minigames): fica parado na beira da quadra, sem IA nem colisão */
  out: boolean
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
  intent: HumanChoice
  /** toque (game.touchSerial) a que a escolha se refere: vale só para a bola que está vindo */
  intentSerial: number
  /** game.time do aperto que fez a escolha (mede a antecedência, como no jogo de referência) */
  intentAt: number
  /** segurando LEVANTAR/MANDAR neste passo */
  holdOn: boolean
  /** game.time em que soltou LEVANTAR/MANDAR (−1 = não soltou desde o último aperto) */
  releaseAt: number
  /** game.time do último aperto de defesa ainda fora do anel verde (buffer) */
  defPress: number
  /** espera do Shark apertado cedo até a bola chegar ao chicote (s; ≤ 0 = já pode sair) */
  attackDelay: number
  /** direcional do humano (mira do toque), separado do movimento assistido */
  aimX: number
  aimZ: number
  /** bloqueio: segurando para correr até o círculo azul ('quick' = Shark · 'high' = salto alto) */
  blockMode: 'none' | 'quick' | 'high'
  /** no ar num bloqueio alto (salto vertical com o corpo na rede) */
  blockHigh: boolean
  /** força do golpe: sobe enquanto o botão está seguro (0..1) e congela ao soltar */
  charge: number
  charging: boolean
  /** pedido de bola ao parceiro CPU (escolha, toque a que se refere e lado pela mira) */
  call: HumanChoice
  callSerial: number
  callAimZ: number
  /** bicicleta: Shark com força máxima perto da rede (mais rápido, cai na areia) */
  bike: boolean
  /** ataque curto armado: o próximo Shark ou cabeçada cai logo atrás da rede */
  short: boolean
  /** alvo do golpe na quadra adversária (move com o direcional enquanto carrega) */
  tgtX: number
  tgtZ: number
  /** toque (game.touchSerial) a que o alvo se refere, e o golpe para que foi montado */
  tgtSerial: number
  tgtKey: string
  /** bola ao alcance, ainda chegando: toque a que se refere, menor folga até o corpo (m) e tempo de espera (s) */
  near: { serial: number; gap: number; t: number }
  /**
   * salvando a bola no chão: tempo desde a saída (−1 = não), jeito da queda, rumo (rad, no mundo), instante do contato
   * e quanto demora a levantar (s)
   */
  dive: { t: number; kind: DiveKind; dir: number; tc: number; up: number; lead: 0 | 1; miss: boolean }
  /** caído na areia depois da bicicleta (s) */
  downT: number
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
  /** em contato com o corpo: vai até o osso, é amortecida e sai (null = voando) */
  hold: BallHold | null
}

/**
 * Bola encostada no jogador. x/y/z e vx/vy/vz da saída já estão definidos no toque: quem prevê a
 * trajetória (geom.ts) conta a partir de (x1, y1, z1) depois do tempo que falta.
 */
export interface BallHold {
  t: number
  /** duração da chegada e do empurrão (s) */
  tin: number
  tout: number
  x0: number; y0: number; z0: number
  /** velocidade de chegada */
  ux: number; uy: number; uz: number
  x1: number; y1: number; z1: number
  /** osso do contato (pontos vivos do rig), posição nele (0..1) e direção osso → bola */
  a: Vec3; b: Vec3; u: number
  nx: number; ny: number; nz: number
  /** do osso ao centro da bola encostada (m) */
  r: number
  /** pausa do impacto, aplicada quando a bola encosta */
  stop: number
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
  /** tipo do saque do humano: forte · viagem (rasante e difícil) · fraco (preciso) */
  kind: 'forte' | 'viagem' | 'fraco'
  /** CPU: quando saca e com que força */
  cpuAt: number
  cpuPower: number
  /** faixa da quadra (z) que a CPU escolheu: a mira anda até lá à vista de todos */
  cpuZ: number
}

export type GameEvent =
  | { type: 'hit'; x: number; y: number; z: number; power: number; player: number }
  | { type: 'net'; x: number; y: number; z: number }
  | { type: 'land'; x: number; y: number; z: number; kind: 'ball' | 'player'; power: number }
  | { type: 'jump'; x: number; z: number }
  | { type: 'serve'; x: number; z: number; power: number; player: number }
  | { type: 'defense'; player: number; perfect: boolean }
  | { type: 'release'; player: number; grade: ReleaseGrade }
  | { type: 'sides' }
  | { type: 'block'; player: number }
  | { type: 'blockSoft'; player: number }
  | { type: 'attack'; player: number }
  /** value: 0 = vantagem (só ganhou o saque) · 2 = bicicleta no 4x4 */
  | { type: 'point'; winner: 0 | 1; reason: string; value: number }
  | { type: 'set'; winner: 0 | 1 }
  | { type: 'close'; x: number; z: number }
  | { type: 'fault'; team: 0 | 1; player: number; reason: string }
  | { type: 'switch'; team: 0 | 1; player: number }
  | { type: 'ready' }
  | { type: 'play' }
  | { type: 'over'; winner: 0 | 1 }
  | { type: 'manobra'; player: number; trick: TrickId; pts: number; grade: ReleaseGrade; novo: boolean }
  | { type: 'wind'; level: number; dir: number }
  | { type: 'hud' }

export interface GameHooks {
  /** bola tocou a areia */
  land?: (g: Game) => boolean
  /** depois de cada toque válido de um jogador */
  hit?: (g: Game, p: Player) => void
  /** início de cada ponto (no lugar do saque) */
  start?: (g: Game) => boolean
  /** altinha: toque dado, bola caída ou fim do tempo (o placar fica em Game.alt) */
  alt?: (g: Game, what: 'toque' | 'queda' | 'fim' | 'tempo') => void
  /** a cada passo fixo */
  step?: (g: Game, dt: number) => void
}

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
  /** ataque que explodiu num defensor sem reação: se ninguém salvar a bola, o ponto é do atacante */
  spill: { team: 0 | 1; player: number; attack: Game['lastAttack']; serial: number; bike: boolean } | null
  shake: number
  /** 4 jogadores [time0 capitão, time1 capitão, time0 parceiro, time1 parceiro] */
  players: Player[]
  /** entrada dos controles humanos (J1..J4): o motor entrega a cada jogador com p.pad */
  pads: Input[]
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
  nextSlot: [number, number]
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
  padJump: boolean[]
  /** duplas trocadas de lado (viram a quadra a cada terço do set) */
  flip: boolean
  /** o ponto em andamento teve lance especial (bicicleta, bloqueio, saque viagem): ganha replay */
  highlight: boolean
  /** troca de lado anunciada: acontece no próximo saque */
  switchPending: boolean
  /** pontos para vencer (padrão WIN_SCORE; 0 = sem fim, no treino) */
  winScore: number
  /** sets vencidos, set atual (0, 1, 2), placar dos sets encerrados e set que acabou de fechar */
  sets: [number, number]
  setNo: number
  setLog: [number, number][]
  setOver: boolean
  /** o último ataque foi bicicleta (vale 2 no 4x4) */
  lastBike: boolean
  /** regras da época (carreira); fora dela, as de hoje */
  rules: Rules
  /** ganchos de regra dos minigames (true = o gancho tratou e o motor não segue a regra normal) */
  hooks: GameHooks
  /** onde a bola caiu no último ponto */
  lastLand: { x: number; z: number }
  matchWinner: 0 | 1 | null
  pointWinner: 0 | 1 | null
  reason: string
  /** gravidade atual */
  gravity: number
  /** vento (sempre parado; mantido para os efeitos visuais) */
  wind: { base: number; level: number; dir: number }
  /** estado da altinha (só no modo 'altinha') */
  alt: AltState | null
  emit: (e: GameEvent) => void
}
