import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
// @ts-expect-error módulo JS do servidor de salas
import { attachRelay } from './server/relay.mjs'

/** salas do modo Online no próprio servidor do Vite (dev e preview), em /api/net (no Vercel é a função api/net.mjs) */
const onlineRelay = (): Plugin => ({
  name: 'futevolei-online',
  configureServer(server) { if (server.httpServer) attachRelay(server.httpServer) },
  configurePreviewServer(server) { if (server.httpServer) attachRelay(server.httpServer) },
})

export default defineConfig({
  plugins: [react(), onlineRelay()],
  base: './',
  build: { chunkSizeWarningLimit: 2000 },
})
