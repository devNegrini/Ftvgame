/**
 * CPU do futevôlei 2×2.
 *
 * Cada time decide quem joga a bola (game.recv, calculado no motor a partir das
 * regras de toque). Quem não joga faz a cobertura:
 *  - bola no outro lado: os dois no fundo dividindo a largura;
 *  - parceiro vai receber: se aproxima da rede para levantar/atacar em seguida;
 *  - acabou de tocar (não pode tocar de novo): abre espaço para o parceiro.
 * Quem joga planeja o fundamento: passe (1º toque) → levantada (2º) → ataque (3º),
 * com chance de ataque de segunda quando a bola está alta perto da rede.
 */
import { BALL_R, BLOCK, COURT, GRAVITY, RUN_ACC, RUN_V } from './constants'
import { ballAt, canTouch, clamp, gapZ, inCourt, partnerOf, predict, teamDir } from './geom'
import type { AIState, Difficulty, Game, Player } from './types'

export { predict }

const randn = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.75

interface Cfg { speed: number; react: number; err: number; smash: number; set: number }
const CFG: Record<Difficulty, Cfg> = {
  easy: { speed: 0.72, react: 0.2, err: 0.8, smash: 0.3, set: 0.55 },
  normal: { speed: 0.9, react: 0.11, err: 0.4, smash: 0.6, set: 0.75 },
  hard: { speed: 1, react: 0.05, err: 0.12, smash: 0.85, set: 0.9 },
}
/** parceiro do humano: joga como um bom companheiro, independente da dificuldade */
const MATE_CFG: Cfg = { speed: 0.97, react: 0.07, err: 0.18, smash: 0.7, set: 0.92 }

/** altura (centro da bola) em que a CPU quer encontrar a bola para cada fundamento */
const STYLE_Y = { head: 1.15, chest: 1.3, foot: 0.72 }
/** quanto à frente do corpo fica o osso de contato (testa / tórax / peito do pé) */
const STYLE_OFF = { head: 0.15, chest: 0.2, foot: 0.74 }
/** instante (desde o início do Shark Attack) em que o pé chicoteia a bola */
const SHARK_STRIKE_T = 0.32
/** ataque de cabeça: bola no centro ≈ 3,7 m quando a cabeça chega perto do ápice (≈0,3 s após o pulo) */
const HEADER_T = 0.3
const HEADER_Y = 3.7

function pickStyle(levantada: boolean): AIState['style'] {
  const r = Math.random()
  // levantada: peito é o fundamento clássico; passe: mistura cabeça/chapa/peito
  if (levantada) return r < 0.5 ? 'chest' : r < 0.75 ? 'foot' : 'head'
  return r < 0.45 ? 'head' : r < 0.75 ? 'foot' : 'chest'
}

const cfgOf = (g: Game, p: Player) => (p.pad >= 0 ? MATE_CFG : CFG[g.diff])

