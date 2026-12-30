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
import { BALL_R, BLOCK, COURT, GRAVITY, NET_GAP, RUN_ACC, RUN_V, SHARK_STRIKE_T, ULTIMATE, SHARK_Y, WINDOW } from './constants'
import { SIZE } from './rig'
import { ballAt, canTouch, clamp, formation, gapZ, inCourt, partnerOf, predict, teamDir } from './geom'
import type { AIState, Difficulty, Game, HumanChoice, Input, Player } from './types'

export { predict }

const randn = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.75

interface Cfg { speed: number; react: number; err: number; smash: number; set: number }
const CFG: Record<Difficulty, Cfg> = {
  easy: { speed: 0.72, react: 0.2, err: 0.8, smash: 0.5, set: 0.72 },
  normal: { speed: 0.9, react: 0.11, err: 0.4, smash: 0.82, set: 0.88 },
  hard: { speed: 1, react: 0.05, err: 0.12, smash: 0.92, set: 0.93 },
  ultimate: { speed: 1.12, react: 0.02, err: 0.04, smash: 1, set: 0.97 },
}
/** parceiro do humano: joga como um bom companheiro, independente da dificuldade */
const MATE_CFG: Cfg = { speed: 0.97, react: 0.07, err: 0.18, smash: 0.7, set: 0.92 }

/** altura (centro da bola) em que a CPU quer encontrar a bola para cada fundamento */
export const STYLE_Y = { head: 1.15 * SIZE, chest: 1.3 * SIZE, foot: 0.72 * SIZE }
/** quanto à frente do corpo fica o osso de contato (testa / tórax / peito do pé) */
const STYLE_OFF = { head: 0.15, chest: 0.2, foot: 0.74 }
/** ataque de cabeça: bola no centro ≈ 2,9 m quando a cabeça chega perto do ápice (≈0,3 s após o pulo) */
const HEADER_T = 0.32
const HEADER_Y = 2.52 + 1.9 * (SIZE - 1)

function pickStyle(levantada: boolean): AIState['style'] {
  const r = Math.random()
  // levantada: peito é o fundamento clássico; passe: mistura cabeça/chapa/peito
  if (levantada) return r < 0.5 ? 'chest' : r < 0.75 ? 'foot' : 'head'
  return r < 0.45 ? 'head' : r < 0.75 ? 'foot' : 'chest'
}

const cfgOf = (g: Game, p: Player) => (g.players.some((q) => q.team === p.team && q.pad >= 0) ? MATE_CFG : CFG[g.diff])

/** rival no nível Ultimate (o parceiro do humano joga como sempre) */
export const ultimate = (g: Game, p: Player) => g.diff === 'ultimate' && !g.players.some((q) => q.team === p.team && q.pad >= 0)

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

  steer(p, inp)
  // não leu o ataque: fica pregado na areia (antes corria certo e a bola passava por dentro dele)
  if (g.phase === 'play' && !ai.canDefend && g.lastTouch === 1 - p.team && g.lastAttack !== 'none' && g.lastAttack !== 'bloqueio' && g.ball.power > 0.3) inp.mx = inp.mz = 0

  // bloqueio: sobe junto com o atacante adversário (o pé do Shark chega na rede quando
  // a bola atacada passa por ela)
  if (g.phase === 'play' && ai.block && !ai.mine && g.lastTouch === 1 - p.team && g.lastAttack === 'none' &&
    p.onGround && p.attackCd <= 0 && p.attackT < 0 &&
    Math.abs(p.x) < BLOCK.netDist) {
    for (const q of g.players) {
      if (q.team === p.team || Math.abs(q.x) > 3.2 || Math.abs(q.z - p.z) > 1.3) continue
      const t = q.attackT >= 0 ? q.attackT : q.jumpT
      if (t >= BLOCK.jump[0] && t < BLOCK.jump[1]) {
        if (g.rules.shark) inp.attack = true
        else { inp.jump = true; p.blockHigh = true } // sem Shark: bloqueio com o salto
        break
      }
    }
  }

  if (g.phase !== 'play' || !ai.mine) return
  triggers(g, p, inp)
}

