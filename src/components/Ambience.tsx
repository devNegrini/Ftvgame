/**
 * Vida no cenário: torcida que reage aos lances, quiosques, cadeiras de praia,
 * bandeiras tremulando, gaivotas e veleiros. Tudo barato (instancing / poucas malhas).
 */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { session } from '../game/session'
import type { GameEvent } from '../game/types'

const rnd = (() => {
  let s = 1234567
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
})()

/* ------------------------------ torcida ------------------------------ */
interface Fan { x: number; z: number; rot: number; sit: boolean; scale: number; phase: number; delay: number; team: number }

const SHIRTS = ['#e63946', '#2a7fd4', '#ffd23f', '#2ec4b6', '#ff8a1f', '#f4f4f0', '#7b5cd6', '#3fbf55', '#ff6b9d', '#1f2d4f']
const SKINS = ['#e3b08a', '#c98f67', '#a86d48', '#8a5636', '#6b4029', '#f0c8a6']
const SHORTS = ['#1f2d4f', '#1b1b1e', '#c2b48e', '#2a5aa0', '#7a2e2e', '#3c5a3c']

function makeFans(): Fan[] {
  const fans: Fan[] = []
  const add = (x: number, z: number, sit: boolean, rot: number, team: number) =>
    fans.push({ x, z, rot, sit, scale: 0.85 + rnd() * 0.25, phase: rnd() * 6, delay: rnd() * 0.3, team })
  // grupinhos irregulares atrás da quadra (amigos juntos, alguns sentados em cangas)
  let x = -10
  while (x < 10) {
    const size = 1 + Math.floor(rnd() * 4)
    const zc = -7.2 - rnd() * 2.2
    const sitGroup = rnd() < 0.45
    for (let k = 0; k < size; k++) {
      const px = x + k * (0.5 + rnd() * 0.2)
      if (Math.abs(px) < 0.9) continue // linha da rede / estaca
      add(px, zc + (rnd() - 0.5) * 0.5, sitGroup || rnd() < 0.2, (rnd() - 0.5) * 0.6, px < 0 ? 0 : 1)
    }
    x += size * 0.6 + 0.9 + rnd() * 1.6
  }
  // laterais, perto dos guarda-sóis
  for (const [cx, cz, n] of [[-12.2, -1.5, 3], [13, -1, 3], [-16, -5, 3], [17, -4, 2]] as const) {
    for (let i = 0; i < n; i++) add(cx + (rnd() - 0.5) * 2, cz + (rnd() - 0.5) * 1.4, rnd() < 0.5, (cx < 0 ? 1 : -1) * (0.9 + rnd() * 0.5), cx < 0 ? 0 : 1)
  }
  return fans
}

/** cangas coloridas sob quem está sentado */
function Towels({ fans }: { fans: Fan[] }) {
  const sitters = fans.filter((f) => f.sit)
  return (
    <group>
      {sitters.map((f, i) => (
        <mesh key={i} position={[f.x, 0.17, f.z + 0.15]} rotation={[-Math.PI / 2, 0, f.rot + (i % 2 ? 0.2 : -0.15)]} receiveShadow>
          <planeGeometry args={[0.7, 1.2]} />
          <meshStandardMaterial color={SHIRTS[(i * 3 + 1) % SHIRTS.length]} roughness={0.95} />
        </mesh>
      ))}
    </group>
  )
}

