/**
 * Fim de partida: chuva de papel picado nas cores de quem venceu, caindo sobre a quadra e pousando na areia.
 * Uma malha instanciada; todo o movimento é calculado na placa de vídeo a partir do instante em que começou.
 */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { session } from '../game/session'
import { TEAMS } from '../game/constants'
import type { GameEvent } from '../game/types'

const N = 420, DUR = 16

export function Confetti() {
  const ref = useRef<THREE.InstancedMesh>(null)
  const seed = useMemo(() => new THREE.InstancedBufferAttribute(Float32Array.from({ length: N * 4 }, () => Math.random()), 4), [])
  const mat = useMemo(() => {
    const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true })
    m.userData.t = { value: -1 }
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uT = m.userData.t
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aSeed; uniform float uT; varying float vLuz; varying float vVida;')
        .replace('#include <begin_vertex>', `
          float fall = 1.5 + aSeed.y * 0.8, t = max(uT - aSeed.w * 3.2, 0.0), alto = 5.5 + aSeed.z * 4.0;
          float y = alto - fall * t, chao = step(y, 0.03);
          float voa = min(t, alto / fall);                       // tempo no ar: no chão ele para
          float gi = voa * (4.0 + aSeed.x * 5.0) + aSeed.y * 20.0;
          vec3 p = position;
          float c = cos(gi), s = sin(gi), c2 = cos(gi * 0.7 + aSeed.z * 6.0), s2 = sin(gi * 0.7 + aSeed.z * 6.0);
          vec3 r = vec3(p.x * c2 - p.y * s2 * c, p.y * s, p.x * s2 + p.y * c2 * c);
          r = mix(r, vec3(p.x * c2 - p.y * s2, 0.0, p.x * s2 + p.y * c2), chao);
          vec3 transformed = r + vec3((aSeed.x - 0.5) * 21.0 + sin(voa * 1.7 + aSeed.z * 9.0) * 0.55, max(y, 0.03), (aSeed.y - 0.5) * 13.0 + cos(voa * 1.3 + aSeed.x * 9.0) * 0.55);
          vLuz = mix(0.72 + 0.4 * abs(s), 0.9, chao);
          vVida = step(0.0001, t) * (1.0 - smoothstep(${(DUR - 3).toFixed(1)}, ${DUR.toFixed(1)}, uT));`)
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLuz; varying float vVida;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nif (vVida < 0.01) discard; diffuseColor.rgb *= vLuz; diffuseColor.a *= vVida;')
    }
    return m
  }, [])
  useEffect(() => {
    const m = ref.current!
    m.visible = false
    const id = new THREE.Matrix4(), c = new THREE.Color()
    for (let i = 0; i < N; i++) m.setMatrixAt(i, id)
    m.geometry.setAttribute('aSeed', seed)
    const on = (e: GameEvent) => {
      if (e.type === 'ready') { mat.userData.t.value = -1; m.visible = false }
      if (e.type !== 'over' || !session.g || session.g.demo) return
      const pal = [TEAMS[e.winner].color, TEAMS[e.winner].color, '#ffd23f', '#ffffff']
      for (let i = 0; i < N; i++) m.setColorAt(i, c.set(pal[i % pal.length]))
      if (m.instanceColor) m.instanceColor.needsUpdate = true
      mat.needsUpdate = true
      mat.userData.t.value = 0; m.visible = true
    }
    session.listeners.add(on)
    return () => { session.listeners.delete(on) }
  }, [mat, seed])
  useFrame((_, dt) => {
    const m = ref.current, t = mat.userData.t
    if (!m?.visible) return
    t.value += Math.min(dt, 0.05)
    if (t.value > DUR) m.visible = false
  })
  return (
    <instancedMesh ref={ref} args={[undefined, mat, N]} frustumCulled={false} renderOrder={11}>
      <planeGeometry args={[0.13, 0.085]} />
    </instancedMesh>
  )
}