export function runAI(g: Game, p: Player, dt: number) {
  const cfg = cfgOf(g, p)
  const ai = p.ai
  const inp = p.input
  p.speedMul = cfg.speed
  inp.mx = inp.mz = 0
  inp.jump = false

  ai.timer -= dt
  if (ai.timer <= 0) {
    ai.timer = cfg.react * (0.7 + Math.random() * 0.6)
    thinkFute(g, p, cfg)
  }

  // movimento até o alvo (com previsão de frenagem nos dois eixos)
  const A = RUN_ACC * 1.25
  const ex = ai.targetX - p.x - (p.vx * Math.abs(p.vx)) / (2 * A)
  const ez = ai.targetZ - p.z - (p.vz * Math.abs(p.vz)) / (2 * A)
  const el = Math.hypot(ex, ez)
  if (el > 0.08) {
    const k = Math.min(1, el * 3) / el
    inp.mx = ex * k
    inp.mz = ez * k
  }

  // bloqueio: sobe junto com o atacante adversário (o pé do Shark chega na rede quando
  // a bola atacada passa por ela)
  if (g.phase === 'play' && ai.block && !ai.mine && g.lastTouch === 1 - p.team && g.lastAttack === 'none' &&
    p.onGround && p.attackCd <= 0 && p.attackT < 0 &&
    Math.abs(p.x) < BLOCK.netDist) {
    for (const q of g.players) {
      if (q.team === p.team || Math.abs(q.x) > 3.2 || Math.abs(q.z - p.z) > 1.3) continue
      const t = q.attackT >= 0 ? q.attackT : q.jumpT
      if (t >= 0.06 && t < 0.13) { inp.attack = true; break }
    }
  }

  if (g.phase !== 'play' || !ai.mine) return
  const b = g.ball
  const rd = Math.hypot(b.x - p.x, b.z - p.z)

  if (g.mode.startsWith('fute')) {
    if (ai.plan === 'smash') {
      // dispara para que o chicote do pé (≈0,3 s após o salto) encontre a bola
      const f = ballAt(b, g.gravity, SHARK_STRIKE_T)
      const fx = (f.x - p.x) * p.face
      const fz = f.z - p.z
      if (fx > -0.15 && fx < 1.35 && Math.abs(fz) < 0.55 && f.y > 1.8 && f.y < 3.2 && p.attackCd <= 0 && p.attackT < 0) inp.attack = true
      else if (b.y < 1.9 && b.vy < 0 && rd < 1.6) ai.plan = 'send'
    } else if (ai.plan === 'header') {
      // pula para que a cabeça encontre a bola perto do ápice do pulo
      const f = ballAt(b, g.gravity, HEADER_T)
      const d = Math.hypot(f.x - p.x, f.z - p.z)
      if (p.onGround && d < 0.6 && f.y > HEADER_Y - 0.45 && f.y < HEADER_Y + 0.55) inp.jump = true
      else if (b.y < 2.6 && b.vy < 0 && rd < 1.6 && p.onGround) { ai.plan = 'send'; ai.style = 'head' }
    } else if (ai.style === 'head' && p.onGround && b.vy < 2 && b.y > 2.1 && b.y < 4.8 && rd < 1.4) inp.jump = true
  } else if (ai.style === 'head' && p.onGround && b.vy < 2 && b.y > 2.1 && b.y < 4.8 && rd < 1.3) inp.jump = true
}

