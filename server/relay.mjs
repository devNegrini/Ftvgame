/**
 * Servidor de salas do modo Online (WebSocket em /net).
 * Só repassa mensagens: quem cria a sala (host) roda o jogo; os outros PCs
 * mandam os comandos dos seus jogadores e recebem o estado da partida.
 *
 *  cliente → servidor: {t:'host', name} · {t:'join', code, name, locals}
 *  host → servidor:    {t:'to', id, msg} (id = 'all' para todos) · binário = estado para todos
 *  convidado → servidor: qualquer outra mensagem vai para o host como {t:'from', id, msg}
 */
import { WebSocketServer } from 'ws'

const rooms = new Map() // code -> { host, guests: Map<id, ws>, next }
const MAX_GUESTS = 3

const code4 = () => {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let c
  do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('') } while (rooms.has(c))
  return c
}
const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)) }

export function createRelay() {
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false })
  wss.on('connection', (ws) => {
    ws.room = null
    ws.on('message', (data, isBinary) => {
      const room = ws.room ? rooms.get(ws.room) : null
      if (isBinary) {
        // estado do jogo: do host para todos os convidados
        if (room && room.host === ws) for (const g of room.guests.values()) if (g.readyState === 1) g.send(data, { binary: true })
        return
      }
      let m
      try { m = JSON.parse(data.toString()) } catch { return }
      if (m.t === 'host' && !ws.room) {
        const code = code4()
        rooms.set(code, { host: ws, guests: new Map(), next: 1 })
        ws.room = code; ws.peer = 0
        send(ws, { t: 'hosted', code, id: 0 })
        return
      }
      if (m.t === 'join' && !ws.room) {
        const r = rooms.get(String(m.code || '').toUpperCase().trim())
        if (!r) return send(ws, { t: 'error', msg: 'Sala não encontrada' })
        if (r.guests.size >= MAX_GUESTS) return send(ws, { t: 'error', msg: 'Sala cheia (4 computadores)' })
        const id = r.next++
        r.guests.set(id, ws)
        ws.room = String(m.code).toUpperCase().trim(); ws.peer = id
        send(ws, { t: 'joined', code: ws.room, id })
        send(r.host, { t: 'join', id, name: String(m.name || 'Convidado').slice(0, 16), locals: Math.max(1, Math.min(2, m.locals | 0 || 1)) })
        return
      }
      if (!room) return
      if (room.host === ws) {
        if (m.t === 'to') {
          if (m.id === 'all') for (const g of room.guests.values()) send(g, m.msg)
          else { const g = room.guests.get(m.id); if (g) send(g, m.msg) }
        } else if (m.t === 'kick') {
          const g = room.guests.get(m.id); if (g) g.close()
        }
      } else send(room.host, { t: 'from', id: ws.peer, msg: m })
    })
    ws.on('close', () => {
      const room = ws.room ? rooms.get(ws.room) : null
      if (!room) return
      if (room.host === ws) {
        for (const g of room.guests.values()) { send(g, { t: 'closed' }); g.close() }
        rooms.delete(ws.room)
      } else {
        room.guests.delete(ws.peer)
        send(room.host, { t: 'leave', id: ws.peer })
      }
    })
  })
  return wss
}

/** pendura o relay num servidor HTTP (Vite ou o servidor de produção) no caminho /net */
export function attachRelay(httpServer) {
  const wss = createRelay()
  httpServer.on('upgrade', (req, socket, head) => {
    if (!req.url || !req.url.startsWith('/net')) return
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
  })
  return wss
}