/** movimento até ai.target (com previsão de frenagem nos dois eixos) */
function steer(p: Player, inp: Input) {
  const ai = p.ai
  const A = RUN_ACC * 1.25
  const ex = ai.targetX - p.x - (p.vx * Math.abs(p.vx)) / (2 * A)
  const ez = ai.targetZ - p.z - (p.vz * Math.abs(p.vz)) / (2 * A)
  const el = Math.hypot(ex, ez)
  if (el > 0.08) {
    const k = Math.min(1, el * 3) / el
    inp.mx = ex * k
    inp.mz = ez * k
  }
}

/** gatilhos do plano atual na hora certa: pulo da cabeçada e salto do Shark */
function triggers(g: Game, p: Player, inp: Input) {
  const ai = p.ai
  const b = g.ball
  const rd = Math.hypot(b.x - p.x, b.z - p.z)

  if (g.mode.startsWith('fute')) {
    if (ai.plan === 'smash') {
      // dispara para que o chicote do pé (≈0,3 s após o salto) encontre a bola
      const f = ballAt(b, g.gravity, SHARK_STRIKE_T)
      const fx = (f.x - p.x) * p.face
      const fz = f.z - p.z
      if (fx > -0.15 && fx < 1.35 && Math.abs(fz) < 0.55 && f.y > SHARK_Y - 0.45 && f.y < SHARK_Y + 0.2 && p.attackCd <= 0 && p.attackT < 0) inp.attack = true
      else if (b.y < 1.9 && b.vy < 0 && rd < 1.6) ai.plan = 'send'
    } else if (ai.plan === 'header') {
      // pula para que a cabeça encontre a bola perto do ápice do pulo
      const f = ballAt(b, g.gravity, HEADER_T)
      const d = Math.hypot(f.x - p.x, f.z - p.z)
      if (p.onGround && d < 0.6 && f.y > HEADER_Y - 0.35 && f.y < HEADER_Y + 0.12) inp.jump = true
      else if (b.y < 2.4 && b.vy < 0 && rd < 1.6 && p.onGround) { ai.plan = 'send'; ai.style = 'head' }
    } // (passe e devolução de cabeça saem do chão: ninguém pula para passar a bola)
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
  // quadra oficial (18 m): as posições de fundo recuam junto
  const K = COURT.halfW / 8, big = g.rules.side > 2
  const spot = () => { const s = formation(g, p); go(s.x, s.z) }

  if (g.phase === 'ready') {
    ai.mine = g.server === p.team && g.serverId === p.id
    if (ai.mine) go(b.x - dir * 0.25, b.z)
    else if (big) spot()
    else if (g.server === p.team) go(-dir * 2.6, p.z)
    else go(-dir * 5.0 * K, side * 2.2)
    return
  }
  const home = () => (big ? spot() : go(-dir * 4.6 * K, side * 2.2))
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
    if (big) {
      // times maiores: quem vai receber o próximo toque se aproxima; os outros guardam a formação
      const r = g.players[g.recv[p.team]], tc = g.lastTouch === p.team ? g.touches[p.team] : 0
      if (r && tc < 2 && partnerOf(g, r)?.id === p.id && Math.hypot(p.x - land.x, p.z - land.z) > 1.2) go(-dir * (tc === 1 ? 3.4 : 4.3), clamp(p.z * 0.8, -lim, lim))
      else {
        spot()
        // quem não pode tocar sai de baixo da bola
        if (!canTouch(g, p) && Math.hypot(ai.targetX - land.x, ai.targetZ - land.z) < 2.2) ai.targetZ = land.z + (land.z > 0 ? -2.4 : 2.4)
      }
      return
    }
    if (!canTouch(g, p)) {
      if (g.touches[p.team] === 1) {
        // QUEM RECEBE ATACA: depois de receber, espera no fundo, na própria faixa e longe
        // do levantador; quando a levantada sobe (bola vira "minha"), corre até a rede
        const zl = Math.abs(p.z - land.z) < 2 ? land.z + (p.z >= land.z ? 2 : -2) : p.z
        go(-dir * 4.8 * K, clamp(zl, -lim, lim))
      } else {
        // levantou para o parceiro atacar: fica no meio, cobrindo — mas longe de onde a
        // levantada cai (senão a bola desce nele: dois toques seguidos)
        let cx = -dir * 3.6, cz = clamp(land.z * 0.3, -lim, lim)
        if (Math.hypot(cx - land.x, cz - land.z) < 2.4) {
          cx = -dir * 5.4
          cz = clamp(land.z + (p.z >= land.z ? 2.2 : -2.2), -lim, lim)
        }
        go(cx, cz)
      }
      return
    }
    // o parceiro vai receber: este será o levantador; espera a ~4–5 m da rede, no meio,
    // onde o passe da recepção chega
    const oz = land.z > 0 ? -1 : 1
    go(-dir * 4.3, clamp(land.z + oz * 2.4, -lim, lim))
    return
  }

  // pedido de bola do humano parceiro (vale para este toque)
  const boss = big ? g.players.find((q) => q.team === p.team && q.id !== p.id && q.pad >= 0) ?? null : mate && mate.pad >= 0 ? mate : null
  const caller = boss && boss.callSerial === g.touchSerial && boss.call !== 'none' ? boss : null
  const callKey = caller ? `${g.touchSerial}:${caller.call}` : ''
  if (ai.planSerial !== g.touchSerial || ai.callSeen !== callKey) {
    ai.planSerial = g.touchSerial
    ai.callSeen = callKey
    ai.shot = 'normal'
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
    if (boss && !serve && tc < 2) ai.plan = 'set'
    // parte dos ataques sai de cabeça em vez de Shark (a cabeçada é mais segura)
    if (ai.plan === 'smash' && (!g.rules.shark || Math.random() < 0.55)) ai.plan = 'header'
    // regra antiga: a primeira bola não pode passar direto
    if (!serve && ai.plan === 'send' && mate && tc + 1 < g.rules.minTouches) ai.plan = 'set'
    // LARGADA: com alguém do outro lado colado na rede (bloqueio), às vezes tira curtinho
    const blocker = g.players.some((q) => q.team !== p.team && !q.out && Math.abs(q.x) < BLOCK.netDist + 0.3)
    if ((ai.plan === 'smash' || ai.plan === 'header') && blocker && Math.random() < (ultimate(g, p) ? ULTIMATE.soft : 0.4)) { ai.plan = 'send'; ai.shot = 'soft' }
    // levantada (2º toque) é de peito, como no jogo profissional
    ai.style = ai.plan === 'header' ? 'head' : ai.plan === 'set' && tc === 1 ? 'chest' : pickStyle(ai.plan === 'set')
    ai.err = randn() * cfg.err
    if (ai.plan === 'set' && mate) {
      // 1º toque: passe alto para o meio (4–5 m da rede), onde está o levantador;
      // 2º: levantada alta colada na rede para quem recebeu atacar
      const lev = tc === 1
      ai.planLand = -dir * (lev ? 2.1 : 4.3)
      ai.planLandZ = clamp(mate.z, -COURT.halfD + 0.6, COURT.halfD - 0.6) * (lev ? 0.85 : 0.7)
    } else {
      ai.planLand = dir * (2.5 + Math.random() * 4.5) * K
      ai.planLandZ = gapZ(g, p.team, 1.2)
    }
    if (ai.shot === 'soft') ai.planLand = dir * (1 + Math.random() * 0.5)
    if (caller && !serve) applyCall(g, p, caller, tc, nearNet)
  }

  chase(g, p)
}

