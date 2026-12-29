/**
 * Esqueleto procedural articulado (rig) do jogador.
 *
 * A MESMA hierarquia de THREE.Group é usada pelo motor (física, 120 Hz, roda em
 * Node) e pelo componente visual: o motor resolve a pose, aplica as rotações por
 * pivô e lê as posições mundiais (getWorldPosition) do pé, tórax e cabeça para a
 * hitbox dinâmica; o <Character> só copia as transformações locais de cada osso.
 *
 *   root ─ hips ─ spine ─ chest ─ neck ─ head
 *               │                 ├ armL ─ elbowL
 *               │                 └ armR ─ elbowR
 *               ├ legL ─ kneeL ─ footL
 *               └ legR ─ kneeR ─ footR
 *
 * Convenções (espaço local do personagem, olhando para +Z, Y para cima):
 *  - perna/braço índice 0 fica em +X, índice 1 em −X (S[i] = ±1)
 *  - rotation.x negativa em perna/braço = flexão para frente; positiva no joelho = dobrar
 *  - rotation.z com sinal S[i] = abdução (abrir para fora)
 *  - rotation.y com sinal S[i] = rotação externa (joelho/ombro girando para fora)
 */
import * as THREE from 'three'

export const RIG_SCALE = 1.0
/** tamanho em relação à escala 0,88, em que as alturas de contato foram calibradas */
export const SIZE = RIG_SCALE / 0.88
export const HIPS_Y = 1.083
export const S = [1, -1] as const

/** Dimensões dos ossos (unidades locais, antes da escala) compartilhadas com o visual. */
export const BONE = {
  // proporções das artes: perna mais curta e tronco mais longo que o humano real (quadril 6 cm abaixo),
  // com peito, ombros e cabeça na altura de sempre — a hitbox de cima não muda.
  // Manter igual a assets/blender/gerar_personagens_realistas.py
  hipW: 0.133, hipDrop: -0.005, thigh: 0.482, shin: 0.514,
  spineY: 0.124, chestY: 0.191, neckY: 0.416, headY: 0.118,
  shoulderX: 0.242, shoulderY: 0.29, upperArm: 0.306,
}

export type Side = 0 | 1

export interface Rig {
  root: THREE.Group
  hips: THREE.Group
  spine: THREE.Group
  chest: THREE.Group
  neck: THREE.Group
  head: THREE.Group
  leg: [THREE.Group, THREE.Group]
  knee: [THREE.Group, THREE.Group]
  foot: [THREE.Group, THREE.Group]
  arm: [THREE.Group, THREE.Group]
  elbow: [THREE.Group, THREE.Group]
  /** pontos de contato (filhos dos ossos) */
  anchor: {
    toe: [THREE.Object3D, THREE.Object3D]
    instep: [THREE.Object3D, THREE.Object3D]
    chest: THREE.Object3D
    head: THREE.Object3D
  }
}

/** Ossos na ordem usada para copiar as transformações para o visual. */
export function boneList(r: Rig): THREE.Object3D[] {
  return [
    r.root, r.hips, r.spine, r.chest, r.neck, r.head,
    r.leg[0], r.knee[0], r.foot[0], r.leg[1], r.knee[1], r.foot[1],
    r.arm[0], r.elbow[0], r.arm[1], r.elbow[1],
  ]
}

function grp(parent: THREE.Object3D | null, x: number, y: number, z: number, order: THREE.EulerOrder = 'XYZ') {
  const o = new THREE.Group()
  o.position.set(x, y, z)
  o.rotation.order = order
  if (parent) parent.add(o)
  return o
}
function anchor(parent: THREE.Object3D, x: number, y: number, z: number) {
  const o = new THREE.Object3D()
  o.position.set(x, y, z)
  parent.add(o)
  return o
}

export function createRig(): Rig {
  const root = grp(null, 0, 0, 0, 'YXZ')
  root.scale.setScalar(RIG_SCALE)
  const hips = grp(root, 0, HIPS_Y, 0, 'YXZ')
  const spine = grp(hips, 0, BONE.spineY, 0)
  const chest = grp(spine, 0, BONE.chestY, 0)
  const neck = grp(chest, 0, BONE.neckY, 0)
  const head = grp(neck, 0, BONE.headY, 0)
  const leg = [0, 1].map((i) => grp(hips, S[i] * BONE.hipW, BONE.hipDrop, 0, 'XZY')) as [THREE.Group, THREE.Group]
  const knee = [0, 1].map((i) => grp(leg[i], 0, -BONE.thigh, 0)) as [THREE.Group, THREE.Group]
  const foot = [0, 1].map((i) => grp(knee[i], 0, -BONE.shin, 0, 'XZY')) as [THREE.Group, THREE.Group]
  const arm = [0, 1].map((i) => grp(chest, S[i] * BONE.shoulderX, BONE.shoulderY, 0, 'XZY')) as [THREE.Group, THREE.Group]
  const elbow = [0, 1].map((i) => grp(arm[i], 0, -BONE.upperArm, 0)) as [THREE.Group, THREE.Group]
  return {
    root, hips, spine, chest, neck, head, leg, knee, foot, arm, elbow,
    anchor: {
      // peito do pé / sola (ponta) e face interna (chapa)
      toe: [anchor(foot[0], 0, -0.065, 0.14), anchor(foot[1], 0, -0.065, 0.14)],
      instep: [anchor(foot[0], -S[0] * 0.055, -0.05, 0.06), anchor(foot[1], -S[1] * 0.055, -0.05, 0.06)],
      chest: anchor(chest, 0, 0.12, 0.15),
      head: anchor(head, 0, 0.1, 0.09),
    },
  }
}

