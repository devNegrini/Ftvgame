/** "Minha ficha": estatísticas do jogador guardadas no navegador. */
export interface Stats {
  jogos: number
  vitorias: number
  pontos: number
  sharks: number
  cabecadas: number
  bloqueios: number
  aces: number
  titulos: number
  reiDaPraia: number
  /** troféus dos Campeonatos: id do torneio → vezes campeão */
  tacas: Record<string, number>
  minigames: Record<string, number>
  /** tempo jogado (s) */
  tempo: number
}

const KEY = 'futevolei-3d-ficha'
const EMPTY: Stats = { jogos: 0, vitorias: 0, pontos: 0, sharks: 0, cabecadas: 0, bloqueios: 0, aces: 0, titulos: 0, reiDaPraia: 0, tacas: {}, minigames: {}, tempo: 0 }

export function loadStats(): Stats {
  try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { ...EMPTY } }
}
export function bumpStats(f: (s: Stats) => void) {
  const s = loadStats()
  f(s)
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* ignore */ }
}
/** recorde de minigame (devolve true se bateu) */
export function miniRecord(id: string, score: number) {
  const best = loadStats().minigames[id] ?? 0
  if (score > best) { bumpStats((s) => { s.minigames[id] = score }); return true }
  return false
}
export const miniBest = (id: string) => loadStats().minigames[id] ?? 0
