/**
 * Servidor de salas do modo Online (WebSocket em /api/net; /net continua aceito).
 * Só repassa mensagens: quem cria a sala (host) roda o jogo; os outros aparelhos
 * mandam os comandos dos seus jogadores e recebem o estado da partida.
 *
 *  cliente → servidor: {t:'host', name} · {t:'join', code, name, locals} · {t:'bye'} (saiu de propósito)
 *  host → servidor:    {t:'to', id, msg} (id = 'all' para todos) · binário = estado para todos
 *  convidado → servidor: qualquer outra mensagem vai para o host como {t:'from', id, msg}
 *
 * Quem cai volta para o mesmo lugar: {t:'resume', code, id, key}. A conexão nova pode abrir antes de a
 * velha fechar (no Vercel cada conexão dura no máximo 5 min, e o cliente troca antes disso).
 *
 * No Vercel há várias instâncias deste servidor, sem memória em comum, e cada conexão cai numa delas. Por
 * isso o host mantém a mesma sala aberta em todas as que encontrar ('resume' do host cria a sala se ela não
 * existir aqui) e avisa a cada uma quem são os convidados ({t:'sync'}): qualquer um acha a sala onde cair.
 */
import { WebSocketServer } from 'ws'

const MAX_GUESTS = 3
const MAX_ROOMS = 500
const GRACE = 15000 // ms que o lugar de quem caiu fica guardado
const QUEUE = 200 // mensagens de texto guardadas para quem está voltando

const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const rand = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => A[x % A.length]).join('')
const raw = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)) }

/**
 * @param {{ life?: number, multi?: boolean }} [cfg] life: duração máxima de cada conexão (s; 0 = sem limite) ·
 *   multi: pode haver outras instâncias (o cliente tenta de novo quando a sala não está nesta)
 */
