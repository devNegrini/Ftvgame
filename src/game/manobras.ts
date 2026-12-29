/**
 * Movimentos da altinha: cada toque ou manobra é uma sequência de poses-chave em volta do instante do
 * contato (t = 0). O ponto em que a bola precisa estar é medido no próprio esqueleto na pose do contato,
 * então o atleta se coloca para o pé, a coxa, o peito ou a testa encontrar a bola de verdade.
 * Sem DOM/React: roda no motor e em Node.
 */
import * as THREE from 'three'
import { HIPS_Y, applyPose, copyPose, createRig, lerpPose, newPose, setArm, setLeg, type Pose, type Rig } from './rig'
import { SHARK, lieKey, poseChapa, poseChest, poseHeader, sitKey } from './pose'
import { BALL_R } from './constants'

export type TrickId = 'chapa' | 'coxa' | 'peito' | 'cabeca' | 'letra' | 'corte' | 'shark' | 'bike' | 'voleio' | 'escorpiao'

export interface Trick {
  id: TrickId
  nome: string
  /** valor na nota (cheio só na primeira vez) */
  pts: number
  /** antecedência mínima para o movimento sair (s antes do contato) e quanto dura depois dele */
  lead: number
  tail: number
  /** a bola sai rápida e para baixo: quem recebe tem que defender */
  attack?: boolean
  /** salto: início, fim (s em volta do contato) e altura */
  jump?: [number, number, number]
  /** para onde o corpo aponta no contato, em relação ao alvo (rad; espelhado pela perna) */
  yaw?: number
  pt: 'instep' | 'toe' | 'thigh' | 'chest' | 'head'
  /** do osso ao centro da bola: lado (para fora da perna de ataque), cima, frente */
  off: [number, number, number]
  keys: (k: 0 | 1) => [number, Pose][]
}

const sgn = (k: number) => (k === 0 ? 1 : -1)
const make = (f: (q: Pose) => void) => { const q = newPose(); f(q); return q }
const mix = (a: Pose, b: Pose, t: number) => lerpPose(newPose(), a, b, t)

/** postura baixa de quem se prepara para saltar ou acabou de cair em pé */
const crouch = make((q) => {
  q.hipsY = -0.17; q.hipsX = 0.28; q.spineX = 0.22; q.neckX = -0.35
  for (let i = 0; i < 2; i++) { setLeg(q, i, -0.95, 0.12, 0.12, 1.15, -0.45); setArm(q, i, 0.55, 0.3, 0, -0.6) }
})
const stand = make((q) => {
  q.hipsY = -0.05; q.spineX = 0.08; q.neckX = -0.1
  for (let i = 0; i < 2; i++) { setLeg(q, i, -0.3, 0.14, 0.15, 0.5, -0.15); setArm(q, i, -0.35, 0.42, 0, -0.85) }
})
/** de bruços na areia, apoiado nos braços (fim do escorpião) */
const prone = make((q) => {
  q.hipsY = 0.2 - HIPS_Y; q.hipsX = 1.42; q.spineX = -0.2; q.chestX = -0.12; q.neckX = -0.5; q.headX = -0.1
  for (let i = 0; i < 2; i++) { setLeg(q, i, 0.05, 0.14, 0.1, 0.25 + 0.3 * i, 0.5); setArm(q, i, -1.15, 0.75, 0, -1.35) }
})

const chapa = (k: number, reach: number, hit: number) => make((q) => poseChapa(q, k, reach, hit, true))

const coxa = (k: number, up: number) => make((q) => {
  const o = 1 - k
  q.hipsY = -0.04; q.hipsX = -0.08; q.spineX = -0.1; q.neckX = 0.4; q.spineZ = sgn(k) * 0.08
  setLeg(q, k, -1.0 - 0.55 * up, 0.1, 0.12, 1.35 + 0.15 * up, 0.35)
  setLeg(q, o, -0.12, 0.05, 0.05, 0.3 - 0.12 * up, -0.05)
  setArm(q, k, 0.15, 0.85, 0.2, -0.5); setArm(q, o, -0.45, 0.95, 0.2, -0.5)
})

