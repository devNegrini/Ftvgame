/**
 * Botões do celular por intenção: ATACAR, DEFENDER e um terceiro que muda com a jogada. Cada um vira o
 * comando do motor (touch / place / ret) conforme o momento. Apertar cedo vale: enquanto o dedo está no
 * botão (ou por um instante depois do toque), a intenção espera a bola certa e sai sozinha.
 */
import { blockNow } from './ai'
import { blockSpot, incomingAttack } from './engine'
import { BLOCK } from './constants'
import { canTouch, partnerOf, predict } from './geom'
import { releaseTouch, touchButton, type TouchBtn } from './input'
import { padOnline } from './net'
import { session } from './session'
import type { Game, Player } from './types'

export type PadAction = 'atk' | 'def' | 'esp'
export type PadCtx = 'saque' | 'recepcao' | 'levantar' | 'segunda' | 'ataque' | 'defesa' | 'bloqueio' | 'parceiro' | 'roda' | 'alta' | 'rodaLivre' | 'livre'

interface CtxInfo { map: Partial<Record<PadAction, TouchBtn>>; label: Record<PadAction, string>; hot: PadAction | null }
export const PAD_CTX: Record<PadCtx, CtxInfo> = {
  saque: { map: { atk: 'touch', def: 'ret', esp: 'place' }, label: { atk: 'SACAR', def: 'FRACO', esp: 'VIAGEM' }, hot: 'atk' },
  recepcao: { map: { atk: 'ret', def: 'touch', esp: 'place' }, label: { atk: 'MANDAR', def: 'RECEBER', esp: 'LEVANTAR' }, hot: 'def' },
  // 2º toque: levantar é um botão só dele; com a bola já na rede dá para atacar de segunda
  levantar: { map: { atk: 'ret', def: 'touch', esp: 'place' }, label: { atk: 'MANDAR', def: 'PASSAR', esp: 'LEVANTAR' }, hot: 'esp' },
  segunda: { map: { atk: 'touch', def: 'ret', esp: 'place' }, label: { atk: 'ATACAR', def: 'LARGADA', esp: 'LEVANTAR' }, hot: 'esp' },
  ataque: { map: { atk: 'touch', def: 'ret', esp: 'place' }, label: { atk: 'ATACAR', def: 'LARGADA', esp: 'CABEÇA' }, hot: 'atk' },
  defesa: { map: { atk: 'touch', def: 'touch', esp: 'touch' }, label: { atk: 'ATACAR', def: 'DEFENDER', esp: 'LEVANTAR' }, hot: 'def' },
  bloqueio: { map: { def: 'touch', esp: 'place' }, label: { atk: 'ATACAR', def: 'BLOQUEAR', esp: 'SALTAR' }, hot: 'def' },
  parceiro: { map: { atk: 'touch', esp: 'ret' }, label: { atk: 'PEDIR', def: 'DEFENDER', esp: 'MANDAR' }, hot: null },
  roda: { map: { atk: 'ret', def: 'touch', esp: 'place' }, label: { atk: 'MANOBRA', def: 'TOCAR', esp: 'LEVANTAR' }, hot: 'def' },
  alta: { map: { atk: 'ret', def: 'touch', esp: 'place' }, label: { atk: 'MANOBRA', def: 'CABEÇA', esp: 'LEVANTAR' }, hot: 'atk' },
  rodaLivre: { map: {}, label: { atk: 'MANOBRA', def: 'TOCAR', esp: 'LEVANTAR' }, hot: null },
  livre: { map: {}, label: { atk: 'ATACAR', def: 'DEFENDER', esp: 'LEVANTAR' }, hot: null },
}
/** em que momentos um botão apertado antes da hora ainda serve */
const WAITS: Record<PadAction, PadCtx[]> = { atk: ['ataque', 'segunda', 'saque', 'roda', 'alta'], def: ['recepcao', 'levantar', 'defesa', 'bloqueio', 'roda', 'alta'], esp: ['recepcao', 'levantar', 'segunda', 'ataque', 'roda', 'alta'] }
const TAP = 0.45 // s que um toque rápido espera a bola
const HOLD = 1.6 // s segurando DEFENDER em que ele continua valendo para a próxima bola

/** jogador que este aparelho controla pelo toque */
export function touchPlayer(g: Game): Player | null {
  const pad = session.remote ? padOnline(0) : session.devices.findIndex((d) => d.includes('toque'))
  return pad === undefined || pad < 0 ? null : g.players.find((p) => p.pad === pad && !p.out) ?? null
}