export function createRelay({ life = 0, multi = false } = {}) {
  /** code -> { code, host: Member, guests: Map<id, Member> } · Member = { id, key, ws, queue, timer } */
  const rooms = new Map()
  const inst = rand(6)
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 64 * 1024 })
  const info = { life, inst }

  const send = (m, o) => {
    if (!m) return
    if (m.ws && m.ws.readyState === 1) raw(m.ws, o)
    else { m.queue.push(o); if (m.queue.length > QUEUE) m.queue.shift() }
  }
  const member = (id, key, ws) => ({ id, key, ws, queue: [], timer: null })
  const bind = (ws, room, m) => { ws.room = room; ws.member = m }
  /** tira da sala; left = saiu de propósito (sem isso, no Vercel, o host pode estar voltando por outra instância) */
  const drop = (room, m, left = false) => {
    clearTimeout(m.timer)
    if (rooms.get(room.code) !== room) return
    if (m === room.host) {
      for (const g of room.guests.values()) { clearTimeout(g.timer); if (left || !multi) raw(g.ws, { t: 'closed' }); g.ws?.close() }
      rooms.delete(room.code)
    } else if (room.guests.get(m.id) === m) {
      room.guests.delete(m.id)
      send(room.host, { t: 'leave', id: m.id })
    }
  }

  /** convidados que o host conhece (podem estar ligados em outra instância) */
  function sync(room, list) {
    const seen = new Set()
    for (const g of (Array.isArray(list) ? list : []).slice(0, MAX_GUESTS)) {
      const id = g.id | 0
      seen.add(id)
      if (id > 0 && !room.guests.has(id)) room.guests.set(id, member(id, String(g.key), null))
    }
    for (const g of [...room.guests.values()]) if (!seen.has(g.id) && !g.ws && !g.timer) room.guests.delete(g.id)
  }

  function resume(ws, m) {
    const code = String(m.code || '')
    let room = rooms.get(code)
    if (!room && m.id === 0 && m.guests && /^[A-Z0-9]{4}$/.test(code) && rooms.size < MAX_ROOMS) {
      room = { code, host: member(0, String(m.key), null), guests: new Map() }
      rooms.set(code, room)
    }
    if (!room) return raw(ws, { t: 'noroom', multi, inst })
    const me = m.id === 0 ? room.host : room.guests.get(m.id)
    if (!me || me.key !== String(m.key)) return raw(ws, { t: 'noroom', multi: multi && m.id !== 0, inst })
    // convidado procurando o host que saiu desta instância: aqui só ficou a sala vazia
    if (multi && me !== room.host && !room.host.ws) return raw(ws, { t: 'noroom', multi, inst })
    clearTimeout(me.timer)
    me.timer = null
    me.ws = ws
    bind(ws, room, me)
    if (me === room.host) sync(room, m.guests)
    raw(ws, { t: 'resumed', ...info })
    for (const o of me.queue.splice(0)) raw(ws, o)
    if (me !== room.host) send(room.host, { t: 'here', id: me.id })
  }

  wss.on('connection', (ws) => {
    ws.room = ws.member = null
    ws.on('error', () => ws.terminate())
    ws.on('message', (data, isBinary) => {
      const { room, member: me } = ws
      if (isBinary) {
        // estado do jogo: do host para todos os convidados
        if (room && me === room.host) for (const g of room.guests.values()) if (g.ws?.readyState === 1 && g.ws.bufferedAmount < 65536) g.ws.send(data, { binary: true })
        return
      }
      let m
      try { m = JSON.parse(data.toString()) } catch { return }
      if (!m || typeof m !== 'object') return
      if (!room) {
        if (m.t === 'resume') resume(ws, m)
        else if (m.t === 'host') {
          if (rooms.size >= MAX_ROOMS) return raw(ws, { t: 'error', msg: 'Servidor cheio, tente daqui a pouco' })
          let code
          do { code = rand(4) } while (rooms.has(code))
          const h = member(0, rand(16), ws)
          const r = { code, host: h, guests: new Map() }
          rooms.set(code, r)
          bind(ws, r, h)
          raw(ws, { t: 'hosted', code, id: 0, key: h.key, ...info })
        } else if (m.t === 'join') {
          const r = rooms.get(String(m.code || '').toUpperCase().trim())
          if (!r || (multi && !r.host.ws)) return raw(ws, { t: 'noroom', multi, inst })
          if (r.guests.size >= MAX_GUESTS) return raw(ws, { t: 'error', msg: 'Sala cheia (4 aparelhos)' })
          let id
          do { id = 1 + Math.floor(Math.random() * 1e6) } while (r.guests.has(id)) // único também entre instâncias
          const g = member(id, rand(16), ws)
          r.guests.set(g.id, g)
          bind(ws, r, g)
          raw(ws, { t: 'joined', code: r.code, id: g.id, key: g.key, ...info })
          send(r.host, { t: 'join', id: g.id, key: g.key, name: String(m.name || 'Convidado').slice(0, 16), locals: Math.max(1, Math.min(2, m.locals | 0 || 1)) })
        }
        return
      }
      if (m.t === 'bye') { drop(room, me, true); ws.close(); return }
      if (me === room.host) {
        if (m.t === 'to') {
          const o = { ...m.msg, q: m.q }
          if (m.id === 'all') for (const g of room.guests.values()) send(g, o)
          else send(room.guests.get(m.id), o)
        } else if (m.t === 'sync') sync(room, m.guests)
        else if (m.t === 'move') { for (const g of room.guests.values()) raw(g.ws, { t: 'moved' }) } // esta conexão do host vai acabar
        else if (m.t === 'kick') { const g = room.guests.get(m.id); if (g) { raw(g.ws, { t: 'error', msg: 'Sala cheia (4 aparelhos)' }); clearTimeout(g.timer); room.guests.delete(g.id); g.ws?.close() } }
      } else if (m.t !== 'in' || room.host.ws?.readyState === 1) send(room.host, { t: 'from', id: me.id, msg: m }) // comando velho não serve
    })
    ws.on('close', () => {
      const { room, member: me } = ws
      if (!me || me.ws !== ws) return // já voltou por outra conexão
      me.ws = null
      me.timer = setTimeout(() => drop(room, me), GRACE)
      // no Vercel o host pode reaparecer em outra instância: os convidados vão procurar por ele
      if (multi && me === room.host) setTimeout(() => { if (!me.ws) for (const g of room.guests.values()) raw(g.ws, { t: 'moved' }) }, 2500)
    })
  })
  return wss
}

/** pendura o relay num servidor HTTP (Vite, o servidor de produção ou a função do Vercel) */
export function attachRelay(httpServer, cfg) {
  const wss = createRelay(cfg)
  httpServer.on('upgrade', (req, socket, head) => {
    if (!/^\/(api\/)?net(\?|$)/.test(req.url || '')) return
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
  })
  return wss
}
