/**
 * Acabamento das paredes altas do ginásio (acima das arquibancadas, que ficavam vazias e escuras):
 *  - faixa de janelas altas (clerestório) com luz do dia entrando, em cada parede;
 *  - flâmulas do circuito penduradas em varões, alternando as cores dos times.
 * Tudo estático: duas texturas de canvas e poucas malhas (ok para o modo Leve).
 */
import { useMemo } from 'react'
import * as THREE from 'three'
import { TEAMS } from '../game/constants'
import { GYM } from './Gym'

function windowTex() {
  const c = document.createElement('canvas')
  c.width = 512; c.height = 128
  const x = c.getContext('2d')!
  x.fillStyle = '#1b1f25'; x.fillRect(0, 0, 512, 128)
  const panes = 8
  const pw = 512 / panes
  for (let i = 0; i < panes; i++) {
    const g = x.createLinearGradient(0, 8, 0, 120)
    g.addColorStop(0, '#f4f8ff'); g.addColorStop(0.55, '#cfe0f2'); g.addColorStop(1, '#a9c1dc')
    x.fillStyle = g
    x.fillRect(i * pw + 5, 8, pw - 10, 112)
    // travessa do meio e reflexo diagonal
    x.fillStyle = '#1b1f25'; x.fillRect(i * pw + 5, 62, pw - 10, 4)
    x.fillStyle = 'rgba(255,255,255,0.35)'
    x.beginPath(); x.moveTo(i * pw + 12, 120); x.lineTo(i * pw + 30, 8); x.lineTo(i * pw + 40, 8); x.lineTo(i * pw + 22, 120); x.fill()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = THREE.RepeatWrapping
  t.anisotropy = 4
  return t
}

const BANNERS = [
  { top: 'CIRCUITO', mid: '2×2', team: 0 },
  { top: 'FUTEVÔLEI', mid: '★', team: 1 },
  { top: 'ARENA', mid: 'RIO', team: 0 },
  { top: 'TEMPORADA', mid: '26', team: 1 },
]

function bannerTex(b: typeof BANNERS[number]) {
  const c = document.createElement('canvas')
  c.width = 256; c.height = 640
  const x = c.getContext('2d')!
  const col = TEAMS[b.team].color
  const g = x.createLinearGradient(0, 0, 256, 0)
  g.addColorStop(0, col); g.addColorStop(0.5, '#ffffff22'); g.addColorStop(1, col)
  x.fillStyle = col; x.fillRect(0, 0, 256, 640)
  x.fillStyle = g; x.globalAlpha = 0.25; x.fillRect(0, 0, 256, 640); x.globalAlpha = 1
  // ponta em V embaixo
  x.globalCompositeOperation = 'destination-out'
  x.beginPath(); x.moveTo(0, 640); x.lineTo(128, 560); x.lineTo(256, 640); x.fill()
  x.globalCompositeOperation = 'source-over'
  x.fillStyle = '#ffd23f'; x.fillRect(0, 18, 256, 10); x.fillRect(0, 520, 256, 8)
  x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle'
  x.font = `900 ${b.top.length > 8 ? 30 : 40}px "Arial Black", Impact, sans-serif`
  x.fillText(b.top, 128, 90)
  x.font = '900 150px "Arial Black", Impact, sans-serif'
  x.fillText(b.mid, 128, 300)
  x.font = '700 26px "Arial Black", Impact, sans-serif'
  x.fillStyle = '#ffd23f'
  x.fillText('FUTEVÔLEI 3D', 128, 470)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

export function GymDressing() {
  const { x0, x1, z0, z1, h } = GYM
  const win = useMemo(windowTex, [])
  const banners = useMemo(() => BANNERS.map((b) => new THREE.MeshStandardMaterial({
    map: bannerTex(b), transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85,
  })), [])
  const winMats = useMemo(() => {
    // uma textura por parede (repetição proporcional à largura)
    const mk = (w: number) => {
      const t = win.clone(); t.needsUpdate = true; t.repeat.set(w / 14, 1)
      return new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(1.15, 1.15, 1.15), fog: true })
    }
    return { long: mk(x1 - x0 - 6), short: mk(z1 - z0 - 6) }
  }, [win, x0, x1, z0, z1])
  const bar = useMemo(() => new THREE.MeshStandardMaterial({ color: '#9aa1aa', metalness: 0.8, roughness: 0.35 }), [])

  const winY = h - 1.5, winH = 2.0
  const walls = [
    { p: [(x0 + x1) / 2, winY, z0 + 0.06], r: 0, w: x1 - x0 - 6, m: winMats.long },
    { p: [x0 + 0.06, winY, (z0 + z1) / 2], r: Math.PI / 2, w: z1 - z0 - 6, m: winMats.short },
    { p: [x1 - 0.06, winY, (z0 + z1) / 2], r: -Math.PI / 2, w: z1 - z0 - 6, m: winMats.short },
  ] as const

  // flâmulas: parede do fundo (atrás da arquibancada principal) e laterais
  const list: { p: [number, number, number]; r: number; i: number }[] = []
  const by = h - 4.0
  for (let k = 0; k < 7; k++) list.push({ p: [-21 + k * 7, by, z0 + 0.25], r: 0, i: k % 4 })
  for (let k = 0; k < 4; k++) {
    const z = -12 + k * 8
    list.push({ p: [x0 + 0.25, by, z], r: Math.PI / 2, i: (k + 1) % 4 })
    list.push({ p: [x1 - 0.25, by, z], r: -Math.PI / 2, i: (k + 2) % 4 })
  }

  return (
    <group>
      {walls.map((w, i) => (
        <mesh key={i} position={w.p as unknown as [number, number, number]} rotation={[0, w.r, 0]} material={w.m}>
          <planeGeometry args={[w.w, winH]} />
        </mesh>
      ))}
      {list.map((b, i) => (
        <group key={i} position={b.p} rotation={[0, b.r, 0]}>
          <mesh material={banners[b.i]} position={[0, -2.6, 0.02]}>
            <planeGeometry args={[2.0, 5.0]} />
          </mesh>
          <mesh material={bar} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.035, 0.035, 2.3, 6]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}
