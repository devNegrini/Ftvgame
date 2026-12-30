/**
 * Ginásio (arena coberta com quadra de areia).
 *
 * Piso de madeira em tábuas, caixa de areia com borda acolchoada, arquibancadas de concreto
 * com cadeiras e torcida realista (impostores renderizados no Blender a partir de humanos
 * MPFB: sentados, de pé e comemorando), placas de LED, telão com placar ao vivo, treliças e
 * refletores, e reflexos de ambiente (IBL). As medidas (GYM) são usadas pela câmera no Scene.tsx.
 */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { COURT, TEAMS } from '../game/constants'
import { session } from '../game/session'
import { useHud } from '../game/store'
import { ARENAS, arenaById } from '../game/arenas'
import { charById } from '../game/characters'
import type { GameEvent } from '../game/types'
import { FAN_GLSL } from '../game/fanShader'
import { addSandDetail } from '../game/sandDetail'
import { makeAcoustic, makeConcrete, makeLedBoard, makePadding, makeParquet, makeSand } from '../game/proctex'

/** medidas do salão (m): x = comprimento, z = largura (câmera de TV fica do lado +z) */
export const GYM = { x0: -32, x1: 32, z0: -24, z1: 34, h: 16 }
const SAND = { w: COURT.halfW * 2 + 9, d: COURT.halfD * 2 + 7 }
const STEP_D = 0.9, STEP_H = 0.5

interface BleacherDef { pos: [number, number, number]; rotY: number; width: number; rows: number; seed: number }
const BLEACHERS: BleacherDef[] = [
  { pos: [0, 0, -SAND.d / 2 - 3], rotY: 0, width: 40, rows: 9, seed: 3 },
  { pos: [-SAND.w / 2 - 4, 0, 0], rotY: Math.PI / 2, width: 24, rows: 7, seed: 7 },
  { pos: [SAND.w / 2 + 4, 0, 0], rotY: -Math.PI / 2, width: 24, rows: 7, seed: 11 },
]

function rng(seed: number) {
  let s = seed * 9973
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
}

/** posições das cadeiras de todas as arquibancadas (mundo) */
function seats() {
  const out: { p: THREE.Vector3; rotY: number; row: number; occupied: boolean; team: number; v: number; seed: number }[] = []
  for (const b of BLEACHERS) {
    const r = rng(b.seed)
    const m = new THREE.Matrix4().makeRotationY(b.rotY).setPosition(...b.pos)
    for (let row = 0; row < b.rows; row++) {
      for (let x = -b.width / 2 + 0.55; x < b.width / 2 - 0.4; x += 0.62) {
        if (Math.abs(x) < 0.9 && b.rotY === 0) continue // corredor central
        const p = new THREE.Vector3(x, (row + 1) * STEP_H, -row * STEP_D - 0.55).applyMatrix4(m)
        out.push({ p, rotY: b.rotY, row, occupied: r() > 0.22, team: p.x < 0 ? 0 : 1, v: Math.floor(r() * 12), seed: r() })
      }
    }
  }
  return out
}

