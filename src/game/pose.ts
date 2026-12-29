/**
 * Biomecânica procedural: escolhe a ação (corrida, peito, chapa, cabeçada,
 * Shark Attack, aterrissagem), monta a pose-alvo, suaviza com damp e atualiza
 * o rig do jogador, lendo as posições mundiais dos pontos de contato.
 * Sem DOM/React: roda dentro do passo fixo do motor (e em Node).
 */
import * as THREE from 'three'
import { ATTACK_DUR, BLOCK, CHARGE, COURT, FALL, NET_GAP, RUN_V, SERVE, SHARK_STRIKE_T, SHARK_Y, STRIKE, TOUCH } from './constants'
import { BONE, HIPS_Y, RIG_SCALE, SIZE, applyPose, copyPose, createRig, lerpPose, newPose, setArm, setLeg, springPose, type Pose } from './rig'
import { angDiff, ballAt, desiredYaw, teamDir } from './geom'
import { cadence, newGait, reachArm, reachLeg, stepGait, type GaitIn } from './gait'
import type { Action, Anim, Game, Player, Vec3 } from './types'

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const smooth = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t) }
const ramp = (v: number, a: number, b: number) => smooth((v - a) / (b - a))
const v3 = (): Vec3 => ({ x: 0, y: 0, z: 0 })

/** distância horizontal em que o jogador começa a se preparar para a bola */
const REACH_X = 2.3

/** Linha do tempo do Shark Attack (segundos desde o início do ataque) */
export const SHARK_T = { tuck: 0.1, scissor: 0.21, hold: 0.27, whip: 0.37, end: 0.62 }

/**
 * Jeito de cada um: ritmo (rad/s) e tamanho do balanço na ponta dos pés, ginga de um lado para o outro, abertura dos
 * braços e da base, balanço dos braços na corrida, e se espera o saque de mãos nos joelhos ou quicando solto.
 */
export interface MoveStyle { bobF: number; bobA: number; swayF: number; swayA: number; arm: number; wide: number; swing: number; knees: boolean }
export const STYLES: Record<string, MoveStyle> = {
  bruninho: { bobF: 8.4, bobA: 1.4, swayF: 1.2, swayA: 1.2, arm: 1.12, wide: 0, swing: 1.08, knees: false },
  zeca: { bobF: 5.2, bobA: 0.6, swayF: 0.7, swayA: 0.9, arm: 0.86, wide: 0, swing: 0.86, knees: true },
  caua: { bobF: 6.2, bobA: 1.2, swayF: 1.7, swayA: 2.1, arm: 1.3, wide: 0.04, swing: 1.15, knees: true },
  taina: { bobF: 10, bobA: 1.3, swayF: 1.4, swayA: 0.9, arm: 0.95, wide: -0.02, swing: 1.05, knees: false },
  pedrao: { bobF: 5, bobA: 0.8, swayF: 0.8, swayA: 1.5, arm: 1.1, wide: 0.08, swing: 0.9, knees: true },
}
const STYLE_LIST = Object.values(STYLES)

export function createAnim(id: number): Anim {
  return {
    rig: createRig(), pose: newPose(), target: newPose(), vel: newPose(), angV: 0, touch: { tin: 0.04, tout: 0.07 },
    ang: id % 2 === 0 ? Math.PI / 2 : -Math.PI / 2, phase: id * 2.1, tilt: 0, lean: 0, ready: 0, over: { w: 0, yaw: null, pose: newPose() },
    falling: false, fall: -1, def: { t: -1, kind: 'passada', dir: 0, h: 0.4 }, guard: 0, wait: 0, split: 0, air: 0, landT: 0, gait: newGait(), style: STYLE_LIST[id % STYLE_LIST.length], knees: 0, gather: 0, hop: 0, load: 9, pass: { w: 0, x: 0, y: 0, z: 0 },
    action: 'none', actW: 0, reach: 0, kick: 0, z: 0,
    c: {
      toe: [v3(), v3()], instep: [v3(), v3()], knee: [v3(), v3()], hip: [v3(), v3()],
      chest: v3(), head: v3(), pelvis: v3(), neck: v3(), prevToe: v3(),
    },
  }
}

/* ------------------------------------------------------------------ */
/* Queda depois da bicicleta: deitado de costas na areia → sentado → de pé */

export const lieKey = (() => {
  const q = newPose()
  q.hipsY = 0.193 - HIPS_Y; q.hipsX = -1.45; q.spineX = 0.08; q.neckX = 0.5; q.headX = 0.1
  for (let i = 0; i < 2; i++) {
    setLeg(q, i, -0.25 - 0.15 * i, 0.12, 0, 0.35 + 0.4 * i, 0.3)
    setArm(q, i, -0.4, 1.15, 0, -0.3) // braços abertos na areia
  }
  return q
})()
export const sitKey = (() => {
  const q = newPose()
  q.hipsY = 0.243 - HIPS_Y; q.hipsX = -0.25; q.spineX = 0.35; q.neckX = -0.1
  for (let i = 0; i < 2; i++) {
    setLeg(q, i, -1.45, 0.1, 0, 0.5 + 0.6 * i, 0.2)
    setArm(q, i, 0.7, 0.35, 0, -0.1) // mãos atrás, apoiando para levantar
  }
  return q
})()

/** el = tempo desde a bicicleta (0 → CHARGE.downT) */
function downPose(q: Pose, el: number) {
  const T = CHARGE.downT
  const lie = ramp(el, 0, 0.22) * (1 - ramp(el, T * 0.55, T * 0.78))
  const sit = ramp(el, T * 0.45, T * 0.66) * (1 - ramp(el, T * 0.8, T))
  if (lie > 0) lerpPose(q, q, lieKey, lie)
  if (sit > 0) lerpPose(q, q, sitKey, sit)
}

/* ------------------------------------------------------------------ */
/* Poses-chave do Shark Attack (pré-calculadas para cada perna de ataque) */

function sharkKeys(k: number) {
  const o = 1 - k
  // Fase 1 – impulsão: joelho de ataque puxado para cima, perna de apoio estendida empurrando
  const tuck = newPose()
  tuck.hipsX = -0.12; tuck.spineX = 0.1; tuck.neckX = -0.2
  setLeg(tuck, k, -1.55, 0.1, 0.1, 1.85, 0.3)
  setLeg(tuck, o, 0.2, 0, 0, 0.12, 0.55)
  setArm(tuck, 0, -2.1, 0.25, 0, -0.3); setArm(tuck, 1, -2.1, 0.25, 0, -0.3)

  // Fase 2 – tesoura no ápice (final do CFB): o corpo vira de cabeça para baixo, a perna de ataque
  // sobe esticada acima da fita, a outra recolhe e um braço aponta para a areia, onde ele vai cair.
  // Os ângulos da perna de ataque mantêm o pé onde a hitbox espera (ver SHARK_STRIKE_T).
  const s = k === 0 ? 1 : -1
  const scissor = newPose()
  scissor.hipsX = -1.95; scissor.hipsZ = s * 0.5; scissor.hipsYaw = s * 0.35
  scissor.spineX = 0.18; scissor.spineY = s * 0.25; scissor.chestX = 0.1; scissor.neckX = 0.6; scissor.headX = 0.2
  setLeg(scissor, k, -1.058, -0.198, -0.514, 0.007, 0.9)
  setLeg(scissor, o, -0.35, 0.18, 0.1, 1.75, 0.45)
  setArm(scissor, k, -0.5, 1.5, 0.4, -0.35)
  setArm(scissor, o, -2.3, 0.7, 0.2, -0.15)

  // Fase 3a – chicote: a sola desce batendo para a frente e o tronco continua para trás, já caindo
  const whip = newPose()
  whip.hipsX = -1.45; whip.hipsZ = s * 0.42; whip.hipsYaw = -s * 0.1
  whip.spineX = 0.4; whip.spineY = -s * 0.2; whip.chestX = 0.18; whip.neckX = 0.5
  setLeg(whip, k, 0.169, -0.276, -0.352, 0.217, 0.9)
  setLeg(whip, o, -0.75, 0.2, 0.1, 1.2, 0.35)
  setArm(whip, k, -0.9, 1.0, 0.2, -0.6)
  setArm(whip, o, -0.5, 1.0, 0.1, -0.1)

  // Fase 3b – recompõe o corpo para aterrissar de pé, joelhos prontos para flexionar
  const land = newPose()
  land.hipsY = -0.04; land.spineX = 0.18; land.neckX = 0.05
  setLeg(land, k, -0.45, 0.05, 0, 0.8, 0.25)
  setLeg(land, o, -0.4, 0.05, 0, 0.75, 0.25)
  setArm(land, 0, -0.7, 0.6, 0, -0.4); setArm(land, 1, -0.7, 0.6, 0, -0.4)
  return { tuck, scissor, whip, land }
}
export const SHARK = [sharkKeys(0), sharkKeys(1)]

/* ------------------------------------------------------------------ */
/* No chão: poses apoiadas na areia (a altura do quadril é medida no rig) */

const plantRig = createRig()
const pv = new THREE.Vector3()
/** desce ou sobe o quadril até a parte mais baixa do corpo encostar na areia */
function plant(q: Pose, hands = false) {
  applyPose(plantRig, q)
  plantRig.root.updateMatrixWorld(true)
  let low = plantRig.hips.getWorldPosition(pv).y - 0.15
  for (let i = 0; i < 2; i++) {
    low = Math.min(low, plantRig.anchor.toe[i].getWorldPosition(pv).y - 0.005, plantRig.foot[i].getWorldPosition(pv).y - 0.07, plantRig.knee[i].getWorldPosition(pv).y - 0.06)
    if (hands) low = Math.min(low, plantRig.elbow[i].localToWorld(pv.set(0, -0.36, 0)).y - 0.02)
  }
  q.hipsY -= low / RIG_SCALE
  return q
}

