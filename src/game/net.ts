/**
 * Modo Online (até 4 computadores, cada um com 1 ou 2 jogadores locais).
 *
 * Host autoritativo: o PC que cria a sala roda o motor; os convidados mandam a entrada
 * dos seus jogadores ({t:'in'}) e recebem ~30×/s o estado (bola, jogadores e ossos do rig,
 * mais o placar) em binário, desenhado com interpolação. Os eventos do motor (toques,
 * pontos, fim de jogo) também são repassados, então sons, faixas e narrador funcionam igual.
 *
 * As salas ficam no servidor (server/relay.mjs), no caminho /api/net do mesmo endereço do jogo: roda junto
 * com `npm run dev`, `npm run preview` ou `npm run servidor`, e como função no Vercel (api/net.mjs).
 * A conexão que cai volta sozinha para a sala (netLink.ts).
 */
import { readContacts } from './pose'
import { create } from 'zustand'
import { session, startMatch, handleEvent } from './session'
import { useHud } from './store'
import { encodeFrame, FRAME } from './replay'
import { boneList } from './rig'
import { readHuman, type Device } from './input'
import { saveChars, type Chars4 } from './characters'
import type { Difficulty, GameEvent, Input, Player } from './types'
import { applyWind, moveAim } from './engine'
import { sides } from './geom'
import { Link } from './netLink'

export type Slot = { kind: 'cpu' } | { kind: 'human'; peer: number; local: number; name: string }
export interface Peer { id: number; name: string; locals: number }

interface NetState {
  status: 'off' | 'connecting' | 'lobby' | 'playing' | 'error'
  role: 'host' | 'client' | null
  code: string
  myId: number
  error: string
  /** a conexão caiu e está voltando */
  retrying: boolean
  peers: Peer[]
  /** os 4 lugares (ordem de game.players: azul capitão, laranja capitão, azul parceiro, laranja parceiro) */
  slots: Slot[]
  winScore: number
  diff: Difficulty
  set: (p: Partial<NetState>) => void
}

const CPU: Slot = { kind: 'cpu' }
export const useNet = create<NetState>((set) => ({
  status: 'off', role: null, code: '', myId: -1, error: '', retrying: false, peers: [],
  slots: [CPU, CPU, CPU, CPU], winScore: 12, diff: 'normal',
  set: (p) => set(p),
}))

