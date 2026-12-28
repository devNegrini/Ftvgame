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
export function BallModel() {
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

const TRAIL_N = 40
/** distância entre amostras do rastro (m) */
const TRAIL_STEP = 0.16

/**
 * Rastro da bola como fita contínua virada para a câmera: afina até a ponta, borda suave e
 * núcleo quente (branco → laranja nos ataques fortes). Brilho aditivo, sem escrever profundidade.
 * Uma única malha de 2·TRAIL_N vértices atualizada por quadro.
 */
function makeTrail() {
  const g = new THREE.BufferGeometry()
  const pos = new Float32Array(TRAIL_N * 2 * 3)
  const uv = new Float32Array(TRAIL_N * 2 * 2)
  const idx: number[] = []
  for (let i = 0; i < TRAIL_N; i++) {
    const t = i / (TRAIL_N - 1)
    uv.set([t, 0, t, 1], i * 4)
    if (i < TRAIL_N - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setIndex(idx)
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { uPower: { value: 0 }, uSpeed: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uPower; uniform float uSpeed; varying vec2 vUv;
      void main(){
        float t = vUv.x;                         // 0 na bola, 1 na ponta
        float across = abs(vUv.y * 2.0 - 1.0);
        float edge = 1.0 - smoothstep(0.15, 1.0, across);
        float core = 1.0 - smoothstep(0.0, 0.45, across);
        float fade = pow(1.0 - t, 1.6);
        vec3 fire = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.86, 0.55), core * (1.0 - t));
        vec3 wind = vec3(0.92, 0.96, 1.0);
        vec3 col = mix(wind, fire, step(0.01, uPower));
        float a = edge * fade * max(uPower * 0.95, uSpeed * 0.32);
        gl_FragColor = vec4(col * a, a);
      }`,
  })
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  mesh.renderOrder = 14
  return mesh
}

export function Ball() {
  const group = useRef<THREE.Group>(null)
  const mesh = useRef<THREE.Group>(null)
  const shadow = useRef<THREE.Mesh>(null)
  const glow = useRef<THREE.Sprite>(null)
  const trail = useMemo(makeTrail, [])
  const tan = useMemo(() => new THREE.Vector3(), [])
  const view = useMemo(() => new THREE.Vector3(), [])
  const side = useMemo(() => new THREE.Vector3(), [])
  const map = useMemo(makeBallTexture, [])
  const glowTex = useMemo(makeGlow, [])
  const q = useMemo(() => new THREE.Quaternion(), [])
  const dq = useMemo(() => new THREE.Quaternion(), [])
  const axis = useMemo(() => new THREE.Vector3(), [])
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
  useEffect(() => () => { map.dispose(); glowTex.dispose(); trail.geometry.dispose(); (trail.material as THREE.Material).dispose() }, [map, glowTex, trail])

  useFrame((state, dtRaw) => {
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
      const n = Math.floor(d / TRAIL_STEP)
      for (let i = 1; i <= n; i++) {
        const k = (i * TRAIL_STEP) / d
        h.unshift({ x: last.x + (b.x - last.x) * k, y: last.y + (b.y - last.y) * k, z: last.z + (b.z - last.z) * k })
      }
    }
    if (h.length > TRAIL_N) h.length = TRAIL_N
    // fita: cada amostra vira dois vértices afastados perpendicularmente à direção e à câmera
    const speed = Math.hypot(b.vx, b.vy, b.vz)
    const tm = trail.material as THREE.ShaderMaterial
    tm.uniforms.uPower.value = power
    tm.uniforms.uSpeed.value = THREE.MathUtils.smoothstep(speed, 13, 24)
    const pos = trail.geometry.attributes.position as THREE.BufferAttribute
    const arr = pos.array as Float32Array
    const camPos = state.camera.position
    for (let i = 0; i < TRAIL_N; i++) {
      const p = h[Math.min(i, h.length - 1)] || b
      const pa = h[Math.max(0, Math.min(i - 1, h.length - 1))] || b
      const pb = h[Math.min(i + 1, h.length - 1)] || b
      tan.set(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z)
      if (tan.lengthSq() < 1e-8) tan.set(1, 0, 0)
      view.set(camPos.x - p.x, camPos.y - p.y, camPos.z - p.z)
      side.crossVectors(tan, view).normalize()
      const t = i / (TRAIL_N - 1)
      const w = BALL_R * (0.95 + 0.6 * power) * Math.pow(1 - t, 0.7) * (i < h.length ? 1 : 0)
      arr[i * 6] = p.x + side.x * w; arr[i * 6 + 1] = p.y + side.y * w; arr[i * 6 + 2] = p.z + side.z * w
      arr[i * 6 + 3] = p.x - side.x * w; arr[i * 6 + 4] = p.y - side.y * w; arr[i * 6 + 5] = p.z - side.z * w
    }
    pos.needsUpdate = true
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
      <primitive object={trail} />
    </>
  )
}
