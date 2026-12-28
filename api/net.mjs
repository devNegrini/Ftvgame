/** Salas do modo Online no Vercel (WebSocket nativo das Functions). Mesma lógica do servidor local. */
import http from 'node:http'
import { attachRelay } from '../server/relay.mjs'

const server = http.createServer((_req, res) => {
  res.writeHead(426, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Salas do FTV GAME: use WebSocket')
})
// life = maxDuration de vercel.json: o cliente troca de conexão antes disso
attachRelay(server, { life: 300, multi: true })

export default server