/** posiciona o jogador para o fundamento planejado (ai.target) */
function chase(g: Game, p: Player) {
  const ai = p.ai
  const b = g.ball
  const dir = teamDir(p.team)
  const go = (x: number, z: number) => { ai.targetX = x; ai.targetZ = z }
  const land = predict(b, g.gravity, BALL_R)
  if (!land) return
  const iy = ai.plan === 'smash' ? SHARK_Y : ai.plan === 'header' ? HEADER_Y : STYLE_Y[ai.style]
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
    const pb = g.rules.side > 2 ? predict(b, g.gravity, 2.6) : null
    const closer = pb ? !g.players.some((q) => q.team === p.team && q.id !== p.id && q.pad < 0 && Math.hypot(q.x + dir, q.z - pb.z) < Math.hypot(p.x + dir, p.z - pb.z)) : !mate || Math.abs(p.x) < Math.abs(mate.x) || (Math.abs(p.x) === Math.abs(mate.x) && p.slot === 0)
    const chance = g.players.some((q) => q.team === p.team && q.pad >= 0) ? BLOCK.mate : BLOCK.chance[g.diff]
    ai.block = closer && Math.random() < chance
  }
  if (!ai.block) return false
  // levantada perto da rede do lado de lá: é ali que o ataque vai sair
  const pr = predict(b, g.gravity, 2.6)
  if (!pr || Math.abs(pr.x) > 3) return false
  ai.targetX = -dir * (NET_GAP.body + 0.05)
  ai.targetZ = clamp(pr.z, -COURT.halfD + 0.5, COURT.halfD - 0.5)
  return true
}

