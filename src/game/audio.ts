import type { GameEvent } from './types'

let ctx: AudioContext | null = null
/** saída geral (mudo) → efeitos (sfxVol) e música (musicVol, em music.ts) */
let out: GainNode | null = null
let master: GainNode | null = null
let ambientStarted = false
let muted = false
let sfxVol = 0.8
let ambGain: GainNode | null = null

/** contexto de áudio e barramento geral (para a música e a torcida) */
export const audioCtx = () => ctx
export const audioOut = () => out
export function setSfxVolume(v: number) {
  sfxVol = v
  if (master) master.gain.value = v
}

export function ensureAudio() {
  if (!ctx) {
    try {
      ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
      out = ctx.createGain()
      out.gain.value = muted ? 0 : 1
      out.connect(ctx.destination)
      master = ctx.createGain()
      master.gain.value = sfxVol
      master.connect(out)
    } catch { return null }
  }
  if (ctx.state === 'suspended') void ctx.resume()
  if (!ambientStarted) { ambientStarted = true; startAmbient() }
  return ctx
}

export function setMuted(m: boolean) {
  muted = m
  if (out) out.gain.value = m ? 0 : 1
}

function noiseBuffer(c: AudioContext, seconds: number, brown = false) {
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate)
  const d = buf.getChannelData(0)
  let last = 0
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1
    if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5 } else d[i] = w
  }
  return buf
}

function startAmbient() {
  if (!ctx || !master) return
  const src = ctx.createBufferSource()
  src.buffer = noiseBuffer(ctx, 6, true)
  src.loop = true
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 700
  const g = ctx.createGain()
  g.gain.value = 0.22
  ambGain = g
  const lfo = ctx.createOscillator()
  lfo.frequency.value = 0.11
  const lfoG = ctx.createGain()
  lfoG.gain.value = 0.12
  lfo.connect(lfoG).connect(g.gain)
  src.connect(lp).connect(g).connect(master)
  src.start()
  lfo.start()
}

/** murmúrio ambiente (mar / torcida): mais baixo no menu */
export function setAmbience(level: number) {
  if (ambGain && ctx) ambGain.gain.setTargetAtTime(0.22 * level, ctx.currentTime, 0.4)
}

/** torcida: explosão de aplausos e gritos (intensidade 0..1) */
export function crowdCheer(k = 1) {
  if (!ctx || !master || muted) return
  const t = ctx.currentTime
  const dur = 1.6 + k * 1.4
  const s = ctx.createBufferSource()
  s.buffer = noiseBuffer(ctx, dur)
  const bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 0.6
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(0.32 * k, t + 0.18)
  g.gain.exponentialRampToValueAtTime(0.001, t + dur)
  // palmas: modulação rápida e irregular
  const am = ctx.createGain()
  am.gain.value = 0.6
  const lfo = ctx.createOscillator()
  lfo.type = 'square'; lfo.frequency.value = 7 + Math.random() * 3
  const lg = ctx.createGain(); lg.gain.value = 0.4
  lfo.connect(lg).connect(am.gain)
  s.connect(bp).connect(am).connect(g).connect(master)
  s.start(t); lfo.start(t); lfo.stop(t + dur); s.stop(t + dur)
  // "uhhh" da torcida: vozes graves
  for (let i = 0; i < 3; i++) {
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    const f0 = 180 + Math.random() * 120
    o.frequency.setValueAtTime(f0, t)
    o.frequency.linearRampToValueAtTime(f0 * 1.25, t + 0.4)
    o.frequency.linearRampToValueAtTime(f0 * 0.9, t + dur)
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700
    const og = ctx.createGain()
    og.gain.setValueAtTime(0.0001, t)
    og.gain.exponentialRampToValueAtTime(0.025 * k, t + 0.3)
    og.gain.exponentialRampToValueAtTime(0.0005, t + dur * 0.8)
    o.connect(lp).connect(og).connect(master)
    o.start(t); o.stop(t + dur)
  }
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
  if (!ctx || !master) return
  const t = ctx.currentTime + delay
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur)
  g.gain.setValueAtTime(vol, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + dur)
  o.connect(g).connect(master)
  o.start(t)
  o.stop(t + dur + 0.02)
}

function noise(dur: number, vol: number, freq: number, delay = 0) {
  if (!ctx || !master) return
  const t = ctx.currentTime + delay
  const s = ctx.createBufferSource()
  s.buffer = noiseBuffer(ctx, dur)
  const f = ctx.createBiquadFilter()
  f.type = 'bandpass'
  f.frequency.value = freq
  const g = ctx.createGain()
  g.gain.setValueAtTime(vol, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + dur)
  s.connect(f).connect(g).connect(master)
  s.start(t)
}

export function sfx(e: GameEvent, v = 1) {
  if (!ctx || muted) return
  switch (e.type) {
    case 'hit':
      if (e.power) { tone(110, 0.22, 'sawtooth', 0.35 * v, 45); noise(0.18, 0.5 * v, 1800) }
      else { tone(200, 0.1, 'sine', 0.45 * v, 90); noise(0.05, 0.2 * v, 900) }
      break
    case 'net': tone(300, 0.08, 'triangle', 0.18 * v, 180); noise(0.12, 0.12 * v, 3000); break
    case 'land': noise(0.16, 0.22 * v * e.power, 500); break
    case 'jump': noise(0.06, 0.08 * v, 400); break
    case 'block': tone(90, 0.2, 'square', 0.3 * v, 50); noise(0.15, 0.45 * v, 1400); break
    case 'release':
      // segurar e soltar: brilho curto no tempo certo, nota grave se segurou até o contato
      if (e.grade === 'perfect') { tone(660, 0.07, 'triangle', 0.12 * v); tone(990, 0.09, 'triangle', 0.1 * v, undefined, 0.05) }
      else if (e.grade === 'held') tone(180, 0.12, 'square', 0.06 * v)
      break
    case 'defense': if (e.perfect) { tone(520, 0.1, 'triangle', 0.18 * v); tone(780, 0.14, 'triangle', 0.16 * v, undefined, 0.07) } break
    case 'serve': tone(130, 0.14, 'sine', 0.45 * v, 60); noise(0.12, 0.3 * v, 700); break
    case 'attack': tone(420, 0.18, 'sine', 0.1 * v, 900); break
    case 'point':
      tone(880, 0.14, 'square', 0.12 * v, undefined, 0.05)
      tone(880, 0.3, 'square', 0.12 * v, undefined, 0.22)
      break
    case 'over':
      ;[523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, 'triangle', 0.2 * v, undefined, i * 0.14))
      break
    case 'manobra':
      // brilho sobe com o valor da manobra
      if (e.pts >= 5) [523, 659, 784, 1047].slice(0, e.pts >= 10 ? 4 : 2).forEach((f, i) => tone(f, 0.12, 'triangle', 0.1 * v, undefined, i * 0.06))
      else if (e.grade === 'perfect') tone(880, 0.07, 'triangle', 0.07 * v)
      break
    case 'fault': // apito
      tone(2100, 0.16, 'sine', 0.12 * v, 1900)
      tone(2100, 0.32, 'sine', 0.12 * v, 2000, 0.2)
      break
    case 'wind': noise(0.9, 0.35 * v, 1200); break
    case 'ready': tone(660, 0.08, 'sine', 0.1 * v); break
    case 'play': tone(990, 0.12, 'sine', 0.12 * v); break
    default: break
  }
}
