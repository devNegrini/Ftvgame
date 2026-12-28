/**
 * Modos de jogo além da exibição: Carreira (história), Campeonatos, Rei da Praia,
 * Treino e Minigames. Cada um monta a partida (personagens, arena, dificuldade,
 * pontos) e decide o que acontece no fim (próximo capítulo, próxima fase…).
 */
import { useHud } from './store'
import { session, startMatch, setRestartHook, banner, nomeJogador, type MatchConfig } from './session'
import { CHARACTERS, charById, type Chars4 } from './characters'
import { ARENAS, arenaById } from './arenas'
import { dropBall, endRally } from './engine'
import { inCourt } from './geom'
import { bumpStats, miniBest, miniRecord } from './stats'
import { say } from './narrator'
import { ALT, type AltState } from './altinha'
import { TRICKS, TRICK_LIST } from './manobras'
import { crowdCheer } from './audio'
import type { Difficulty, Game } from './types'
import type { IconName } from '../components/Icons'

/* ------------------------------------------------------------------ diálogos */

/** quem fala: id de personagem, 'tecnica' (Treinadora Rita) ou 'narrador' */
export interface Line { who: string; text: string }
export interface PostMatch {
  title: string
  sub?: string
  color: string
  lines: Line[]
  buttons: { label: string; action: () => void; primary?: boolean }[]
}

/** tela de fim de partida específica do modo (no lugar do placar final) */
const setPost = (p: PostMatch | null) => useHud.getState().set({ post: p })

export const SPEAKERS: Record<string, { nome: string; cor: string; icon: IconName }> = {
  tecnica: { nome: 'Treinadora Rita', cor: '#ffd23f', icon: 'bone' },
  narrador: { nome: 'Narrador', cor: '#9fd3ff', icon: 'microfone' },
}
export const speakerName = (who: string) => SPEAKERS[who]?.nome ?? charById(who).nome

let menuHook: (() => void) | null = null
export const setModesMenuHook = (f: () => void) => { menuHook = f }
const goMenuPage = (page: 'carreira' | 'campeonato' | 'rei' | 'mini') => {
  setPost(null)
  menuHook?.()
  useHud.getState().set({ page })
}

/** os outros do elenco (em ordem fixa a partir de uma semente) */
function others(exclude: string[], seed: number) {
  const rest = CHARACTERS.map((c) => c.id).filter((id) => !exclude.includes(id))
  const out = [...rest]
  for (let i = out.length - 1; i > 0; i--) { const j = (seed * 7 + i * 3) % (i + 1); [out[i], out[j]] = [out[j], out[i]] }
  return out
}

/* ------------------------------------------------------------------ CARREIRA (modo história) */

export interface Chapter {
  titulo: string
  arena: string
  diff: Difficulty
  pontos: number
  intro: (c: Ctx) => Line[]
  vitoria: (c: Ctx) => Line[]
  derrota: (c: Ctx) => Line[]
}
interface Ctx { eu: string; par: string; r1: string; r2: string }

