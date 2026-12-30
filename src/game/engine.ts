/**
 * Motor do jogo: física 3D (X = comprimento, Z = largura, Y = altura), regras e
 * colisões, em passo fixo de 120 Hz. Sem DOM/React: roda em Node para testes.
 *
 * Futevôlei 2×2:
 *  - cada time tem 2 jogadores; o humano controla sempre o "jogador ativo" do time
 *    (troca automática para quem deve jogar a próxima bola) e a CPU dirige o parceiro;
 *  - até 3 toques por time, e ninguém toca duas vezes seguidas;
 *  - o saque alterna entre os parceiros a cada troca de saque e tem que passar direto;
 *  - nos 1º e 2º toques a bola vai para o parceiro (passe / levantada); segurando
 *    para a rede perto dela o jogador manda direto. O 3º toque sempre vai para o outro lado.
 */
import {
  VIAGEM, ATTACK_CD, ATTACK_DUR, ATTACK_WIN, SHARK_JUMP_V, SHARK_R, BALL_DRAG, BALL_HIT_R, BALL_R, BLOCK, BUFFER, COURT, DEFENSE, GRAVITY, HEADER, HIT_CD,
  CHARGE, CLOSE_CALL, FALL, FIXED_DT, STRIKE, DIVE, SHORT, WINDOW, JUMP_V, MATE_GAP, POINT_DUR, PLAYER_G, RELEASE, RUN_ACC, RUN_OUT, RUN_V, SERVE, SHARK_STRIKE_T, SHARK_Y, WIN_SCORE, NET_GAP, TOUCH, RULES, ULTIMATE, type Rules, type SetSpec,
} from './constants'
import { STYLE_Y, assistHuman, runAI } from './ai'
import { createAnim, updateAnim } from './pose'
import { SIZE } from './rig'
import { startAltinha, stepAltBall, stepAltinha } from './altinha'
import { WIND, WIND_K, ballAt, canTouch, sides, clamp, gapZ, inCourt, isFuteMode, formation, angDiff, lineGap, partnerOf, predict, teamDir, teamPlayers } from './geom'
import type { Ball, BallHold, DiveKind, Difficulty, Game, GameEvent, GameHooks, HitKind, HumanChoice, Input, Mode, Player, ReleaseGrade, ServeState } from './types'

export const isFute = isFuteMode

/** chance de a CPU reagir a tempo a um Shark Attack */
const DEFEND_CHANCE: Record<Difficulty, number> = { easy: 0.22, normal: 0.38, hard: 0.55, ultimate: 0.72 }

const newInput = (): Input => ({ mx: 0, mz: 0, jump: false, attack: false, pass: false, send: false, short: false, hold: false })

function newPlayer(id: number, team: 0 | 1, slot: number): Player {
  return {
    id, team, slot, pad: -1, out: false, cpu: true, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, onGround: true,
    face: teamDir(team) as 1 | -1, attackT: -1, attackCd: 0, attackBuf: 0, hitCd: 0,
    hitT: 0, hitKind: 'body', speedMul: 1, serveT: -1, jumpT: -1, defT: 0, assist: 0, intent: 'none', intentSerial: -1, intentAt: -9, near: { serial: -1, gap: 9, t: 0 }, dive: { t: -1, kind: 'lado', dir: 0, tc: 0, up: 0, lead: 0, miss: false },
    holdOn: false, releaseAt: -1, defPress: -9, attackDelay: 0, aimX: 0, aimZ: 0,
    blockMode: 'none', blockHigh: false, charge: 0, charging: false, call: 'none', callSerial: -1, callAimZ: 0, bike: false, short: false, downT: 0, tgtX: 0, tgtZ: 0, tgtSerial: -1, tgtKey: '',
    input: newInput(),
    ai: {
      timer: 0, targetX: 0, targetZ: 0, err: 0, plan: 'send', planLand: 0, planLandZ: 0,
      planSerial: -1, mine: false, style: 'head', canDefend: true, block: false, blockSerial: -1, choice: 'none', callSeen: '', shot: 'normal',
    },
    anim: createAnim(id),
  }
}

function newServe(): ServeState {
  return { stage: 'setup', t: 0, aimZ: 0, power: 0, pdir: 1, moundX: 0, moundZ: 0, startX: 0, startZ: 0, kind: 'forte', cpuAt: 1, cpuPower: 0.65, cpuZ: 0 }
}

/** CPU: desvio da força do saque por dificuldade (erra na rede / fora) */
const SERVE_SIGMA: Record<Difficulty, number> = { easy: 0.15, normal: 0.085, hard: 0.05, ultimate: 0.03 }

/** profundidade (m além da rede) onde o saque cai para uma força 0..1 */
export const serveDepth = (power: number) => -0.8 + power * 10 * (COURT.halfW / 8)
/** saque fraco sai mais baixo (bate na rede); forte sai num arco alto */
const serveVy = (power: number) => 7.8 + power * 2.4

function newBall(): Ball {
  return { x: 0, y: 5, z: 0, vx: 0, vy: 0, vz: 0, spin: { x: 0, y: 0, z: 0 }, power: 0, hold: null }
}

/** time tem algum humano (o parceiro CPU de um humano joga como companheiro, não como adversário) */
export const teamHuman = (g: Game, team: number) => g.players.some((q) => q.team === team && q.pad >= 0)

export interface GameOpts {
  demo?: boolean
  emit?: (e: GameEvent) => void
  /**
   * controle de cada jogador (ordem de game.players): índice do pad humano (0..3) ou −1 (CPU).
   * Sem isso: fute-cpu = J1 no capitão azul; fute-2p = J1 azul × J2 laranja.
   */
  control?: number[]
  winScore?: number
  hooks?: GameHooks
  /** jogadores fora do jogo (minigames) */
  out?: number[]
  /** vento médio da arena (m/s); 0 = sem vento */
  wind?: number
  /** regras da época (carreira); sem isso, as de hoje */
  rules?: Rules
}

export function createGame(mode: Mode, diff: Difficulty, opts: GameOpts = {}): Game {
  // futevôlei 2×2: [time0 capitão, time1 capitão, time0 parceiro, time1 parceiro]
  const rules = opts.rules ?? RULES
  // a quadra é uma só: motor, CPU e cenário leem daqui
  COURT.netH = rules.netH; COURT.halfW = rules.halfW
  // times maiores seguem a mesma ordem: pares = time 0, ímpares = time 1
  const players = Array.from({ length: rules.side * 2 }, (_, i) => newPlayer(i, (i % 2) as 0 | 1, i >> 1))
  const g: Game = {
    rules, mode, diff, demo: !!opts.demo, phase: 'ready', phaseT: 0, readyDur: 1.1, pointDur: POINT_DUR,
    time: 0, acc: 0, hitStop: 0, spill: null, shake: 0,
    players, pads: [newInput(), newInput(), newInput(), newInput()], active: [-1, -1], recv: [-1, -1], recvSerial: [-1, -1],
    ball: newBall(),
    score: [0, 0], server: 0, serverId: 0, nextSlot: [0, 0], serve: newServe(),
    touches: [0, 0], lastTouch: -1, lastPlayer: -1, lastTouchT: -9,
    touchSerial: 0, rallyHits: 0, crossed: false, lastAttack: 'none', padJump: [false, false, false, false], flip: false, switchPending: false, highlight: false, lastLand: { x: 0, z: 0 },
    matchWinner: null, pointWinner: null, reason: '',
    gravity: GRAVITY,
    winScore: rules.sets[0]?.to ?? opts.winScore ?? WIN_SCORE,
    sets: [0, 0], setNo: 0, setLog: [], setOver: false, lastBike: false,
    hooks: opts.hooks ?? {},
    wind: { base: opts.wind ?? 0, level: 0, dir: Math.random() * Math.PI * 2 },
    alt: null,
    emit: opts.emit ?? (() => {}),
  }
  if (g.demo) g.diff = 'hard'
  else {
    // quem tem controle humano: cada jogador tem (ou não) o seu pad
    const control = opts.control ?? (mode === 'fute-2p' ? [0, 1, -1, -1] : [0, -1, -1, -1])
    for (const p of players) p.pad = control[p.id] ?? -1
    for (const t of [0, 1] as const) {
      const h = players.find((q) => q.team === t && q.pad >= 0)
      if (h) g.active[t] = h.id
    }
  }
  for (const id of opts.out ?? []) if (players[id]) players[id].out = true
  sides.flip = false
  startServe(g)
  return g
}

const capOf = (g: Game, team: number, slot: number) => g.players.find((q) => q.team === team && q.slot === slot) ?? g.players[team]

/** vento muda um pouco a cada ponto: rajada em volta da média da arena, direção girando devagar */
function newGust(g: Game) {
  const w = g.wind
  if (w.base <= 0) { w.level = 0; return }
  w.dir += (Math.random() - 0.5) * 0.7
  w.level = w.base * (0.55 + Math.random() * 0.65)
  g.emit({ type: 'wind', level: w.level, dir: w.dir })
}

/** aceleração do vento atual no módulo de previsão (geom) */
export function applyWind(g: Game) {
  WIND.ax = Math.cos(g.wind.dir) * g.wind.level * WIND_K
  WIND.az = Math.sin(g.wind.dir) * g.wind.level * WIND_K
}

export function startServe(g: Game) {
  // troca de lado anunciada no ponto anterior: as duplas viram a quadra agora
  if (g.switchPending) { g.flip = !g.flip; g.switchPending = false }
  if (g.setOver) { g.setOver = false; g.setNo++; g.score = [0, 0]; g.winScore = g.rules.sets[g.setNo].to }
  g.highlight = false
  g.lastBike = false
  sides.flip = g.flip
  newGust(g)
  applyWind(g)
  g.phase = 'ready'
  g.phaseT = 0
  g.touches = [0, 0]
  g.lastTouch = -1
  g.lastPlayer = -1
  g.rallyHits = 0
  g.crossed = false
  g.lastAttack = 'none'
  g.recv = [-1, -1]
  g.touchSerial++
  g.pointWinner = null
  const b = g.ball
  b.hold = null
  b.vx = b.vy = b.vz = 0
  b.power = 0
  b.spin = { x: 0, y: 0, z: 0 }
  for (const p of g.players) {
    p.y = 0; p.vx = 0; p.vy = 0; p.vz = 0; p.onGround = true
    p.attackT = -1; p.attackCd = 0; p.attackBuf = 0; p.hitCd = 0; p.hitT = 0; p.serveT = -1
    p.jumpT = -1; p.defT = 0; p.assist = 0; p.defPress = -9; p.attackDelay = 0; p.intent = 'none'
    p.blockMode = 'none'; p.blockHigh = false; p.charge = 0; p.charging = false; p.call = 'none'; p.bike = false; p.downT = 0; p.dive.t = -1; p.short = false
    p.ai.planSerial = -1; p.ai.mine = false; p.ai.block = false; p.ai.blockSerial = -1
    p.anim.landT = 0; p.anim.action = 'none'; p.anim.actW = 0
    p.anim.falling = false; p.anim.fall = -1; p.anim.def.t = -1; p.anim.split = 0
  }
  if (g.mode === 'altinha') { syncControl(g); startAltinha(g); return }
  if (g.hooks.start?.(g)) { placeOut(g); syncControl(g); g.emit({ type: 'hud' }); return }
  if (isFute(g)) {
    const srv = capOf(g, g.server, g.nextSlot[g.server])
    g.serverId = srv.id
    const K = COURT.halfW / 8, big = g.rules.side > 2
    for (const p of g.players) {
      const dir = teamDir(p.team)
      p.face = dir
      if (big) { const s = formation(g, p); p.x = s.x; p.z = s.z }
      else if (p.team === g.server) {
        // sacador no fundo, parceiro mais à frente no lado oposto
        const side = p.slot === 0 ? 1 : -1
        if (p.id === srv.id) { p.x = -dir * 5.4; p.z = side * 1.2 }
        else { p.x = -dir * 2.6; p.z = -(srv.slot === 0 ? 1 : -1) * 2.2 }
      } else {
        // recepção: os dois no fundo, dividindo a largura
        p.x = -dir * 5.0 * K
        p.z = (p.slot === 0 ? 1 : -1) * 2.2
      }
    }
    setupServe(g, srv)
    g.readyDur = SERVE.setup
    placeOut(g)
  }
  syncControl(g)
  g.emit({ type: 'ready' })
  g.emit({ type: 'hud' })
}

/* ------------------------------------------------------------------ */
/* Saque no montinho de areia                                          */

const randn = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.75

function setupServe(g: Game, srv: Player) {
  const s = g.serve
  const dir = teamDir(srv.team)
  const side = srv.slot % 2 === 0 ? 1 : -1
  s.stage = 'setup'
  s.kind = 'forte'
  s.t = 0
  s.power = 0
  s.pdir = 1
  s.moundX = -dir * (COURT.halfW + SERVE.back)
  s.moundZ = side * 1.2
  s.aimZ = -side * 1.2 // diagonal por padrão
  // corrida: de trás e de leve pelo lado; a bola fica do lado da perna de chute (perna 0)
  s.startX = s.moundX - dir * SERVE.runDist
  s.startZ = s.moundZ + dir * 0.9
  s.cpuAt = SERVE.cpuAim[0] + Math.random() * (SERVE.cpuAim[1] - SERVE.cpuAim[0])
  s.cpuPower = clamp(0.66 + randn() * SERVE_SIGMA[g.diff], 0, 1)
  srv.x = s.startX
  srv.z = s.startZ
  placeBallOnMound(g)
}

