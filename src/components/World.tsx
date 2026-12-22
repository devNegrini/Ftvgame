import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { COURT } from '../game/constants'
import { useHud } from '../game/store'

/* ----------------------------- texturas ----------------------------- */
function makeSandTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const x = c.getContext('2d')!
  x.fillStyle = '#e6cb91'
  x.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 2600; i++) {
    const a = Math.random()
    x.fillStyle = a < 0.5 ? 'rgba(255,240,200,.35)' : 'rgba(170,130,70,.25)'
    x.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 1 + Math.random() * 2)
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(40, 20)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

function makeNetTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const x = c.getContext('2d')!
  x.clearRect(0, 0, 128, 128)
  x.strokeStyle = 'rgba(255,255,255,0.95)'
  x.lineWidth = 5
  x.strokeRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(36, 5)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/* -------------------------------- céu -------------------------------- */
export function Sky() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          top: { value: new THREE.Color('#1763d6') },
          mid: { value: new THREE.Color('#4fb3ff') },
          horizon: { value: new THREE.Color('#ffe9c2') },
        },
        vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; varying vec3 vP;
          void main(){ float h = clamp(vP.y, 0.0, 1.0);
            vec3 c = mix(horizon, mid, smoothstep(0.0, 0.22, h));
            c = mix(c, top, smoothstep(0.18, 0.85, h));
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [],
  )
  const clouds = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    if (!clouds.current) return
    clouds.current.position.x += dt * 0.6
    if (clouds.current.position.x > 80) clouds.current.position.x = -80
  })
  const cloudDefs = useMemo(
    () => [[-60, 38, -150, 1.2], [-10, 52, -170, 1.6], [50, 42, -140, 1], [95, 34, -160, 1.3], [-110, 46, -160, 1.4]],
    [],
  )
  return (
    <>
      <mesh material={mat} renderOrder={-10}>
        <sphereGeometry args={[600, 24, 16]} />
      </mesh>
      {/* sol */}
      <mesh position={[-70, 55, -300]}>
        <sphereGeometry args={[14, 16, 12]} />
        <meshBasicMaterial color="#fff6cf" toneMapped={false} fog={false} />
      </mesh>
      <mesh position={[-70, 55, -300]}>
        <sphereGeometry args={[24, 16, 12]} />
        <meshBasicMaterial color="#ffe9a8" transparent opacity={0.28} fog={false} depthWrite={false} />
      </mesh>
      <group ref={clouds}>
        {cloudDefs.map(([x, y, z, s], i) => (
          <group key={i} position={[x, y, z]} scale={s}>
            {[[0, 0, 0, 9], [8, -1, 1, 7], [-8, -1.5, 0, 6.5], [3, 3, -1, 6]].map(([cx, cy, cz, r], j) => (
              <mesh key={j} position={[cx, cy, cz]} scale={[1.4, 0.8, 1]}>
                <icosahedronGeometry args={[r, 1]} />
                <meshStandardMaterial color="#ffffff" flatShading emissive="#ffffff" emissiveIntensity={0.35} fog={false} />
              </mesh>
            ))}
          </group>
        ))}
      </group>
    </>
  )
}

/* -------------------------------- mar -------------------------------- */
export function Sea() {
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(420, 150, 70, 26)
    g.rotateX(-Math.PI / 2)
    const pos = g.attributes.position
    const col = new Float32Array(pos.count * 3)
    const near = new THREE.Color('#35e0c9')
    const far = new THREE.Color('#0d56b8')
    const tmp = new THREE.Color()
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i) // -75..75
      const k = THREE.MathUtils.clamp((75 - z) / 120, 0, 1) // 0 perto da areia
      tmp.copy(near).lerp(far, Math.pow(k, 0.7))
      col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    return g
  }, [])
  const base = useMemo(() => Float32Array.from(geo.attributes.position.array as Float32Array), [geo])
  const foam = useRef<THREE.Mesh>(null)
  useFrame((s) => {
    const t = s.clock.elapsedTime
    const pos = geo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3], z = base[i * 3 + 2]
      const amp = 0.12 + Math.min(0.5, (75 - z) / 160)
      pos.setY(i, (Math.sin(x * 0.12 + t * 0.9 + z * 0.05) + Math.cos(z * 0.2 + t * 0.7) * 0.8) * amp)
    }
    pos.needsUpdate = true
    if (foam.current) {
      foam.current.position.z = -17.4 + Math.sin(t * 0.7) * 0.5
      ;(foam.current.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(t * 0.7 + 1) * 0.25
    }
  })
  return (
    <>
      <mesh geometry={geo} position={[0, -0.25, -95]} receiveShadow>
        <meshStandardMaterial vertexColors flatShading roughness={0.28} metalness={0.15} />
      </mesh>
      <mesh ref={foam} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, -17.4]}>
        <planeGeometry args={[400, 1.1]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.6} depthWrite={false} />
      </mesh>
    </>
  )
}

