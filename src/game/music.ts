/**
 * Trilha ambiente gerada na hora (Web Audio, sem arquivos): grooves brasileiros
 * sintetizados — surdo, ganzá, tamborim, baixo, acordes de piano elétrico e uma
 * flauta de vez em quando. Cada clima tem andamento, levada e harmonia próprios:
 *   bossa (menu, praia de tarde) · samba (praia de dia) · noite (refletores) · arena (ginásio)
 * Na partida a trilha toca baixa, por baixo da torcida; no menu, mais alta.
 */
import { audioCtx, audioOut, ensureAudio } from './audio'

export type Vibe = 'bossa' | 'samba' | 'noite' | 'arena'

interface Style {
  bpm: number
  /** acordes (MIDI) de 1 compasso cada */
  chords: number[][]
  /** levada de 16 semicolcheias: k = surdo, s = ganzá forte, h = ganzá fraco, t = tamborim, r = aro, c = palma */
  drums: string[]
  /** semicolcheias em que o acorde soa (comping) */
  comp: number[]
  /** baixo: [semicolcheia, grau (0 = fundamental, 7 = quinta, 12 = oitava)] */
  bass: [number, number][]
  lead: number
  swing: number
}

const STYLES: Record<Vibe, Style> = {
  bossa: {
    bpm: 132, swing: 0.04, lead: 0.35,
    chords: [[48, 52, 55, 59, 62], [45, 49, 52, 55, 58], [50, 53, 57, 60, 64], [43, 47, 53, 57, 64]],
    drums: ['k.h.r.h.h.r.k.h.', 'h.h.r.h.k.r.h.r.'],
    comp: [0, 3, 6, 10, 12],
    bass: [[0, 0], [6, 7], [8, 0], [14, 7]],
  },
  samba: {
    bpm: 100, swing: 0.06, lead: 0.5,
    chords: [[50, 53, 57, 60], [43, 47, 50, 53, 57], [48, 52, 55, 59], [45, 49, 52, 55]],
    drums: ['kshsthshkshtshsh', 'kshsthshkstsshth'],
    comp: [0, 3, 6, 8, 11, 14],
    bass: [[0, 0], [3, 0], [4, 7], [8, 0], [11, 0], [12, 7]],
  },
  noite: {
    bpm: 84, swing: 0.08, lead: 0.25,
    chords: [[45, 48, 52, 55, 59], [50, 53, 57, 60, 64], [43, 47, 50, 53, 57], [48, 52, 55, 59, 62]],
    drums: ['k...r..hk.h.r...', 'k...r.h.k...r..h'],
    comp: [0, 7, 10],
    bass: [[0, 0], [7, 7], [10, 0]],
  },
  arena: {
    bpm: 118, swing: 0, lead: 0.3,
    chords: [[45, 52, 57, 60], [41, 48, 53, 57], [48, 55, 60, 64], [43, 50, 55, 59]],
    drums: ['k.h.c.hhk.h.c.hk', 'k.h.c.h.k.hkc.hh'],
    comp: [0, 3, 6, 10, 14],
    bass: [[0, 0], [3, 0], [6, 12], [8, 0], [11, 7], [14, 0]],
  },
}

const PENTA = [0, 2, 4, 7, 9]
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12)

let bus: GainNode | null = null
let duck: GainNode | null = null
let timer: number | null = null
let style: Vibe = 'bossa'
let nextT = 0
let step = 0
let bar = 0
let volume = 0.5
let level = 1
let enabled = true
let noise: AudioBuffer | null = null

function ensureBus() {
  const c = audioCtx()
  const o = audioOut()
  if (!c || !o) return null
  if (!bus) {
    bus = c.createGain()
    duck = c.createGain()
    const comp = c.createDynamicsCompressor()
    comp.threshold.value = -18; comp.ratio.value = 3
    bus.connect(duck).connect(comp).connect(o)
    applyGain(0)
    noise = c.createBuffer(1, c.sampleRate, c.sampleRate)
    const d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  return c
}

function applyGain(tc = 0.6) {
  const c = audioCtx()
  if (!bus || !c) return
  const v = enabled ? volume * level * 0.55 : 0
  bus.gain.setTargetAtTime(v, c.currentTime, tc)
}

/** liga/desliga, volume (0..1) e nível do contexto (menu 1 · partida ~0.45 · Spotify tocando 0) */
export function setMusic(opts: { enabled?: boolean; volume?: number; level?: number }) {
  if (opts.enabled !== undefined) enabled = opts.enabled
  if (opts.volume !== undefined) volume = opts.volume
  if (opts.level !== undefined) level = opts.level
  applyGain()
}

/** troca o clima (com transição suave no próximo compasso) */
export function playVibe(v: Vibe) {
  ensureAudio()
  const c = ensureBus()
  if (!c) return
  if (v !== style) { style = v; step = 0 }
  if (timer === null) {
    nextT = c.currentTime + 0.1
    timer = window.setInterval(schedule, 25)
  }
}

/** abaixa a trilha um instante (narrador falando) */
export function duckMusic(on: boolean) {
  const c = audioCtx()
  if (duck && c) duck.gain.setTargetAtTime(on ? 0.45 : 1, c.currentTime, on ? 0.08 : 0.5)
}

function schedule() {
  const c = audioCtx()
  if (!c || !bus) return
  const st = STYLES[style]
  const sixteenth = 60 / st.bpm / 4
  while (nextT < c.currentTime + 0.15) {
    playStep(c, st, step, nextT + (step % 2 ? st.swing * sixteenth * 4 : 0))
    nextT += sixteenth
    step++
    if (step >= 16) { step = 0; bar++ }
  }
}

function playStep(c: AudioContext, st: Style, i: number, t: number) {
  if (!enabled || volume * level <= 0.001) return
  const pat = st.drums[bar % st.drums.length]
  const ch = pat[i]
  if (ch === 'k') surdo(c, t, i === 0 ? 1 : 0.7)
  if (ch === 's') shaker(c, t, 0.12)
  if (ch === 'h') shaker(c, t, 0.05)
  if (ch === 't') tamborim(c, t)
  if (ch === 'r') rim(c, t)
  if (ch === 'c') clap(c, t)
  const chord = st.chords[Math.floor(bar / 1) % st.chords.length]
  if (st.comp.includes(i)) rhodes(c, t, chord, i === 0 ? 0.07 : 0.05)
  for (const [s, deg] of st.bass) if (s === i) bassNote(c, t, chord[0] - 12 + deg)
  // flauta: frases curtas e espaçadas
  if (i % 2 === 0 && bar % 4 >= 2 && Math.random() < st.lead * 0.25) {
    const root = chord[0] + 24
    const n = root + PENTA[Math.floor(Math.random() * PENTA.length)] + (Math.random() < 0.3 ? 12 : 0)
    flute(c, t, n, 60 / st.bpm * (Math.random() < 0.5 ? 0.5 : 1))
  }
}

function env(c: AudioContext, t: number, peak: number, a: number, d: number) {
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(peak, t + a)
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d)
  return g
}

