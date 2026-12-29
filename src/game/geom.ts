/**
 * Utilitários compartilhados por motor, IA, biomecânica e câmera
 * (sem DOM/React: roda em Node).
 */
import { BALL_DRAG, BALL_R, COURT, LINE_W } from './constants'
import type { Ball, Game, Player } from './types'

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
export const isFuteMode = (g: Game) => g.mode.startsWith('fute')
/** sentido da rede no eixo X para o time */
/**
 * Lados da quadra: sem troca, o time 0 fica à esquerda (ataca para +X). As duplas viram a
 * quadra a cada terço do set (sides.flip), e tudo que depende do lado lê teamDir.
 */
export const sides = { flip: false }
export const teamDir = (team: number) => ((team === 0) !== sides.flip ? 1 : -1)

/** diferença angular em (−π, π] */
export function angDiff(a: number, b: number) {
  let d = (a - b) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d <= -Math.PI) d += Math.PI * 2
  return d
}

/** deslocamento horizontal da bola em t segundos (arrasto linear) */
export const dragDist = (v: number, t: number) => (v * (1 - Math.exp(-BALL_DRAG * t))) / BALL_DRAG

/**
 * Vento: aceleração horizontal constante sobre a bola (m/s²), atualizada pelo motor a cada passo.
 * Com arrasto k e aceleração a: v(t) = a/k + (v0 − a/k)·e^(−kt).
 */
export const WIND = { ax: 0, az: 0 }
/** quanto o vento (m/s) empurra a bola (m/s² por m/s) */
export const WIND_K = 0.45
/** deslocamento horizontal em t segundos com arrasto e vento */
export const windDist = (v: number, a: number, t: number) => dragDist(v - a / BALL_DRAG, t) + (a / BALL_DRAG) * t

/** de onde a bola sai voando e em quanto tempo (encostada num jogador, ela ainda vai sair) */
const free = { x: 0, y: 0, z: 0, left: 0 }
function origin(b: Ball) {
  const h = b.hold
  free.x = h ? h.x1 : b.x; free.y = h ? h.y1 : b.y; free.z = h ? h.z1 : b.z
  free.left = h ? Math.max(0, h.tin + h.tout - h.t) : 0
  return free
}

/** Instante e posição (X/Z) em que a bola, descendo, alcança a altura `y`. */
export function predict(b: Ball, G: number, y: number): { t: number; x: number; z: number } | null {
  const o = origin(b)
  const disc = b.vy * b.vy + 2 * G * (o.y - y)
  if (disc < 0) return null
  const t = (b.vy + Math.sqrt(disc)) / G
  if (t < 0) return null
  return { t: t + o.left, x: o.x + windDist(b.vx, WIND.ax, t), z: o.z + windDist(b.vz, WIND.az, t) }
}

/** posição da bola daqui a t segundos (sem colisões) */
export function ballAt(b: Ball, G: number, t: number) {
  const o = origin(b)
  t = Math.max(0, t - o.left)
  return { x: o.x + windDist(b.vx, WIND.ax, t), y: o.y + b.vy * t - 0.5 * G * t * t, z: o.z + windDist(b.vz, WIND.az, t) }
}

/**
 * Distância (m) da borda da bola à borda de fora da fita, vista de cima: positiva = caiu fora sem
 * encostar na linha; zero ou negativa = dentro (tocar a linha vale).
 */
export function lineGap(x: number, z: number) {
  const dx = Math.abs(x) - COURT.halfW - LINE_W / 2, dz = Math.abs(z) - COURT.halfD - LINE_W / 2
  return (dx > 0 && dz > 0 ? Math.hypot(dx, dz) : Math.max(dx, dz)) - BALL_R
}

export function inCourt(x: number, z: number, margin?: number) {
  if (margin === undefined) return lineGap(x, z) <= 0
  return Math.abs(x) <= COURT.halfW + margin && Math.abs(z) <= COURT.halfD + margin
}

/** parceiro (futevôlei) ou o outro jogador (altinha) */
export function partnerOf(g: Game, p: Player): Player | null {
  if (isFuteMode(g)) return g.rules.side > 2 ? nextMate(g, p) : g.players.find((q) => q.team === p.team && q.id !== p.id) ?? null
  return g.players.find((q) => q.id !== p.id) ?? null
}