function Crowd() {
  const fans = useMemo(makeFans, [])
  const n = fans.length
  const refs = {
    legs: useRef<THREE.InstancedMesh>(null),
    body: useRef<THREE.InstancedMesh>(null),
    head: useRef<THREE.InstancedMesh>(null),
    hair: useRef<THREE.InstancedMesh>(null),
    armL: useRef<THREE.InstancedMesh>(null),
    armR: useRef<THREE.InstancedMesh>(null),
  }
  const cheer = useRef({ t: -9, strength: 0, team: -1 })
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const m4 = useMemo(() => new THREE.Matrix4(), [])
  const base = useMemo(() => new THREE.Matrix4(), [])
  const tmp = useMemo(() => new THREE.Object3D(), [])

  useEffect(() => {
    const c = new THREE.Color()
    fans.forEach((f, i) => {
      const skin = SKINS[Math.floor(rnd() * SKINS.length)]
      const shirt = SHIRTS[Math.floor(rnd() * SHIRTS.length)]
      c.set(SHORTS[Math.floor(rnd() * SHORTS.length)]); refs.legs.current!.setColorAt(i, c)
      c.set(shirt); refs.body.current!.setColorAt(i, c)
      c.set(skin); refs.head.current!.setColorAt(i, c); refs.armL.current!.setColorAt(i, c); refs.armR.current!.setColorAt(i, c)
      c.set(rnd() < 0.15 ? '#e8d9b0' : rnd() < 0.5 ? '#1d1410' : '#3a2416'); refs.hair.current!.setColorAt(i, c)
    })
    for (const r of Object.values(refs)) if (r.current?.instanceColor) r.current.instanceColor.needsUpdate = true
    const on = (e: GameEvent) => {
      if (e.type === 'point') cheer.current = { t: performance.now() / 1000, strength: 1, team: e.winner }
      else if (e.type === 'hit' && e.power) cheer.current = { t: performance.now() / 1000, strength: 0.5, team: -1 }
      else if (e.type === 'altinhaEnd' && e.record) cheer.current = { t: performance.now() / 1000, strength: 1, team: -1 }
    }
    session.listeners.add(on)
    return () => { session.listeners.delete(on) }
  }, [fans]) // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((s) => {
    const t = s.clock.elapsedTime
    const now = performance.now() / 1000
    const ch = cheer.current
    fans.forEach((f, i) => {
      const age = now - ch.t - f.delay
      // torcida do lado vencedor vibra mais
      const k = age > 0 && age < 2.2 ? ch.strength * (ch.team < 0 || ch.team === f.team ? 1 : 0.35) * (1 - age / 2.2) : 0
      const hop = k * Math.abs(Math.sin(age * 9 + f.phase)) * (f.sit ? 0.12 : 0.3)
      const sway = Math.sin(t * 1.3 + f.phase) * 0.05
      const sc = f.scale * 0.88
      base.makeRotationY(f.rot).setPosition(f.x, hop, f.z)
      const y0 = f.sit ? 0.0 : 0.42
      // pernas (escondidas quando sentado: viram um "assento")
      tmp.position.set(0, f.sit ? 0.1 : 0.22, f.sit ? 0.12 : 0); tmp.rotation.set(f.sit ? Math.PI / 2 : 0, 0, 0)
      tmp.scale.set(sc, sc * (f.sit ? 0.8 : 1), sc); tmp.updateMatrix()
      refs.legs.current!.setMatrixAt(i, m4.multiplyMatrices(base, tmp.matrix))
      tmp.position.set(0, (y0 + 0.35) * sc + 0.08, 0); tmp.rotation.set(0, 0, sway); tmp.scale.set(sc, sc, sc); tmp.updateMatrix()
      refs.body.current!.setMatrixAt(i, m4.multiplyMatrices(base, tmp.matrix))
      const headY = (y0 + 0.82) * sc + 0.08
      tmp.position.set(-sway * 0.5, headY, 0); tmp.rotation.set(0, 0, 0); tmp.updateMatrix()
      refs.head.current!.setMatrixAt(i, m4.multiplyMatrices(base, tmp.matrix))
      tmp.position.set(-sway * 0.5, headY + 0.05 * sc, -0.01); tmp.updateMatrix()
      refs.hair.current!.setMatrixAt(i, m4.multiplyMatrices(base, tmp.matrix))
      // braços: para baixo / levantados na comemoração
      for (const [arm, side] of [[refs.armL, 1], [refs.armR, -1]] as const) {
        const up = Math.min(1, k * 2.5)
        const ang = side * (0.12 + up * (2.5 + Math.sin(age * 10 + f.phase) * 0.25))
        dummy.position.set(side * 0.21 * sc, (y0 + 0.6) * sc + 0.08, 0)
        dummy.rotation.set(0, 0, ang)
        dummy.scale.set(sc, sc, sc)
        dummy.updateMatrix()
        // capsula pendurada pelo ombro
        tmp.position.set(0, -0.22, 0); tmp.rotation.set(0, 0, 0); tmp.scale.set(1, 1, 1); tmp.updateMatrix()
        m4.multiplyMatrices(dummy.matrix, tmp.matrix)
        arm.current!.setMatrixAt(i, m4.premultiply(base))
      }
    })
    for (const r of Object.values(refs)) if (r.current) r.current.instanceMatrix.needsUpdate = true
  })

  const mat = <meshStandardMaterial roughness={0.8} />
  return (
    <group>
      <Towels fans={fans} />
      <instancedMesh ref={refs.legs} args={[undefined, undefined, n]} castShadow>
        <capsuleGeometry args={[0.11, 0.32, 3, 8]} />{mat}
      </instancedMesh>
      <instancedMesh ref={refs.body} args={[undefined, undefined, n]} castShadow>
        <capsuleGeometry args={[0.17, 0.36, 3, 10]} />{mat}
      </instancedMesh>
      <instancedMesh ref={refs.head} args={[undefined, undefined, n]} castShadow>
        <sphereGeometry args={[0.12, 12, 10]} />{mat}
      </instancedMesh>
      <instancedMesh ref={refs.hair} args={[undefined, undefined, n]}>
        <sphereGeometry args={[0.125, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55]} />{mat}
      </instancedMesh>
      <instancedMesh ref={refs.armL} args={[undefined, undefined, n]} castShadow>
        <capsuleGeometry args={[0.045, 0.34, 3, 6]} />{mat}
      </instancedMesh>
      <instancedMesh ref={refs.armR} args={[undefined, undefined, n]} castShadow>
        <capsuleGeometry args={[0.045, 0.34, 3, 6]} />{mat}
      </instancedMesh>
    </group>
  )
}