/** sentado de lado, apoiado no braço do lado em que caiu (0 = perna de ataque 0) */
function groundKeys(k: number) {
  const o = 1 - k, s = k === 0 ? 1 : -1
  const sit = newPose()
  sit.hipsX = -0.55; sit.hipsZ = s * 0.5; sit.spineX = 0.3; sit.spineZ = s * 0.06; sit.neckX = 0.15
  setLeg(sit, k, -1.02, 0.16, 0.1, 0.3, 0.35)
  setLeg(sit, o, -1.62, 0.3, 0.35, 1.5, 0.25)
  setArm(sit, o, 0.62, 0.3, 0, -0.38); setArm(sit, k, -0.8, 0.5, 0, -0.7)
  // três apoios: mão na areia, um joelho dobrado e o outro pé já firme para subir
  const three = newPose()
  three.hipsX = 0.95; three.hipsZ = s * 0.14; three.spineX = 0.55; three.neckX = -0.95
  setLeg(three, k, -2.6, 0.22, 0.25, 2.05, -0.35)
  setLeg(three, o, -1.55, 0.3, 0.3, 2.25, 0.4)
  setArm(three, o, -1.5, 0.2, 0, 0); setArm(three, k, -0.6, 0.3, 0, -1.1)
  const up = newPose()
  up.hipsX = 0.38; up.spineX = 0.3; up.neckX = -0.4
  setLeg(up, k, -0.95, 0.12, 0.1, 1.0, -0.35); setLeg(up, o, -0.4, 0.15, 0.1, 0.75, 0.05)
  setArm(up, o, -0.5, 0.3, 0, -0.6); setArm(up, k, -0.3, 0.3, 0, -0.9)
  return { sit: plant(sit, true), three: plant(three, true), up: plant(up) }
}
const GROUND = [groundKeys(0), groundKeys(1)]

/** levanta do chão: sentado → três apoios → em pé. u = 0..1; devolve o peso sobre a pose normal */
function risePose(out: Pose, k: number, u: number) {
  const G = GROUND[k]
  if (u < 0.3) copyPose(out, G.sit)
  else if (u < 0.55) lerpPose(out, G.sit, G.three, smooth((u - 0.3) / 0.25))
  else lerpPose(out, G.three, G.up, smooth(Math.min(1, (u - 0.55) / 0.28)))
  return 1 - ramp(u, 0.76, 1)
}

/* ------------------------------------------------------------------ */
/* Mergulhos para salvar a bola: saída → esticado na bola → areia → de pé */

const pose = (f: (q: Pose) => void, down = false, hands = false) => { const q = newPose(); f(q); return down ? plant(q, hands) : q }
const DIVES = [0, 1].map((k) => {
  const o = 1 - k, s = k === 0 ? 1 : -1
  return {
    // peixinho: mergulha de peito, cabeça na bola, mãos abrindo para amortecer
    peixinho: {
      go: pose((q) => { q.hipsY = -0.36; q.hipsX = 0.95; q.spineX = 0.1; q.neckX = -0.7; q.headX = -0.15
        setLeg(q, k, 0.25, 0.08, 0, 0.35, 0.6); setLeg(q, o, -0.7, 0.1, 0, 1.0, 0.4)
        for (let i = 0; i < 2; i++) setArm(q, i, -1.5, 0.5, 0, -0.5) }),
      hit: pose((q) => { q.hipsY = 0.44 - HIPS_Y; q.hipsX = 1.5; q.spineX = -0.22; q.chestX = -0.15; q.neckX = -0.75; q.headX = -0.2
        setLeg(q, k, 0.22, 0.12, 0, 0.25, 0.7); setLeg(q, o, 0.08, 0.16, 0, 0.6, 0.7)
        for (let i = 0; i < 2; i++) setArm(q, i, -1.75, 0.95, 0.1, -0.7) }),
      lie: pose((q) => { q.hipsY = 0.2 - HIPS_Y; q.hipsX = 1.5; q.spineX = -0.16; q.chestX = -0.1; q.neckX = -0.5; q.headX = -0.1
        setLeg(q, k, 0.05, 0.16, 0.1, 0.2, 0.6); setLeg(q, o, 0.02, 0.2, 0.1, 0.75, 0.6)
        for (let i = 0; i < 2; i++) setArm(q, i, -1.3, 0.85, 0, -1.3) }),
      // flexão: empurra o peito para cima e puxa um joelho
      push: pose((q) => { q.hipsX = 1.28; q.spineX = 0.02; q.neckX = -0.75
        setLeg(q, k, -0.9, 0.2, 0.1, 1.9, 0.3); setLeg(q, o, -0.15, 0.12, 0, 0.35, 0.3)
        for (let i = 0; i < 2; i++) setArm(q, i, -1.35, 0.3, 0, -0.25) }, true, true),
    },
    // de peito: salta baixo com o peito aberto na bola, braços para trás, e escorrega de barriga
    peito: {
      go: pose((q) => { q.hipsY = -0.34; q.hipsX = 0.75; q.spineX = -0.2; q.chestX = -0.1; q.neckX = -0.55; q.headX = -0.1
        setLeg(q, k, 0.2, 0.08, 0, 0.3, 0.6); setLeg(q, o, -0.75, 0.1, 0, 1.05, 0.4)
        for (let i = 0; i < 2; i++) setArm(q, i, 0.35, 0.8, 0.3, -0.35) }),
      hit: pose((q) => { q.hipsY = 0.4 - HIPS_Y; q.hipsX = 1.3; q.spineX = -0.42; q.chestX = -0.25; q.neckX = -0.45; q.headX = -0.2
        setLeg(q, k, 0.25, 0.12, 0, 0.35, 0.7); setLeg(q, o, 0.12, 0.18, 0, 0.7, 0.7)
        for (let i = 0; i < 2; i++) setArm(q, i, 0.25, 1.25, 0.5, -0.3) }),
      lie: pose((q) => { q.hipsY = 0.2 - HIPS_Y; q.hipsX = 1.47; q.spineX = -0.26; q.chestX = -0.14; q.neckX = -0.5; q.headX = -0.1
        setLeg(q, k, 0.1, 0.16, 0.1, 0.3, 0.6); setLeg(q, o, 0.05, 0.2, 0.1, 0.8, 0.6)
        for (let i = 0; i < 2; i++) setArm(q, i, -0.75, 1.0, 0, -1.4) }),
      push: pose((q) => { q.hipsX = 1.28; q.spineX = 0.02; q.neckX = -0.75
        setLeg(q, k, -0.9, 0.2, 0.1, 1.9, 0.3); setLeg(q, o, -0.15, 0.12, 0, 0.35, 0.3)
        for (let i = 0; i < 2; i++) setArm(q, i, -1.35, 0.3, 0, -0.25) }, true, true),
    },
    // de lado: perna da bola esticada rente à areia, corpo deitado para o outro lado, apoiado no braço
    lado: {
      go: pose((q) => { q.hipsY = -0.34; q.hipsZ = s * 0.4; q.spineZ = -s * 0.12; q.spineX = 0.15; q.neckX = -0.15
        setLeg(q, k, -0.35, 0.75, 0.4, 0.25, 0.1); setLeg(q, o, -0.75, 0.15, 0.3, 1.5, -0.3)
        setArm(q, k, -0.6, 1.0, 0, -0.4); setArm(q, o, -0.2, 0.9, 0, -0.4) }),
      hit: pose((q) => { q.hipsY = 0.32 - HIPS_Y; q.hipsZ = s * 1.2; q.spineZ = -s * 0.34; q.spineX = 0.12; q.neckX = -0.1
        setLeg(q, k, -0.3, 0.42, 0.55, 0.08, 0.1, -0.3); setLeg(q, o, -1.0, 0.1, 0.3, 1.55, 0.1)
        setArm(q, k, -0.7, 1.3, 0, -0.3); setArm(q, o, -0.35, 0.95, 0, -0.35) }),
      // rola sobre o ombro e o braço antes de sentar
      lie: pose((q) => { q.hipsX = -0.2; q.hipsZ = s * 1.12; q.spineZ = -s * 0.3; q.spineX = 0.3; q.neckX = 0.05
        setLeg(q, k, -0.55, 0.2, 0.3, 0.45, 0.2); setLeg(q, o, -1.15, 0.15, 0.3, 1.6, 0.2)
        setArm(q, k, -1.1, 0.5, 0, -0.7); setArm(q, o, -0.5, 0.75, 0, -0.5) }, true, true), push: GROUND[k].sit,
    },
    // carrinho: desliza sentado, pé na frente
    carrinho: {
      go: pose((q) => { q.hipsY = -0.42; q.hipsX = -0.35; q.spineX = 0.35; q.neckX = -0.05
        setLeg(q, k, -1.0, 0.1, 0.3, 0.3, 0); setLeg(q, o, -0.8, 0.15, 0.3, 1.8, 0.1)
        for (let i = 0; i < 2; i++) setArm(q, i, 0.1, 0.8, 0, -0.5) }),
      hit: pose((q) => { q.hipsY = 0.25 - HIPS_Y; q.hipsX = -0.75; q.spineX = 0.5; q.neckX = 0.1
        setLeg(q, k, -1.0, 0.1, 0.45, 0.1, 0.15, -0.3); setLeg(q, o, -0.95, 0.25, 0.4, 1.9, 0.2)
        setArm(q, k, -0.7, 0.8, 0, -0.5); setArm(q, o, 0.65, 0.5, 0, -0.35) }),
      lie: GROUND[k].sit, push: GROUND[k].three,
    },
    // de costas: a bola passou por cima; joga-se para trás e bate de cabeça, cai estatelado
    costas: {
      go: pose((q) => { q.hipsY = -0.3; q.hipsX = -0.65; q.spineX = -0.25; q.neckX = -0.35
        setLeg(q, k, -0.7, 0.12, 0, 0.7, 0.3); setLeg(q, o, -0.25, 0.12, 0, 0.9, 0.2)
        for (let i = 0; i < 2; i++) setArm(q, i, -1.6, 0.8, 0, -0.4) }),
      hit: pose((q) => { q.hipsY = 0.4 - HIPS_Y; q.hipsX = -1.4; q.spineX = -0.2; q.neckX = -0.3; q.headX = -0.15
        setLeg(q, k, -0.9, 0.15, 0, 0.6, 0.3); setLeg(q, o, -0.45, 0.15, 0, 0.8, 0.3)
        for (let i = 0; i < 2; i++) setArm(q, i, -0.9, 1.25, 0, -0.35) }),
      lie: lieKey, push: sitKey,
    },
  }
})
const diveTmp = newPose()
/** devolve o peso do mergulho sobre a pose normal */
function divePose(out: Pose, d: Player['dive'], from: Pose) {
  const D = DIVES[d.lead][d.kind], G = GROUND[d.lead], back = d.kind === 'costas'
  if (d.t < d.tc) {
    const u = d.t / d.tc
    if (u < 0.35) lerpPose(out, from, D.go, smooth(u / 0.35)); else lerpPose(out, D.go, D.hit, smooth(clamp((u - 0.35) / 0.45, 0, 1)))
    return 1
  }
  const t = d.t - d.tc, fall = 0.16, stay = fall + d.up * (back ? 0.3 : d.kind === 'peixinho' ? 0.2 : d.kind === 'peito' ? 0.14 : 0.06) // tempo caído, sem reação
  if (t < stay) { lerpPose(out, D.hit, D.lie, smooth(clamp(t / fall, 0, 1))); return 1 }
  // levanta por etapas; de costas ainda precisa sentar antes de apoiar o joelho
  const u = (t - stay) / (d.up - stay), K = d.kind !== 'carrinho' ? [D.lie, D.push, G.three, G.up] : [D.lie, D.push, G.up]
  const x = Math.min(0.999, u / 0.8) * (K.length - 1), i = Math.floor(x)
  lerpPose(out, K[i], K[i + 1], smooth(x - i))
  return 1 - ramp(u, 0.74, 1)
}

