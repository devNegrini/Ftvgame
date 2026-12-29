import type { Input } from './types'
import { isTouch } from './touch'

const held = new Set<string>()
const edge = new Set<string>()

/**
 * Dispositivos de entrada. Três botões de jogada e um que muda o ataque (o mesmo desenho no teclado e no controle):
 *  - TOCAR (K · A/✕): passe → ataque forte · saque forte · bloqueio rápido (Shark)
 *  - COLOCAR (J · X/□): levantada para o parceiro → ataque colocado · saque viagem · bloqueio alto
 *  - DEVOLVER (I · Y/△): manda direto → largada · saque fraco e preciso
 *  - CURTO (L · B/○): aperta uma vez antes do ataque; o próximo Shark ou cabeçada cai logo atrás da rede (de novo: desliga)
 * Segure para ganhar força e solte antes de a bola chegar: o atleta corre e executa.
 *  - kb1: WASD + K/Espaço (tocar) + J (colocar) + I (devolver) + L (curto)
 *  - kb2: setas + Shift dir./Ctrl dir./Enter (tocar) + . (colocar) + ; (devolver) + , (curto)
 *  - kb3: Numpad 8 4 5 6 + Numpad 2 (tocar) + Numpad 1 (colocar) + Numpad 3 (devolver) + Numpad 0 (curto)
 *  - toque: analógico virtual, três botões e o CURTO na tela do celular (TouchControls)
 *  - gp0..gp3: analógico/direcional move · A/✕ (ou RB/RT) tocar · X/□ (ou LB) colocar · Y/△ (ou LT) devolver · B/○ curto
 */
export type Device = 'toque' | 'kb1' | 'kb2' | 'kb3' | 'gp0' | 'gp1' | 'gp2' | 'gp3'
export const DEVICES: Device[] = ['kb1', 'kb2', 'kb3', 'gp0', 'gp1', 'gp2', 'gp3']
export const DEVICE_LABEL: Record<Device, string> = {
  toque: 'Toque na tela',
  kb1: 'Teclado · WASD', kb2: 'Teclado · Setas', kb3: 'Teclado · Numérico',
  gp0: 'Controle 1', gp1: 'Controle 2', gp2: 'Controle 3', gp3: 'Controle 4',
}

type Keys = { left: string[]; right: string[]; up: string[]; down: string[]; touch: string[]; place: string[]; ret: string[]; short: string[] }
export const KEYMAPS: Record<'kb1' | 'kb2' | 'kb3', Keys> = {
  kb1: {
    left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'], touch: ['KeyK', 'Space'], place: ['KeyJ'], ret: ['KeyI'], short: ['KeyL'],
  },
  kb2: {
    left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'],
    touch: ['ShiftRight', 'ControlRight', 'Enter'], place: ['Period'], ret: ['Semicolon', 'Slash', 'IntlRo'], short: ['Comma'],
  },
  kb3: {
    left: ['Numpad4'], right: ['Numpad6'], up: ['Numpad8'], down: ['Numpad5'],
    touch: ['Numpad2', 'NumpadEnter'], place: ['Numpad1'], ret: ['Numpad3'], short: ['Numpad0'],
  },
}
/** nome curto das teclas de cada ação (HUD e tela de controles) */
export const KEY_HINT: Record<Device, { move: string; touch: string; place: string; ret: string; short: string }> = {
  toque: { move: 'ANALÓG.', touch: 'ATACAR', place: 'LEVANTAR', ret: 'MANDAR', short: 'CURTO' },
  kb1: { move: 'WASD', touch: 'K', place: 'J', ret: 'I', short: 'L' },
  kb2: { move: 'SETAS', touch: 'SHIFT DIR.', place: '.', ret: ';', short: ',' },
  kb3: { move: 'NUM 8456', touch: 'NUM 2', place: 'NUM 1', ret: 'NUM 3', short: 'NUM 0' },
  gp0: { move: 'ANALÓG.', touch: 'A', place: 'X', ret: 'Y', short: 'B' },
  gp1: { move: 'ANALÓG.', touch: 'A', place: 'X', ret: 'Y', short: 'B' },
  gp2: { move: 'ANALÓG.', touch: 'A', place: 'X', ret: 'Y', short: 'B' },
  gp3: { move: 'ANALÓG.', touch: 'A', place: 'X', ret: 'Y', short: 'B' },
}
const BLOCK = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Enter']

/** está digitando num campo de texto (as teclas não vão para o jogo) */
export const typing = (t: EventTarget | null) =>
  t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement

export function installInput() {
  // fase de captura: campos de texto não disparam os atalhos do jogo
  const guard = (e: KeyboardEvent) => { if (typing(e.target)) e.stopImmediatePropagation() }
  const down = (e: KeyboardEvent) => {
    if (BLOCK.includes(e.code)) e.preventDefault()
    markKey(e.code)
    if (!e.repeat) edge.add(e.code)
    held.add(e.code)
  }
  const up = (e: KeyboardEvent) => held.delete(e.code)
  const blur = () => { held.clear(); releaseTouch() }
  window.addEventListener('keydown', guard, true)
  window.addEventListener('keyup', guard, true)
  window.addEventListener('keydown', down)
  window.addEventListener('keyup', up)
  window.addEventListener('blur', blur)
  return () => {
    window.removeEventListener('keydown', guard, true)
    window.removeEventListener('keyup', guard, true)
    window.removeEventListener('keydown', down)
    window.removeEventListener('keyup', up)
    window.removeEventListener('blur', blur)
  }
}

