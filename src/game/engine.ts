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
  ATTACK_CD, ATTACK_DUR, ATTACK_WIN, SHARK_R, BALL_DRAG, BALL_HIT_R, BALL_R, BLOCK, COURT, DEFENSE, GRAVITY, HEADER, HIT_CD, JUMP_V,
  MATE_GAP, PLAYER_G, RUN_ACC, RUN_OUT, RUN_V, SERVE, WIN_SCORE,
} from './constants'
import { runAI } from './ai'
import { createAnim, updateAnim } from './pose'
import { canTouch, clamp, gapZ, inCourt, isFuteMode, partnerOf, predict, teamDir, teamPlayers } from './geom'
import type { Ball, Difficulty, Game, GameEvent, HitKind, Input, Mode, Player, ServeState } from './types'

export const isFute = isFuteMode

/** chance de a CPU reagir a tempo a um Shark Attack */
const DEFEND_CHANCE: Record<Difficulty, number> = { easy: 0.3, normal: 0.5, hard: 0.68 }

const newInput = (): Input => ({ mx: 0, mz: 0, jump: false, attack: false, pass: false, send: false })

function newPlayer(id: number, team: 0 | 1, slot: 0 | 1): Player {
  return {
    id, team, slot, pad: -1, cpu: true, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, onGround: true,
    face: team === 0 ? 1 : -1, attackT: -1, attackCd: 0, attackBuf: 0, hitCd: 0,
    hitT: 0, hitKind: 'body', speedMul: 1, serveT: -1, jumpT: -1, defT: 0, assist: 0, intent: 'none', intentSerial: -1,
    input: newInput(),
    ai: {
      timer: 0, targetX: 0, targetZ: 0, err: 0, plan: 'send', planLand: 0, planLandZ: 0,
      planSerial: -1, mine: false, style: 'head', canDefend: true, block: false, blockSerial: -1,
    },
    anim: createAnim(id),
  }
}

function newServe(): ServeState {
  return { stage: 'setup', t: 0, aimZ: 0, power: 0, pdir: 1, moundX: 0, moundZ: 0, startX: 0, startZ: 0, cpuAt: 1, cpuPower: 0.65 }
}

/** CPU: desvio da força do saque por dificuldade (erra na rede / fora) */
const SERVE_SIGMA: Record<Difficulty, number> = { easy: 0.15, normal: 0.085, hard: 0.05 }

/** profundidade (m além da rede) onde o saque cai para uma força 0..1 */
export const serveDepth = (power: number) => -0.8 + power * 10
/** saque fraco sai mais baixo (bate na rede); forte sai num arco alto */
const serveVy = (power: number) => 7 + power * 8

function newBall(): Ball {
  return { x: 0, y: 5, z: 0, vx: 0, vy: 0, vz: 0, spin: { x: 0, y: 0, z: 0 }, power: 0 }
}

export function createGame(
  mode: Mode,
  diff: Difficulty,
  opts: { demo?: boolean; emit?: (e: GameEvent) => void } = {},
): Game {
  // futevôlei 2×2: [time0 capitão, time1 capitão, time0 parceiro, time1 parceiro]
  const players = [newPlayer(0, 0, 0), newPlayer(1, 1, 0), newPlayer(2, 0, 1), newPlayer(3, 1, 1)]
  const g: Game = {
    mode, diff, demo: !!opts.demo, phase: 'ready', phaseT: 0, readyDur: 1.1, pointDur: 1.9,
    time: 0, acc: 0, hitStop: 0, shake: 0,
    players, pads: [newInput(), newInput()], active: [-1, -1], recv: [-1, -1], recvSerial: [-1, -1],
    ball: newBall(),
    score: [0, 0], server: 0, serverId: 0, nextSlot: [0, 0], serve: newServe(),
    touches: [0, 0], lastTouch: -1, lastPlayer: -1, lastTouchT: -9,
    touchSerial: 0, rallyHits: 0, crossed: false, lastAttack: 'none', padJump: [false, false], lastLand: { x: 0, z: 0 },
    matchWinner: null, pointWinner: null, reason: '',
    gravity: GRAVITY,
    wind: { base: 0, level: 0, dir: 1 },
    emit: opts.emit ?? (() => {}),
  }
  if (g.demo) g.diff = 'hard'
  else {
    // quem tem controle humano
    const pads: [-1 | 0 | 1, -1 | 0 | 1] =
      mode === 'fute-cpu' ? [0, -1] : [0, 1]
    for (const p of players) p.pad = pads[p.team]
    for (const t of [0, 1] as const) if (pads[t] >= 0) g.active[t] = players.find((q) => q.team === t && q.slot === 0)!.id
  }
  startServe(g)
  return g
}