const URL_KEY = 'futevolei-3d-servidor'
const sameServer = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/net`
export const defaultServer = () => {
  if (typeof location === 'undefined') return ''
  // (endereço guardado deste mesmo site é ignorado: versões antigas salvavam /net)
  try { const v = localStorage.getItem(URL_KEY); if (v && new URL(v).host !== location.host) return v } catch { /* ignore */ }
  return sameServer()
}

let link: Link | null = null
/** pad de cada (peer, local) na partida atual */
let padOf = new Map<string, number>()
/** convidado: quais pads são meus (local → pad) */
let myPads: number[] = []
const key = (peer: number, local: number) => `${peer}:${local}`

function sendRaw(o: unknown) { link?.send(JSON.stringify(o)) }
/** host → convidados */
const toAll = (msg: unknown) => sendRaw({ t: 'to', id: 'all', msg })

function connect(url: string, hello: Record<string, unknown>) {
  leave()
  const st = useNet.getState()
  st.set({ status: 'connecting', error: '' })
  try { if (url === sameServer()) localStorage.removeItem(URL_KEY); else localStorage.setItem(URL_KEY, url) } catch { /* ignore */ }
  const l: Link = new Link(url, {
    text: onText,
    binary: onBinary,
    retrying: (on) => useNet.getState().set({ retrying: on }),
    lost: (msg) => {
      if (link !== l) return
      link = null
      const playing = useHud.getState().screen === 'game' && session.match.kind === 'online'
      useNet.getState().set({ status: 'error', error: msg, retrying: false })
      stopNet()
      if (playing) backToMenu()
    },
  })
  link = l
  void l.start(hello)
}

let myName = 'Jogador'
let myLocals = 1

/** cria a sala neste PC */
export function hostRoom(name: string, locals: number, url = defaultServer()) {
  myName = name || 'Host'
  myLocals = locals
  connect(url, { t: 'host', name: myName })
}

/** entra na sala de outro PC */
export function joinRoom(code: string, name: string, locals: number, url = defaultServer()) {
  myName = name || 'Convidado'
  myLocals = locals
  connect(url, { t: 'join', code, name: myName, locals })
}

/** sai da sala (e volta ao menu se estava jogando) */
export function leave() {
  const st = useNet.getState()
  st.set({ status: 'off', role: null, retrying: false, code: '', peers: [], slots: [CPU, CPU, CPU, CPU] })
  const l = link
  link = null
  l?.close()
  stopNet()
}

function stopNet() {
  session.forward = null
  session.remote = false
  snaps.length = 0
  useHud.getState().set({ net: 'off' })
}

/* ------------------------------------------------------------------ lobby (host) */

function autoSeat(peer: number, name: string, locals: number) {
  const st = useNet.getState()
  const slots = [...st.slots]
  // preenche os lugares livres alternando os times: azul, laranja, azul, laranja
  for (let l = 0; l < locals; l++) {
    const i = [0, 1, 2, 3].find((s) => slots[s].kind === 'cpu')
    if (i === undefined) break
    slots[i] = { kind: 'human', peer, local: l, name: locals > 1 ? `${name} ${l + 1}` : name }
  }
  st.set({ slots })
}

function broadcastLobby() {
  const st = useNet.getState()
  const h = useHud.getState()
  toAll({ t: 'lobby', slots: st.slots, peers: st.peers, winScore: st.winScore, diff: st.diff, arena: h.arena, chars: h.chars })
}

/** troca o ocupante de um lugar (host direto; convidado pede ao host) */
export function pickSlot(slot: number, local: number) {
  const st = useNet.getState()
  if (st.role === 'client') { sendRaw({ t: 'pick', slot, local }); return }
  applyPick(0, slot, local)
}

function applyPick(peer: number, slot: number, local: number) {
  const st = useNet.getState()
  const p = peer === 0 ? { id: 0, name: myName, locals: myLocals } : st.peers.find((q) => q.id === peer)
  if (!p || local >= p.locals) return
  const slots = [...st.slots]
  const cur = slots[slot]
  // lugar de outra pessoa: não toma
  if (cur.kind === 'human' && cur.peer !== peer && peer !== 0) return
  // tirar a si mesmo do lugar (clicar de novo) → CPU
  if (cur.kind === 'human' && cur.peer === peer && cur.local === local) slots[slot] = CPU
  else {
    for (let i = 0; i < 4; i++) { const s = slots[i]; if (s.kind === 'human' && s.peer === peer && s.local === local) slots[i] = CPU }
    slots[slot] = { kind: 'human', peer, local, name: p.locals > 1 ? `${p.name} ${local + 1}` : p.name }
  }
  st.set({ slots })
  broadcastLobby()
}

/** o host libera um lugar (vira CPU) */
export function clearSlot(slot: number) {
  const st = useNet.getState()
  if (st.role !== 'host') return
  const slots = [...st.slots]
  slots[slot] = CPU
  st.set({ slots })
  broadcastLobby()
}

export function setLobby(p: { winScore?: number; diff?: Difficulty }) {
  useNet.getState().set(p)
  broadcastLobby()
}
/** chamado pelo menu quando o host troca arena ou personagens */
export const lobbyChanged = () => { if (useNet.getState().role === 'host') broadcastLobby() }

/** host: começa a partida para todos */
export function startOnline() {
  const st = useNet.getState()
  if (st.role !== 'host') return
  const h = useHud.getState()
  padOf = new Map()
  const control = [-1, -1, -1, -1]
  let pad = 0
  const devices: Device[][] = []
  const owners: [number, number][] = []
  for (let i = 0; i < 4; i++) {
    const s = st.slots[i]
    if (s.kind !== 'human') continue
    control[i] = pad
    padOf.set(key(s.peer, s.local), pad)
    owners.push([s.peer, s.local])
    devices[pad] = s.peer === 0 ? localDevices(s.local, myLocals) : []
    pad++
  }
  const start = { t: 'start', control, owners, winScore: st.winScore, diff: st.diff, arena: h.arena, chars: h.chars }
  toAll(start)
  session.forward = (e: GameEvent) => { if (e.type !== 'hud') toAll({ t: 'ev', e }) }
  session.remote = false
  st.set({ status: 'playing' })
  useHud.getState().set({ net: 'host' })
  startMatch({ kind: 'online', mode: 'fute-online', diff: st.diff, control, devices, winScore: st.winScore, narrate: true, title: `Online · sala ${st.code}` })
}

/** dispositivos do jogador local `l` desta máquina */
export function localDevices(l: number, locals: number): Device[] {
  if (locals <= 1) return ['kb1', 'kb2', 'gp0', 'gp1', 'toque']
  return l === 0 ? ['kb1', 'gp0', 'toque'] : ['kb2', 'gp1']
}

/* ------------------------------------------------------------------ mensagens */

function onText(m: Record<string, any>) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const st = useNet.getState()
  switch (m.t) {
    case 'hosted':
      st.set({ status: 'lobby', role: 'host', code: m.code, myId: 0, peers: [], slots: [CPU, CPU, CPU, CPU] })
      autoSeat(0, myName, myLocals)
      break
    case 'joined':
      st.set({ status: 'lobby', role: 'client', code: m.code, myId: m.id })
      break
    // ---- host
    case 'join':
      st.set({ peers: [...st.peers.filter((p) => p.id !== m.id), { id: m.id, name: m.name, locals: m.locals }] })
      autoSeat(m.id, m.name, m.locals)
      broadcastLobby()
      break
    case 'leave': {
      const slots = st.slots.map((s) => (s.kind === 'human' && s.peer === m.id ? CPU : s))
      st.set({ peers: st.peers.filter((p) => p.id !== m.id), slots })
      // no meio da partida, o jogador de quem saiu vira CPU
      const g = session.g
      if (g && session.match.kind === 'online') {
        for (const [k, pad] of padOf) if (k.startsWith(`${m.id}:`)) for (const p of g.players) if (p.pad === pad) p.pad = -1
      }
      broadcastLobby()
      break
    }
    case 'from':
      onGuest(m.id, m.msg)
      break
    // ---- convidado
    case 'lobby': {
      st.set({ slots: m.slots, peers: m.peers, winScore: m.winScore, diff: m.diff })
      useHud.getState().set({ arena: m.arena, chars: m.chars as Chars4 })
      break
    }
    case 'start': {
      myPads = []
      ;(m.owners as [number, number][]).forEach(([peer, local], pad) => { if (peer === st.myId) myPads[local] = pad })
      const hud = useHud.getState()
      hud.set({ arena: m.arena, chars: m.chars as Chars4, net: 'client' })
      saveChars(m.chars as Chars4)
      snaps.length = 0
      session.forward = null
      startMatch({ kind: 'online', mode: 'fute-online', diff: m.diff, control: m.control, devices: [], winScore: m.winScore, narrate: true, title: `Online · sala ${st.code}` })
      session.remote = true
      st.set({ status: 'playing' })
      break
    }
    case 'ev':
      if (session.remote) handleEvent(m.e as GameEvent)
      break
    case 'pause':
      useHud.getState().set({ paused: !!m.on })
      break
    case 'lobbyBack':
      backToLobby()
      break
  }
}

function onGuest(peer: number, m: Record<string, any>) { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (m.t === 'pick') { applyPick(peer, m.slot | 0, m.local | 0); return }
  if (m.t === 'in') {
    const g = session.g
    const pad = padOf.get(key(peer, m.l | 0))
    if (!g || pad === undefined || session.match.kind !== 'online') return
    const inp = g.pads[pad]
    inp.mx = +m.mx || 0
    inp.mz = +m.mz || 0
    inp.jump = !!m.j
    inp.hold = !!m.h
    if (m.a) inp.attack = true
    if (m.p) inp.pass = true
    if (m.s) inp.send = true
    if (m.c) inp.short = true
  }
}

/** host: pausa/continua para todos */
export const netPause = (on: boolean) => { if (useNet.getState().role === 'host') toAll({ t: 'pause', on }) }

/** volta todos ao lobby (host) */
export function hostBackToLobby() {
  toAll({ t: 'lobbyBack' })
  backToLobby()
  broadcastLobby()
}

let menuHook: (() => void) | null = null
/** o HUD registra como voltar ao menu (evita import circular) */
export const setNetMenuHook = (f: () => void) => { menuHook = f }
function backToMenu() { menuHook?.() }
function backToLobby() {
  const st = useNet.getState()
  if (st.status === 'playing') st.set({ status: 'lobby' })
  session.forward = null
  session.remote = false
  menuHook?.()
  useHud.getState().set({ page: 'online' })
}

/* ------------------------------------------------------------------ estado (host → convidados) */

let sendAcc = 0
const enc = new TextEncoder()
const dec = new TextDecoder()

/** host: chamado a cada quadro depois do motor; manda o estado ~30×/s */
export function hostTick(dt: number) {
  if (!link?.ready || link.backlog > 65536 || useNet.getState().role !== 'host' || session.match.kind !== 'online') return
  sendAcc += dt
  if (sendAcc < 1 / 30) return
  sendAcc = 0
  const g = session.g
  const s = g.serve
  const meta = {
    ph: g.phase, pt: g.phaseT, fl: g.flip ? 1 : 0, sc: g.score, sv: g.server, sid: g.serverId, to: g.touches, lt: g.lastTouch, lp: g.lastPlayer,
    ltt: g.lastTouchT, ts: g.touchSerial, rc: g.recv, tm: g.time, rh: g.rallyHits, cr: g.crossed ? 1 : 0, la: g.lastAttack, mw: g.matchWinner,
    sk: g.shake, rp: useHud.getState().replay, ws: g.winScore,
    se: [s.stage, s.t, s.aimZ, s.power, s.moundX, s.moundZ, s.startX, s.startZ],
    P: g.players.map((p) => [p.vx, p.vz, p.onGround ? 1 : 0, p.assist, p.intent, p.intentSerial, p.cpu ? 1 : 0, p.pad,
      p.anim.action, p.anim.actW, p.anim.kick, p.anim.phase, p.attackT, p.jumpT, p.hitT, p.hitKind, p.defT, p.serveT, p.face, p.vy, p.short ? 1 : 0,
      // mira, força e golpe escolhido: sem isso o convidado joga sem ver o alvo na quadra
      p.charge, p.charging ? 1 : 0, p.tgtX, p.tgtZ, p.tgtSerial, p.tgtKey, p.aimX, p.aimZ, p.blockMode, p.downT, p.ai.plan, p.ai.shot, p.ai.planSerial, p.ai.choice]),
    bs: [g.ball.spin.x, g.ball.spin.y, g.ball.spin.z],
    wd: [g.wind.level, g.wind.dir],
  }
  const json = enc.encode(JSON.stringify(meta))
  const frame = encodeFrame(g)
  const head = 4 + json.length
  const pad = (4 - (head % 4)) % 4
  const buf = new ArrayBuffer(head + pad + frame.byteLength)
  new DataView(buf).setUint32(0, json.length)
  new Uint8Array(buf, 4, json.length).set(json)
  new Float32Array(buf, head + pad, frame.length).set(frame)
  link.send(buf)
}

interface Snap { at: number; frame: Float32Array; meta: any } // eslint-disable-line @typescript-eslint/no-explicit-any
const snaps: Snap[] = []

function onBinary(buf: ArrayBuffer) {
  if (!session.remote) return
  const n = new DataView(buf).getUint32(0)
  const meta = JSON.parse(dec.decode(new Uint8Array(buf, 4, n)))
  const head = 4 + n
  const pad = (4 - (head % 4)) % 4
  const frame = new Float32Array(buf.slice(head + pad))
  snaps.push({ at: performance.now(), frame, meta })
  while (snaps.length > 6) snaps.shift()
}

/** atraso de desenho (ms): ~1,5 intervalo de envio, para sempre ter 2 estados para interpolar */
const DELAY = 55
const tmpQ = { x: 0, y: 0, z: 0, w: 0 }

/** pad da partida online que o jogador local l controla (undefined = nenhum) */
export const padOnline = (l: number): number | undefined => myPads[l]

/** convidado: escreve no jogo local o estado interpolado do host e manda a entrada local */
export function clientTick() {
  const g = session.g
  if (!g || !session.remote) return
  sendLocalInput()
  if (snaps.length === 0) return
  const t = performance.now() - DELAY
  let a = snaps[0], b = snaps[snaps.length - 1]
  for (let i = 0; i < snaps.length - 1; i++) {
    if (snaps[i].at <= t && snaps[i + 1].at >= t) { a = snaps[i]; b = snaps[i + 1]; break }
  }
  const k = b.at > a.at ? Math.max(0, Math.min(1, (t - a.at) / (b.at - a.at))) : 1
  const fa = a.frame, fb = b.frame
  const { BSIZE, PSIZE } = FRAME
  if (fa.length !== BSIZE + g.players.length * PSIZE || fb.length !== fa.length) return
  const L = (i: number) => fa[i] + (fb[i] - fa[i]) * k
  const ball = g.ball
  ball.x = L(0); ball.y = L(1); ball.z = L(2); ball.vx = fb[3]; ball.vy = fb[4]; ball.vz = fb[5]; ball.power = fb[6]
  let o = BSIZE
  for (const p of g.players) {
    p.x = L(o); p.y = L(o + 1); p.z = L(o + 2); o += 3
    p.anim.z = p.z
    for (const bone of boneList(p.anim.rig)) {
      bone.position.set(L(o), L(o + 1), L(o + 2))
      // nlerp do quaternion pelo caminho curto
      let qx = fb[o + 3], qy = fb[o + 4], qz = fb[o + 5], qw = fb[o + 6]
      if (fa[o + 3] * qx + fa[o + 4] * qy + fa[o + 5] * qz + fa[o + 6] * qw < 0) { qx = -qx; qy = -qy; qz = -qz; qw = -qw }
      tmpQ.x = fa[o + 3] + (qx - fa[o + 3]) * k; tmpQ.y = fa[o + 4] + (qy - fa[o + 4]) * k
      tmpQ.z = fa[o + 5] + (qz - fa[o + 5]) * k; tmpQ.w = fa[o + 6] + (qw - fa[o + 6]) * k
      const len = Math.hypot(tmpQ.x, tmpQ.y, tmpQ.z, tmpQ.w) || 1
      bone.quaternion.set(tmpQ.x / len, tmpQ.y / len, tmpQ.z / len, tmpQ.w / len)
      o += 7
    }
    p.anim.rig.root.updateMatrixWorld(true)
    readContacts(p.anim)
  }
  applyMeta(b.meta)
}

/**
 * Alvo do golpe na tela do convidado. O host é quem decide onde ele está, mas a resposta demora a ida e volta da rede:
 * para mirar como numa partida local, o alvo do próprio jogador já anda com o direcional dele e é puxado para o do host.
 */
let aimAt = 0
function guestAim(p: Player, x: number, z: number, serial: number, tkey: string) {
  const l = myPads.indexOf(p.pad)
  const same = p.tgtSerial === serial && p.tgtKey === tkey
  p.tgtSerial = serial; p.tgtKey = tkey
  if (l < 0 || !same || p.charge <= 0 || Math.hypot(p.tgtX - x, p.tgtZ - z) > 3.5) { p.tgtX = x; p.tgtZ = z; return }
  const dt = Math.min(0.1, Math.max(0, (performance.now() - aimAt) / 1000)), k = 1 - Math.exp(-5 * dt)
  moveAim(p, scratch[l].mx, scratch[l].mz, dt)
  p.tgtX += (x - p.tgtX) * k; p.tgtZ += (z - p.tgtZ) * k
}

function applyMeta(m: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const g = session.g
  g.phase = m.ph; g.phaseT = m.pt; g.flip = !!m.fl; sides.flip = g.flip; g.score = m.sc; g.server = m.sv; g.serverId = m.sid; g.touches = m.to
  g.lastTouch = m.lt; g.lastPlayer = m.lp; g.lastTouchT = m.ltt; g.touchSerial = m.ts; g.recv = m.rc; g.time = m.tm
  g.rallyHits = m.rh; g.crossed = !!m.cr; g.lastAttack = m.la; g.matchWinner = m.mw; g.shake = m.sk; g.winScore = m.ws
  const s = g.serve
  ;[s.stage, s.t, s.aimZ, s.power, s.moundX, s.moundZ, s.startX, s.startZ] = m.se
  g.ball.spin.x = m.bs[0]; g.ball.spin.y = m.bs[1]; g.ball.spin.z = m.bs[2]
  if (m.wd) { g.wind.level = m.wd[0]; g.wind.dir = m.wd[1]; applyWind(g) }
  m.P.forEach((q: any[], i: number) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const p = g.players[i]
    if (!p) return
    ;[p.vx, p.vz] = q
    p.onGround = !!q[2]; p.assist = q[3]; p.intent = q[4]; p.intentSerial = q[5]; p.cpu = !!q[6]; p.pad = q[7]
    p.anim.action = q[8]; p.anim.actW = q[9]; p.anim.kick = q[10]; p.anim.phase = q[11]
    p.attackT = q[12]; p.jumpT = q[13]; p.hitT = q[14]; p.hitKind = q[15]; p.defT = q[16]; p.serveT = q[17]; p.face = q[18]; p.vy = q[19]; p.short = !!q[20]
    p.charge = q[21]; p.charging = !!q[22]; p.aimX = q[27]; p.aimZ = q[28]; p.blockMode = q[29]; p.downT = q[30]
    p.ai.plan = q[31]; p.ai.shot = q[32]; p.ai.planSerial = q[33]; p.ai.choice = q[34]
    guestAim(p, q[23], q[24], q[25], q[26])
  })
  aimAt = performance.now()
  const h = useHud.getState()
  if (h.scores[0] !== g.score[0] || h.scores[1] !== g.score[1] || h.phase !== g.phase || h.serverId !== g.serverId ||
    h.matchWinner !== g.matchWinner || h.replay !== !!m.rp || h.touches[0] !== g.touches[0] || h.touches[1] !== g.touches[1]) {
    h.set({
      scores: [...g.score] as [number, number], server: g.server, serverId: g.serverId, phase: g.phase,
      touches: [...g.touches] as [number, number], lastTouch: g.lastTouch, matchWinner: g.matchWinner, replay: !!m.rp,
    })
  }
}

/* ------------------------------------------------------------------ entrada local do convidado */

const scratch: Input[] = [0, 1].map(() => ({ mx: 0, mz: 0, jump: false, attack: false, pass: false, send: false, short: false, hold: false }))
const lastSent: string[] = ['', '']
let lastSentAt = 0

function sendLocalInput() {
  if (!link?.ready) return
  const now = performance.now()
  for (let l = 0; l < myLocals; l++) {
    if (myPads[l] === undefined) continue
    const inp = scratch[l]
    readHuman(inp, localDevices(l, myLocals), myPads[l] === session.servePad && session.serveCtrl ? session.serveCtrl : session.ctrl)
    const msg = { t: 'in', l, mx: +inp.mx.toFixed(3), mz: +inp.mz.toFixed(3), j: inp.jump ? 1 : 0, a: inp.attack ? 1 : 0, p: inp.pass ? 1 : 0, s: inp.send ? 1 : 0, c: inp.short ? 1 : 0, h: inp.hold ? 1 : 0 }
    const sig = JSON.stringify(msg)
    // manda quando muda, quando tem botão de borda e de tempos em tempos (para não travar)
    if (sig !== lastSent[l] || inp.attack || inp.pass || inp.send || inp.short || now - lastSentAt > 120) {
      sendRaw(msg)
      lastSent[l] = sig
      lastSentAt = now
    }
    inp.attack = inp.pass = inp.send = inp.short = false
  }
}