function placeBallOnMound(g: Game) {
  const b = g.ball, s = g.serve
  b.x = s.moundX
  b.z = s.moundZ
  b.y = SERVE.mound + BALL_R * 0.92
  b.vx = b.vy = b.vz = 0
  b.spin.x = b.spin.y = b.spin.z = 0
}

/** ponto onde o sacador planta o pé de apoio no chute */
const kickSpot = (s: ServeState, dir: number) => ({ x: s.moundX - dir * 0.55, z: s.moundZ + dir * 0.22 })

/**
 * Máquina do saque (futevôlei, fase 'ready'):
 * setup → aim (mira com o direcional) → charge (barra de força vai e volta)
 * → runup (corre até a bola) → chute → fase 'play'.
 * Humano: aperta e segura TOCAR para a barra de força, solta para chutar. CPU: os mesmos passos, na mesma velocidade.
 */
function updateServe(g: Game, dt: number) {
  const s = g.serve
  const p = g.players[g.serverId]
  const dir = teamDir(p.team)
  const inp = p.input
  const press = inp.attack
  inp.attack = false
  s.t += dt
  if (s.stage !== 'done') placeBallOnMound(g)
  const lim = COURT.halfD - 0.4
  const human = !p.cpu

  if (s.stage === 'setup' || s.stage === 'aim' || s.stage === 'charge') {
    p.vx = p.vz = 0
    p.x = s.startX
    p.z = s.startZ
  }
  if (s.stage === 'setup') {
    if (s.t >= SERVE.setup) {
      s.stage = 'aim'; s.t = 0
      if (!human) s.cpuZ = clamp(gapZ(g, p.team, 1.0) * 0.9, -lim, lim)
    }
    return
  }
  if (s.stage === 'aim' || s.stage === 'charge') {
    if (human) {
      s.aimZ = clamp(s.aimZ + inp.mz * 4.5 * dt, -lim, lim)
      if (s.stage === 'aim' && press) { s.stage = 'charge'; s.t = 0; s.power = 0; s.pdir = 1 }
      else if (s.stage === 'charge') {
        s.power += s.pdir * SERVE.meter * dt
        if (s.power >= 1) { s.power = 1; s.pdir = -1 }
        if (s.power <= 0) { s.power = 0; s.pdir = 1 }
        // segurar carrega e soltar chuta (um 2º aperto também chuta)
        if (press || (!inp.hold && s.t > 0.12)) { s.stage = 'runup'; s.t = 0 }
      }
    } else if (s.stage === 'aim') {
      // CPU saca como um jogador: leva a mira até a faixa escolhida, carrega a força e corre
      const d = s.cpuZ - s.aimZ
      s.aimZ += Math.sign(d) * Math.min(Math.abs(d), 4.5 * dt)
      if (s.t >= s.cpuAt && Math.abs(d) < 0.05) { s.stage = 'charge'; s.t = 0; s.power = 0 }
    } else {
      s.power = Math.min(s.cpuPower, s.power + SERVE.meter * dt)
      if (s.power >= s.cpuPower) { s.stage = 'runup'; s.t = 0 }
    }
    return
  }
  if (s.stage === 'runup') {
    // corrida com passos acelerando até plantar o pé ao lado da bola
    const u = clamp(s.t / SERVE.runup, 0, 1)
    const e = u * u * (3 - 2 * u) * 0.6 + u * 0.4
    const k = kickSpot(s, dir)
    const nx = s.startX + (k.x - s.startX) * e
    const nz = s.startZ + (k.z - s.startZ) * e
    p.vx = (nx - p.x) / dt
    p.vz = (nz - p.z) / dt
    p.x = nx
    p.z = nz
    p.serveT = s.t
    if (s.t >= SERVE.runup) kickServe(g, p)
  }
}

function kickServe(g: Game, p: Player) {
  const s = g.serve
  const b = g.ball
  const dir = teamDir(p.team)
  const pw = s.power
  // erro do chute (a força escolhida já define o risco de rede / fora)
  // humano escolhe o tipo: forte (padrão) · viagem (rasante, rápido e arriscado) · fraco (preciso)
  const kind = p.cpu ? 'forte' : s.kind
  const spread = p.cpu ? 0.25 : kind === 'viagem' ? 0.5 : kind === 'fraco' ? 0.12 : 0.35
  const depth = serveDepth(pw) * (kind === 'fraco' ? 0.8 : 1) + (Math.random() - 0.5) * 2 * spread
  const tz = s.aimZ + (Math.random() - 0.5) * 2 * spread
  const vy0 = kind === 'viagem' ? 3.5 + pw * 3 : kind === 'fraco' ? serveVy(pw) + 0.5 : serveVy(pw)
  // saque: o humano lê o vento e mira (sem compensação); a CPU compensa quase tudo
  const sol = kind === 'viagem'
    ? clearNet(b, g.gravity, dir * depth, tz, vy0, BALL_HIT_R, COURT.netH + 0.35)
    : solveShot(b, g.gravity, dir * depth, tz, vy0, BALL_HIT_R, p.cpu ? 0.9 : 0)
  b.vx = sol.vx
  b.vy = sol.vy
  b.vz = sol.vz
  b.power = 0
  if (kind === 'viagem') {
    // rasante e forte: chega como bola de ataque (a CPU pode não reagir = ace) e às vezes
    // raspa a fita (risco maior com mais força)
    b.power = 0.9
    g.highlight = true
    for (const q of g.players) if (q.team !== p.team) q.ai.canDefend = Math.random() < VIAGEM.recv[g.diff]
    if (Math.random() < VIAGEM.netRisk[0] + (VIAGEM.netRisk[1] - VIAGEM.netRisk[0]) * pw) b.vy -= 1.1
  }
  b.spin.x = -dir * 9 // peito do pé: bola sai girando para frente
  b.spin.y = (Math.random() - 0.5) * 3

  g.touches[p.team] = 1
  g.touches[1 - p.team] = 0
  g.lastTouch = p.team
  g.lastPlayer = p.id
  g.lastTouchT = g.time
  g.rallyHits = 1
  g.crossed = false
  g.lastAttack = 'none'
  g.touchSerial++
  p.hitKind = 'foot'
  p.hitCd = HIT_CD // (sem hitT: a animação do chute é a do saque, não a da chapa)
  p.vx *= 0.35
  p.vz *= 0.35
  s.stage = 'done'
  g.phase = 'play'
  g.phaseT = 0
  g.emit({ type: 'serve', x: s.moundX, z: s.moundZ, power: pw, player: p.id })
  g.emit({ type: 'hit', x: b.x, y: b.y, z: b.z, power: 0, player: p.id })
  g.emit({ type: 'play' })
  g.emit({ type: 'hud' })
}

/* ------------------------------------------------------------------ */
/* Controle: quem é dirigido pelo humano e quem é da CPU               */

function syncControl(g: Game) {
  for (const p of g.players) p.cpu = p.pad < 0
}

/** jogadores fora do jogo ficam parados na beira da quadra, de frente para ela */
export function placeOut(g: Game) {
  for (const p of g.players) {
    if (!p.out) continue
    const dir = teamDir(p.team)
    p.x = -dir * (COURT.halfW + 2.2)
    p.z = (p.slot === 0 ? 1 : -1) * (COURT.halfD + 1.4)
    p.vx = p.vz = 0
  }
}

/**
 * Quem de cada time deve jogar a próxima bola: o jogador que PODE tocar
 * (regras de toque) mais perto do ponto onde a bola chega na altura de contato.
 */
function updateReceivers(g: Game) {
  const b = g.ball
  for (const t of [0, 1] as const) {
    if (g.phase !== 'play') { g.recv[t] = -1; continue }
    const dir = teamDir(t)
    const land = predict(b, g.gravity, 1.1) ?? predict(b, g.gravity, BALL_R)
    if (!land || land.x * dir > 0.3) { g.recv[t] = -1; continue }
    const cands = teamPlayers(g, t).filter((q) => !q.out && canTouch(g, q))
    const keep = g.recvSerial[t] === g.touchSerial ? g.recv[t] : -1
    let best = -1, bestD = Infinity
    for (const q of cands) {
      // quem está no chão ainda vai se levantar: a bola é do outro, se ele também puder
      const d = Math.hypot(q.x - land.x, q.z - land.z) - (q.id === keep ? 1.2 : 0) + (q.downT > 0 || (q.dive.t >= 0 && q.id !== keep) || q.hitCd > land.t ? 3 : 0)
      if (d < bestD) { bestD = d; best = q.id }
    }
    g.recv[t] = best
    g.recvSerial[t] = g.touchSerial
  }
}

/**
 * Controle fixo: o humano dirige sempre o mesmo jogador e o parceiro é sempre da CPU
 * (sem troca automática). Mantido como função para o modo antigo, se for preciso.
 */
const AUTO_SWITCH = false
function updateActive(g: Game) {
  if (!isFute(g) || !AUTO_SWITCH) { syncControl(g); return }
  for (const t of [0, 1] as const) {
    const cur = g.active[t]
    if (cur < 0) continue
    let next = cur
    if (g.phase === 'ready') next = t === g.server ? g.serverId : cur
    else if (g.phase === 'play') {
      if (g.recv[t] >= 0) next = g.recv[t]
      else if (g.lastTouch === t && g.lastPlayer === cur) next = partnerOf(g, g.players[cur])!.id
    }
    if (next !== cur) {
      g.active[t] = next
      g.emit({ type: 'switch', team: t, player: next })
    }
  }
  syncControl(g)
}

/**
 * Ataque do adversário vindo para o lado do time: onde e quando a bola chega na
 * altura de defesa (≈ peito). null se não há ataque vindo.
 */
export function incomingAttack(g: Game, team: number) {
  const b = g.ball
  if (g.phase !== 'play' || g.lastAttack === 'none' || b.power < 0.3 || g.lastTouch !== 1 - team) return null
  const dir = teamDir(team)
  if (b.vx * dir > 0) return null
  const pr = predict(b, g.gravity, 1.0) ?? predict(b, g.gravity, BALL_R)
  if (!pr || pr.x * dir > 0.3) return null
  return pr
}

/** a bola mandada pelo time vai cair do outro lado da rede */
function sentOver(g: Game, team: number) {
  const pr = predict(g.ball, g.gravity, BALL_R)
  return !!pr && pr.x * teamDir(team) > 0.3
}

/**
 * Entrega a entrada dos controles humanos ao jogador ativo de cada time.
 * Defesa assistida: com um ataque adversário vindo, o jogador corre sozinho para a bola
 * (o direcional só ajusta) e Espaço/F no tempo certo viram a defesa com mergulho.
 */
/**
 * Onde o humano pode bloquear: com a bola levantada do lado de lá, perto da rede, o círculo
 * azul aparece na frente de onde sai o ataque. null = sem bloqueio possível agora.
 */
export function blockSpot(g: Game, p: Player) {
  if (!isFute(g) || g.phase !== 'play' || p.out) return null
  const opp = (1 - p.team) as 0 | 1
  if (g.lastTouch !== opp || g.touches[opp] < 1 || g.lastAttack !== 'none' || g.rallyHits < 2) return null
  const pr = predict(g.ball, g.gravity, 2.6)
  const dir = teamDir(p.team)
  if (!pr || Math.abs(pr.x) > 3 || pr.x * dir < 0) return null
  return { x: -dir * (NET_GAP.body + 0.05), z: clamp(pr.z, -COURT.halfD + 0.5, COURT.halfD - 0.5) }
}