/* ------------------------------ arquibancadas ------------------------------ */
function Bleachers({ concrete }: { concrete: { map: THREE.Texture; normalMap: THREE.Texture } }) {
  return (
    <group>
      {BLEACHERS.map((b, k) => (
        <group key={k} position={b.pos} rotation={[0, b.rotY, 0]}>
          {Array.from({ length: b.rows }, (_, r) => (
            <mesh key={r} position={[0, ((r + 1) * STEP_H) / 2, -r * STEP_D - STEP_D / 2]} receiveShadow castShadow>
              <boxGeometry args={[b.width, (r + 1) * STEP_H, STEP_D]} />
              <meshStandardMaterial map={concrete.map} normalMap={concrete.normalMap} color={r % 2 ? '#d9dbe0' : '#c8cbd2'} roughness={0.9} />
            </mesh>
          ))}
          {/* guarda-corpo na frente */}
          <mesh position={[0, 1.05, 0.2]}>
            <boxGeometry args={[b.width, 0.05, 0.05]} />
            <meshStandardMaterial color="#c7ccd3" metalness={0.8} roughness={0.3} />
          </mesh>
          {Array.from({ length: Math.floor(b.width / 2.5) + 1 }, (_, i) => (
            <mesh key={i} position={[-b.width / 2 + i * 2.5, 0.55, 0.2]}>
              <cylinderGeometry args={[0.025, 0.025, 1.1, 6]} />
              <meshStandardMaterial color="#c7ccd3" metalness={0.8} roughness={0.3} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  )
}

/** cadeiras plásticas instanciadas (assento + encosto) */
function Seats({ list }: { list: ReturnType<typeof seats> }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const geo = useMemo(() => {
    const seat = new THREE.BoxGeometry(0.46, 0.06, 0.42).translate(0, 0.02, 0.05)
    const back = new THREE.BoxGeometry(0.46, 0.42, 0.05).translate(0, 0.24, -0.15)
    const g = new THREE.BufferGeometry()
    // junta as duas caixas
    const pos: number[] = [], nor: number[] = [], idx: number[] = []
    let off = 0
    for (const b of [seat, back]) {
      const p = b.attributes.position.array, n = b.attributes.normal.array, ix = b.index!.array
      pos.push(...p); nor.push(...n)
      for (let i = 0; i < ix.length; i++) idx.push(ix[i] + off)
      off += b.attributes.position.count
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    g.setIndex(idx)
    return g
  }, [])
  useEffect(() => {
    const m = ref.current!
    const o = new THREE.Object3D()
    const c = new THREE.Color()
    list.forEach((s, i) => {
      o.position.copy(s.p)
      o.rotation.set(0, s.rotY, 0)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
      m.setColorAt(i, c.set(s.p.x < 0 ? '#1f5fd1' : '#f07a1a').offsetHSL(0, 0, (s.row % 2) * 0.04))
    })
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }, [list])
  return (
    <instancedMesh ref={ref} args={[geo, undefined, list.length]} receiveShadow>
      <meshStandardMaterial roughness={0.45} />
    </instancedMesh>
  )
}

/* -------------------------- torcida (impostores) -------------------------- */
function Crowd({ list }: { list: ReturnType<typeof seats> }) {
  const fans = useMemo(() => list.filter((s) => s.occupied), [list])
  const atlas = useMemo(() => {
    const t = new THREE.TextureLoader().load('./torcida/atlas.webp')
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    return t
  }, [])
  const geo = useMemo(() => {
    const base = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0)
    const g = new THREE.InstancedBufferGeometry()
    g.index = base.index
    g.setAttribute('position', base.attributes.position)
    g.setAttribute('uv', base.attributes.uv)
    const P = new Float32Array(fans.length * 3), V = new Float32Array(fans.length), S = new Float32Array(fans.length), T = new Float32Array(fans.length)
    fans.forEach((f, i) => { P[i * 3] = f.p.x; P[i * 3 + 1] = f.p.y; P[i * 3 + 2] = f.p.z; V[i] = f.v; S[i] = f.seed; T[i] = f.team })
    g.setAttribute('aPos', new THREE.InstancedBufferAttribute(P, 3))
    g.setAttribute('aVar', new THREE.InstancedBufferAttribute(V, 1))
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(S, 1))
    g.setAttribute('aTeam', new THREE.InstancedBufferAttribute(T, 1))
    g.instanceCount = fans.length
    return g
  }, [fans])
  const mat = useMemo(() => new THREE.ShaderMaterial({
    fog: true,
    transparent: false,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      map: { value: null }, uTime: { value: 0 }, uCheer: { value: new THREE.Vector2(-99, -99) }, uWave: { value: -99 },
      uTint: { value: new THREE.Color('#fff4e6') },
    }]),
    vertexShader: `
      attribute vec3 aPos; attribute float aVar; attribute float aSeed; attribute float aTeam;
      uniform float uTime; uniform vec2 uCheer; uniform float uWave;
      varying vec2 vUv; varying float vShade; varying vec4 vFan;
      #include <fog_pars_vertex>
      void main(){
        float t0 = aTeam < 0.5 ? uCheer.x : uCheer.y;
        float age = uTime - t0 - aSeed * 0.35;
        float k = (age > 0.0 && age < 2.6) ? 1.0 : 0.0;
        float wage = uTime - uWave - aSeed * 0.5;             // cortada: parte da torcida levanta
        float w = (wage > 0.0 && wage < 1.2 && aSeed > 0.55) ? 1.0 : 0.0;
        float frame = 0.0;                                    // 0 sentado, 1 em pé, 2 comemorando
        if (k > 0.5) frame = fract(age * 1.4 + aSeed * 3.0) > 0.45 ? 2.0 : 1.0;
        else if (w > 0.5) frame = 1.0;
        float hop = k * abs(sin(age * 7.5 + aSeed * 6.0)) * 0.16;
        float s = 0.92 + 0.14 * fract(aSeed * 13.7);
        float base = frame < 0.5 ? -1.02 : -0.08;
        vec3 toCam = cameraPosition - aPos; toCam.y = 0.0;
        vec3 fwd = normalize(toCam);
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
        float sway = frame < 0.5 ? sin(uTime * 1.3 + aSeed * 40.0) * 0.012 : 0.0;
        vec3 wp = aPos + right * (position.x * 1.05 * s + sway) + vec3(0.0, (position.y * 2.1 + base) * s + hop, 0.0) - fwd * 0.05;
        vUv = vec2((aVar + uv.x) / 12.0, (2.0 - frame + uv.y) / 3.0);
        vShade = 0.86 + 0.14 * fract(aSeed * 7.3);
        vFan = vec4(aVar, aSeed, aTeam, position.y);
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D map; uniform vec3 uTint; varying vec2 vUv; varying float vShade; varying vec4 vFan;
      #include <fog_pars_fragment>
      ${FAN_GLSL}
      void main(){
        vec4 c = texture2D(map, vUv);
        if (c.a < 0.5) discard;
        // torcida organizada: a maioria com a cor da dupla do seu lado, o resto com a roupa que tiver
        float v = floor(vFan.x + 0.5);
        vec3 time = vFan.z < 0.5 ? vec3(0.03, 0.17, 0.72) : vec3(0.95, 0.24, 0.02);
        vec3 tint = fract(vFan.y * 5.9) < 0.62 ? time : fanColor(vFan.y * 7.13);
        if (vFan.w > fanWaist(v) - 0.01) c.rgb = fanShirt(c.rgb, v, vFan.w, tint, step(0.55, fract(vFan.y * 3.7)));
        gl_FragColor = vec4(c.rgb * uTint * vShade, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }), [])
  useEffect(() => { mat.uniforms.map.value = atlas }, [mat, atlas])
  // a torcida pega a cor da luz do ginásio (fria no Planalto, quente nas Gerais)
  const arenaId = useHud((s) => s.arena)
  useEffect(() => {
    const gl = (arenaById(arenaId).gym ?? ARENAS.find((a) => a.gym)!.gym!).light
    ;(mat.uniforms.uTint.value as THREE.Color).set('#fff4e6').lerp(new THREE.Color(gl), 1)
  }, [mat, arenaId])
  useEffect(() => {
    const on = (e: GameEvent) => {
      const now = mat.uniforms.uTime.value as number
      if (e.type === 'point') {
        const v = mat.uniforms.uCheer.value as THREE.Vector2
        if (e.winner === 0) v.x = now; else v.y = now
      } else if (e.type === 'hit' && e.power) mat.uniforms.uWave.value = now
    }
    session.listeners.add(on)
    return () => { session.listeners.delete(on) }
  }, [mat])
  useFrame((s) => {
    const now = mat.uniforms.uTime.value = s.clock.elapsedTime
    // fim de jogo: o lado de quem venceu não para de pular
    const g = session.g
    if (g && !g.demo && g.phase === 'over' && g.matchWinner !== null) {
      const v = mat.uniforms.uCheer.value as THREE.Vector2, k = g.matchWinner === 0 ? 'x' : 'y'
      if (now - v[k] > 2.5 || now < v[k]) v[k] = now
    }
  })
  return <mesh geometry={geo} material={mat} frustumCulled={false} />
}

/** flashes de câmera na arquibancada: piscam em alguns lugares no ataque forte, no ponto e no fim do jogo */
function CameraFlashes({ list }: { list: ReturnType<typeof seats> }) {
  const geo = useMemo(() => {
    const fans = list.filter((s, i) => s.occupied && i % 4 === 0)
    const g = new THREE.BufferGeometry(), P = new Float32Array(fans.length * 3), S = new Float32Array(fans.length)
    fans.forEach((f, i) => { P[i * 3] = f.p.x; P[i * 3 + 1] = f.p.y + 0.55; P[i * 3 + 2] = f.p.z; S[i] = f.seed })
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(S, 1))
    return g
  }, [list])
  const mat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { uT: { value: 0 }, uAmt: { value: 0 }, uH: { value: 800 } },
    vertexShader: `attribute float aSeed; uniform float uT; uniform float uAmt; uniform float uH; varying float vK;
      void main(){
        float cyc = uT * (0.9 + aSeed * 0.8) + aSeed * 57.0, n = floor(cyc), f = fract(cyc);
        float on = step(1.0 - uAmt, fract(sin(n * 12.9 + aSeed * 78.2) * 43758.5));
        vK = on * exp(-f * 9.0);
        vec4 mv = viewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv; gl_PointSize = vK > 0.02 ? uH * 2.1 / -mv.z * (0.6 + 0.6 * vK) : 0.0;
      }`,
    fragmentShader: `varying float vK;
      void main(){ vec2 p = gl_PointCoord * 2.0 - 1.0; float d = length(p); if (d > 1.0) discard;
        float star = max(0.0, 1.0 - abs(p.x) * 14.0) + max(0.0, 1.0 - abs(p.y) * 14.0);
        float a = (exp(-d * d * 14.0) * 2.4 + star * (1.0 - d) * 0.5) * vK;
        gl_FragColor = vec4(vec3(0.92, 0.96, 1.0) * a, a); }`,
  }), [])
  const amt = useRef(0)
  useEffect(() => {
    const on = (e: GameEvent) => {
      if (e.type === 'over') amt.current = 1.6
      else if (e.type === 'point') amt.current = Math.max(amt.current, 0.55)
      else if (e.type === 'hit' && e.power) amt.current = Math.max(amt.current, 0.4)
    }
    session.listeners.add(on)
    return () => { session.listeners.delete(on) }
  }, [])
  useFrame((s, dt) => {
    amt.current = Math.max(0, amt.current - Math.min(dt, 0.05) * (amt.current > 0.6 ? 0.12 : 0.35))
    mat.uniforms.uT.value = s.clock.elapsedTime; mat.uniforms.uH.value = s.size.height * s.viewport.dpr
    mat.uniforms.uAmt.value = Math.min(0.5, 0.012 + amt.current * 0.4)
  })
  return <points geometry={geo} material={mat} frustumCulled={false} renderOrder={5} />
}

/* ------------------------------ LED e telão ------------------------------ */
const ADS = [
  { text: 'FUTEVÔLEI 3D', bg: '#0a3d91', fg: '#ffd23f' },
  { text: 'ÁGUA DE COCO', bg: '#0b6e4f', fg: '#ffffff' },
  { text: 'SHARK ATTACK', bg: '#9b1c1c', fg: '#ffffff' },
  { text: 'AÇAÍ DA PRAIA', bg: '#5b1a8c', fg: '#ffe7ff' },
  { text: 'ARENA COPACABANA', bg: '#1a1a1a', fg: '#7fe3ff' },
  { text: 'PROTETOR SOLAR', bg: '#e0a100', fg: '#1a1a1a' },
]

function LedBoards() {
  // a placa da casa mostra o nome do ginásio atual (antes dizia "ARENA COPACABANA" em todos)
  const nome = arenaById(useHud((s) => s.arena)).nome.toUpperCase()
  const shark = useHud((s) => s.shark) // carreira antes de 2002: o golpe da placa ainda não existe
  const tex = useMemo(() => makeLedBoard(ADS.map((a) => (a.text === 'ARENA COPACABANA' ? { ...a, text: nome } : a.text === 'SHARK ATTACK' && !shark ? { ...a, text: 'PEITO E CABEÇA' } : a))), [nome, shark])
  const boards = useMemo(() => {
    const zb = -SAND.d / 2 - 1.6, xs = SAND.w / 2 + 1.6
    return [
      { p: [0, 0.5, zb] as [number, number, number], r: 0, w: 30 },
      { p: [-xs, 0.5, 0] as [number, number, number], r: Math.PI / 2, w: 16 },
      { p: [xs, 0.5, 0] as [number, number, number], r: -Math.PI / 2, w: 16 },
    ]
  }, [])
  const mats = useMemo(() => boards.map((b) => {
    const t = tex.clone()
    t.needsUpdate = true
    t.repeat.set(b.w / 30, 1)
    return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 1.3, roughness: 0.4 })
  }), [boards, tex])
  useFrame((_, dt) => { for (const m of mats) m.map!.offset.x = (m.map!.offset.x + dt * 0.035) % 1 })
  return (
    <group>
      {boards.map((b, i) => (
        <group key={i} position={b.p} rotation={[0, b.r, 0]}>
          <mesh material={mats[i]} position={[0, 0, 0.075]}>
            <planeGeometry args={[b.w, 0.9]} />
          </mesh>
          <mesh position={[0, 0, 0]} castShadow>
            <boxGeometry args={[b.w + 0.1, 1.0, 0.12]} />
            <meshStandardMaterial color="#15181d" roughness={0.6} metalness={0.3} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

function Jumbotron() {
  const { scores, chars, mode } = useHud()
  const canvas = useMemo(() => { const c = document.createElement('canvas'); c.width = 1024; c.height = 512; return c }, [])
  const tex = useMemo(() => { const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; return t }, [canvas])
  useEffect(() => {
    const x = canvas.getContext('2d')!
    const g = x.createLinearGradient(0, 0, 0, 512)
    g.addColorStop(0, '#071a3a'); g.addColorStop(1, '#02060f')
    x.fillStyle = g; x.fillRect(0, 0, 1024, 512)
    x.textAlign = 'center'; x.textBaseline = 'middle'
    x.fillStyle = '#ffd23f'; x.font = '900 52px "Arial Black", Impact, sans-serif'
    x.fillText('FUTEVÔLEI 3D', 512, 62)
    const n0 = charById(chars[0]).nome.toUpperCase(), n1 = charById(chars[1]).nome.toUpperCase()
    x.font = '900 40px "Arial Black", Impact, sans-serif'
    x.fillStyle = TEAMS[0].color; x.fillText(n0, 256, 170)
    x.fillStyle = TEAMS[1].color; x.fillText(n1, 768, 170)
    x.fillStyle = '#ffffff'; x.font = '900 220px "Arial Black", Impact, sans-serif'
    x.fillText(String(scores[0]), 256, 340)
    x.fillText(String(scores[1]), 768, 340)
    x.fillStyle = 'rgba(255,255,255,0.5)'; x.fillRect(508, 230, 8, 200)
    x.fillStyle = 'rgba(0,0,0,0.3)'
    for (let i = 0; i < 1024; i += 4) x.fillRect(i, 0, 1, 512)
    tex.needsUpdate = true
  }, [canvas, tex, scores, chars, mode])
  const screen = useMemo(() => new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 1.1, roughness: 0.3 }), [tex])
  const ref = useRef<THREE.Group>(null)
  return (
    <group ref={ref} position={[0, 11.2, 0]}>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} material={screen} rotation={[0, (i * Math.PI) / 2, 0]} position={[Math.sin((i * Math.PI) / 2) * 2.01, 0, Math.cos((i * Math.PI) / 2) * 2.01]}>
          <planeGeometry args={[3.8, 1.9]} />
        </mesh>
      ))}
      <mesh>
        <boxGeometry args={[4, 2.1, 4]} />
        <meshStandardMaterial color="#111418" metalness={0.6} roughness={0.4} />
      </mesh>
      {[-1.6, 1.6].map((x) => (
        <mesh key={x} position={[x, 2.9, 0]}>
          <cylinderGeometry args={[0.03, 0.03, 3.6, 6]} />
          <meshStandardMaterial color="#888" metalness={0.8} roughness={0.3} />
        </mesh>
      ))}
    </group>
  )
}

/* ------------------------------ teto ------------------------------ */
function Trusses({ cx, cz, D, h }: { cx: number; cz: number; D: number; h: number }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const parts = useMemo(() => {
    const list: THREE.Matrix4[] = []
    const o = new THREE.Object3D()
    const add = (x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0) => {
      o.position.set(x, y, z); o.rotation.set(rx, 0, 0); o.scale.set(sx, sy, sz); o.updateMatrix(); list.push(o.matrix.clone())
    }
    for (const x of [-21, -7, 7, 21]) {
      add(x, h - 0.6, cz, 0.14, 0.14, D)
      add(x, h - 2.0, cz, 0.14, 0.14, D)
      for (let z = cz - D / 2; z < cz + D / 2; z += 1.4) add(x, h - 1.3, z + 0.7, 0.06, 1.6, 0.06, ((Math.floor(z) % 2) ? 1 : -1) * 0.75)
    }
    return list
  }, [cz, D, h])
  useEffect(() => {
    const m = ref.current!
    parts.forEach((mx, i) => m.setMatrixAt(i, mx))
    m.instanceMatrix.needsUpdate = true
  }, [parts])
  void cx
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, parts.length]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#6d7480" metalness={0.7} roughness={0.4} />
    </instancedMesh>
  )
}

/** reflexos de ambiente (IBL) enquanto o ginásio está montado */
function Environment() {
  const { gl, scene } = useThree()
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl)
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = env
    return () => { scene.environment = null; env.dispose(); pm.dispose() }
  }, [gl, scene])
  return null
}

/* ------------------------------ ginásio ------------------------------ */
export function Gym() {
  const arena = arenaById(useHud((s) => s.arena))
  const gt = arena.gym ?? ARENAS.find((a) => a.gym)!.gym!
  // seleção de duplas: luz de frente e mais quente (a do teto cavava os olhos e a boca e lavava a pele)
  const palco = useHud((s) => s.screen === 'select')
  const { x0, x1, z0, z1, h } = GYM
  const W = x1 - x0, D = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
  const halfW = useHud((s) => s.halfW), { halfD } = COURT
  const t = useMemo(() => {
    const floor = makeParquet(4)
    for (const k of [floor.map, floor.normalMap, floor.roughnessMap!]) { k.wrapS = k.wrapT = THREE.RepeatWrapping; k.repeat.set(W / 4, D / 4) }
    const wall = makeAcoustic()
    for (const k of [wall.map, wall.normalMap]) { k.wrapS = k.wrapT = THREE.RepeatWrapping; k.repeat.set(W / 3, h / 3) }
    const concrete = makeConcrete()
    for (const k of [concrete.map, concrete.normalMap]) { k.wrapS = k.wrapT = THREE.RepeatWrapping; k.repeat.set(10, 1) }
    const sand = makeSand({ size: 512, ripples: false, base: '#d9bd88', tile: 3, seed: 8 })
    for (const k of [sand.map, sand.normalMap]) { k.wrapS = k.wrapT = THREE.RepeatWrapping; k.repeat.set(SAND.w / 3, SAND.d / 3) }
    const pad = makePadding('FUTEVÔLEI 3D · ARENA')
    pad.repeat.set(3, 1)
    return { floor, wall, concrete, sand, pad }
  }, [W, D, h])
  const seatList = useMemo(seats, [])
  const tape = (pos: [number, number, number], size: [number, number, number]) => (
    <mesh position={pos}>
      <boxGeometry args={size} />
      <meshStandardMaterial color="#1d4fb8" roughness={0.6} />
    </mesh>
  )
  const paint = (pos: [number, number, number], size: [number, number], color: string, rot = 0) => (
    <mesh rotation={[-Math.PI / 2, 0, rot]} position={pos}>
      <planeGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.35} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  )
  return (
    <group>
      <Environment />
      <color attach="background" args={[gt.bg]} />
      <fog attach="fog" args={[gt.fog, 50, 130]} />
      {/* iluminação de ginásio: refletores de cima + reflexos do ambiente */}
      <ambientLight intensity={0.18} color={gt.light} />
      <hemisphereLight args={[gt.light, '#6b5236', 0.45]} />
      <directionalLight
        position={palco ? [-7, 11, 19] : [4, 22, 9]}
        intensity={palco ? gt.lightI * 0.5 : gt.lightI}
        color={palco ? '#ffd6aa' : gt.light}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-18}
        shadow-camera-right={18}
        shadow-camera-top={12}
        shadow-camera-bottom={-12}
        shadow-camera-near={1}
        shadow-camera-far={50}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
      <spotLight position={[-8, 14, 6]} angle={0.55} penumbra={0.6} intensity={palco ? gt.spotI * 0.12 : gt.spotI} distance={45} color={gt.spot} />
      <spotLight position={[8, 14, 6]} angle={0.55} penumbra={0.6} intensity={palco ? gt.spotI * 0.12 : gt.spotI} distance={45} color={gt.spot} />

      {/* piso de madeira com linhas pintadas de outras modalidades */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, -0.01, cz]} receiveShadow>
        <planeGeometry args={[W, D]} />
        <meshStandardMaterial map={t.floor.map} normalMap={t.floor.normalMap} roughnessMap={t.floor.roughnessMap} normalScale={new THREE.Vector2(0.6, 0.6)} envMapIntensity={0.9} />
      </mesh>
      {paint([0, -0.005, SAND.d / 2 + 2.2], [SAND.w + 8, 0.06], '#f2f2f2')}
      {paint([0, -0.005, -SAND.d / 2 - 0.9], [SAND.w + 8, 0.06], '#f2f2f2')}
      {paint([-SAND.w / 2 - 2.4, -0.005, 0], [0.06, SAND.d + 3], '#f2f2f2')}
      {paint([SAND.w / 2 + 2.4, -0.005, 0], [0.06, SAND.d + 3], '#f2f2f2')}
      {paint([0, -0.005, SAND.d / 2 + 4.5], [6, 0.08], '#ffd23f')}

      {/* caixa de areia com borda acolchoada */}
      <mesh key={halfW} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]} receiveShadow>
        <planeGeometry args={[SAND.w, SAND.d]} />
        <meshStandardMaterial map={t.sand.map} normalMap={t.sand.normalMap} normalScale={new THREE.Vector2(1.5, 1.5)} roughness={0.97} envMapIntensity={0.3}
          onUpdate={(m: THREE.MeshStandardMaterial) => { if (!m.userData.areia) { m.userData.areia = true; addSandDetail(m, { x: halfW, z: halfD }); m.needsUpdate = true } }} />
      </mesh>
      {[[0, SAND.d / 2, SAND.w + 0.5, 0.3, 0], [0, -SAND.d / 2, SAND.w + 0.5, 0.3, Math.PI], [SAND.w / 2, 0, SAND.d, 0.3, -Math.PI / 2], [-SAND.w / 2, 0, SAND.d, 0.3, Math.PI / 2]].map(([x, z, w, d, r], i) => (
        <group key={i} position={[x, 0.14, z]} rotation={[0, r, 0]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[w, 0.28, d]} />
            {[0, 1, 2, 3, 4, 5].map((f) => (
              <meshStandardMaterial key={f} attach={`material-${f}`} map={f === 4 ? t.pad : null} color={f === 4 ? '#ffffff' : '#1d4fb8'} roughness={0.55} />
            ))}
          </mesh>
        </group>
      ))}
      {tape([0, 0.014, halfD], [halfW * 2 + 0.05, 0.012, 0.05])}
      {tape([0, 0.014, -halfD], [halfW * 2 + 0.05, 0.012, 0.05])}
      {tape([-halfW, 0.014, 0], [0.05, 0.012, halfD * 2])}
      {tape([halfW, 0.014, 0], [0.05, 0.012, halfD * 2])}

      {/* paredes: painéis acústicos + faixa acolchoada nas cores dos times */}
      {[
        { p: [cx, h / 2, z0] as [number, number, number], r: 0, w: W },
        { p: [cx, h / 2, z1] as [number, number, number], r: Math.PI, w: W },
        { p: [x0, h / 2, cz] as [number, number, number], r: Math.PI / 2, w: D },
        { p: [x1, h / 2, cz] as [number, number, number], r: -Math.PI / 2, w: D },
      ].map((wall, i) => (
        <group key={i} position={wall.p} rotation={[0, wall.r, 0]}>
          <mesh>
            <planeGeometry args={[wall.w, h]} />
            <meshStandardMaterial map={t.wall.map} normalMap={t.wall.normalMap} roughness={0.85} />
          </mesh>
          <mesh position={[0, -h / 2 + 1.1, 0.02]}>
            <planeGeometry args={[wall.w, 2.2]} />
            <meshStandardMaterial color={i % 2 ? TEAMS[1].color : TEAMS[0].color} roughness={0.6} />
          </mesh>
        </group>
      ))}

      {/* teto escuro, treliças e refletores (brilham com o bloom) */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[cx, h, cz]}>
        <planeGeometry args={[W, D]} />
        <meshStandardMaterial color="#22262d" roughness={1} />
      </mesh>
      <Trusses cx={cx} cz={cz} D={D} h={h} />
      {[-14, -7, 0, 7, 14].flatMap((x) => [-9, -3, 3, 9].map((z) => (
        <group key={`${x}:${z}`} position={[x, h - 2.3, z]}>
          <mesh>
            <boxGeometry args={[1.1, 0.25, 0.7]} />
            <meshStandardMaterial color="#2b2f36" metalness={0.6} roughness={0.4} />
          </mesh>
          <mesh position={[0, -0.13, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.95, 0.55]} />
            <meshBasicMaterial color="#fffaf0" toneMapped={false} />
          </mesh>
        </group>
      )))}
      <Jumbotron />

      {/* arquibancadas, cadeiras, torcida e placas de LED */}
      <Bleachers concrete={t.concrete} />
      <Seats list={seatList} />
      <Crowd list={seatList} />
      <CameraFlashes list={seatList} />
      <LedBoards />
    </group>
  )
}