/** base de defesa (final do CFB): pés bem abertos, joelhos dobrados, tronco à frente e braços baixos abertos */
const guardKey = (() => {
  const q = newPose()
  q.hipsX = 0.42; q.spineX = 0.34; q.neckX = -0.55; q.headX = -0.08
  for (let i = 0; i < 2; i++) { setLeg(q, i, -1.0, 0.42, 0.4, 1.0, -0.4, -0.3); setArm(q, i, -0.75, 0.6, 0, -0.55) }
  return plant(q)
})()
/** esperando o saque: mãos nos joelhos */
const waitKey = (() => {
  const q = newPose()
  q.hipsX = 0.68; q.spineX = 0.5; q.neckX = -0.85; q.headX = -0.1
  for (let i = 0; i < 2; i++) { setLeg(q, i, -0.98, 0.2, 0.2, 0.72, -0.35, -0.12); setArm(q, i, -1.02, 0.12, -0.2, -0.12) }
  return plant(q)
})()
/** esperando o saque sem apoiar: solto, na ponta dos pés, mãos na frente */
const looseKey = (() => {
  const q = newPose()
  q.hipsX = 0.3; q.spineX = 0.24; q.neckX = -0.42; q.headX = -0.06
  for (let i = 0; i < 2; i++) { setLeg(q, i, -0.62, 0.22, 0.2, 0.72, -0.2, -0.12); setArm(q, i, -0.62, 0.3, -0.15, -1.0) }
  return plant(q)
})()
/** armada do Shark: perna de impulso planta à frente, braços vão para trás */
const gatherKey = [0, 1].map((k) => {
  const q = newPose(), o = 1 - k
  q.hipsX = 0.22; q.spineX = 0.1; q.neckX = -0.35
  setLeg(q, o, -0.85, 0.05, 0.05, 1.0, -0.3); setLeg(q, k, 0.05, 0.08, 0, 0.85, 0.4)
  setArm(q, 0, 0.95, 0.35, 0, -0.35); setArm(q, 1, 0.95, 0.35, 0, -0.35)
  return plant(q)
})

/** armada do salto de dois pés (cabeçada e bloqueio): agacha com os braços para trás */
const loadKey = (() => {
  const q = newPose()
  q.hipsX = 0.4; q.spineX = 0.26; q.neckX = -0.62; q.headX = -0.08
  for (let i = 0; i < 2; i++) { setLeg(q, i, -0.98, 0.1, 0.1, 1.32, -0.52); setArm(q, i, 0.95, 0.28, 0, -0.3) }
  return plant(q)
})()
/** altura da testa no golpe de cabeça (a mesma conta de ai.ts) */
const HEADER_Y = 2.52 + 1.9 * (SIZE - 1)

/**
 * Quanto falta (s) para este jogador saltar, se já dá para saber: o motor dispara o Shark e a cabeçada quando a bola
 * vai cruzar a altura do golpe, e o bloqueio um tempo fixo depois do salto do atacante. 9 = nenhum salto à vista.
 */
function jumpIn(g: Game, p: Player): number {
  if (!p.onGround || p.attackT >= 0 || p.downT > 0 || p.dive.t >= 0 || g.phase !== 'play') return 9
  const b = g.ball, when = (y: number, t: number) => { const d = b.vy * b.vy + 2 * g.gravity * (b.y - y); return d > 0 ? (b.vy + Math.sqrt(d)) / g.gravity - t : 9 }
  const smash = p.ai.plan === 'smash'
  if ((smash || p.ai.plan === 'header') && p.ai.planSerial === g.touchSerial && g.recv[p.team] === p.id) {
    if (Math.hypot(b.x - p.x, b.z - p.z) > 2.6) return 9
    return smash ? when(SHARK_Y + 0.2, SHARK_STRIKE_T) : when(HEADER_Y + 0.12, STRIKE.header.t)
  }
  if ((p.ai.block || p.blockMode !== 'none') && Math.abs(p.x) < BLOCK.netDist && g.lastTouch === 1 - p.team && g.lastAttack === 'none') {
    for (const q of g.players) {
      if (q.team === p.team || Math.abs(q.x) > 3.2 || Math.abs(q.z - p.z) > 1.3) continue
      const t = q.attackT >= 0 ? q.attackT : q.jumpT
      if (t >= 0) return BLOCK.jump[0] - t
      if (q.anim.load < 1) return BLOCK.jump[0] + q.anim.load
    }
  }
  return 9
}

/**
 * Passada de defesa: o apoio dobra fundo e a outra perna estica até a bola, com a face interna do pé
 * virada para cima. dir = direção (0 = frente, + = lado 0), h = altura do pé.
 */
function lungePose(q: Pose, k: number, dir: number, h: number, scoop: number) {
  const o = 1 - k, s = k === 0 ? 1 : -1
  const side = clamp(Math.sin(dir) * s, -0.25, 1), fwd = Math.max(0, Math.cos(dir))
  const drop = 0.34
  // ângulo da perna esticada para o pé chegar na altura h
  const L = BONE.thigh + BONE.shin, hy = HIPS_Y + BONE.hipDrop - drop
  const ang = Math.acos(clamp((hy - (h + 0.12 * scoop) / RIG_SCALE) / L, -0.2, 0.94))
  q.hipsY = -drop; q.hipsX = 0.1 + 0.12 * fwd; q.hipsYaw = s * 0.15 * side; q.hipsZ = s * 0.12 * side
  q.spineX = 0.32 - 0.2 * scoop; q.spineZ = s * 0.1 * side; q.spineY = -s * 0.12; q.neckX = -0.15
  setLeg(q, k, -ang * fwd - 0.12, 0.05 + ang * side, 0.75, 0.14, -0.2, -0.4)
  setLeg(q, o, -1.05, 0.28, 0.45, 1.62, -0.45)
  setArm(q, k, -0.55 - 0.3 * scoop, 0.85, 0.1, -0.35); setArm(q, o, -0.2, 1.05 + 0.2 * scoop, 0.1, -0.35)
}

/* ------------------------------------------------------------------ */
/* Saque: chute com o peito do pé na bola do montinho                  */