export const CHAPTERS: Chapter[] = [
  {
    titulo: 'O Montinho', arena: 'farol', diff: 'easy', pontos: 6,
    intro: (c) => [
      { who: 'narrador', text: `Praia do Farol, fim de tarde. ${c.eu} passa as férias chutando bola na areia, sem imaginar o que vem pela frente.` },
      { who: 'tecnica', text: `Ei, você! Já vi esse peito do pé de longe. Sou a Rita, treino dupla de futevôlei há vinte anos.` },
      { who: 'tecnica', text: `Quer ver se aguenta jogo de verdade? ${c.par} topou ser sua dupla. ${c.r1} e ${c.r2} estão esperando do outro lado.` },
      { who: c.par, text: `Fica tranquilo: eu levanto, você manda. Lembra: K passa e ataca forte, J levanta e coloca, I manda direto. Segura pra ganhar força e solta antes da bola chegar.` },
    ],
    vitoria: (c) => [
      { who: 'tecnica', text: `Nada mal pra primeira vez! Tem um torneio de verão em Natal mês que vem. Vamos?` },
      { who: c.par, text: `Natal?! Já tô fazendo a mala.` },
    ],
    derrota: (c) => [{ who: 'tecnica', text: `Faz parte. Respira, olha onde a bola vai cair e tenta de novo.` }],
  },
  {
    titulo: 'Torneio de Verão', arena: 'dunas', diff: 'easy', pontos: 8,
    intro: (c) => [
      { who: 'narrador', text: `Arena das Dunas, Natal. Sol de manhã e a arquibancada de areia já está cheia.` },
      { who: c.r1, text: `Vocês são os novatos do Farol? A gente joga aqui desde criança.` },
      { who: 'tecnica', text: `Não liga, ${c.eu}. Saque no fundo da quadra e deixa eles correrem.` },
    ],
    vitoria: (c) => [
      { who: 'narrador', text: `Primeiro troféu da dupla ${c.eu} e ${c.par}! O nome começa a correr pelas praias do Nordeste.` },
      { who: 'tecnica', text: `Agora o bicho pega: fomos convidados para uma exibição em Copacabana.` },
    ],
    derrota: () => [{ who: 'tecnica', text: `O vento daqui engana. Mira mais no meio e tenta outra vez.` }],
  },
  {
    titulo: 'A Dupla Rival', arena: 'copacabana', diff: 'normal', pontos: 10,
    intro: (c) => [
      { who: 'narrador', text: `Copacabana, meio-dia. A exibição virou desafio: ${c.r1} e ${c.r2} são os donos dessa areia.` },
      { who: c.r2, text: `Exibição? Aqui ninguém vem pra exibir. Aqui é pra ganhar.` },
      { who: c.par, text: `Eles atacam muito de Shark. Se eu colar na rede, dá pra bloquear.` },
      { who: 'tecnica', text: `Defesa no tempo certo, ${c.eu}: quando o anel ficar verde, aperta!` },
    ],
    vitoria: (c) => [
      { who: c.r2, text: `Tá bom, tá bom… vocês jogam. Mas no circuito a conversa é outra.` },
      { who: 'tecnica', text: `Circuito… esse é o caminho. Primeiro, um jogo noturno em Jericoacoara pra pegar ritmo.` },
    ],
    derrota: (c) => [{ who: c.r1, text: `Volta quando aprender a defender, novato!` }],
  },
  {
    titulo: 'Sob os Refletores', arena: 'jeri', diff: 'normal', pontos: 10,
    intro: (c) => [
      { who: 'narrador', text: `Noite em Jericoacoara. Os refletores acendem e a torcida dança na areia.` },
      { who: c.par, text: `Nunca joguei à noite. A bola some no céu escuro!` },
      { who: 'tecnica', text: `Olha a sombra e a marca na areia: ela te diz onde a bola cai.` },
    ],
    vitoria: () => [
      { who: 'tecnica', text: `Chegou a carta: vocês estão na primeira etapa do Circuito, em Belo Horizonte. Ginásio coberto!` },
    ],
    derrota: () => [{ who: 'tecnica', text: `Calma. Joga mais simples: passe, levantada, ataque.` }],
  },
  {
    titulo: 'Primeira Etapa do Circuito', arena: 'mineirinho', diff: 'normal', pontos: 12,
    intro: (c) => [
      { who: 'narrador', text: `Ginásio das Gerais. Areia trazida da praia, arquibancada lotada e placar eletrônico.` },
      { who: c.r1, text: `Bem-vindos ao circuito. Aqui a partida vai até 12.` },
      { who: 'tecnica', text: `Jogo longo, ${c.eu}. Guarda o Shark pra hora certa.` },
    ],
    vitoria: (c) => [
      { who: 'narrador', text: `Que estreia! ${c.eu} e ${c.par} vencem na primeira etapa do circuito!` },
      { who: c.par, text: `Adivinha quem tá na próxima chave? A dupla de Copacabana. Revanche em Ipanema.` },
    ],
    derrota: () => [{ who: 'tecnica', text: `Esse nível é outro. Sem pressa: tenta de novo.` }],
  },
  {
    titulo: 'Revanche', arena: 'ipanema', diff: 'hard', pontos: 12,
    intro: (c) => [
      { who: 'narrador', text: `Pôr do sol em Ipanema. A praia parou para ver a revanche.` },
      { who: c.r2, text: `Lá em Copa foi sorte. Hoje o sol tá do nosso lado.` },
      { who: c.eu, text: `Então joga, que a gente responde na areia.` },
    ],
    vitoria: (c) => [
      { who: c.r1, text: `…Vocês mereceram. Boa sorte em Brasília.` },
      { who: 'tecnica', text: `Semifinal nacional, ${c.eu}. Quem imaginava, lá no Farol?` },
    ],
    derrota: (c) => [{ who: c.r2, text: `Viu? Aqui é outra história.` }],
  },
  {
    titulo: 'Semifinal Nacional', arena: 'planalto', diff: 'hard', pontos: 12,
    intro: (c) => [
      { who: 'narrador', text: `Arena do Planalto, Brasília. Luz fria, silêncio antes do saque. Só quatro duplas restam.` },
      { who: 'tecnica', text: `Eles defendem tudo. Varia: cabeçada colocada, Shark no fundo, bola curta.` },
      { who: c.par, text: `Tô contigo até o último ponto.` },
    ],
    vitoria: () => [
      { who: 'narrador', text: `Estão na final! A grande decisão é no Ginásio do Circuito, em São Paulo.` },
    ],
    derrota: () => [{ who: 'tecnica', text: `Quase! Olha o replay na cabeça e vai de novo.` }],
  },
  {
    titulo: 'A Grande Final', arena: 'circuito', diff: 'hard', pontos: 12,
    intro: (c) => [
      { who: 'narrador', text: `Ginásio do Circuito, São Paulo. Casa cheia, transmissão ao vivo para o país inteiro.` },
      { who: 'tecnica', text: `${c.eu}, ${c.par}… não importa o placar, vocês já chegaram longe. Agora joguem por vocês.` },
      { who: c.r1, text: `Bonita história. Pena que acaba hoje.` },
    ],
    vitoria: (c) => [
      { who: 'narrador', text: `CAMPEÕES! ${c.eu} e ${c.par} são campeões do Circuito Nacional de Futevôlei!` },
      { who: 'tecnica', text: `Do montinho do Farol pro topo do Brasil. Ano que vem… o Mundial?` },
    ],
    derrota: () => [{ who: 'tecnica', text: `Final é final. Levanta a cabeça e vamos buscar.` }],
  },
]

