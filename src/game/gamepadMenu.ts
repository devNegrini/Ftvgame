/**
 * Controles nos menus: o direcional/analógico e os botões viram teclas (eventos sintéticos),
 * então todas as telas que já aceitam teclado aceitam controle.
 *   direcional = setas · A = Enter · B = Esc · Start = Esc (pausa na partida)
 */
import { GP, gpAxes, gpFresh, pollGamepads } from './input'
import { useHud } from './store'

const tap = (code: string) => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true }))
  window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true }))
}

export function installGamepadMenu() {
  const stick = [0, 0, 0, 0].map(() => ({ dir: '', t: 0 }))
  let raf = 0
  let last = performance.now()
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop)
    const dt = (now - last) / 1000
    last = now
    const pads = pollGamepads()
    const h = useHud.getState()
    // na partida (rolando) os botões são do jogo; só o Start pausa
    const inMatch = h.screen === 'game' && !h.paused && h.phase !== 'over' && !h.dialog
    for (let i = 0; i < 4; i++) {
      if (!pads[i].connected) continue
      // tela "aperte qualquer botão": qualquer botão do controle entra no menu
      if (h.screen === 'menu' && h.page === 'title') {
        if (pads[i].buttons.some((b, k) => b && !pads[i].prev[k])) { h.set({ page: 'home' }); break }
        continue
      }
      if (gpFresh(i, GP.START)) tap('Escape')
      if (inMatch) continue
      if (gpFresh(i, GP.A)) tap('Enter')
      if (gpFresh(i, GP.B) || gpFresh(i, GP.BACK)) tap('Escape')
      if (gpFresh(i, GP.UP)) tap('ArrowUp')
      if (gpFresh(i, GP.DOWN)) tap('ArrowDown')
      if (gpFresh(i, GP.LEFT)) tap('ArrowLeft')
      if (gpFresh(i, GP.RIGHT)) tap('ArrowRight')
      const [ax, ay] = gpAxes(i)
      const dir = Math.abs(ax) > 0.6 && Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 'ArrowRight' : 'ArrowLeft')
        : Math.abs(ay) > 0.6 ? (ay > 0 ? 'ArrowDown' : 'ArrowUp') : ''
      const s = stick[i]
      if (dir !== s.dir) { s.dir = dir; s.t = 0.4; if (dir) tap(dir) }
      else if (dir) { s.t -= dt; if (s.t <= 0) { s.t = 0.15; tap(dir) } }
    }
  }
  raf = requestAnimationFrame(loop)
  return () => cancelAnimationFrame(raf)
}
