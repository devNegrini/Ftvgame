/**
 * Servidor de produção: serve o jogo (dist/) e as salas do modo Online no mesmo endereço.
 *   npm run build && npm run servidor        (porta 8080; PORT=xxxx para trocar)
 * Os outros computadores abrem http://IP-DESTE-PC:8080 no navegador.
 */
import http from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, resolve } from 'node:path'
import { networkInterfaces } from 'node:os'
import { attachRelay } from './relay.mjs'

const ROOT = resolve(new URL('../dist', import.meta.url).pathname)
const PORT = +(process.env.PORT || 8080)
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary',
}

const server = http.createServer(async (req, res) => {
  try {
    const url = decodeURIComponent((req.url || '/').split('?')[0])
    let file = normalize(join(ROOT, url))
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return }
    if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, 'index.html')
    const data = await readFile(file)
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' })
    res.end(data)
  } catch {
    res.writeHead(404).end('não encontrado')
  }
})
attachRelay(server)
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Futevôlei 3D em http://localhost:${PORT}`)
  for (const list of Object.values(networkInterfaces())) for (const n of list || []) {
    if (n.family === 'IPv4' && !n.internal) console.log(`  na rede local: http://${n.address}:${PORT}`)
  }
})