const any = (codes: string[]) => codes.some((c) => held.has(c))
const anyEdge = (codes: string[]) => codes.some((c) => edge.has(c))

/* ------------------------------------------------------------------ controles (gamepad) */

/** botões do layout padrão */
export const GP = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 }
interface PadState { axes: [number, number]; buttons: boolean[]; prev: boolean[]; connected: boolean; edges: Set<number>; kind?: PadKind }
const pads: PadState[] = Array.from({ length: 4 }, () => ({ axes: [0, 0], buttons: [], prev: [], connected: false, edges: new Set() }))

/** lê os controles (uma vez por quadro); acumula as bordas até clearEdges */
export function pollGamepads() {
  const list = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []
  for (let i = 0; i < 4; i++) {
    const gp = list[i]
    const s = pads[i]
    if (!gp || !gp.connected) { s.connected = false; s.buttons = []; s.axes = [0, 0]; continue }
    if (!s.connected) lastAct['gp' + i] = performance.now() // acabou de conectar: vira o ativo
    s.connected = true
    s.kind = padKindOf(gp.id)
    s.prev = s.buttons
    s.buttons = gp.buttons.map((b) => b.pressed || b.value > 0.5)
    for (let b = 0; b < s.buttons.length; b++) if (s.buttons[b] && !s.prev[b]) s.edges.add(b)
    const dz = (v: number) => (Math.abs(v) < 0.22 ? 0 : v)
    s.axes = [dz(gp.axes[0] ?? 0), dz(gp.axes[1] ?? 0)]
    if (s.buttons.some(Boolean) || Math.hypot(s.axes[0], s.axes[1]) > 0.5) lastAct['gp' + i] = performance.now()
  }
  return pads
}

/* ------------------------------------------------------------------ modo controle (troca automática) */

/** tipo do controle pelo nome que o navegador informa: PlayStation (✕ □ △) ou Xbox/genérico (A X Y) */
export type PadKind = 'ps' | 'xbox'
function padKindOf(id: string): PadKind {
  return /054c|playstation|dualsense|dualshock|sony|wireless controller/i.test(id) ? 'ps' : 'xbox'
}
/** último uso de cada dispositivo (ms): decide quais comandos mostrar na tela */
const lastAct: Record<string, number> = {}
function markKey(code: string) {
  for (const d of ['kb1', 'kb2', 'kb3'] as const) {
    const k = KEYMAPS[d]
    if ([k.left, k.right, k.up, k.down, k.touch, k.place, k.ret, k.short].some((l) => l.includes(code))) { lastAct[d] = performance.now(); return }
  }
}
/**
 * Dispositivo ativo de um jogador: o usado por último entre os dele. Conectar um controle o
 * torna ativo na hora (os comandos na tela mudam sozinhos); apertar o teclado volta para ele.
 */
export function activeDevice(devs: Device[]): Device {
  let best: Device | null = null, bestT = -1
  for (const d of devs) {
    if (d.startsWith('gp') && !pads[+d.slice(2)]?.connected) continue
    const t = lastAct[d] ?? -1
    if (t > bestT) { bestT = t; best = d }
  }
  if (bestT < 0) {
    // ninguém usou nada ainda: controle conectado tem preferência
    const gp = devs.find((d) => d.startsWith('gp') && pads[+d.slice(2)]?.connected)
    return gp ?? (isTouch && devs.includes('toque') ? 'toque' : devs[0]) ?? 'kb1'
  }
  return best ?? devs[0] ?? 'kb1'
}
/** nomes dos botões de um dispositivo (controle PlayStation usa ✕ □ △) */
export function hintFor(d: Device) {
  if (d.startsWith('gp') && pads[+d.slice(2)]?.kind === 'ps') return { move: 'ANALÓG.', touch: '✕', place: '□', ret: '△', short: '○' }
  return KEY_HINT[d]
}
export const isPadDevice = (d: Device) => d.startsWith('gp')
export const gamepadsConnected = () => pads.map((p) => p.connected)
export const gpHeld = (i: number, b: number) => !!pads[i]?.buttons[b]
export const gpEdge = (i: number, b: number) => !!pads[i]?.edges.has(b)
/** apertado neste poll (não depende de clearEdges: usado na navegação dos menus) */
export const gpFresh = (i: number, b: number) => !!pads[i]?.buttons[b] && !pads[i]?.prev[b]
export const gpAxes = (i: number) => pads[i]?.axes ?? [0, 0]

/* ------------------------------------------------------------------ toque na tela (celular) */

