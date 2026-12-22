import {
  ATTACK_CD, ATTACK_DUR, ATTACK_WIN, BALL_R, COURT, GRAVITY, HIT_CD, JUMP_V,
  PLAYER_G, RUN_ACC, RUN_V, WIN_SCORE,
} from './constants'
import { runAI } from './ai'
import { createAnim, updateAnim } from './pose'
import type { Ball, Difficulty, Game, GameEvent, HitKind, Mode, Player } from './types'

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
export const isFute = (g: Game) => g.mode.startsWith('fute')

/** chance de a CPU reagir a tempo a um Shark Attack */
const DEFEND_CHANCE: Record<Difficulty, number> = { easy: 0.3, normal: 0.5, hard: 0.68 }

function newPlayer(id: 0 | 1): Player {
  return {
    id, team: id, cpu: false, x: 0, y: 0, vx: 0, vy: 0, onGround: true,
    face: id === 0 ? 1 : -1, attackT: -1, attackCd: 0, attackBuf: 0, hitCd: 0,
    hitT: 0, hitKind: 'body', speedMul: 1,
    input: { left: false, right: false, jump: false, attack: false },
    ai: { timer: 0, targetX: 0, err: 0, plan: 'send', planLand: 0, planSerial: -1, mine: false, style: 'head', canDefend: true },
    anim: createAnim(id),
  }
}

function newBall(): Ball {
  return { x: 0, y: 5, vx: 0, vy: 0, spin: { x: 0, y: 0, z: 0 }, power: 0 }
}

export function createGame(
  mode: Mode,
  diff: Difficulty,
  opts: { demo?: boolean; best?: number; emit?: (e: GameEvent) => void } = {},
): Game {
  const g: Game = {
    mode, diff, demo: !!opts.demo, phase: 'ready', phaseT: 0, readyDur: 1.1, pointDur: 1.9,
    time: 0, acc: 0, hitStop: 0, shake: 0,
    players: [newPlayer(0), newPlayer(1)], ball: newBall(),
    score: [0, 0], server: 0, touches: [0, 0], lastTouch: -1, lastTouchT: -9,
    touchSerial: 0, matchWinner: null, pointWinner: null, reason: '',
    combo: 0, best: opts.best ?? 0, gravity: GRAVITY,
    wind: { base: 0, level: 0, dir: 1 }, altRecord: false,
    emit: opts.emit ?? (() => {}),
  }
  g.players[1].cpu = mode === 'fute-cpu' || mode === 'altinha-cpu' || g.demo
  g.players[0].cpu = g.demo
  if (g.demo) { g.diff = 'hard' }
  startServe(g)
  return g
}

export function startServe(g: Game) {
  g.phase = 'ready'
  g.phaseT = 0
  g.touches = [0, 0]
  g.lastTouch = -1
  g.touchSerial++
  g.pointWinner = null
  const b = g.ball
  b.vx = b.vy = 0
  b.power = 0
  b.spin = { x: 0, y: 0, z: 0 }
  for (const p of g.players) {
    p.y = 0; p.vx = 0; p.vy = 0; p.onGround = true
    p.attackT = -1; p.attackCd = 0; p.attackBuf = 0; p.hitCd = 0; p.hitT = 0
    p.ai.planSerial = -1; p.ai.mine = false
    p.anim.landT = 0; p.anim.action = 'none'; p.anim.actW = 0
  }
  if (isFute(g)) {
    g.players[0].x = -4.5
    g.players[1].x = 4.5
    g.players[0].face = 1
    g.players[1].face = -1
    b.x = g.players[g.server].x
    g.readyDur = 1.1
  } else {
    g.players[0].x = -3
    g.players[1].x = 3
    b.x = -3
    g.readyDur = 1.4
  }
  b.y = 4.8
  g.emit({ type: 'ready' })
  g.emit({ type: 'hud' })
}

/* ------------------------------------------------------------------ */

function windAx(g: Game): number {
  if (g.wind.level === 0) return 0
  return g.wind.dir * g.wind.base * (0.7 + 0.3 * Math.sin(g.time * 1.4) + 0.15 * Math.sin(g.time * 3.1))
}
export const currentWind = windAx

