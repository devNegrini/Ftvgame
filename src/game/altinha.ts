/**
 * Altinha: roda de 4 na areia, sem rede e sem adversário. O quarteto mantém a bola no alto e faz
 * manobras, no formato dos torneios: apresentação com tempo, valor por manobra (cheio só na primeira
 * vez, e cada vez menos ao repetir) e desconto a cada queda.
 *
 * O jogador escolhe o toque antes de a bola chegar (segura e solta perto do contato, como no resto do
 * jogo) e o atleta se coloca e executa:
 *  - TOCAR: toque seguro (chapa, coxa, peito ou cabeça, conforme a bola) · bola alta: corte de cabeça
 *  - LEVANTAR: bola alta para um companheiro atacar
 *  - MANOBRA: letra ou, com o direcional, voleio (lados) e escorpião (baixo); na bola alta também
 *    bicicleta (sem direcional) e Shark Attack (cima)
 * O direcional escolhe para quem vai a bola (nas manobras ele escolhe a manobra).
 */
import { BALL_DRAG, BALL_R, GAME_SPEED } from './constants'
import { WIND, angDiff, clamp, predict } from './geom'
import { CONTACT, TRICKS, clipY, samplePose, type TrickId } from './manobras'
import type { Ball, Game, Player, ReleaseGrade } from './types'

export const ALT = {
  /** duração da apresentação (s) e raio da roda (m) */
  time: 120, radius: 2.55,
  /** câmera da roda: giro em volta do eixo Y (o direcional das manobras usa a mesma base) */
  orbit: 0.3,
  gravity: 13, run: 5.8, acc: 32,
  /** soltar o botão até tantos segundos antes do contato */
  perfect: 0.24, good: 0.55,
  /** desconto da queda e bônus a cada 10 toques sem cair */
  fall: 5, bonus: 5,
}

type Dir = 'nada' | 'cima' | 'lado' | 'baixo'
interface Plan { trick: TrickId; k: 0 | 1; target: number; lift: boolean; tc: number; x: number; y: number; z: number; yaw: number; locked: boolean }
interface Clip { trick: TrickId; k: 0 | 1; at: number; yaw: number }

