/** Alvo dos minigames desenhado na areia (centro = 3, anel = 2), pulsando e piscando ao acertar. */
import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { miniTarget } from '../game/modes'
import { useHud } from '../game/store'

export function MiniTarget() {
  const mini = useHud((h) => h.mode === 'fute-mini')
  const g = useRef<THREE.Group>(null)
  const inner = useRef<THREE.MeshBasicMaterial>(null)
  const outer = useRef<THREE.MeshBasicMaterial>(null)
  useFrame((st) => {
    if (!g.current) return
    g.current.visible = mini && miniTarget.on
    if (!g.current.visible) return
    g.current.position.set(miniTarget.x, 0.035, miniTarget.z)
    const t = st.clock.elapsedTime
    const since = (performance.now() - miniTarget.hitT) / 1000
    const flash = since < 0.8 ? 1 - since / 0.8 : 0
    const s = 1 + Math.sin(t * 4) * 0.04 + flash * 0.25
    g.current.scale.set(s, 1, s)
    if (inner.current) { inner.current.opacity = 0.75 + flash * 0.25; inner.current.color.set(flash && miniTarget.hitPts >= 3 ? '#ffffff' : '#ffd23f') }
    if (outer.current) outer.current.opacity = 0.55 + Math.sin(t * 4) * 0.1
  })
  return (
    <group ref={g} visible={false}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={10}>
        <circleGeometry args={[miniTarget.r1, 40]} />
        <meshBasicMaterial ref={inner} color="#ffd23f" transparent opacity={0.75} depthWrite={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} renderOrder={11}>
        <ringGeometry args={[miniTarget.r1 * 0.45, miniTarget.r1 * 0.6, 40]} />
        <meshBasicMaterial color="#ff3b3b" transparent opacity={0.9} depthWrite={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={10}>
        <ringGeometry args={[miniTarget.r1 + 0.05, miniTarget.r2, 48]} />
        <meshBasicMaterial ref={outer} color="#ff6f61" transparent opacity={0.55} depthWrite={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={10}>
        <ringGeometry args={[miniTarget.r2, miniTarget.r2 + 0.08, 48]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.8} depthWrite={false} />
      </mesh>
    </group>
  )
}
