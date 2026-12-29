/**
 * Narrador (voz sintetizada do navegador em português, Web Speech API).
 * Frases com variações por evento; as importantes interrompem as comuns, e a trilha
 * abaixa enquanto ele fala. Sem voz em pt-BR no sistema, usa a padrão do navegador.
 */
import { duckMusic } from './music'
import { CHARACTERS } from './characters'
import { ARENAS, LOCAIS } from './arenas'

/* ------------------------------------------------------------------ voz do jogo (áudios gerados) */

/**
 * Voz do jogo: falas pré-gravadas com uma voz neural aberta (Piper, pt_BR "faber"),
 * geradas por scripts/voz/gerar.py em public/voz. Cada fala é montada juntando trechos:
 * os fixos ("Shark Attack de") e os espaços (nomes, duplas, arenas, números).
 * Se faltar algum trecho, a frase sai na voz sintetizada do navegador.
 */
export const GAME_VOICE = 'jogo'
let manifest: Record<string, string> | null = null
let slotRe: RegExp | null = null
const normKey = (t: string) => t.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
function loadClips() {
  if (manifest || typeof fetch === 'undefined') return
  manifest = {}
  fetch('./voz/manifest.json').then((r) => (r.ok ? r.json() : {})).then((m) => { manifest = m }).catch(() => { manifest = {} })
  const nomes = CHARACTERS.map((c) => c.nome)
  const vals = [...nomes, ...nomes.flatMap((a) => nomes.filter((b) => b !== a).map((b) => `${a} e ${b}`)), ...ARENAS.map((a) => a.nome), ...LOCAIS]
    .sort((a, b) => b.length - a.length)
    .map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  slotRe = new RegExp(`(${[...vals, '\\d+'].join('|')})`, 'u')
}
/** arquivos dos trechos da frase, na ordem; null se algum trecho não tem áudio */
export function clipsFor(text: string): string[] | null {
  if (!manifest || !slotRe || !Object.keys(manifest).length) return null
  const files: string[] = []
  for (const tok of text.split(slotRe)) {
    const k = normKey(tok)
    if (!k) continue
    const f = manifest[k]
    if (!f) return null
    files.push(`./voz/${f}`)
  }
  return files.length ? files : null
}
let clipAudio: HTMLAudioElement | null = null
let clipQueue: string[] = []
let clipPlaying = false
function stopClips() {
  clipQueue = []
  if (clipAudio) { clipAudio.onended = null; clipAudio.pause(); clipAudio = null }
  if (clipPlaying) { clipPlaying = false; duckMusic(false); speakingPrio = 0 }
}
function playClips(files: string[], rate: number) {
  stopClips()
  clipQueue = files.slice()
  clipPlaying = true
  duckMusic(true)
  const next = () => {
    const f = clipQueue.shift()
    if (!f || !clipPlaying) { clipPlaying = false; clipAudio = null; duckMusic(false); speakingPrio = 0; return }
    const a = new Audio(f)
    a.playbackRate = rate
    a.onended = () => setTimeout(next, 45) // respiro curto entre os trechos
    a.onerror = () => next()
    clipAudio = a
    a.play().catch(() => next())
  }
  next()
}

let enabled = true
let voice: SpeechSynthesisVoice | null = null
let lastAt = 0
let speakingPrio = 0
const VOICE_KEY = 'futevolei-3d-voz'

const synth = () => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null)

/**
 * Nota de "humanidade" de uma voz: as neurais/naturais (Microsoft Online/Natural, Google)
 * soam como gente; as do espeak/eSpeak são as robóticas e ficam por último.
 */
function voiceScore(v: SpeechSynthesisVoice) {
  const n = v.name
  let s = 0
  if (/pt[-_]BR/i.test(v.lang)) s += 100
  else if (/^pt/i.test(v.lang)) s += 60
  else return -1
  if (/natural|neural|online/i.test(n)) s += 50
  if (/google/i.test(n)) s += 35
  if (/francisca|antonio|thalita|brenda|donato|elza|leila|leticia|manuela|nicolau|valerio|yara|humberto|julio|fabio|giovanna/i.test(n)) s += 20
  if (/espeak|mbrola|festival/i.test(n)) s -= 80
  if (!v.localService) s += 5 // vozes na nuvem costumam ser as melhores
  return s
}

/** vozes em português disponíveis, da mais humana para a mais robótica */
export function narratorVoices(): SpeechSynthesisVoice[] {
  const s = synth()
  if (!s) return []
  return s.getVoices().filter((v) => voiceScore(v) >= 0).sort((a, b) => voiceScore(b) - voiceScore(a))
}

let useGameVoice = true
function pickVoice() {
  const vs = narratorVoices()
  let saved = GAME_VOICE
  try { saved = localStorage.getItem(VOICE_KEY) || GAME_VOICE } catch { /* ignore */ }
  useGameVoice = saved === GAME_VOICE
  voice = vs.find((v) => v.name === saved) ?? vs[0] ?? null
}
loadClips()
if (synth()) {
  pickVoice()
  synth()!.onvoiceschanged = pickVoice
}