/* ------------------------------ quiosque ------------------------------ */
function Kiosk({ position, rot = 0, sign }: { position: [number, number, number]; rot?: number; sign: string }) {
  const signTex = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 256; c.height = 64
    const x = c.getContext('2d')!
    x.fillStyle = '#1f6f8b'; x.fillRect(0, 0, 256, 64)
    x.fillStyle = '#ffe9a8'; x.font = '900 34px "Arial Black", Impact, sans-serif'
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(sign, 128, 34)
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [sign])
  const wood = '#8a5d36'
  return (
    <group position={position} rotation={[0, rot, 0]}>
      {[[-1.3, -0.9], [1.3, -0.9], [-1.3, 0.9], [1.3, 0.9]].map(([x, z], i) => (
        <mesh key={i} position={[x, 1.3, z]} castShadow>
          <cylinderGeometry args={[0.07, 0.08, 2.6, 8]} />
          <meshStandardMaterial color={wood} roughness={0.9} />
        </mesh>
      ))}
      <mesh position={[0, 0.55, 0.55]} castShadow receiveShadow>
        <boxGeometry args={[2.6, 1.1, 0.5]} />
        <meshStandardMaterial color="#a8794a" roughness={0.85} />
      </mesh>
      <mesh position={[0, 1.13, 0.6]}>
        <boxGeometry args={[2.8, 0.07, 0.7]} />
        <meshStandardMaterial color="#6e4a2b" roughness={0.7} />
      </mesh>
      {/* telhado de palha em duas camadas */}
      <mesh position={[0, 2.95, 0]} castShadow>
        <coneGeometry args={[2.4, 1.2, 10]} />
        <meshStandardMaterial color="#c9a45c" roughness={1} flatShading />
      </mesh>
      <mesh position={[0, 2.55, 0]}>
        <coneGeometry args={[2.55, 0.5, 10, 1, true]} />
        <meshStandardMaterial color="#b38d4a" roughness={1} side={THREE.DoubleSide} flatShading />
      </mesh>
      <mesh position={[0, 2.12, 1.05]}>
        <planeGeometry args={[1.9, 0.45]} />
        <meshStandardMaterial map={signTex} roughness={0.6} />
      </mesh>
      {/* cocos no balcão */}
      {[-0.8, -0.4, 0.5, 0.9].map((x, i) => (
        <mesh key={i} position={[x, 1.26, 0.6]} castShadow>
          <sphereGeometry args={[0.13, 10, 8]} />
          <meshStandardMaterial color={i % 2 ? '#5c8a2e' : '#4e7a26'} roughness={0.6} />
        </mesh>
      ))}
    </group>
  )
}