function feedPads(g: Game, dt: number) {
  for (const p of g.players) {
    if (p.cpu || p.pad < 0 || p.out) { p.assist = 0; continue }
    const pi = p.pad
    const pad = g.pads[pi]
    // K/A = TOCAR · J/X = COLOCAR · I/Y = DEVOLVER: bordas consumidas aqui
    const touch = pad.attack, place = pad.pass, ret = pad.send
    const any = touch || place || ret
    const choice: HumanChoice = touch ? 'touch' : place ? 'place' : ret ? 'send' : 'none'
    // CURTO: aperta uma vez para armar, de novo para desarmar; fica valendo até o próximo ataque dele
    if (pad.short) {
      p.short = !p.short
      if (p.ai.plan === 'send') p.ai.planSerial = -1 // a bola mandada vira largada (ou volta a ser funda)
    }
    pad.attack = pad.pass = pad.send = pad.short = false
    const held = pad.hold || pad.jump
    p.aimX = pad.mx
    p.aimZ = pad.mz
    let mx = pad.mx, mz = pad.mz, jump = false, attack = false
    p.speedMul = 1
    p.assist = 0
    p.input.hold = held

    // força: enche enquanto o botão está seguro e congela ao soltar
    if (any) { p.charge = 0; p.charging = true }
    if (p.charging) {
      if (held) p.charge = Math.min(1, p.charge + dt / CHARGE.time)
      else p.charging = false
    }

    // saque: o botão escolhe o tipo (K forte · J viagem · I fraco); segurar carrega, soltar chuta
    if (g.phase === 'ready') {
      if (any && g.serverId === p.id && g.serve.stage === 'aim') g.serve.kind = touch ? 'forte' : place ? 'viagem' : 'fraco'
      p.input.mx = mx; p.input.mz = mz; p.input.jump = false
      if (any) p.input.attack = true
      p.intent = 'none'
      continue
    }

    // segurar e soltar: hora em que o botão foi solto (toque rápido entre dois passos = agora)
    if (any) p.releaseAt = -1
    if (held) p.releaseAt = -1
    else if (p.holdOn || (any && p.releaseAt < 0)) p.releaseAt = g.time
    const released = p.holdOn && !held
    p.holdOn = held

    const fute = isFute(g)
    // caído na areia depois da bicicleta: não se mexe nem joga
    if (p.downT > 0) {
      p.input.mx = p.input.mz = 0; p.input.jump = p.input.attack = false
      p.intent = 'none'; p.blockMode = 'none'
      continue
    }
    // no meio do mergulho: a escolha feita continua valendo para o toque, mas ele não corre nem pula
    if (p.dive.t >= 0) {
      p.input.mx = p.input.mz = 0; p.input.jump = p.input.attack = false
      p.blockMode = 'none'
      // apertou enquanto levanta: a escolha para a próxima bola já fica valendo
      if (any && g.phase === 'play' && canTouch(g, p)) { p.intent = choice; p.intentSerial = g.touchSerial; p.intentAt = g.time }
      else if (p.intentSerial !== g.touchSerial) p.intent = 'none'
      continue
    }
    const inc = fute ? incomingAttack(g, p.team) : null
    const mine = g.phase === 'play' && g.recv[p.team] === p.id && canTouch(g, p)
    const mate = partnerOf(g, p)
    const rc = g.rules.side > 2 ? g.players[g.recv[p.team]] : mate
    const mateBall = fute && g.phase === 'play' && !!rc && rc.id !== p.id && g.recv[p.team] === rc.id && canTouch(g, rc)
    const spot = blockSpot(g, p)
    const nearNet = Math.abs(p.x) < BLOCK.netDist
    if (inc && mine && !nearNet) {
      // DEFESA assistida: corre sozinho para a bola atacada; o aperto no anel verde
      // (ou pouco antes, pelo buffer) vira a defesa com mergulho
      const dx = inc.x - p.x, dz = inc.z - p.z, d = Math.hypot(dx, dz)
      const k = d > 0.15 ? Math.min(1, d * 2.5) / d : 0
      mx = dx * k + mx * 0.35
      mz = dz * k + mz * 0.35
      const ult = g.diff === 'ultimate', diveMax = ult ? ULTIMATE.dive : DEFENSE.diveMax
      p.speedMul = ult ? ULTIMATE.assist : DEFENSE.assistSpeed
      const ready = inc.t < (ult ? ULTIMATE.window : DEFENSE.window)
      p.assist = ready ? 2 : 1
      if (any && !ready) p.defPress = g.time
      const buffered = g.time - p.defPress <= BUFFER.defense
      if ((any || buffered) && ready && p.defT <= 0) { p.defT = DEFENSE.dur; p.defPress = -9 }
      if (p.defT > 0) {
        const tt = Math.max(inc.t, 0.08)
        let vx = dx / tt, vz = dz / tt
        const v = Math.hypot(vx, vz)
        if (v > diveMax) { vx *= diveMax / v; vz *= diveMax / v }
        p.vx = vx
        p.vz = vz
        mx = mz = 0
      }
      p.intent = 'none'
    } else if (spot && (p.blockMode !== 'none' || ((touch || place) && !mine))) {
      // BLOQUEIO: segurando K (rápido, Shark) ou J (alto, salto) corre até o círculo azul;
      // soltar salta — a hora certa é quando o rival bate na bola
      // (antes do Shark só existia o bloqueio com o salto)
      if (p.blockMode === 'none') p.blockMode = touch && g.rules.shark ? 'quick' : 'high'
      const dx = spot.x - p.x, dz = spot.z - p.z, d = Math.hypot(dx, dz)
      if (d > 0.1) { const k = Math.min(1, d * 3) / d; mx = dx * k; mz = dz * k }
      p.assist = 1
      if (released || !held) {
        if (p.blockMode === 'quick') attack = true
        else if (p.onGround) { jump = true; p.blockHigh = true }
        p.blockMode = 'none'
      }
      p.intent = 'none'
    } else {
      if (!spot) p.blockMode = 'none'
      if (any && mateBall) {
        // PEDIR A BOLA ao parceiro CPU (levantada perto / mais atrás / mandar direto, ou
        // o golpe do ataque dele) — a mira escolhe o lado
        p.call = choice
        p.callSerial = g.touchSerial
        p.callAimZ = pad.mz
      } else if (any && fute && g.phase === 'play' && (mine || (g.lastTouch === p.team && canTouch(g, p)))) {
        // escolha para a bola que está vindo (vale só para ela)
        if (p.intent !== choice || p.intentSerial !== g.touchSerial) p.intentAt = g.time
        p.intent = choice
        p.intentSerial = g.touchSerial
      }
      if (p.intentSerial !== g.touchSerial) p.intent = 'none'
      if (p.intent !== 'none' && mine) {
        // o atleta corre e executa o fundamento na hora certa
        assistHuman(g, p, p.intent)
        mx = p.input.mx; mz = p.input.mz
        jump = p.input.jump; attack = p.input.attack
        // bicicleta: Shark com força máxima e a bola a uns dois metros da rede
        if (attack && p.ai.plan === 'smash' && !p.short && p.charge >= CHARGE.bike && Math.abs(g.ball.x) < 3) p.bike = true
        // ALVO: golpe para o outro lado → o direcional move o ponto onde a bola vai cair
        // (mais força, alvo mais lento: dá para mirar menos)
        if (p.ai.plan !== 'set') steerAim(g, p, dt)
        p.assist = 1
      } else if (fute && g.phase === 'play' && g.lastTouch === p.team && Math.hypot(mx, mz) < 0.1 &&
        g.recv[p.team] < 0 && sentOver(g, p.team)) {
        // depois do ataque/envio do time: volta sozinho para a posição de defesa
        const side = mate ? (p.z >= mate.z ? 1 : -1) : 0
        const hs = g.rules.side > 2 ? formation(g, p) : { x: -teamDir(p.team) * 4.6 * (COURT.halfW / 8), z: side * 2.2 }
        const hx = hs.x - p.x, hz = hs.z - p.z
        const hd = Math.hypot(hx, hz)
        if (hd > 0.2) { const k = Math.min(1, hd * 1.5) / hd; mx = hx * k; mz = hz * k }
      }
    }
    // ponto encerrado (comemoração, replay, fim de jogo): o jogador não se mexe
    if (g.phase === 'point' || g.phase === 'over') {
      mx = mz = 0
      jump = attack = false
      p.intent = 'none'
      p.blockMode = 'none'
    }
    p.input.mx = mx
    p.input.mz = mz
    p.input.jump = jump
    p.input.attack = attack
  }
  g.padJump = g.pads.map((q) => q.jump)
}

/* ------------------------------------------------------------------ */

/** vento (era da altinha, removida): fica sempre parado; mantido para os efeitos visuais */
export const currentWind = (g: Game) => g.wind.level

/**
 * a bola estará no ponto do chicote do Shark se o salto sair daqui a `d` s?
 * (mesma conta da CPU, com tolerância maior e a posição do jogador projetada)
 */
function sharkFits(g: Game, p: Player, d: number) {
  const f = ballAt(g.ball, g.gravity, SHARK_STRIKE_T + d)
  const fx = (f.x - (p.x + p.vx * d)) * p.face
  const fz = f.z - (p.z + p.vz * d)
  return fx > -0.3 && fx < 1.5 && Math.abs(fz) < 0.9 && f.y > SHARK_Y - 0.55 && f.y < SHARK_Y + 0.3
}

/**
 * Buffer do Shark do humano: quanto esperar para o chicote encontrar a bola. Só vale para
 * a bola do próprio time (levantada do parceiro); sem encaixe no prazo sai na hora.
 */
function sharkLead(g: Game, p: Player) {
  if (!isFute(g) || g.phase !== 'play' || g.lastTouch !== p.team || sharkFits(g, p, 0)) return 0
  for (let d = 1 / 60; d <= BUFFER.shark; d += 1 / 60) if (sharkFits(g, p, d)) return d
  return 0
}

/** faixa de profundidade do alvo (m depois da rede) e ponto inicial, por golpe */
function aimRange(p: Player): [number, number, number] {
  const a = p.ai, e = COURT.halfW - 8
  if (p.short && (a.plan === 'smash' || a.plan === 'header')) return SHORT.depth
  if (a.plan === 'smash') return [2, 7 + e, 5 + e * 0.6]
  if (a.plan === 'header') return [1.5, 7 + e, 5 + e * 0.6]
  if (a.shot === 'soft') return [0.7, 3.2, 1.2]
  return [1.6, 7.2 + e, 4.5 + e * 0.6]
}

/** move o alvo do golpe com o direcional (cursor na quadra adversária) */
function steerAim(g: Game, p: Player, dt: number) {
  const dir = teamDir(p.team)
  const [d0, d1, dd] = aimRange(p)
  const key = p.ai.plan + p.ai.shot + (p.short ? 'curto' : '')
  if (p.tgtSerial !== g.touchSerial || p.tgtKey !== key) {
    // começa no ponto padrão do golpe, já puxado para onde o direcional aponta
    p.tgtSerial = g.touchSerial
    p.tgtKey = key
    p.tgtX = dir * clamp(dd + p.aimX * dir * (p.short ? 0.6 : 1.5), d0, d1)
    p.tgtZ = clamp(p.aimZ * 2.5, -COURT.halfD + 0.3, COURT.halfD - 0.3)
  }
  moveAim(p, p.aimX, p.aimZ, dt)
}

/** anda com o alvo dentro da faixa do golpe (o convidado do online usa a mesma conta para prever o dele) */
export function moveAim(p: Player, mx: number, mz: number, dt: number) {
  const dir = teamDir(p.team), [d0, d1] = aimRange(p)
  const sp = CHARGE.aimSpeed * (1 - CHARGE.aimLoss * p.charge)
  p.tgtX = dir * clamp((p.tgtX + mx * sp * dt) * dir, d0, d1)
  p.tgtZ = clamp(p.tgtZ + mz * sp * dt, -COURT.halfD + 0.3, COURT.halfD - 0.3)
}

/** qualidade do segurar e soltar no contato (pela hora em que LEVANTAR/MANDAR foi solto) */
function releaseGrade(g: Game, p: Player): ReleaseGrade {
  if (p.holdOn) return 'held'
  if (p.releaseAt < 0) return 'normal'
  const dt = g.time - p.releaseAt
  return dt <= RELEASE.perfect ? 'perfect' : dt <= RELEASE.good ? 'good' : 'normal'
}

const spot = { x: 0, z: 0, t: 0 }
/**
 * Onde a rasteira encontra a bola: o ponto do voo dela, baixo o bastante para o pé, a que ele chega com menos esforço.
 * Mirar onde ela cai fazia o jogador virar as costas para um ataque que vinha de frente; atrás dele, só se não houver outro.
 */
function saveSpot(g: Game, p: Player) {
  const b = g.ball, fx = Math.sin(p.anim.ang), fz = Math.cos(p.anim.ang)
  let best = 1e9
  for (let t = DIVE.win[0]; t <= DIVE.win[1]; t += 0.02) {
    const f = ballAt(b, g.gravity, t)
    if (f.y < DIVE.y[0]) break
    if (f.y > DIVE.y[1] || f.x * teamDir(p.team) > -0.2) continue
    const dx = f.x - p.x, dz = f.z - p.z, D = Math.hypot(dx, dz)
    const cost = Math.max(0, D - DIVE.off.lado) / t + Math.abs(f.y - DIVE.h) * 1.5 + (dx * fx + dz * fz < -0.15 ? 3 : 0)
    if (cost < best) { best = cost; spot.x = f.x; spot.z = f.z; spot.t = t }
  }
  return best < 1e9 ? spot : null
}

/** a bola ainda vai passar pelo corpo dele, numa altura de peito, cabeça ou pé (e não por cima) */
function crossing(g: Game, p: Player) {
  let best = 9, y = 9
  for (let t = 0; t <= 0.45; t += 0.02) {
    const f = ballAt(g.ball, g.gravity, t), u = Math.min(t, 0.15), d = Math.hypot(f.x - p.x - p.vx * u, f.z - p.z - p.vz * u)
    if (d < best) { best = d; y = f.y }
  }
  return best < 0.6 && y > 0.25 && y < 1.85 * SIZE
}

/** a bola vai cair (ou já desceu) atrás dele: passou do ponto e não dá mais para pegar de peito nem de cabeça */
function behindAt(g: Game, p: Player) {
  const b = g.ball, y = 1.3 * SIZE, c = b.y > y || b.vy > 0 ? predict(b, g.gravity, y) : null, t = c?.t ?? 0, u = Math.min(t, 0.2)
  if (t > 0.05) return false // ainda dá tempo de acertar o passo
  const x = (c?.x ?? b.x) - p.x - p.vx * u, z = (c?.z ?? b.z) - p.z - p.vz * u
  return x * Math.sin(p.anim.ang) + z * Math.cos(p.anim.ang) < -0.22
}

