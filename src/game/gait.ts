/**
 * Passo na areia: o pé que apoia fica plantado no lugar e o corpo passa por cima dele, em vez de as pernas
 * balançarem enquanto o corpo desliza.
 *
 *  - andando ou correndo, cada pé alterna apoio (parado no mundo) e voo até onde o corpo vai estar;
 *    vale para qualquer direção: de frente, de lado e de costas;
 *  - quase parado, os pés ficam onde estão e dão um passo de ajuste quando o corpo gira ou se afasta deles.
 *
 * Roda depois da pose: resolve quadril → joelho → tornozelo (IK de dois ossos) e mistura com a pose pelo peso de
 * cada perna. Perna que chuta, salta ou está no chão fica livre (peso 0) e segue só a pose.
 */
import * as THREE from 'three'
import { BONE, RIG_SCALE, S, type Rig } from './rig'

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const smooth = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t) }
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

const A = BONE.thigh * RIG_SCALE, B = BONE.shin * RIG_SCALE, L = A + B
/** altura do tornozelo com a sola na areia e distância dele até a ponta que empurra */
const ANKLE = 0.066 * RIG_SCALE, BALL = 0.12 * RIG_SCALE
/** passo de ajuste: erro que o dispara (m, rad) e duração (s) */
const ADJ = { d: 0.13, a: 0.55, t: 0.19, far: 0.34 }

export interface FootState {
  /** apoio no mundo (projeção do tornozelo com o pé inteiro na areia) e direção do pé */
  x: number; z: number; yaw: number
  /** onde está agora, com altura e inclinação (calcanhar para cima = +) */
  cx: number; cy: number; cz: number; pitch: number
  /** voo: de onde saiu e em que ponto do ciclo · passo de ajuste em curso (s, −1 = nenhum) */
  fx: number; fz: number; fyaw: number; fpitch: number; u0: number
  air: boolean
  adj: number
  /** peso sobre a pose (0 = perna livre) */
  w: number
}
export interface Gait { foot: [FootState, FootState]; moving: boolean; sink: number; slide: number; vx: number; vz: number; af: number; al: number; plants: number }
const newFoot = (): FootState => ({ x: 0, z: 0, yaw: 0, cx: 0, cy: ANKLE, cz: 0, pitch: 0, fx: 0, fz: 0, fyaw: 0, fpitch: 0, u0: 0, air: false, adj: -1, w: 0 })
export const newGait = (): Gait => ({ foot: [newFoot(), newFoot()], moving: false, sink: 0, slide: 0, vx: 0, vz: 0, af: 0, al: 0, plants: 0 })

/** ciclos por segundo e fração do ciclo em que o pé fica na areia, pela velocidade */
export const cadence = (sp: number) => mix(1.35, 2.6, clamp((sp - 0.6) / 5.4, 0, 1))
const duty = (sp: number) => mix(0.6, 0.34, clamp((sp - 0.8) / 4.6, 0, 1))
/** fase (rad) em que o pé 0 toca a areia: casa com o balanço dos braços da corrida em pose.ts */
const LAND = 0.72 * Math.PI

const h = new THREE.Vector3(), t = new THREE.Vector3(), n = new THREE.Vector3(), f = new THREE.Vector3(), k = new THREE.Vector3()
const ax = new THREE.Vector3(), ay = new THREE.Vector3(), az = new THREE.Vector3(), v = new THREE.Vector3()
const m = new THREE.Matrix4(), qh = new THREE.Quaternion(), qt = new THREE.Quaternion(), qs = new THREE.Quaternion(), qf = new THREE.Quaternion(), q = new THREE.Quaternion()
const e = new THREE.Euler(0, 0, 0, 'YXZ')