/* ------------------------------------------------------------------ */
/* Pose: canais escalares (ângulos em rad) suavizados com damp           */

export const POSE_KEYS = [
  'hipsY', 'hipsX', 'hipsZ', 'hipsYaw',
  'spineX', 'spineZ', 'spineY', 'chestX', 'neckX', 'headX',
  'legX0', 'legZ0', 'legY0', 'kneeX0', 'footX0', 'footZ0',
  'legX1', 'legZ1', 'legY1', 'kneeX1', 'footX1', 'footZ1',
  'armX0', 'armZ0', 'armY0', 'elbowX0',
  'armX1', 'armZ1', 'armY1', 'elbowX1',
] as const
export type PoseKey = typeof POSE_KEYS[number]
export type Pose = Record<PoseKey, number>

export function newPose(): Pose {
  const p = {} as Pose
  for (const k of POSE_KEYS) p[k] = 0
  return p
}
export function copyPose(dst: Pose, src: Pose) {
  for (const k of POSE_KEYS) dst[k] = src[k]
  return dst
}
/** dst = a + (b - a) * t */
export function lerpPose(dst: Pose, a: Pose, b: Pose, t: number) {
  for (const k of POSE_KEYS) dst[k] = a[k] + (b[k] - a[k]) * t
  return dst
}

/**
 * Mola com amortecimento crítico (solução exata, estável em qualquer passo): mesmo atraso médio de
 * um damp exponencial com esse lambda, mas a velocidade é contínua — nenhum gesto começa ou muda de repente.
 */
export function springPose(cur: Pose, vel: Pose, target: Pose, lambda: number, dt: number) {
  const w = 2 * lambda, e = Math.exp(-w * dt)
  for (const k of POSE_KEYS) {
    const d = cur[k] - target[k], j = (vel[k] + w * d) * dt
    cur[k] = target[k] + (d + j) * e
    vel[k] = (vel[k] - w * j) * e
  }
}

/** Aplica a pose (ângulos) aos pivôs do rig. */
export function applyPose(r: Rig, q: Pose) {
  r.hips.position.y = HIPS_Y + q.hipsY
  r.hips.rotation.set(q.hipsX, q.hipsYaw, q.hipsZ)
  r.spine.rotation.set(q.spineX, q.spineY, q.spineZ)
  r.chest.rotation.set(q.chestX, 0, 0)
  r.neck.rotation.set(q.neckX, 0, 0)
  r.head.rotation.set(q.headX, 0, 0)
  r.leg[0].rotation.set(q.legX0, q.legY0, q.legZ0)
  r.leg[1].rotation.set(q.legX1, q.legY1, q.legZ1)
  r.knee[0].rotation.set(q.kneeX0, 0, 0)
  r.knee[1].rotation.set(q.kneeX1, 0, 0)
  r.foot[0].rotation.set(q.footX0, 0, q.footZ0)
  r.foot[1].rotation.set(q.footX1, 0, q.footZ1)
  r.arm[0].rotation.set(q.armX0, q.armY0, q.armZ0)
  r.arm[1].rotation.set(q.armX1, q.armY1, q.armZ1)
  r.elbow[0].rotation.set(q.elbowX0, 0, 0)
  r.elbow[1].rotation.set(q.elbowX1, 0, 0)
}

/* Acesso por lado (perna de ataque k / apoio) sem alocar strings novas */
const LEG = [
  { x: 'legX0', z: 'legZ0', y: 'legY0', knee: 'kneeX0', fx: 'footX0', fz: 'footZ0' },
  { x: 'legX1', z: 'legZ1', y: 'legY1', knee: 'kneeX1', fx: 'footX1', fz: 'footZ1' },
] as const
const ARM = [
  { x: 'armX0', z: 'armZ0', y: 'armY0', elbow: 'elbowX0' },
  { x: 'armX1', z: 'armZ1', y: 'armY1', elbow: 'elbowX1' },
] as const

export function setLeg(q: Pose, i: number, flex: number, abd: number, rot: number, knee: number, ankle: number, ankleZ = 0) {
  const L = LEG[i]
  q[L.x] = flex; q[L.z] = S[i] * abd; q[L.y] = S[i] * rot; q[L.knee] = knee; q[L.fx] = ankle; q[L.fz] = S[i] * ankleZ
}
export function setArm(q: Pose, i: number, flex: number, abd: number, rot: number, elbow: number) {
  const A = ARM[i]
  q[A.x] = flex; q[A.z] = S[i] * abd; q[A.y] = S[i] * rot; q[A.elbow] = elbow
}
