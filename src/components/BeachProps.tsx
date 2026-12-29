/**
 * Guarda-sóis de gomos (lona curva, babado recortado e hastes) e cadeiras de praia com caixa térmica. A lona balança
 * com o vento; cadeiras e caixas são instanciadas (poucas chamadas de desenho para a praia toda).
 */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

const GORES = 8

/** lona: 8 gomos em cores alternadas; a borda sobe entre as hastes e termina num babado de pontas redondas */
function canopy(r: number, h: number, a: string, b: string) {
  const pos: number[] = [], col: number[] = [], idx: number[] = []
  const ca = new THREE.Color(a), cb = new THREE.Color(b), SUB = 5, RING = 6
  for (let g = 0; g < GORES; g++) {
    const c = g % 2 ? cb : ca, base = pos.length / 3
    for (let j = 0; j <= RING + 1; j++) for (let i = 0; i <= SUB; i++) {
      const u = i / SUB, s = Math.min(1, j / RING), an = ((g + u) / GORES) * Math.PI * 2, mid = 1 - (2 * u - 1) ** 2
      // o tecido fica esticado entre as hastes: afunda um pouco no meio do gomo e a borda recua
      const rr = r * s * (1 - 0.055 * mid * s), y = h * (1 - s ** 1.75) - 0.03 * mid * s
      const babado = j > RING ? 0.1 + 0.055 * mid : 0
      pos.push(Math.cos(an) * (rr + (babado ? 0.012 : 0)), y - babado, Math.sin(an) * (rr + (babado ? 0.012 : 0)))
      const k = babado ? 0.86 : 0.93 + 0.07 * mid
      col.push(c.r * k, c.g * k, c.b * k)
    }
    for (let j = 0; j <= RING; j++) for (let i = 0; i < SUB; i++) {
      const p = base + j * (SUB + 1) + i, q = p + SUB + 1
      idx.push(p, p + 1, q, p + 1, q + 1, q)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx); g.computeVertexNormals()
  return g
}

export function Parasol({ position, colors, r = 1.35, h = 2.3, tilt = 0.12, rot = 0 }: { position: [number, number, number]; colors: [string, string]; r?: number; h?: number; tilt?: number; rot?: number }) {
  const geo = useMemo(() => canopy(r, r * 0.4, colors[0], colors[1]), [r, colors])
  const mat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.82 })
    m.userData.t = { value: 0 }
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uT = m.userData.t
      // borda e babado tremem com o vento
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float raio = length(position.xz) / ${r.toFixed(2)}, ang = atan(position.z, position.x);
          transformed.y += (sin(uT * 5.0 + ang * 3.0) * 0.018 + sin(uT * 8.3 - ang * 8.0) * 0.012) * raio * raio;`)
      // sol atravessa a lona: por baixo ela acende em vez de ficar preta
      sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\nif (!gl_FrontFacing) reflectedLight.indirectDiffuse += diffuseColor.rgb * 0.22 * reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(0.05));')
    }
    return m
  }, [r])
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  const top = useRef<THREE.Group>(null)
  const ph = position[0] * 1.7
  useFrame((s) => {
    const t = s.clock.elapsedTime
    mat.userData.t.value = t + ph
    if (top.current) top.current.rotation.set(tilt + Math.sin(t * 1.1 + ph) * 0.018, 0, Math.sin(t * 0.8 + ph) * 0.02)
  })
  return (
    <group position={position} rotation={[0, rot, 0]}>
      <group ref={top}>
        <mesh position={[0, h / 2, 0]} castShadow>
          <cylinderGeometry args={[0.022, 0.026, h, 8]} />
          <meshStandardMaterial color="#f1efe8" roughness={0.45} />
        </mesh>
        <mesh geometry={geo} material={mat} position={[0, h - r * 0.22, 0]} castShadow receiveShadow />
        <mesh position={[0, h + r * 0.2, 0]}>
          <sphereGeometry args={[0.04, 8, 6]} />
          <meshStandardMaterial color="#f1efe8" roughness={0.45} />
        </mesh>
      </group>
    </group>
  )
}

export interface Seat { x: number; y: number; z: number; rot: number; color: string }

/** junta caixas em uma geometria só (posição, tamanho e inclinação de cada uma) */
function boxes(list: [x: number, y: number, z: number, w: number, h: number, d: number, rx?: number][]) {
  const g = new THREE.BufferGeometry(), P: number[] = [], N: number[] = [], I: number[] = []
  const m = new THREE.Matrix4(), e = new THREE.Euler()
  for (const [x, y, z, w, h, d, rx = 0] of list) {
    const b = new THREE.BoxGeometry(w, h, d).applyMatrix4(m.makeRotationFromEuler(e.set(rx, 0, 0)).setPosition(x, y, z)), o = P.length / 3
    P.push(...b.attributes.position.array); N.push(...b.attributes.normal.array); for (const i of b.index!.array) I.push(i + o)
    b.dispose()
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I)
  return g
}

/** cadeiras de praia (armação clara, assento e encosto de lona) e uma caixa térmica a cada duas */
export function BeachChairs({ seats }: { seats: Seat[] }) {
  const meshes = useMemo(() => {
    const frame = boxes([[-0.27, 0.17, 0, 0.03, 0.03, 0.62], [0.27, 0.17, 0, 0.03, 0.03, 0.62], [-0.27, 0.45, -0.38, 0.03, 0.72, 0.03, -0.42], [0.27, 0.45, -0.38, 0.03, 0.72, 0.03, -0.42],
      [-0.27, 0.09, 0.26, 0.03, 0.2, 0.03], [0.27, 0.09, 0.26, 0.03, 0.2, 0.03], [-0.27, 0.09, -0.26, 0.03, 0.2, 0.03], [0.27, 0.09, -0.26, 0.03, 0.2, 0.03], [-0.29, 0.38, -0.02, 0.05, 0.02, 0.5], [0.29, 0.38, -0.02, 0.05, 0.02, 0.5]])
    const cloth = boxes([[0, 0.18, 0, 0.5, 0.012, 0.56], [0, 0.46, -0.38, 0.5, 0.64, 0.012, -0.42]])
    const cooler = boxes([[0, 0.17, 0, 0.5, 0.32, 0.32]]), lid = boxes([[0, 0.36, 0, 0.53, 0.07, 0.35]])
    const n = seats.length, k = Math.ceil(n / 2), std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o)
    const A = new THREE.InstancedMesh(frame, std({ color: '#e9e6dc', roughness: 0.5 }), n), B = new THREE.InstancedMesh(cloth, std({ roughness: 0.85 }), n)
    const C = new THREE.InstancedMesh(cooler, std({ color: '#2a6fd0', roughness: 0.55 }), k), D = new THREE.InstancedMesh(lid, std({ color: '#f4f4f0', roughness: 0.5 }), k)
    const o = new THREE.Object3D(), c = new THREE.Color()
    seats.forEach((s, i) => {
      o.position.set(s.x, s.y, s.z); o.rotation.set(0, s.rot, 0); o.updateMatrix()
      A.setMatrixAt(i, o.matrix); B.setMatrixAt(i, o.matrix); B.setColorAt(i, c.set(s.color))
      if (i % 2 === 0) { o.translateX(0.62); o.updateMatrix(); C.setMatrixAt(i / 2, o.matrix); D.setMatrixAt(i / 2, o.matrix) }
    })
    for (const q of [A, B, C, D]) { q.castShadow = q.receiveShadow = true; q.frustumCulled = false }
    return [A, B, C, D]
  }, [seats])
  useEffect(() => () => { for (const m of meshes) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose() } }, [meshes])
  return <>{meshes.map((m, i) => <primitive key={i} object={m} />)}</>
}