/** letra: a perna de ataque passa por trás da de apoio */
const letra = (k: number, sw: number) => make((q) => {
  const o = 1 - k, s = sgn(k)
  q.hipsY = -0.08; q.hipsYaw = s * (0.35 - 0.5 * sw); q.spineY = -s * 0.25; q.spineX = 0.05; q.neckX = 0.25; q.spineZ = s * 0.14
  setLeg(q, k, 0.5 - 0.2 * sw, -0.12 - 0.5 * sw, 0.35, 1.0 - 0.25 * sw, 0.45)
  setLeg(q, o, -0.22, 0.04, 0.1, 0.45, -0.18)
  setArm(q, k, -0.7, 0.9, 0.2, -0.45); setArm(q, o, 0.25, 1.1, 0.2, -0.4)
})

/** bicicleta: costas para o alvo, corpo deitado no ar, pés trocando em tesoura */
const bike = (k: number, u: number) => make((q) => {
  const o = 1 - k
  // u: 0 = subindo (perna de impulso na frente) · 1 = contato · 1.4 = acompanhamento
  q.hipsX = -0.5 - 0.95 * u; q.spineX = 0.12 * u; q.neckX = 0.45; q.headX = 0.12
  setLeg(q, k, 0.1 - 1.75 * u, 0.06, 0, 1.3 - 1.15 * Math.min(1, u), 0.55)
  setLeg(q, o, -1.75 + 1.35 * u, 0.08, 0, 0.9 + 0.35 * u, 0.4)
  setArm(q, k, 0.2, 1.25, 0.2, -0.25); setArm(q, o, -0.3, 1.35, 0.2, -0.3)
})

/** voleio: corpo tomba para o lado do apoio e a perna varre na horizontal */
const voleio = (k: number, sw: number) => make((q) => {
  const o = 1 - k, s = sgn(k)
  q.hipsZ = s * 0.95; q.hipsYaw = s * (0.75 - 1.15 * sw); q.hipsX = -0.15; q.spineZ = -s * 0.1; q.spineY = s * (0.3 - 0.5 * sw); q.neckX = 0.1
  setLeg(q, k, 0.25 - 1.45 * sw, 0.42, 0.1, 1.35 - 1.15 * Math.min(1, sw), 0.6)
  setLeg(q, o, -0.35, 0.1, 0, 1.15, 0.35)
  setArm(q, k, -0.5 + 0.7 * sw, 1.2, 0.2, -0.4); setArm(q, o, -0.4, 1.25, 0.2, -0.3)
})

/** escorpião: mergulho para a frente e a sola sobe por trás, por cima das costas */
const escorpiao = (k: number, u: number) => make((q) => {
  const o = 1 - k
  q.hipsX = 0.35 + 0.95 * u; q.spineX = -0.15 - 0.3 * u; q.chestX = -0.12 * u; q.neckX = -0.35 - 0.2 * u
  setLeg(q, k, 0.25 + 0.5 * u, 0.08, 0, 0.7 + 1.0 * u, 0.5 - 0.5 * u)
  setLeg(q, o, -0.2 + 0.4 * u, 0.12, 0, 0.5 + 0.5 * u, 0.45)
  setArm(q, 0, -0.5 - 0.7 * u, 0.9 + 0.2 * u, 0.1, -0.35); setArm(q, 1, -0.5 - 0.7 * u, 0.9 + 0.2 * u, 0.1, -0.35)
})

const chest = (h: number) => make((q) => poseChest(q, h))
const head = (h: number, air: number) => make((q) => { poseHeader(q, h, air); for (let i = 0; i < 2; i++) setLeg(q, i, air ? 0.25 - 0.5 * h : -0.3 + 0.2 * h, 0.1, 0.05, air ? 0.75 - 0.3 * h : 0.5 - 0.35 * h, air ? 0.5 : -0.1 + 0.25 * h) })