export type TouchBtn = 'touch' | 'place' | 'ret' | 'short'
const tela = { x: 0, y: 0, held: new Set<TouchBtn>(), edges: new Set<TouchBtn>() }
/** analógico virtual: x para a direita, y para cima (-1..1) */
export function touchStick(x: number, y: number) {
  tela.x = x; tela.y = y
  if (x || y) lastAct.toque = performance.now()
}
export function touchButton(b: TouchBtn, on: boolean) {
  if (!on) { tela.held.delete(b); return }
  tela.held.add(b); tela.edges.add(b)
  lastAct.toque = performance.now()
}
export function releaseTouch() { tela.x = tela.y = 0; tela.held.clear() }
export const consumeTouchEdge = () => { const had = tela.edges.size > 0; tela.edges.clear(); return had }

/* ------------------------------------------------------------------ leitura por dispositivo */

/** estado cru de um dispositivo: direcional na tela (sx direita, sy para cima) e botões */
interface Raw { sx: number; sy: number; jump: boolean; attack: boolean; pass: boolean; send: boolean; short: boolean; hold: boolean }

function readDevice(d: Device, r: Raw) {
  if (d === 'toque') {
    r.sx += tela.x
    r.sy += tela.y
    r.jump ||= tela.held.has('touch')
    r.attack ||= tela.edges.has('touch')
    r.pass ||= tela.edges.has('place')
    r.send ||= tela.edges.has('ret')
    r.short ||= tela.edges.has('short')
    r.hold ||= tela.held.has('place') || tela.held.has('ret')
    return
  }
  if (d.startsWith('kb')) {
    const k = KEYMAPS[d as 'kb1']
    r.sx += (any(k.right) ? 1 : 0) - (any(k.left) ? 1 : 0)
    r.sy += (any(k.up) ? 1 : 0) - (any(k.down) ? 1 : 0)
    r.jump ||= any(k.touch)
    r.attack ||= anyEdge(k.touch)
    r.pass ||= anyEdge(k.place)
    r.send ||= anyEdge(k.ret)
    r.short ||= anyEdge(k.short)
    r.hold ||= any(k.place) || any(k.ret)
    return
  }
  const i = +d.slice(2)
  const s = pads[i]
  if (!s?.connected) return
  const b = s.buttons
  r.sx += s.axes[0] + (b[GP.RIGHT] ? 1 : 0) - (b[GP.LEFT] ? 1 : 0)
  r.sy += -s.axes[1] + (b[GP.UP] ? 1 : 0) - (b[GP.DOWN] ? 1 : 0)
  r.jump ||= !!(b[GP.A] || b[GP.RB] || b[GP.RT])
  r.attack ||= s.edges.has(GP.A) || s.edges.has(GP.RB) || s.edges.has(GP.RT)
  r.pass ||= s.edges.has(GP.X) || s.edges.has(GP.LB)
  r.send ||= s.edges.has(GP.Y) || s.edges.has(GP.LT)
  r.short ||= s.edges.has(GP.B)
  r.hold ||= !!(b[GP.X] || b[GP.LB] || b[GP.Y] || b[GP.LT])
}

/** base da câmera de controle no plano da quadra: direita e "para cima da tela" */
export interface CtrlBasis { rx: number; rz: number; fx: number; fz: number }

/**
 * Preenche a entrada de um controle humano lendo os dispositivos dele, convertendo o
 * direcional da tela para direções do mundo (X/Z) pela base da câmera de controle.
 * As bordas (Shark, levantar, mandar) são acumuladas: o motor as consome.
 */
export function readHuman(inp: Input, devices: Device[], basis: CtrlBasis) {
  const r: Raw = { sx: 0, sy: 0, jump: false, attack: false, pass: false, send: false, short: false, hold: false }
  for (const d of devices) readDevice(d, r)
  const sx = Math.max(-1, Math.min(1, r.sx)), sy = Math.max(-1, Math.min(1, r.sy))
  let mx = basis.rx * sx + basis.fx * sy
  let mz = basis.rz * sx + basis.fz * sy
  const m = Math.hypot(mx, mz)
  if (m > 1) { mx /= m; mz /= m }
  inp.mx = mx
  inp.mz = mz
  inp.jump = r.jump
  inp.hold = r.hold
  if (r.attack) inp.attack = true
  if (r.pass) inp.pass = true
  if (r.send) inp.send = true
  if (r.short) inp.short = true
}

/** Consome pressionamentos de borda de teclas globais. */
export const consumeEdge = (code: string) => {
  const had = edge.has(code)
  edge.delete(code)
  return had
}
/** algum botão de "pular replay" em qualquer controle */
export const consumeAnyGpEdge = (b: number) => {
  let had = false
  for (const s of pads) if (s.edges.delete(b)) had = true
  return had
}
/**
 * Começo de partida: esquece teclas e botões apertados no menu (o Enter/A que confirmou
 * a partida não pode virar o primeiro toque ou o saque)
 */
export function resetInput() {
  edge.clear()
  held.clear()
  releaseTouch()
  tela.edges.clear()
  for (const s of pads) s.edges.clear()
}

export const clearEdges = () => {
  edge.clear()
  tela.edges.clear()
  for (const s of pads) s.edges.clear()
}
