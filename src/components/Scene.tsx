import { Component, useEffect, useRef, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { Sky, Sea, Sand, Net, Props } from './World'
import { Character } from './Character'
import { Ball } from './Ball'
import { HitRings, Puffs, SandMarks } from './Effects'
import { Bloom, BrightnessContrast, EffectComposer, HueSaturation, N8AO, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { session } from '../game/session'
import { isFute, stepGame } from '../game/engine'
import { COURT, FIXED_DT } from '../game/constants'
import { clearEdges, consumeEdge, readHuman } from '../game/input'
import { maybeStartReplay, recordFrame, replay, skipReplay, stepReplay } from '../game/replay'
import { useHud } from '../game/store'
import { Gym } from './Gym'
import { GymDressing } from './GymDressing'
import { LandingMarker } from './Marker'
import { ServeMound } from './Serve'
import { Lineup } from './Lineup'
import type { GameEvent } from '../game/types'
import { Ambience } from './Ambience'
import { setSandBump } from '../game/sandDetail'

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const damp = (cur: number, target: number, lambda: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-lambda * dt))

/** Passo fixo de física (120 Hz) dirigido pelo useFrame. */
function GameLoop() {
  useFrame((_, delta) => {
    const g = session.g
    if (!g) return
    const hud = useHud.getState()
    if (hud.paused && !g.demo) { clearEdges(); return }
    // seleção de duplas: a partida de fundo fica pausada
    if (hud.screen === 'select') { clearEdges(); return }
    let dt = Math.min(delta, 0.05)
    // replay em câmera lenta: motor pausado, quadros gravados tocando (Espaço/Enter/F pulam)
    if (replay.active) {
      if (consumeEdge('Space') || consumeEdge('Enter') || consumeEdge('KeyF')) skipReplay()
      else stepReplay(g, dt)
      clearEdges()
      if (!replay.active) hud.set({ replay: false })
      return
    }
    // câmera lenta (cortadas no modo TV)
    if (session.slowT > 0) { session.slowT -= dt; dt *= session.slowScale }
    if (!g.demo) {
      const solo = g.mode === 'fute-cpu'
      readHuman(g.pads[0], 0, solo, session.ctrl)
      if (!solo) readHuman(g.pads[1], 1, false, session.ctrl)
    }
    clearEdges()
    if (g.hitStop > 0) { g.hitStop -= dt; return }
    g.acc += dt
    while (g.acc >= FIXED_DT) { stepGame(g, FIXED_DT); g.acc -= FIXED_DT }
    recordFrame(g)
    if (maybeStartReplay(g)) hud.set({ replay: true })
  }, -2)
  return null
}

/** limites da câmera dentro do ginásio (ver Gym.tsx) */
const GYM_CAM = { x: 29, zMin: -21, zMax: 31, yMax: 13.5 }

type Shot = 'saque' | 'rally' | 'ponto' | 'fundo' | 'replay'

/**
 * Diretor de câmeras.
 *  - TV: corta para trás do sacador no saque, abre para a transmissão lateral no rali
 *    (enquadra os 4 jogadores + bola), dá "soco" de zoom e câmera lenta nas cortadas
 *    e orbita o ponto onde a bola caiu depois de cada ponto.
 *  - Lateral: só a transmissão lateral (sem cortes nem câmera lenta).
 *  - Fundo: atrás do seu time (só no modo contra a CPU).
 * O direcional é sempre relativo à câmera de controle (lateral ou fundo), nunca aos
 * cortes do modo TV, para o jogador não se perder quando a câmera troca.
 */
function CameraRig() {
  const { camera, size } = useThree()
  const st = useRef({
    pos: new THREE.Vector3(1, 5, 18), look: new THREE.Vector3(0, 1.5, 0),
    wantPos: new THREE.Vector3(), wantLook: new THREE.Vector3(),
    cx: 0, cy: 1.5, cz: 0, dist: 18, punch: 0, shot: 'rally' as Shot, cut: true, orbit0: 0,
  })
  useEffect(() => { camera.position.set(1, 5, 18) }, [camera])
  useEffect(() => {
    const on = (e: GameEvent) => {
      const s = st.current
      const g = session.g
      const tv = useHud.getState().camMode === 'tv'
      if (e.type === 'hit' && e.power) {
        s.punch = 1
        if (tv && g && !g.demo) { session.slowT = 0.4; session.slowScale = 0.3 }
      }
      if (e.type === 'point') s.punch = Math.max(s.punch, 0.35)
      if (e.type === 'ready') s.cut = true
    }
    session.listeners.add(on)
    return () => { session.listeners.delete(on) }
  }, [])
  useFrame((state, dtRaw) => {
    const g = session.g
    if (!g) return
    const hud = useHud.getState()
    if (hud.screen === 'select') return // a câmera é da escalação (Lineup)
    const dt = Math.min(dtRaw, 0.05)
    const cam = camera as THREE.PerspectiveCamera
    const s = st.current
    const b = g.ball
    const fute = isFute(g)
    const solo = !g.demo && g.mode === 'fute-cpu'
    const mode = hud.camMode === 'fundo' && !solo ? 'lateral' : g.demo ? 'tv' : hud.camMode

    // câmera de controle: base fixa para o direcional
    if (mode === 'fundo') session.ctrl = { rx: 0, rz: 1, fx: 1, fz: 0 }
    else session.ctrl = { rx: 1, rz: 0, fx: 0, fz: -1 }
    // mirando o saque no plano de TV (câmera atrás do sacador): esquerda/direita da tela
    // movem a mira; o sacador está parado, então trocar a base não desorienta
    const sv = g.players[g.serverId]
    if (mode === 'tv' && fute && g.phase === 'ready' && sv && !sv.cpu) {
      const d = sv.team === 0 ? 1 : -1
      session.ctrl = { rx: 0, rz: d, fx: d, fz: 0 }
    }

    // ---------------------------------------------- escolhe o plano
    let shot: Shot = 'rally'
    if (mode === 'fundo') shot = 'fundo'
    else if (mode === 'tv' && fute) {
      if (g.phase === 'ready' || (g.phase === 'play' && g.rallyHits === 0)) shot = 'saque'
      else if (g.phase === 'point' && g.phaseT > 0.35) shot = 'ponto'
    }
    // replay: câmera baixa atrás da linha de fundo do lado onde a bola caiu
    if (replay.active) shot = 'replay'
    if (shot === 'replay' && s.shot !== 'replay') s.cut = true
    if (shot === 'ponto' && s.shot !== 'ponto') {
      s.orbit0 = Math.atan2(s.pos.x - g.lastLand.x, s.pos.z - g.lastLand.z)
    }
    s.shot = shot

    // ---------------------------------------------- enquadramento lateral (transmissão)
    const aspect = size.width / size.height
    const vfov = (cam.fov * Math.PI) / 180
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect)
    const bx = clamp(b.x, -12, 12)
    let minX = bx - 0.4, maxX = bx + 0.4, sz = clamp(b.z, -6, 6)
    for (const p of g.players) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); sz += p.z }
    sz /= g.players.length + 1
    const halfW = clamp((maxX - minX) / 2 + 2.4, 5.6, 14)
    const top = Math.max(2.5, Math.min(b.y, 10) + 0.9)
    const halfH = top / 2 + 0.7
    let dist = clamp(Math.max(halfW / Math.tan(hfov / 2), halfH / Math.tan(vfov / 2)), 9, 42)
    s.punch = Math.max(0, s.punch - dt * 2.2)
    dist *= 1 - 0.1 * s.punch * s.punch
    s.cx = damp(s.cx, (minX + maxX) / 2, 2.2, dt)
    s.cy = damp(s.cy, top / 2, 1.8, dt)
    s.cz = damp(s.cz, clamp(sz, -2.5, 2.5) * 0.6, 1.5, dt)
    s.dist = damp(s.dist, dist, 1.6, dt)

    const t = state.clock.elapsedTime
    let lambda = 4
    if (shot === 'replay') {
      const side = g.lastLand.x >= 0 ? 1 : -1
      s.wantPos.set(side * (COURT.halfW + 5.5), 1.25, clamp(g.lastLand.z * 0.35, -2.5, 2.5))
      s.wantLook.set(clamp(b.x, -9, 9), Math.max(0.9, Math.min(b.y, 6) * 0.75), clamp(b.z, -5, 5) * 0.8)
      lambda = 7
    } else if (shot === 'saque') {
      // por trás do sacador, um pouco de lado, olhando a quadra adversária
      const sv = g.players[g.serverId] ?? g.players[0]
      const dir = sv.team === 0 ? 1 : -1
      const side = sv.z >= 0 ? 1 : -1
      s.wantPos.set(sv.x - dir * 6.5, 4.0, sv.z + side * 4.2)
      s.wantLook.set(dir * 1.5, 1.2, sv.z * 0.15)
      lambda = 3
    } else if (shot === 'ponto') {
      // órbita lenta em volta de onde a bola caiu
      const a = s.orbit0 + (g.phaseT - 0.35) * 0.45
      const L = g.lastLand
      s.wantPos.set(L.x + Math.sin(a) * 8, 3.4, L.z + Math.cos(a) * 8)
      s.wantLook.set(L.x, 0.9, L.z)
      lambda = 1.6
    } else if (shot === 'fundo') {
      // atrás do time da esquerda (J1), acompanhando a bola
      const bxx = clamp(b.x, -9, 9)
      s.wantPos.set(-COURT.halfW - 9.5 + Math.max(0, bxx) * 0.25, 6.6 + Math.min(b.y, 8) * 0.15, clamp(b.z, -5, 5) * 0.3)
      s.wantLook.set(bxx * 0.45 + 2.2, 1.6 + Math.min(b.y, 8) * 0.12, clamp(b.z, -5, 5) * 0.4)
      s.wantPos.x += s.punch * 1.2
      lambda = 3.2
    } else {
      const orbit = g.demo ? Math.sin(t * 0.18) * 0.35 : 0.12 // leve 3/4 para dar profundidade
      const el = 0.36 // ~21° de inclinação
      const lookY = Math.max(1.05, s.cy * 0.8)
      s.wantPos.set(
        s.cx + Math.sin(orbit) * s.dist,
        lookY + Math.sin(el) * s.dist,
        s.cz + Math.cos(orbit) * Math.cos(el) * s.dist,
      )
      s.wantLook.set(s.cx, lookY, s.cz)
      lambda = s.shot === 'rally' ? 6 : 4
    }

    if (hud.arena === 'ginasio') {
      s.wantPos.x = clamp(s.wantPos.x, -GYM_CAM.x, GYM_CAM.x)
      s.wantPos.z = clamp(s.wantPos.z, GYM_CAM.zMin, GYM_CAM.zMax)
      s.wantPos.y = Math.min(s.wantPos.y, GYM_CAM.yMax)
    }

    // corte seco no início de cada ponto (modo TV); nos demais, transição suave
    if (s.cut) {
      s.cut = false
      if (shot === 'saque' || shot === 'replay') { s.pos.copy(s.wantPos); s.look.copy(s.wantLook) }
    }
    const k = 1 - Math.exp(-lambda * dt)
    s.pos.lerp(s.wantPos, k)
    s.look.lerp(s.wantLook, k)

    const sh = g.shake * 0.2
    cam.position.set(
      s.pos.x + (Math.random() - 0.5) * sh,
      s.pos.y + (Math.random() - 0.5) * sh,
      s.pos.z,
    )
    cam.lookAt(s.look)
  })
  return null
}