export interface Career { eu: string; par: string; cap: number; feitos: number[] }
const CAREER_KEY = 'futevolei-3d-carreira'
export function loadCareer(): Career | null {
  try { const v = JSON.parse(localStorage.getItem(CAREER_KEY) || 'null'); if (v && v.eu) return v } catch { /* ignore */ }
  return null
}
export function saveCareer(c: Career | null) {
  try { if (c) localStorage.setItem(CAREER_KEY, JSON.stringify(c)); else localStorage.removeItem(CAREER_KEY) } catch { /* ignore */ }
}

export function chapterCtx(c: Career, cap: number): Ctx {
  // rivais: os outros do elenco; a dupla de Copacabana (cap. 3 e 6) é sempre a mesma
  const seed = cap === 5 ? 2 : cap
  const [r1, r2] = others([c.eu, c.par], seed)
  return { eu: charById(c.eu).nome, par: charById(c.par).nome, r1: charById(r1).nome, r2: charById(r2).nome, ...{ ids: [r1, r2] } } as Ctx & { ids: string[] }
}

export function playChapter(cap: number) {
  const c = loadCareer()
  if (!c) return
  const ch = CHAPTERS[cap]
  const ctx = chapterCtx(c, cap) as Ctx & { ids: string[] }
  const chars: Chars4 = [c.eu, ctx.ids[0], c.par, ctx.ids[1]]
  useHud.getState().set({ chars, arena: ch.arena })
  setPost(null)
  startMatch({
    kind: 'carreira', mode: 'fute-cpu', diff: ch.diff, winScore: ch.pontos, narrate: true,
    title: `Carreira · Cap. ${cap + 1} · ${ch.titulo}`,
    onEnd: (winner) => {
      const won = winner === 0
      if (won) {
        const cc = loadCareer()!
        if (!cc.feitos.includes(cap)) cc.feitos.push(cap)
        cc.cap = Math.min(CHAPTERS.length - 1, Math.max(cc.cap, cap + 1))
        if (cap === CHAPTERS.length - 1) bumpStats((s) => { s.titulos++ })
        saveCareer(cc)
      }
      setPost({
        title: won ? (cap === CHAPTERS.length - 1 ? 'CAMPEÕES DO CIRCUITO!' : 'CAPÍTULO CONCLUÍDO!') : 'DERROTA',
        sub: `Cap. ${cap + 1} · ${ch.titulo}`,
        color: won ? '#ffd23f' : '#ff6b6b',
        lines: won ? ch.vitoria(ctx) : ch.derrota(ctx),
        buttons: won
          ? [
            ...(cap < CHAPTERS.length - 1 ? [{ label: `Próximo: ${CHAPTERS[cap + 1].titulo}`, action: () => goMenuPage('carreira'), primary: true }] : []),
            { label: 'Carreira', action: () => goMenuPage('carreira'), primary: cap === CHAPTERS.length - 1 },
          ]
          : [{ label: 'Tentar de novo', action: () => playChapter(cap), primary: true }, { label: 'Carreira', action: () => goMenuPage('carreira') }],
      })
    },
  })
}