/* ------------------------- cadeiras e guarda-sóis ------------------------- */
function BeachSpot({ position, color, rot }: { position: [number, number, number]; color: string; rot: number }) {
  return (
    <group position={position} rotation={[0, rot, 0]}>
      <mesh position={[0, 1.2, 0]}>
        <cylinderGeometry args={[0.025, 0.025, 2.4, 6]} />
        <meshStandardMaterial color="#eeeeee" />
      </mesh>
      <mesh position={[0, 2.3, 0]}>
        <coneGeometry args={[1.3, 0.45, 16, 1, true]} />
        <meshStandardMaterial color={color} side={THREE.DoubleSide} roughness={0.8} />
      </mesh>
    </group>
  )
}

/* ------------------------------ bandeiras ------------------------------ */
function Flag({ position, colors }: { position: [number, number, number]; colors: [string, string] }) {
  const tex = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 64; c.height = 32
    const x = c.getContext('2d')!
    x.fillStyle = colors[0]; x.fillRect(0, 0, 64, 32)
    x.fillStyle = colors[1]; x.fillRect(0, 11, 64, 10)
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [colors])
  const geo = useMemo(() => { const g = new THREE.PlaneGeometry(1.4, 0.85, 14, 6); g.translate(0.7, 0, 0); return g }, [])
  const base = useMemo(() => Float32Array.from(geo.attributes.position.array as Float32Array), [geo])
  const phase = useMemo(() => rnd() * 6, [])
  useFrame((s) => {
    const t = s.clock.elapsedTime + phase
    const pos = geo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3]
      pos.setZ(i, Math.sin(x * 4 - t * 6) * 0.12 * x + Math.sin(t * 2.3) * 0.03 * x)
      pos.setY(i, base[i * 3 + 1] - x * 0.06)
    }
    pos.needsUpdate = true
    geo.computeVertexNormals()
  })
  return (
    <group position={position}>
      <mesh position={[0, 2, 0]} castShadow>
        <cylinderGeometry args={[0.035, 0.04, 4, 8]} />
        <meshStandardMaterial color="#d7dde3" metalness={0.7} roughness={0.3} />
      </mesh>
      <mesh geometry={geo} position={[0.03, 3.5, 0]}>
        <meshStandardMaterial map={tex} side={THREE.DoubleSide} roughness={0.8} />
      </mesh>
    </group>
  )
}

/* ------------------------------ gaivotas ------------------------------ */
function Seagulls() {
  const birds = useMemo(() => Array.from({ length: 7 }, () => ({
    r: 14 + rnd() * 20, h: 13 + rnd() * 9, sp: 0.12 + rnd() * 0.12, ph: rnd() * 6, cx: (rnd() - 0.5) * 30, cz: -28 - rnd() * 25, flap: 6 + rnd() * 3,
  })), [])
  const refs = useRef<(THREE.Group | null)[]>([])
  useFrame((s) => {
    const t = s.clock.elapsedTime
    birds.forEach((b, i) => {
      const g = refs.current[i]
      if (!g) return
      const a = t * b.sp + b.ph
      g.position.set(b.cx + Math.cos(a) * b.r, b.h + Math.sin(t * 0.7 + b.ph) * 0.8, b.cz + Math.sin(a) * b.r * 0.5)
      g.rotation.y = -a + Math.PI
      const w = Math.sin(t * b.flap + b.ph) * 0.6 * (Math.sin(t * 0.5 + b.ph) > -0.3 ? 1 : 0.15) // planando às vezes
      ;(g.children[1] as THREE.Object3D).rotation.z = w
      ;(g.children[2] as THREE.Object3D).rotation.z = -w
    })
  })
  return (
    <group>
      {birds.map((_, i) => (
        <group key={i} ref={(g) => { refs.current[i] = g }} scale={0.9}>
          <mesh scale={[0.12, 0.12, 0.38]}>
            <sphereGeometry args={[1, 8, 6]} />
            <meshStandardMaterial color="#f4f4f2" fog />
          </mesh>
          <group position={[0.05, 0.02, 0]}>
            <mesh position={[0.45, 0, 0]} scale={[0.9, 0.02, 0.22]}>
              <boxGeometry args={[1, 1, 1]} />
              <meshStandardMaterial color="#dfe3e6" />
            </mesh>
          </group>
          <group position={[-0.05, 0.02, 0]}>
            <mesh position={[-0.45, 0, 0]} scale={[0.9, 0.02, 0.22]}>
              <boxGeometry args={[1, 1, 1]} />
              <meshStandardMaterial color="#dfe3e6" />
            </mesh>
          </group>
        </group>
      ))}
    </group>
  )
}

