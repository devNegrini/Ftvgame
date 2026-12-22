import { Suspense, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { session } from '../game/session'
import type { GameEvent } from '../game/types'
import { BALL_R } from '../game/constants'
import { useGLTF } from '@react-three/drei'
import { BALL_URL } from '../game/characters'
import { ModelBoundary } from './PlayerModel'

/** bola do Blender (padrão estrela azul/amarelo com costuras em relevo) */
function BallModel() {
  const { scene } = useGLTF(BALL_URL)
  const src = useMemo(() => {
    let m: THREE.Mesh | null = null
    scene.traverse((o) => { if (!m && (o as THREE.Mesh).isMesh) m = o as THREE.Mesh })
    return m as THREE.Mesh | null
  }, [scene])
  if (!src) return null
  return <mesh geometry={src.geometry} material={src.material} castShadow />
}
useGLTF.preload(BALL_URL)

/** Textura procedural estilo Mikasa (azul e amarela) */
function makeBallTexture() {
  const W = 1024, H = 512
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const x = c.getContext('2d')!
  const img = x.createImageData(W, H)
  const blue = [28, 92, 216], yellow = [255, 207, 36]
  for (let py = 0; py < H; py++) {
    const v = py / H
    for (let px = 0; px < W; px++) {
      const u = px / W
      const a = u * 18 + Math.sin(v * Math.PI * 2) * 0.55 + (v - 0.5) * 2.6
      const k = Math.floor(a)
      const f = a - k
      const col = ((k % 2) + 2) % 2 === 0 ? blue : yellow
      const seam = f < 0.035 || f > 0.965 ? 0.55 : 1
      const i = (py * W + px) * 4
      img.data[i] = col[0] * seam
      img.data[i + 1] = col[1] * seam
      img.data[i + 2] = col[2] * seam
      img.data[i + 3] = 255
    }
  }
  x.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

function makeGlow() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const x = c.getContext('2d')!
  const g = x.createRadialGradient(64, 64, 4, 64, 64, 64)
  g.addColorStop(0, 'rgba(255,240,170,1)')
  g.addColorStop(0.4, 'rgba(255,160,40,.55)')
  g.addColorStop(1, 'rgba(255,100,0,0)')
  x.fillStyle = g
  x.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(c)
}

const TRAIL_N = 30

export function Ball() {
  const group = useRef<THREE.Group>(null)
  const mesh = useRef<THREE.Group>(null)
  const shadow = useRef<THREE.Mesh>(null)
  const glow = useRef<THREE.Sprite>(null)
  const trail = useRef<THREE.InstancedMesh>(null)
  const map = useMemo(makeBallTexture, [])
  const glowTex = useMemo(makeGlow, [])
  const q = useMemo(() => new THREE.Quaternion(), [])
  const dq = useMemo(() => new THREE.Quaternion(), [])
  const axis = useMemo(() => new THREE.Vector3(), [])
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const hist = useRef<{ x: number; y: number; z: number }[]>([])
  // achatamento no impacto (squash & stretch)
  const squash = useRef<THREE.Group>(null)
  const unsquash = useRef<THREE.Group>(null)
  const sq = useRef({ t: 0, max: 0.14, amt: 0, dir: new THREE.Vector3(1, 0, 0) })
  useEffect(() => {
    const on = (e: GameEvent) => {
      const g = session.g
      if (!g) return
      if (e.type === 'hit') {
        const b = g.ball
        sq.current.dir.set(b.vx, b.vy, b.vz).normalize()
        sq.current.t = sq.current.max = e.power ? 0.16 : 0.12
        sq.current.amt = e.power ? 0.36 : 0.22
      } else if (e.type === 'land' && e.kind === 'ball') {
        sq.current.dir.set(0, 1, 0)
        sq.current.t = sq.current.max = 0.12
        sq.current.amt = 0.12 + 0.2 * e.power
      } else if (e.type === 'net') {
        sq.current.dir.set(1, 0, 0)
        sq.current.t = sq.current.max = 0.1
        sq.current.amt = 0.15
      }
    }
    session.listeners.add(on)
    return () => { session.listeners.delete(on) }
  }, [])
  const xAxis = useMemo(() => new THREE.Vector3(1, 0, 0), [])
  useEffect(() => () => { map.dispose(); glowTex.dispose() }, [map, glowTex])

  useFrame((_, dtRaw) => {
    const g = session.g
    if (!g || !group.current) return
    const dt = Math.min(dtRaw, 0.05)
    const b = g.ball
    group.current.position.set(b.x, b.y, b.z)
    const S = sq.current
    if (squash.current && unsquash.current) {
      S.t = Math.max(0, S.t - dt)
      const k = S.t > 0 ? Math.sin(Math.PI * (1 - S.t / S.max)) : 0
      const a = S.amt * k
      squash.current.quaternion.setFromUnitVectors(xAxis, S.dir)
      squash.current.scale.set(1 - a, 1 + a * 0.45, 1 + a * 0.45)
      unsquash.current.quaternion.copy(squash.current.quaternion).invert()
    }

    // rotação nos 3 eixos a partir da velocidade linear (+ efeito)
    const wz = -b.vx / BALL_R * 0.65 + b.spin.z
    const wx = (b.vy / BALL_R) * 0.22 + (b.vz / BALL_R) * 0.65 + b.spin.x
    const wy = b.spin.y + b.vx * 0.12
    axis.set(wx, wy, wz)
    const w = axis.length()
    if (w > 1e-4 && mesh.current) {
      axis.divideScalar(w)
      dq.setFromAxisAngle(axis, w * dt)
      q.premultiply(dq).normalize()
      mesh.current.quaternion.copy(q)
    }

    // sombra
    if (shadow.current) {
      const k = 1 - Math.min(0.75, b.y / 10)
      shadow.current.position.set(b.x, 0.03, b.z)
      shadow.current.scale.set(k, k, 1)
      ;(shadow.current.material as THREE.MeshBasicMaterial).opacity = 0.38 * k
    }

    // brilho + rastro nos ataques fortes
    const power = b.power
    if (glow.current) {
      glow.current.position.set(b.x, b.y, b.z + 0.2)
      const s = (0.1 + power * 2.2) * (BALL_R / 0.34 + 0.25)
      glow.current.scale.set(s, s, 1)
      ;(glow.current.material as THREE.SpriteMaterial).opacity = power
    }
    // rastro amostrado por distância (independe do FPS)
    const h = hist.current
    const last = h[0]
    if (!last || Math.hypot(b.x - last.x, b.y - last.y, b.z - last.z) > 6) {
      h.length = 0
      h.unshift({ x: b.x, y: b.y, z: b.z })
    } else {
      const d = Math.hypot(b.x - last.x, b.y - last.y, b.z - last.z)
      const n = Math.floor(d / 0.22)
      for (let i = 1; i <= n; i++) {
        const k = (i * 0.22) / d
        h.unshift({ x: last.x + (b.x - last.x) * k, y: last.y + (b.y - last.y) * k, z: last.z + (b.z - last.z) * k })
      }
    }
    if (h.length > TRAIL_N) h.length = TRAIL_N
    if (trail.current) {
      for (let i = 0; i < TRAIL_N; i++) {
        const p = h[i] || h[h.length - 1] || { x: b.x, y: b.y, z: b.z }
        const k = (1 - i / TRAIL_N) * power
        dummy.position.set(p.x, p.y, p.z)
        dummy.scale.setScalar(Math.max(0.0001, k * 0.95))
        dummy.updateMatrix()
        trail.current.setMatrixAt(i, dummy.matrix)
      }
      trail.current.instanceMatrix.needsUpdate = true
    }
  })

  const fallbackBall = (
    <mesh castShadow>
      <sphereGeometry args={[BALL_R, 48, 32]} />
      <meshStandardMaterial map={map} roughness={0.5} metalness={0.02} />
    </mesh>
  )

  return (
    <>
      <group ref={group}>
        <group ref={squash}>
          <group ref={unsquash}>
            <group ref={mesh}>
              <ModelBoundary fallback={fallbackBall}>
                <Suspense fallback={fallbackBall}>
                  <group scale={BALL_R / 0.34}><BallModel /></group>
                </Suspense>
              </ModelBoundary>
            </group>
          </group>
        </group>
      </group>
      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[BALL_R * 1.12, 20]} />
        <meshBasicMaterial color="#000" transparent opacity={0.35} depthWrite={false} />
      </mesh>
      <sprite ref={glow} renderOrder={15}>
        <spriteMaterial map={glowTex} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <instancedMesh ref={trail} args={[undefined, undefined, TRAIL_N]} frustumCulled={false} renderOrder={14}>
        <sphereGeometry args={[BALL_R, 10, 8]} />
        <meshBasicMaterial color="#ff8f1f" transparent opacity={0.5} depthWrite={false} />
      </instancedMesh>
    </>
  )
}