/* ------------------------------------------------------------------ CAMPEONATOS */

export interface Cup { id: string; nome: string; desc: string; arenas: [string, string, string]; diffs: [Difficulty, Difficulty, Difficulty]; pontos: [number, number, number]; cor: string }
export const CUPS: Cup[] = [
  { id: 'verao', nome: 'Copa Verão', desc: 'Três praias, sol forte e partidas curtas.', arenas: ['dunas', 'copacabana', 'ipanema'], diffs: ['easy', 'normal', 'normal'], pontos: [6, 8, 10], cor: '#ffb347' },
  { id: 'nacional', nome: 'Circuito Nacional', desc: 'Ginásios cobertos e jogos até 12. Para quem quer título.', arenas: ['mineirinho', 'planalto', 'circuito'], diffs: ['normal', 'hard', 'hard'], pontos: [10, 12, 12], cor: '#2f7bff' },
  { id: 'noturno', nome: 'Torneio Noturno', desc: 'Jogos sob os refletores, do pôr do sol à noite.', arenas: ['ipanema', 'jeri', 'jeri'], diffs: ['normal', 'normal', 'hard'], pontos: [8, 10, 12], cor: '#7b6cff' },
  { id: 'capitais', nome: 'Taça das Capitais', desc: 'Florianópolis, Rio e São Paulo. Dificuldade máxima.', arenas: ['farol', 'copacabana', 'circuito'], diffs: ['hard', 'hard', 'hard'], pontos: [10, 12, 12], cor: '#ff6f61' },
]
export const ROUNDS = ['Quartas de final', 'Semifinal', 'Final']

export interface CupRun { cup: string; round: number; eu: string; par: string }
let cupRun: CupRun | null = null
export const currentCup = () => cupRun

export function startCup(cupId: string, eu: string, par: string) {
  cupRun = { cup: cupId, round: 0, eu, par }
  playCupRound()
}