function updatePlayer(g: Game, p: Player, dt: number) {
  const inp = p.input
  const fute = isFute(g)
  const frozen = g.phase === 'over'

  p.attackBuf -= dt
  p.attackCd -= dt
  p.hitCd -= dt
  p.hitT -= dt
  if (inp.attack) { p.attackBuf = 0.16; inp.attack = false }
  if (p.attackT >= 0) {
    p.attackT += dt
    if (p.attackT > ATTACK_DUR) p.attackT = -1
  }

  // movimento horizontal
  const maxV = RUN_V * p.speedMul
  const dirIn = frozen ? 0 : (inp.right ? 1 : 0) - (inp.left ? 1 : 0)
  const acc = (p.onGround ? RUN_ACC : RUN_ACC * 0.65) * (dirIn === 0 ? 1.25 : 1)
  const target = dirIn * maxV
  const dv = clamp(target - p.vx, -acc * dt, acc * dt)
  p.vx += dv

  // pulo
  if (!frozen && inp.jump && p.onGround) {
    p.vy = JUMP_V
    p.onGround = false
    g.emit({ type: 'jump', x: p.x })
  }

  // ataque (Shark Attack)
  if (!frozen && p.attackBuf > 0 && p.attackCd <= 0 && p.attackT < 0) {
    p.attackT = 0
    p.attackCd = ATTACK_CD
    p.attackBuf = 0
    if (p.onGround) { p.vy = 10.4; p.onGround = false }
    g.emit({ type: 'attack', player: p.id })
  }

  p.x += p.vx * dt
  p.vy -= PLAYER_G * dt
  p.y += p.vy * dt
  if (p.y <= 0) {
    if (!p.onGround && p.vy < -4) g.emit({ type: 'land', x: p.x, y: 0, kind: 'player', power: Math.min(1, -p.vy / 12) })
    if (!p.onGround && p.vy < -3) p.anim.landT = 0.26 // amortece a queda flexionando os joelhos
    p.y = 0
    p.vy = 0
    p.onGround = true
  }

  let minX: number, maxX: number
  if (fute) {
    minX = p.team === 0 ? -COURT.halfW - 1 : 0.75
    maxX = p.team === 0 ? -0.75 : COURT.halfW + 1
  } else { minX = -10; maxX = 10 }
  if (p.x < minX) { p.x = minX; p.vx = Math.max(0, p.vx) }
  if (p.x > maxX) { p.x = maxX; p.vx = Math.min(0, p.vx) }

  // direção do olhar
  const bdx = g.ball.x - p.x
  if (fute) p.face = p.team === 0 ? 1 : -1
  else if (Math.abs(bdx) < 2.2 && Math.abs(bdx) > 0.12 && g.ball.y < 4.5) p.face = bdx > 0 ? 1 : -1 // encara a bola que chega
  else if (Math.abs(p.vx) > 0.6) p.face = p.vx > 0 ? 1 : -1
  else if (Math.abs(bdx) > 0.5) p.face = bdx > 0 ? 1 : -1
}

function segClosest(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const abx = bx - ax, aby = by - ay
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / (abx * abx + aby * aby), 0, 1)
  const cx = ax + abx * t, cy = ay + aby * t
  return { cx, cy, d: Math.hypot(px - cx, py - cy) }
}

interface Contact { cx: number; cy: number; d: number; r: number; kind: HitKind; smash: boolean }
const best: Contact = { cx: 0, cy: 0, d: 0, r: 0, kind: 'body', smash: false }
let bestPen = 0

/** testa um segmento (cápsula) de raio r contra a bola e guarda o de maior penetração relativa */
let probeScale = 1
function probe(b: Ball, ax: number, ay: number, bx: number, by: number, r: number, kind: HitKind, smash: boolean) {
  r *= probeScale
  const s = ax === bx && ay === by
    ? { cx: ax, cy: ay, d: Math.hypot(b.x - ax, b.y - ay) }
    : segClosest(b.x, b.y, ax, ay, bx, by)
  const pen = r + BALL_R - s.d
  if (pen < 0) return
  const rel = pen / (r + BALL_R)
  if (rel <= bestPen) return
  bestPen = rel
  best.cx = s.cx; best.cy = s.cy; best.d = s.d; best.r = r; best.kind = kind; best.smash = smash
}

/**
 * Hitbox dinâmica: a bola colide com as posições mundiais dos ossos do rig
 * (pé/peito do pé na chapa e no Shark, tórax no peito, testa na cabeçada).
 */
