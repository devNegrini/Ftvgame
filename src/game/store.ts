import { create } from 'zustand'
import type { Difficulty, Mode, Phase } from './types'

export interface Banner { id: number; text: string; sub?: string; color: string }

interface Hud {
  screen: 'menu' | 'game'
  mode: Mode
  diff: Difficulty
  scores: [number, number]
  server: 0 | 1
  phase: Phase
  touches: [number, number]
  lastTouch: -1 | 0 | 1
  combo: number
  best: number
  windLevel: number
  windDir: number
  paused: boolean
  muted: boolean
  matchWinner: 0 | 1 | null
  altRecord: boolean
  banner: Banner | null
  set: (p: Partial<Hud>) => void
}

export const BEST_KEY = 'altinha-arcade-3d-best'
export const loadBest = () => {
  try { return parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0 } catch { return 0 }
}

export const useHud = create<Hud>((set) => ({
  screen: 'menu',
  mode: 'fute-cpu',
  diff: 'normal',
  scores: [0, 0],
  server: 0,
  phase: 'ready',
  touches: [0, 0],
  lastTouch: -1,
  combo: 0,
  best: loadBest(),
  windLevel: 0,
  windDir: 1,
  paused: false,
  muted: false,
  matchWinner: null,
  altRecord: false,
  banner: null,
  set: (p) => set(p),
}))