function Players() {
  const mode = useHud((h) => h.mode)
  const n = mode.startsWith('fute') ? 4 : 2
  return (
    <>
      {Array.from({ length: n }, (_, i) => <Character key={`${mode}-${i}`} index={i} />)}
    </>
  )
}

/** Qualidade gráfica: no modo alto o tone mapping ACES fica no pós-processamento. */
function Graphics() {
  const graphics = useHud((h) => h.graphics)
  const { gl } = useThree()
  useEffect(() => {
    gl.toneMapping = graphics === 'alto' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping
    gl.toneMappingExposure = 1.05
    setSandBump(graphics === 'alto')
  }, [gl, graphics])
  if (graphics !== 'alto') return null
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <N8AO halfRes quality="performance" aoRadius={1.1} distanceFalloff={0.5} intensity={2.2} color={new THREE.Color('#3a2a18')} />
      <Bloom mipmapBlur intensity={0.3} luminanceThreshold={0.9} luminanceSmoothing={0.2} />
      <Vignette offset={0.3} darkness={0.45} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <HueSaturation saturation={0.12} />
      <BrightnessContrast contrast={0.07} />
      <SMAA />
    </EffectComposer>
  )
}

/** GPU integrada / software: fica no modo leve (sem preferência salva). Dedicada: sobe para alto. */
function detectTier(gl: THREE.WebGLRenderer) {
  try {
    if (localStorage.getItem('futevolei-3d-graficos')) return
    const ctx = gl.getContext()
    const ext = ctx.getExtension('WEBGL_debug_renderer_info')
    const name = ext ? String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''
    const weak = !name || /intel|mesa|llvmpipe|swiftshader|basic render|mali|adreno|powervr|apple gpu/i.test(name)
    useHud.getState().set({ graphics: weak ? 'leve' : 'alto' })
  } catch { /* ignore */ }
}