/** leva o tornozelo até o alvo com o joelho apontando para `yaw`; w mistura com a pose atual */
function solveLeg(r: Rig, i: 0 | 1, s: FootState, kneeYaw: number, w: number) {
  h.setFromMatrixPosition(r.leg[i].matrixWorld)
  t.set(s.cx, s.cy, s.cz)
  n.copy(t).sub(h)
  const d = clamp(n.length(), 0.25, L * 0.998)
  n.normalize()
  f.set(Math.sin(kneeYaw), 0.05, Math.cos(kneeYaw))
  f.addScaledVector(n, -f.dot(n)).normalize()
  const c = clamp((A * A + d * d - B * B) / (2 * A * d), -1, 1), sn = Math.sqrt(1 - c * c)
  k.copy(h).addScaledVector(n, A * c).addScaledVector(f, A * sn)
  t.copy(h).addScaledVector(n, d)
  ax.crossVectors(f, n).normalize() // eixo da dobradiça do joelho (+X do personagem)
  const basis = (from: THREE.Vector3, to: THREE.Vector3, out: THREE.Quaternion) => {
    ay.copy(from).sub(to).normalize(); az.crossVectors(ax, ay).normalize()
    out.setFromRotationMatrix(m.makeBasis(ax, ay, az))
  }
  basis(h, k, qt); basis(k, t, qs)
  qf.setFromEuler(e.set(s.pitch, s.yaw, 0))
  r.hips.matrixWorld.decompose(v, qh, k)
  r.leg[i].quaternion.slerp(q.copy(qh).invert().multiply(qt), w)
  r.knee[i].quaternion.slerp(q.copy(qt).invert().multiply(qs), w)
  r.foot[i].quaternion.slerp(q.copy(qs).invert().multiply(qf), w)
}

/** leva a face interna do pé `i` até o ponto (x, y, z), com o joelho aberto para `kneeYaw`; o pé mantém o giro da pose */
export function reachLeg(r: Rig, i: 0 | 1, x: number, y: number, z: number, kneeYaw: number, w: number) {
  r.foot[i].matrixWorld.decompose(v, qf, k)
  t.setFromMatrixPosition(r.foot[i].matrixWorld)
  n.setFromMatrixPosition(r.anchor.instep[i].matrixWorld).sub(t) // do tornozelo até a face interna
  h.setFromMatrixPosition(r.leg[i].matrixWorld)
  t.set(x, y, z).sub(n)
  n.copy(t).sub(h)
  const d = clamp(n.length(), 0.3, L * 0.97)
  n.normalize()
  f.set(Math.sin(kneeYaw), 0.35, Math.cos(kneeYaw))
  f.addScaledVector(n, -f.dot(n)).normalize()
  const c = clamp((A * A + d * d - B * B) / (2 * A * d), -1, 1), sn = Math.sqrt(1 - c * c)
  k.copy(h).addScaledVector(n, A * c).addScaledVector(f, A * sn)
  t.copy(h).addScaledVector(n, d)
  ax.crossVectors(f, n).normalize()
  const basis = (from: THREE.Vector3, to: THREE.Vector3, out: THREE.Quaternion) => {
    ay.copy(from).sub(to).normalize(); az.crossVectors(ax, ay).normalize()
    out.setFromRotationMatrix(m.makeBasis(ax, ay, az))
  }
  basis(h, k, qt); basis(k, t, qs)
  r.hips.matrixWorld.decompose(v, qh, k)
  r.leg[i].quaternion.slerp(q.copy(qh).invert().multiply(qt), w)
  r.knee[i].quaternion.slerp(q.copy(qt).invert().multiply(qs), w)
  r.foot[i].quaternion.slerp(q.copy(qs).invert().multiply(qf), w)
  r.leg[i].updateMatrixWorld(true)
}

const UP = BONE.upperArm * RIG_SCALE, FORE = 0.39 * RIG_SCALE
/** apoia a palma da mão `i` no ponto (x, y, z), com o cotovelo para trás e para fora */
export function reachArm(r: Rig, i: 0 | 1, x: number, y: number, z: number, yaw: number, w: number) {
  h.setFromMatrixPosition(r.arm[i].matrixWorld)
  n.set(x, y, z).sub(h)
  const d = clamp(n.length(), 0.2, (UP + FORE) * 0.985)
  n.normalize()
  const s = Math.sin(yaw), c0 = Math.cos(yaw)
  f.set(-s * 0.7 + c0 * S[i], 0.15, -c0 * 0.7 - s * S[i])
  f.addScaledVector(n, -f.dot(n)).normalize()
  const c = clamp((UP * UP + d * d - FORE * FORE) / (2 * UP * d), -1, 1), sn = Math.sqrt(1 - c * c)
  k.copy(h).addScaledVector(n, UP * c).addScaledVector(f, UP * sn)
  t.copy(h).addScaledVector(n, d)
  ax.crossVectors(n, f).normalize()
  ay.copy(h).sub(k).normalize(); az.crossVectors(ax, ay).normalize(); qt.setFromRotationMatrix(m.makeBasis(ax, ay, az))
  ay.copy(k).sub(t).normalize(); az.crossVectors(ax, ay).normalize(); qs.setFromRotationMatrix(m.makeBasis(ax, ay, az))
  r.chest.matrixWorld.decompose(v, qh, k)
  r.arm[i].quaternion.slerp(q.copy(qh).invert().multiply(qt), w)
  r.elbow[i].quaternion.slerp(q.copy(qt).invert().multiply(qs), w)
  r.arm[i].updateMatrixWorld(true)
}