/**
 * Bola quase no chão e longe demais para chegar correndo: ele se joga. O jeito da queda vem de onde a bola está em
 * relação ao corpo, e é ele que diz quanto tempo ele fica no chão (DIVE.up).
 */
function tryDive(g: Game, p: Player) {
  if (!isFute(g) || g.phase !== 'play' || !p.onGround || p.dive.t >= 0 || p.downT > 0 || p.attackT >= 0 || p.anim.fall >= 0 || p.hitT > 0 || p.hitCd > DIVE.win[1]) return
  if (!canTouch(g, p) || g.ball.hold) return
  const b = g.ball, fast = b.power > 0.3 && g.lastTouch !== p.team
  // reagiu = leu o ataque (CPU) ou apertou (humano). Quem não reagiu se joga também, atrasado: ninguém olha a bola cair do lado
  const mine = g.recv[p.team] === p.id, read = mine && (p.cpu ? p.ai.mine && !(fast && !p.ai.canDefend) : humanArmed(g, p))
  const f = saveSpot(g, p)
  if (!f) return
  if (!read) { lastTry(g, p, f, fast, mine); return }
  const dx = f.x - p.x, dz = f.z - p.z, D = Math.hypot(dx, dz)
  if ((b.x - p.x) * dx + (b.z - p.z) * dz < 0 && crossing(g, p)) return // ela vem até ele: defende em pé, não foge dela
  // o que ele ainda anda até lá, na velocidade e no rumo em que já está
  const run = (x: number, z: number, t: number) => {
    const l = Math.hypot(x, z)
    return l - clamp((p.vx * x + p.vz * z) / (l || 1), 0, RUN_V) * t - 0.5 * RUN_ACC * 0.12 * t * t
  }
  const c = p.ai.planSerial === g.touchSerial && !fast ? predict(b, g.gravity, STYLE_Y[p.ai.style]) : null
  const late = c && c.t > 0 ? run(p.ai.targetX - p.x, p.ai.targetZ - p.z, c.t) > DIVE.late : false
  const past = f.t < 0.3 && behindAt(g, p)
  if (!late && !past && run(dx, dz, f.t) <= (fast ? DIVE.reach - 0.2 : DIVE.reach)) return
  slideTo(g, p, f, late || past, past, false)
}

/** tentativa de quem não reagiu a tempo, ou do parceiro que está mais perto que o dono da bola */
function lastTry(g: Game, p: Player, f: { x: number; z: number; t: number }, fast: boolean, mine: boolean) {
  const b = g.ball, D = Math.hypot(f.x - p.x, f.z - p.z)
  if (f.t > DIVE.try.win || D > DIVE.try.far || D < 0.45 || !inCourt(f.x, f.z, 0.3)) return
  if (b.vy > 0 || (p.cpu && !fast && mine && !p.ai.mine)) return // bola subindo, ou que ele deixou sair
  if (!mine) {
    const r = g.players[g.recv[p.team]]
    if (r && (r.dive.t >= 0 || Math.hypot(f.x - r.x, f.z - r.z) < D + 0.6 || (!fast && (r.cpu || humanArmed(g, r))))) return
  }
  if (fast && crossing(g, p)) return // vem no corpo: bate nele
  slideTo(g, p, f, true, true, fast ? p.cpu || Math.random() < DIVE.try.miss : !p.cpu && Math.random() < DIVE.try.slow)
}

/** sai para a rasteira até o ponto f; miss = chega depois da bola */
function slideTo(g: Game, p: Player, f: { x: number; z: number; t: number }, near: boolean, past: boolean, miss: boolean) {
  const dx = f.x - p.x, dz = f.z - p.z, D = Math.hypot(dx, dz) || 0.01
  const rel = angDiff(Math.atan2(dx, dz), p.anim.ang), a = Math.abs(rel)
  // na frente (ou com tempo de virar) desliza de frente; do lado ou já atrás dele, gira e varre com a perna do lado da bola
  const kind: DiveKind = a < 0.9 || (a < 1.9 && f.t > DIVE.turn) ? 'carrinho' : 'lado'
  if (!past && D < DIVE.close) return // pertinho ele resolve com um passo
  const need = (D - DIVE.off[kind] - (miss ? DIVE.try.short : 0)) / f.t
  if (need < (near ? DIVE.near : DIVE.min) || (!miss && need > DIVE.v + DIVE.far / f.t)) return // pertinho a passada resolve
  const v = Math.min(need, DIVE.v), q = p.dive
  q.t = 0; q.kind = kind; q.dir = Math.atan2(dx, dz); q.tc = f.t; q.up = DIVE.up[kind]; q.lead = rel > 0 ? 0 : 1; q.miss = miss
  if (miss) q.tc += DIVE.try.late
  p.vx = (dx / D) * v; p.vz = (dz / D) * v
  p.defT = 0
  g.emit({ type: 'jump', x: p.x, z: p.z })
}

/** no ar para atacar: leva o corpo aonde o pé (ou a testa) encontra a bola no instante do golpe */
function guideStrike(g: Game, p: Player) {
  if (!isFute(g) || g.phase !== 'play' || p.onGround || g.lastTouch !== p.team || g.lastPlayer === p.id) return
  const shark = p.attackT >= 0
  if (!shark && (p.jumpT < 0 || p.ai.plan !== 'header')) return
  const S = shark ? STRIKE.shark : STRIKE.header, age = shark ? p.attackT : p.jumpT, T = S.t - age
  if (T < 0.02) return
  const f = ballAt(g.ball, g.gravity, T), side = p.anim.kick === 0 ? S.side : -S.side
  const vx = (f.x - p.face * S.front * SIZE - p.x) / T, vz = (f.z + side * p.face * SIZE - p.z) / T
  const k = Math.min(1, S.v / Math.max(0.01, Math.hypot(vx, vz)))
  p.vx = vx * k; p.vz = vz * k
  if (age <= FIXED_DT * 1.5) p.vy = clamp((f.y - S.up * SIZE - p.y) / T + 0.5 * PLAYER_G * T, S.vy[0], S.vy[1])
}

function updatePlayer(g: Game, p: Player, dt: number) {
  const inp = p.input
  const fute = isFute(g)
  const frozen = g.phase === 'over'

  p.attackBuf -= dt
  p.attackCd -= dt
  p.hitCd -= dt
  p.hitT -= dt
  if (p.serveT >= 0 && g.phase !== 'ready') {
    p.serveT += dt
    if (p.serveT > SERVE.runup + 0.6) p.serveT = -1
  }
  // sacador preso à máquina do saque até o chute
  if (fute && g.phase === 'ready' && p.id === g.serverId) {
    inp.attack = false
    p.face = teamDir(p.team) as 1 | -1
    return
  }
  p.attackDelay -= dt
  if (p.downT > 0) { p.downT -= dt; p.vx *= 0.85; p.vz *= 0.85 }
  if (inp.attack) {
    // humano: um Shark apertado cedo espera a bola chegar ao ponto do chicote (buffer)
    const lead = p.cpu ? 0 : sharkLead(g, p)
    p.attackDelay = lead
    p.attackBuf = 0.16 + lead
    inp.attack = false
  }
  if (p.attackT >= 0) {
    p.attackT += dt
    if (p.attackT > ATTACK_DUR) { p.attackT = -1; p.bike = false }
  }

  if (p.defT > 0) p.defT -= dt
  if (p.jumpT >= 0) p.jumpT += dt

  tryDive(g, p)
  const q = p.dive
  if (q.t >= 0) {
    // voa até a bola, bate na areia e escorrega até parar
    const was = q.t
    q.t += dt
    if (q.t >= q.tc) { const k = Math.exp(-DIVE.slip * dt); p.vx *= k; p.vz *= k }
    if (was < q.tc && q.t >= q.tc) g.emit({ type: 'land', x: p.x, y: 0, z: p.z, kind: 'player', power: q.kind === 'carrinho' ? 0.5 : 0.9 })
    if (q.t >= q.tc + q.up) q.t = -1
    inp.jump = false; p.attackBuf = 0
  }
  // movimento no plano da quadra (vetor 2D com aceleração limitada)
  const maxV = RUN_V * p.speedMul
  // caído do Shark: um instante no chão antes de sair
  const down = p.anim.fall >= 0 && p.anim.fall < FALL.still
  if (down) { inp.jump = false; p.attackBuf = 0 }
  let mx = frozen || down ? 0 : inp.mx, mz = frozen || down ? 0 : inp.mz
  const m = Math.hypot(mx, mz)
  if (m > 1) { mx /= m; mz /= m }
  // no mergulho da defesa a velocidade vem do guia (feedPads), sem frear pelo direcional
  const acc = (p.defT > 0 ? 0 : p.onGround ? RUN_ACC : RUN_ACC * 0.65) * (m < 0.1 ? 1.25 : 1)
  let dvx = mx * maxV - p.vx, dvz = mz * maxV - p.vz
  const dl = Math.hypot(dvx, dvz), step = acc * dt
  if (dl > step) { dvx *= step / dl; dvz *= step / dl }
  if (q.t < 0) { p.vx += dvx; p.vz += dvz }

  // pulo
  if (!frozen && inp.jump && p.onGround) {
    p.vy = JUMP_V
    p.onGround = false
    p.jumpT = 0
    g.emit({ type: 'jump', x: p.x, z: p.z })
  }

  // ataque (Shark Attack)
  if (!frozen && p.attackBuf > 0 && p.attackCd <= 0 && p.attackT < 0 && (p.attackDelay <= 0 || sharkFits(g, p, 0))) {
    p.attackDelay = 0
    p.attackT = 0
    p.attackCd = ATTACK_CD
    p.attackBuf = 0
    if (p.onGround) { p.vy = SHARK_JUMP_V; p.onGround = false }
    p.jumpT = -1
    g.emit({ type: 'attack', player: p.id })
  }

  guideStrike(g, p)

  // chegando na rede: freia com a distância (no chão e no ar), sem parar de uma vez
  if (fute) {
    const d = teamDir(p.team), room = Math.max(0, -NET_GAP.body - p.x * d) * NET_GAP.brake
    if (p.vx * d > room) p.vx = d * room
  }
  p.x += p.vx * dt
  p.z += p.vz * dt
  p.vy -= PLAYER_G * dt
  p.y += p.vy * dt
  if (p.y <= 0) {
    if (!p.onGround && p.vy < -2.5) g.emit({ type: 'land', x: p.x, y: 0, z: p.z, kind: 'player', power: Math.min(1, -p.vy / 6) })
    if (!p.onGround && p.anim.falling) { p.anim.falling = false; p.anim.fall = 0 }
    else if (!p.onGround && p.vy < -2) p.anim.landT = 0.26 // amortece a queda flexionando os joelhos
    p.y = 0
    p.vy = 0
    p.onGround = true
    p.jumpT = -1
    p.blockHigh = false
  }

  // limites: cada time no seu lado da rede; um pouco de espaço fora das linhas
  let minX: number, maxX: number
  const backX = COURT.halfW + RUN_OUT.back
  if (fute) {
    minX = teamDir(p.team) > 0 ? -backX : NET_GAP.body
    maxX = teamDir(p.team) > 0 ? -NET_GAP.body : backX
  } else { minX = -10; maxX = 10 }
  if (p.x < minX) { p.x = minX; p.vx = Math.max(0, p.vx) }
  if (p.x > maxX) { p.x = maxX; p.vx = Math.min(0, p.vx) }
  const maxZ = COURT.halfD + RUN_OUT.side
  if (p.z < -maxZ) { p.z = -maxZ; p.vz = Math.max(0, p.vz) }
  if (p.z > maxZ) { p.z = maxZ; p.vz = Math.min(0, p.vz) }

  if (fute) p.face = teamDir(p.team) as 1 | -1
}

/** parceiros não se atravessam */
function separateMates(g: Game) {
  const ps = g.players
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], b = ps[j]
      if (a.team !== b.team) continue
      const dx = b.x - a.x, dz = b.z - a.z
      const d = Math.hypot(dx, dz)
      if (d >= MATE_GAP || d < 1e-5) continue
      const push = (MATE_GAP - d) / 2
      a.x -= (dx / d) * push; a.z -= (dz / d) * push
      b.x += (dx / d) * push; b.z += (dz / d) * push
      // o empurrão não joga ninguém para cima da rede
      if (isFute(g)) for (const q of [a, b]) { const s = teamDir(q.team); if (q.x * s > -NET_GAP.body) q.x = -s * NET_GAP.body }
    }
  }
}