/* ------------------------------ veleiros ------------------------------ */
function Boats() {
  const boats = useMemo(() => [
    { x: -45, z: -75, s: 1.4, c: '#ffffff', sail: '#f2efe6', ph: 0 },
    { x: 28, z: -100, s: 1.8, c: '#ffffff', sail: '#ffd23f', ph: 2 },
    { x: 85, z: -140, s: 2.2, c: '#e8eef3', sail: '#e63946', ph: 4 },
  ], [])
  const sailGeo = useMemo(() => {
    const sh = new THREE.Shape()
    sh.moveTo(0, 0); sh.lineTo(0, 3.2); sh.lineTo(1.7, 0.1); sh.lineTo(0, 0)
    return new THREE.ShapeGeometry(sh)
  }, [])
  const refs = useRef<(THREE.Group | null)[]>([])
  useFrame((s) => {
    const t = s.clock.elapsedTime
    boats.forEach((b, i) => {
      const g = refs.current[i]
      if (!g) return
      g.position.set(b.x + Math.sin(t * 0.02 + b.ph) * 6, Math.sin(t * 0.9 + b.ph) * 0.12, b.z)
      g.rotation.z = Math.sin(t * 0.8 + b.ph) * 0.05
      g.rotation.x = Math.sin(t * 0.6 + b.ph) * 0.03
    })
  })
  return (
    <group>
      {boats.map((b, i) => (
        <group key={i} ref={(g) => { refs.current[i] = g }} scale={b.s}>
          <mesh position={[0, 0.15, 0]} scale={[1.8, 0.35, 0.6]}>
            <sphereGeometry args={[1, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
            <meshStandardMaterial color={b.c} roughness={0.4} />
          </mesh>
          <mesh position={[0, 1.8, 0]}>
            <cylinderGeometry args={[0.03, 0.03, 3.4, 6]} />
            <meshStandardMaterial color="#d0d0d0" />
          </mesh>
          <mesh geometry={sailGeo} position={[0.05, 0.3, 0]}>
            <meshStandardMaterial color={b.sail} side={THREE.DoubleSide} roughness={0.8} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

export function Ambience() {
  return (
    <group>
      <Crowd />
      <Kiosk position={[-19.5, 0.15, -9.5]} rot={0.35} sign="ÁGUA DE COCO" />
      <Kiosk position={[21, 0.15, -11.5]} rot={-0.4} sign="AÇAÍ" />
      {[-30, -25, -8, -4, 5, 9, 26, 31].map((x, i) => (
        <BeachSpot key={x} position={[x, 0.1, -13.2 - (i % 2) * 1.2]} color={SHIRTS[i % SHIRTS.length]} rot={(i % 3 - 1) * 0.3} />
      ))}
      <Flag position={[-10.6, 0, -6.1]} colors={['#2ec4b6', '#ffd23f']} />
      <Flag position={[10.6, 0, -6.1]} colors={['#ff8a1f', '#2a7fd4']} />
      <Seagulls />
      <Boats />
    </group>
  )
}