export function padContext(g: Game, p: Player): PadCtx {
  if (g.alt) return g.phase === 'play' && g.alt.recv === p.id ? (g.alt.high ? 'alta' : 'roda') : 'rodaLivre'
  if (g.phase === 'ready') return g.serverId === p.id ? 'saque' : 'livre'
  if (g.phase !== 'play') return 'livre'
  const mine = g.recv[p.team] === p.id && canTouch(g, p)
  if (mine && incomingAttack(g, p.team)) return 'defesa'
  if (!mine && blockSpot(g, p)) return 'bloqueio'
  if (mine) {
    // mesma conta de assistHuman: bola levantada perto da rede, ou 3º toque
    const tc = g.lastTouch === p.team ? g.touches[p.team] : 0
    const high = predict(g.ball, g.gravity, 2.5)
    if (tc >= 2 || !partnerOf(g, p)) return 'ataque'
    return tc === 1 ? (high && Math.abs(high.x) < 2.8 ? 'segunda' : 'levantar') : 'recepcao'
  }
  const mate = partnerOf(g, p)
  return mate && g.recv[p.team] === mate.id && canTouch(g, mate) ? 'parceiro' : 'livre'
}

interface St { down: boolean; at: number; wait: boolean; sent: TouchBtn | null; ctx: PadCtx; serial: number; off: number }
const fresh = (): St => ({ down: false, at: -9, wait: false, sent: null, ctx: 'livre', serial: -1, off: 0 })
const st: Record<PadAction, St> = { atk: fresh(), def: fresh(), esp: fresh() }
const now = () => performance.now() / 1000

function fire(a: PadAction, b: TouchBtn, ctx: PadCtx, serial: number) {
  const s = st[a]
  if (s.sent) touchButton(s.sent, false)
  touchButton(b, true)
  s.sent = b; s.ctx = ctx; s.serial = serial; s.wait = false
  // defender e receber são toques (o tempo do soltar fica por conta do jogo); ataque e saque carregam força
  s.off = a === 'def' && (ctx === 'defesa' || ctx === 'recepcao' || ctx === 'levantar') ? now() + 0.12 : 0
  if (!s.down && !s.off) s.off = now() + 0.12
}
function lift(s: St) {
  if (s.sent) touchButton(s.sent, false)
  s.sent = null; s.off = 0
}

export function padDown(a: PadAction) {
  const s = st[a]
  s.down = true; s.at = now(); s.wait = true
  tickPad()
}
export function padUp(a: PadAction) {
  const s = st[a]
  s.down = false
  if (!s.off) lift(s)
}
export function resetPad() {
  for (const k of ['atk', 'def', 'esp'] as const) st[k] = fresh()
  releaseTouch()
}

/** chamado a cada quadro: resolve o momento, solta o que está esperando e devolve o contexto */
export function tickPad(): { ctx: PadCtx; ready: boolean; charge: number; short: boolean } {
  const g = session.g
  const p = g && !g.demo ? touchPlayer(g) : null
  if (!g || !p) return { ctx: 'livre', ready: false, charge: 0, short: false }
  const ctx = padContext(g, p)
  const t = now()
  for (const a of ['atk', 'def', 'esp'] as const) {
    const s = st[a]
    if (s.off && t > s.off) lift(s)
    // DEFENDER seguro continua valendo para a próxima bola
    if (a === 'def' && !g.alt && s.down && !s.wait && !s.sent && s.serial !== g.touchSerial && t - s.at < HOLD) s.wait = true
    if (s.wait) {
      const b = PAD_CTX[ctx].map[a]
      const first = t - s.at < 0.02
      if (b && (first || WAITS[a].includes(ctx))) {
        // a defesa só vale na janela do tempo certo (anel verde): espera por ela
        // e o saque só aceita o botão quando o sacador já está posicionado
        // (colado na rede não há corrida assistida: o toque sai na hora)
        const open = ctx === 'defesa' ? p.assist === 2 || Math.abs(p.x) < BLOCK.netDist : ctx === 'saque' ? g.serve.stage === 'aim' : true
        if (open) fire(a, b, ctx, g.touchSerial)
      } else if (!s.down && t - s.at > TAP) s.wait = false
      if (s.wait && !s.down && t - s.at > TAP) s.wait = false
    }
    // bloqueio: segurando, o salto sai junto com o golpe do rival (soltar antes salta na hora)
    if (s.sent && s.ctx === 'bloqueio' && s.down && !s.off && blockNow(g, p)) lift(s)
    if (s.sent && s.ctx === 'bloqueio' && ctx !== 'bloqueio') lift(s)
  }
  return { ctx, ready: ctx === 'defesa' && p.assist === 2, charge: p.charging || p.charge > 0 ? p.charge : 0, short: p.short }
}