/** Se a GPU reiniciar (context lost), cai para o modo leve e recria a cena. */
function onCreated({ gl }: { gl: THREE.WebGLRenderer }) {
  detectTier(gl)
  const el = gl.domElement
  el.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    const h = useHud.getState()
    h.set({ gl: 'perdido', graphics: 'leve', paused: h.screen === 'game' ? true : h.paused })
    try { localStorage.setItem('futevolei-3d-graficos', 'leve') } catch { /* ignore */ }
  })
  el.addEventListener('webglcontextrestored', () => {
    const h = useHud.getState()
    h.set({ gl: 'ok', glEpoch: h.glEpoch + 1 })
  })
}

/** Falha ao criar o WebGL: mostra instruções em vez de tela vazia. */
class GLBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: unknown) {
    console.error('[WebGL] não foi possível iniciar a cena 3D:', e)
    useHud.getState().set({ gl: 'falhou' })
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/95 p-6 text-white">
        <div className="max-w-lg rounded-2xl bg-slate-800 p-6 text-center shadow-2xl ring-1 ring-white/10">
          <div className="arcade-text mb-2 text-2xl text-yellow-300">A placa de vídeo não respondeu</div>
          <p className="mb-3 text-sm text-white/85">O navegador não conseguiu iniciar o WebGL (gráficos 3D). Isso costuma acontecer depois que a GPU travou algumas vezes — o navegador desliga o 3D até ser reiniciado.</p>
          <ol className="mb-4 list-decimal space-y-1 pl-6 text-left text-sm text-white/85">
            <li><b>Feche o navegador por completo</b> (todas as janelas) e abra de novo.</li>
            <li>Confira se “Usar aceleração de gráficos quando disponível” está ativado nas configurações do sistema do navegador.</li>
            <li>O jogo vai abrir no modo de gráficos <b>Leve</b>.</li>
          </ol>
          <button
            className="rounded-full bg-yellow-300 px-6 py-2 font-black text-slate-900"
            onClick={() => {
              try { localStorage.setItem('futevolei-3d-graficos', 'leve') } catch { /* ignore */ }
              const h = useHud.getState()
              h.set({ gl: 'ok', graphics: 'leve', glEpoch: h.glEpoch + 1 })
              this.setState({ failed: false })
            }}
          >
            Tentar de novo
          </button>
        </div>
      </div>
    )
  }
}

