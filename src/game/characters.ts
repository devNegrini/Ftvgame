/** Elenco jogável (modelos gerados por assets/blender/gerar_personagens_realistas.py) */
export interface CharacterDef {
  id: string
  nome: string
  estilo: string
  /** cor de destaque na seleção (a cor da camisa) */
  cor: string
}

export const CHARACTERS: CharacterDef[] = [
  { id: 'bruninho', nome: 'Bruninho', estilo: 'Topete platinado · rei da chapa', cor: '#22b5d6' },
  { id: 'zeca', nome: 'Mestre Zeca', estilo: 'Veterano · visão de jogo', cor: '#eeeeea' },
  { id: 'caua', nome: 'Cauã', estilo: 'Black power · Shark Attack', cor: '#f47a20' },
  { id: 'taina', nome: 'Tainá', estilo: 'Rápida · peito certeiro', cor: '#9ee03a' },
  { id: 'pedrao', nome: 'Pedrão', estilo: 'Muralha da rede', cor: '#d63a32' },
]

export const charById = (id: string) => CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]

/** caminhos relativos (o build usa base './') */
export const modelUrl = (id: string) => `./models/${id}.glb`
export const portraitUrl = (id: string) => `./personagens/${id}.png`
export const BALL_URL = './models/bola.glb'

export const CHARS_KEY = 'futevolei-3d-personagens'

/**
 * Personagem de cada jogador da partida, na ordem de game.players:
 * [time azul · J1, time laranja · J2/CPU, parceiro azul, parceiro laranja].
 * Os 4 são sempre diferentes (o elenco tem 5).
 */
export type Chars4 = [string, string, string, string]
const DEFAULT_CHARS: Chars4 = ['bruninho', 'caua', 'zeca', 'taina']

const valid = (x: unknown) => typeof x === 'string' && CHARACTERS.some((c) => c.id === x)

/** garante 4 personagens distintos (completa com os livres do elenco) */
function normalize(v: string[]): Chars4 {
  const out: string[] = []
  for (const id of v) if (valid(id) && !out.includes(id)) out.push(id)
  for (const c of [...DEFAULT_CHARS, ...CHARACTERS.map((c) => c.id)]) if (out.length < 4 && !out.includes(c)) out.push(c)
  return out.slice(0, 4) as Chars4
}

export function loadChars(): Chars4 {
  try {
    const v = JSON.parse(localStorage.getItem(CHARS_KEY) || 'null')
    if (Array.isArray(v)) return normalize(v)
  } catch { /* ignore */ }
  return [...DEFAULT_CHARS]
}
export function saveChars(v: Chars4) {
  try { localStorage.setItem(CHARS_KEY, JSON.stringify(v)) } catch { /* ignore */ }
}

/** troca o personagem do jogador i andando dir posições no elenco */
export function cycleChar(cur: string, dir: number) {
  const i = CHARACTERS.findIndex((c) => c.id === cur)
  return CHARACTERS[(i + dir + CHARACTERS.length) % CHARACTERS.length].id
}

/** escolhe o personagem `id` para o slot; se já estava em outro slot, os dois trocam */
export function pickChar(chars: Chars4, slot: number, id: string): Chars4 {
  const out = [...chars] as Chars4
  const j = out.indexOf(id)
  if (j >= 0 && j !== slot) out[j] = out[slot]
  out[slot] = id
  return out
}

/** personagem de cada jogador da partida (mesma ordem de game.players) */
export function matchChars(chars: string[], count: number): string[] {
  return normalize(chars).slice(0, Math.max(2, Math.min(4, count)))
}
