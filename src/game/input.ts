import type { Input } from './types'

const held = new Set<string>()
const edge = new Set<string>()

/**
 * Teclas: direcional relativo à tela (cima = afasta da câmera), pulo e ataque.
 * J1: WASD + Espaço (pulo/cabeçada) + F (Shark Attack) + Q (levantar) + E (mandar)
 * J2: setas + Shift direito / Numpad0 (pulo) + Enter (Shark) + . / Numpad1 (levantar) + ; / Numpad2 (mandar)
 */
const P1 = {
  left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'], jump: ['Space'], attack: ['KeyF', 'KeyJ'],
  pass: ['KeyQ'], send: ['KeyE'],
}
const P2 = {
  left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'],
  jump: ['ShiftRight', 'Numpad0', 'ControlRight'], attack: ['Enter', 'NumpadEnter'],
  pass: ['Period', 'Numpad1'], send: ['Semicolon', 'Slash', 'Numpad2'],
}
const BLOCK = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Enter']

export function installInput() {
  const down = (e: KeyboardEvent) => {
    if (BLOCK.includes(e.code)) e.preventDefault()
    if (!e.repeat) edge.add(e.code)
    held.add(e.code)
  }
  const up = (e: KeyboardEvent) => held.delete(e.code)
  const blur = () => held.clear()
  window.addEventListener('keydown', down)
  window.addEventListener('keyup', up)
  window.addEventListener('blur', blur)
  return () => {
    window.removeEventListener('keydown', down)
    window.removeEventListener('keyup', up)
    window.removeEventListener('blur', blur)
  }
}

const any = (codes: string[]) => codes.some((c) => held.has(c))
const anyEdge = (codes: string[]) => codes.some((c) => edge.has(c))

/** base da câmera de controle no plano da quadra: direita e "para cima da tela" */
export interface CtrlBasis { rx: number; rz: number; fx: number; fz: number }

/**
 * Preenche a entrada de um controle humano, convertendo o direcional da tela para
 * direções do mundo (X/Z) pela base da câmera de controle.
 * soloKeys: no modo de 1 jogador as teclas do J2 também movem o J1.
 */
export function readHuman(inp: Input, pad: 0 | 1, soloKeys: boolean, basis: CtrlBasis) {
  const k = pad === 0 ? P1 : P2
  const alt = soloKeys && pad === 0 ? P2 : null
  const h = (key: keyof typeof P1) => any(k[key]) || (!!alt && any(alt[key]))
  const sx = (h('right') ? 1 : 0) - (h('left') ? 1 : 0)
  const sy = (h('up') ? 1 : 0) - (h('down') ? 1 : 0)
  let mx = basis.rx * sx + basis.fx * sy
  let mz = basis.rz * sx + basis.fz * sy
  const m = Math.hypot(mx, mz)
  if (m > 1) { mx /= m; mz /= m }
  inp.mx = mx
  inp.mz = mz
  inp.jump = h('jump')
  if (anyEdge(k.attack) || (!!alt && anyEdge(alt.attack))) inp.attack = true
  if (anyEdge(k.pass) || (!!alt && anyEdge(alt.pass))) inp.pass = true
  if (anyEdge(k.send) || (!!alt && anyEdge(alt.send))) inp.send = true
}

/** Consome pressionamentos de borda de teclas globais. */
export const consumeEdge = (code: string) => {
  const had = edge.has(code)
  edge.delete(code)
  return had
}
export const clearEdges = () => edge.clear()