function serveKeys(k: number) {
  const o = 1 - k
  // armação: perna de chute estendida para trás com o joelho dobrado, apoio flexionado
  const wind = newPose()
  wind.hipsX = -0.05; wind.spineX = -0.12; wind.neckX = 0.4; wind.hipsYaw = (k === 0 ? 1 : -1) * 0.15
  setLeg(wind, k, 0.75, 0.06, 0, 1.6, 0.65)
  setLeg(wind, o, -0.32, 0.03, 0, 0.5, 0.2)
  setArm(wind, k, -0.7, 0.55, 0, -0.4)
  setArm(wind, o, 0.5, 0.65, 0, -0.5)
  // contato: a perna passa estendida, tornozelo esticado (peito do pé), tronco para trás
  const strike = newPose()
  strike.hipsX = -0.1; strike.spineX = -0.26; strike.neckX = 0.35; strike.hipsYaw = (k === 0 ? -1 : 1) * 0.1
  setLeg(strike, k, -1.15, 0.05, 0, 0.18, 0.75)
  setLeg(strike, o, -0.12, 0.03, 0, 0.32, 0.1)
  setArm(strike, k, 0.35, 0.7, 0, -0.3)
  setArm(strike, o, -1.0, 0.75, 0, -0.4)
  // acompanhamento: a perna sobe à frente e o corpo é levado junto
  const follow = newPose()
  follow.spineX = -0.16; follow.neckX = 0.1
  setLeg(follow, k, -1.6, 0.05, 0, 0.35, 0.45)
  setLeg(follow, o, -0.08, 0.03, 0, 0.35, 0.15)
  setArm(follow, k, 0.4, 0.55, 0, -0.3)
  setArm(follow, o, -0.8, 0.65, 0, -0.4)
  return { wind, strike, follow }
}
const SERVE_K = [serveKeys(0), serveKeys(1)]
const serveTmp = newPose()
/** adianta o chute: a mola da pose atrasa, e o pé tem de passar pela bola no instante em que ela sai */
const SERVE_LEAD = 0.096

/** t = tempo desde o início da corrida (o chute acontece em SERVE.runup) */
function servePose(q: Pose, k: number, t: number) {
  const R = SERVE.runup
  const t0 = R - 0.22, t1 = R - 0.03, t2 = R + 0.08, t3 = R + 0.3, t4 = R + 0.58
  if (t < t0 || t > t4) return
  const K = SERVE_K[k]
  if (t < t1) {
    lerpPose(serveTmp, q, K.wind, smooth((t - t0) / (t1 - t0)))
    copyPose(q, serveTmp)
  } else if (t < t2) {
    const u = clamp((t - t1) / (t2 - t1), 0, 1)
    lerpPose(q, K.wind, K.strike, u * u * (2 - u)) // chicote acelerado
  } else if (t < t3) {
    lerpPose(q, K.strike, K.follow, smooth((t - t2) / (t3 - t2)))
  } else {
    // devolve à pose normal (q já tem a base deste passo)
    copyPose(serveTmp, q)
    lerpPose(q, K.follow, serveTmp, smooth((t - t3) / (t4 - t3)))
  }
}

/**
 * Perna de ataque ao longo do chicote (flexão, abdução, rotação, joelho, tornozelo). O tronco vira de cabeça
 * para baixo e estes ângulos compensam, para o pé seguir o arco em que a hitbox encontra a bola.
 */
const STRIKE_ARC = [
  [-1.058, -0.198, -0.514, 0.007, 0.9], [-0.812, -0.242, -0.556, 0.041, 0.9], [-0.562, -0.275, -0.574, 0.078, 0.9],
  [-0.318, -0.295, -0.544, 0.126, 0.9], [-0.077, -0.296, -0.433, 0.177, 0.9], [0.169, -0.276, -0.352, 0.217, 0.9],
]

function sharkPose(out: Pose, k: number, t: number, base: Pose, fall: boolean) {
  const K = SHARK[k]
  const end = fall ? GROUND[k].sit : K.land // acertou a bola: cai de lado; errou ou bloqueou: cai em pé
  if (t < SHARK_T.tuck) return lerpPose(out, base, K.tuck, smooth(t / SHARK_T.tuck))
  if (t < SHARK_T.scissor) return lerpPose(out, K.tuck, K.scissor, smooth((t - SHARK_T.tuck) / (SHARK_T.scissor - SHARK_T.tuck)))
  if (t < SHARK_T.hold) return copyPose(out, K.scissor)
  if (t < SHARK_T.whip) {
    // chicote: aceleração forte (ease-in) para o golpe
    const u = clamp((t - SHARK_T.hold) / (SHARK_T.whip - SHARK_T.hold), 0, 1)
    const e = u * u * (2 - u), i = Math.min(4, Math.floor(e * 5)), f = e * 5 - i
    lerpPose(out, K.scissor, K.whip, e)
    const A = STRIKE_ARC[i], B = STRIKE_ARC[i + 1], m = (j: number) => A[j] + (B[j] - A[j]) * f
    setLeg(out, k, m(0), m(1), m(2), m(3), m(4))
    return out
  }
  return lerpPose(out, K.whip, end, smooth((t - SHARK_T.whip) / (SHARK_T.end - SHARK_T.whip)))
}

/* ------------------------------------------------------------------ */
/* Antecipação: qual movimento o jogador prepara para a bola que vem    */

function anticipate(g: Game, p: Player): { act: Action; w: number; hy: number } {
  const none = { act: 'none' as Action, w: 0, hy: 0 }
  if (g.mode === 'altinha') return none // a altinha tem os seus próprios movimentos (manobras.ts)
  if (g.phase !== 'play' || p.attackT >= 0) return none
  const b = g.ball
  const G = g.gravity
  const fute = g.mode.startsWith('fute')
  if (fute && b.x * teamDir(p.team) > 0.25) return none
  if (g.lastTouch === p.team && g.time - g.lastTouchT < 0.25 && (fute || p.hitT > 0)) return none
  // quem acabou de tocar não se prepara (não pode tocar duas vezes seguidas)
  if (fute && g.lastTouch === p.team && g.lastPlayer === p.id) return none
  if (Math.hypot(b.x - p.x, b.z - p.z) > REACH_X + 1) return none
  // frente e lado do corpo (yaw atual)
  const fx = Math.sin(p.anim.ang), fz = Math.cos(p.anim.ang)

  /** instante em que a bola, descendo, cruza a altura y (absoluta) */
  const tAt = (y: number) => {
    const disc = b.vy * b.vy + 2 * G * (b.y - y)
    return disc < 0 ? -1 : (b.vy + Math.sqrt(disc)) / G
  }
  /** distância à frente do corpo onde a bola estará em t (∞ se passar longe pelo lado) */
  const front = (t: number) => {
    const f = ballAt(b, G, t)
    const tt = Math.min(t, 0.25)
    const dx = f.x - (p.x + p.vx * tt), dz = f.z - (p.z + p.vz * tt)
    const lat = dx * fz - dz * fx
    if (Math.abs(lat) > 0.75) return 99
    return dx * fx + dz * fz
  }

  // no ar: cabeçada (bola acima da cintura)
  if (!p.onGround && p.y > 0.1) {
    const t = Math.max(0, tAt(p.y + 1.7 * SIZE))
    const hy = b.y - p.y
    if (hy < 0.8 || Math.abs(front(t)) > 1.6) return none
    return { act: 'cabeca', w: ramp(0.7 - t, 0, 0.4), hy }
  }

  // CPU: segue o fundamento que planejou (peito / chapa / cabeça)
  if (p.cpu && p.ai.mine && p.ai.plan !== 'smash') {
    const yl = p.ai.style === 'foot' ? 0.72 * SIZE : p.ai.style === 'chest' ? 1.3 * SIZE : 1.75 * SIZE
    const t = tAt(p.y + yl)
    if (t < 0 || t > 0.8 || Math.abs(front(t)) > 1.5) return none
    const act: Action = p.ai.style === 'foot' ? 'chapa' : p.ai.style === 'chest' ? 'peito' : 'cabeca'
    return { act, w: ramp(0.8 - t, 0, 0.4), hy: yl }
  }

  // no chão: onde a bola vai cruzar a zona de alcance? peito (tronco) ou chapa (cintura/joelho)
  const tc = tAt(p.y + 1.3 * SIZE)
  if (tc >= 0) {
    const fc = front(tc)
    if (fc < -0.25 && fc > -1.2) {
      // vai cair em cima/atrás da cabeça: cabeçada (sem pulo)
      return tc > 0.8 ? none : { act: 'cabeca', w: ramp(0.8 - tc, 0, 0.4), hy: 1.75 * SIZE }
    }
    if (fc >= -0.25 && fc < 0.95) return tc > 0.8 ? none : { act: 'peito', w: ramp(0.8 - tc, 0, 0.4), hy: 1.3 * SIZE }
  }
  // passa mais baixo (bola chegando na linha da cintura/joelho): chapa
  for (const yl of [1.0 * SIZE, 0.75 * SIZE, 0.5 * SIZE]) {
    const t = tAt(p.y + yl)
    if (t < 0 || t > 0.8) continue
    const f = front(t)
    if (f > -0.3 && f < 1.15) return { act: 'chapa', w: ramp(0.8 - t, 0, 0.4), hy: yl }
  }
  return none
}

/**
 * Defesa de um ataque: onde a bola passa mais perto do corpo e com o que pegar. Alta = cabeça, no tronco =
 * peito, baixa ou ao lado = passada larga. Quem não reagiu a tempo só estica no fim (chega atrasado).
 */