export const TRICKS: Record<TrickId, Trick> = {
  chapa: { id: 'chapa', nome: 'Chapa', pts: 1, lead: 0.3, tail: 0.34, pt: 'instep', off: [0, 0.2, 0.03], keys: (k) => [[-0.3, stand], [-0.1, chapa(k, 0.05, 0)], [0, chapa(k, 0.24, 0.5)], [0.1, chapa(k, 0.4, 1)], [0.34, stand]] },
  coxa: { id: 'coxa', nome: 'Coxa', pts: 1, lead: 0.3, tail: 0.32, pt: 'thigh', off: [0, 0.25, 0.03], keys: (k) => [[-0.3, stand], [-0.1, coxa(k, 0.1)], [0, coxa(k, 0.7)], [0.08, coxa(k, 1)], [0.32, stand]] },
  peito: { id: 'peito', nome: 'Peito', pts: 1, lead: 0.32, tail: 0.36, pt: 'chest', off: [0, 0.17, 0.08], keys: () => [[-0.32, stand], [-0.06, chest(0)], [0, chest(0.35)], [0.1, chest(1)], [0.36, stand]] },
  cabeca: { id: 'cabeca', nome: 'Cabeça', pts: 1, lead: 0.32, tail: 0.32, pt: 'head', off: [0, 0.2, 0.06], keys: () => [[-0.32, crouch], [-0.09, head(0, 0)], [0, head(0.45, 0)], [0.07, head(0.8, 0)], [0.32, stand]] },
  letra: { id: 'letra', nome: 'Letra', pts: 5, lead: 0.36, tail: 0.36, yaw: 0.5, pt: 'toe', off: [0, 0.17, 0], keys: (k) => [[-0.36, stand], [-0.12, letra(k, 0)], [0, letra(k, 0.8)], [0.08, letra(k, 1.1)], [0.36, stand]] },
  corte: { id: 'corte', nome: 'Corte de cabeça', pts: 10, lead: 0.5, tail: 0.64, attack: true, jump: [-0.31, 0.33, 0.55], pt: 'head', off: [0, 0.08, 0.2], keys: () => [[-0.5, stand], [-0.3, crouch], [-0.1, head(-0.15, 1)], [0, head(0.55, 1)], [0.08, head(1, 1)], [0.34, crouch], [0.64, stand]] },
  shark: { id: 'shark', nome: 'Shark Attack', pts: 12, lead: 0.54, tail: 0.66, attack: true, jump: [-0.35, 0.36, 0.7], pt: 'toe', off: [0, 0.02, 0.19], keys: (k) => { const S = SHARK[k]; return [[-0.54, stand], [-0.37, crouch], [-0.2, S.tuck], [-0.08, S.scissor], [0, mix(S.scissor, S.whip, 0.45)], [0.07, S.whip], [0.24, S.land], [0.39, crouch], [0.66, stand]] } },
  bike: { id: 'bike', nome: 'Bicicleta', pts: 15, lead: 0.55, tail: 1.5, attack: true, jump: [-0.31, 0.29, 0.6], yaw: Math.PI, pt: 'toe', off: [0, 0.17, -0.06], keys: (k) => [[-0.55, stand], [-0.36, crouch], [-0.15, bike(k, 0)], [0, bike(k, 1)], [0.09, bike(k, 1.25)], [0.28, lieKey], [0.62, lieKey], [0.95, sitKey], [1.22, crouch], [1.5, stand]] },
  voleio: { id: 'voleio', nome: 'Voleio', pts: 15, lead: 0.5, tail: 0.7, attack: true, jump: [-0.26, 0.26, 0.42], pt: 'toe', off: [0, 0.06, 0.17], keys: (k) => [[-0.5, stand], [-0.3, crouch], [-0.12, voleio(k, 0)], [0, voleio(k, 0.8)], [0.09, voleio(k, 1.2)], [0.3, crouch], [0.7, stand]] },
  escorpiao: { id: 'escorpiao', nome: 'Escorpião', pts: 15, lead: 0.5, tail: 1.35, jump: [-0.24, 0.26, 0.4], pt: 'toe', off: [0, 0.17, -0.04], keys: (k) => [[-0.5, stand], [-0.28, crouch], [-0.12, escorpiao(k, 0.25)], [0, escorpiao(k, 1)], [0.09, escorpiao(k, 1.15)], [0.3, prone], [0.55, prone], [0.98, crouch], [1.35, stand]] },
}
export const TRICK_LIST = Object.values(TRICKS)