/**
 * Times maiores: para quem p joga a próxima bola. A levantada (2º toque) procura o humano, que
 * assim ataca bastante mesmo com cinco companheiros; o passe vai para quem está mais perto do meio.
 */
function nextMate(g: Game, p: Player): Player | null {
  const tc = g.lastTouch === p.team ? g.touches[p.team] : 0
  const x = -teamDir(p.team) * (tc === 1 ? 2.4 : 4.3)
  let best: Player | null = null, bestD = Infinity
  for (const q of g.players) {
    if (q.team !== p.team || q.id === p.id || q.out) continue
    const d = Math.hypot(q.x - x, q.z * 0.5) + (q.pad >= 0 ? (tc === 1 ? -9 : 9) : 0)
    if (d < bestD) { bestD = d; best = q }
  }
  return best
}

/** lugar de cada um na formação dos times de 4: dois na rede, dois no fundo */
export function formation(g: Game, p: Player) {
  const k = COURT.halfW / 8, dir = teamDir(p.team)
  const F = [[2.9, 2.2], [5.9, -2.2], [2.9, -2.2], [5.9, 2.2]]
  const [x, z] = F[p.slot] ?? F[0]
  return { x: -dir * x * k, z: z * dir }
}

export const teamPlayers = (g: Game, team: number) => g.players.filter((q) => q.team === team)

/**
 * Regras de toque do futevôlei 2×2 (para a IA e o controle automático):
 *  - ninguém toca duas vezes seguidas;
 *  - no máximo 3 toques por time;
 *  - o saque tem que passar a rede direto (o time que sacou não toca até a bola cruzar).
 */
export function canTouch(g: Game, p: Player) {
  if (!isFuteMode(g)) return true
  if (g.lastTouch === p.team && g.lastPlayer === p.id) return false
  if (g.lastTouch === p.team && g.touches[p.team] >= 3) return false
  if (g.server === p.team && g.rallyHits > 0 && !g.crossed) return false
  return true
}

/**
 * Para onde o corpo do jogador deve olhar (yaw: frente = (sin, cos) no plano X/Z):
 *  - bola perto e vindo para ele: encara de onde a bola vem (limitado a ±70° da rede no futevôlei);
 *  - correndo: olha para onde corre;
 *  - parado: encara a rede (futevôlei) ou a bola (altinha).
 */
export function desiredYaw(g: Game, p: Player, cur: number): number {
  const b = g.ball
  const fute = isFuteMode(g)
  const netYaw = p.face === 1 ? Math.PI / 2 : -Math.PI / 2
  const dx = b.x - p.x, dz = b.z - p.z
  const dist = Math.hypot(dx, dz)
  const around = (y: number, c: number, lim: number) => c + clamp(angDiff(y, c), -lim, lim)

  if (p.attackT >= 0) return netYaw
  if (g.phase === 'play' && dist < 5) {
    const coming = !fute || b.x * p.face < 0.3 || b.vx * p.face < 0
    if (coming) {
      const hs = Math.hypot(b.vx, b.vz)
      // a bola que ele mesmo tocou está indo embora: acompanha com o corpo
      const mine = fute && g.lastPlayer === p.id && g.lastTouch === p.team
      let y = hs > 1.2 && !mine ? Math.atan2(-b.vx, -b.vz) : dist > 0.4 ? Math.atan2(dx, dz) : cur
      if (fute) y = around(y, netYaw, 1.2)
      return y
    }
  }
  const sp = Math.hypot(p.vx, p.vz)
  if (sp > 1.8 && p.onGround) return Math.atan2(p.vx, p.vz)
  if (fute) return netYaw
  return dist > 0.5 ? Math.atan2(dx, dz) : cur
}

/** escolhe uma faixa da largura longe dos adversários (ataque no "buraco") */
export function gapZ(g: Game, team: number, jitter = 0.6) {
  const opp = teamPlayers(g, 1 - team)
  let best = 0, bestD = -1
  for (const z of [-3.4, -1.8, 0, 1.8, 3.4]) {
    const d = Math.min(...opp.map((q) => Math.abs(q.z - z))) + Math.random() * jitter
    if (d > bestD) { bestD = d; best = z }
  }
  return best
}