export { GRAVITY, RUN_V }

/**
 * Humano assistido (estilo arcade de vôlei de praia): o jogador escolhe O QUE fazer
 * apertando antes da bola chegar e o atleta corre e executa NA HORA CERTA.
 *  - TOCAR (✕): passe no 1º e no 2º toque, ataque no 3º ou com a bola na rede (Shark perto da rede,
 *    bola forte para o outro lado longe dela)
 *  - COLOCAR (□): o único que levanta, no 1º ou no 2º toque; no 3º, cabeçada colocada
 *  - DEVOLVER (○): manda para o outro lado de primeira / de segunda
 * Escreve em p.input o movimento e os gatilhos (pulo / Shark); a mira vem de p.aimX/aimZ.
 */
export function assistHuman(g: Game, p: Player, choice: HumanChoice) {
  const ai = p.ai
  const inp = p.input
  inp.mx = inp.mz = 0
  inp.jump = false
  if (ai.planSerial !== g.touchSerial || ai.choice !== choice) {
    ai.planSerial = g.touchSerial
    ai.choice = choice
    const mate = partnerOf(g, p)
    const tc = g.lastTouch === p.team ? g.touches[p.team] : 0
    const high = predict(g.ball, g.gravity, 2.5)
    const nearNet = !!high && Math.abs(high.x) < 2.8
    // bola levantada para você (3º toque, ou 2º colado na rede) = ataque; senão, recepção
    const atk = tc >= 2 || !mate || (tc === 1 && nearNet && choice !== 'place')
    // janela do jogo de referência: o ataque precisa do botão ≥ 0,58 s antes do golpe (correr
    // e saltar); mais tarde o atleta não sobe e devolve de manchete
    const late = atk && choice !== 'send' && !!high && high.t < WINDOW.attackLead
    if (late) { ai.plan = 'send'; ai.shot = p.short ? 'soft' : 'normal' }
    else if (atk) {
      if (choice === 'touch') { ai.plan = nearNet ? (g.rules.shark ? 'smash' : 'header') : 'send'; ai.shot = 'strong' }
      else if (choice === 'place') { ai.plan = nearNet ? 'header' : 'send'; ai.shot = 'placed' }
      else { ai.plan = 'send'; ai.shot = 'soft' }
      if (p.short && ai.plan === 'send') ai.shot = 'soft' // longe da rede ou tarde demais para saltar: curto vira largada
    } else {
      const pass = choice === 'send' && (tc + 1 >= g.rules.minTouches || !mate)
      ai.plan = pass ? 'send' : 'set'
      ai.shot = choice === 'send' ? 'strong' : 'normal'
    }
    ai.style = ai.plan === 'header' ? 'head' : ai.plan === 'set' && tc === 1 ? 'chest' : pickStyle(ai.plan === 'set')
    ai.err = randn() * 0.1
  }
  chase(g, p)
  steer(p, inp)
  triggers(g, p, inp)
}