function surdo(c: AudioContext, t: number, k: number) {
  const o = c.createOscillator()
  o.frequency.setValueAtTime(95, t)
  o.frequency.exponentialRampToValueAtTime(48, t + 0.25)
  const g = env(c, t, 0.5 * k, 0.005, 0.4)
  o.connect(g).connect(bus!)
  o.start(t); o.stop(t + 0.5)
}

function noiseHit(c: AudioContext, t: number, type: BiquadFilterType, f: number, q: number, peak: number, d: number) {
  const s = c.createBufferSource()
  s.buffer = noise
  const fl = c.createBiquadFilter()
  fl.type = type; fl.frequency.value = f; fl.Q.value = q
  const g = env(c, t, peak, 0.002, d)
  s.connect(fl).connect(g).connect(bus!)
  s.start(t, Math.random() * 0.5); s.stop(t + d + 0.05)
}
const shaker = (c: AudioContext, t: number, v: number) => noiseHit(c, t, 'highpass', 6500, 0.7, v, 0.05)
const rim = (c: AudioContext, t: number) => noiseHit(c, t, 'bandpass', 1900, 6, 0.18, 0.04)
const clap = (c: AudioContext, t: number) => { noiseHit(c, t, 'bandpass', 1400, 1.2, 0.22, 0.1); noiseHit(c, t + 0.012, 'bandpass', 1200, 1.2, 0.16, 0.12) }

function tamborim(c: AudioContext, t: number) {
  const o = c.createOscillator()
  o.type = 'triangle'
  o.frequency.setValueAtTime(820, t)
  o.frequency.exponentialRampToValueAtTime(600, t + 0.05)
  const g = env(c, t, 0.08, 0.002, 0.06)
  o.connect(g).connect(bus!)
  o.start(t); o.stop(t + 0.1)
}

function rhodes(c: AudioContext, t: number, notes: number[], v: number) {
  for (const n of notes) {
    const f = mtof(n + 12)
    const car = c.createOscillator()
    const mod = c.createOscillator()
    const mg = c.createGain()
    car.frequency.value = f
    mod.frequency.value = f * 2
    mg.gain.setValueAtTime(f * 0.9, t)
    mg.gain.exponentialRampToValueAtTime(f * 0.05, t + 0.5)
    mod.connect(mg).connect(car.frequency)
    const g = env(c, t, v / Math.sqrt(notes.length), 0.01, 0.9)
    car.connect(g).connect(bus!)
    car.start(t); mod.start(t); car.stop(t + 1); mod.stop(t + 1)
  }
}

function bassNote(c: AudioContext, t: number, n: number) {
  const o = c.createOscillator()
  o.type = 'triangle'
  o.frequency.value = mtof(n)
  const lp = c.createBiquadFilter()
  lp.type = 'lowpass'; lp.frequency.value = 600
  const g = env(c, t, 0.32, 0.01, 0.35)
  o.connect(lp).connect(g).connect(bus!)
  o.start(t); o.stop(t + 0.45)
}

function flute(c: AudioContext, t: number, n: number, d: number) {
  const o = c.createOscillator()
  o.type = 'sine'
  o.frequency.value = mtof(n)
  const vib = c.createOscillator()
  vib.frequency.value = 5.5
  const vg = c.createGain(); vg.gain.value = mtof(n) * 0.008
  vib.connect(vg).connect(o.frequency)
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(0.05, t + 0.06)
  g.gain.setValueAtTime(0.05, t + d * 0.7)
  g.gain.exponentialRampToValueAtTime(0.0001, t + d)
  o.connect(g).connect(bus!)
  o.start(t); vib.start(t); o.stop(t + d + 0.05); vib.stop(t + d + 0.05)
}