function defendPlan(g: Game, p: Player): { act: Action; w: number; dir: number; h: number } | null {
  const b = g.ball
  if (!g.mode.startsWith('fute') || g.phase !== 'play' || g.lastTouch !== 1 - p.team || b.power <= 0.3 || g.lastAttack === 'none') return null
  if (!p.onGround || p.attackT >= 0 || p.downT > 0 || p.anim.fall >= 0 || g.recv[p.team] !== p.id || b.vx * teamDir(p.team) > 0) return null
  let best = 9, t = 0, x = 0, y = 0, z = 0
  for (let u = 0; u <= 0.5; u += 0.025) {
    const f = ballAt(b, g.gravity, u)
    if (f.y < 0.12) break
    const dx = f.x - p.x - p.vx * u, dz = f.z - p.z - p.vz * u, d = Math.hypot(dx, dz)
    if (d < best) { best = d; t = u; x = dx; y = f.y; z = dz }
  }
  if (best > 1.9) return null
  const ready = p.cpu ? p.ai.canDefend : p.defT > 0 || p.intent !== 'none'
  const fx = Math.sin(p.anim.ang), fz = Math.cos(p.anim.ang)
  const act: Action = y > 1.6 * SIZE && best < 0.6 ? 'cabeca' : y > 0.95 * SIZE && best < 0.6 ? 'peito' : 'chapa'
  return { act, w: ready ? ramp(0.36 - t, 0, 0.2) : ramp(0.12 - t, 0, 0.12), dir: Math.atan2(x * fz - z * fx, x * fx + z * fz), h: clamp(y - 0.12, 0.08, 0.9) }
}

/* ------------------------------------------------------------------ */

/** ponto ganho: a dupla comemora virada uma para a outra */
function cheerYaw(g: Game, p: Player): number | null {
  if (!g.mode.startsWith('fute') || (g.phase !== 'point' && g.phase !== 'over') || g.phaseT < 0.1) return null
  if ((g.phase === 'over' ? g.matchWinner : g.pointWinner) !== p.team) return null
  let best: Player | null = null, d = 7
  for (const m of g.players) if (m !== p && m.team === p.team && !m.out) { const q = Math.hypot(m.x - p.x, m.z - p.z); if (q < d) { d = q; best = m } }
  return best && d > 0.5 ? Math.atan2(best.x - p.x, best.z - p.z) : null
}
const mood = newPose()
/**
 * Reação ao ponto: quem ganhou comemora (soco no ar, braços abertos ou saltinhos), quem perdeu
 * baixa a cabeça ou põe as mãos na cintura. O gesto muda a cada ponto e entra depois que a bola morre.
 */
function moodPose(q: Pose, g: Game, p: Player) {
  if (p.downT > 0 || p.dive.t >= 0 || p.attackT >= 0 || p.anim.fall >= 0 || p.anim.def.t >= 0 || !p.onGround || (g.pointWinner === null && g.matchWinner === null && g.mode !== 'altinha')) return
  const over = g.phase === 'over'
  const won = g.mode === 'altinha' ? g.matchWinner !== null : (g.phase === 'over' || g.pointWinner === null ? g.matchWinner : g.pointWinner) === p.team
  const w = (over ? 1 : ramp(g.phaseT, 0.12 + 0.08 * p.slot, 0.42)) * (1 - 0.8 * Math.min(1, Math.hypot(p.vx, p.vz) / 3))
  if (w <= 0) return
  const kind = (g.score[0] + g.score[1] + p.id) % 4
  copyPose(mood, q)
  mood.hipsZ = mood.hipsYaw = mood.spineY = mood.spineZ = 0; mood.hipsX = 0
  if (won) {
    // saltos seguidos: agacha, estica e sobe; no fim da partida mais altos, e cada um da dupla no seu tempo
    const T = over ? 0.62 : 0.52, cyc = ((g.time + p.slot * 0.21) / T) % 1
    const high = kind === 1 ? 0.35 : 1, air = clamp((cyc - 0.36) / 0.64, 0, 1), jump = air > 0 ? 4 * air * (1 - air) : 0
    const dip = cyc < 0.36 ? Math.sin((Math.PI * cyc) / 0.36) : 0, up = jump * high
    p.anim.hop = air > 0 && high > 0.5 ? w : 0
    mood.hipsY = -0.03 - 0.15 * dip * high + (over ? 0.3 : 0.24) * up
    mood.spineX = -0.08 + 0.26 * dip - 0.12 * up; mood.neckX = -0.12 - 0.12 * dip
    for (let i = 0; i < 2; i++) {
      const tuck = kind === 2 && i === 0 ? 0.9 : 0.25 // o soco sobe com um joelho
      setLeg(mood, i, -0.16 - 0.55 * dip * high - tuck * up, 0.13, 0.12, 0.3 + 1.0 * dip * high + 1.5 * tuck * up, -0.12 - 0.3 * dip * high + 0.5 * up)
    }
    if (kind === 0) { // dois braços para cima
      for (let i = 0; i < 2; i++) setArm(mood, i, -1.3 - 1.55 * up - 0.3 * (1 - dip), 0.42 - 0.12 * up, 0, -0.9 + 0.7 * up)
    } else if (kind === 1) { // aviãozinho: braços abertos, balançando de um lado para o outro
      const roll = Math.sin(g.time * 7 + p.id)
      for (let i = 0; i < 2; i++) setArm(mood, i, -0.1, 1.5 + (i === 0 ? 0.3 : -0.3) * roll, 0.2, -0.12)
      mood.hipsZ = 0.1 * roll; mood.spineZ = 0.2 * roll; mood.spineX = 0.1
    } else if (kind === 2) { // soco no ar
      setArm(mood, 1, -0.7 - 2.25 * up, 0.22, 0, -1.75 + 1.55 * up); setArm(mood, 0, -0.35 + 0.5 * up, 0.35, 0, -1.6)
      mood.spineY = 0.3 - 0.6 * up
    } else { // vibra com os dois punhos na frente do peito
      const k = Math.sin(g.time * 15)
      for (let i = 0; i < 2; i++) setArm(mood, i, -0.75 + 0.22 * k, 0.3, 0, -1.75 - 0.2 * k)
      mood.spineX = 0.12 + 0.12 * k; mood.neckX = -0.3
    }
  } else if (kind === 1) { // mãos na cintura, olhando a areia
    mood.spineX = 0.1; mood.neckX = 0.35; mood.headX = 0.12
    for (let i = 0; i < 2; i++) setArm(mood, i, 0.42, 0.75, -0.9, -1.45)
  } else if (kind === 2) { // mãos na cabeça, tronco para trás
    mood.spineX = -0.16; mood.chestX = -0.06; mood.neckX = 0.16; mood.hipsY = -0.02
    for (let i = 0; i < 2; i++) { setArm(mood, i, -2.15, 0.62, -0.55, -2.05); setLeg(mood, i, -0.06, 0.1, 0.1, 0.14, -0.06) }
  } else if (kind === 3) { // dobra o corpo com as mãos nos joelhos
    copyPose(mood, waitKey); mood.neckX = -0.05; mood.headX = 0.15; p.anim.knees = Math.max(p.anim.knees, w)
  } else { // ombros caídos, balançando a cabeça
    mood.spineX = 0.26; mood.chestX = 0.1; mood.neckX = 0.42; mood.headX = 0.15; mood.hipsY = -0.03
    for (let i = 0; i < 2; i++) { setArm(mood, i, -0.12, 0.12, 0, -0.15); setLeg(mood, i, -0.1, 0.06, 0, 0.22, -0.1) }
  }
  lerpPose(q, q, mood, w)
}

const gaitIn: GaitIn = { x: 0, z: 0, vx: 0, vz: 0, ang: 0, phase: 0, want: [0, 0], ground: true }
const fuA = (g: Game) => g.mode.startsWith('fute')
const base = newPose()
const tmp = newPose()
const wp = new THREE.Vector3()

function readXYZ(o: THREE.Object3D, out: Vec3) {
  o.getWorldPosition(wp)
  out.x = wp.x
  out.y = wp.y
  out.z = wp.z
}

/**
 * Atualiza a animação de um jogador (chamado a cada passo fixo, antes da bola).
 */