/**
 * Bloqueio do humano: apertou TOCAR colado na rede com a bola do outro lado. O salto sai
 * junto com o atacante adversário (mesma conta da CPU). true = saltar agora.
 */
export function blockNow(g: Game, p: Player) {
  for (const q of g.players) {
    if (q.team === p.team || Math.abs(q.x) > 3.2 || Math.abs(q.z - p.z) > 1.6) continue
    const t = q.attackT >= 0 ? q.attackT : q.jumpT
    if (t >= BLOCK.jump[0] && t < BLOCK.jump[1]) return true
  }
  return false
}

/**
 * Pedir a bola: o humano aperta um botão quando a bola é do parceiro CPU.
 *  - parceiro vai passar/levantar: TOCAR = levanta perto da rede · COLOCAR = levanta mais
 *    atrás · DEVOLVER = manda direto
 *  - parceiro vai atacar: o botão escolhe o golpe (forte / colocado / largada) e a mira
 *    do humano escolhe o lado
 */
function applyCall(g: Game, p: Player, h: Player, tc: number, nearNet: boolean) {
  const ai = p.ai
  const dir = teamDir(p.team)
  const lim = COURT.halfD - 0.5
  const side = Math.abs(h.callAimZ) > 0.2 ? clamp(h.callAimZ * 3.4, -lim, lim) : gapZ(g, p.team, 1.2)
  if (tc >= 2 || (tc === 1 && nearNet)) {
    if (h.call === 'touch') { ai.plan = nearNet ? (g.rules.shark ? 'smash' : 'header') : 'send'; ai.shot = 'strong'; ai.planLand = dir * (4 + Math.random() * 2) }
    else if (h.call === 'place') { ai.plan = nearNet ? 'header' : 'send'; ai.shot = 'placed'; ai.planLand = dir * (3 + Math.random() * 2.5) }
    else { ai.plan = 'send'; ai.shot = 'soft'; ai.planLand = dir * (1 + Math.random() * 0.5) }
    ai.planLandZ = side
    ai.style = ai.plan === 'header' ? 'head' : pickStyle(false)
  } else if (h.call === 'send' && tc + 1 >= g.rules.minTouches) {
    ai.plan = 'send'; ai.shot = 'strong'
    ai.planLand = dir * (4 + Math.random() * 2.5); ai.planLandZ = side
    ai.style = pickStyle(false)
  } else {
    // levantada para o humano: perto da rede (TOCAR) ou mais atrás (COLOCAR)
    ai.plan = 'set'
    const lz = COURT.halfD - 0.6
    const tx = -dir * (h.call === 'touch' ? 2.1 : 3.2)
    let tz = clamp(h.z, -lz, lz) * 0.85
    // a levantada nunca cai em cima de quem levanta (seria dois toques seguidos):
    // fica a pelo menos 2,2 m dele, abrindo para o lado do humano
    const dx = tx - p.x
    if (Math.hypot(dx, tz - p.z) < 2.2) {
      const sz = h.z >= p.z ? 1 : -1
      tz = clamp(p.z + sz * Math.sqrt(Math.max(0, 2.2 * 2.2 - dx * dx)), -lz, lz)
    }
    ai.planLand = tx
    ai.planLandZ = tz
    ai.style = 'chest'
  }
}