export function playCupRound() {
  const run = cupRun
  if (!run) return
  const cup = CUPS.find((c) => c.id === run.cup)!
  const r = run.round
  const [r1, r2] = others([run.eu, run.par], r * 5 + cup.id.length)
  useHud.getState().set({ chars: [run.eu, r1, run.par, r2], arena: cup.arenas[r] })
  setPost(null)
  startMatch({
    kind: 'campeonato', mode: 'fute-cpu', diff: cup.diffs[r], winScore: cup.pontos[r], narrate: true,
    title: `${cup.nome} · ${ROUNDS[r]}`,
    onEnd: (winner) => {
      const won = winner === 0
      const champ = won && r === 2
      if (champ) bumpStats((s) => { s.titulos++ })
      const eu = charById(run.eu).nome, par = charById(run.par).nome
      setPost({
        title: champ ? 'CAMPEÕES!' : won ? 'CLASSIFICADOS!' : 'ELIMINADOS',
        sub: `${cup.nome} · ${ROUNDS[r]}`,
        color: won ? cup.cor : '#ff6b6b',
        lines: champ
          ? [{ who: 'narrador', text: `${eu} e ${par} levantam a taça da ${cup.nome}!` }]
          : won
            ? [{ who: 'narrador', text: `Vitória! ${eu} e ${par} avançam para a ${ROUNDS[r + 1].toLowerCase()}.` }]
            : [{ who: 'narrador', text: `Fim da linha na ${ROUNDS[r].toLowerCase()}. Fica para a próxima!` }],
        buttons: champ || !won
          ? [{ label: 'Campeonatos', action: () => { cupRun = null; goMenuPage('campeonato') }, primary: true },
            ...(!won ? [{ label: 'Jogar a fase de novo', action: () => playCupRound() }] : [])]
          : [{ label: `Jogar a ${ROUNDS[r + 1]}`, action: () => { run.round++; playCupRound() }, primary: true },
            { label: 'Abandonar', action: () => { cupRun = null; goMenuPage('campeonato') } }],
      })
    },
  })
}

/* ------------------------------------------------------------------ REI DA PRAIA */

/**
 * Rei da Praia: você e mais 3 jogadores. São 3 jogos até 7 e a cada jogo você faz
 * dupla com um deles. Cada um soma os pontos da sua dupla; quem somar mais é o Rei.
 */
export interface KingRun { players: string[]; game: number; pts: Record<string, number>; arena: string }
let kingRun: KingRun | null = null
export const currentKing = () => kingRun
export const KING_GAMES = 3
export const KING_POINTS = 7

export function startKing(eu: string, arena: string) {
  const rest = others([eu], Date.now() % 97).slice(0, 3)
  kingRun = { players: [eu, ...rest], game: 0, pts: Object.fromEntries([eu, ...rest].map((id) => [id, 0])), arena }
  playKingGame()
}

export function playKingGame() {
  const k = kingRun
  if (!k) return
  const [eu, a, b, c] = k.players
  // jogo 1: eu+a × b+c · jogo 2: eu+b × a+c · jogo 3: eu+c × a+b
  const par = [a, b, c][k.game]
  const opp = [a, b, c].filter((x) => x !== par)
  useHud.getState().set({ chars: [eu, opp[0], par, opp[1]], arena: k.arena })
  setPost(null)
  startMatch({
    kind: 'rei', mode: 'fute-cpu', diff: 'normal', winScore: KING_POINTS, narrate: true,
    title: `Rei da Praia · Jogo ${k.game + 1}/${KING_GAMES}`,
    onEnd: (_w, score) => {
      k.pts[eu] += score[0]; k.pts[par] += score[0]
      k.pts[opp[0]] += score[1]; k.pts[opp[1]] += score[1]
      const last = k.game === KING_GAMES - 1
      const rank = [...k.players].sort((x, y) => k.pts[y] - k.pts[x])
      const table = rank.map((id, i) => `${i + 1}º ${charById(id).nome}: ${k.pts[id]}`).join(' · ')
      const king = rank[0]
      if (last && king === eu) bumpStats((s) => { s.reiDaPraia++ })
      setPost({
        title: last ? (king === eu ? 'VOCÊ É O REI DA PRAIA!' : `${charById(king).nome.toUpperCase()} É O REI DA PRAIA`) : `FIM DO JOGO ${k.game + 1}`,
        sub: table,
        color: last && king === eu ? '#ffd23f' : '#9fd3ff',
        lines: [{ who: 'narrador', text: last ? `Acabou o Rei da Praia! ${charById(king).nome} soma ${k.pts[king]} pontos e leva a coroa.` : `Placar parcial: ${table}. Troca de duplas!` }],
        buttons: last
          ? [{ label: 'Rei da Praia', action: () => { kingRun = null; goMenuPage('rei') }, primary: true }]
          : [{ label: `Jogo ${k.game + 2}`, action: () => { k.game++; playKingGame() }, primary: true },
            { label: 'Abandonar', action: () => { kingRun = null; goMenuPage('rei') } }],
      })
    },
  })
}