function segClosest(px: number, py: number, pz: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  const abx = bx - ax, aby = by - ay, abz = bz - az
  const L = abx * abx + aby * aby + abz * abz
  const t = L < 1e-9 ? 0 : clamp(((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / L, 0, 1)
  const cx = ax + abx * t, cy = ay + aby * t, cz = az + abz * t
  return { cx, cy, cz, t, d: Math.hypot(px - cx, py - cy, pz - cz) }
}

interface Contact { a: P3; b: P3; u: number; skin: number; cx: number; cy: number; cz: number; d: number; r: number; kind: HitKind; smash: boolean }
const best: Contact = { a: { x: 0, y: 0, z: 0 }, b: { x: 0, y: 0, z: 0 }, u: 0, skin: 0, cx: 0, cy: 0, cz: 0, d: 0, r: 0, kind: 'body', smash: false }
let bestPen = 0

type P3 = { x: number; y: number; z: number }
/** testa um segmento (cápsula) de raio r contra a bola e guarda o de maior penetração relativa */
let probeScale = 1
function probe(b: Ball, a: P3, c: P3, r: number, kind: HitKind, smash: boolean, skin = 0.06) {
  r *= probeScale
  const s = segClosest(b.x, b.y, b.z, a.x, a.y, a.z, c.x, c.y, c.z)
  const pen = r + BALL_HIT_R - s.d
  if (pen < 0) return
  const rel = pen / (r + BALL_HIT_R)
  if (rel <= bestPen) return
  bestPen = rel
  best.a = a; best.b = c; best.u = s.t; best.skin = skin
  best.cx = s.cx; best.cy = s.cy; best.cz = s.cz; best.d = s.d; best.r = r; best.kind = kind; best.smash = smash
}

/**
 * Hitbox dinâmica: a bola colide com as posições mundiais dos ossos do rig
 * (pé/peito do pé na chapa e no Shark, tórax no peito, testa na cabeçada).
 */
/**
 * No futevôlei o humano só toca na bola se escolheu uma ação para ela:
 * Q levantar / E mandar (para esta bola), Espaço (no ar: cabeçada), F (Shark) ou a
 * defesa no tempo certo. Sem apertar nada a bola passa pelo corpo.
 */
export function humanArmed(g: Game, p: Player) {
  return p.attackT >= 0 || p.jumpT >= 0 || p.defT > 0 || p.dive.t >= 0 ||
    (p.intentSerial === g.touchSerial && p.intent !== 'none')
}

function playerCollide(g: Game, p: Player) {
  if (p.hitCd > 0) return
  const b = g.ball
  const fute = isFute(g)
  if (p.out) return
  // toque que a regra proíbe (dois seguidos, 4º toque, saque do próprio time antes da rede): o atleta não
  // encosta e a bola segue até a areia. O ponto sai com a bola no chão, nunca apitado no ar
  if (fute && !canTouch(g, p)) return
  if (fute && !p.cpu && p.pad >= 0 && !humanArmed(g, p)) return
  if (fute) {
    // no bloqueio (Shark colado na rede) o pé passa um pouco por cima da rede
    const lim = (p.attackT >= 0 || p.blockHigh) && Math.abs(p.x) < BLOCK.netDist ? BLOCK.reach : 0.15
    if (b.x * teamDir(p.team) > lim) return
  }
  // descarte barato: bola longe do jogador
  if (Math.hypot(b.x - p.x, b.z - p.z) > 2.6 || b.y - p.y > 3.6) return
  // a bola que acabou de sair do próprio jogador ainda passa pelo corpo dele (a chapa a
  // joga para cima rente ao tronco): não conta como toque enquanto ela sobe do toque.
  // Se ela cair de volta nele, aí sim é "dois toques seguidos".
  if (g.lastPlayer === p.id && (fute ? g.lastTouch === p.team : true) && (b.vy > 0 || g.time - g.lastTouchT < 0.45)) return
  const a = p.anim
  const c = a.c
  const k = a.kick
  bestPen = 0
  probeScale = 1
  if (p.dive.t >= 0) {
    // mergulho: só a parte que ele estica até a bola, e só até bater na areia
    const q = p.dive
    if (q.miss || q.t > q.tc + 0.12) return
    probe(b, c.instep[k], c.toe[k], 0.36, 'foot', false); probe(b, c.knee[k], c.toe[k], 0.26, 'foot', false)
    if (bestPen > 0 && ripe(g, p, q.tc + 0.12 - q.t)) hitBall(g, p, best)
    return
  }

  // Shark Attack: pé de ataque varrendo do quadro anterior ao atual + canela
  if (p.attackT >= ATTACK_WIN[0] && p.attackT <= ATTACK_WIN[1]) {
    const wall = Math.abs(p.x) < BLOCK.netDist && g.lastTouch !== p.team ? BLOCK.foot : 0
    probe(b, c.prevToe, c.toe[k], SHARK_R.toe + wall, 'foot', true)
    probe(b, c.knee[k], c.toe[k], SHARK_R.shin, 'foot', true)
    if (bestPen > 0) { if (ripe(g, p, ATTACK_WIN[1] - p.attackT - FIXED_DT)) hitBall(g, p, best); return }
  }
  // cabeçada de ataque no ar: quem toca é a testa (o peito, mais largo, pegava a bola antes e ela saía mansa)
  if (fute && p.jumpT >= 0 && p.attackT < 0 && !p.onGround && p.ai.plan === 'header' && g.lastTouch === p.team) {
    probe(b, c.head, c.head, 0.42, 'head', false, 0.1)
    if (bestPen > 0 && ripe(g, p, STRIKE.header.t + 0.02 - p.jumpT)) hitBall(g, p, best) // no instante do golpe, sem deixar a bola escorregar para o peito
    return
  }
  // bola atrás do corpo: ninguém toca de costas nem de nuca. Ela passa e ele salva na rasteira (tryDive)
  if (fute && p.onGround && p.attackT < 0 && (b.x - c.pelvis.x) * Math.sin(a.ang) + (b.z - c.pelvis.z) * Math.cos(a.ang) < -0.2) return
  // tesoura subindo (antes do chicote): a perna de ataque ainda não golpeia
  const legsOn = p.attackT < 0 || p.attackT > ATTACK_WIN[1]

  // o movimento preparado define quais ossos estão "oferecidos" à bola:
  // na chapa/peito a cabeça recua (sai da hitbox), na cabeçada tudo vale
  const w = a.actW
  // bola de cortada chegando a toda velocidade: só uma defesa "limpa" pega (tempo de reação)
  // defesa no tempo certo: hitbox maior (o mergulho leva o corpo até a bola)
  // (o saque viagem conta como bola rápida mesmo depois de o arrasto frear um pouco)
  const fastBall = b.power > 0.3 && g.lastTouch !== p.team && (Math.hypot(b.vx, b.vz) > 7 || g.rallyHits === 1)
  let scale = 1
  if (p.defT > 0) scale = DEFENSE.scale
  else if (fastBall) {
    if (p.cpu && !p.ai.canDefend) return // CPU não reagiu a tempo a este ataque
    scale = p.cpu ? (g.rallyHits === 1 ? 0.85 : g.diff === 'ultimate' && !teamHuman(g, p.team) ? ULTIMATE.reach : 0.5) : DEFENSE.humanFast
    // a passada leva o pé até a bola: o raio diminui para a defesa não ficar mais fácil que antes
    if (a.action === 'chapa' && g.rallyHits > 1) scale *= DEFENSE.lunge
  }
  const chapa = a.action === 'chapa' ? w : 0
  const peito = a.action === 'peito' ? w : 0
  const headOn = chapa + peito < 0.5
  probeScale = scale
  // pés / chapa (face interna do pé de ataque)
  if (legsOn) {
    probe(b, c.instep[k], c.toe[k], 0.3 + 0.16 * chapa, 'foot', false)
    probe(b, c.knee[k], c.toe[k], 0.24 + 0.06 * chapa, 'foot', false)
    probe(b, c.toe[1 - k], c.knee[1 - k], 0.22, 'foot', false)
    for (let i = 0; i < 2; i++) probe(b, c.hip[i], c.knee[i], 0.26, 'foot', false, 0.09)
  }
  // tórax (peito) e tronco
  probe(b, c.chest, c.chest, 0.44 + 0.08 * peito - 0.26 * chapa, 'body', false, 0.02)
  probe(b, c.pelvis, c.neck, 0.34 - 0.16 * chapa, 'body', false, 0.14)
  // cabeça
  if (headOn) probe(b, c.head, c.head, 0.4, 'head', false, 0.1)
  if (bestPen > 0 && ripe(g, p, p.jumpT >= 0 && p.ai.plan === 'header' ? HEADER.win[1] - p.jumpT - FIXED_DT : 0.22)) hitBall(g, p, best)
}

/**
 * A bola está ao alcance (`best`): já é hora do toque? Enquanto ela ainda se aproxima do osso, segue no próprio
 * voo; o toque sai quando encosta, quando passa do ponto mais perto, ou no fim do prazo do golpe (`left` s).
 */
function ripe(g: Game, p: Player, left: number) {
  const n = p.near, b = g.ball, gap = best.d - BALL_R - best.skin
  if (n.serial !== g.touchSerial) { n.serial = g.touchSerial; n.gap = 9; n.t = 0 }
  const coming = gap < n.gap - 0.002
  n.gap = Math.min(n.gap, gap)
  n.t += FIXED_DT
  return gap <= 0.02 || !coming || left <= 0 || n.t >= 0.22 || b.y + b.vy * 0.025 < BALL_R
}

/**
 * Resolve a velocidade para a bola cair em (tx, tz) quando descer até a altura yT,
 * saindo com velocidade vertical vy (compensa o arrasto horizontal).
 */
function solveShot(b: Ball, G: number, tx: number, tz: number, vy: number, yT: number, comp = 0.75) {
  let disc = vy * vy + 2 * G * (b.y - yT)
  if (disc < 0) { vy = Math.sqrt(2 * G * (yT - b.y)) + 0.5; disc = vy * vy + 2 * G * (b.y - yT) }
  const T = (vy + Math.sqrt(disc)) / G
  const k = BALL_DRAG / (1 - Math.exp(-BALL_DRAG * T))
  // compensa parte do vento (comp): o resto desvia a bola, como na praia de verdade
  const ax = WIND.ax * comp, az = WIND.az * comp
  const sol = (d: number, a: number) => a / BALL_DRAG + (d - (a / BALL_DRAG) * T) * k
  return { vx: sol(tx - b.x, ax), vz: sol(tz - b.z, az), vy }
}

/** garante que a bola mandada para o outro lado passe por cima da fita */
function clearNet(b: Ball, G: number, tx: number, tz: number, vy: number, yT: number, minH = COURT.netH + BALL_HIT_R + 0.3) {
  let s = solveShot(b, G, tx, tz, vy, yT)
  for (let i = 0; i < 24; i++) {
    if (Math.abs(s.vx) < 0.5 || Math.sign(s.vx) !== Math.sign(-b.x || s.vx)) break
    const tc = Math.abs(b.x) / Math.abs(s.vx)
    const yc = b.y + s.vy * tc - 0.5 * G * tc * tc
    if (yc > minH) break
    vy += 0.3
    s = solveShot(b, G, tx, tz, vy, yT)
  }
  return s
}

function fault(g: Game, p: Player, reason: string) {
  g.emit({ type: 'fault', team: p.team, player: p.id, reason })
  awardPoint(g, (1 - p.team) as 0 | 1, reason)
}

/** lado do osso em que a bola apoia: no pé e na perna ela fica por cima, mesmo chegando baixa (senão sairia por dentro da perna) */
function restDir(c: Contact, nx: number, ny: number, nz: number): [number, number, number] {
  let l = Math.hypot(nx, ny, nz)
  if (l < 1e-3) return [0, 1, 0]
  nx /= l; ny /= l; nz /= l
  if (c.kind === 'foot' && !c.smash && ny < 0.8) { ny = 0.8; l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l }
  return [nx, ny, nz]
}

/**
 * Encosta a bola no osso que a tocou. A trajetória de saída (b.x…b.vz) já foi resolvida pelo toque;
 * aqui só entra o caminho até o corpo e de volta, com tempos tirados das próprias velocidades.
 */
function holdBall(g: Game, c: Contact, dry: boolean, f: { x: number; y: number; z: number; vx: number; vy: number; vz: number }) {
  const b = g.ball
  let nx = f.x - c.cx, ny = f.y - c.cy, nz = f.z - c.cz
  const nl = Math.hypot(nx, ny, nz)
  ;[nx, ny, nz] = restDir(c, nx, ny, nz)
  // no ataque e no bloqueio a bola não é puxada: o osso já foi até ela (no máximo encosta)
  const r = Math.max(BALL_R + c.skin, dry ? nl - 0.15 : 0)
  const way = Math.max(0, nl - r), back = Math.hypot(b.x - c.cx - nx * r, b.y - c.cy - ny * r, b.z - c.cz - nz * r)
  // aproximação medida na direção do osso: bola que passa de lado não demora mais para chegar
  const vin = Math.max(4, -(f.vx * nx + f.vy * ny + f.vz * nz)), vout = Math.max(4, Math.hypot(b.vx, b.vy, b.vz))
  b.hold = {
    t: 0, tin: clamp(way / Math.max(vin, dry ? 12 : 4), TOUCH.in[0], dry ? TOUCH.atkIn : TOUCH.in[1]), tout: dry ? clamp((2 * back) / vout, TOUCH.in[0], TOUCH.atkOut) : clamp((2 * back) / vout, TOUCH.out[0], TOUCH.out[1]),
    x0: f.x, y0: f.y, z0: f.z, ux: f.vx, uy: f.vy, uz: f.vz, x1: b.x, y1: b.y, z1: b.z,
    a: c.a, b: c.b, u: c.u, nx, ny, nz, r, stop: 0,
  }
  b.x = f.x; b.y = f.y; b.z = f.z
}

/** bola encostada: chega ao osso (que continua se mexendo), assenta e acelera até a saída combinada */
function stepHold(g: Game, h: BallHold, dt: number) {
  const b = g.ball
  const was = h.t
  h.t += dt
  if (h.t >= h.tin + h.tout) { b.hold = null; b.x = h.x1; b.y = h.y1; b.z = h.z1; return }
  if (was < h.tin && h.t >= h.tin && h.stop > 0) g.hitStop = h.stop
  const cx = h.a.x + (h.b.x - h.a.x) * h.u + h.nx * h.r, cy = h.a.y + (h.b.y - h.a.y) * h.u + h.ny * h.r, cz = h.a.z + (h.b.z - h.a.z) * h.u + h.nz * h.r
  // Hermite: entra com a velocidade de chegada, para no osso e sai com a velocidade do toque
  const inn = h.t < h.tin, T = inn ? h.tin : h.tout, s = inn ? h.t / T : (h.t - h.tin) / T
  const s2 = s * s, s3 = s2 * s, e = 3 * s2 - 2 * s3, m0 = (s3 - 2 * s2 + s) * T, m1 = (s3 - s2) * T
  if (inn) {
    b.x = h.x0 + (cx - h.x0) * e + h.ux * m0; b.y = h.y0 + (cy - h.y0) * e + h.uy * m0; b.z = h.z0 + (cz - h.z0) * e + h.uz * m0
  } else {
    b.x = cx + (h.x1 - cx) * e + b.vx * m1; b.y = cy + (h.y1 - cy) * e + b.vy * m1; b.z = cz + (h.z1 - cz) * e + b.vz * m1
  }
  b.y = Math.max(b.y, BALL_R)
}

function hitBall(g: Game, p: Player, c: Contact, spill = false) {
  const smash = c.smash
  const b = g.ball
  const fute = isFute(g)
  const dir = teamDir(p.team)
  const human = !p.cpu
  // força do humano (segurar e soltar): mais força, menos alcance de mira
  const pw = human ? p.charge : 0.6
  const aimK = human ? 1 - CHARGE.aimLoss * pw : 0
  const kx = human ? p.aimX * aimK : 0, kz = human ? p.aimZ * aimK : 0
  const mate = partnerOf(g, p)
  const bike = p.bike && smash, hitter = g.lastPlayer, wasBike = g.lastBike
  // por onde e com que velocidade a bola chega (ela ainda vai até o corpo antes de sair)
  const from = { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz }

  // expulsa a bola do osso de contato (na cortada ela sai rápida o bastante sozinha;
  // empurrá-la pelo raio largo do chicote a jogaria ~1 m para cima)
  let rise = 0
  if (!smash) {
    let nx = b.x - c.cx, ny = b.y - c.cy, nz = b.z - c.cz
    ;[nx, ny, nz] = restDir(c, nx, ny, nz)
    // sai rente à pele; `rise` devolve no impulso a altura do raio largo em que os toques foram calibrados
    const rr = BALL_R + c.skin + 0.02
    rise = Math.max(0, ny * (c.r + BALL_HIT_R + 0.02 - rr))
    b.x = c.cx + nx * rr
    b.y = c.cy + ny * rr
    b.z = c.cz + nz * rr
  }

  // escolha do humano para esta bola (Q levantar / E mandar), feita antes do contato
  const intent = human && p.intentSerial === g.touchSerial ? p.intent : 'none'
  p.intent = 'none'
  // alvo escolhido pelo humano para esta bola (cursor na quadra adversária)
  const tgt = human && intent !== 'none' && p.tgtSerial === g.touchSerial ? { x: p.tgtX, z: p.tgtZ } : null
  p.tgtSerial = -1
  // segurar e soltar: só conta quando o humano escolheu levantar/mandar esta bola
  const grade: ReleaseGrade = intent !== 'none' ? releaseGrade(g, p) : 'normal'
  // antecedência do aperto (janela medida no jogo de referência): em cima da hora o toque
  // espirra; bem cedo o atleta chega antes e toca mais limpo
  const lead = intent !== 'none' ? g.time - p.intentAt : 1
  const saving = p.dive.t >= 0
  const errK = RELEASE.err[grade] * (saving ? DIVE.err : lead < WINDOW.lateLead ? 2.5 : lead > WINDOW.earlyLead ? 0.75 : 1)
  p.releaseAt = -1
  // BLOQUEIO: Shark colado na rede (rápido) ou salto alto com o corpo, contra um ataque
  const atkComing = g.lastTouch === 1 - p.team && (g.lastAttack !== 'none' || b.power > 0.3)
  const block = !spill && fute && atkComing && Math.abs(p.x) < BLOCK.netDist && (smash || (p.blockHigh && !p.onGround))
  const defending = !spill && fute && !smash && !block && b.power > 0.3 && g.lastTouch !== p.team
  const perfect = defending && p.defT > 0
  // ATAQUE DE CABEÇA: cabeçada no ar, perto da rede, com o pulo no tempo certo
  // (bola chegando na cabeça perto do ápice do pulo)
  const headerAtk = !spill && fute && !smash && !defending && c.kind === 'head' && !p.onGround &&
    p.jumpT >= HEADER.win[0] && p.jumpT <= HEADER.win[1] && Math.abs(p.x) < HEADER.netDist && b.y > 2.3 &&
    p.ai.plan === 'header'

  // ataque curto: passa por cima de quem subiu para bloquear e morre atrás dele
  const short = human && p.short && (smash || headerAtk) && !block
  const upNet = short ? g.players.filter((q) => q.team !== p.team && !q.out && Math.abs(q.x) < BLOCK.netDist + 0.4 && (!q.onGround || q.attackT >= 0 || q.blockMode !== 'none' || q.ai.block)) : []

  // Ultimate: o rival lê o bloqueio na hora do golpe e ataca por cima dele, no fundo da quadra
  const ult = g.diff === 'ultimate' && p.cpu && !teamHuman(g, p.team)
  let over = false
  if (ult && (smash || headerAtk) && !block) {
    const up = g.players.filter((q) => q.team !== p.team && !q.out && Math.abs(q.x) < BLOCK.netDist + 0.4 && (!q.onGround || q.attackT >= 0 || q.blockMode !== 'none'))
    over = up.length > 0 && Math.random() < ULTIMATE.over
    if (over) for (const q of up) q.hitCd = 0.6 // a bola passa acima de quem subiu
  }

  // ------------------------------------------------ regras de toque
  if (fute) {
    if (g.server === p.team && g.rallyHits > 0 && !g.crossed) {
      fault(g, p, 'O saque tem que passar direto!')
      return
    }
    if (g.lastTouch === p.team) {
      if (g.lastPlayer === p.id) {
        fault(g, p, 'Dois toques seguidos do mesmo jogador!')
        return
      }
      g.touches[p.team]++
    } else { g.touches[p.team] = 1; g.touches[1 - p.team] = 0 }
    g.lastTouch = p.team
    g.lastPlayer = p.id
    g.rallyHits++
  }
  g.spill = spill && g.lastAttack !== 'none' ? { team: (1 - p.team) as 0 | 1, player: hitter, attack: g.lastAttack, serial: g.touchSerial + 1, bike: wasBike } : null
  g.lastTouchT = g.time
  g.touchSerial++
  g.lastBike = bike && !block
  g.lastAttack = block ? 'bloqueio' : smash ? 'shark' : headerAtk ? 'cabeca' : 'none'
  if (block) {
    // o bloqueio não conta como toque: na recuperação a dupla ainda tem os 3 toques e
    // o primeiro pode ser de qualquer um, inclusive de quem bloqueou. A bola continua
    // "da dupla que bloqueou" (lastTouch) para a regra de bola fora.
    g.touches[p.team] = 0
    g.lastPlayer = -1
  }

  if (fute && g.touches[p.team] > 3) {
    fault(g, p, `${g.touches[p.team]}º toque! Só valem 3 por lado`)
    return
  }

  const up = (v: number) => (v > 0 ? Math.sqrt(v * v + 2 * g.gravity * rise) : v)
  const n = fute ? g.touches[p.team] : 0
  let vx: number, vy: number, vz: number
  const G = g.gravity

  if (spill) {
    // SEM REAÇÃO: a bola bate no corpo e espirra; perde força e sai para o lado em que pegou
    const nx = (b.x - c.cx) / (c.d || 1), ny = (b.y - c.cy) / (c.d || 1), nz = (b.z - c.cz) / (c.d || 1)
    const into = Math.min(0, from.vx * nx + from.vy * ny + from.vz * nz) * -1.35
    vx = (from.vx + nx * into) * 0.55 + (Math.random() - 0.5) * 1.5
    vz = (from.vz + nz * into) * 0.55 + (Math.random() - 0.5) * 1.5
    vy = clamp((from.vy + ny * into) * 0.4 + Math.random() * 1.8 - 0.6, -4, 2.6) // quase sempre morre; às vezes o parceiro salva
  } else if (defending) {
    // DEFESA: amortece a pancada e levanta a bola no próprio campo para o parceiro.
    // No tempo certo (perfect) a levantada sai limpa na zona do parceiro; senão a
    // qualidade depende de onde a bola pegou no osso (na borda espirra)
    // (com o pé esticado na passada o toque sai mais controlado que de raspão no corpo)
    const q = perfect ? 1 : clamp(1 - c.d / (c.r + BALL_HIT_R), c.kind === 'foot' ? DEFENSE.lungeQ : 0, 1)
    const spill = (1 - q) * 3.2
    const a = Math.random() * Math.PI * 2
    const tx = -dir * (perfect ? 2.4 : 2.8) + Math.cos(a) * spill
    const tz = (mate ? mate.z * (perfect ? 0.7 : 0.5) : p.z * 0.6) + Math.sin(a) * spill + kz * 1.2
    const s = solveShot(b, G, tx, tz, up(6.1 + 1.8 * q + (perfect ? 0.5 : Math.random() * 0.7)), 1.3)
    vx = s.vx; vy = s.vy; vz = s.vz
    if (perfect) p.defT = 0
    // passada até a bola; correndo muito ou com ela rente à areia, vai ao chão
    const df = p.anim.def, fx = Math.sin(p.anim.ang), fz = Math.cos(p.anim.ang), ox = b.x - p.x, oz = b.z - p.z
    if (c.kind === 'foot' && p.dive.t < 0) {
      df.t = 0
      df.kind = Math.hypot(p.vx, p.vz) > 5 || b.y < 0.55 ? 'carrinho' : 'passada'
      df.dir = Math.atan2(ox * fz - oz * fx, ox * fx + oz * fz)
      df.h = b.y
    }
    if (perfect || q > 0.6) g.emit({ type: 'defense', player: p.id, perfect })
  } else if (block && Math.random() < BLOCK.soft) {
    // BLOQUEIO AMORTECIDO (1 em cada 4): a bola espirra
    // para cima no próprio campo. O bloqueio não conta como toque: a dupla tem os 3 toques
    // e o primeiro pode ser até de quem bloqueou
    const tx = -dir * (1.6 + Math.random() * 1.8)
    const tz = clamp(b.z + (Math.random() - 0.5) * 2.4, -COURT.halfD + 0.6, COURT.halfD - 0.6)
    const s = solveShot(b, G, tx, tz, 5.2 + Math.random() * 1.4, BALL_R)
    vx = s.vx; vy = s.vy; vz = s.vz
    g.emit({ type: 'blockSoft', player: p.id })
  } else if (block) {
    // rebote do bloqueio: para baixo, perto da rede, no campo de quem atacou
    vx = dir * BLOCK.speed
    const tx = dir * clamp(1.6 + Math.random() * 2.2 + kx * dir * 0.8, 0.8, 4.5)
    const tz = clamp(b.z + (Math.random() - 0.5) * 2.5 + kz * 1.5, -COURT.halfD + 0.3, COURT.halfD - 0.3)
    const T = Math.max(0.1, (tx - b.x) / vx)
    vy = clamp((BALL_R - b.y + 0.5 * G * T * T) / T, -10, 3)
    vz = clamp((tz - b.z) / T, -8, 8)
  } else if ((smash || headerAtk) && fute) {
    // SHARK ATTACK (pé) ou ATAQUE DE CABEÇA: diagonal rápida para baixo mirando um ponto
    // do campo adversário; o direcional escolhe profundidade (frente/trás) e faixa (lados).
    // A cabeçada sai mais lenta que o Shark e é mais fácil de defender.
    // humano: a força acelera o golpe; bicicleta (força máxima perto da rede) sai mais rápida
    // Ultimate: o rival ataca mais forte e mais certeiro no buraco da quadra
    vx = dir * (ult ? ULTIMATE.speed : 0) + dir * (bike ? CHARGE.bikeSpeed : smash ? (human ? 14.5 + 4.5 * pw : 15.5) : (human ? HEADER.speed - (p.ai.shot === 'strong' ? 0 : 2) + 3.5 * pw : HEADER.speed))
    const spread = p.cpu ? (smash ? 3 : 2.4) : (smash ? 1.4 : 1.0) * (0.6 + 0.6 * pw)
    const depth = short ? clamp((tgt ? tgt.x * dir : SHORT.depth[2]) + (Math.random() - 0.5) * SHORT.spread, upNet.length ? SHORT.over : SHORT.depth[0], SHORT.depth[1]) : clamp((tgt ? tgt.x * dir : (over ? 6.2 : smash ? 5 : 5.2) + (COURT.halfW - 8) * 0.7 + kx * dir * 1.8) + (Math.random() - 0.5) * spread, 1.8, COURT.halfW - 0.9)
    const tzWant = p.cpu ? p.ai.planLandZ : tgt ? tgt.z : kz * 3.4
    const tz = clamp(tzWant + (Math.random() - 0.5) * (ult ? ULTIMATE.spreadZ : p.cpu ? 1.6 : 0.8 * (0.6 + 0.6 * pw)), -COURT.halfD + 0.3, COURT.halfD - 0.3)
    const T = Math.max(0.12, (dir * depth - b.x) / vx)
    vy = clamp((BALL_HIT_R - b.y + 0.5 * G * T * T) / T, -14, smash ? 2 : 4)
    vz = clamp((tz - b.z) / T, -9, 9)
    const dxn = Math.abs(b.x)
    {
      // humano com alvo: a bola cai onde ele marcou. Sai na maior velocidade que ainda passa
      // a rede e chega no alvo (alvo no fundo = pancada; alvo curto = bola mais colocada)
      const top = Math.abs(vx)
      for (let sp = top; sp >= (short ? SHORT.min : 5); sp -= short ? 0.25 : 0.5) {
        const TT = Math.max(0.12, (dir * depth - b.x) / (dir * sp))
        const vyy = (BALL_HIT_R - b.y + 0.5 * G * TT * TT) / TT
        const tc = dxn / sp
        const yc = b.y + vyy * tc - 0.5 * G * tc * tc
        vx = dir * sp; vy = vyy; vz = clamp((tz - b.z) / TT, -9, 9)
        // curto desce íngreme: confere também a saída da rede, senão a bola raspa na fita na descida
        const t2 = tc + 0.25 / sp, out = short ? b.y + vyy * t2 - 0.5 * G * t2 * t2 : yc
        if (Math.min(yc, out) > COURT.netH + BALL_R + 0.1 && vyy < 5) break
      }
      if (upNet.length) {
        // com bloqueio na frente: por cima do pé e da cabeça de quem subiu, caindo atrás dele. Quem saltou está
        // batido: só volta a jogar depois que a bola passou; quem pode salvar é o companheiro do fundo
        const q = clearNet(b, G, dir * depth, tz, 2, BALL_HIT_R, COURT.netH + SHORT.lob)
        vx = q.vx; vy = q.vy; vz = q.vz
        const T2 = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * G * (b.y - BALL_R)))) / G
        for (const u of upNet) u.hitCd = T2 + 0.15
      }
    }
  } else {
    // manda para o outro lado se for o 3º toque, se não houver parceiro, se o humano
    // apertou MANDAR (E: de primeira / de segunda) ou se a CPU planejou mandar.
    // Sem escolha (ou com LEVANTAR, Q) o humano passa/levanta para o parceiro.
    // humano: o plano vem da escolha (TOCAR/COLOCAR/DEVOLVER) feita pela assistência
    // regra antiga: a recepção não pode voltar direto, vira passe para o parceiro
    const send = n >= 3 || !mate || (p.ai.plan !== 'set' && n >= g.rules.minTouches)
    // largada (DEVOLVER na bola de ataque): curta, por cima da rede; colocado: preciso
    const soft = send && p.ai.shot === 'soft' && (p.cpu || intent !== 'none')
    const placed = send && human && p.ai.shot === 'placed'
    const air = p.onGround ? 0 : 1
    if (send) {
      // por cima da rede: o direcional escolhe profundidade e faixa
      let tx: number, tz: number
      if (p.cpu) { tx = p.ai.planLand + p.ai.err * 1.3; tz = p.ai.planLandZ + p.ai.err }
      else {
        // largada: curtinha, logo atrás da rede (o direcional abre um pouco a profundidade)
        if (tgt) { tx = tgt.x; tz = tgt.z }
        else {
          tx = soft ? dir * clamp(1.1 + kx * dir * 0.6, 0.7, 2.2) : dir * clamp(4.3 + kx * dir * 2.2 + pw * 0.8, 1.6, 7.2)
          tz = clamp(kz * 3.4 + gapZ(g, p.team, 1.5) * 0.25, -COURT.halfD + 0.4, COURT.halfD - 0.4)
        }
        const e = 0.8 * errK * (placed ? 0.4 : 1) * (0.7 + 0.6 * pw)
        tx += (Math.random() - 0.5) * e; tz += (Math.random() - 0.5) * e
      }
      // força: bola mais baixa e rápida (mais risco de rede, mais difícil de defender)
      let vy0 = (soft ? 5 : human ? 8 - 1.6 * pw : 7.3) + (air ? 0.2 : 0)
      if (c.kind === 'body') vy0 += 0.3
      else if (c.kind === 'foot') vy0 -= 0.2
      // largada contra bloqueio: passa por cima do pé de quem subiu na rede e morre logo atrás
      const blockers = soft ? g.players.filter((q) => q.team !== p.team && !q.out && Math.abs(q.x) < BLOCK.netDist + 0.4 &&
        (q.attackT >= 0 || !q.onGround || q.blockMode !== 'none' || q.ai.block)) : []
      const blocked = blockers.length > 0
      if (blocked) {
        // quem subiu para bloquear está comprometido: não alcança a bola a tempo, e ela
        // morre atrás dele (antes de o defensor do fundo chegar)
        for (const q of blockers) q.hitCd = 0.75 + Math.random() * 0.5
        if (!p.cpu) tx = dir * clamp(tgt ? Math.abs(tgt.x) : 2.7 + kx * dir * 0.5, 2.2, 3.2)
        else tx = dir * (2.4 + Math.random() * 0.6)
      }
      const s = clearNet(b, G, tx, tz, up(vy0), BALL_HIT_R, soft ? COURT.netH + (blocked ? 1.25 : 0.75) : undefined)
      vx = s.vx; vy = s.vy; vz = s.vz
    } else {
      // passe (1º toque) ou levantada (2º toque) para o parceiro
      const m = mate!
      // o humano só levanta com COLOCAR (em qualquer toque, colada na rede); TOCAR é passe, mais baixo e longe da rede
      const set = human ? intent === 'place' : n === 2
      // recepção: passe alto para o meio (4–5 m da rede); levantada: colada na rede
      // medido no jogo de referência: levantada a ~2 m da rede, passe a ~4 m dela
      let tx = -dir * (set ? 2.1 : 4.3)
      let tz = clamp(m.z, -COURT.halfD + 0.6, COURT.halfD - 0.6) * (set ? 0.85 : 0.7)
      if (p.cpu) { tx = p.ai.planLand; tz = p.ai.planLandZ }
      else {
        // segurar para trás afasta o passe da rede; para os lados abre/fecha
        const back = Math.max(0, -kx * dir)
        tx -= dir * 1.4 * back
        tz += kz * 1.4
      }
      const err = p.cpu ? p.ai.err * (saving ? DIVE.err : 1) : (Math.random() - 0.5) * 0.6 * errK
      tx += err * 0.7; tz += err * 0.7
      tx = dir > 0 ? clamp(tx, -COURT.halfW + 0.5, -0.9) : clamp(tx, 0.9, COURT.halfW - 0.5)
      // nunca quase na vertical: a bola cairia de volta em quem tocou (dois toques seguidos).
      // Fica a pelo menos 2,2 m do ponto de contato, abrindo para o lado do parceiro
      {
        const ddx = tx - b.x, ddz = tz - b.z, dd = Math.hypot(ddx, ddz)
        if (dd < 2.2) {
          let ux = m.x - b.x, uz = m.z - b.z
          const ul = Math.hypot(ux, uz)
          if (dd > 0.3) { ux = ddx / dd; uz = ddz / dd } else if (ul > 0.1) { ux /= ul; uz /= ul } else { ux = -dir; uz = 0 }
          tx = b.x + ux * 2.2; tz = b.z + uz * 2.2
          tx = dir > 0 ? clamp(tx, -COURT.halfW + 0.5, -0.9) : clamp(tx, 0.9, COURT.halfW - 0.5)
          tz = clamp(tz, -COURT.halfD + 0.5, COURT.halfD - 0.5)
        }
      }
      // passe e levantada mais baixos: a jogada anda mais rápido
      // (levantada um pouco mais alta: o toque agora é rente ao corpo, mais baixo, e o atacante precisa do mesmo tempo para correr e saltar)
      let vy0 = set ? 9 : 6.6
      if (c.kind === 'body') vy0 += 0.25
      // segurou até o contato: levantada mais baixa e menos aproveitável
      if (grade === 'held') vy0 -= 0.5
      // força na levantada/passe: mais alta (tempo para o parceiro chegar)
      if (human) vy0 += (pw - 0.4) * 0.8
      if (saving) vy0 += 0.7 // tenta dar altura, para dar tempo de o parceiro chegar
      const s = solveShot(b, G, tx, tz, up(vy0), 1.4)
      vx = s.vx; vy = s.vy; vz = s.vz
    }
    const hs = Math.hypot(vx, vz)
    if (hs > 14) { vx *= 14 / hs; vz *= 14 / hs }
  }

  b.vx = vx
  b.vy = vy
  b.vz = vz
  const atkPower = block ? BLOCK.power : short ? SHORT.power : smash ? 1 : headerAtk ? HEADER.power : 0
  b.power = atkPower
  b.spin.y = (Math.random() < 0.5 ? -1 : 1) * (smash ? 14 : 4 + Math.random() * 4)
  b.spin.x = (Math.random() - 0.5) * (smash ? 12 : 5)

  if (short || (human && !smash && !block && vx * dir > 0 && p.ai.plan === 'send')) p.short = false // usado
  if (intent !== 'none') g.emit({ type: 'release', player: p.id, grade })

  // animação do jogador: o tipo vem do osso que tocou na bola
  p.hitKind = c.kind
  holdBall(g, c, smash || headerAtk || block || spill, from)
  p.hitT = TOUCH.hit
  p.hitCd = HIT_CD + b.hold!.tin + b.hold!.tout
  p.anim.touch = { tin: b.hold!.tin, tout: b.hold!.tout }
  if (smash || headerAtk) {
    b.hold!.stop = bike ? 0.1 : smash ? 0.07 : 0.045; g.shake = bike ? 0.7 : smash ? 0.5 : 0.3
    // bicicleta: cai de costas na areia e demora a levantar
    if (smash && !block && !bike) p.anim.falling = true
    if (bike) { p.downT = CHARGE.downT; p.bike = false; p.anim.landT = 0.26; g.highlight = true }
    // a CPU adversária consegue (ou não) reagir a este ataque (cabeçada é mais lenta)
    // (sem Shark, a cabeçada é o ataque da época: sem o bônus de defesa, senão o rali não acaba)
    // (o curto surpreende: sem o bônus da cabeçada, e com um deles na rede o do fundo lê menos ainda)
    const bonus = short ? (upNet.length ? -SHORT.fool : 0) : headerAtk && g.rules.shark ? 0.3 : 0
    // o parceiro CPU do humano defende melhor (é seu companheiro de time)
    for (const q of g.players) if (q.team !== p.team) {
      // (no Ultimate o parceiro do humano defende como no Difícil: só os rivais melhoram)
      const mate = teamHuman(g, q.team)
      q.ai.canDefend = Math.random() < (mate ? DEFEND_CHANCE[g.diff === 'ultimate' ? 'hard' : g.diff] + bonus + 0.25 : g.diff === 'ultimate' ? Math.min(ULTIMATE.defendMax, DEFEND_CHANCE.ultimate + bonus) : DEFEND_CHANCE[g.diff] + bonus)
    }
  }

  g.emit({ type: 'hit', x: b.x, y: b.y, z: b.z, power: atkPower, player: p.id })
  if (saving && !defending) g.emit({ type: 'defense', player: p.id, perfect: false })
  if (block) { g.emit({ type: 'block', player: p.id }); g.highlight = true }
  g.hooks.hit?.(g, p)

  g.emit({ type: 'hud' })
}

