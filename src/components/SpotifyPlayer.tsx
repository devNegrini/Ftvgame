/**
 * Player do Spotify (embed oficial + iFrame API): a pessoa cola o link de uma playlist,
 * álbum, música ou podcast e ouve enquanto joga. O painel fica montado mesmo fechado
 * (a música não para) e, quando o Spotify está tocando, a trilha do jogo abaixa.
 * Sem login no Spotify o embed toca prévias de 30 s; logado no navegador, toca completo.
 */
import { useEffect, useRef, useState } from 'react'
import { useHud } from '../game/store'
import { SpotifyLogo } from './Icons'
import { isTouch } from '../game/touch'

const KEY = 'futevolei-3d-spotify'
/** playlist padrão: Top 50 Brasil */
const DEFAULT_URI = 'spotify:playlist:37i9dQZEVXbMXbN3EUUhlg'

const SUGESTOES: [string, string][] = [
  ['Top 50 Brasil', 'spotify:playlist:37i9dQZEVXbMXbN3EUUhlg'],
  ['Top 50 Global', 'spotify:playlist:37i9dQZEVXbMDoHDwVN2tF'],
  ["Today's Top Hits", 'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M'],
]

/** aceita link (open.spotify.com/...), URI (spotify:tipo:id) ou só o id de uma playlist */
export function toSpotifyUri(text: string): string | null {
  const t = text.trim()
  const m = t.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(playlist|album|track|artist|episode|show)\/([A-Za-z0-9]+)/)
  if (m) return `spotify:${m[1]}:${m[2]}`
  const u = t.match(/^spotify:(playlist|album|track|artist|episode|show):([A-Za-z0-9]+)$/)
  if (u) return t
  if (/^[A-Za-z0-9]{22}$/.test(t)) return `spotify:playlist:${t}`
  return null
}

interface Controller { loadUri: (u: string) => void; addListener: (ev: string, f: (e: { data: { isPaused: boolean } }) => void) => void; togglePlay: () => void }
interface IFrameAPI { createController: (el: HTMLElement, o: { uri: string; width: string | number; height: number }, cb: (c: Controller) => void) => void }
declare global { interface Window { onSpotifyIframeApiReady?: (api: IFrameAPI) => void; __spotifyApi?: IFrameAPI } }

function loadApi(): Promise<IFrameAPI> {
  if (window.__spotifyApi) return Promise.resolve(window.__spotifyApi)
  return new Promise((resolve) => {
    window.onSpotifyIframeApiReady = (api) => { window.__spotifyApi = api; resolve(api) }
    if (!document.getElementById('spotify-iframe-api')) {
      const s = document.createElement('script')
      s.id = 'spotify-iframe-api'
      s.src = 'https://open.spotify.com/embed/iframe-api/v1'
      s.async = true
      document.body.appendChild(s)
    }
  })
}

export default function SpotifyPlayer() {
  const open = useHud((h) => h.spotify)
  // na partida no celular o canto é do botão de pausa (o Spotify abre pela pausa)
  const hideBtn = useHud((h) => h.screen === 'game') && isTouch
  const playing = useHud((h) => h.spotifyPlaying)
  const [mounted, setMounted] = useState(false)
  const [uri, setUri] = useState(() => { try { return localStorage.getItem(KEY) || DEFAULT_URI } catch { return DEFAULT_URI } })
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const host = useRef<HTMLDivElement>(null)
  const ctrl = useRef<Controller | null>(null)
  const box = useRef<HTMLDivElement>(null)

  // só carrega o Spotify quando a pessoa abre o painel pela primeira vez
  useEffect(() => { if (open) setMounted(true) }, [open])
  useEffect(() => {
    if (!mounted || !host.current || ctrl.current) return
    let dead = false
    loadApi().then((api) => {
      if (dead || !host.current) return
      const el = document.createElement('div')
      host.current.appendChild(el)
      api.createController(el, { uri, width: '100%', height: 352 }, (c) => {
        ctrl.current = c
        c.addListener('playback_update', (e) => useHud.getState().set({ spotifyPlaying: !e.data.isPaused }))
      })
    })
    return () => { dead = true }
  }, [mounted]) // eslint-disable-line react-hooks/exhaustive-deps

  // fechado o painel fica no lugar, invisível e sem foco: guardado fora da tela, o player pegava o foco
  // ao trocar de música e o navegador rolava a página até ele (faixa azul do lado direito)
  useEffect(() => { box.current?.toggleAttribute('inert', !open) }, [open, mounted])

  const load = (u: string) => {
    setUri(u)
    try { localStorage.setItem(KEY, u) } catch { /* ignore */ }
    ctrl.current?.loadUri(u)
  }
  const submit = () => {
    const u = toSpotifyUri(text)
    if (!u) { setErr('Cole um link do Spotify (playlist, álbum, música…)'); return }
    setErr(''); setText(''); load(u)
  }

  return (
    <>
      {/* botão flutuante */}
      {!hideBtn && <button
        onClick={() => useHud.getState().set({ spotify: !open })}
        title="Spotify"
        className={`pointer-events-auto absolute right-3 top-3 z-50 flex h-11 items-center gap-2 rounded-full px-3 text-sm font-black text-white shadow-lg transition hover:scale-105 ${playing ? 'bg-[#1db954]' : 'bg-black/50 backdrop-blur'}`}
      >
        <SpotifyLogo /> {playing ? <span className="flex gap-0.5"><i className="eq" /><i className="eq" style={{ animationDelay: '.2s' }} /><i className="eq" style={{ animationDelay: '.4s' }} /></span> : <span className="hidden md:inline toque:hidden">Spotify</span>}
      </button>}
      {mounted && (
        <div ref={box} className={`${open ? 'pointer-events-auto' : ''} absolute right-3 top-16 z-50 max-h-[calc(100%-4.5rem)] w-[min(380px,92vw)] overflow-y-auto rounded-2xl border border-white/10 bg-[#0b0f14]/95 p-3 text-white shadow-2xl backdrop-blur transition-all duration-200 ${open ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-2 opacity-0'}`}>
          <div className="mb-2 flex items-center gap-2">
            <SpotifyLogo />
            <div className="text-sm font-black">Ouvir enquanto joga</div>
            <button onClick={() => useHud.getState().set({ spotify: false })} className="ml-auto rounded px-2 text-white/60 hover:bg-white/10 hover:text-white">✕</button>
          </div>
          <div ref={host} className="overflow-hidden rounded-xl" />
          <div className="mt-2 flex gap-1.5">
            <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submit() }}
              placeholder="Cole o link de uma playlist do Spotify"
              className="min-w-0 flex-1 rounded-md bg-white/10 px-2 py-1.5 text-xs text-white outline-none focus:ring-2 focus:ring-[#1db954]" />
            <button onClick={submit} className="rounded-md bg-[#1db954] px-3 text-xs font-black text-black">Tocar</button>
          </div>
          {err && <div className="mt-1 text-[11px] font-bold text-red-300">{err}</div>}
          <div className="mt-2 flex flex-wrap gap-1">
            {SUGESTOES.map(([n, u]) => (
              <button key={u} onClick={() => load(u)} className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${uri === u ? 'bg-[#1db954] text-black' : 'bg-white/10 hover:bg-white/20'}`}>{n}</button>
            ))}
          </div>
          <div className="mt-2 text-[10px] leading-snug text-white/45">
            Logado no Spotify neste navegador, as músicas tocam completas; sem login, só prévias. Depois de clicar no player, clique no jogo para voltar a usar o teclado.
          </div>
        </div>
      )}
    </>
  )
}