function thinkFute(g: Game, p: Player, cfg: Cfg) {
  const ai = p.ai
  const b = g.ball
  const dir = teamDir(p.team)
  const mate = partnerOf(g, p)
  // lado da largura que cada um cobre (quem está mais em +Z fica com +Z)
  const side = mate ? (p.z > mate.z || (p.z === mate.z && p.slot === 0) ? 1 : -1) : 0
  const go = (x: number, z: number) => { ai.targetX = x; ai.targetZ = z }

  if (g.phase === 'ready') {
    ai.mine = g.server === p.team && g.serverId === p.id
    if (ai.mine) go(b.x - dir * 0.25, b.z)
    else if (g.server === p.team) go(-dir * 2.6, p.z)
    else go(-dir * 5.0, side * 2.2)
    return
  }
  const home = () => go(-dir * 4.6, side * 2.2)
  if (g.phase !== 'play') { ai.mine = false; home(); return }

  const land = predict(b, g.gravity, BALL_R)
  if (!land) { ai.mine = false; home(); return }

  // bola do adversário claramente fora: deixa cair
  const out = g.lastTouch !== p.team && !inCourt(land.x, land.z, 0.6)
  ai.mine = g.recv[p.team] === p.id && !out

  if (!ai.mine) {
    const comingMine = land.x * dir < 0.3
    if (!comingMine) {
      if (planBlock(g, p, mate)) return
      home()
      return
    }
    const lim = COURT.halfD - 0.5
    if (!canTouch(g, p)) {
      if (g.touches[p.team] === 1) {
        // QUEM RECEBE ATACA: depois de receber, espera no fundo, na própria faixa e longe
        // do levantador; quando a levantada sobe (bola vira "minha"), corre até a rede
        const zl = Math.abs(p.z - land.z) < 2 ? land.z + (p.z >= land.z ? 2 : -2) : p.z
        go(-dir * 4.8, clamp(zl, -lim, lim))
      } else {
        // levantou para o parceiro atacar: fica no meio, cobrindo
        go(-dir * 3.6, clamp(land.z * 0.3, -lim, lim))
      }
      return
    }
    // o parceiro vai receber: este será o levantador; espera a ~4–5 m da rede, no meio,
    // onde o passe da recepção chega
    const oz = land.z > 0 ? -1 : 1
    go(-dir * 4.3, clamp(land.z + oz * 2.4, -lim, lim))
    return
  }

  if (ai.planSerial !== g.touchSerial) {
    ai.planSerial = g.touchSerial
    const tc = g.lastTouch === p.team ? g.touches[p.team] : 0
    const high = predict(b, g.gravity, 2.5)
    const nearNet = !!high && Math.abs(high.x) < 2.6
    const r = Math.random()
    const serve = g.server === p.team && g.rallyHits === 0
    if (serve) ai.plan = 'send'
    else if (!mate) ai.plan = tc >= 2 ? (nearNet && r < cfg.smash ? 'smash' : 'send') : 'send'
    else if (tc >= 2) ai.plan = nearNet && r < cfg.smash ? 'smash' : 'send'
    else if (tc === 1) ai.plan = r < cfg.set ? 'set' : nearNet && Math.random() < cfg.smash ? 'smash' : 'send'
    else ai.plan = r < 0.92 ? 'set' : 'send'
    // parceiro do humano: recebeu (1º toque) → passa para o humano; humano passou
    // (2º toque) → levanta para o humano atacar; humano levantou (3º) → ataca
    if (mate && mate.pad >= 0 && !serve && tc < 2) ai.plan = 'set'
    // parte dos ataques sai de cabeça em vez de Shark (a cabeçada é mais segura)
    if (ai.plan === 'smash' && Math.random() < 0.55) ai.plan = 'header'
    // levantada (2º toque) é de peito, como no jogo profissional
    ai.style = ai.plan === 'header' ? 'head' : ai.plan === 'set' && tc === 1 ? 'chest' : pickStyle(ai.plan === 'set')
    ai.err = randn() * cfg.err
    if (ai.plan === 'set' && mate) {
      // 1º toque: passe alto para o meio (4–5 m da rede), onde está o levantador;
      // 2º: levantada alta colada na rede para quem recebeu atacar
      const lev = tc === 1
      ai.planLand = -dir * (lev ? 1.4 : 4.3)
      ai.planLandZ = clamp(mate.z, -COURT.halfD + 0.6, COURT.halfD - 0.6) * (lev ? 0.85 : 0.7)
    } else {
      ai.planLand = dir * (2.5 + Math.random() * 4.5)
      ai.planLandZ = gapZ(g, p.team, 1.2)
    }
  }

  const iy = ai.plan === 'smash' ? 2.5 : ai.plan === 'header' ? HEADER_Y : STYLE_Y[ai.style]
  const pr = predict(b, g.gravity, iy) ?? land
  if (ai.plan === 'smash') {
    go(pr.x - dir * 0.75 + ai.err * 0.5, pr.z + ai.err * 0.3)
  } else if (ai.plan === 'header') {
    go(pr.x - dir * 0.12 + ai.err * 0.3, pr.z + ai.err * 0.3)
  } else {
    // posiciona o osso planejado (pé, tórax ou testa) sob a trajetória da bola,
    // com o corpo virado para de onde ela vem
    const hs = Math.hypot(b.vx, b.vz)
    const fx = hs > 1.2 ? -b.vx / hs : dir
    const fz = hs > 1.2 ? -b.vz / hs : 0
    const off = STYLE_OFF[ai.style]
    go(pr.x - fx * off + ai.err * 0.35, pr.z - fz * off + ai.err * 0.35)
  }
}

/**
 * Bloqueio: com a bola do lado adversário já tocada (passe/levantada), um jogador do
 * time — o mais perto da rede — pode ir bloquear (chance pela dificuldade). Fica colado
 * na rede, na frente de onde a levantada vai cair; o parceiro cobre o fundo.
 */
function planBlock(g: Game, p: Player, mate: Player | null) {
  const ai = p.ai
  const b = g.ball
  const dir = teamDir(p.team)
  const oppTouched = g.lastTouch === 1 - p.team && g.touches[1 - p.team] >= 1 && g.rallyHits > 1
  if (!oppTouched || g.lastAttack !== 'none') { ai.block = false; return false }
  if (ai.blockSerial !== g.touchSerial) {
    ai.blockSerial = g.touchSerial
    const closer = !mate || Math.abs(p.x) < Math.abs(mate.x) || (Math.abs(p.x) === Math.abs(mate.x) && p.slot === 0)
    const chance = p.pad >= 0 ? BLOCK.mate : BLOCK.chance[g.diff]
    ai.block = closer && Math.random() < chance
  }
  if (!ai.block) return false
  // levantada perto da rede do lado de lá: é ali que o ataque vai sair
  const pr = predict(b, g.gravity, 2.6)
  if (!pr || Math.abs(pr.x) > 3) return false
  ai.targetX = -dir * 0.85
  ai.targetZ = clamp(pr.z, -COURT.halfD + 0.5, COURT.halfD - 0.5)
  return true
}

export { GRAVITY, RUN_V }