/* ------------------------------------------------------------------ TREINO */

/** treino livre: você + parceiro contra a CPU fácil, sem placar final */
export function startTraining(arena?: string) {
  if (arena) useHud.getState().set({ arena })
  setPost(null)
  startMatch({ kind: 'treino', mode: 'fute-cpu', diff: 'easy', winScore: 0, narrate: false, title: 'Treino livre · sem fim' })
}

/* ------------------------------------------------------------------ MINIGAMES */

export interface MiniDef { id: string; nome: string; desc: string; como: string; cor: string; icon: IconName }
export const MINIGAMES: MiniDef[] = [
  { id: 'saque', nome: 'Saque no Alvo', icon: 'alvo', cor: '#ff6f61', desc: '10 saques. Acerte os alvos do outro lado da rede.', como: 'F começa a força, F de novo chuta. Centro = 3 pts · anel = 2 · dentro = 1.' },
  { id: 'altinha-roda', nome: 'Altinha', icon: 'bola', cor: '#3bd46b', desc: 'Roda de 4 na beira do mar. 2 minutos de apresentação: não deixe cair e capriche nas manobras.', como: 'K toca · J levanta para um companheiro atacar · I faz manobra (o direcional escolhe). Solte o botão pertinho do toque.' },
  { id: 'ataque', nome: 'Ataque no Alvo', icon: 'ataque', cor: '#ffd23f', desc: 'O parceiro levanta, você ataca. 10 bolas nos alvos.', como: 'K = ataque forte · J = colocado · I = largada. Centro = 3 · anel = 2 · dentro = 1 · ataque forte +1.' },
]

/** alvo desenhado na areia (lido pelo componente MiniTarget) */
export const miniTarget = { on: false, x: 4, z: 0, r1: 1.0, r2: 2.0, hitT: -9, hitPts: 0 }

const rnd = (a: number, b: number) => a + Math.random() * (b - a)
function newTarget() {
  miniTarget.x = rnd(2.2, 6.6)
  miniTarget.z = rnd(-3.2, 3.2)
}

/** pontos pelo lugar onde a bola caiu em relação ao alvo */
function targetScore(g: Game) {
  const b = g.ball
  if (b.x <= 0.1 || !inCourt(b.x, b.z)) return 0
  const d = Math.hypot(b.x - miniTarget.x, b.z - miniTarget.z)
  return d <= miniTarget.r1 ? 3 : d <= miniTarget.r2 ? 2 : 1
}

function miniHud(title: string, score: number, left: string, info: string, best: number) {
  useHud.getState().set({ mini: { title, score, left, info, best } })
}