function netCollide(g: Game) {
  const b = g.ball
  if (Math.abs(b.z) > COURT.netHalfD + BALL_R) return
  const cy = clamp(b.y, 0, COURT.netH)
  const rr = BALL_R + 0.05
  let nx = b.x, ny = b.y - cy
  const d = Math.hypot(nx, ny)
  if (d >= rr) return
  if (d < 1e-4) { nx = b.vx >= 0 ? -1 : 1; ny = 0 }
  else { nx /= d; ny /= d }
  // bola exatamente em cima da fita: empurra para um lado
  if (Math.abs(nx) < 0.12 && ny > 0.9) { nx = (Math.random() < 0.5 ? -1 : 1) * 0.12; const l = Math.hypot(nx, ny); nx /= l; ny /= l }
  b.x = 0 + nx * rr
  b.y = cy + ny * rr
  const vn = b.vx * nx + b.vy * ny
  if (vn < 0) {
    const e = cy < COURT.netH - 0.001 ? 0.22 : 0.55
    b.vx -= (1 + e) * vn * nx
    b.vy -= (1 + e) * vn * ny
    b.vx *= 0.92
    b.vz *= 0.8
    b.power = 0
    if (-vn > 1.2) g.emit({ type: 'net', x: b.x, y: b.y, z: b.z })
  }
}