export function updateAnim(g: Game, p: Player, dt: number) {
  const a = p.anim
  const q = a.target
  a.z = p.z

  // direção do corpo (suavizada): bola, corrida ou rede
  const seated = (a.fall >= 0 && a.fall < 0.5) || a.falling || (a.def.t >= 0 && a.def.kind === 'carrinho' && a.def.t < 0.6)
  // tocando na bola o corpo termina o gesto antes de virar
  const busy = seated || (p.attackT < 0 && p.hitT > TOUCH.hit - a.touch.tin - a.touch.tout - 0.16)
  // no mergulho o corpo não gira; no peixinho e no carrinho só acerta o rumo na saída
  const dv = p.dive, diving = dv.t >= 0
  const tgt = diving ? (dv.t < dv.tc && (dv.kind === 'peito' || dv.kind === 'peixinho' || dv.kind === 'carrinho') ? dv.dir : a.ang) : busy ? a.ang : a.over.yaw ?? cheerYaw(g, p) ?? desiredYaw(g, p, a.ang) // no chão o corpo não gira
  {
    // giro com a mesma mola da pose: vira arrancando e parando aos poucos
    const w = 21, e = Math.exp(-w * dt), d = -angDiff(tgt, a.ang), j = (a.angV + w * d) * dt
    a.ang += (d + j) * e - d
    a.angV = (a.angV - w * j) * e
  }
  const fx = Math.sin(a.ang), fz = Math.cos(a.ang)

  // perna de ataque = a do lado da bola, para a chapa abrir em direção a ela
  // (perna 0 fica no +X local, que no mundo é (cos ang, −sin ang))
  const lat = (g.ball.x - p.x) * fz - (g.ball.z - p.z) * fx
  if (diving) a.kick = dv.lead
  else if (p.serveT >= 0) a.kick = 0 // no saque a bola fica do lado da perna 0
  // (a perna não troca no meio do toque, quando a bola passa para o outro lado do corpo)
  else if (a.fall < 0 && !a.falling && a.def.t < 0 && (p.attackT < 0.02 || g.lastTouch !== p.team) && !(a.action === 'chapa' && a.actW > 0.45) && p.hitT <= 0 && Math.abs(lat) > 0.15) a.kick = lat > 0 ? 0 : 1
  const k = a.kick
  const o = 1 - k

  // ------------------------------------------------ base: parado / corrida na areia
  const sp = Math.hypot(p.vx, p.vz)
  const run = p.onGround ? Math.min(1, sp / RUN_V) : 0
  // velocidade no referencial do corpo: para a frente e para o lado (de costas as pernas andam ao contrário)
  const vf = (p.vx * fx + p.vz * fz) / RUN_V, vl = (p.vx * fz - p.vz * fx) / RUN_V
  if (sp > 0.3 && p.onGround) a.phase += dt * 2 * Math.PI * cadence(sp) // ~5 passos por segundo na corrida cheia
  // arrancada e freada: o corpo inclina para onde está acelerando e senta para frear
  {
    const G = a.gait, ax = (p.vx - G.vx) / dt, az = (p.vz - G.vz) / dt
    G.vx = p.vx; G.vz = p.vz
    const af = p.onGround ? clamp((ax * fx + az * fz) / 30, -1, 1) : 0, al = p.onGround ? clamp((ax * fz - az * fx) / 30, -1, 1) : 0
    G.af += (af - G.af) * Math.min(1, (Math.abs(af) > Math.abs(G.af) ? 16 : 7) * dt)
    G.al += (al - G.al) * Math.min(1, (Math.abs(al) > Math.abs(G.al) ? 16 : 7) * dt)
  }
  const { af, al } = a.gait, brake = Math.min(1, Math.hypot(af, al))
  a.air += ((p.onGround ? 0 : 1) - a.air) * Math.min(1, 12 * dt)
  const tiltT = clamp(vf, -1, 1) * 0.3
  a.tilt += (tiltT - a.tilt) * Math.min(1, 9 * dt)
  a.lean += (clamp(vl, -1, 1) - a.lean) * Math.min(1, 9 * dt)

  // postura de espera: com a bola em jogo, joelhos dobrados e braços à frente, pronto para sair;
  // fora do lance, solto, trocando o peso de perna
  a.ready += ((g.phase === 'play' && p.downT <= 0 ? 1 : 0) - a.ready) * Math.min(1, 5 * dt)
  const still = 1 - run
  const rd = a.ready * still, lz = (1 - a.ready) * still
  const breath = Math.sin(g.time * 2.6 + p.id * 1.7)
  const Y = a.style
  const bob = Math.sin(g.time * Y.bobF + p.id * 2.3) * Y.bobA // balanço curto na ponta dos pés
  const sway = Math.sin(g.time * Y.swayF + p.id * 2.1) * Y.swayA // troca de peso, lenta
  base.hipsY = -still * (0.012 + 0.008 * breath) - rd * (0.055 + 0.014 * bob) - lz * 0.012 * Math.abs(sway)
  base.hipsX = a.tilt * 0.55 + run * 0.08 + rd * 0.1
  base.hipsZ = lz * 0.05 * sway + rd * 0.03 * sway - a.lean * 0.16
  base.spineX = a.tilt * 0.35 + run * 0.14 + rd * (0.12 + 0.015 * breath) - lz * 0.02 * breath
  base.spineZ = -lz * 0.07 * sway - rd * 0.03 * sway - a.lean * 0.1
  // corrida: o quadril gira com a perna que avança e os ombros giram ao contrário
  // correndo de lado o quadril vira para onde ele vai e o peito continua de frente para a jogada
  if (run > 0.3) {
    const go = angDiff(Math.atan2(p.vx, p.vz), a.ang), h = clamp(Math.abs(go) < 1.95 ? go : go - Math.sign(go) * Math.PI, -0.95, 0.95) * ramp(sp, 2.2, 4.4) * (1 - 0.6 * a.actW)
    base.hipsYaw = h; base.spineY = -0.72 * h
  } else base.hipsYaw = base.spineY = 0
  // (adiantado: a mola da pose atrasa ~1 rad na corrida, e braços e ombros precisam casar com o pé que pousa)
  const lead = 1.05 * run
  const twist = Math.sin(a.phase + lead) * run
  base.hipsYaw -= 0.16 * twist
  base.spineY += 0.36 * twist + lz * 0.06 * sway
  base.chestX = still * 0.02 * breath
  base.neckX = -a.tilt * 0.4 - run * 0.12 - rd * 0.2; base.headX = 0
  // peso: tronco vai com a arrancada e fica para trás na freada, joelhos cedem
  base.hipsX += 0.16 * af; base.spineX += 0.1 * af; base.neckX -= 0.16 * af
  base.hipsZ -= 0.13 * al; base.spineZ -= 0.08 * al
  base.hipsY -= 0.05 * brake
  // os ombros chegam antes do quadril quando o corpo vira
  base.spineY += clamp(angDiff(tgt, a.ang), -1, 1) * 0.3
  const fwd = clamp(Math.abs(vf) * 1.6, 0, 1) // correndo de lado a passada abre em vez de avançar
  for (let i = 0; i < 2; i++) {
    const ph = a.phase + i * Math.PI
    const sw = Math.sin(ph), cw = Math.cos(ph)
    // joelhos altos: avanço grande, recuo curto
    const flex = (vf < -0.15 && -vf > Math.abs(vl) ? -1 : 1) * run * (sw > 0 ? -1.05 * sw : -0.32 * sw) * (0.45 + 0.55 * fwd)
    const knee = 0.16 + run * (Math.max(0, cw) * 1.55 * (0.6 + 0.4 * fwd) + 0.2)
    const side = i === 0 ? 1 : -1
    const load = lz * (0.5 + 0.5 * sway * side) // perna sem peso dobra um pouco
    setLeg(base, i, flex - rd * (0.3 + 0.03 * bob) - load * 0.1,
      0.04 + rd * 0.13 + Math.abs(a.lean) * run * (0.1 + 0.22 * sw * Math.sign(a.lean) * side) - side * base.hipsZ * still, rd * 0.18,
      knee + rd * (0.42 + 0.06 * bob) + load * 0.18, run * 0.35 * Math.max(0, cw) - rd * 0.14 - load * 0.08)
    // braço oposto à perna, cotovelo a ~90° na corrida; na espera, à frente do corpo e um pouco abertos
    const as = Math.sin(ph + lead) // vai com o cotovelo mais fechado na frente e mais aberto atrás
    setArm(base, i, run * (1.3 * Y.swing * as + 0.12) + 0.08 * lz - rd * (0.42 + 0.05 * bob * side) + lz * 0.04 * breath, (0.26 - run * 0.09 + rd * 0.16) * Y.arm, 0, -0.42 - run * (0.72 - 0.38 * as) - rd * 0.5 + lz * 0.05 * sway)
  }
  base.hipsY -= run * (0.05 + 0.035 * Math.cos(2 * a.phase))

  // no ar (pulo normal): perna de ataque recolhida, braços acima
  if (a.air > 0.01) {
    const w = a.air
    copyPose(tmp, base)
    setLeg(tmp, k, -0.75, 0.08, 0, 1.25, 0.35)
    setLeg(tmp, o, 0.3, 0.05, 0, 0.7, 0.45)
    setArm(tmp, 0, -2.0, 0.3, 0, -0.25); setArm(tmp, 1, -1.85, 0.35, 0, -0.25)
    tmp.spineX = -0.08
    if (p.jumpT >= 0 && fuA(g)) {
      // salto de dois pés: empurra a areia com as pernas esticadas, arqueia para trás e fecha para a frente no golpe
      const push = 1 - ramp(p.jumpT, 0.05, 0.17), snap = p.hitT > 0 ? ramp(TOUCH.hit - p.hitT, 0, 0.1) : p.blockHigh ? 0.4 : 0
      for (let i = 0; i < 2; i++) {
        const back = 0.42 - 0.95 * snap, kn = 1.05 - 0.75 * snap
        setLeg(tmp, i, back * (1 - push) + 0.1 * push, 0.09, 0, (kn + (i === k ? 0.2 : 0)) * (1 - push) + 0.06 * push, 0.5 + 0.2 * push)
        setArm(tmp, i, -1.95 + 0.5 * push + 1.1 * snap, 0.5, 0, -0.35)
      }
      tmp.spineX = -0.16 * (1 - push) + 0.3 * snap
    }
    lerpPose(base, base, tmp, w)
  }
  copyPose(q, base)

  // ------------------------------------------------ espera do saque, base de defesa e armada do Shark
  const opp = (1 - p.team) as 0 | 1
  const fute = g.mode.startsWith('fute')
  const receiving = fute && g.phase === 'ready' && g.server === opp && !p.out
  const waitT = receiving && g.serve.stage !== 'runup' ? 1 : 0
  // rival com a bola: abaixa aos poucos e fica bem baixo quando o ataque está saindo
  const theirs = fute && g.phase === 'play' && g.lastTouch === opp && !p.out && p.downT <= 0 && Math.abs(p.x) > 1.9
  const guardT = receiving && !waitT ? 0.8 : theirs ? (g.lastAttack !== 'none' || g.touches[opp] >= 2 ? 1 : 0.55) : 0
  a.wait += (waitT - a.wait) * Math.min(1, 5 * dt)
  a.guard += (guardT - a.guard) * Math.min(1, 9 * dt)
  // passo de ajuste: saltinho no instante do golpe do rival, para sair para qualquer lado
  if (theirs && g.lastAttack !== 'none' && g.lastAttack !== 'bloqueio' && g.time - g.lastTouchT < dt * 1.5) a.split = 0.24
  a.split = Math.max(0, a.split - dt)
  const free = still * (1 - a.air)
  a.knees = 0
  if (a.wait > 0.01) {
    const W = a.wait * free
    lerpPose(q, q, Y.knees ? waitKey : looseKey, W)
    if (Y.knees) a.knees = W
    // ninguém espera parado: ginga de uma perna para a outra; quem espera solto quica e solta os braços
    q.hipsZ += 0.035 * sway * W; q.spineZ -= 0.05 * sway * W; q.spineY += 0.05 * sway * W
    q.hipsY += (Y.knees ? 0.006 * breath : 0.02 * bob) * W
    q.spineX += 0.02 * breath * W
    if (!Y.knees) for (let i = 0; i < 2; i++) q[i === 0 ? 'elbowX0' : 'elbowX1'] += 0.16 * Math.sin(g.time * Y.bobF * 1.5 + i * 2.4) * W
  }
  if (a.guard > 0.01) {
    lerpPose(q, q, guardKey, a.guard * (0.14 + 0.86 * free) * (1 - a.air))
    q.legZ0 += Y.wide * a.guard * free; q.legZ1 -= Y.wide * a.guard * free
    q.hipsZ += 0.03 * sway * a.guard * free; q.spineZ -= 0.04 * sway * a.guard * free
    q.armZ0 *= 1 + (Y.arm - 1) * a.guard; q.armZ1 *= 1 + (Y.arm - 1) * a.guard
    q.hipsY += 0.012 * bob * a.guard + (a.split > 0 ? 0.075 * Math.sin((Math.PI * a.split) / 0.24) : 0)
  }
  a.gather = 0; a.hop = 0
  a.load = fute ? jumpIn(g, p) : 9
  const crouch = a.load < 0.36 && a.load > -0.12 ? ramp(0.36 - a.load, 0, 0.2) : 0
  if (crouch > 0) {
    // Shark: a perna de impulso planta à frente (as pernas são da pose) · cabeçada e bloqueio: dois pés na areia
    if (p.ai.plan === 'smash' && g.recv[p.team] === p.id) { a.gather = 0.9 * crouch; lerpPose(q, q, gatherKey[k], a.gather) }
    else lerpPose(q, q, loadKey, 0.92 * crouch)
  }

  // ------------------------------------------------ antecipação (peito / chapa / cabeça)
  const dp = defendPlan(g, p)
  const an = dp ? { act: dp.act, w: dp.w, hy: dp.h } : anticipate(g, p)
  if (an.act !== 'none') a.action = an.act
  const wT = an.act === 'none' ? 0 : an.w
  a.actW += (wT - a.actW) * Math.min(1, (wT > a.actW ? 9 : 5) * dt)
  if (a.actW < 0.02 && an.act === 'none') a.action = 'none'
  // chapa em malha fechada: a flexão do quadril corrige o erro entre a altura do
  // peito do pé (lida do rig no passo anterior) e a altura da bola
  if (an.act === 'chapa' && a.action === 'chapa') {
    const err = an.hy - 0.12 - (a.c.instep[k].y - p.y)
    a.reach = clamp(a.reach + clamp(err, -0.5, 0.5) * 9 * dt * a.actW, 0, 1)
  } else if (a.action !== 'chapa' && p.hitT <= 0) a.reach += (0.3 - a.reach) * Math.min(1, 4 * dt)

  // follow-through após o contato (p.hitT: 0.3 → 0)
  // o corpo cede enquanto a bola assenta (give), empurra enquanto ela sai (hitE) e volta devagar
  const ht = p.hitT > 0 && p.attackT < 0 ? TOUCH.hit - p.hitT : -1, { tin, tout } = a.touch, lift = tin + tout
  const give = ht >= 0 ? ramp(ht, 0, tin + 0.02) * (1 - ramp(ht, tin + 0.02, lift + 0.03)) : 0
  const hitE = ht >= 0 ? ramp(ht, tin, lift + 0.04) * (1 - ramp(ht, lift + 0.08, TOUCH.hit)) : 0
  const hitAct: Action = ht >= 0 ? (p.hitKind === 'foot' ? 'chapa' : p.hitKind === 'body' ? 'peito' : 'cabeca') : 'none'
  const act = hitAct !== 'none' ? hitAct : a.action
  const w = hitAct !== 'none' ? Math.max(a.actW, 1 - ramp(ht, lift + 0.1, TOUCH.hit)) : a.actW

  if (act !== 'none' && w > 0.001 && p.attackT < 0) {
    copyPose(tmp, q)
    if (act === 'peito') poseChest(tmp, hitAct === 'peito' ? hitE : 0, hitAct === 'peito' ? give : 0)
    else if (act === 'chapa' && dp) lungePose(tmp, k, dp.dir, dp.h, 0)
    else if (act === 'chapa' && a.def.t >= 0) copyPose(tmp, q) // a passada de defesa cuida da pose
    else if (act === 'chapa') poseChapa(tmp, k, a.reach, hitAct === 'chapa' ? hitE : 0, p.onGround, hitAct === 'chapa' ? give : 0)
    else poseHeader(tmp, hitAct === 'cabeca' ? hitE : 0, a.air, hitAct === 'cabeca' ? give : 0)
    lerpPose(q, q, tmp, clamp(w, 0, 1))
  }

  // ------------------------------------------------ Shark Attack (3 fases)
  if (p.attackT >= 0) sharkPose(q, k, p.attackT, q, a.falling || a.fall >= 0)
  else if (a.falling) copyPose(q, GROUND[k].sit)
  if (a.fall >= 0) {
    // correndo ele levanta mais depressa
    a.fall += dt * (1 + (a.fall > FALL.still ? 0.9 * run : 0))
    if (a.fall >= FALL.up) a.fall = -1
    else if (p.attackT < 0) lerpPose(q, q, tmp, risePose(tmp, k, a.fall / FALL.up))
  }
  if (a.def.t >= 0 && p.onGround && p.attackT < 0) {
    a.def.t += dt * (1 + 0.9 * run)
    const D = a.def, dive = D.kind === 'carrinho', end = dive ? 1.0 : 0.5
    if (D.t >= end) D.t = -1
    else {
      const scoop = Math.sin(Math.PI * clamp(D.t / 0.3, 0, 1))
      copyPose(tmp, q)
      lungePose(tmp, k, D.dir, D.h, scoop)
      if (!dive) lerpPose(q, q, tmp, 1 - ramp(D.t, 0.2, end))
      else if (D.t < 0.26) lerpPose(q, tmp, GROUND[k].sit, ramp(D.t, 0.12, 0.26))
      else { copyPose(tmp, q); const w = risePose(tmp, k, 0.12 + (0.88 * (D.t - 0.26)) / (end - 0.26)); lerpPose(q, q, tmp, w) }
    }
  } else if (a.def.t >= 0) a.def.t = -1

  // ------------------------------------------------ saque no montinho
  if (p.serveT >= 0) servePose(q, k, p.serveT + SERVE_LEAD)

  // ------------------------------------------------ aterrissagem: flexão de joelhos
  if (a.landT > 0) {
    a.landT -= dt
    const e = Math.sin(Math.PI * clamp(1 - a.landT / 0.26, 0, 1))
    q.hipsY -= 0.16 * e
    q.spineX += 0.22 * e
    for (let i = 0; i < 2; i++) {
      q[i === 0 ? 'legX0' : 'legX1'] -= 0.45 * e
      q[i === 0 ? 'kneeX0' : 'kneeX1'] += 0.85 * e
      q[i === 0 ? 'footX0' : 'footX1'] -= 0.3 * e
      q[i === 0 ? 'armX0' : 'armX1'] -= 0.35 * e
    }
  }

  // ------------------------------------------------ ponto encerrado: comemora ou lamenta
  if (g.phase === 'point' || g.phase === 'over') moodPose(q, g, p)

  // ------------------------------------------------ bicicleta: cai de costas, senta e levanta
  if (p.downT > 0) downPose(q, CHARGE.downT - p.downT)

  // ------------------------------------------------ mergulho para salvar a bola
  if (diving) { a.def.t = -1; lerpPose(q, q, diveTmp, divePose(diveTmp, dv, q)) }

  // ------------------------------------------------ altinha: a manobra manda na pose
  if (a.over.w > 0) lerpPose(q, q, a.over.pose, a.over.w)

  // ------------------------------------------------ suavização e aplicação no rig
  const kicking = p.serveT > SERVE.runup - 0.25 - SERVE_LEAD && p.serveT < SERVE.runup + 0.35
  const lambda = a.over.w > 0.5 ? 60 : p.attackT >= 0 ? 55 : crouch > 0 ? 24 : diving && dv.t < dv.tc + 0.1 ? 52 : kicking ? 34 : hitAct !== 'none' ? 30 : a.actW > 0.05 ? 18 : 13
  springPose(a.pose, a.vel, q, lambda, dt)

  const r = a.rig
  r.root.position.set(p.x, p.y, p.z)
  r.root.rotation.set(0, a.ang, 0)
  applyPose(r, a.pose)
  r.root.updateMatrixWorld(true)
  // agachado ou no chão: o quadril sobe ou desce para o corpo apoiar na areia, sem afundar nem flutuar
  const floor = a.fall >= 0 || a.def.t >= 0 || (diving && dv.t > dv.tc + 0.05)
  if (p.onGround && (floor || a.guard + a.wait > 0.05)) {
    let low = r.hips.getWorldPosition(wp).y - 0.15
    for (let i = 0; i < 2; i++) low = Math.min(low, r.anchor.toe[i].getWorldPosition(wp).y, r.foot[i].getWorldPosition(wp).y - 0.065)
    const fix = low < -0.01 ? -0.01 - low : floor && low > 0.02 ? 0.02 - low : 0
    if (fix) { r.hips.position.y += fix / RIG_SCALE; r.root.updateMatrixWorld(true) }
  }

  // ------------------------------------------------ pés plantados: a perna de apoio não desliza na areia
  {
    const G = gaitIn
    // chutando, saltando, caindo ou no chão a pose manda nas duas pernas
    const free = !p.onGround || p.attackT >= 0 || p.downT > 0 || a.fall >= 0 || a.falling || diving || p.out || a.split > 0 ||
      (p.serveT >= 0 && p.serveT > SERVE.runup - 0.24 - SERVE_LEAD && p.serveT < SERVE.runup + 0.58) || (a.def.t >= 0 && a.def.kind === 'carrinho') || a.hop > 0.3
    const w0 = free ? 0 : (1 - a.over.w) * (1 - a.gather)
    const kickW = a.def.t >= 0 ? 1 : act === 'chapa' ? clamp(w * 1.4, 0, 1) : 0
    G.want[k] = w0 * (1 - kickW); G.want[o] = w0
    G.x = p.x; G.z = p.z; G.vx = p.vx; G.vz = p.vz; G.ang = a.ang + (a.gait.moving ? clamp(a.pose.hipsYaw, -1, 1) : 0); G.phase = a.phase; G.ground = p.onGround
    stepGait(a.gait, r, G, dt)
  }

  // ------------------------------------------------ chapa: a face interna do pé vai até a bola e a acompanha
  {
    const P = a.pass, on = g.mode !== 'altinha' && act === 'chapa' && !dp && a.def.t < 0 && !diving && p.onGround && p.attackT < 0 && a.over.w <= 0
    let want = 0
    if (on && ht < 0) {
      const I = r.anchor.instep[k].getWorldPosition(wp)
      let best = 9, tb = 0
      for (let u = 0; u <= 0.4; u += 0.02) {
        const f = ballAt(g.ball, g.gravity, u), x = f.x - p.vx * u, y = f.y - 0.15, z = f.z - p.vz * u
        if (y < 0.08) break
        const d = Math.hypot(x - I.x, (y - I.y) * 0.8, z - I.z)
        if (d < best) { best = d; tb = u; P.x = x - p.x; P.y = y; P.z = z - p.z }
      }
      want = ramp(0.28 - tb, 0, 0.2) * clamp(w * 1.6, 0, 1) * ramp(1.05 - best, 0, 0.3)
    } else if (on) {
      // toque que ele não preparou: o pé sai atrás da bola em vez de chutar o ar
      const H = g.ball.hold
      if (P.w < 0.3 && ht < dt * 1.5 && H && g.lastPlayer === p.id) { P.w = Math.max(P.w, 0.05); P.x = H.x1 - p.x; P.y = clamp(H.y1 - 0.2, 0.1, 0.85); P.z = H.z1 - p.z }
      want = P.w > 0.02 ? 1 - ramp(ht, lift + 0.02, lift + 0.22) : 0
    }
    P.w += (want - P.w) * Math.min(1, (want > P.w ? 24 : 16) * dt)
    if (P.w > 0.01) reachLeg(r, k, p.x + P.x + fx * 0.1 * hitE, P.y + 0.22 * hitE - 0.05 * give, p.z + P.z + fz * 0.1 * hitE, a.ang + (k === 0 ? 1 : -1) * 0.9, P.w)
  }

  // ------------------------------------------------ mãos apoiadas nos joelhos (espera e cansaço)
  if (a.knees > 0.02 && p.onGround) for (let i = 0 as 0 | 1; i < 2; i++) {
    const K = r.knee[i].getWorldPosition(wp)
    reachArm(r, i, K.x + fx * 0.05, K.y + 0.075, K.z + fz * 0.05, a.ang, a.knees)
  }

  // ------------------------------------------------ nada do corpo atravessa a rede
  if (fute && !p.out && Math.abs(p.x) < 2 && Math.abs(p.z) < COURT.netHalfD) {
    const d = teamDir(p.team)
    let far = -9
    const see = (o: THREE.Object3D) => { far = Math.max(far, o.getWorldPosition(wp).x * d) }
    see(r.head); see(r.chest); see(r.hips)
    for (let i = 0; i < 2; i++) {
      see(r.anchor.toe[i]); see(r.foot[i]); see(r.knee[i]); see(r.elbow[i])
      far = Math.max(far, r.elbow[i].localToWorld(wp.set(0, -0.36, 0)).x * d)
    }
    // recua só o que passou, na hora: o limite de posição já cuida do resto
    const over = far + NET_GAP.skin
    if (over > 0) { p.x -= d * over; if (p.vx * d > 0) p.vx = 0; r.root.position.x = p.x; r.root.updateMatrixWorld(true) }
  }

  // ------------------------------------------------ hitbox dinâmica (posições mundiais)
  const c = a.c
  c.prevToe.x = c.toe[k].x; c.prevToe.y = c.toe[k].y; c.prevToe.z = c.toe[k].z
  readContacts(a)
}