function finishMini(id: string, nome: string, score: number, unit: string) {
  const record = miniRecord(id, score)
  const best = miniBest(id)
  say(record ? `Novo recorde! ${score} ${unit}!` : `Fim! Você fez ${score} ${unit}.`, 3)
  setPost({
    title: record ? 'NOVO RECORDE!' : 'FIM DO MINIGAME',
    sub: `${nome} · ${score} ${unit} · recorde ${best}`,
    color: record ? '#ffd23f' : '#9fd3ff',
    lines: [],
    buttons: [
      { label: 'Jogar de novo', action: () => startMinigame(id), primary: true },
      { label: 'Minigames', action: () => goMenuPage('mini') },
    ],
  })
}

export function startMinigame(id: string) {
  const def = MINIGAMES.find((m) => m.id === id)!
  setPost(null)
  setRestartHook(() => startMinigame(id))
  miniTarget.on = id !== 'altinha-roda'
  miniTarget.hitT = -9
  newTarget()
  const base: Omit<MatchConfig, 'hooks'> = {
    kind: 'mini', mode: 'fute-mini', diff: 'normal', control: [0, -1, -1, -1], out: [1, 3], winScore: 0, narrate: false,
    title: `Minigame · ${def.nome}`,
  }
  const best = miniBest(id)

  if (id === 'saque') {
    const TOTAL = 10
    let shots = 0, score = 0
    const cfg: MatchConfig = {
      ...base,
      hooks: {
        land: (g) => {
          if (g.phase !== 'play') return true
          const pts = g.rallyHits === 1 ? targetScore(g) : 0
          shots++; score += pts
          miniTarget.hitT = performance.now(); miniTarget.hitPts = pts
          banner(pts ? `+${pts}` : 'ERROU', pts === 3 ? '#ffd23f' : pts ? '#7fe3ff' : '#ff6b6b', pts === 3 ? 'NA MOSCA!' : pts === 2 ? 'Perto!' : pts ? 'Dentro' : g.ball.x <= 0 ? 'Na rede' : 'Fora')
          miniHud(def.nome, score, `Saque ${Math.min(shots + 1, TOTAL)}/${TOTAL}`, def.como, best)
          g.server = 0; g.nextSlot[0] = 0
          const over = shots >= TOTAL
          endRally(g, 1.4, over)
          if (over) finishMini(id, def.nome, score, 'pontos')
          else setTimeout(newTarget, 900)
          return true
        },
      },
    }
    startMatch(cfg)
    miniHud(def.nome, 0, `Saque 1/${TOTAL}`, def.como, best)
    return
  }

  if (id === 'altinha-roda') { startAltinhaMode(def, best); return }

  // ataque no alvo
  const TOTAL = 10
  let balls = 0, score = 0
  const cfg: MatchConfig = {
    ...base,
    hooks: {
      start: (g) => {
        const me = g.players[0], mate = g.players[2]
        me.x = -4.4; me.z = 0.9; mate.x = -1.4; mate.z = -0.8
        for (const p of [me, mate]) { p.face = 1; p.vx = p.vz = 0 }
        // a bola cai no parceiro (2º toque): ele levanta e você ataca no 3º
        dropBall(g, mate.x - 0.4, mate.z, 0, 1, me.id, 5.2)
        return true
      },
      land: (g) => {
        if (g.phase !== 'play') return true
        let pts = targetScore(g)
        const atk = g.lastAttack === 'shark' || g.lastAttack === 'cabeca'
        if (pts && atk && g.lastPlayer === 0) pts++
        if (g.lastPlayer !== 0) pts = 0 // tem que ser o seu ataque
        balls++; score += pts
        miniTarget.hitT = performance.now(); miniTarget.hitPts = pts
        banner(pts ? `+${pts}` : 'ERROU', pts >= 3 ? '#ffd23f' : pts ? '#7fe3ff' : '#ff6b6b',
          pts ? `${g.lastAttack === 'shark' ? 'Shark Attack' : g.lastAttack === 'cabeca' ? 'Cabeçada' : 'Colocada'}${pts >= 3 ? ' na mosca!' : ''}` : 'Fora do alvo')
        miniHud(def.nome, score, `Bola ${Math.min(balls + 1, TOTAL)}/${TOTAL}`, def.como, best)
        const over = balls >= TOTAL
        endRally(g, 1.3, over)
        if (over) finishMini(id, def.nome, score, 'pontos')
        else setTimeout(newTarget, 800)
        return true
      },
    },
  }
  startMatch(cfg)
  miniHud(def.nome, 0, `Bola 1/${TOTAL}`, def.como, best)
}

