import { BALL_R, COURT, GRAVITY, RUN_ACC, RUN_V } from './constants'
import type { AIState, Ball, Difficulty, Game, Player } from './types'

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const randn = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.75

interface Cfg { speed: number; react: number; err: number; smash: number; set: number }
const CFG: Record<Difficulty, Cfg> = {
  easy: { speed: 0.72, react: 0.2, err: 0.8, smash: 0.3, set: 0.3 },
  normal: { speed: 0.9, react: 0.11, err: 0.4, smash: 0.6, set: 0.6 },
  hard: { speed: 1, react: 0.05, err: 0.12, smash: 0.85, set: 0.8 },
}

/** altura (centro da bola) em que a CPU quer encontrar a bola para cada fundamento */
const STYLE_Y = { head: 1.15, chest: 1.3, foot: 0.72 }
/** quanto à frente do corpo fica o osso de contato (testa / tórax / peito do pé) */
const STYLE_OFF = { head: 0.15, chest: 0.2, foot: 0.74 }
/** instante (desde o início do Shark Attack) em que o pé chicoteia a bola */
const SHARK_STRIKE_T = 0.32

function pickStyle(levantada: boolean): AIState['style'] {
  const r = Math.random()
  // levantada: peito é o fundamento clássico; passe: mistura cabeça/chapa/peito
  if (levantada) return r < 0.5 ? 'chest' : r < 0.75 ? 'foot' : 'head'
  return r < 0.45 ? 'head' : r < 0.75 ? 'foot' : 'chest'
}

/** Prevê o instante e o X em que a bola alcança a altura `y` (descendo). */
export function predict(b: Ball, G: number, y: number): { t: number; x: number } | null {
  const disc = b.vy * b.vy + 2 * G * (b.y - y)
  if (disc < 0) return null
  const t = (b.vy + Math.sqrt(disc)) / G
  if (t < 0) return null
  return { t, x: b.x + b.vx * t }
}

export function runAI(g: Game, p: Player, dt: number) {
  const cfg = CFG[g.diff]
  const ai = p.ai
  const inp = p.input
  p.speedMul = cfg.speed
  inp.left = inp.right = inp.jump = false

  ai.timer -= dt
  if (ai.timer <= 0) {
    ai.timer = cfg.react * (0.7 + Math.random() * 0.6)
    if (g.mode.startsWith('fute')) thinkFute(g, p, cfg)
    else thinkAltinha(g, p, cfg)
  }

  // movimento até o alvo (com previsão de frenagem)
  const dx = ai.targetX - p.x
  const stop = (p.vx * Math.abs(p.vx)) / (2 * RUN_ACC * 1.25)
  const err = dx - stop
  if (err > 0.08) inp.right = true
  else if (err < -0.08) inp.left = true

  if (g.phase !== 'play') return
  const b = g.ball
  const rdx = b.x - p.x

  if (g.mode.startsWith('fute')) {
    if (!ai.mine) return
    if (ai.plan === 'smash') {
      // dispara para que o chicote do pé (≈0,3 s após o salto) encontre a bola
      const tau = SHARK_STRIKE_T
      const fx = (b.x + b.vx * tau - p.x) * p.face
      const fy = b.y + b.vy * tau - 0.5 * g.gravity * tau * tau
      if (fx > -0.15 && fx < 1.35 && fy > 1.8 && fy < 3.2 && p.attackCd <= 0 && p.attackT < 0) inp.attack = true
      else if (b.y < 1.9 && b.vy < 0 && Math.abs(rdx) < 1.6) ai.plan = 'send'
    } else if (ai.style === 'head' && p.onGround && b.vy < 2 && b.y > 2.1 && b.y < 4.8 && Math.abs(rdx) < 1.4) inp.jump = true
  } else {
    if (!ai.mine) return
    if (ai.style === 'head' && p.onGround && b.vy < 2 && b.y > 2.1 && b.y < 4.8 && Math.abs(rdx) < 1.3) inp.jump = true
  }
}

function thinkFute(g: Game, p: Player, cfg: Cfg) {
  const ai = p.ai
  const b = g.ball
  const dir = p.team === 0 ? 1 : -1
  const home = -dir * 4.4

  if (g.phase === 'ready') {
    ai.mine = g.server === p.team
    ai.targetX = ai.mine ? b.x : home
    return
  }
  if (g.phase !== 'play') { ai.mine = false; ai.targetX = home; return }

  const land = predict(b, g.gravity, BALL_R)
  if (!land) { ai.mine = false; ai.targetX = home; return }
  const xg = land.x
  const mySide = xg * dir < 0.3
  const outBack = Math.abs(xg) > COURT.halfW + 0.6
  ai.mine = mySide && !outBack
  if (!ai.mine) { ai.targetX = home; return }

  if (ai.planSerial !== g.touchSerial) {
    ai.planSerial = g.touchSerial
    const tc = g.lastTouch === p.team ? g.touches[p.team] : 0
    if (tc >= 3) ai.plan = 'send'
    else if (tc === 0) ai.plan = Math.random() < cfg.set ? 'set' : 'send'
    else ai.plan = Math.random() < cfg.smash ? 'smash' : 'send'
    if (tc === 2 && ai.plan === 'set') ai.plan = 'send'
    ai.style = pickStyle(ai.plan === 'set')
    ai.err = randn() * cfg.err
    ai.planLand = ai.plan === 'set' ? -dir * (2.2 + Math.random() * 1.0) : dir * (2.5 + Math.random() * 4.5)
  }

  const iy = ai.plan === 'smash' ? 2.5 : STYLE_Y[ai.style]
  const pr = predict(b, g.gravity, iy)
  const px = pr ? pr.x : xg
  if (ai.plan === 'smash') {
    ai.targetX = px - dir * 0.75 + ai.err * 0.5
  } else {
    // posiciona o osso planejado (pé, tórax ou testa) sob a trajetória da bola;
    // a direção do toque é resolvida em hitBall a partir de ai.planLand
    ai.targetX = px - dir * STYLE_OFF[ai.style] + ai.err * 0.35
  }
}

function thinkAltinha(g: Game, p: Player, cfg: Cfg) {
  const ai = p.ai
  const b = g.ball
  const human = g.players[1 - p.id]
  const idle = clamp(human.x + (human.x > 0 ? -5.5 : 5.5), -8, 8)

  if (g.phase !== 'play') { ai.mine = false; ai.targetX = g.phase === 'ready' ? idle : p.x; return }

  const land = predict(b, g.gravity, BALL_R)
  if (!land) { ai.mine = false; ai.targetX = idle; return }
  const xg = land.x
  const mine = Math.abs(xg - p.x) < Math.abs(xg - human.x) - (ai.mine ? -0.6 : 0.3)
  if (ai.planSerial !== g.touchSerial) { ai.planSerial = g.touchSerial; ai.err = randn() * cfg.err * 0.6; ai.style = pickStyle(true) }
  ai.mine = mine
  if (!mine) { ai.targetX = idle; return }
  const pr = predict(b, g.gravity, STYLE_Y[ai.style])
  const f = (pr ? pr.x : xg) >= p.x ? 1 : -1
  ai.targetX = (pr ? pr.x : xg) - f * STYLE_OFF[ai.style] + ai.err * 0.4
}

export { GRAVITY, RUN_V }