/** pontos de contato lidos do esqueleto (também no replay e no online, onde só os ossos são escritos) */
export function readContacts(a: Anim) {
  const r = a.rig, c = a.c
  for (let i = 0; i < 2; i++) {
    readXYZ(r.anchor.toe[i], c.toe[i])
    readXYZ(r.anchor.instep[i], c.instep[i])
    readXYZ(r.knee[i], c.knee[i])
    readXYZ(r.leg[i], c.hip[i])
  }
  readXYZ(r.anchor.chest, c.chest)
  readXYZ(r.anchor.head, c.head)
  readXYZ(r.hips, c.pelvis)
  readXYZ(r.neck, c.neck)
}

/** Peito: extensão lombar ~35°, peito para cima/frente, braços abertos, joelhos amortecendo */
export function poseChest(q: Pose, hit: number, give = 0) {
  q.hipsX = 0.12 - 0.05 * hit
  q.hipsY = -0.1 + 0.08 * hit - 0.09 * give // os joelhos cedem com o peso da bola
  q.spineX = -0.6 + 0.2 * hit - 0.08 * give // ~34° de extensão; no contato o peito empurra para cima
  q.chestX = -0.18 - 0.1 * hit
  q.neckX = -0.3 + 0.1 * hit; q.headX = -0.1
  q.spineZ = 0; q.spineY = 0
  for (let i = 0; i < 2; i++) {
    setLeg(q, i, -0.32 + 0.22 * hit - 0.24 * give, 0.08, 0.1, 0.62 - 0.45 * hit + 0.44 * give, 0.28 - 0.15 * hit - 0.2 * give)
    // braços abertos lateralmente com rotação externa dos ombros
    setArm(q, i, 0.2 - 0.35 * hit + 0.15 * give, 1.2 + 0.15 * hit - 0.2 * give, 0.7, -0.35)
  }
}

