import { Component, useEffect, type ReactNode } from 'react'
import Scene from './components/Scene'
import HUD, { goMenu, restart, togglePause } from './components/HUD'
import Menu from './components/Menu'
import SpotifyPlayer from './components/SpotifyPlayer'
import { installInput } from './game/input'
import { installGamepadMenu } from './game/gamepadMenu'
import { setMuted, ensureAudio, setSfxVolume, setAmbience } from './game/audio'
import { playVibe, setMusic } from './game/music'
import { setNarrator } from './game/narrator'
import { arenaById } from './game/arenas'
import { startSession, session } from './game/session'
import { preloadCast } from './components/Lineup'
import { CAM_KEY, CAM_MODES, savePref, useHud } from './game/store'

/** trilha: bossa no menu (alta); na partida, o clima da arena (baixa, por baixo da torcida) */
function syncMusic() {
  const h = useHud.getState()
  const inMatch = h.screen === 'game'
  if (inMatch) playVibe(arenaById(h.arena).vibe)
  else playVibe('bossa')
  setMusic({ enabled: h.music, volume: h.musicVol, level: h.spotifyPlaying ? 0 : inMatch ? 0.42 : 1 })
  setAmbience(inMatch ? 1 : 0.5)
}

export default function App() {
  useEffect(() => {
    startSession('fute-cpu', 'hard', true)
    ;(window as unknown as { __session: typeof session }).__session = session
    const h0 = useHud.getState()
    setSfxVolume(h0.sfxVol)
    setNarrator(h0.narrator)
    // o elenco baixa com o menu parado: a seleção de duplas abre com todos prontos
    const preload = setTimeout(preloadCast, 1200)
    const off = installInput()
    const offPad = installGamepadMenu()
    // o navegador só libera áudio depois de um gesto: começa a trilha no primeiro clique/tecla
    const unlock = () => { ensureAudio(); syncMusic() }
    window.addEventListener('pointerdown', unlock, { once: true })
    window.addEventListener('keydown', unlock, { once: true })
    const unsub = useHud.subscribe((s, p) => {
      if (s.screen !== p.screen || s.arena !== p.arena || s.music !== p.music || s.musicVol !== p.musicVol || s.spotifyPlaying !== p.spotifyPlaying) syncMusic()
    })
    const onKey = (e: KeyboardEvent) => {
      const h = useHud.getState()
      ensureAudio()
      if (e.code === 'KeyM') { setMuted(!h.muted); h.set({ muted: !h.muted }); return }
      if (e.code === 'F9' && h.screen === 'game') { e.preventDefault(); session.debug = !session.debug; return }
      if (e.code === 'KeyC' && h.screen === 'game') {
        const camMode = CAM_MODES[(CAM_MODES.indexOf(h.camMode) + 1) % CAM_MODES.length]
        h.set({ camMode }); savePref(CAM_KEY, camMode)
        return
      }
      if (e.code === 'KeyG' && h.screen === 'game') {
        const graphics = h.graphics === 'alto' ? 'leve' : 'alto'
        h.set({ graphics })
        try { localStorage.setItem('futevolei-3d-graficos', graphics) } catch { /* ignore */ }
        return
      }
      // tela título e seleção de duplas tratam as próprias teclas (Menu.tsx)
      if (h.screen !== 'game') return
      const g = session.g
      if (h.phase === 'over') {
        if (h.post) return // a tela do modo trata as teclas
        if (g.phaseT < 0.8 && !session.remote) return
        if ((e.code === 'Enter' || e.code === 'KeyR') && h.net !== 'client') restart()
        if (e.code === 'Escape' || e.code === 'KeyQ') goMenu()
        return
      }
      if (e.code === 'KeyP' || e.code === 'Escape') { if (!e.repeat) togglePause() }
      else if (h.paused && e.code === 'KeyR' && h.net !== 'client') restart()
      else if (h.paused && e.code === 'KeyQ') goMenu()
    }
    window.addEventListener('keydown', onKey)
    // perder o foco pausa (menos no online, onde a partida é de todos)
    const onBlur = () => {
      const h = useHud.getState()
      if (h.screen === 'game' && h.phase !== 'over' && h.net === 'off' && !h.paused) h.set({ paused: true })
    }
    window.addEventListener('blur', onBlur)
    return () => {
      off(); offPad(); unsub(); clearTimeout(preload)
      window.removeEventListener('keydown', onKey); window.removeEventListener('blur', onBlur)
      window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock)
    }
  }, [])

  return (
    <div className="relative h-full w-full overflow-clip">
      <Scene />
      <UiBoundary name="placar"><HUD /></UiBoundary>
      <UiBoundary name="menu"><Menu /></UiBoundary>
      <UiBoundary name="Spotify"><SpotifyPlayer /></UiBoundary>
    </div>
  )
}

/**
 * Se um painel da interface quebrar (erro de React), só ele some e aparece um aviso com
 * "Recarregar" — a cena e o resto do jogo continuam de pé (antes a página inteira ficava azul).
 */
class UiBoundary extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: unknown) { console.error(`[interface] o painel "${this.props.name}" quebrou:`, e) }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="pointer-events-auto absolute left-1/2 top-4 z-50 -translate-x-1/2 rounded-xl bg-black/80 px-4 py-2 text-sm font-bold text-white shadow-xl">
        O painel "{this.props.name}" teve um erro.{' '}
        <button className="ml-2 rounded bg-yellow-300 px-2 py-0.5 text-slate-900" onClick={() => this.setState({ failed: false })}>Tentar de novo</button>
        <button className="ml-2 rounded bg-white/20 px-2 py-0.5" onClick={() => location.reload()}>Recarregar</button>
      </div>
    )
  }
}
