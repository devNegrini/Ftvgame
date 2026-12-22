import { useEffect } from 'react'
import Scene from './components/Scene'
import HUD, { goMenu, restart } from './components/HUD'
import Menu, { launch } from './components/Menu'
import { installInput } from './game/input'
import { setMuted, ensureAudio } from './game/audio'
import { startSession, session } from './game/session'
import { useHud } from './game/store'

export default function App() {
  useEffect(() => {
    startSession('fute-cpu', 'hard', true)
    ;(window as unknown as { __session: typeof session }).__session = session
    const off = installInput()
    const onKey = (e: KeyboardEvent) => {
      const h = useHud.getState()
      ensureAudio()
      if (e.code === 'KeyM') { setMuted(!h.muted); h.set({ muted: !h.muted }); return }
      if (e.code === 'KeyH') { session.debug = !session.debug; return }
      if (h.screen === 'menu') {
        const map: Record<string, Parameters<typeof launch>[0]> = { Digit1: 'fute-cpu', Digit2: 'fute-2p', Digit3: 'altinha-cpu', Digit4: 'altinha-2p', Numpad1: 'fute-cpu', Numpad2: 'fute-2p', Numpad3: 'altinha-cpu', Numpad4: 'altinha-2p' }
        if (map[e.code]) launch(map[e.code])
        return
      }
      const g = session.g
      if (h.phase === 'over') {
        if (g.phaseT < 0.8) return
        if (e.code === 'Enter' || e.code === 'KeyR') restart()
        if (e.code === 'Escape' || e.code === 'KeyQ') goMenu()
        return
      }
      if (e.code === 'KeyP' || e.code === 'Escape') { if (!e.repeat) h.set({ paused: !h.paused }) }
      else if (h.paused && e.code === 'KeyR') restart()
      else if (h.paused && e.code === 'KeyQ') goMenu()
    }
    window.addEventListener('keydown', onKey)
    const onBlur = () => { const h = useHud.getState(); if (h.screen === 'game' && h.phase !== 'over') h.set({ paused: true }) }
    window.addEventListener('blur', onBlur)
    return () => { off(); window.removeEventListener('keydown', onKey); window.removeEventListener('blur', onBlur) }
  }, [])

  return (
    <div className="relative h-full w-full">
      <Scene />
      <HUD />
      <Menu />
    </div>
  )
}