/** partes do corpo como se vê na tela: ossos e raio (m) — bem menores que a hitbox do toque */
const SOLID: [(c: Player['anim']['c']) => [P3, P3], number, HitKind][] = [
  [(c) => [c.pelvis, c.neck], 0.13, 'body'], [(c) => [c.head, c.head], 0.12, 'head'],
  [(c) => [c.hip[0], c.knee[0]], 0.08, 'foot'], [(c) => [c.hip[1], c.knee[1]], 0.08, 'foot'],
  [(c) => [c.knee[0], c.instep[0]], 0.055, 'foot'], [(c) => [c.knee[1], c.instep[1]], 0.055, 'foot'],
  [(c) => [c.instep[0], c.toe[0]], 0.05, 'foot'], [(c) => [c.instep[1], c.toe[1]], 0.05, 'foot'],
]
const solid: Contact = { ...best }

/**
 * O corpo é sólido: a bola nunca passa por dentro de ninguém. Quem não reagiu ao ataque (ou não apertou
 * nada) leva a bolada e ela espirra, valendo como toque; saindo do próprio toque ela só desvia do corpo;
 * depois do ponto, quica nele sem contar nada.
 */
function bodySolid(g: Game) {
  const b = g.ball, fute = isFute(g)
  for (let turn = 0; turn < 2; turn++) for (const p of g.players) { // duas voltas: sair da coxa pode levar ao tronco
    if (p.out || (p.dive.t >= 0 && p.dive.miss && g.phase === 'play') || Math.hypot(b.x - p.x, b.z - p.z) > 1.8 || b.y - p.y > 2.6) continue
    if (fute && g.phase === 'play' && g.rallyHits === 1 && !g.crossed && p.team === g.server) continue // abaixou para o saque passar
    const c = p.anim.c
    let pen = 0
    for (const [bone, skin, kind] of SOLID) {
      const [a, e] = bone(c), s = segClosest(b.x, b.y, b.z, a.x, a.y, a.z, e.x, e.y, e.z), in_ = skin + BALL_R - s.d
      if (in_ <= pen) continue
      pen = in_
      solid.a = a; solid.b = e; solid.u = s.t; solid.skin = skin; solid.cx = s.cx; solid.cy = s.cy; solid.cz = s.cz; solid.d = s.d; solid.kind = kind
    }
    if (pen <= 0) continue
    // o empurrão fica na superfície (e não no raio largo do toque)
    solid.r = solid.skin + BALL_R - BALL_HIT_R - 0.02
    const own = g.lastPlayer === p.id && g.lastTouch === p.team
    if (fute && g.phase === 'play' && !b.hold && !own && canTouch(g, p) && p.hitT <= 0 && p.attackT < 0) { hitBall(g, p, solid, p.near.serial !== g.touchSerial); return } // quem já ia tocar toca com a parte em que ela encostou
    const d = solid.d || 1, nx = solid.d ? (b.x - solid.cx) / d : 0, ny = solid.d ? (b.y - solid.cy) / d : 1, nz = solid.d ? (b.z - solid.cz) / d : 0
    b.x += nx * pen; b.y = Math.max(BALL_R, b.y + ny * pen); b.z += nz * pen
    const vn = b.vx * nx + b.vy * ny + b.vz * nz
    if (g.phase !== 'play' && !b.hold && vn < 0) { b.vx -= 1.4 * vn * nx; b.vy -= 1.4 * vn * ny; b.vz -= 1.4 * vn * nz }
  }
}

