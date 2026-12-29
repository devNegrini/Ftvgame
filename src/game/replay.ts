/**
 * Replay em câmera lenta (como na transmissão: depois do ponto de ataque, a jogada
 * repete devagar vista de uma câmera baixa atrás da linha de fundo).
 *
 * Grava a cada quadro a bola, a posição dos jogadores e a transformação local de
 * cada osso do rig. Durante o replay o motor fica pausado e os quadros gravados são
 * escritos de volta no estado (bola, jogadores, ossos); o visual (Character,
 * PlayerModel, Ball) continua lendo de lá sem saber que é replay. No fim, o ponto
 * segue de onde parou (fase 'point') e o próximo saque reposiciona tudo.
 */
import { readContacts } from './pose'
import { boneList } from './rig'
import type { Game } from './types'

/** quanto da jogada é guardado (s de jogo) e quanto o replay mostra */
const KEEP = 4
export const REPLAY = { window: 1.2, after: 0.25, speed: 0.75, startDelay: 0.35 }

const BONES = 16
/** por jogador: x, y, z + 16 ossos × (posição 3 + quaternion 4) */
const PSIZE = 3 + BONES * 7
/** bola: x, y, z, vx, vy, vz, power */
const BSIZE = 7

interface Frame { t: number; data: Float32Array }

export const replay = {
  frames: [] as Frame[],
  /** ponto de ataque aguardando o replay */
  pending: false,
  active: false,
  /** instante (tempo de jogo) que está sendo mostrado e o fim do trecho */
  t: 0,
  t1: 0,
  /** tempo de jogo em que o ponto aconteceu */
  pointT: 0,
}

export function clearReplay() {
  replay.frames.length = 0
  replay.pending = false
  replay.active = false
}

/** grava o estado atual (chamar uma vez por quadro, depois dos passos do motor) */
export function recordFrame(g: Game) {
  const data = encodeFrame(g)
  const fr = replay.frames
  fr.push({ t: g.time, data })
  while (fr.length > 2 && fr[0].t < g.time - KEEP) fr.shift()
}

export const FRAME = { BSIZE, PSIZE, BONES }

/** bola + jogadores + ossos num vetor (replay e estado do modo online) */
export function encodeFrame(g: Game) {
  const n = g.players.length
  const data = new Float32Array(BSIZE + n * PSIZE)
  const b = g.ball
  data.set([b.x, b.y, b.z, b.vx, b.vy, b.vz, b.power], 0)
  let o = BSIZE
  for (const p of g.players) {
    data[o++] = p.x; data[o++] = p.y; data[o++] = p.z
    for (const bone of boneList(p.anim.rig)) {
      data[o++] = bone.position.x; data[o++] = bone.position.y; data[o++] = bone.position.z
      data[o++] = bone.quaternion.x; data[o++] = bone.quaternion.y; data[o++] = bone.quaternion.z; data[o++] = bone.quaternion.w
    }
  }
  return data
}

const lerpBuf = { d: new Float32Array(0) }
/** escreve no estado do jogo o instante t, entre os dois quadros gravados mais próximos (liso em câmera lenta) */
function applyFrame(g: Game, t: number) {
  const fr = replay.frames
  if (!fr.length) return
  let lo = 0, hi = fr.length - 1
  while (lo < hi) { const m = (lo + hi) >> 1; if (fr[m].t < t) lo = m + 1; else hi = m }
  let d = fr[lo].data
  if (d.length !== BSIZE + g.players.length * PSIZE) return
  const f0 = fr[lo - 1]
  if (f0 && f0.data.length === d.length && t < fr[lo].t) {
    const k = Math.max(0, (t - f0.t) / (fr[lo].t - f0.t || 1)), a = f0.data
    // bola ou jogador que mudou de lugar de repente: sem meio-termo
    if (Math.hypot(d[0] - a[0], d[2] - a[2]) < 2) {
      if (lerpBuf.d.length !== d.length) lerpBuf.d = new Float32Array(d.length)
      const out = lerpBuf.d
      for (let i = 0; i < d.length; i++) out[i] = a[i] + (d[i] - a[i]) * k
      for (let p = 0, o = BSIZE + 3; p < g.players.length; p++, o += 3) for (let i = 0; i < BONES; i++, o += 7) {
        const s = a[o + 3] * d[o + 3] + a[o + 4] * d[o + 4] + a[o + 5] * d[o + 5] + a[o + 6] * d[o + 6] < 0 ? -1 : 1
        let len = 0
        for (let j = 3; j < 7; j++) { out[o + j] = a[o + j] + (d[o + j] * s - a[o + j]) * k; len += out[o + j] ** 2 }
        len = Math.sqrt(len) || 1
        for (let j = 3; j < 7; j++) out[o + j] /= len
      }
      d = out
    }
  }
  const b = g.ball
  b.x = d[0]; b.y = d[1]; b.z = d[2]; b.vx = d[3]; b.vy = d[4]; b.vz = d[5]; b.power = d[6]
  let o = BSIZE
  for (const p of g.players) {
    p.x = d[o++]; p.y = d[o++]; p.z = d[o++]
    p.anim.z = p.z
    for (const bone of boneList(p.anim.rig)) {
      bone.position.set(d[o], d[o + 1], d[o + 2])
      bone.quaternion.set(d[o + 3], d[o + 4], d[o + 5], d[o + 6])
      o += 7
    }
    p.anim.rig.root.updateMatrixWorld(true)
    readContacts(p.anim)
  }
}

/** marca o ponto para replay (só pontos de ataque, fora do modo demonstração) */
export function onPointForReplay(g: Game) {
  // só lances especiais (bicicleta, bloqueio, saque viagem) e 1 em cada 10 ataques: o jogo não para a cada ponto
  if (g.demo || replay.frames.length < 10) return
  if (!g.highlight && (g.lastAttack === 'none' || Math.random() > 0.1)) return
  replay.pending = true
  replay.pointT = g.time
}

/** começa o replay quando o ponto já foi mostrado um instante; devolve true ao iniciar */
export function maybeStartReplay(g: Game) {
  if (!replay.pending || g.phase !== 'point' || g.phaseT < REPLAY.startDelay) return false
  replay.pending = false
  replay.active = true
  replay.t1 = Math.min(replay.pointT + REPLAY.after, replay.frames[replay.frames.length - 1].t)
  replay.t = Math.max(replay.frames[0].t, replay.t1 - REPLAY.window)
  applyFrame(g, replay.t)
  return true
}

/** avança o replay; devolve false quando terminou */
export function stepReplay(g: Game, dt: number) {
  replay.t += dt * REPLAY.speed
  if (replay.t >= replay.t1) { replay.active = false; return false }
  applyFrame(g, replay.t)
  return true
}

export function skipReplay() {
  replay.active = false
}