/* ------------------------------- areia ------------------------------- */
function Line({ pos, size }: { pos: [number, number, number]; size: [number, number, number] }) {
  return (
    <mesh position={pos} receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color="#ffffff" roughness={0.9} />
    </mesh>
  )
}

export function Sand() {
  const tex = useMemo(makeSandTexture, [])
  const mode = useHud((s) => s.mode)
  const fute = mode.startsWith('fute')
  const { halfW, halfD } = COURT
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 12]} receiveShadow>
        <planeGeometry args={[400, 58]} />
        <meshStandardMaterial map={tex} color="#ffffff" roughness={1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, -16.2]}>
        <planeGeometry args={[400, 3.2]} />
        <meshStandardMaterial color="#bf9c62" roughness={1} />
      </mesh>
      {/* quadra */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]} receiveShadow>
        <planeGeometry args={[halfW * 2 + 1, halfD * 2 + 1]} />
        <meshStandardMaterial color="#f5e2b2" roughness={1} />
      </mesh>
      <Line pos={[0, 0.02, halfD]} size={[halfW * 2 + 0.12, 0.02, 0.12]} />
      <Line pos={[0, 0.02, -halfD]} size={[halfW * 2 + 0.12, 0.02, 0.12]} />
      <Line pos={[-halfW, 0.02, 0]} size={[0.12, 0.02, halfD * 2]} />
      <Line pos={[halfW, 0.02, 0]} size={[0.12, 0.02, halfD * 2]} />
      {fute && <Line pos={[0, 0.02, 0]} size={[0.1, 0.02, halfD * 2]} />}
    </group>
  )
}

/* -------------------------------- rede -------------------------------- */
export function Net() {
  const mode = useHud((s) => s.mode)
  const tex = useMemo(makeNetTexture, [])
  const mesh = useRef<THREE.Mesh>(null)
  useEffect(() => () => tex.dispose(), [tex])
  const { netHalfD: hd, netH } = COURT
  useFrame((s) => {
    if (mesh.current) mesh.current.rotation.y = Math.PI / 2 + Math.sin(s.clock.elapsedTime * 1.3) * 0.015
  })
  if (!mode.startsWith('fute')) return null
  return (
    <group>
      {[-hd, hd].map((z) => (
        <group key={z} position={[0, 0, z]}>
          <mesh position={[0, 1.4, 0]} castShadow>
            <cylinderGeometry args={[0.06, 0.07, 2.8, 10]} />
            <meshStandardMaterial color="#c9d3dc" metalness={0.8} roughness={0.3} />
          </mesh>
          <mesh position={[0, 2.84, 0]} castShadow>
            <sphereGeometry args={[0.1, 10, 8]} />
            <meshStandardMaterial color="#e63946" roughness={0.5} />
          </mesh>
          <mesh position={[0, 0.06, 0]}>
            <cylinderGeometry args={[0.28, 0.4, 0.14, 8]} />
            <meshStandardMaterial color="#d8c48d" flatShading />
          </mesh>
        </group>
      ))}
      <mesh ref={mesh} position={[0, netH - 0.5, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[hd * 2, 1.0]} />
        <meshBasicMaterial map={tex} transparent opacity={0.8} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {/* fita superior (colisor) */}
      <mesh position={[0, netH + 0.02, 0]} castShadow>
        <boxGeometry args={[0.07, 0.11, hd * 2]} />
        <meshStandardMaterial color="#ffffff" roughness={0.6} />
      </mesh>
      <mesh position={[0, netH - 1.0, 0]}>
        <boxGeometry args={[0.03, 0.03, hd * 2]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
    </group>
  )
}

/* ------------------------------ coqueiros ------------------------------ */
function Segment({ level, total, bend, rb, rt, len }: { level: number; total: number; bend: number; rb: number; rt: number; len: number }) {
  const r0 = rb + ((rt - rb) * level) / total
  const r1 = rb + ((rt - rb) * (level + 1)) / total
  return (
    <group rotation={[0, 0, bend]}>
      <mesh position={[0, len / 2, 0]} castShadow>
        <cylinderGeometry args={[r1, r0, len, 7]} />
        <meshStandardMaterial color={level % 2 ? '#8a6038' : '#7a5230'} flatShading roughness={1} />
      </mesh>
      <group position={[0, len, 0]}>
        {level + 1 < total ? <Segment level={level + 1} total={total} bend={bend} rb={rb} rt={rt} len={len} /> : <Crown />}
      </group>
    </group>
  )
}

function Crown() {
  const ref = useRef<THREE.Group>(null)
  const phase = useMemo(() => Math.random() * 6, [])
  useFrame((s) => {
    if (ref.current) {
      const t = s.clock.elapsedTime + phase
      ref.current.rotation.z = Math.sin(t * 0.9) * 0.05
      ref.current.rotation.x = Math.cos(t * 0.7) * 0.04
    }
  })
  return (
    <group ref={ref}>
      {Array.from({ length: 9 }).map((_, i) => (
        <group key={i} rotation={[0, (i / 9) * Math.PI * 2, 0]}>
          <group rotation={[0, 0, -0.35 - (i % 3) * 0.12]}>
            <mesh position={[1.15, 0, 0]} rotation={[0, 0, -Math.PI / 2]} scale={[1, 1, 0.14]} castShadow>
              <coneGeometry args={[0.38, 2.4, 4]} />
              <meshStandardMaterial color={i % 2 ? '#2f9e44' : '#3fbf55'} flatShading side={THREE.DoubleSide} />
            </mesh>
            <group position={[2.3, 0, 0]} rotation={[0, 0, -0.7]}>
              <mesh position={[0.55, 0, 0]} rotation={[0, 0, -Math.PI / 2]} scale={[1, 1, 0.14]} castShadow>
                <coneGeometry args={[0.3, 1.2, 4]} />
                <meshStandardMaterial color={i % 2 ? '#2a8a3c' : '#37ad4c'} flatShading side={THREE.DoubleSide} />
              </mesh>
            </group>
          </group>
        </group>
      ))}
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[Math.cos(i * 2.1) * 0.25, -0.2, Math.sin(i * 2.1) * 0.25]} castShadow>
          <icosahedronGeometry args={[0.2, 0]} />
          <meshStandardMaterial color="#5a3b1d" flatShading />
        </mesh>
      ))}
    </group>
  )
}