export interface AltState {
  /** tempo restante da apresentação */
  left: number
  score: number
  streak: number
  best: number
  falls: number
  touches: number
  /** quantas vezes o humano e os companheiros já fizeram cada manobra (repetida vale cada vez menos) */
  done: Map<TrickId, number>
  cpuDone: Map<TrickId, number>
  perfects: number
  /** quem recebe a bola (−1 = ninguém) e o que ela é */
  recv: number
  high: boolean
  attack: boolean
  /** toque seguro que combina com esta bola */
  safe: TrickId
  /** companheiro para quem o humano está mirando (−1 = nenhum) */
  aim: number
  plan: Plan | null
  clips: (Clip | null)[]
  homes: { x: number; z: number }[]
  /** companheiro não chegou a tempo de defender (ataque ruim) */
  miss: boolean
  sinceHuman: number
  last: { player: number; trick: TrickId; pts: number; grade: ReleaseGrade; novo: boolean; at: number } | null
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const pick = <T,>(l: readonly T[]) => l[Math.floor(Math.random() * l.length)]
/** valor da manobra depois de feita `times` vezes: cheio, metade, um terço… (nunca menos de 2) */
export const worth = (id: TrickId, times: number) => (TRICKS[id].pts < 5 ? TRICKS[id].pts : Math.max(2, Math.round(TRICKS[id].pts / (1 + times))))
const RING = [0, 2, 1, 3] // o parceiro do J1 fica ao lado dele

export function newAlt(): AltState {
  const homes: AltState['homes'] = []
  RING.forEach((id, i) => {
    const a = ALT.orbit - Math.PI / 4 + (i * Math.PI) / 2
    homes[id] = { x: Math.sin(a) * ALT.radius, z: Math.cos(a) * ALT.radius }
  })
  return {
    left: ALT.time, score: 0, streak: 0, best: 0, falls: 0, touches: 0, done: new Map(), cpuDone: new Map(), perfects: 0,
    recv: -1, high: false, attack: false, safe: 'chapa', aim: -1, plan: null, clips: [null, null, null, null], homes, miss: false, sinceHuman: 0, last: null,
  }
}

const isHuman = (p: Player) => p.pad >= 0
/** ocupado (deitado ou se levantando) quando a bola chegaria */
const busy = (g: Game, s: AltState, id: number, t: number) => { const c = s.clips[id]; return !!c && c.at + TRICKS[c.trick].tail > g.time + t }

/** começa (ou recomeça depois de uma queda): a bola desce sobre um companheiro, que põe em jogo */
export function startAltinha(g: Game) {
  const s = (g.alt ??= newAlt())
  g.gravity = ALT.gravity
  g.phase = 'play'; g.phaseT = 0
  g.lastTouch = -1; g.lastPlayer = -1; g.lastAttack = 'none'; g.serve.stage = 'done'
  s.plan = null; s.miss = false; s.streak = 0; s.sinceHuman = 0
  for (const p of g.players) {
    if (s.touches === 0) { p.x = s.homes[p.id].x; p.z = s.homes[p.id].z; p.anim.ang = Math.atan2(-p.x, -p.z); s.clips[p.id] = null }
    p.vx = p.vz = 0; p.intent = 'none'; p.charge = 0; p.charging = false
  }
  const opts = g.players.filter((p) => !isHuman(p))
  const p = opts.length ? pick(opts) : g.players[0]
  const h = s.homes[p.id], b = g.ball
  b.x = h.x * 0.75; b.z = h.z * 0.75; b.y = 5.2; b.vx = b.vz = 0; b.vy = 1; b.power = 0
  b.spin = { x: 0, y: 2, z: 0 }
  receive(g, s, p.id, false, false)
  g.emit({ type: 'play' })
  g.emit({ type: 'hud' })
}

/** a bola passa a ser de `id`: escolhe o toque seguro que combina com ela e, na CPU, o que vai fazer */
function receive(g: Game, s: AltState, id: number, high: boolean, attack: boolean) {
  g.touchSerial++
  s.recv = id; s.high = high; s.attack = attack; s.plan = null; s.aim = -1
  if (id < 0) return
  const top = apex(g.ball, g.gravity)
  const fit = (['chapa', 'chapa', 'coxa', 'peito', 'cabeca'] as TrickId[]).filter((t) => CONTACT[t][0].y < top - 0.25)
  s.safe = attack || !fit.length ? 'chapa' : pick(fit)
  const p = g.players[id]
  p.intent = 'none'; p.releaseAt = -1
  if (!isHuman(p)) s.plan = cpuPlan(g, s, p)
}

const apex = (b: Ball, G: number) => (b.vy > 0 ? b.y + (b.vy * b.vy) / (2 * G) : b.y)

function newPlan(g: Game, trick: TrickId, target: number, lift: boolean): Plan {
  // perna do lado da bola que vem; o resto é preenchido em aimPlan
  return { trick, k: Math.random() < 0.5 ? 0 : 1, target, lift, tc: g.time + 9, x: 0, y: 0, z: 0, yaw: 0, locked: false }
}

function cpuPlan(g: Game, s: AltState, p: Player): Plan {
  const human = g.players.find(isHuman)
  const eta = 1.3
  const mates = g.players.filter((q) => q.id !== p.id && !busy(g, s, q.id, eta))
  let target = mates.length ? pick(mates).id : (p.id + 2) % 4
  let trick = s.safe, lift = false
  const r = Math.random()
  if (s.high && r < 0.72) trick = feasible(g, pick(['corte', 'shark', 'bike', 'voleio', 'escorpiao'] as TrickId[])) ?? s.safe
  else if (!s.high && !s.attack) { if (r < 0.26) lift = true; else if (r < 0.36) trick = 'letra' }
  // o humano participa bastante: metade das bolas, e nunca fica três toques sem jogar
  if (human && human.id !== p.id && !busy(g, s, human.id, eta)) {
    const want = TRICKS[trick].attack ? 0.4 : lift ? 0.65 : 0.5
    if (s.sinceHuman >= 2 || Math.random() < want) target = human.id
  }
  return newPlan(g, trick, target, lift)
}

/** a bola ainda desce pela altura desta manobra com tempo de fazê-la? */
function feasible(g: Game, t: TrickId): TrickId | null {
  const pr = predict(g.ball, g.gravity, CONTACT[t][0].y)
  // o que já está planejado continua valendo até o movimento começar
  return pr && pr.t > TRICKS[t].lead * (g.alt?.plan?.trick === t ? 0.6 : 1) ? t : null
}

/** calcula onde e quando o toque acontece e para onde o corpo aponta */
function aimPlan(g: Game, s: AltState, pl: Plan) {
  const tr = TRICKS[pl.trick]
  const c = CONTACT[pl.trick][pl.k]
  const pr = predict(g.ball, g.gravity, c.y)
  if (!pr) return false
  const to = s.homes[pl.target]
  const yaw = Math.atan2(to.x - pr.x, to.z - pr.z) + (tr.yaw ?? 0) * (pl.k === 0 ? 1 : -1)
  const cs = Math.cos(yaw), sn = Math.sin(yaw)
  pl.tc = g.time + pr.t
  pl.yaw = yaw
  // o atleta fica onde o osso do contato encontra a bola
  pl.x = pr.x - (c.x * cs + c.z * sn)
  pl.z = pr.z - (-c.x * sn + c.z * cs)
  pl.y = c.y
  return true
}

/** direcional do humano na tela da roda */
function stick(p: Player): Dir {
  const sx = p.aimX * Math.cos(ALT.orbit) - p.aimZ * Math.sin(ALT.orbit)
  const sy = -p.aimX * Math.sin(ALT.orbit) - p.aimZ * Math.cos(ALT.orbit)
  if (Math.hypot(sx, sy) < 0.35) return 'nada'
  return Math.abs(sx) > Math.abs(sy) ? 'lado' : sy > 0 ? 'cima' : 'baixo'
}

/** companheiro na direção do direcional; sem direção, o que está em frente (ou o mais livre) */
function mateFor(g: Game, s: AltState, p: Player, useStick: boolean) {
  const free = g.players.filter((q) => q.id !== p.id && !busy(g, s, q.id, 1.2))
  const list = free.length ? free : g.players.filter((q) => q.id !== p.id)
  const on = useStick && Math.hypot(p.aimX, p.aimZ) > 0.35
  const dx = on ? p.aimX : -p.x, dz = on ? p.aimZ : -p.z
  let best = list[0].id, bd = -Infinity
  for (const q of list) {
    const ex = s.homes[q.id].x - p.x, ez = s.homes[q.id].z - p.z
    const d = (ex * dx + ez * dz) / (Math.hypot(ex, ez) || 1)
    if (d > bd) { bd = d; best = q.id }
  }
  return best
}

/** manobra que o direcional pede nesta bola (sem tempo ou altura para ela: a mais próxima que dá) */
export function trickFor(g: Game, p: Player): TrickId {
  const s = g.alt!
  const d = stick(p)
  const wish: TrickId[] = d === 'lado' ? ['voleio', 'letra'] : d === 'baixo' ? ['escorpiao', 'letra'] : s.high ? (d === 'cima' ? ['shark', 'corte', 'letra'] : ['bike', 'voleio', 'letra']) : ['letra']
  return wish.find((t) => feasible(g, t)) ?? s.safe
}

/** lê os botões do humano e monta (ou troca) o plano dele até o movimento começar */
function humanInput(g: Game, s: AltState, p: Player, dt: number) {
  const pad = g.pads[p.pad]
  const touch = pad.attack, place = pad.pass, trick = pad.send
  const any = touch || place || trick
  pad.attack = pad.pass = pad.send = pad.short = false
  const held = pad.hold || pad.jump
  p.aimX = pad.mx; p.aimZ = pad.mz
  if (any) { p.charge = 0; p.charging = true; p.releaseAt = -1 }
  if (p.charging) { if (held) p.charge = Math.min(1, p.charge + dt / 0.85); else p.charging = false }
  if (!held && (p.holdOn || (any && p.releaseAt < 0))) p.releaseAt = g.time
  p.holdOn = held
  if (s.recv !== p.id || g.phase !== 'play') { if (!any) return; p.intent = 'none'; return }
  if (any && !s.plan?.locked) { p.intent = touch ? 'touch' : place ? 'place' : 'send'; p.intentSerial = g.touchSerial; p.intentAt = g.time }
  if (s.plan?.locked) return
  s.aim = mateFor(g, s, p, p.intent !== 'send')
  if (p.intent === 'none') return
  const want: TrickId = p.intent === 'send' ? trickFor(g, p) : p.intent === 'touch' && s.high && feasible(g, 'corte') ? 'corte' : s.safe
  const lift = p.intent === 'place'
  if (!s.plan || s.plan.trick !== want) s.plan = newPlan(g, want, s.aim, lift)
  s.plan.target = s.aim; s.plan.lift = lift
}

/** qualidade do toque pela hora em que o botão foi solto */
function gradeOf(g: Game, p: Player): ReleaseGrade {
  if (p.holdOn) return 'held'
  const d = g.time - p.releaseAt
  return p.releaseAt < 0 ? 'normal' : d <= ALT.perfect ? 'perfect' : d <= ALT.good ? 'good' : 'normal'
}

/** velocidade para a bola passar por (tx, ty, tz) em T segundos (com arrasto e vento) */
function launch(b: Ball, G: number, tx: number, ty: number, tz: number, T: number) {
  const k = BALL_DRAG / (1 - Math.exp(-BALL_DRAG * T))
  const f = (d: number, a: number) => a / BALL_DRAG + (d - (a / BALL_DRAG) * T) * k
  b.vx = f(tx - b.x, WIND.ax); b.vz = f(tz - b.z, WIND.az)
  b.vy = (ty - b.y + 0.5 * G * T * T) / T
}
/** tempo de voo subindo até `top` e descendo até `ty` */
const flight = (y: number, top: number, ty: number, G: number) => Math.sqrt((2 * Math.max(0.05, top - y)) / G) + Math.sqrt((2 * Math.max(0.05, top - ty)) / G)

/** o contato: pontua e manda a bola */
function touchBall(g: Game, s: AltState, p: Player, pl: Plan) {
  const b = g.ball, tr = TRICKS[pl.trick], human = isHuman(p)
  const grade: ReleaseGrade = human ? gradeOf(g, p) : Math.random() < 0.3 ? 'perfect' : 'good'
  const defended = s.attack
  s.touches++; s.streak++; s.best = Math.max(s.best, s.streak)
  s.sinceHuman = human ? 0 : s.sinceHuman + 1
  if (human && grade === 'perfect') s.perfects++

  // manobra segurando até o contato (ou solta cedo demais, às vezes) espirra para fora da roda
  const big = tr.pts >= 5
  const failed = human && big && (grade === 'held' ? Math.random() < 0.6 : grade === 'normal' ? Math.random() < 0.15 : false)
  const set = human ? s.done : s.cpuDone
  const times = set.get(tr.id) ?? 0
  const novo = !failed && !times && big
  let pts = worth(tr.id, times)
  if (defended) pts += 2
  if (!human && big) pts /= 2 // a nota maior é a das suas manobras
  pts = failed ? 0 : Math.max(1, Math.round(pts * (grade === 'perfect' ? 1.5 : grade === 'good' ? 1 : 0.6)))
  if (!failed && big) set.set(tr.id, times + 1)
  if (s.streak % 10 === 0) pts += ALT.bonus
  s.score += pts
  s.last = { player: p.id, trick: tr.id, pts, grade, novo, at: g.time }

  const G = g.gravity
  let next = pl.target
  if (failed) {
    const a = Math.atan2(p.x, p.z) + rnd(-0.6, 0.6)
    launch(b, G, p.x + Math.sin(a) * 3, BALL_R, p.z + Math.cos(a) * 3, 0.9)
    next = -1
  } else {
    const h = s.homes[next]
    const e = (grade === 'held' ? 1 : grade === 'normal' ? 0.55 : grade === 'good' ? 0.3 : 0.12)
    const tx = h.x * 0.86 + rnd(-e, e), tz = h.z * 0.86 + rnd(-e, e)
    if (tr.attack) launch(b, G, tx, 0.75, tz, tr.id === 'bike' || tr.id === 'voleio' ? 0.95 : 0.82)
    else {
      // a roda acelera um pouco conforme a sequência cresce
      const top = pl.lift ? 4.8 : Math.max(b.y + 0.7, 3.15 - 0.5 * Math.min(1, s.streak / 40))
      launch(b, G, tx, 1.1, tz, flight(b.y, top, 1.1, G))
    }
  }
  b.power = tr.attack && !failed ? 0.55 : 0
  b.spin.y = rnd(-6, 6); b.spin.x = rnd(-4, 4)
  g.lastTouch = p.team; g.lastPlayer = p.id; g.lastTouchT = g.time
  if (tr.pts >= 10) { g.hitStop = grade === 'perfect' ? 0.07 : 0.04; g.shake = 0.25 }
  p.intent = 'none'; p.charging = false
  receive(g, s, next, pl.lift && !failed, !!tr.attack && !failed)
  // ataque mal tocado do humano: o companheiro às vezes não chega
  s.miss = human && !!tr.attack && next >= 0 && !isHuman(g.players[next]) && Math.random() < (grade === 'perfect' ? 0 : grade === 'good' ? 0.05 : 0.22)
  g.emit({ type: 'hit', x: b.x, y: b.y, z: b.z, power: b.power, player: p.id })
  g.emit({ type: 'manobra', player: p.id, trick: tr.id, pts, grade, novo })
  if (tr.jump) g.emit({ type: 'land', x: p.x, y: 0, z: p.z, kind: 'player', power: 0.2 })
  g.hooks.alt?.(g, 'toque')
}

function fall(g: Game, s: AltState) {
  s.falls++
  s.score = Math.max(0, s.score - ALT.fall)
  s.plan = null; s.recv = -1; s.aim = -1
  g.phase = 'point'; g.phaseT = 0; g.pointDur = 1.5; g.pointWinner = null
  g.lastLand = { x: g.ball.x, z: g.ball.z }
  g.ball.power = 0
  g.hooks.alt?.(g, 'queda')
  g.emit({ type: 'hud' })
}

/** anda até (x, z) com aceleração limitada; `v` = velocidade máxima */
function walk(p: Player, x: number, z: number, v: number, dt: number) {
  const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz)
  const want = d < 0.04 ? 0 : Math.min(v, d * 7)
  let ax = (d ? (dx / d) * want : 0) - p.vx, az = (d ? (dz / d) * want : 0) - p.vz
  const a = Math.hypot(ax, az), st = ALT.acc * dt
  if (a > st) { ax *= st / a; az *= st / a }
  p.vx += ax; p.vz += az
  p.x += p.vx * dt; p.z += p.vz * dt
}