export interface GaitIn {
  x: number; z: number; vx: number; vz: number; ang: number; phase: number
  /** peso pedido para cada perna (0 = livre) e se está no chão */
  want: [number, number]
  ground: boolean
}

/** avança os pés e aplica no rig (já com a pose deste passo e as matrizes atualizadas) */
export function stepGait(G: Gait, r: Rig, p: GaitIn, dt: number) {
  const sp = Math.hypot(p.vx, p.vz)
  G.moving = G.moving ? sp > 0.55 : sp > 0.95
  const D = duty(sp), T = 1 / cadence(sp), stance = D * T
  const sin = Math.sin(p.ang), cos = Math.cos(p.ang)
  // de lado as pernas abrem e fecham; de frente os pés quase seguem uma linha
  const lat = sp > 0.1 ? Math.abs(p.vx * cos - p.vz * sin) / sp : 0
  const wide = mix(mix(0.13, 0.085, clamp(sp / 5, 0, 1)), 0.2, lat) * RIG_SCALE
  // o pé aponta para onde o corpo vai, até onde o quadril deixa
  const go = sp > 0.6 ? wrap(Math.atan2(p.vx, p.vz) - p.ang) : 0
  const turn = Math.abs(go) < 2 ? clamp(go, -0.55, 0.55) * clamp(sp / 3, 0, 1) : 0
  // passo lateral de defesa: o pé de trás chega logo depois do da frente e fecha sem cruzar
  const vl = p.vx * cos - p.vz * sin, trail = vl > 0 ? 1 : 0
  const slide = smooth((lat - 0.55) / 0.35) * (1 - smooth((sp - 3) / 1.6))
  G.slide += (slide - G.slide) * Math.min(1, 12 * dt)
  let need = 0
  for (let i = 0 as 0 | 1; i < 2; i++) {
    const s = G.foot[i], o = G.foot[1 - i]
    s.w += (p.want[i] - s.w) * Math.min(1, (p.want[i] < s.w ? 26 : 13) * dt)
    // onde a pose põe este pé
    h.setFromMatrixPosition(r.foot[i].matrixWorld)
    v.setFromMatrixColumn(r.foot[i].matrixWorld, 2).normalize()
    const homeYaw = Math.abs(v.y) > 0.9 ? p.ang : Math.atan2(v.x, v.z)
    const lost = Math.hypot(s.cx - p.x, s.cz - p.z) > 1.1 // mudou de lugar (saque, troca de lado): o pé vai junto
    if (s.w < 0.06 || !p.ground || lost) { // perna livre: guarda a posição da pose para plantar ali
      s.x = s.cx = s.fx = h.x; s.z = s.cz = s.fz = h.z; s.cy = Math.max(ANKLE, h.y); s.yaw = s.fyaw = homeYaw; s.pitch = s.fpitch = 0
      s.air = false; s.adj = -1
      continue
    }
    const side = S[i]
    if (G.moving) {
      s.adj = -1
      const u = (((p.phase + i * Math.PI - LAND) / (2 * Math.PI) + (i === trail ? 0.2 * G.slide : 0)) % 1 + 1) % 1
      if (u < D) {
        if (s.air) { s.air = false; s.x = s.cx; s.z = s.cz; G.plants++ }
        // apoio: o calcanhar sobe no fim, girando sobre a ponta do pé
        const lift = smooth((u / D - 0.45) / 0.55) * clamp(sp / 4, 0.25, 1)
        const back = p.vx * Math.sin(s.yaw) + p.vz * Math.cos(s.yaw) > -0.5 * sp ? 1 : 0.25 // de costas a ponta não empurra
        s.pitch = mix(s.pitch, 0.85 * lift * back, Math.min(1, 30 * dt))
      } else {
        if (!s.air) { s.air = true; s.fx = s.cx; s.fz = s.cz; s.fyaw = s.yaw; s.fpitch = s.pitch; s.u0 = Math.min(u, 0.9) }
        const a = clamp((u - s.u0) / (1 - s.u0), 0, 1), left = (1 - u) * T
        // pousa à frente de onde o quadril vai estar, metade do que o corpo anda durante o apoio
        const ahead = left + stance * (0.44 + (i === trail ? -0.3 : 0.08) * G.slide)
        const tx = p.x + p.vx * ahead + cos * side * (wide), tz = p.z + p.vz * ahead - sin * side * wide
        const g = smooth(a) * 0.65 + a * 0.35
        s.cx = mix(s.fx, tx, g); s.cz = mix(s.fz, tz, g)
        s.yaw = s.fyaw + wrap(p.ang + turn + side * 0.1 - s.fyaw) * smooth(a)
        s.pitch = a < 0.6 ? mix(s.fpitch, 0.55 * clamp(sp / 4, 0, 1), a / 0.6) : mix(0.55 * clamp(sp / 4, 0, 1), -0.12, (a - 0.6) / 0.4)
        s.cy = ANKLE + (0.06 + 0.27 * clamp((sp - 1) / 5, 0, 1) * (1 - 0.55 * lat)) * Math.sin(Math.PI * Math.pow(a, 0.8))
        s.x = s.cx; s.z = s.cz
      }
    } else {
      // quase parado: pé plantado, e um passo curto quando a pose ou o corpo se afastam dele
      if (s.air) { s.air = false; if (s.cy > ANKLE + 0.02) { s.adj = 0.45 * ADJ.t; s.fx = s.cx; s.fz = s.cz; s.fyaw = s.yaw } }
      const hx = h.x + p.vx * 0.08, hz = h.z + p.vz * 0.08
      const err = Math.hypot(hx - s.x, hz - s.z), da = Math.abs(wrap(homeYaw - s.yaw))
      if (s.adj < 0 && (err > ADJ.d || da > ADJ.a) && (o.adj < 0 || err > ADJ.far || o.adj > 0.6 * ADJ.t)) { s.adj = 0; s.fx = s.cx; s.fz = s.cz; s.fyaw = s.yaw }
      if (s.adj >= 0) {
        s.adj += dt
        const a = clamp(s.adj / ADJ.t, 0, 1), g = smooth(a)
        s.cx = s.x = mix(s.fx, hx, g); s.cz = s.z = mix(s.fz, hz, g)
        s.yaw = s.fyaw + wrap(homeYaw - s.fyaw) * g
        s.cy = ANKLE + (0.045 + 0.1 * Math.min(err, 0.5)) * Math.sin(Math.PI * a)
        s.pitch = 0.3 * Math.sin(Math.PI * a) * (1 - a)
        if (a >= 1) { s.adj = -1; s.cy = ANKLE; G.plants++ }
      } else s.pitch *= Math.max(0, 1 - 20 * dt)
    }
    if (!s.air && s.adj < 0) {
      // sola na areia: com o calcanhar no ar o tornozelo gira em volta da ponta do pé
      const c = Math.cos(s.pitch), sn = Math.sin(s.pitch), slide = BALL * (1 - c) + ANKLE * sn
      s.cx = s.x + Math.sin(s.yaw) * slide; s.cz = s.z + Math.cos(s.yaw) * slide
      s.cy = ANKLE * c + BALL * Math.max(0, sn)
      // o quadril precisa baixar para a perna alcançar o apoio
      h.setFromMatrixPosition(r.leg[i].matrixWorld)
      const dx = h.x - s.cx, dz = h.z - s.cz, hy = s.cy + Math.sqrt(Math.max(0.2, (L * 0.99) ** 2 - dx * dx - dz * dz))
      need = Math.max(need, (h.y - hy) * s.w)
    }
  }
  G.sink += (clamp(need, 0, 0.2) - G.sink) * Math.min(1, (need > G.sink ? 38 : 14) * dt)
  if (G.foot[0].w < 0.01 && G.foot[1].w < 0.01) return
  if (G.sink > 1e-4) { r.hips.position.y -= G.sink / RIG_SCALE; r.root.updateMatrixWorld(true) }
  for (let i = 0 as 0 | 1; i < 2; i++) {
    const s = G.foot[i]
    if (s.w < 0.01) continue
    solveLeg(r, i, s, p.ang + wrap(s.yaw - p.ang) * 0.6 + S[i] * 0.06, s.w)
  }
  r.root.updateMatrixWorld(true)
}
