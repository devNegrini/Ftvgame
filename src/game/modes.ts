/**
 * Modos de jogo além da exibição (a Carreira fica em carreira.ts): Campeonatos, Rei da Praia,
 * Treino e Minigames. Cada um monta a partida (personagens, arena, dificuldade,
 * pontos) e decide o que acontece no fim (próximo capítulo, próxima fase…).
 */
import { useHud } from './store'
import { session, startMatch, setRestartHook, banner, nomeJogador, type MatchConfig } from './session'
import { CHARACTERS, charById } from './characters'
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
  /** troféu conquistado: ano (carreira) ou id do torneio (campeonatos) */
  trofeu?: number | string
  lines: Line[]
  buttons: { label: string; action: () => void; primary?: boolean }[]
}

/** tela de fim de partida específica do modo (no lugar do placar final) */
export const setPost = (p: PostMatch | null) => useHud.getState().set({ post: p })

export const SPEAKERS: Record<string, { nome: string; cor: string; icon: IconName }> = {
  tecnica: { nome: 'Treinadora Rita', cor: '#ffd23f', icon: 'bone' },
  narrador: { nome: 'Narrador', cor: '#9fd3ff', icon: 'microfone' },
}
export const speakerName = (who: string) => SPEAKERS[who]?.nome ?? charById(who).nome

let menuHook: (() => void) | null = null
export const setModesMenuHook = (f: () => void) => { menuHook = f }
export const goMenuPage = (page: 'carreira' | 'campeonato' | 'rei' | 'mini') => {
  setPost(null)
  menuHook?.()
  useHud.getState().set({ page })
}

/** os outros do elenco (em ordem fixa a partir de uma semente) */
export function others(exclude: string[], seed: number) {
  const rest = CHARACTERS.map((c) => c.id).filter((id) => !exclude.includes(id))
  const out = [...rest]
  for (let i = out.length - 1; i > 0; i--) { const j = (seed * 7 + i * 3) % (i + 1); [out[i], out[j]] = [out[j], out[i]] }
  return out
}

/* ------------------------------------------------------------------ CAMPEONATOS */

/** `art` = artigo do nome (a Copa, o Circuito); o troféu é public/trofeus/<id>.webp */
export interface Cup { id: string; art: 'a' | 'o'; nome: string; desc: string; arenas: [string, string, string]; diffs: [Difficulty, Difficulty, Difficulty]; pontos: [number, number, number]; cor: string }
export const CUPS: Cup[] = [
  { id: 'verao', art: 'a', nome: 'Copa Verão', desc: 'Três praias, sol forte e partidas curtas.', arenas: ['dunas', 'copacabana', 'ipanema'], diffs: ['easy', 'normal', 'normal'], pontos: [6, 8, 10], cor: '#ffb347' },
  { id: 'nacional', art: 'o', nome: 'Circuito Nacional', desc: 'Ginásios cobertos e jogos até 12. Para quem quer título.', arenas: ['mineirinho', 'planalto', 'circuito'], diffs: ['normal', 'hard', 'hard'], pontos: [10, 12, 12], cor: '#2f7bff' },
  { id: 'noturno', art: 'o', nome: 'Torneio Noturno', desc: 'Jogos sob os refletores, do pôr do sol à noite.', arenas: ['ipanema', 'jeri', 'jeri'], diffs: ['normal', 'normal', 'hard'], pontos: [8, 10, 12], cor: '#7b6cff' },
  { id: 'capitais', art: 'a', nome: 'Taça das Capitais', desc: 'Florianópolis, Rio e São Paulo. Dificuldade máxima.', arenas: ['farol', 'copacabana', 'circuito'], diffs: ['hard', 'hard', 'hard'], pontos: [10, 12, 12], cor: '#ff6f61' },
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
      if (champ) bumpStats((s) => { s.titulos++; s.tacas = { ...s.tacas, [cup.id]: (s.tacas[cup.id] ?? 0) + 1 } })
      const eu = charById(run.eu).nome, par = charById(run.par).nome
      setPost({
        title: champ ? 'CAMPEÕES!' : won ? 'CLASSIFICADOS!' : 'ELIMINADOS',
        sub: champ ? cup.nome : `${cup.nome} · ${ROUNDS[r]}`,
        trofeu: champ ? cup.id : undefined,
        color: won ? cup.cor : '#ff6b6b',
        lines: champ
          ? [{ who: 'narrador', text: `${eu} e ${par} levantam a taça d${cup.art} ${cup.nome}!` }]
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