function playerCollide(g: Game, p: Player) {
  if (p.hitCd > 0) return
  const b = g.ball
  const fute = isFute(g)
  if (fute) {
    if (p.team === 0 && b.x > 0.15) return
    if (p.team === 1 && b.x < -0.15) return
  }
  const a = p.anim
  const c = a.c
  const k = a.kick
  bestPen = 0
  probeScale = 1

  // Shark Attack: pé de ataque varrendo do quadro anterior ao atual + canela
  if (p.attackT >= ATTACK_WIN[0] && p.attackT <= ATTACK_WIN[1]) {
    probe(b, c.prevToe.x, c.prevToe.y, c.toe[k].x, c.toe[k].y, 0.44, 'foot', true)
    probe(b, c.knee[k].x, c.knee[k].y, c.toe[k].x, c.toe[k].y, 0.36, 'foot', true)
    if (bestPen > 0) { hitBall(g, p, best); return }
  }
  // tesoura subindo (antes do chicote): a perna de ataque ainda não golpeia
  const legsOn = p.attackT < 0 || p.attackT > ATTACK_WIN[1]

  // o movimento preparado define quais ossos estão "oferecidos" à bola:
  // na chapa/peito a cabeça recua (sai da hitbox), na cabeçada tudo vale
  const w = a.actW
  // bola de cortada chegando a toda velocidade: só uma defesa "limpa" pega (tempo de reação)
  const fast = b.power > 0.3 && g.lastTouch !== p.team && Math.abs(b.vx) > 12 ? 0.5 : 1
  if (fast < 1 && p.cpu && !p.ai.canDefend) return // CPU não reagiu a tempo a esta cortada
  const chapa = a.action === 'chapa' ? w : 0
  const peito = a.action === 'peito' ? w : 0
  const headOn = chapa + peito < 0.5
  probeScale = fast
  // pés / chapa (face interna do pé de ataque)
  if (legsOn) {
    probe(b, c.instep[k].x, c.instep[k].y, c.toe[k].x, c.toe[k].y, 0.3 + 0.16 * chapa, 'foot', false)
    probe(b, c.knee[k].x, c.knee[k].y, c.toe[k].x, c.toe[k].y, 0.24 + 0.06 * chapa, 'foot', false)
    probe(b, c.toe[1 - k].x, c.toe[1 - k].y, c.knee[1 - k].x, c.knee[1 - k].y, 0.22, 'foot', false)
    for (let i = 0; i < 2; i++) probe(b, c.hip[i].x, c.hip[i].y, c.knee[i].x, c.knee[i].y, 0.26, 'foot', false)
  }
  // tórax (peito) e tronco
  probe(b, c.chest.x, c.chest.y, c.chest.x, c.chest.y, 0.44 + 0.08 * peito - 0.26 * chapa, 'body', false)
  probe(b, c.pelvis.x, c.pelvis.y, c.neck.x, c.neck.y, 0.34 - 0.16 * chapa, 'body', false)
  // cabeça
  if (headOn) probe(b, c.head.x, c.head.y, c.head.x, c.head.y, 0.4, 'head', false)
  if (bestPen > 0) hitBall(g, p, best)
}

