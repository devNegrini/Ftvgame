import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { session } from '../game/session'
import { teamDir } from '../game/geom'
import { currentWind } from '../game/engine'
import type { GameEvent } from '../game/types'
import { makeDustPuff, makeMarks, makeRing, makeSoftDot } from '../game/proctex'

const N = 300
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const zero = new THREE.Matrix4().makeScale(0, 0, 0)

/** Poeira de areia, faíscas de impacto e explosão do Shark Attack (partículas suaves). */
export function Puffs() {
  const ref = useRef<THREE.InstancedMesh>(null)
  /** faíscas e clarão do impacto: brilho aditivo (a poeira usa mistura normal) */
  const glowRef = useRef<THREE.InstancedMesh>(null)
  const dot = useMemo(makeSoftDot, [])
  const glowAlpha = useMemo(() => new THREE.InstancedBufferAttribute(new Float32Array(N), 1), [])
  const dust = useMemo(makeDustPuff, [])
  /** opacidade por partícula: nuvens grandes translúcidas que se desfazem; grãos e faíscas sólidos */
  const alphaAttr = useMemo(() => new THREE.InstancedBufferAttribute(new Float32Array(N), 1), [])
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const col = useMemo(() => new THREE.Color(), [])
  const { camera } = useThree()
  const parts = useRef(
    Array.from({ length: N }, () => ({ x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0, gravity: 0, drag: 1.5, grow: 0, alpha: 1, cloud: false, glow: false })),
  )
  const cursor = useRef(0)
  type SpawnOpt = { color: string; speed: number; up: number; size: number; life: number; gravity: number; spreadZ?: number; drag?: number; grow?: number; dirX?: number; dirZ?: number; alpha?: number; glow?: boolean }
  const spawnRef = useRef<((n: number, x: number, y: number, o: SpawnOpt, z?: number) => void) | null>(null)
  /** passadas: fase da corrida e velocidade anterior de cada jogador (poeira dos pés e da freada) */
  const feet = useRef(Array.from({ length: 12 }, () => ({ last: 0, sp: 0, skid: 0, air: [false, false] })))

  useEffect(() => {
    type Opt = SpawnOpt
    const spawn = (n: number, x: number, y: number, o: Opt, z = 0) => {
      const mesh = o.glow ? glowRef.current : ref.current
      if (!mesh) return
      for (let i = 0; i < n; i++) {
        const idx = cursor.current
        const p = parts.current[idx]
        cursor.current = (cursor.current + 1) % N
        const a = Math.random() * Math.PI * 2
        const sp = o.speed * (0.4 + Math.random() * 0.8)
        p.x = x; p.y = y; p.z = z + (Math.random() - 0.5) * (o.spreadZ ?? 0.6)
        p.vx = Math.cos(a) * sp + (o.dirX ?? 0); p.vy = o.up * (0.4 + Math.random() * 0.9); p.vz = Math.sin(a) * sp * 0.6 + (o.dirZ ?? 0)
        p.life = p.max = o.life * (0.6 + Math.random() * 0.6)
        p.size = o.size * (0.6 + Math.random() * 0.8)
        p.gravity = o.gravity
        p.drag = o.drag ?? 1.5
        p.grow = o.grow ?? 0
        p.glow = !!o.glow
        p.cloud = !p.glow && o.size >= 0.2
        p.alpha = o.alpha ?? (p.cloud ? 0.42 : 1)
        col.set(o.color).offsetHSL(0, 0, (Math.random() - 0.5) * 0.12)
        mesh.setColorAt(idx, col)
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
    spawnRef.current = spawn
    const on = (e: GameEvent) => {
      if (e.type === 'land') {
        if (e.kind === 'ball') {
          // espirro de grãos + nuvem de poeira que cresce e assenta
          spawn(26, e.x, 0.12, { color: '#e2c58c', speed: 3.4 * e.power + 1, up: 4.5 * e.power + 1.2, size: 0.07, life: 0.8, gravity: 14, drag: 0.6 }, e.z)
          spawn(10, e.x, 0.15, { color: '#f0dcae', speed: 1.4, up: 0.7, size: 0.35 * (0.6 + e.power), life: 1.3, gravity: 0.4, drag: 2.2, grow: 0.9 }, e.z)
        } else {
          spawn(10, e.x, 0.08, { color: '#e2c58c', speed: 2, up: 1.8, size: 0.06, life: 0.6, gravity: 12, drag: 0.8 }, e.z)
          spawn(5, e.x, 0.1, { color: '#f0dcae', speed: 1.1, up: 0.4, size: 0.28, life: 1.0, gravity: 0.3, drag: 2.5, grow: 0.8 }, e.z)
        }
      } else if (e.type === 'hit') {
        if (e.power) {
          spawn(34, e.x, e.y, { color: '#ffc061', speed: 8, up: 4, size: 0.09, life: 0.45, gravity: 6, drag: 2, glow: true }, e.z)
          spawn(8, e.x, e.y, { color: '#ffe7b0', speed: 1.5, up: 0.5, size: 0.4, life: 0.35, gravity: 0, drag: 3, grow: 2.5, alpha: 0.45, glow: true }, e.z)
        } else {
          spawn(9, e.x, e.y, { color: '#ffffff', speed: 2.6, up: 1.6, size: 0.06, life: 0.3, gravity: 3, drag: 2.5, glow: true }, e.z)
        }
      } else if (e.type === 'serve') {
        // chute no montinho: a areia do monte voa para frente
        const d = teamDir(session.g?.players[e.player]?.team ?? 0)
        spawn(30, e.x, 0.15, { color: '#e2c58c', speed: 2.6, up: 3.2, size: 0.07, life: 0.7, gravity: 12, drag: 0.8, dirX: d * 2.5 }, e.z)
        spawn(8, e.x, 0.15, { color: '#f0dcae', speed: 1.2, up: 0.6, size: 0.3, life: 1.1, gravity: 0.3, drag: 2.2, grow: 0.9 }, e.z)
      } else if (e.type === 'jump') {
        spawn(9, e.x, 0.06, { color: '#e2c58c', speed: 1.8, up: 1.4, size: 0.06, life: 0.5, gravity: 10, drag: 1 }, e.z)
        spawn(4, e.x, 0.1, { color: '#f0dcae', speed: 0.9, up: 0.3, size: 0.25, life: 0.8, gravity: 0.3, drag: 2.5, grow: 0.8 }, e.z)
      }
    }
    session.listeners.add(on)
    return () => { session.listeners.delete(on) }
  }, [col])

  useFrame((_, dtRaw) => {
    const mesh = ref.current
    if (!mesh) return
    const dt = Math.min(dtRaw, 0.05)
    // areia levantada pelos pés: grãos jogados para trás a cada passada rápida e uma
    // nuvem baixa quando o jogador freia/muda de direção de repente
    const g = session.g
    const spawn = spawnRef.current
    if (g && spawn) {
      g.players.forEach((p, k) => {
        const f = feet.current[k]
        if (!f) return
        const sp = Math.hypot(p.vx, p.vz)
        const ph = p.anim.phase
        const gait = p.anim.gait, push = !session.remote ? gait.foot.findIndex((q, i) => q.air && !f.air[i]) : -1
        const kick = session.remote ? Math.floor(ph / Math.PI) !== Math.floor(f.last / Math.PI) : push >= 0
        f.air[0] = gait.foot[0].air; f.air[1] = gait.foot[1].air
        if (p.onGround && sp > 2.4 && kick) {
          const nx = p.vx / sp, nz = p.vz / sp, px = push >= 0 ? gait.foot[push].fx : p.x - nx * 0.15, pz = push >= 0 ? gait.foot[push].fz : p.z - nz * 0.15
          const k2 = clamp01((sp - 2.4) / 3.4)
          spawn(4 + Math.round(4 * k2), px, 0.05, { color: '#e2c58c', speed: 0.6, up: 1.3 + k2, size: 0.045, life: 0.45, gravity: 11, drag: 1.2, spreadZ: 0.15, dirX: -nx * (1.2 + k2), dirZ: -nz * (1.2 + k2) }, pz)
          if (sp > 4.5) spawn(1, px, 0.08, { color: '#f0dcae', speed: 0.4, up: 0.35, size: 0.2, life: 0.6, gravity: 0.3, drag: 2.6, grow: 1, alpha: 0.26, spreadZ: 0.1, dirX: -nx * 0.7, dirZ: -nz * 0.7 }, pz)
        }
        f.skid = Math.max(0, f.skid - dt)
        if (p.onGround && f.sp - sp > 9 * dt * 2.2 && f.sp > 4 && f.skid <= 0) {
          f.skid = 0.35
          spawn(4, p.x, 0.08, { color: '#f0dcae', speed: 0.9, up: 0.35, size: 0.2, life: 0.9, gravity: 0.2, drag: 2.6, grow: 0.9, spreadZ: 0.3 }, p.z)
          spawn(6, p.x, 0.06, { color: '#e2c58c', speed: 2.2, up: 1.1, size: 0.05, life: 0.45, gravity: 11, drag: 1 }, p.z)
        }
        f.last = ph
        f.sp = sp
      })
    }
    const glow = glowRef.current
    dummy.quaternion.copy(camera.quaternion)
    parts.current.forEach((p, i) => {
      if (p.life > 0) {
        p.life -= dt
        p.vy -= p.gravity * dt
        p.x += p.vx * dt; p.y = Math.max(0.03, p.y + p.vy * dt); p.z += p.vz * dt
        p.vx *= 1 - p.drag * dt; p.vz *= 1 - p.drag * dt
        p.size += p.grow * p.size * dt
      }
      const k = p.life > 0 ? p.life / p.max : 0
      dummy.position.set(p.x, p.y, p.z)
      // nuvem: cresce e some aos poucos (entra rápido, apaga devagar); grão: encolhe e apaga no fim
      dummy.scale.setScalar(Math.max(0.0001, p.cloud ? p.size : p.size * Math.sqrt(k)))
      const a = p.alpha * (p.cloud ? Math.min(1, (1 - k) * 6) * k : Math.min(1, k * 4))
      dummy.updateMatrix()
      // cada partícula vive em uma das duas malhas; na outra fica com escala zero
      const own = p.glow ? glow : mesh, other = p.glow ? mesh : glow
      if (other) other.setMatrixAt(i, zero)
      if (own) own.setMatrixAt(i, dummy.matrix)
      ;(p.glow ? glowAlpha : alphaAttr).setX(i, a)
    })
    mesh.instanceMatrix.needsUpdate = true
    alphaAttr.needsUpdate = true
    if (glow) { glow.instanceMatrix.needsUpdate = true; glowAlpha.needsUpdate = true }
  })

  const alphaPatch = (sh: THREE.WebGLProgramParametersWithUniforms) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aAlpha; varying float vAlpha;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlpha = aAlpha;')
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vAlpha;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vAlpha;')
  }
  return (
    <>
    <instancedMesh ref={glowRef} args={[undefined, undefined, N]} frustumCulled={false} renderOrder={13}>
      <planeGeometry args={[2, 2]} onUpdate={(g: THREE.PlaneGeometry) => g.setAttribute('aAlpha', glowAlpha)} />
      <meshBasicMaterial map={dot} transparent depthWrite={false} toneMapped={false} blending={THREE.AdditiveBlending} onBeforeCompile={alphaPatch} />
    </instancedMesh>
    <instancedMesh ref={ref} args={[undefined, undefined, N]} frustumCulled={false} renderOrder={12}>
      <planeGeometry args={[2, 2]} onUpdate={(g: THREE.PlaneGeometry) => g.setAttribute('aAlpha', alphaAttr)} />
      <meshBasicMaterial map={dust} transparent depthWrite={false} onBeforeCompile={alphaPatch} />
    </instancedMesh>
    </>
  )
}

/** Ondas de choque nos toques (anel que expande e some). */
export function HitRings() {
  const ringTex = useMemo(makeRing, [])
  const { camera } = useThree()
  const pool = useRef<{ mesh: THREE.Mesh | null; t: number; max: number; size: number }[]>(
    Array.from({ length: 8 }, () => ({ mesh: null, t: 0, max: 1, size: 1 })),
  )
  const cur = useRef(0)
  useEffect(() => {
    const on = (e: GameEvent) => {
      if (e.type !== 'hit' && !(e.type === 'land' && e.kind === 'ball')) return
      const r = pool.current[cur.current]
      cur.current = (cur.current + 1) % pool.current.length
      if (!r.mesh) return
      const strong = e.type === 'hit' && e.power > 0
      r.t = r.max = strong ? 0.4 : 0.28
      r.size = strong ? 2.6 : e.type === 'land' ? 1.4 : 1.0
      r.mesh.position.set(e.x, e.type === 'land' ? 0.05 : e.y, e.z + 0.05)
      const m = r.mesh.material as THREE.MeshBasicMaterial
      m.color.set(strong ? '#ffb347' : e.type === 'land' ? '#f3e0b0' : '#ffffff')
      r.mesh.userData.flat = e.type === 'land'
    }
    session.listeners.add(on)
    return () => { session.listeners.delete(on) }
  }, [])
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    for (const r of pool.current) {
      const m = r.mesh
      if (!m) continue
      r.t -= dt
      const k = Math.max(0, r.t / r.max)
      m.visible = k > 0
      if (!m.visible) continue
      const s = r.size * (0.25 + (1 - k) * 0.9)
      m.scale.set(s, s, s)
      if (m.userData.flat) m.rotation.set(-Math.PI / 2, 0, 0)
      else m.quaternion.copy(camera.quaternion)
      ;(m.material as THREE.MeshBasicMaterial).opacity = k * k
    }
  })
  return (
    <>
      {pool.current.map((r, i) => (
        <mesh key={i} ref={(m) => { r.mesh = m }} visible={false} renderOrder={13}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial map={ringTex} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
    </>
  )
}

const MARK_N = 300

/** Marcas na areia: cratera onde a bola cai e pegadas dos jogadores (somem aos poucos). */
export function SandMarks() {
  const ref = useRef<THREE.InstancedMesh>(null)
  const atlas = useMemo(makeMarks, [])
  const fade = useMemo(() => new THREE.InstancedBufferAttribute(new Float32Array(MARK_N), 1), [])
  const tile = useMemo(() => new THREE.InstancedBufferAttribute(new Float32Array(MARK_N), 1), [])
  const life = useRef(new Float32Array(MARK_N))
  const maxLife = useRef(new Float32Array(MARK_N).fill(1))
  const cur = useRef(0)
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const step = useRef(Array.from({ length: 12 }, () => ({ last: 0, plant: [false, false], x: 0, z: 0 })))
  const mat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    uniforms: { map: { value: atlas } },
    vertexShader: `
      attribute float aFade; attribute float aTile; varying vec2 vUv; varying float vFade;
      void main(){ vUv = vec2((uv.x + aTile) / 3.0, uv.y); vFade = aFade;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D map; varying vec2 vUv; varying float vFade;
      void main(){ vec4 c = texture2D(map, vUv); gl_FragColor = vec4(c.rgb, c.a * vFade);
        #include <colorspace_fragment>
      }`,
  }), [atlas])

  useEffect(() => {
    const g = ref.current!.geometry
    g.setAttribute('aFade', fade)
    g.setAttribute('aTile', tile)
  }, [fade, tile])

  const place = (x: number, z: number, size: number, rot: number, kind: 0 | 1 | 2, sec: number) => {
    const mesh = ref.current
    if (!mesh) return
    const i = cur.current
    cur.current = (cur.current + 1) % MARK_N
    dummy.position.set(x, 0.02, z)
    dummy.rotation.set(-Math.PI / 2, 0, rot)
    dummy.scale.set(size, kind === 1 ? size * 0.5 : kind === 2 ? size * 0.8 : size, 1)
    dummy.updateMatrix()
    mesh.setMatrixAt(i, dummy.matrix)
    mesh.instanceMatrix.needsUpdate = true
    tile.setX(i, kind)
    tile.needsUpdate = true
    life.current[i] = maxLife.current[i] = sec
  }

  useEffect(() => {
    const on = (e: GameEvent) => {
      if (e.type === 'land' && e.kind === 'ball') place(e.x, e.z, 0.75 + 0.45 * e.power, Math.random() * 6, 0, 14)
      else if (e.type === 'ready') {
        // novo ponto: a areia "é varrida" mais rápido
        for (let i = 0; i < MARK_N; i++) life.current[i] = Math.min(life.current[i], 2)
      }
    }
    session.listeners.add(on)
    return () => { session.listeners.delete(on) }
  })

  useFrame((_, dtRaw) => {
    const g = session.g
    const dt = Math.min(dtRaw, 0.05)
    if (g) {
      // pegadas: uma a cada meia passada, no pé que está no chão
      g.players.forEach((p, k) => {
        const st = step.current[k]
        const ph = p.anim.phase
        const sp = Math.hypot(p.vx, p.vz)
        // cada pé marca onde pisou (passo do motor); no online só chega a fase da corrida
        const gait = p.anim.gait
        if (!session.remote) for (let i = 0; i < 2; i++) {
          const f = gait.foot[i], down = f.w > 0.5 && !f.air && f.adj < 0
          if (down && !st.plant[i]) place(f.x + Math.sin(f.yaw) * 0.05, f.z + Math.cos(f.yaw) * 0.05, 0.36, f.yaw - Math.PI / 2, 1, 8)
          st.plant[i] = down
        }
        // corpo escorregando na areia (mergulho, carrinho, queda do Shark): sulco contínuo
        const pel = p.anim.c.pelvis
        if (p.onGround && pel.y < 0.5 && Math.hypot(pel.x - st.x, pel.z - st.z) > 0.2) {
          const d = Math.hypot(pel.x - st.x, pel.z - st.z)
          if (d < 0.8 && sp > 0.35) place((pel.x + st.x) / 2, (pel.z + st.z) / 2, 0.62, Math.atan2(-(pel.z - st.z), pel.x - st.x), 2, 13)
          st.x = pel.x; st.z = pel.z
        } else if (pel.y >= 0.5) { st.x = pel.x; st.z = pel.z }
        if (session.remote && p.onGround && sp > 1.2 && Math.floor(ph / Math.PI) !== Math.floor(st.last / Math.PI)) {
          const side = Math.floor(ph / Math.PI) % 2 ? 1 : -1
          const dir = Math.atan2(-p.vz, p.vx)
          const nx = p.vx / sp, nz = p.vz / sp
          place(p.x + nx * 0.12 - nz * side * 0.1, p.z + nz * 0.12 + nx * side * 0.1, 0.34, dir, 1, 9)
        }
        st.last = ph
      })
    }
    let dirty = false
    for (let i = 0; i < MARK_N; i++) {
      if (life.current[i] > 0) {
        life.current[i] -= dt
        fade.setX(i, Math.max(0, Math.min(1, life.current[i] / Math.min(4, maxLife.current[i]))))
        dirty = true
      }
    }
    if (dirty) fade.needsUpdate = true
  })

  return (
    <instancedMesh ref={ref} args={[undefined, mat, MARK_N]} frustumCulled={false} renderOrder={1}>
      <planeGeometry args={[1, 1]} />
    </instancedMesh>
  )
}

const SAND_N = 320
const LEAF_N = 26

/** Areia e folhas carregadas pelo vento (praias com vento). */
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
    const lvl = currentWind(g)
    const target = lvl > 0.4 ? Math.min(1, 0.25 + lvl * 0.18) : 0
    strength.current += (target - strength.current) * Math.min(1, 1.5 * dt)
    const st = strength.current
    const vx = Math.cos(g.wind.dir) * lvl * 1.8
    const vz = Math.sin(g.wind.dir) * lvl * 1.8
    const pos = sand.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < SAND_N; i++) {
      const k = 0.6 + (i % 7) * 0.12
      let x = pos.getX(i) + vx * dt * k
      let y = pos.getY(i) + Math.sin(t * 2 + i) * 0.4 * dt
      let z = pos.getZ(i) + vz * dt * k
      if (x > 22) x -= 44
      if (x < -22) x += 44
      if (z > 8) z -= 14
      if (z < -6) z += 14
      if (y > 7.5) y = 0.2
      pos.setXYZ(i, x, y, z)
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
        l.z += vz * 0.9 * l.sp * dt
        if (l.z > 8) l.z -= 14
        if (l.z < -6) l.z += 14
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