const capOf = (g: Game, team: number, slot: number) => g.players.find((q) => q.team === team && q.slot === slot) ?? g.players[team]

export function startServe(g: Game) {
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
  b.vx = b.vy = b.vz = 0
  b.power = 0
  b.spin = { x: 0, y: 0, z: 0 }
  for (const p of g.players) {
    p.y = 0; p.vx = 0; p.vy = 0; p.vz = 0; p.onGround = true
    p.attackT = -1; p.attackCd = 0; p.attackBuf = 0; p.hitCd = 0; p.hitT = 0; p.serveT = -1
    p.jumpT = -1; p.defT = 0; p.assist = 0
    p.ai.planSerial = -1; p.ai.mine = false; p.ai.block = false; p.ai.blockSerial = -1
    p.anim.landT = 0; p.anim.action = 'none'; p.anim.actW = 0
  }
  if (isFute(g)) {
    const srv = capOf(g, g.server, g.nextSlot[g.server])
    g.serverId = srv.id
    for (const p of g.players) {
      const dir = teamDir(p.team)
      p.face = dir
      if (p.team === g.server) {
        // sacador no fundo, parceiro mais à frente no lado oposto
        const side = p.slot === 0 ? 1 : -1
        if (p.id === srv.id) { p.x = -dir * 5.4; p.z = side * 1.2 }
        else { p.x = -dir * 2.6; p.z = -(srv.slot === 0 ? 1 : -1) * 2.2 }
      } else {
        // recepção: os dois no fundo, dividindo a largura
        p.x = -dir * 5.0
        p.z = (p.slot === 0 ? 1 : -1) * 2.2
      }
    }
    setupServe(g, srv)
    g.readyDur = SERVE.setup
    // o humano controla sempre o mesmo jogador (o capitão); quando o saque é do
    // parceiro, quem saca é a CPU
    for (const t of [0, 1] as const) if (g.active[t] >= 0) g.active[t] = capOf(g, t, 0).id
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
  const side = srv.slot === 0 ? 1 : -1
  s.stage = 'setup'
  s.t = 0
  s.power = 0
  s.pdir = 1
  s.moundX = -dir * (COURT.halfW + SERVE.back)
  s.moundZ = side * 1.2
  s.aimZ = -side * 1.2 // diagonal por padrão
  // corrida: de trás e de leve pelo lado; a bola fica do lado da perna de chute (perna 0)
  s.startX = s.moundX - dir * SERVE.runDist
  s.startZ = s.moundZ + dir * 0.9
  s.cpuAt = 0.45 + Math.random() * 0.8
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
 * Humano: 1º aperto do ataque começa a força, 2º chuta. CPU: escolhe mira e força.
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
    if (s.t >= SERVE.setup) { s.stage = 'aim'; s.t = 0 }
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
        if (press) { s.stage = 'runup'; s.t = 0 }
      }
    } else if (s.t >= s.cpuAt) {
      s.aimZ = clamp(gapZ(g, p.team, 1.0) * 0.9, -lim, lim)
      s.power = s.cpuPower
      s.stage = 'runup'
      s.t = 0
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
  const spread = p.cpu ? 0.25 : 0.35
  const depth = serveDepth(pw) + (Math.random() - 0.5) * 2 * spread
  const tz = s.aimZ + (Math.random() - 0.5) * 2 * spread
  const sol = solveShot(b, g.gravity, dir * depth, tz, serveVy(pw), BALL_HIT_R)
  b.vx = sol.vx
  b.vy = sol.vy
  b.vz = sol.vz
  b.power = 0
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
  for (const p of g.players) p.cpu = p.pad < 0 || g.active[p.team] !== p.id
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
    const cands = teamPlayers(g, t).filter((q) => canTouch(g, q))
    const keep = g.recvSerial[t] === g.touchSerial ? g.recv[t] : -1
    let best = -1, bestD = Infinity
    for (const q of cands) {
      const d = Math.hypot(q.x - land.x, q.z - land.z) - (q.id === keep ? 1.2 : 0)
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
function feedPads(g: Game) {
  for (const p of g.players) {
    if (p.cpu || p.pad < 0) { p.assist = 0; continue }
    const pi = p.pad as 0 | 1
    const pad = g.pads[pi]
    const jumpPress = pad.jump && !g.padJump[pi]
    let mx = pad.mx, mz = pad.mz, jump = pad.jump, attack = pad.attack
    pad.attack = false
    // escolha para a próxima bola: Q levantar · E mandar (vale para a bola que está vindo)
    if (pad.pass || pad.send) {
      p.intent = pad.send ? 'send' : 'set'
      p.intentSerial = g.touchSerial
    }
    pad.pass = pad.send = false
    if (p.intentSerial !== g.touchSerial) p.intent = 'none'
    p.speedMul = 1
    p.assist = 0
    const inc = isFute(g) ? incomingAttack(g, p.team) : null
    // a defesa assistida só corre se a bola é sua (se é do parceiro, a CPU vai)
    // colado na rede o F é bloqueio (Shark), não defesa: lá a assistência não age
    if (inc && canTouch(g, p) && g.recv[p.team] === p.id && Math.abs(p.x) >= BLOCK.netDist) {
      const dx = inc.x - p.x, dz = inc.z - p.z, d = Math.hypot(dx, dz)
      const k = d > 0.15 ? Math.min(1, d * 2.5) / d : 0
      mx = dx * k + mx * 0.35
      mz = dz * k + mz * 0.35
      p.speedMul = DEFENSE.assistSpeed
      const ready = inc.t < DEFENSE.window
      p.assist = ready ? 2 : 1
      if ((jumpPress || attack) && ready && p.defT <= 0) {
        // tempo certo: defesa limpa (mergulho guiado até o ponto de contato)
        p.defT = DEFENSE.dur
      }
      if (p.defT > 0) {
        // mergulho: chega ao ponto de contato junto com a bola (recalculado a cada passo)
        const tt = Math.max(inc.t, 0.08)
        let vx = dx / tt, vz = dz / tt
        const v = Math.hypot(vx, vz)
        if (v > DEFENSE.diveMax) { vx *= DEFENSE.diveMax / v; vz *= DEFENSE.diveMax / v }
        p.vx = vx
        p.vz = vz
        mx = mz = 0
      }
      // durante a defesa os botões não pulam nem dão Shark Attack
      jump = false
      attack = false
    } else if (isFute(g) && g.phase === 'play' && g.lastTouch === p.team && Math.hypot(mx, mz) < 0.1 &&
      g.recv[p.team] < 0 && sentOver(g, p.team)) {
      // depois do ataque/envio do time: volta sozinho para a posição de defesa
      // (fundo, dividindo a largura com o parceiro) enquanto o direcional estiver solto
      const mate = partnerOf(g, p)
      const side = mate ? (p.z >= mate.z ? 1 : -1) : 0
      const hx = -teamDir(p.team) * 4.6 - p.x, hz = side * 2.2 - p.z
      const hd = Math.hypot(hx, hz)
      if (hd > 0.2) { const k = Math.min(1, hd * 1.5) / hd; mx = hx * k; mz = hz * k }
    }
    // ponto encerrado (comemoração, replay, fim de jogo): o jogador não se mexe
    if (g.phase === 'point' || g.phase === 'over') {
      mx = mz = 0
      jump = attack = false
      p.intent = 'none'
    }
    p.input.mx = mx
    p.input.mz = mz
    p.input.jump = jump
    if (attack) p.input.attack = true
  }
  g.padJump = [g.pads[0].jump, g.pads[1].jump]
}

/* ------------------------------------------------------------------ */

/** vento (era da altinha, removida): fica sempre parado; mantido para os efeitos visuais */
export const currentWind = (_g: Game) => 0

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
  if (inp.attack) { p.attackBuf = 0.16; inp.attack = false }
  if (p.attackT >= 0) {
    p.attackT += dt
    if (p.attackT > ATTACK_DUR) p.attackT = -1
  }

  if (p.defT > 0) p.defT -= dt
  if (p.jumpT >= 0) p.jumpT += dt

  // movimento no plano da quadra (vetor 2D com aceleração limitada)
  const maxV = RUN_V * p.speedMul
  let mx = frozen ? 0 : inp.mx, mz = frozen ? 0 : inp.mz
  const m = Math.hypot(mx, mz)
  if (m > 1) { mx /= m; mz /= m }
  // no mergulho da defesa a velocidade vem do guia (feedPads), sem frear pelo direcional
  const acc = (p.defT > 0 ? 0 : p.onGround ? RUN_ACC : RUN_ACC * 0.65) * (m < 0.1 ? 1.25 : 1)
  let dvx = mx * maxV - p.vx, dvz = mz * maxV - p.vz
  const dl = Math.hypot(dvx, dvz), step = acc * dt
  if (dl > step) { dvx *= step / dl; dvz *= step / dl }
  p.vx += dvx
  p.vz += dvz

  // pulo
  if (!frozen && inp.jump && p.onGround) {
    p.vy = JUMP_V
    p.onGround = false
    p.jumpT = 0
    g.emit({ type: 'jump', x: p.x, z: p.z })
  }

  // ataque (Shark Attack)
  if (!frozen && p.attackBuf > 0 && p.attackCd <= 0 && p.attackT < 0) {
    p.attackT = 0
    p.attackCd = ATTACK_CD
    p.attackBuf = 0
    if (p.onGround) { p.vy = 10.4; p.onGround = false }
    p.jumpT = -1
    g.emit({ type: 'attack', player: p.id })
  }

  p.x += p.vx * dt
  p.z += p.vz * dt
  p.vy -= PLAYER_G * dt
  p.y += p.vy * dt
  if (p.y <= 0) {
    if (!p.onGround && p.vy < -4) g.emit({ type: 'land', x: p.x, y: 0, z: p.z, kind: 'player', power: Math.min(1, -p.vy / 12) })
    if (!p.onGround && p.vy < -3) p.anim.landT = 0.26 // amortece a queda flexionando os joelhos
    p.y = 0
    p.vy = 0
    p.onGround = true
    p.jumpT = -1
  }

  // limites: cada time no seu lado da rede; um pouco de espaço fora das linhas
  let minX: number, maxX: number
  const backX = COURT.halfW + RUN_OUT.back
  if (fute) {
    minX = p.team === 0 ? -backX : 0.75
    maxX = p.team === 0 ? -0.75 : backX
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
    }
  }
}

