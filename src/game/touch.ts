/** aparelho de toque (celular/tablet): o apontador principal é o dedo. Notebook com tela de toque não conta. */
export const isTouch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

/**
 * Tela cheia deitada ao começar a partida. Precisa ser chamado dentro de um toque; onde o navegador
 * não deixa (Safari do iPhone), o jogo segue normal e o aviso "vire o celular" cuida da orientação.
 */
export async function enterLandscape() {
  if (!isTouch) return
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
    await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape')
  } catch { /* sem suporte */ }
}
