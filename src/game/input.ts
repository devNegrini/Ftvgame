import type { Input } from './types'

const held = new Set<string>()
const edge = new Set<string>()
const P1 = { left: 'KeyA', right: 'KeyD', jump: 'KeyW', attack: 'Space' }
const P2 = { left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowUp', attack: 'Enter' }
const ARROW_GAME = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Enter']

export function installInput() {
  const down = (e: KeyboardEvent) => {
    if (ARROW_GAME.includes(e.code) || e.code === 'Space') e.preventDefault()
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

/** Preenche o Input do jogador (borda de ataque entregue uma vez). */
export function readHuman(inp: Input, id: 0 | 1, soloKeys: boolean) {
  const k = id === 0 ? P1 : P2
  inp.left = held.has(k.left) || (soloKeys && id === 0 && held.has(P2.left))
  inp.right = held.has(k.right) || (soloKeys && id === 0 && held.has(P2.right))
  inp.jump = held.has(k.jump) || (soloKeys && id === 0 && held.has(P2.jump))
  if (edge.has(k.attack) || (soloKeys && id === 0 && edge.has(P2.attack))) inp.attack = true
}

/** Consome pressionamentos de borda de teclas globais. */
export const consumeEdge = (code: string) => {
  const had = edge.has(code)
  edge.delete(code)
  return had
}
export const clearEdges = () => edge.clear()
