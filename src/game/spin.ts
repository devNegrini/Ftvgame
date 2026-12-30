/**
 * Giro dos personagens na seleção de duplas: a interface soma o movimento do ponteiro (a largura da coluna = uma volta)
 * e a cena 3D (Lineup) segue com suavidade. Sem o ponteiro em cima, cada um volta para a frente.
 */
export const spin = {
  /** quanto cada posição girou (rad) */
  yaw: [0, 0, 0, 0],
  /** posição sob o ponteiro (-1 = nenhuma) */
  over: -1,
}
let last = 0

export function spinStart(slot: number, x: number) { spin.over = slot; last = x }
export function spinMove(slot: number, x: number, col: number) {
  if (spin.over !== slot) return spinStart(slot, x)
  spin.yaw[slot] += ((x - last) / Math.max(60, col)) * Math.PI * 2
  last = x
}
export function spinEnd(slot: number) {
  if (spin.over === slot) spin.over = -1
  // volta pelo caminho mais curto
  spin.yaw[slot] = Math.atan2(Math.sin(spin.yaw[slot]), Math.cos(spin.yaw[slot]))
}
