/**
 * Marcador de queda: anel no chão onde a bola vai cair (mecânica clássica dos jogos
 * de vôlei arcade, essencial para ler a profundidade numa quadra 3D).
 * Cor do time do lado em que a bola cai; vermelho quando vai cair fora.
 * Encolhe conforme a bola se aproxima do chão.
 */
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { session } from '../game/session'
import { BALL_R, TEAMS } from '../game/constants'
import { inCourt, isFuteMode, predict } from '../game/geom'

export function LandingMarker() {
  const grp = useRef<THREE.Group>(null)
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.9, depthWrite: false }), [])
  const dotMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.35, depthWrite: false }), [])

  useFrame(() => {
    const g = session.g
    const o = grp.current
    if (!g || !o) return
    const b = g.ball
    const pr = g.phase === 'play' ? predict(b, g.gravity, BALL_R) : null
    o.visible = !!pr && b.y > BALL_R + 0.3
    if (!pr || !o.visible) return
    o.position.set(pr.x, 0.035, pr.z)
    const s = 0.55 + Math.min(1.1, pr.t * 0.7)
    o.scale.set(s, s, s)
    const col = !isFuteMode(g) ? '#ffd23f' : !inCourt(pr.x, pr.z) ? '#ff4040' : TEAMS[pr.x < 0 ? 0 : 1].color
    ringMat.color.set(col)
    dotMat.color.set(col)
    ringMat.opacity = 0.55 + 0.4 * Math.abs(Math.sin(g.time * 8))
  })

  return (
    <group ref={grp} visible={false} renderOrder={3}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={ringMat}>
        <ringGeometry args={[0.42, 0.56, 36]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={dotMat}>
        <circleGeometry args={[0.16, 20]} />
      </mesh>
    </group>
  )
}
