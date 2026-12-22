import { useEffect } from 'react'
import Scene from './components/Scene'
import HUD, { goMenu, restart } from './components/HUD'
import Menu from './components/Menu'
import { installInput } from './game/input'
import { setMuted, ensureAudio } from './game/audio'
import { startSession, session } from './game/session'
import { CAM_KEY, CAM_MODES, savePref, useHud } from './game/store'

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
      if (e.code === 'KeyC') {
        const camMode = CAM_MODES[(CAM_MODES.indexOf(h.camMode) + 1) % CAM_MODES.length]
        h.set({ camMode }); savePref(CAM_KEY, camMode)
        return
      }
      if (e.code === 'KeyG') {
        const graphics = h.graphics === 'alto' ? 'leve' : 'alto'
        h.set({ graphics })
        try { localStorage.setItem('futevolei-3d-graficos', graphics) } catch { /* ignore */ }
        return
      }
      // tela título e seleção de duplas tratam as próprias teclas (Menu.tsx)
      if (h.screen !== 'game') return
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