/** Chapa: perna de apoio plantada, quadril girando, perna de ataque abduzida ~60° e tornozelo a 90° */
export function poseChapa(q: Pose, k: number, reach: number, hit: number, grounded: boolean, give = 0) {
  const o = 1 - k
  const sk = k === 0 ? 1 : -1
  q.hipsYaw = sk * (0.32 + 0.1 * hit)
  q.hipsX = -0.06
  q.hipsY = -0.07 - 0.05 * give
  q.spineZ = sk * 0.3 // contrapeso: tronco inclina para o lado da perna de apoio
  q.spineY = -sk * 0.2
  q.spineX = -0.14 // tronco levemente para trás, abrindo espaço para a perna subir
  q.neckX = 0.45 // olhando para a bola
  // perna de apoio levemente flexionada
  setLeg(q, o, (grounded ? -0.12 : -0.4) - 0.13 * give, 0.02, 0, (grounded ? 0.42 : 0.9) + 0.24 * give, 0.3 - 0.1 * give)
  // perna de ataque: flexão segue a altura da bola, abdução ~60°, rotação externa expõe a face interna
  const flex = -(0.35 + 1.75 * reach) - 0.35 * hit + 0.16 * give // o pé desce com a bola antes de levantar
  setLeg(q, k, flex, 1.0, 1.1, 1.5 - 0.45 * reach - 0.35 * hit, -0.3, -0.45)
  // braços para equilíbrio
  setArm(q, k, -0.25, 0.75, 0.2, -0.4)
  setArm(q, o, -0.45, 1.0, 0.2, -0.35)
}

/** Cabeçada: pescoço e tronco armam para trás e estendem rápido para frente no contato */
export function poseHeader(q: Pose, hit: number, air: number, give = 0) {
  q.spineX = -0.28 + 0.75 * hit - 0.1 * give
  q.hipsX = q.hipsX * 0.5 - 0.05 + 0.15 * hit
  q.chestX = -0.08 + 0.2 * hit
  q.neckX = -0.5 + 1.05 * hit - 0.12 * give
  q.headX = -0.15 + 0.3 * hit
  const up = 0.6 + 0.4 * air
  setArm(q, 0, -0.55 * up - 0.4 * hit, 0.55, 0.2, -0.35)
  setArm(q, 1, -0.55 * up - 0.4 * hit, 0.55, 0.2, -0.35)
}