function hitBall(g: Game, p: Player, c: Contact) {
  const smash = c.smash
  const b = g.ball
  const fute = isFute(g)
  const dir = p.team === 0 ? 1 : -1
  // mira relativa ao corpo (a hitbox adiantada do pé/tórax não deve alongar o passe)
  const dx = clamp(b.x - p.x, -0.85, 0.85)
  const relY = b.y - p.y
  const keyDir = (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0)
  const other = g.players[1 - p.id]

  // expulsa a bola do osso de contato (na cortada ela sai rápida o bastante sozinha;
  // empurrá-la pelo raio largo do chicote a jogaria ~1 m para cima)
  if (!smash) {
    let nx = b.x - c.cx, ny = b.y - c.cy
    const nl = Math.hypot(nx, ny) || 1
    nx /= nl; ny /= nl
    const rr = c.r + BALL_R + 0.02
    b.x = c.cx + nx * rr
    b.y = c.cy + ny * rr
  }

  const defendingRaw = fute && !smash && b.power > 0.3 && g.lastTouch !== p.team

  // contagem de toques
  if (fute) {
    if (g.lastTouch === p.team) g.touches[p.team]++
    else { g.touches[p.team] = 1; g.touches[1 - p.team] = 0 }
    g.lastTouch = p.team
  } else {
    g.combo++
  }
  g.lastTouchT = g.time
  g.touchSerial++

  // bola de cortada chegando (ainda com energia): defesa
  const defending = defendingRaw

  let vx: number, vy: number
  if (defending) {
    // DEFESA: amortece a pancada e levanta a bola no próprio campo para o próximo toque
    // qualidade da defesa: bola no centro do osso amortece bem; na borda espirra
    const q = clamp(1 - c.d / (c.r + BALL_R), 0, 1)
    const spill = (1 - q) * (Math.random() * 2 - 0.6)
    vy = 9.5 + 3.5 * q + Math.random() * 1.2
    vx = clamp(-dir * 0.6 + dx * 2.2 + p.vx * 0.08 + (p.cpu ? 0 : keyDir * 1.2) + dir * spill * 7, -9, 9)
  } else if (smash && fute) {
    // SHARK ATTACK: diagonal rápida para baixo mirando um ponto do campo adversário
    // (o direcional encurta/alonga a cortada), com assistência para passar a rede
    vx = dir * 17.5
    const depth = clamp(2.8 + keyDir * dir * 1.8 + (Math.random() - 0.5) * (p.cpu ? 3 : 1.4), 1.2, 6.8)
    const T = Math.max(0.12, (dir * depth - b.x) / vx)
    vy = clamp((BALL_R - b.y + 0.5 * g.gravity * T * T) / T, -14, 2)
    const dxn = Math.abs(b.x)
    if (dxn > 0.7) {
      const t = dxn / Math.abs(vx)
      const need = (COURT.netH + BALL_R + 0.3 - b.y + 0.5 * g.gravity * t * t) / t
      vy = Math.max(vy, Math.min(need, 9))
      if (vy > 3) vx *= Math.max(0.55, 1 - (vy - 3) * 0.06)
    }
  } else if (smash) {
    // Altinha: chutão longo e alto na direção do parceiro
    vy = 16
    const T = (2 * vy) / g.gravity
    const tx = clamp(other.x, -9, 9)
    vx = clamp((tx - b.x) / T, -11, 11)
    if (Math.abs(other.x - p.x) < 2) vx = dx * 4
  } else if (fute) {
    vx = dir * 2.6 + dx * 6.5 + p.vx * (p.cpu ? 0.12 : 0.3) + (p.cpu ? 0 : keyDir * (c.kind === 'foot' ? 2.3 : 1.8))
    vy = 12.8 + (relY > 1.5 ? 0.8 : 0) + (p.onGround ? 0 : 1.2)
    // peito: amortece e devolve em arco mais alto; chapa: passe mais tenso e direcionado
    if (c.kind === 'body') vy += 0.7
    else if (c.kind === 'foot') vy -= 0.4
    if (p.cpu) {
      // CPU: mira no ponto de queda planejado (o erro da dificuldade entra em ai.err)
      const T = (vy + Math.sqrt(vy * vy + 2 * g.gravity * Math.max(0, b.y - BALL_R))) / g.gravity
      const want = p.ai.planLand + p.ai.err * 1.3
      vx = vx * 0.2 + ((want - b.x) / T) * 0.8
    }
    vx = clamp(vx, -12, 12)
  } else {
    // Altinha: toque controlado com leve assistência até o parceiro
    vy = 11.8 + (relY > 1.5 ? 0.6 : 0) + (p.onGround ? 0 : 0.8)
    const T = (vy + Math.sqrt(vy * vy + 2 * g.gravity * (b.y - BALL_R))) / g.gravity
    const manual = dx * 5 + p.vx * 0.3 + keyDir * 1.5
    const assist = Math.abs(other.x - p.x) > 1.6 ? clamp((other.x - b.x) / T, -9.5, 9.5) : manual
    vx = manual * 0.35 + assist * 0.65
  }

  b.vx = vx
  b.vy = vy
  b.power = smash ? 1 : 0
  b.spin.y = (Math.random() < 0.5 ? -1 : 1) * (smash ? 14 : 4 + Math.random() * 4)
  b.spin.x = (Math.random() - 0.5) * (smash ? 12 : 5)

  // animação do jogador: o tipo vem do osso que tocou na bola
  p.hitKind = c.kind
  p.hitT = 0.3
  p.hitCd = HIT_CD
  if (smash) {
    g.hitStop = 0.07; g.shake = 0.5
    // a CPU adversária consegue (ou não) reagir a esta cortada
    other.ai.canDefend = Math.random() < DEFEND_CHANCE[g.diff]
  }

  g.emit({ type: 'hit', x: b.x, y: b.y, power: smash ? 1 : 0, player: p.id })

  if (fute && g.touches[p.team] > 3) {
    g.emit({ type: 'fault', team: p.team })
    awardPoint(g, (1 - p.team) as 0 | 1, `${g.touches[p.team]}º toque! Só valem 3 por lado`)
    return
  }

  // altinha: ventos a cada 10 toques
  if (!fute && g.combo > 0 && g.combo % 10 === 0) {
    g.wind.level = g.combo / 10
    g.wind.dir = Math.random() < 0.5 ? -1 : 1
    g.wind.base = Math.min(1.6 + g.wind.level * 0.9, 8)
    g.gravity = GRAVITY * (1 + Math.min(g.wind.level * 0.05, 0.4))
    g.emit({ type: 'wind', level: g.wind.level, dir: g.wind.dir })
  }
  g.emit({ type: 'hud' })
}