function Palm({ position, scale = 1, rotY = 0, bend = 0.06 }: { position: [number, number, number]; scale?: number; rotY?: number; bend?: number }) {
  const g = useRef<THREE.Group>(null)
  const phase = useMemo(() => Math.random() * 6, [])
  useFrame((s) => {
    if (g.current) g.current.rotation.z = Math.sin(s.clock.elapsedTime * 0.6 + phase) * 0.012
  })
  return (
    <group position={position} scale={scale} rotation={[0, rotY, 0]}>
      <group ref={g}>
        <Segment level={0} total={8} bend={bend} rb={0.32} rt={0.17} len={0.95} />
      </group>
    </group>
  )
}

function Umbrella({ position, color }: { position: [number, number, number]; color: string }) {
  return (
    <group position={position} rotation={[0, 0, 0.12]}>
      <mesh position={[0, 1.3, 0]} castShadow>
        <cylinderGeometry args={[0.04, 0.04, 2.6, 6]} />
        <meshStandardMaterial color="#ececec" />
      </mesh>
      <mesh position={[0, 2.55, 0]} castShadow>
        <coneGeometry args={[1.7, 0.7, 8]} />
        <meshStandardMaterial color={color} flatShading />
      </mesh>
      <mesh position={[0, 2.56, 0]} rotation={[0, Math.PI / 8, 0]}>
        <coneGeometry args={[1.71, 0.7, 8, 1, true]} />
        <meshStandardMaterial color="#ffffff" flatShading transparent opacity={0.0} />
      </mesh>
    </group>
  )
}

export function Props() {
  return (
    <group>
      <Palm position={[-14, 0, -7]} scale={1.15} bend={0.07} rotY={0.4} />
      <Palm position={[-10.5, 0, -11]} scale={1.0} bend={-0.05} />
      <Palm position={[12.5, 0, -8]} scale={1.2} bend={-0.07} rotY={2.2} />
      <Palm position={[16.5, 0, -4]} scale={0.95} bend={0.05} />
      <Palm position={[1.5, 0, -14]} scale={1.1} bend={0.04} rotY={1.2} />
      <Palm position={[-20, 0, -2]} scale={1.05} bend={0.06} />
      <Palm position={[22, 0, -10]} scale={1.2} bend={-0.06} />
      <Umbrella position={[-12.5, 0, -3]} color="#e63946" />
      <Umbrella position={[14, 0, -2.5]} color="#ffd23f" />
      {/* toalha e prancha */}
      <mesh position={[-11.2, 0.02, -1.2]} rotation={[-Math.PI / 2, 0, 0.3]} receiveShadow>
        <planeGeometry args={[1.8, 0.9]} />
        <meshStandardMaterial color="#ff6b9d" />
      </mesh>
      <mesh position={[11, 0.45, -5.5]} rotation={[0, 0, 1.45]} castShadow>
        <capsuleGeometry args={[0.18, 2.4, 3, 8]} />
        <meshStandardMaterial color="#2ec4b6" flatShading />
      </mesh>
    </group>
  )
}