/** Aviso enquanto a GPU reinicia. */
function GLLostNotice() {
  const gl = useHud((h) => h.gl)
  if (gl !== 'perdido') return null
  return (
    <div className="pointer-events-none absolute inset-x-0 top-24 z-40 flex justify-center">
      <div className="rounded-xl bg-black/70 px-4 py-2 text-sm font-bold text-white">A placa de vídeo reiniciou — voltando no modo de gráficos Leve…</div>
    </div>
  )
}

export default function Scene() {
  const epoch = useHud((h) => h.glEpoch)
  const graphics = useHud((h) => h.graphics)
  return (
    <GLBoundary key={epoch}>
      <GLLostNotice />
      <SceneCanvas dpr={graphics === 'alto' ? 1.25 : 1} />
    </GLBoundary>
  )
}

function SceneCanvas({ dpr }: { dpr: number }) {
  const arena = useHud((h) => h.arena)
  return (
    <Canvas
      shadows="soft"
      dpr={[1, dpr]}
      camera={{ fov: 38, near: 0.1, far: 1200, position: [3, 5.6, 18] }}
      gl={{ antialias: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false }}
      onCreated={onCreated}
    >
      {arena === 'ginasio' ? <><Gym /><GymDressing /></> : <Beach />}
      <Net />
      <Match />
      <SandMarks />
      <Puffs />
      <HitRings />
      <Graphics />
      <GameLoop />
      <CameraRig />
    </Canvas>
  )
}

/** partida (jogadores, bola, marcadores) ou, na seleção de duplas, a escalação em 3D */
function Match() {
  const select = useHud((h) => h.screen === 'select')
  if (select) return <Lineup />
  return (
    <>
      <Players />
      <Ball />
      <LandingMarker />
      <ServeMound />
    </>
  )
}

/** Cenário de praia (fim de tarde) */
function Beach() {
  return (
    <>
      <fog attach="fog" args={['#f1dcc4', 70, 360]} />
      <ambientLight intensity={0.3} color="#ffecd6" />
      <hemisphereLight args={['#b9d8ff', '#caa06c', 0.95]} />
      {/* luz principal (fim de tarde), com sombras longas */}
      <directionalLight
        position={[-13, 12, 13]}
        intensity={3.0}
        color="#ffe9cf"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-20}
        shadow-camera-right={20}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
        shadow-camera-near={1}
        shadow-camera-far={80}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
      {/* recorte dourado do sol atrás (o mesmo que brilha no mar): destaca as silhuetas */}
      <directionalLight position={[-18, 11, -40]} intensity={2.3} color="#ffbb6e" />
      <Sky />
      <Sea />
      <Sand />
      <Props />
      <Ambience />
    </>
  )
}
