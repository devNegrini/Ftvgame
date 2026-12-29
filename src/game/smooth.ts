/**
 * Movimento liso na tela: o motor anda em passos fixos (120 por segundo × ritmo do jogo) e a tela em outro ritmo,
 * então alguns quadros recebiam 2 passos e outros 3, e a corrida e a bola tremiam. Aqui o que é desenhado fica
 * entre os dois últimos passos, na fração exata do tempo que sobrou.
 *
 * O estado verdadeiro volta antes do próximo passo do motor: nada disso muda a jogabilidade.
 */
import { boneList } from './rig'
import type { Game, Vec3 } from './types'

const BONES = 16, POINTS = 11
const PSIZE = 3 + BONES * 7 + POINTS * 3
/** andou mais que isso num passo só (m): foi mudança de lugar (novo saque), não movimento */
const JUMP = 0.5

const bones = new WeakMap<object, ReturnType<typeof boneList>>()
const listOf = (p: Game['players'][number]) => {
  let l = bones.get(p.anim.rig)
  if (!l) { l = boneList(p.anim.rig); bones.set(p.anim.rig, l) }
  return l
}
const points = (p: Game['players'][number]): Vec3[] => { const c = p.anim.c; return [...c.toe, ...c.instep, ...c.knee, ...c.hip, c.chest, c.head, c.pelvis] }

let prev = new Float64Array(0), cur = new Float64Array(0), shown = new Float64Array(0)
let owner: Game | null = null
let have = false, drawn = false

function read(g: Game, d: Float64Array) {
  const b = g.ball
  d[0] = b.x; d[1] = b.y; d[2] = b.z
  let o = 3
  for (const p of g.players) {
    d[o++] = p.x; d[o++] = p.y; d[o++] = p.z
    for (const n of listOf(p)) {
      const a = n.position, q = n.quaternion
      d[o] = a.x; d[o + 1] = a.y; d[o + 2] = a.z; d[o + 3] = q.x; d[o + 4] = q.y; d[o + 5] = q.z; d[o + 6] = q.w
      o += 7
    }
    for (const v of points(p)) { d[o] = v.x; d[o + 1] = v.y; d[o + 2] = v.z; o += 3 }
  }
}
function write(g: Game, d: Float64Array, only?: Float64Array) {
  const b = g.ball
  // quem foi mexido por fora depois do último quadro (novo jogo, replay) fica como está
  if (!only || (b.x === only[0] && b.y === only[1] && b.z === only[2])) { b.x = d[0]; b.y = d[1]; b.z = d[2] }
  let o = 3
  for (const p of g.players) {
    if (only && (p.x !== only[o] || p.y !== only[o + 1] || p.z !== only[o + 2])) { o += PSIZE; continue }
    p.x = d[o++]; p.y = d[o++]; p.z = d[o++]
    p.anim.z = p.z
    for (const n of listOf(p)) {
      n.position.set(d[o], d[o + 1], d[o + 2]); n.quaternion.set(d[o + 3], d[o + 4], d[o + 5], d[o + 6])
      o += 7
    }
    for (const v of points(p)) { v.x = d[o]; v.y = d[o + 1]; v.z = d[o + 2]; o += 3 }
    p.anim.rig.root.updateMatrixWorld(true)
  }
}

/** mistura dois estados: posições em linha reta e giros pelo caminho curto */
function blend(a: Float64Array, b: Float64Array, k: number, out: Float64Array, players: number) {
  const seg = (i: number, n: number) => { for (let j = i; j < i + n; j++) out[j] = a[j] + (b[j] - a[j]) * k }
  const far = (i: number) => Math.abs(b[i] - a[i]) + Math.abs(b[i + 1] - a[i + 1]) + Math.abs(b[i + 2] - a[i + 2]) > JUMP
  if (far(0)) out.set(b.subarray(0, 3), 0); else seg(0, 3)
  for (let p = 0, o = 3; p < players; p++, o += PSIZE) {
    if (far(o)) { out.set(b.subarray(o, o + PSIZE), o); continue }
    seg(o, 3)
    for (let i = 0, q = o + 3; i < BONES; i++, q += 7) {
      seg(q, 3)
      const s = a[q + 3] * b[q + 3] + a[q + 4] * b[q + 4] + a[q + 5] * b[q + 5] + a[q + 6] * b[q + 6] < 0 ? -1 : 1
      let len = 0
      for (let j = 3; j < 7; j++) { out[q + j] = a[q + j] + (b[q + j] * s - a[q + j]) * k; len += out[q + j] ** 2 }
      len = Math.sqrt(len) || 1
      for (let j = 3; j < 7; j++) out[q + j] /= len
    }
    seg(o + 3 + BONES * 7, POINTS * 3)
  }
}

/** antes de rodar o motor neste quadro: devolve o estado verdadeiro */
export function smoothBegin(g: Game) {
  if (drawn && owner === g) write(g, cur, shown)
  drawn = false
}
/** logo antes do último passo do quadro */
export function smoothBeforeLast(g: Game) {
  const n = 3 + g.players.length * PSIZE
  if (owner !== g || cur.length !== n) { owner = g; prev = new Float64Array(n); cur = new Float64Array(n); shown = new Float64Array(n) }
  read(g, prev)
  have = true
}
/** depois do motor: escreve o que será desenhado (`k` = fração do passo que ainda não rodou) */
export function smoothDraw(g: Game, k: number) {
  if (!have || owner !== g || cur.length !== 3 + g.players.length * PSIZE) return
  read(g, cur)
  blend(prev, cur, Math.max(0, Math.min(1, k)), shown, g.players.length)
  write(g, shown)
  drawn = true
}
/** troca de cena, replay ou partida nova: esquece os passos guardados */
export function smoothReset() { have = false; drawn = false; owner = null }
