import { useEffect, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { Sky, Sea, Sand, Net, Props } from './World'
import { Character } from './Character'
import { Ball } from './Ball'
import { Puffs, WindParticles } from './Effects'
import { session } from '../game/session'
import { stepGame } from '../game/engine'
import { FIXED_DT } from '../game/constants'
import { clearEdges, readHuman } from '../game/input'
import { useHud } from '../game/store'

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const damp = (cur: number, target: number, lambda: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-lambda * dt))

/** Passo fixo de física (120 Hz) dirigido pelo useFrame. */
function GameLoop() {
  useFrame((_, delta) => {
    const g = session.g
    if (!g) return
    const hud = useHud.getState()
    if (hud.paused && !g.demo) { clearEdges(); return }
    const dt = Math.min(delta, 0.05)
    if (!g.demo) {
      const solo = g.mode === 'fute-cpu' || g.mode === 'altinha-cpu'
      if (!g.players[0].cpu) readHuman(g.players[0].input, 0, solo)
      if (!g.players[1].cpu) readHuman(g.players[1].input, 1, false)
    }
    clearEdges()
    if (g.hitStop > 0) { g.hitStop -= dt; return }
    g.acc += dt
    while (g.acc >= FIXED_DT) { stepGame(g, FIXED_DT); g.acc -= FIXED_DT }
  }, -2)
  return null
}

/** Câmera lateral em perspectiva com leve inclinação superior e zoom dinâmico. */
function CameraRig() {
  const { camera, size } = useThree()
  const ref = useRef({ s: { x: 3, y: 5.6, z: 18, lx: 0, ly: 2.2 } })
  useEffect(() => { camera.position.set(3, 5.6, 18) }, [camera])
  useFrame((state, dtRaw) => {
    const g = session.g
    if (!g) return
    const dt = Math.min(dtRaw, 0.05)
    const cam = camera as THREE.PerspectiveCamera
    const b = g.ball
    const s = ref.current.s
    const aspect = size.width / size.height
    const vfov = (cam.fov * Math.PI) / 180
    const fit = 10.9 / (Math.tan(vfov / 2) * aspect)
    const base = clamp(fit, 16, 45)
    const zoom = 1 + clamp((b.y - 3) * 0.008, -0.03, 0.07) - b.power * 0.07
    const t = state.clock.elapsedTime
    const fx = clamp(b.x * 0.4, -5, 5)
    const tx = fx * 0.85 + 3.2 + (g.demo ? Math.sin(t * 0.25) * 2.5 : 0)
    const ty = 5.4 + b.y * 0.1
    const tz = base * zoom
    s.x = damp(s.x, tx, 3, dt)
    s.y = damp(s.y, ty, 3, dt)
    s.z = damp(s.z, tz, 2.5, dt)
    s.lx = damp(s.lx, fx, 4, dt)
    s.ly = damp(s.ly, 2.1 + b.y * 0.12, 3, dt)
    const sh = g.shake * 0.22
    cam.position.set(s.x + (Math.random() - 0.5) * sh, s.y + (Math.random() - 0.5) * sh, s.z)
    cam.lookAt(s.lx, s.ly, 0)
  })
  return null
}

function Players() {
  return (
    <>
      <Character index={0} />
      <Character index={1} />
    </>
  )
}

export default function Scene() {
  return (
    <Canvas
      shadows="soft"
      flat
      dpr={[1, 2]}
      camera={{ fov: 38, near: 0.1, far: 1200, position: [3, 5.6, 18] }}
      gl={{ antialias: true }}
    >
      <fog attach="fog" args={['#cfeaff', 80, 330]} />
      <ambientLight intensity={0.55} />
      <hemisphereLight args={['#bfe3ff', '#e8c88c', 0.9]} />
      <directionalLight
        position={[-10, 18, 12]}
        intensity={2.6}
        color="#fff0d2"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-16}
        shadow-camera-right={16}
        shadow-camera-top={12}
        shadow-camera-bottom={-12}
        shadow-camera-near={1}
        shadow-camera-far={70}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
      <Sky />
      <Sea />
      <Sand />
      <Props />
      <Net />
      <Players />
      <Ball />
      <Puffs />
      <WindParticles />
      <GameLoop />
      <CameraRig />
    </Canvas>
  )
}