function stepBall(g: Game, dt: number) {
  const b = g.ball
  const fute = isFute(g)

  if (b.hold) { stepHold(g, b.hold, dt); bodySolid(g); return }
  b.vy -= g.gravity * dt
  b.vx += (WIND.ax - b.vx * BALL_DRAG) * dt
  b.vz += (WIND.az - b.vz * BALL_DRAG) * dt
  b.x += b.vx * dt
  b.y += b.vy * dt
  b.z += b.vz * dt

  if (fute && g.phase === 'play') {
    netCollide(g)
    // o saque cruzou a rede
    if (g.rallyHits > 0 && !g.crossed && b.x * teamDir(g.server) > 0.2) g.crossed = true
    // (regra antiga dos 2 toques: quem recebe não consegue mandar direto, a bola vira passe em hitBall. A defesa
    // que espirra por cima da rede não é falta)
  }
  if (g.phase === 'play' && g.mode !== 'altinha') {
    for (const p of g.players) {
      playerCollide(g, p)
      if (g.phase !== 'play') break
    }
  }

  bodySolid(g)

  // areia
  if (b.y <= BALL_R) {
    b.y = BALL_R
    if (g.phase === 'play' && b.vy < 0) {
      g.emit({ type: 'land', x: b.x, y: 0, z: b.z, kind: 'ball', power: clamp(-b.vy / 14, 0.2, 1) })
      if (g.mode === 'altinha') return // a queda é contada em stepAltBall
      onBallLand(g)
    }
    if (b.vy < -1.5) {
      b.vy = -b.vy * 0.28
      b.vx *= 0.7
      b.vz *= 0.7
    } else b.vy = 0
    const f = 1 - Math.min(1, 4 * dt)
    b.vx *= f
    b.vz *= f
    b.power = 0
  }
  // limite frouxo
  if (Math.abs(b.x) > 60) { b.x = Math.sign(b.x) * 60; b.vx = 0 }
  if (Math.abs(b.z) > 40) { b.z = Math.sign(b.z) * 40; b.vz = 0 }

  // (o saque viagem segura a força até o primeiro toque: a recepção é difícil)
  if (!(g.rallyHits === 1 && g.serve.kind === 'viagem')) b.power = Math.max(0, b.power - dt * (g.lastAttack === 'none' && Math.hypot(b.vx, b.vy, b.vz) < 6 ? 2.5 : 0.5)) // o ataque curto é lento, mas continua sendo ataque até alguém tocar
  b.spin.y *= Math.exp(-1.2 * dt)
  b.spin.x *= Math.exp(-1.2 * dt)
}

function onBallLand(g: Game) {
  const b = g.ball
  g.lastLand = { x: b.x, z: b.z }
  if (g.hooks.land?.(g)) return
  // lado onde a bola caiu (com as duplas trocadas, o time 0 fica à direita)
  const side: 0 | 1 = b.x * teamDir(0) < 0 ? 0 : 1
  if (g.rallyHits === 1 && !g.crossed && side === g.server) {
    awardPoint(g, (1 - g.server) as 0 | 1, 'Saque na rede!')
    return
  } else if (g.rallyHits === 1 && g.crossed && !inCourt(b.x, b.z)) {
    awardPoint(g, (1 - g.server) as 0 | 1, 'Saque fora!')
  } else if (inCourt(b.x, b.z)) {
    awardPoint(g, (1 - side) as 0 | 1, g.lastAttack === 'shark' ? 'Shark Attack no chão!' : g.lastAttack === 'cabeca' ? 'Cabeçada no chão!' : g.lastAttack === 'bloqueio' ? 'Bloqueio!' : 'Bola na areia!')
  } else {
    const loser = g.lastTouch >= 0 ? g.lastTouch : g.server
    awardPoint(g, (1 - loser) as 0 | 1, 'Bola fora!')
  }
  // caiu rente à fita: visor de zoom, com o ponto esperando para dar tempo de ver
  const gap = lineGap(b.x, b.z)
  if (!g.demo && gap < CLOSE_CALL.out && gap > -CLOSE_CALL.in) {
    g.pointDur = CLOSE_CALL.dur
    g.emit({ type: 'close', x: b.x, z: b.z })
  }
}

/**
 * Minigames: encerra a jogada sem ponto (fase 'point' por `dur` s e depois o próximo
 * início). Com `over`, termina a partida no fim da pausa.
 */
export function endRally(g: Game, dur = 1.2, over = false) {
  g.phase = 'point'
  g.phaseT = 0
  g.pointDur = dur
  g.pointWinner = null
  g.ball.power = 0
  g.recv = [-1, -1]
  if (over) g.matchWinner = 0
  g.emit({ type: 'hud' })
}

/**
 * Minigames: começa a jogada com a bola caindo de `h` m sobre (x, z), sem saque.
 * touches/lastPlayer definem quem pode tocar primeiro.
 */
export function dropBall(g: Game, x: number, z: number, team: 0 | 1, touches: number, lastPlayer: number, h = 4.2) {
  const b = g.ball
  b.hold = null
  b.x = x; b.z = z; b.y = h
  b.vx = b.vz = 0; b.vy = 1.5
  b.power = 0
  b.spin = { x: 0, y: 0, z: 0 }
  g.touches = [0, 0]
  g.touches[team] = touches
  g.lastTouch = touches > 0 ? team : -1
  g.lastPlayer = lastPlayer
  g.lastTouchT = g.time
  g.rallyHits = 2
  g.crossed = true
  g.lastAttack = 'none'
  g.touchSerial++
  g.serve.stage = 'done'
  g.phase = 'play'
  g.phaseT = 0
  g.emit({ type: 'play' })
}

function awardPoint(g: Game, winner: 0 | 1, reason: string) {
  // a bola explodiu no defensor e ninguém salvou: o ponto é do ataque
  const hit = g.spill
  if (hit && hit.serial === g.touchSerial && hit.team === winner) {
    g.lastAttack = hit.attack; g.lastTouch = hit.team; g.lastPlayer = hit.player; g.lastBike = hit.bike
    reason = hit.attack === 'shark' ? 'Shark Attack explodiu na defesa!' : hit.attack === 'cabeca' ? 'Cabeçada explodiu na defesa!' : 'Bloqueio!'
  }
  g.spill = null
  const sp = g.rules.sets[g.setNo] as SetSpec | undefined
  // com vantagem, quem ganha o rali sem estar sacando leva só o saque
  let value = sp?.sideOut && g.server !== winner ? 0 : 1
  if (value && g.rules.bike2 && g.lastBike && g.lastPlayer >= 0 && g.players[g.lastPlayer].team === winner) { value = 2; reason = 'Bicicleta no chão! Vale 2' }
  g.score[winner] += value
  if (sp?.lead === 1) g.score[winner] = Math.min(g.score[winner], sp.to)
  if (g.server !== winner) {
    // troca de saque: o time que recupera o saque alterna o sacador
    g.server = winner
    g.nextSlot[winner] = (g.nextSlot[winner] + 1) % g.rules.side
  }
  g.phase = 'point'
  g.phaseT = 0
  g.pointDur = POINT_DUR
  g.pointWinner = winner
  g.reason = reason
  g.ball.power = 0
  g.recv = [-1, -1]
  const [a, b] = g.score, top = Math.max(a, b)
  const closed = g.winScore > 0 && value > 0 && top >= g.winScore && (Math.abs(a - b) >= (sp?.lead ?? 2) || (!!sp?.cap && top >= sp.cap))
  if (closed) {
    g.sets[winner]++
    g.setLog.push([a, b])
    if (g.sets[winner] > g.rules.sets.length / 2 || g.rules.sets.length < 2) g.matchWinner = winner
    else g.setOver = true
  }
  g.emit({ type: 'point', winner, reason, value })
  if (g.setOver) { g.pointDur = 3; g.emit({ type: 'set', winner }) }
  // troca de quadra: a cada terço do set (ou conforme a regra da época) e entre os sets, no próximo saque
  const every = sp?.swap ?? Math.max(1, Math.round(g.winScore / 3))
  const turn = g.setOver || Math.floor((a + b) / every) > Math.floor((a + b - value) / every)
  if (isFute(g) && g.mode !== 'fute-mini' && !g.hooks.start && g.winScore > 0 && g.matchWinner === null && turn) {
    g.switchPending = true
    if (!g.setOver) g.emit({ type: 'sides' })
  }
  g.emit({ type: 'hud' })
}

export function stepGame(g: Game, dt: number) {
  sides.flip = g.flip
  applyWind(g)
  g.time += dt
  g.phaseT += dt
  g.shake = Math.max(0, g.shake - dt * 2.5)

  // altinha: sem rede, saque nem regras de toque; os jogadores e a hora do contato são de altinha.ts
  if (g.mode === 'altinha') {
    stepAltinha(g, dt)
    for (const p of g.players) updateAnim(g, p, dt)
    stepBall(g, dt)
    stepAltBall(g, dt)
    return
  }

  updateReceivers(g)
  updateActive(g)
  feedPads(g, dt)
  g.hooks.step?.(g, dt)
  const serving = isFute(g) && g.phase === 'ready' && g.serve.stage !== 'done'
  if (serving) updateServe(g, dt)
  for (const p of g.players) {
    if (p.out) { p.vx = p.vz = 0; p.input.mx = p.input.mz = 0; p.input.jump = false; p.input.attack = false }
    else if (p.cpu) runAI(g, p, dt)
    updatePlayer(g, p, dt)
  }
  separateMates(g)
  for (const p of g.players) updateAnim(g, p, dt)

  if (serving && g.phase === 'ready') return
  if (g.phase === 'ready') return

  stepBall(g, dt)

  if (g.phase === 'point' && g.phaseT > g.pointDur) {
    if (g.matchWinner !== null) {
      if (g.demo) { g.score = [0, 0]; g.matchWinner = null; startServe(g) }
      else { g.phase = 'over'; g.phaseT = 0; g.emit({ type: 'over', winner: g.matchWinner }); g.emit({ type: 'hud' }) }
    } else startServe(g)
  }
}