const KEYS = Object.fromEntries(TRICK_LIST.map((t) => [t.id, [t.keys(0), t.keys(1)]])) as Record<TrickId, [[number, Pose][], [number, Pose][]]>
const smooth = (u: number) => u * u * (3 - 2 * u)

/** altura do salto no instante t (0 no chão) */
export function clipY(tr: Trick, t: number) {
  if (!tr.jump) return 0
  const [a, b, h] = tr.jump
  if (t <= a || t >= b) return 0
  const u = (t - a) / (b - a)
  return h * 4 * u * (1 - u)
}

/** pose da manobra no instante t; devolve o peso (entra e sai suave) */
export function samplePose(id: TrickId, k: 0 | 1, t: number, out: Pose) {
  const tr = TRICKS[id], ks = KEYS[id][k]
  if (t <= ks[0][0]) copyPose(out, ks[0][1])
  else if (t >= ks[ks.length - 1][0]) copyPose(out, ks[ks.length - 1][1])
  else {
    let i = 0
    while (ks[i + 1][0] < t) i++
    const u = (t - ks[i][0]) / (ks[i + 1][0] - ks[i][0])
    // chegando no contato o membro acelera (chicote); nos demais trechos, suave nas pontas
    lerpPose(out, ks[i][1], ks[i + 1][1], ks[i + 1][0] === 0 ? u * u * (1.6 - 0.6 * u) : ks[i][0] === 0 ? u * (2 - u) : smooth(u))
  }
  const wi = Math.max(0, Math.min(1, (t + tr.lead) / 0.14)), wo = Math.max(0, Math.min(1, (tr.tail - t) / 0.22))
  return smooth(Math.min(wi, wo))
}

const v = new THREE.Vector3(), w = new THREE.Vector3()
/** ponto do corpo que toca a bola (mundo) */
export function contactPoint(r: Rig, tr: Trick, k: 0 | 1) {
  if (tr.pt === 'thigh') { r.leg[k].getWorldPosition(v); r.knee[k].getWorldPosition(w); return v.lerp(w, 0.72) }
  return (tr.pt === 'toe' ? r.anchor.toe[k] : tr.pt === 'instep' ? r.anchor.instep[k] : tr.pt === 'chest' ? r.anchor.chest : r.anchor.head).getWorldPosition(v)
}

/** centro da bola no contato, em relação aos pés do atleta: lado (+X local), altura e frente */
export const CONTACT = (() => {
  const r = createRig(), out = {} as Record<TrickId, [{ x: number; y: number; z: number }, { x: number; y: number; z: number }]>
  for (const tr of TRICK_LIST) {
    out[tr.id] = ([0, 1] as const).map((k) => {
      applyPose(r, KEYS[tr.id][k].find(([t]) => t === 0)![1])
      r.root.position.set(0, clipY(tr, 0), 0)
      r.root.updateMatrixWorld(true)
      const c = contactPoint(r, tr, k)
      return { x: c.x + sgn(k) * tr.off[0], y: Math.max(BALL_R + 0.12, c.y + tr.off[1]), z: c.z + tr.off[2] }
    }) as [{ x: number; y: number; z: number }, { x: number; y: number; z: number }]
  }
  return out
})()