/** nome amigável do jogador humano (para telas) */
export const meuNome = () => nomeJogador(0)
export { ARENAS, arenaById }
export const sessionMatch = () => session.match

/* ------------------------------------------------------------------ ALTINHA */

const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.ceil(t) % 60).padStart(2, '0')}`
/** manobras que contam na variedade da apresentação */
export const ALT_TRICKS = TRICK_LIST.filter((t) => t.pts >= 5)

/** apresentação de altinha: roda de 4, com tempo, nota por manobra e desconto por queda */
function startAltinhaMode(def: MiniDef, best: number) {
  // altinha é na areia da praia: num ginásio, vai para Ipanema (a arena escolhida volta depois)
  const h = useHud.getState()
  if (arenaById(h.arena).base === 'ginasio') { session.arenaBack = h.arena; h.set({ arena: 'ipanema' }) }
  const hud = (g: Game) => {
    const s = g.alt!
    miniHud(def.nome, s.score, `⏱ ${mmss(s.left)}`, `sequência ${s.streak} · quedas ${s.falls}`, best)
    useHud.getState().set({ altDone: Object.fromEntries(s.done) })
  }
  const g = startMatch({
    kind: 'mini', mode: 'altinha', diff: 'normal', control: [0, -1, -1, -1], winScore: 0, narrate: false, title: `Minigame · ${def.nome}`,
    hooks: {
      alt: (g, what) => {
        const s = g.alt!
        hud(g)
        const l = s.last
        if (what === 'toque' && l && l.player === 0) {
          const t = TRICKS[l.trick]
          if (t.pts >= 10 && l.pts > 0) {
            banner(`${t.nome.toUpperCase()}!`, l.novo ? '#ffd23f' : '#7fe3ff', `+${l.pts}${l.grade === 'perfect' ? ' · no tempo certo' : ''}${l.novo ? ' · primeira vez' : ''}`)
            crowdCheer(l.novo ? 0.8 : 0.4)
            if (l.novo) say([`${t.nome}! Que categoria!`, `Olha a manobra! ${t.nome}!`], 2)
          }
        }
        if (what === 'toque' && s.streak % 10 === 0) say([`${s.streak} toques!`, `Já são ${s.streak}!`], 1)
        if (what === 'queda') banner('CAIU!', '#ff6b6b', `−${ALT.fall} pontos · maior sequência: ${s.best}`)
        if (what === 'fim') finishAltinha(def, s)
      },
    },
  })
  hud(g)
}

function finishAltinha(def: MiniDef, s: AltState) {
  finishMini(def.id, def.nome, s.score, 'pontos')
  const faltam = ALT_TRICKS.filter((t) => !s.done.has(t.id))
  const dica = s.falls >= 4 ? 'Muita queda, e cada uma custa caro. Escolhe o toque cedo e solta o botão só quando a bola estiver chegando.'
    : faltam.length ? `Boa roda! Faltou variar: ${faltam.map((t) => t.nome).join(', ')}. Na primeira vez a manobra vale cheio.`
      : s.falls === 0 ? 'Apresentação completa e sem deixar cair. É altinha de campeonato!' : 'Fez todas as manobras! Agora é repetir sem deixar cair.'
  const post = useHud.getState().post
  if (post) setPost({ ...post, sub: `${s.score} pontos · maior sequência ${s.best} · quedas ${s.falls} · manobras ${s.done.size} de ${ALT_TRICKS.length} · recorde ${miniBest(def.id)}`, lines: [{ who: 'tecnica', text: dica }] })
}
