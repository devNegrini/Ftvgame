/**
 * Medidas da seleção de duplas, compartilhadas pela cena 3D (Lineup) e pela interface (SelectScreen):
 * as duas partem da mesma conta, então as placas ficam sempre embaixo dos personagens certos em
 * qualquer tela (monitor, celular deitado e celular em pé).
 */

/** ordem dos slots da esquerda para a direita: azul (capitão, parceiro), laranja (capitão, parceiro) */
export const SLOT_ORDER = [0, 2, 1, 3]

/** altura reservada por personagem (m): o black power do Cauã é o mais alto */
const CHAR_H = 2.36

export interface SelectLayout {
  /** celular em pé: só a dupla do slot ativo aparece em 3D */
  portrait: boolean
  /** tela baixa (celular deitado) */
  compact: boolean
  /** pixels por metro no plano da escalação */
  ppm: number
  /** centro de cada slot em px (índice = slot); null = fora da tela */
  x: (number | null)[]
  /** largura da coluna de um personagem (px) */
  col: number
  /** linha do topo do palco e dos pés (px) */
  top: number
  feet: number
  /** altura das placas, dos cartões do elenco e do rodapé (px) */
  plate: number
  card: number
  foot: number
}

export function selectLayout(w: number, h: number, slot: number): SelectLayout {
  const portrait = w / h < 0.9
  const compact = !portrait && h < 560
  const foot = portrait ? 118 : compact ? 0 : 68
  const card = portrait ? 104 : compact ? 74 : Math.round(Math.min(148, Math.max(104, h * 0.15)))
  const plate = portrait ? 112 : compact ? 40 : 72
  const top = portrait ? 128 : compact ? 54 : 132
  const feet = h - foot - card - plate - (portrait ? 44 : compact ? 24 : 50)
  // espaço entre vizinhos e entre as duplas (m)
  const n = portrait ? 2 : 4
  const gapM = portrait ? 0 : 0.5
  const side = portrait ? 0.1 : 0.35
  const ppm = Math.max(40, Math.min((feet - top) / CHAR_H, w / (n * 1.12 + gapM + side * 2)))
  const colM = Math.min(portrait ? 1.5 : 1.45, (w / ppm - gapM - side * 2) / n)
  const col = colM * ppm
  const x: (number | null)[] = [null, null, null, null]
  SLOT_ORDER.forEach((s, i) => {
    if (portrait) { if (s % 2 === slot % 2) x[s] = w / 2 + ((i % 2) - 0.5) * col }
    else x[s] = w / 2 + (i - 1.5) * col + (i < 2 ? -0.5 : 0.5) * gapM * ppm
  })
  return { portrait, compact, ppm, x, col, top, feet, plate, card, foot }
}