function netCollide(g: Game) {
  const b = g.ball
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
    b.power = 0
    if (-vn > 1.2) g.emit({ type: 'net', x: b.x, y: b.y })
  }
}

function stepBall(g: Game, dt: number) {
  const b = g.ball
  const fute = isFute(g)

  b.vy -= g.gravity * dt
  if (!fute && g.phase === 'play') b.vx += windAx(g) * dt
  b.vx -= b.vx * 0.1 * dt
  b.x += b.vx * dt
  b.y += b.vy * dt

  if (fute && g.phase === 'play') netCollide(g)
  if (g.phase === 'play') {
    for (const p of g.players) playerCollide(g, p)
  }

  // areia
  if (b.y <= BALL_R) {
    b.y = BALL_R
    if (g.phase === 'play' && b.vy < 0) {
      g.emit({ type: 'land', x: b.x, y: 0, kind: 'ball', power: clamp(-b.vy / 14, 0.2, 1) })
      onBallLand(g)
    }
    if (b.vy < -1.5) {
      b.vy = -b.vy * 0.28
      b.vx *= 0.7
    } else b.vy = 0
    b.vx *= 1 - Math.min(1, 4 * dt)
    b.power = 0
  }
  // limite lateral frouxo
  if (b.x > 60) { b.x = 60; b.vx = 0 }
  if (b.x < -60) { b.x = -60; b.vx = 0 }

  b.power = Math.max(0, b.power - dt * (Math.hypot(b.vx, b.vy) < 11 ? 2.5 : 0.7))
  b.spin.y *= Math.exp(-1.2 * dt)
  b.spin.x *= Math.exp(-1.2 * dt)
}

function onBallLand(g: Game) {
  const b = g.ball
  if (!isFute(g)) {
    g.phase = 'point'
    g.phaseT = 0
    g.pointDur = 1.5
    g.altRecord = g.combo > g.best
    if (g.altRecord) g.best = g.combo
    g.emit({ type: 'altinhaEnd', combo: g.combo, best: g.best, record: g.altRecord })
    g.emit({ type: 'hud' })
    return
  }
  const side: 0 | 1 = b.x < 0 ? 0 : 1
  const inBounds = Math.abs(b.x) <= COURT.halfW + 0.15
  if (inBounds) {
    awardPoint(g, (1 - side) as 0 | 1, 'Bola na areia!')
  } else {
    const loser = g.lastTouch >= 0 ? g.lastTouch : g.server
    awardPoint(g, (1 - loser) as 0 | 1, 'Bola fora!')
  }
}

function awardPoint(g: Game, winner: 0 | 1, reason: string) {
  g.score[winner]++
  g.server = winner
  g.phase = 'point'
  g.phaseT = 0
  g.pointDur = 1.9
  g.pointWinner = winner
  g.reason = reason
  g.ball.power = 0
  const [a, b] = g.score
  if (Math.max(a, b) >= WIN_SCORE && Math.abs(a - b) >= 2) g.matchWinner = a > b ? 0 : 1
  g.emit({ type: 'point', winner, reason })
  g.emit({ type: 'hud' })
}

export function stepGame(g: Game, dt: number) {
  g.time += dt
  g.phaseT += dt
  g.shake = Math.max(0, g.shake - dt * 2.5)

  for (const p of g.players) {
    if (p.cpu) runAI(g, p, dt)
    updatePlayer(g, p, dt)
    updateAnim(g, p, dt)
  }

  if (g.phase === 'ready') {
    const b = g.ball
    const host = isFute(g) ? g.players[g.server] : g.players[0]
    b.x += (host.x - b.x) * Math.min(1, 6 * dt)
    b.y = 4.8 + Math.sin(g.time * 5) * 0.08
    b.vx = b.vy = 0
    b.spin.y = 2
    if (g.phaseT >= g.readyDur) {
      g.phase = 'play'
      g.phaseT = 0
      g.emit({ type: 'play' })
      g.emit({ type: 'hud' })
    }
    return
  }

  stepBall(g, dt)

  if (g.phase === 'point' && g.phaseT > g.pointDur) {
    if (!isFute(g)) {
      if (g.demo) startServe(g)
      else { g.phase = 'over'; g.phaseT = 0; g.emit({ type: 'hud' }) }
    } else if (g.matchWinner !== null) {
      if (g.demo) { g.score = [0, 0]; g.matchWinner = null; startServe(g) }
      else { g.phase = 'over'; g.phaseT = 0; g.emit({ type: 'over', winner: g.matchWinner }); g.emit({ type: 'hud' }) }
    } else startServe(g)
  }
}