/** escolhe a voz do narrador pelo nome (vazio = automática: a mais humana) */
export function setNarratorVoice(name: string) {
  try { localStorage.setItem(VOICE_KEY, name) } catch { /* ignore */ }
  pickVoice()
}
export const narratorVoiceName = () => (useGameVoice ? GAME_VOICE : voice?.name ?? '')

export function setNarrator(on: boolean) {
  enabled = on
  if (!on) { synth()?.cancel(); stopClips() }
}

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]
const jitter = (v: number, amt: number) => v + (Math.random() * 2 - 1) * amt

/**
 * Fala uma frase. prio: 1 comentário · 2 ponto · 3 fim de jogo / momento decisivo.
 * Frase de prioridade menor não interrompe uma maior.
 * Para soar menos robótico: velocidade e tom variam um pouco a cada frase, lances grandes
 * (exclamações, prio alta) saem mais empolgados e frases calmas mais pausadas.
 */
export function say(text: string | string[], prio = 1) {
  const s = synth()
  if (!enabled) return
  const now = performance.now()
  if (clipPlaying || s?.speaking) {
    if (prio <= speakingPrio && now - lastAt < 2500) return
    s?.cancel(); stopClips()
  } else if (prio === 1 && now - lastAt < 1800) return
  const t = Array.isArray(text) ? pick(text) : text
  const excited = prio >= 2 || /!/.test(t)
  // voz do jogo: monta a fala com os áudios gravados (lance grande sai um tiquinho mais rápido)
  const files = useGameVoice ? clipsFor(t) : null
  if (files) {
    speakingPrio = prio
    lastAt = now
    playClips(files, excited ? 1.06 : 1.0)
    return
  }
  if (!s) return
  const u = new SpeechSynthesisUtterance(t)
  u.lang = voice?.lang ?? 'pt-BR'
  if (voice) u.voice = voice
  // ritmo de narrador: mais solto nos lances grandes, nunca acelerado demais (robótico)
  u.rate = jitter(excited ? (prio >= 3 ? 1.08 : 1.04) : 0.98, 0.04)
  u.pitch = jitter(excited ? (prio >= 3 ? 1.18 : 1.1) : 1.0, 0.05)
  u.volume = 1
  u.onstart = () => duckMusic(true)
  u.onend = u.onerror = () => { duckMusic(false); speakingPrio = 0 }
  speakingPrio = prio
  lastAt = now
  s.speak(u)
}

export const stopNarrator = () => { synth()?.cancel(); stopClips() }

/* ------------------------------------------------------------------ frases */

export const N = {
  start: (a: string, b: string, arena: string) => [
    `Começa a partida aqui em ${arena}! De um lado, ${a}. Do outro, ${b}. Bola no montinho!`,
    `Boa tarde, torcedor! Hoje é ${a} contra ${b}, direto de ${arena}. Vai começar!`,
    `Tudo pronto em ${arena}. ${a} e ${b}, valendo o jogo!`,
  ],
  shark: (who: string) => [`Shark Attack de ${who}! Que pancada!`, `É pancada! ${who} desce o pé e é ponto!`, `Olha o tubarão! ${who} no Shark, não teve defesa!`],
  header: (who: string) => [`Cabeçada de ${who}! No chão!`, `${who} testou firme, ponto!`, `Que cabeçada, ${who}! Colocou com categoria!`],
  block: (who: string) => [`Bloqueio! ${who} fechou a porta!`, `Paredão de ${who}! Bola voltou na cara!`, `Que bloqueio de ${who}!`],
  ace: (who: string) => [`Ace! O saque de ${who} caiu direto!`, `Saque indefensável de ${who}!`, `Direto no chão! Que saque!`],
  serveFault: [`Errou o saque.`, `Saque perdido, ponto de graça.`, `Ihh, o saque não passou.`],
  out: [`Foi fora!`, `Bola fora, ponto para o outro lado.`, `Passou da linha!`],
  fault: [`Falta! Ponto perdido.`, `O juiz marcou a falta.`, `Toque irregular!`],
  sand: (team: string) => [`Caiu na areia! Ponto de ${team}.`, `Ninguém chegou! Ponto ${team}.`, `Bola no chão, ponto de ${team}.`],
  streak: (team: string, n: number) => [`${team} emendam ${n} pontos seguidos!`, `Que sequência de ${team}!`, `${team} embalaram de vez!`],
  matchPoint: (team: string) => [`Match point para ${team}!`, `Bola de jogo para ${team}!`],
  deuce: [`Tudo igual! Que jogo!`, `Empatou de novo! Ninguém quer perder!`],
  defense: [`Que defesa!`, `Buscou lá no fundo!`, `Salvou a bola!`],
  win: (team: string, a: number, b: number) => [`Fim de jogo! Vitória de ${team}, ${a} a ${b}!`, `Acabou! ${team} vencem por ${a} a ${b}! Que partida!`],
}