function segClosest(px: number, py: number, pz: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  const abx = bx - ax, aby = by - ay, abz = bz - az
  const L = abx * abx + aby * aby + abz * abz
  const t = L < 1e-9 ? 0 : clamp(((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / L, 0, 1)
  const cx = ax + abx * t, cy = ay + aby * t, cz = az + abz * t
  return { cx, cy, cz, d: Math.hypot(px - cx, py - cy, pz - cz) }
}

interface Contact { cx: number; cy: number; cz: number; d: number; r: number; kind: HitKind; smash: boolean }
const best: Contact = { cx: 0, cy: 0, cz: 0, d: 0, r: 0, kind: 'body', smash: false }
let bestPen = 0

type P3 = { x: number; y: number; z: number }
/** testa um segmento (cápsula) de raio r contra a bola e guarda o de maior penetração relativa */
let probeScale = 1
function probe(b: Ball, a: P3, c: P3, r: number, kind: HitKind, smash: boolean) {
  r *= probeScale
  const s = segClosest(b.x, b.y, b.z, a.x, a.y, a.z, c.x, c.y, c.z)
  const pen = r + BALL_HIT_R - s.d
  if (pen < 0) return
  const rel = pen / (r + BALL_HIT_R)
  if (rel <= bestPen) return
  bestPen = rel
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
  return p.attackT >= 0 || p.jumpT >= 0 || p.defT > 0 ||
    (p.intentSerial === g.touchSerial && p.intent !== 'none')
}

function playerCollide(g: Game, p: Player) {
  if (p.hitCd > 0) return
  const b = g.ball
  const fute = isFute(g)
  if (fute && !p.cpu && p.pad >= 0 && !humanArmed(g, p)) return
  if (fute) {
    // no bloqueio (Shark colado na rede) o pé passa um pouco por cima da rede
    const lim = p.attackT >= 0 && Math.abs(p.x) < BLOCK.netDist ? BLOCK.reach : 0.15
    if (p.team === 0 && b.x > lim) return
    if (p.team === 1 && b.x < -lim) return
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

  // Shark Attack: pé de ataque varrendo do quadro anterior ao atual + canela
  if (p.attackT >= ATTACK_WIN[0] && p.attackT <= ATTACK_WIN[1]) {
    probe(b, c.prevToe, c.toe[k], SHARK_R.toe, 'foot', true)
    probe(b, c.knee[k], c.toe[k], SHARK_R.shin, 'foot', true)
    if (bestPen > 0) { hitBall(g, p, best); return }
  }
  // tesoura subindo (antes do chicote): a perna de ataque ainda não golpeia
  const legsOn = p.attackT < 0 || p.attackT > ATTACK_WIN[1]

  // o movimento preparado define quais ossos estão "oferecidos" à bola:
  // na chapa/peito a cabeça recua (sai da hitbox), na cabeçada tudo vale
  const w = a.actW
  // bola de cortada chegando a toda velocidade: só uma defesa "limpa" pega (tempo de reação)
  // defesa no tempo certo: hitbox maior (o mergulho leva o corpo até a bola)
  const fastBall = b.power > 0.3 && g.lastTouch !== p.team && Math.hypot(b.vx, b.vz) > 12
  let scale = 1
  if (p.defT > 0) scale = DEFENSE.scale
  else if (fastBall) {
    if (p.cpu && !p.ai.canDefend) return // CPU não reagiu a tempo a este ataque
    scale = p.cpu ? 0.5 : DEFENSE.humanFast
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
    for (let i = 0; i < 2; i++) probe(b, c.hip[i], c.knee[i], 0.26, 'foot', false)
  }
  // tórax (peito) e tronco
  probe(b, c.chest, c.chest, 0.44 + 0.08 * peito - 0.26 * chapa, 'body', false)
  probe(b, c.pelvis, c.neck, 0.34 - 0.16 * chapa, 'body', false)
  // cabeça
  if (headOn) probe(b, c.head, c.head, 0.4, 'head', false)
  if (bestPen > 0) hitBall(g, p, best)
}

/**
 * Resolve a velocidade para a bola cair em (tx, tz) quando descer até a altura yT,
 * saindo com velocidade vertical vy (compensa o arrasto horizontal).
 */
function solveShot(b: Ball, G: number, tx: number, tz: number, vy: number, yT: number) {
  let disc = vy * vy + 2 * G * (b.y - yT)
  if (disc < 0) { vy = Math.sqrt(2 * G * (yT - b.y)) + 0.5; disc = vy * vy + 2 * G * (b.y - yT) }
  const T = (vy + Math.sqrt(disc)) / G
  const k = (BALL_DRAG * T) / (1 - Math.exp(-BALL_DRAG * T))
  return { vx: ((tx - b.x) / T) * k, vz: ((tz - b.z) / T) * k, vy }
}

/** garante que a bola mandada para o outro lado passe por cima da fita */
function clearNet(b: Ball, G: number, tx: number, tz: number, vy: number, yT: number) {
  let s = solveShot(b, G, tx, tz, vy, yT)
  for (let i = 0; i < 14; i++) {
    if (Math.abs(s.vx) < 0.5 || Math.sign(s.vx) !== Math.sign(-b.x || s.vx)) break
    const tc = Math.abs(b.x) / Math.abs(s.vx)
    const yc = b.y + s.vy * tc - 0.5 * G * tc * tc
    if (yc > COURT.netH + BALL_HIT_R + 0.3) break
    vy += 0.7
    s = solveShot(b, G, tx, tz, vy, yT)
  }
  return s
}

function fault(g: Game, p: Player, reason: string) {
  g.emit({ type: 'fault', team: p.team, player: p.id, reason })
  awardPoint(g, (1 - p.team) as 0 | 1, reason)
}

function hitBall(g: Game, p: Player, c: Contact) {
  const smash = c.smash
  const b = g.ball
  const fute = isFute(g)
  const dir = teamDir(p.team)
  const human = !p.cpu
  const kx = human ? p.input.mx : 0, kz = human ? p.input.mz : 0
  const mate = partnerOf(g, p)

  // expulsa a bola do osso de contato (na cortada ela sai rápida o bastante sozinha;
  // empurrá-la pelo raio largo do chicote a jogaria ~1 m para cima)
  if (!smash) {
    let nx = b.x - c.cx, ny = b.y - c.cy, nz = b.z - c.cz
    const nl = Math.hypot(nx, ny, nz) || 1
    nx /= nl; ny /= nl; nz /= nl
    const rr = c.r + BALL_HIT_R + 0.02
    b.x = c.cx + nx * rr
    b.y = c.cy + ny * rr
    b.z = c.cz + nz * rr
  }

  // escolha do humano para esta bola (Q levantar / E mandar), feita antes do contato
  const intent = human && p.intentSerial === g.touchSerial ? p.intent : 'none'
  p.intent = 'none'
  const defending = fute && !smash && b.power > 0.3 && g.lastTouch !== p.team
  const perfect = defending && p.defT > 0
  // BLOQUEIO: Shark colado na rede contra um ataque do adversário
  const block = smash && fute && g.lastTouch === 1 - p.team && Math.abs(p.x) < BLOCK.netDist &&
    (g.lastAttack !== 'none' || b.power > 0.3)
  // ATAQUE DE CABEÇA: cabeçada no ar, perto da rede, com o pulo no tempo certo
  // (bola chegando na cabeça perto do ápice do pulo)
  const headerAtk = fute && !smash && !defending && c.kind === 'head' && !p.onGround &&
    p.jumpT >= HEADER.win[0] && p.jumpT <= HEADER.win[1] && Math.abs(p.x) < HEADER.netDist && b.y > 2.3 &&
    (human || p.ai.plan === 'header')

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
  g.lastTouchT = g.time
  g.touchSerial++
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

  const n = fute ? g.touches[p.team] : 0
  let vx: number, vy: number, vz: number
  const G = g.gravity

  if (defending) {
    // DEFESA: amortece a pancada e levanta a bola no próprio campo para o parceiro.
    // No tempo certo (perfect) a levantada sai limpa na zona do parceiro; senão a
    // qualidade depende de onde a bola pegou no osso (na borda espirra)
    const q = perfect ? 1 : clamp(1 - c.d / (c.r + BALL_HIT_R), 0, 1)
    const spill = (1 - q) * 3.2
    const a = Math.random() * Math.PI * 2
    const tx = -dir * (perfect ? 2.4 : 2.8) + Math.cos(a) * spill
    const tz = (mate ? mate.z * (perfect ? 0.7 : 0.5) : p.z * 0.6) + Math.sin(a) * spill + kz * 1.2
    const s = solveShot(b, G, tx, tz, 9.5 + 3.5 * q + (perfect ? 0.8 : Math.random() * 1.2), 1.3)
    vx = s.vx; vy = s.vy; vz = s.vz
    if (perfect) p.defT = 0
    if (perfect || q > 0.6) g.emit({ type: 'defense', player: p.id, perfect })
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
    vx = dir * (smash ? 17.5 : HEADER.speed)
    const spread = p.cpu ? (smash ? 3 : 2.4) : (smash ? 1.4 : 1.0)
    const depth = clamp((smash ? 2.8 : 3.4) + kx * dir * 1.8 + (Math.random() - 0.5) * spread, 1.2, smash ? 6.8 : 7.0)
    const tzWant = p.cpu ? p.ai.planLandZ : kz * 3.4
    const tz = clamp(tzWant + (Math.random() - 0.5) * (p.cpu ? 1.6 : 0.8), -COURT.halfD + 0.3, COURT.halfD - 0.3)
    const T = Math.max(0.12, (dir * depth - b.x) / vx)
    vy = clamp((BALL_HIT_R - b.y + 0.5 * G * T * T) / T, -14, smash ? 2 : 4)
    vz = clamp((tz - b.z) / T, -9, 9)
    const dxn = Math.abs(b.x)
    if (dxn > 0.7) {
      const t = dxn / Math.abs(vx)
      const need = (COURT.netH + BALL_HIT_R + 0.3 - b.y + 0.5 * G * t * t) / t
      vy = Math.max(vy, Math.min(need, 9))
      if (vy > 3) vx *= Math.max(0.55, 1 - (vy - 3) * 0.06)
    }
  } else {
    // manda para o outro lado se for o 3º toque, se não houver parceiro, se o humano
    // apertou MANDAR (E: de primeira / de segunda) ou se a CPU planejou mandar.
    // Sem escolha (ou com LEVANTAR, Q) o humano passa/levanta para o parceiro.
    const send = n >= 3 || !mate || (human ? intent === 'send' : p.ai.plan !== 'set')
    const air = p.onGround ? 0 : 1
    if (send) {
      // por cima da rede: o direcional escolhe profundidade e faixa
      let tx: number, tz: number
      if (p.cpu) { tx = p.ai.planLand + p.ai.err * 1.3; tz = p.ai.planLandZ + p.ai.err }
      else {
        tx = dir * clamp(4.3 + kx * dir * 2.2, 1.6, 7.2)
        tz = clamp(kz * 3.4 + gapZ(g, p.team, 1.5) * 0.25, -COURT.halfD + 0.4, COURT.halfD - 0.4)
        tx += (Math.random() - 0.5) * 0.8; tz += (Math.random() - 0.5) * 0.8
      }
      let vy0 = 12.6 + (air ? 0.4 : 0)
      if (c.kind === 'body') vy0 += 0.7
      else if (c.kind === 'foot') vy0 -= 0.4
      const s = clearNet(b, G, tx, tz, vy0, BALL_HIT_R)
      vx = s.vx; vy = s.vy; vz = s.vz
    } else {
      // passe (1º toque) ou levantada (2º toque) para o parceiro
      const m = mate!
      const set = n === 2
      // recepção: passe alto para o meio (4–5 m da rede); levantada: colada na rede
      let tx = -dir * (set ? 1.4 : 4.3)
      let tz = clamp(m.z, -COURT.halfD + 0.6, COURT.halfD - 0.6) * (set ? 0.85 : 0.7)
      if (p.cpu) { tx = p.ai.planLand; tz = p.ai.planLandZ }
      else {
        // segurar para trás afasta o passe da rede; para os lados abre/fecha
        const back = Math.max(0, -kx * dir)
        tx -= dir * 1.4 * back
        tz += kz * 1.4
      }
      const err = p.cpu ? p.ai.err : (Math.random() - 0.5) * 0.6
      tx += err * 0.7; tz += err * 0.7
      tx = dir > 0 ? clamp(tx, -COURT.halfW + 0.5, -0.9) : clamp(tx, 0.9, COURT.halfW - 0.5)
      let vy0 = set ? 13.6 : 12.4
      if (c.kind === 'body') vy0 += 0.5
      const s = solveShot(b, G, tx, tz, vy0, 1.4)
      vx = s.vx; vy = s.vy; vz = s.vz
    }
    const hs = Math.hypot(vx, vz)
    if (hs > 14) { vx *= 14 / hs; vz *= 14 / hs }
  }

  b.vx = vx
  b.vy = vy
  b.vz = vz
  const atkPower = block ? BLOCK.power : smash ? 1 : headerAtk ? HEADER.power : 0
  b.power = atkPower
  b.spin.y = (Math.random() < 0.5 ? -1 : 1) * (smash ? 14 : 4 + Math.random() * 4)
  b.spin.x = (Math.random() - 0.5) * (smash ? 12 : 5)

  // animação do jogador: o tipo vem do osso que tocou na bola
  p.hitKind = c.kind
  p.hitT = 0.3
  p.hitCd = HIT_CD
  if (smash || headerAtk) {
    g.hitStop = smash ? 0.07 : 0.045; g.shake = smash ? 0.5 : 0.3
    // a CPU adversária consegue (ou não) reagir a este ataque (cabeçada é mais lenta)
    const chance = DEFEND_CHANCE[g.diff] + (headerAtk ? 0.15 : 0)
    // o parceiro CPU do humano defende melhor (é seu companheiro de time)
    for (const q of g.players) if (q.team !== p.team) q.ai.canDefend = Math.random() < chance + (q.pad >= 0 ? 0.25 : 0)
  }

  g.emit({ type: 'hit', x: b.x, y: b.y, z: b.z, power: atkPower, player: p.id })
  if (block) g.emit({ type: 'block', player: p.id })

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

function stepBall(g: Game, dt: number) {
  const b = g.ball
  const fute = isFute(g)

  b.vy -= g.gravity * dt
  b.vx -= b.vx * BALL_DRAG * dt
  b.vz -= b.vz * BALL_DRAG * dt
  b.x += b.vx * dt
  b.y += b.vy * dt
  b.z += b.vz * dt

  if (fute && g.phase === 'play') {
    netCollide(g)
    // o saque cruzou a rede
    if (g.rallyHits > 0 && !g.crossed && b.x * teamDir(g.server) > 0.2) g.crossed = true
  }
  if (g.phase === 'play') {
    for (const p of g.players) {
      playerCollide(g, p)
      if (g.phase !== 'play') break
    }
  }

  // areia
  if (b.y <= BALL_R) {
    b.y = BALL_R
    if (g.phase === 'play' && b.vy < 0) {
      g.emit({ type: 'land', x: b.x, y: 0, z: b.z, kind: 'ball', power: clamp(-b.vy / 14, 0.2, 1) })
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

  b.power = Math.max(0, b.power - dt * (Math.hypot(b.vx, b.vy, b.vz) < 11 ? 2.5 : 0.7))
  b.spin.y *= Math.exp(-1.2 * dt)
  b.spin.x *= Math.exp(-1.2 * dt)
}

function onBallLand(g: Game) {
  const b = g.ball
  g.lastLand = { x: b.x, z: b.z }
  const side: 0 | 1 = b.x < 0 ? 0 : 1
  if (g.rallyHits === 1 && !g.crossed && side === g.server) {
    awardPoint(g, (1 - g.server) as 0 | 1, 'Saque na rede!')
  } else if (g.rallyHits === 1 && g.crossed && !inCourt(b.x, b.z)) {
    awardPoint(g, (1 - g.server) as 0 | 1, 'Saque fora!')
  } else if (inCourt(b.x, b.z)) {
    awardPoint(g, (1 - side) as 0 | 1, g.lastAttack === 'shark' ? 'Shark Attack no chão!' : g.lastAttack === 'cabeca' ? 'Cabeçada no chão!' : g.lastAttack === 'bloqueio' ? 'Bloqueio!' : 'Bola na areia!')
  } else {
    const loser = g.lastTouch >= 0 ? g.lastTouch : g.server
    awardPoint(g, (1 - loser) as 0 | 1, 'Bola fora!')
  }
}

function awardPoint(g: Game, winner: 0 | 1, reason: string) {
  g.score[winner]++
  if (g.server !== winner) {
    // troca de saque: o time que recupera o saque alterna o sacador
    g.server = winner
    g.nextSlot[winner] = (1 - g.nextSlot[winner]) as 0 | 1
  }
  g.phase = 'point'
  g.phaseT = 0
  g.pointDur = 1.9
  g.pointWinner = winner
  g.reason = reason
  g.ball.power = 0
  g.recv = [-1, -1]
  const [a, b] = g.score
  if (Math.max(a, b) >= WIN_SCORE && Math.abs(a - b) >= 2) g.matchWinner = a > b ? 0 : 1
  g.emit({ type: 'point', winner, reason })
  g.emit({ type: 'hud' })
}

export function stepGame(g: Game, dt: number) {
  g.time += dt
  g.phaseT += dt
  g.shake = Math.max(0, g.shake - dt * 2.5)

  updateReceivers(g)
  updateActive(g)
  feedPads(g)
  const serving = isFute(g) && g.phase === 'ready'
  if (serving) updateServe(g, dt)
  for (const p of g.players) {
    if (p.cpu) runAI(g, p, dt)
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