export function stepAltinha(g: Game, dt: number) {
  const s = g.alt!, b = g.ball
  if (g.phase !== 'over' && s.left > 0 && g.matchWinner === null) {
    const sec = Math.ceil(s.left)
    s.left = Math.max(0, s.left - dt / GAME_SPEED) // relógio de verdade, não o do ritmo do jogo
    if (Math.ceil(s.left) !== sec) g.hooks.alt?.(g, 'tempo')
    if (s.left <= 0) {
      g.phase = 'point'; g.phaseT = 0; g.pointDur = 1.2; g.matchWinner = 0; g.pointWinner = null
      s.recv = -1; s.plan = null; s.aim = -1
      g.hooks.alt?.(g, 'fim')
      g.emit({ type: 'hud' })
    }
  }
  for (const p of g.players) {
    p.hitCd = 0; p.hitT = 0; p.attackT = -1
    if (isHuman(p)) humanInput(g, s, p, dt)
    p.assist = isHuman(p) && s.recv === p.id ? 1 : 0
  }

  // plano de quem recebe
  let pl = s.plan
  const rp = s.recv >= 0 ? g.players[s.recv] : null
  if (rp && pl && !pl.locked && !s.miss) {
    if (!aimPlan(g, s, pl)) { pl.trick = 'chapa'; if (!aimPlan(g, s, pl)) pl = s.plan = null }
    if (pl && pl.tc - g.time <= TRICKS[pl.trick].lead) {
      const left = pl.tc - g.time
      // apertou tarde: sem tempo para o movimento, tenta a chapa de emergência
      if (left < TRICKS[pl.trick].lead * 0.55 && pl.trick !== 'chapa') { pl.trick = 'chapa'; pl.lift = false; if (!aimPlan(g, s, pl)) pl = s.plan = null }
      if (pl && pl.tc - g.time > 0.05 && pl.tc - g.time <= TRICKS[pl.trick].lead) {
        pl.locked = true
        s.clips[rp.id] = { trick: pl.trick, k: pl.k, at: pl.tc, yaw: pl.yaw }
        if (TRICKS[pl.trick].jump) g.emit({ type: 'jump', x: rp.x, z: rp.z })
      }
    }
  }

  // jogadores
  for (const p of g.players) {
    const c = s.clips[p.id], over = p.anim.over
    const t = c ? g.time + dt - c.at : 0
    const mine = p.id === s.recv && pl
    if (mine && pl!.locked) {
      // desliza para chegar exatamente no ponto no instante do contato
      const left = Math.max(dt, pl!.tc - g.time)
      const vx = (pl!.x - p.x) / left, vz = (pl!.z - p.z) / left
      const kk = Math.min(1, (left < 0.12 ? 60 : 16) * dt)
      p.vx += (vx - p.vx) * kk; p.vz += (vz - p.vz) * kk
      p.x += p.vx * dt; p.z += p.vz * dt
    } else if (mine) walk(p, pl!.x, pl!.z, ALT.run, dt)
    else if (c && t < TRICKS[c.trick].tail - 0.25) { p.vx *= 1 - Math.min(1, 9 * dt); p.vz *= 1 - Math.min(1, 9 * dt); p.x += p.vx * dt; p.z += p.vz * dt }
    else {
      // na roda: acompanha a bola com passinhos, sem sair do lugar; quem recebe já vai para baixo dela
      const h = s.homes[p.id]
      let x = h.x + clamp((b.x - h.x) * 0.06, -0.25, 0.25), z = h.z + clamp((b.z - h.z) * 0.06, -0.25, 0.25)
      if (p.id === s.recv && !s.miss) {
        const pr = predict(b, g.gravity, 1)
        if (pr) { const l = Math.hypot(pr.x, pr.z) || 1; x = pr.x + (pr.x / l) * 0.35; z = pr.z + (pr.z / l) * 0.35 }
      }
      walk(p, x, z, p.id === s.recv ? ALT.run : 2.6, dt)
    }
    // corpo: durante a manobra aponta para o alvo dela; senão, olha a bola
    const look = c && t < TRICKS[c.trick].tail - 0.3 ? c.yaw : mine && pl!.tc - g.time < 0.75 ? pl!.yaw : Math.atan2(b.x - p.x, b.z - p.z)
    over.yaw = Math.hypot(b.x - p.x, b.z - p.z) < 0.5 && !c && !mine ? p.anim.ang : p.anim.ang + angDiff(look, p.anim.ang)
    if (c && t >= TRICKS[c.trick].tail) { s.clips[p.id] = null; over.w = 0; p.y = 0; p.onGround = true } else if (c) {
      over.w = samplePose(c.trick, c.k, t, over.pose)
      p.y = clipY(TRICKS[c.trick], t)
      if (!p.onGround && p.y <= 0 && t > 0) g.emit({ type: 'land', x: p.x, y: 0, z: p.z, kind: 'player', power: 0.5 })
      p.onGround = p.y <= 0
    } else { over.w = 0; p.y = 0; p.onGround = true }
  }
}

/** bola da altinha: voa, é tocada no instante combinado e cai */
export function stepAltBall(g: Game, dt: number) {
  const s = g.alt!, b = g.ball, pl = s.plan
  if (g.phase === 'play' && pl?.locked && s.recv >= 0 && g.time >= pl.tc) { touchBall(g, s, g.players[s.recv], pl); return }
  if (b.y <= BALL_R + 0.01 && b.vy < 0 && g.phase === 'play') fall(g, s)
  if (g.phase === 'point' && g.phaseT > g.pointDur) {
    if (g.matchWinner !== null) { g.phase = 'over'; g.phaseT = 0; g.emit({ type: 'over', winner: 0 }); g.emit({ type: 'hud' }) } else startAltinha(g)
  }
  void dt
}
