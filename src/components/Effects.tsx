import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { session } from '../game/session'
import { currentWind } from '../game/engine'
import type { GameEvent } from '../game/types'

const N = 90

/** Poeira de areia, faíscas de impacto e explosão do Shark Attack. */
export function Puffs() {
  const ref = useRef<THREE.InstancedMesh>(null)
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const col = useMemo(() => new THREE.Color(), [])
  const parts = useRef(
    Array.from({ length: N }, () => ({ x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0, gravity: 0 })),
  )
  const cursor = useRef(0)

  useEffect(() => {
    const spawn = (n: number, x: number, y: number, o: { color: string; speed: number; up: number; size: number; life: number; gravity: number; spreadZ?: number }) => {
      const mesh = ref.current
      if (!mesh) return
      for (let i = 0; i < n; i++) {
        const p = parts.current[cursor.current]
        cursor.current = (cursor.current + 1) % N
        const a = Math.random() * Math.PI * 2
        const sp = o.speed * (0.4 + Math.random() * 0.8)
        p.x = x; p.y = y; p.z = (Math.random() - 0.5) * (o.spreadZ ?? 0.6)
        p.vx = Math.cos(a) * sp; p.vy = o.up * (0.4 + Math.random() * 0.9); p.vz = Math.sin(a) * sp * 0.5
        p.life = p.max = o.life * (0.6 + Math.random() * 0.6)
        p.size = o.size * (0.6 + Math.random() * 0.8)
        p.gravity = o.gravity
        col.set(o.color).offsetHSL(0, 0, (Math.random() - 0.5) * 0.1)
        mesh.setColorAt((cursor.current + N - 1) % N, col)
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
    const on = (e: GameEvent) => {
      if (e.type === 'land') {
        if (e.kind === 'ball') spawn(14, e.x, 0.1, { color: '#e9cf94', speed: 2.8, up: 3.5 * e.power + 1, size: 0.2, life: 0.8, gravity: 9 })
        else spawn(6, e.x, 0.1, { color: '#e9cf94', speed: 2, up: 1.6, size: 0.16, life: 0.55, gravity: 8 })
      } else if (e.type === 'hit') {
        if (e.power) spawn(22, e.x, e.y, { color: '#ffb347', speed: 7, up: 5, size: 0.17, life: 0.5, gravity: 4 })
        else spawn(6, e.x, e.y, { color: '#ffffff', speed: 2.8, up: 2, size: 0.1, life: 0.35, gravity: 3 })
      } else if (e.type === 'jump') {
        spawn(5, e.x, 0.1, { color: '#e9cf94', speed: 1.8, up: 1.4, size: 0.14, life: 0.5, gravity: 7 })
      }
    }
    session.listeners.add(on)
    return () => { session.listeners.delete(on) }
  }, [col])

  useFrame((_, dtRaw) => {
    const mesh = ref.current
    if (!mesh) return
    const dt = Math.min(dtRaw, 0.05)
    parts.current.forEach((p, i) => {
      if (p.life > 0) {
        p.life -= dt
        p.vy -= p.gravity * dt
        p.x += p.vx * dt; p.y = Math.max(0.03, p.y + p.vy * dt); p.z += p.vz * dt
        p.vx *= 1 - 1.5 * dt
      }
      const k = p.life > 0 ? p.life / p.max : 0
      dummy.position.set(p.x, p.y, p.z)
      dummy.scale.setScalar(Math.max(0.0001, p.size * k))
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, N]} frustumCulled={false}>
      <icosahedronGeometry args={[1, 0]} />
      <meshBasicMaterial color="#ffffff" />
    </instancedMesh>
  )
}

const SAND_N = 320
const LEAF_N = 26

/** Areia e folhas carregadas pelo vento (Altinha). */
export function WindParticles() {
  const pts = useRef<THREE.Points>(null)
  const leaves = useRef<THREE.InstancedMesh>(null)
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const strength = useRef(0)

  const sand = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    const arr = new Float32Array(SAND_N * 3)
    for (let i = 0; i < SAND_N; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 44
      arr[i * 3 + 1] = Math.random() * 7
      arr[i * 3 + 2] = (Math.random() - 0.5) * 10 + 1
    }
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3))
    return geo
  }, [])
  const leafData = useMemo(
    () =>
      Array.from({ length: LEAF_N }, () => ({
        x: (Math.random() - 0.5) * 44, y: 0.5 + Math.random() * 6, z: (Math.random() - 0.5) * 9 + 1,
        r: Math.random() * 6, rs: 2 + Math.random() * 4, sp: 0.7 + Math.random() * 0.8, ph: Math.random() * 6,
      })),
    [],
  )
  useEffect(() => {
    const m = leaves.current
    if (!m) return
    const c = new THREE.Color()
    const pal = ['#4caf50', '#8bc34a', '#c0a030', '#e08a2c', '#2e8b3a']
    for (let i = 0; i < LEAF_N; i++) { c.set(pal[i % pal.length]); m.setColorAt(i, c) }
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }, [])

  useFrame((s, dtRaw) => {
    const g = session.g
    if (!g) return
    const dt = Math.min(dtRaw, 0.05)
    const t = s.clock.elapsedTime
    const ax = currentWind(g)
    const target = g.mode.startsWith('altinha') && g.wind.level > 0 ? Math.min(1, 0.35 + g.wind.level * 0.15) : 0
    strength.current += (target - strength.current) * Math.min(1, 1.5 * dt)
    const st = strength.current
    const vx = ax * 2.4
    const pos = sand.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < SAND_N; i++) {
      let x = pos.getX(i) + vx * dt * (0.6 + (i % 7) * 0.12)
      let y = pos.getY(i) + Math.sin(t * 2 + i) * 0.4 * dt
      if (x > 22) x -= 44
      if (x < -22) x += 44
      if (y > 7.5) y = 0.2
      pos.setXYZ(i, x, y, pos.getZ(i))
    }
    pos.needsUpdate = true
    if (pts.current) {
      const m = pts.current.material as THREE.PointsMaterial
      m.opacity = 0.85 * st
      pts.current.visible = st > 0.01
    }
    const m = leaves.current
    if (m) {
      m.visible = st > 0.01
      leafData.forEach((l, i) => {
        l.x += vx * 0.9 * l.sp * dt
        l.y += Math.sin(t * 1.5 + l.ph) * 0.8 * dt - 0.15 * dt
        l.r += l.rs * dt
        if (l.x > 22) l.x -= 44
        if (l.x < -22) l.x += 44
        if (l.y < 0.15) l.y = 6.5
        dummy.position.set(l.x, l.y, l.z)
        dummy.rotation.set(l.r, l.r * 0.7, l.r * 1.3)
        dummy.scale.setScalar(st)
        dummy.updateMatrix()
        m.setMatrixAt(i, dummy.matrix)
      })
      m.instanceMatrix.needsUpdate = true
    }
  })

  return (
    <>
      <points ref={pts} geometry={sand} frustumCulled={false}>
        <pointsMaterial color="#f3dca0" size={0.11} sizeAttenuation transparent opacity={0} depthWrite={false} />
      </points>
      <instancedMesh ref={leaves} args={[undefined, undefined, LEAF_N]} frustumCulled={false}>
        <planeGeometry args={[0.34, 0.18]} />
        <meshStandardMaterial side={THREE.DoubleSide} flatShading />
      </instancedMesh>
    </>
  )
}
