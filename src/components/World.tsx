import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { COURT } from '../game/constants'
import { useHud } from '../game/store'
import { Parasol } from './BeachProps'
import { session } from '../game/session'
import type { GameEvent } from '../game/types'
import { addSandDetail, cloudShade } from '../game/sandDetail'
import { arenaById } from '../game/arenas'

/** tema da arena atual */
export const useArena = () => arenaById(useHud((h) => h.arena))
import { makeBark, makeCloud, makeFrond, makeNetBand, makeNetGrid, makeSand, makeSoftRect, makeStripes } from '../game/proctex'

/** direção da luz do sol (mesma do directionalLight da cena) */
export const SUN_DIR = new THREE.Vector3(-10, 18, 12).normalize()
const SUN_POS = new THREE.Vector3(-70, 34, -300)

/* -------------------------------- céu -------------------------------- */
export function Sky() {
  const th = useArena()
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          top: { value: new THREE.Color('#2366c9') },
          mid: { value: new THREE.Color('#7cbdf0') },
          horizon: { value: new THREE.Color('#ffd6a4') },
          sunDir: { value: SUN_POS.clone().normalize() },
          sunK: { value: 1 },
          stars: { value: 0 },
        },
        vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 sunDir; uniform float sunK; uniform float stars; varying vec3 vP;
          float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
          void main(){ float h = clamp(vP.y, 0.0, 1.0);
            // a câmera do jogo é baixa e só vê até ~25° de altura: o gradiente fica concentrado
            // nessa faixa (antes quase só aparecia o tom do horizonte e o céu parecia desbotado)
            vec3 c = mix(horizon, mid, smoothstep(0.0, 0.1, h));
            c = mix(c, top, smoothstep(0.08, 0.55, h));
            float s = max(dot(normalize(vP), sunDir), 0.0);
            c += vec3(1.0, 0.78, 0.5) * (pow(s, 8.0) * 0.5 + pow(s, 500.0) * 5.0) * sunK;
            if (stars > 0.0) { vec3 q = floor(normalize(vP) * 260.0); float st = step(0.996, hash(q)); c += vec3(st) * smoothstep(0.05, 0.4, h) * stars * (0.6 + 0.4 * hash(q + 3.0)); }
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    [],
  )
  useEffect(() => {
    const u = mat.uniforms
    u.top.value.set(th.sky.top); u.mid.value.set(th.sky.mid); u.horizon.value.set(th.sky.horizon)
    u.sunK.value = th.sky.sun; u.stars.value = th.sky.stars ? 1 : 0
  }, [mat, th])
  const clouds = useRef<THREE.Group>(null)
  const cloudTex = useMemo(() => [1, 2, 3, 4].map((s) => makeCloud(s * 13)), [])
  const cloudDefs = useMemo(
    () => [
      [-120, 42, -230, 70, 0], [-40, 58, -260, 90, 1], [40, 46, -240, 64, 2], [120, 52, -250, 80, 3],
      [-180, 50, -200, 60, 1], [190, 40, -210, 70, 2], [0, 70, -280, 110, 3], [-80, 36, -190, 46, 0],
    ],
    [],
  )
  useFrame((_, dt) => {
    if (!clouds.current) return
    clouds.current.position.x += dt * 0.8
    if (clouds.current.position.x > 120) clouds.current.position.x = -120
  })
  return (
    <>
      <mesh material={mat} renderOrder={-10}>
        <sphereGeometry args={[600, 32, 16]} />
      </mesh>
      <group ref={clouds}>
        {cloudDefs.map(([x, y, z, w, t], i) => (
          <sprite key={i} position={[x, y, z]} scale={[w, w * 0.42, 1]}>
            <spriteMaterial map={cloudTex[t]} transparent depthWrite={false} fog={false} opacity={th.sky.clouds} color={th.sky.cloudTint} />
          </sprite>
        ))}
      </group>
      <Hills />
    </>
  )
}

/** morros/ilhas no horizonte (como nas artes de referência) */
function Hills() {
  const th = useArena()
  const defs = useMemo(
    () => [
      [-150, -235, 70, 26, 40], [-95, -250, 55, 18, 30], [130, -240, 85, 30, 46], [200, -260, 60, 20, 34], [40, -290, 45, 12, 30],
    ],
    [],
  )
  return (
    <group>
      {defs.map(([x, z, w, h, d], i) => (
        <mesh key={i} position={[x, -2, z]} scale={[w, h, d]}>
          <sphereGeometry args={[1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial color={th.hills[i % 2]} roughness={1} />
        </mesh>
      ))}
    </group>
  )
}

/* -------------------------------- mar -------------------------------- */
export function Sea() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        fog: true,
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          {
            uTime: { value: 0 },
            uDeep: { value: new THREE.Color('#0b4fa8') },
            uShallow: { value: new THREE.Color('#27d3c3') },
            uSky: { value: new THREE.Color('#bfd8ef') },
            uSunDir: { value: SUN_POS.clone().normalize() },
            /** cor × força do reflexo do sol/lua e brilho da espuma: seguem a luz da arena (à noite não estoura) */
            uSpec: { value: new THREE.Color(1.0, 0.82, 0.55).multiplyScalar(4.5) },
            uFoam: { value: 1 },
          },
        ]),
        vertexShader: `
          uniform float uTime; varying vec3 vW; varying float vShore;
          #include <fog_pars_vertex>
          void main(){
            vec3 p = position;
            float k = clamp((p.z + 75.0) / 150.0, 0.0, 1.0);
            float w = sin(p.x * 0.12 + uTime * 0.9 + p.z * 0.05) * 0.22 + cos(p.z * 0.21 + uTime * 0.7) * 0.18;
            p.y += w * (0.25 + 0.75 * k);
            vec4 wp = modelMatrix * vec4(p, 1.0);
            vW = wp.xyz; vShore = k;
            vec4 mvPosition = viewMatrix * wp;
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: `
          uniform float uTime; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uSky; uniform vec3 uSunDir; uniform vec3 uSpec; uniform float uFoam;
          varying vec3 vW; varying float vShore;
          #include <fog_pars_fragment>
          vec2 wave(vec2 p, vec2 d, float f, float a, float s){ float ph = dot(d, p) * f + uTime * s; return d * (a * f * cos(ph)); }
          void main(){
            vec2 p = vW.xz;
            vec2 g = vec2(0.0);
            g += wave(p, normalize(vec2(1.0, 0.3)), 0.35, 0.18, 1.1);
            g += wave(p, normalize(vec2(-0.6, 1.0)), 0.6, 0.09, 1.5);
            g += wave(p, normalize(vec2(0.2, 1.0)), 1.6, 0.035, 2.3);
            g += wave(p, normalize(vec2(1.0, -0.8)), 3.1, 0.016, 3.1);
            g += wave(p, normalize(vec2(-1.0, -0.2)), 6.3, 0.007, 4.7);
            g += wave(p, normalize(vec2(0.7, 0.7)), 11.0, 0.004, 6.1);
            vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
            vec3 V = normalize(cameraPosition - vW);
            float F = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
            vec3 water = mix(uDeep, uShallow, pow(vShore, 2.2));
            vec3 col = mix(water, uSky, clamp(F * 0.9, 0.0, 1.0));
            float spec = pow(max(dot(reflect(-uSunDir, N), V), 0.0), 220.0);
            col += uSpec * spec;
            // espuma da arrebentação e linhas de onda chegando
            float edge = vShore + 0.012 * sin(vW.x * 0.6 + uTime * 1.3) + 0.008 * sin(vW.x * 1.7 - uTime * 0.9);
            float foam = smoothstep(0.962 + 0.012 * sin(vW.x * 0.23 + uTime * 0.35) + 0.008 * sin(vW.x * 0.9 - uTime * 0.6), 0.993, edge);
            float lines = smoothstep(0.93, 1.0, sin(vShore * 60.0 - uTime * 1.6 + sin(vW.x * 0.3) * 1.5) * 0.5 + 0.5) * smoothstep(0.8, 0.95, vShore);
            col = mix(col, vec3(0.94, 0.97, 1.0) * uFoam, clamp(foam * 0.9 + lines * 0.28, 0.0, 1.0));
            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`,
      }),
    [],
  )
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(460, 150, 160, 60)
    g.rotateX(-Math.PI / 2)
    return g
  }, [])
  const th = useArena()
  useEffect(() => {
    mat.uniforms.uDeep.value.set(th.sea.deep); mat.uniforms.uShallow.value.set(th.sea.shallow); mat.uniforms.uSky.value.set(th.sea.sky)
    // de dia (sol ≈ 3) fica como antes; com pouca luz (noite) o reflexo e a espuma escurecem junto
    const k = THREE.MathUtils.clamp(th.light.sun / 3, 0, 1.15)
    mat.uniforms.uSpec.value.set(th.light.sunColor).lerp(new THREE.Color(1.0, 0.82, 0.55), 0.5).multiplyScalar(4.5 * k)
    mat.uniforms.uFoam.value = THREE.MathUtils.clamp(0.12 + k * 0.88, 0.12, 1)
  }, [mat, th])
  useFrame((s) => { mat.uniforms.uTime.value = s.clock.elapsedTime })
  return <mesh geometry={geo} material={mat} position={[0, -0.12, -93]} />
}

/**
 * Espraiado: a lâmina de água que sobe a areia e recua. A frente ondula e cada trecho da praia tem o seu tempo;
 * a areia que ela molhou fica escura e brilhante e vai secando.
 */
function Swash() {
  const th = useArena()
  const mat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -3,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uWater: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uFoam: { value: 1 }, uWet: { value: new THREE.Color('#5d4526') },
    }]),
    vertexShader: `varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float uTime; uniform vec3 uWater; uniform vec3 uSky; uniform float uFoam; uniform vec3 uWet; varying vec3 vW;
      #include <fog_pars_fragment>
      float h2(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      // até onde a água chega em x no instante t (z do mundo): sobe rápido e volta devagar
      float front(float x, float t){
        float c = fract(t * 0.14 + n2(vec2(x * 0.045, 3.0)) * 0.9);
        float up = c < 0.35 ? sin(c / 0.35 * 1.5708) : 0.5 + 0.5 * cos((c - 0.35) / 0.65 * 3.1416);
        return -18.2 + up * (2.1 + 1.0 * n2(vec2(x * 0.11, 9.0))) + 0.35 * (n2(vec2(x * 0.5, t * 0.15)) - 0.5) + 0.12 * (n2(vec2(x * 1.9, t * 0.4)) - 0.5);
      }
      void main(){
        float f = front(vW.x, uTime), d = f - vW.z;               // > 0 dentro da água
        float topo = -18.2 + 2.1 + 1.0 * n2(vec2(vW.x * 0.11, 9.0)); // marca mais alta que a onda alcança
        float wet = smoothstep(topo + 0.25, topo - 0.5, vW.z) * 0.42;
        float inside = smoothstep(0.0, 0.05, d);
        float lace = n2(vW.xz * 5.5 + vec2(0.0, uTime * 0.25)) * 0.6 + n2(vW.xz * 13.0) * 0.4;
        float edge = exp(-pow((d - 0.1) / 0.13, 2.0));
        float foam = clamp(edge * (0.55 + 0.6 * lace) + inside * smoothstep(0.62, 0.78, lace) * exp(-d * 0.9) * 0.8, 0.0, 1.0);
        vec3 V = normalize(cameraPosition - vW);
        float F = 0.04 + 0.7 * pow(1.0 - max(V.y, 0.0), 4.0);
        float depth = clamp(d * 0.28, 0.0, 0.75);
        vec3 film = mix(uWater, uSky, F);
        vec3 col = mix(mix(uWet, uSky, F * 0.55), film, inside);
        float a = mix(wet, 0.3 + depth * 0.7, inside);
        // perto do mar ela se funde com a espuma da arrebentação (mesma cor do fim do mar), sem linha reta
        float sea = smoothstep(-17.1 + 0.9 * n2(vec2(vW.x * 0.35, uTime * 0.12)), -18.0, vW.z) * inside;
        foam = max(foam, sea * (0.72 + 0.2 * smoothstep(-18.0, -18.5, vW.z)) + sea * lace * 0.12);
        col = mix(col, vec3(0.94, 0.97, 1.0) * uFoam, foam); a = max(a, max(foam * 0.95, sea));
        a *= smoothstep(-19.0, -18.5, vW.z);
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }), [])
  useEffect(() => {
    const k = THREE.MathUtils.clamp(th.light.sun / 3, 0, 1.15)
    mat.uniforms.uWater.value.set(th.sea.shallow); mat.uniforms.uSky.value.set(th.sea.sky)
    mat.uniforms.uFoam.value = THREE.MathUtils.clamp(0.16 + k * 0.84, 0.16, 1)
    mat.uniforms.uWet.value.set('#5d4526').multiplyScalar(0.25 + 0.75 * Math.min(1, k))
    // sombra de nuvem só com sol; céu sem nuvens ou noite: nada
    cloudShade.value.y = th.light.sun > 1.2 && !th.flood ? 0.17 * THREE.MathUtils.clamp(th.sky.clouds, 0, 1) : 0
    return () => { cloudShade.value.y = 0 }
  }, [mat, th])
  useFrame((s) => { mat.uniforms.uTime.value = s.clock.elapsedTime; cloudShade.value.x = s.clock.elapsedTime })
  return (
    <mesh material={mat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, -16.4]}>
      <planeGeometry args={[400, 5.2]} />
    </mesh>
  )
}

/* ------------------------------- areia ------------------------------- */
function Tape({ pos, size }: { pos: [number, number, number]; size: [number, number, number] }) {
  return (
    <mesh position={pos} receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color="#2453c9" roughness={0.75} />
    </mesh>
  )
}

/** altura das dunas fora da área de jogo (0 na quadra) */
export function duneHeight(x: number, z: number) {
  const dx = Math.max(0, Math.abs(x) - 11.5)
  const dz = Math.max(0, z - 7.5, -z - 9)
  const mask = Math.min(1, Math.hypot(dx, dz) / 6)
  const n = Math.sin(x * 0.21 + z * 0.13) * 0.5 + Math.sin(x * 0.07 - z * 0.31 + 1.7) * 0.6 + Math.sin(x * 0.53 + z * 0.41) * 0.18
  const shore = THREE.MathUtils.smoothstep(z, -16.5, -12) // desce até o mar
  return Math.max(0, (0.18 + n * 0.22) * mask * shore)
}

export function Sand() {
  const th = useArena()
  const mode = useHud((s) => s.mode)
  const fute = mode.startsWith('fute')
  const halfW = useHud((s) => s.halfW), { halfD } = COURT
  const sets = useMemo(() => ({
    dunes: makeSand({ size: 1024, ripples: true, base: '#e8cf98', tile: 4, seed: 3 }),
    court: makeSand({ size: 512, ripples: false, base: '#dcc08c', tile: 3, seed: 8 }),
    edge: makeSoftRect(0.1),
    // faixa de areia molhada: bordas largas e onduladas (antes era um retângulo de borda dura)
    wet: makeSoftRect(0.42),
  }), [])
  const terrain = useMemo(() => {
    const W = 400, D = 60
    const g = new THREE.PlaneGeometry(W, D, 260, 70)
    g.rotateX(-Math.PI / 2)
    g.translate(0, 0, 12)
    const pos = g.attributes.position as THREE.BufferAttribute
    const col = new Float32Array(pos.count * 3)
    const uv = g.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i)
      pos.setY(i, duneHeight(x, z))
      // variação ampla de tom (quebra a repetição da textura) e areia úmida perto do mar
      const tone = 0.93 + 0.05 * Math.sin(x * 0.045 + z * 0.11) + 0.04 * Math.sin(x * 0.13 - z * 0.07)
      const wet = 1 - THREE.MathUtils.smoothstep(z, -17, -13.5)
      const k = tone * (1 - 0.38 * wet)
      col[i * 3] = k * (1 - 0.05 * wet); col[i * 3 + 1] = k * (1 - 0.03 * wet); col[i * 3 + 2] = k
      uv.setXY(i, x / 4, z / 4)
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.computeVertexNormals()
    return g
  }, [])
  useEffect(() => {
    for (const s of [sets.dunes, sets.court]) {
      // anisotropia: a areia é vista quase rasante; sem ela o detalhe vira listras/moiré ao longe
      for (const t of [s.map, s.normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true }
    }
    sets.court.map.repeat.set((halfW * 2 + 5) / 3, (halfD * 2 + 5) / 3)
    sets.court.normalMap.repeat.copy(sets.court.map.repeat)
  }, [sets, halfW, halfD])
  return (
    <group>
      <mesh geometry={terrain} receiveShadow>
        <meshStandardMaterial map={sets.dunes.map} normalMap={sets.dunes.normalMap} normalScale={new THREE.Vector2(0.9, 0.9)}
          vertexColors roughness={0.96} color={th.sand}
          onUpdate={(m: THREE.MeshStandardMaterial) => { if (!m.userData.areia) { m.userData.areia = true; addSandDetail(m, { x: 1, z: 1 }, 0); m.needsUpdate = true } }} />
      </mesh>
      <Swash />
      {/* areia molhada brilhante na beira d'água */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, -16.6]}>
        <planeGeometry args={[400, 2.6]} />
        <meshStandardMaterial color="#8f7448" roughness={0.25} metalness={0.05} transparent opacity={0.6} alphaMap={sets.wet} depthWrite={false} />
      </mesh>
      {/* quadra: areia pisoteada (fofa) */}
      <mesh key={halfW} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]} receiveShadow>
        <planeGeometry args={[halfW * 2 + 5, halfD * 2 + 5]} />
        <meshStandardMaterial map={sets.court.map} normalMap={sets.court.normalMap} normalScale={new THREE.Vector2(1.6, 1.6)}
          alphaMap={sets.edge} transparent depthWrite={false} roughness={0.97} polygonOffset polygonOffsetFactor={-1} color={th.sand}
          onUpdate={(m: THREE.MeshStandardMaterial) => { if (!m.userData.areia) { m.userData.areia = true; addSandDetail(m, { x: halfW, z: halfD }); m.needsUpdate = true } }} />
      </mesh>
      {/* fitas da quadra */}
      {/* (a altinha é na areia livre, sem marcação) */}
      {fute && <>
      <Tape pos={[0, 0.014, halfD]} size={[halfW * 2 + 0.05, 0.012, 0.05]} />
      <Tape pos={[0, 0.014, -halfD]} size={[halfW * 2 + 0.05, 0.012, 0.05]} />
      <Tape pos={[-halfW, 0.014, 0]} size={[0.05, 0.012, halfD * 2]} />
      <Tape pos={[halfW, 0.014, 0]} size={[0.05, 0.012, halfD * 2]} />
      {[[-halfW, halfD], [halfW, halfD], [-halfW, -halfD], [halfW, -halfD]].map(([x, z], i) => (
        <mesh key={i} position={[x, 0.03, z]}>
          <cylinderGeometry args={[0.05, 0.06, 0.06, 8]} />
          <meshStandardMaterial color="#d9d9d9" metalness={0.6} roughness={0.4} />
        </mesh>
      ))}
      </>}
      {fute && <Tape pos={[0, 0.014, 0]} size={[0.035, 0.01, halfD * 2]} />}
    </group>
  )
}

/* -------------------------------- rede -------------------------------- */
export function Net() {
  const mode = useHud((s) => s.mode)
  const hd = COURT.netHalfD, netH = useHud((s) => s.netH)
  const NET_TOP = netH - 0.04
  const NET_H = 0.95
  const tex = useMemo(() => {
    const grid = makeNetGrid()
    grid.repeat.set((hd * 2) / 0.1, NET_H / 0.1)
    return { grid, band: makeNetBand('FUTEVÔLEI'), stripes: makeStripes() }
  }, [hd])
  // sombra da malha com os furos. O three copia map/alphaTest do material da própria malha para o
  // material de sombra (um customDepthMaterial seria ignorado), e a malha visível é transparente sem
  // alphaTest — por isso projetava uma placa escura sólida na areia. Solução: a malha visível não
  // projeta sombra; uma cópia invisível (não escreve cor nem profundidade) projeta, com a textura sem
  // mipmap (vista do sol a malha é minúscula e o mipmap viraria uma média semitransparente) e alphaTest.
  const netShadowMat = useMemo(() => {
    const g = tex.grid.clone()
    g.generateMipmaps = false
    g.minFilter = THREE.LinearFilter
    g.needsUpdate = true
    return new THREE.MeshBasicMaterial({ map: g, alphaTest: 0.5, colorWrite: false, depthWrite: false, side: THREE.DoubleSide })
  }, [tex])
  useEffect(() => () => { netShadowMat.map?.dispose(); netShadowMat.dispose() }, [netShadowMat])
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(hd * 2, NET_H, 72, 10)
    g.rotateY(Math.PI / 2)
    return g
  }, [hd])
  const base = useMemo(() => Float32Array.from(geo.attributes.position.array as Float32Array), [geo])
  const hit = useRef({ t: -9, y: 1.7, a: 0 })
  const band = useRef<THREE.Mesh>(null)

  useEffect(() => {
    const on = (e: GameEvent) => {
      if (e.type === 'net') hit.current = { t: performance.now() / 1000, y: e.y, a: 0.22 }
    }
    session.listeners.add(on)
    return () => { session.listeners.delete(on) }
  }, [])
  useEffect(() => () => { tex.grid.dispose(); tex.band.dispose(); tex.stripes.dispose() }, [tex])

  useFrame((s) => {
    const t = s.clock.elapsedTime
    const pos = geo.attributes.position as THREE.BufferAttribute
    const h = hit.current
    const age = performance.now() / 1000 - h.t
    const amp = age < 2.5 ? h.a * Math.exp(-age * 2.2) : 0
    for (let i = 0; i < pos.count; i++) {
      const y = base[i * 3 + 1], z = base[i * 3 + 2]
      const edge = 1 - Math.pow(Math.abs(z) / hd, 6) // presa nas laterais
      const lowY = (NET_H / 2 - y) / NET_H // 0 em cima, 1 embaixo (embaixo balança mais)
      let x = Math.sin(t * 1.1 + z * 0.8) * 0.012 * lowY * edge // brisa
      if (amp > 0) {
        const d = Math.hypot(z, (y + NET_TOP - NET_H / 2) - h.y)
        x += amp * Math.sin(age * 16 - d * 5) * Math.exp(-d * 1.1) * edge * (0.4 + lowY)
      }
      pos.setX(i, x)
    }
    pos.needsUpdate = true
    if (band.current) band.current.position.x = amp * 0.15 * Math.sin(age * 16)
  })

  if (!mode.startsWith('fute')) return null
  const poleZ = hd + 0.35
  return (
    <group>
      {[-1, 1].map((s) => (
        <group key={s}>
          {/* poste com proteção acolchoada */}
          <mesh position={[0, 1.35, s * poleZ]} castShadow>
            <cylinderGeometry args={[0.05, 0.055, 2.7, 16]} />
            <meshStandardMaterial color="#d7dde3" metalness={0.85} roughness={0.28} />
          </mesh>
          <mesh position={[0, 0.85, s * poleZ]} castShadow>
            <cylinderGeometry args={[0.12, 0.12, 1.7, 20]} />
            <meshStandardMaterial color="#1b3f9c" roughness={0.6} />
          </mesh>
          <mesh position={[0, 2.72, s * poleZ]}>
            <sphereGeometry args={[0.06, 12, 8]} />
            <meshStandardMaterial color="#d7dde3" metalness={0.85} roughness={0.28} />
          </mesh>
          {/* cabo do poste até a fita e estai até a estaca na areia */}
          <Rope a={[0, netH + 0.02, s * hd]} b={[0, 2.6, s * poleZ]} />
          <Rope a={[0, 2.65, s * poleZ]} b={[0, 0.04, s * (poleZ + 1.5)]} />
          <mesh position={[0, 0.06, s * (poleZ + 1.5)]}>
            <cylinderGeometry args={[0.025, 0.012, 0.18, 6]} />
            <meshStandardMaterial color="#9a7b4a" />
          </mesh>
          {/* antena listrada e faixa lateral */}
          <mesh position={[0, NET_TOP - NET_H + 0.9, s * hd]} castShadow>
            <cylinderGeometry args={[0.011, 0.011, 1.8, 8]} />
            <meshStandardMaterial map={tex.stripes} roughness={0.5} />
          </mesh>
          <mesh position={[0, NET_TOP - NET_H / 2, s * (hd - 0.025)]}>
            <boxGeometry args={[0.012, NET_H, 0.05]} />
            <meshStandardMaterial color="#f2f2ee" roughness={0.7} />
          </mesh>
        </group>
      ))}
      {/* malha */}
      <mesh geometry={geo} position={[0, NET_TOP - NET_H / 2, 0]}>
        <meshStandardMaterial map={tex.grid} color="#2a2a2e" transparent side={THREE.DoubleSide} depthWrite={false} roughness={0.9} />
      </mesh>
      <mesh geometry={geo} position={[0, NET_TOP - NET_H / 2, 0]} material={netShadowMat} castShadow />
      {/* faixa superior (colisor no motor) e inferior */}
      <mesh ref={band} position={[0, netH + 0.0, 0]} castShadow>
        <boxGeometry args={[0.025, 0.075, hd * 2]} />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <meshStandardMaterial key={i} attach={`material-${i}`} map={i < 2 ? tex.band : null} color={i < 2 ? '#ffffff' : '#1b3f9c'} roughness={0.6} />
        ))}
      </mesh>
      <mesh position={[0, NET_TOP - NET_H, 0]}>
        <boxGeometry args={[0.015, 0.04, hd * 2]} />
        <meshStandardMaterial color="#1b3f9c" roughness={0.7} />
      </mesh>
    </group>
  )
}

function Rope({ a, b }: { a: [number, number, number]; b: [number, number, number] }) {
  const { pos, quat, len } = useMemo(() => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b)
    const d = vb.clone().sub(va)
    return {
      pos: va.clone().add(vb).multiplyScalar(0.5),
      quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()),
      len: d.length(),
    }
  }, [a, b])
  return (
    <mesh position={pos} quaternion={quat}>
      <cylinderGeometry args={[0.006, 0.006, len, 5]} />
      <meshStandardMaterial color="#e8e4da" roughness={0.9} />
    </mesh>
  )
}

/* ------------------------------ coqueiros ------------------------------ */
const palmAssets = { bark: null as THREE.Texture | null, frond: null as THREE.Texture | null }
function getPalmAssets() {
  if (!palmAssets.bark) { palmAssets.bark = makeBark(); palmAssets.frond = makeFrond() }
  return palmAssets as { bark: THREE.Texture; frond: THREE.Texture }
}

function makeTrunk(len: number, lean: number) {
  const g = new THREE.CylinderGeometry(0.16, 0.3, len, 14, 24, true)
  g.translate(0, len / 2, 0)
  const pos = g.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    const t = y / len
    const swell = 1 + 0.35 * Math.exp(-t * 14) // base alargada
    pos.setX(i, pos.getX(i) * swell + lean * len * t * t)
    pos.setZ(i, pos.getZ(i) * swell)
  }
  g.computeVertexNormals()
  return g
}

function makeFrondGeo(len: number, droop: number) {
  const g = new THREE.PlaneGeometry(len, len * 0.32, 16, 2)
  g.translate(len / 2, 0, 0)
  g.rotateX(-Math.PI / 2) // deita no plano XZ
  const pos = g.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i)
    const t = x / len
    pos.setY(i, len * (0.25 * t - droop * t * t) - Math.abs(z) * 0.35) // arco + dobra em V
  }
  g.computeVertexNormals()
  return g
}

function Palm({ position, scale = 1, rotY = 0, lean = 0.08 }: { position: [number, number, number]; scale?: number; rotY?: number; lean?: number }) {
  const { bark, frond } = getPalmAssets()
  const L = 7.2
  const trunk = useMemo(() => makeTrunk(L, lean), [lean])
  const fronds = useMemo(() => {
    const r = (k: number) => Math.abs(Math.sin(k * 12.9898 + lean * 78.233) * 43758.5453) % 1
    return Array.from({ length: 13 }, (_, i) => ({
      yaw: (i / 13) * Math.PI * 2 + r(i) * 0.3,
      pitch: -0.15 + r(i + 20) * 0.45,
      geo: makeFrondGeo(2.6 + r(i + 40) * 0.9, 0.55 + r(i + 60) * 0.5),
    }))
  }, [lean])
  const crown = useRef<THREE.Group>(null)
  const phase = useMemo(() => Math.random() * 6, [])
  useFrame((s) => {
    if (!crown.current) return
    const t = s.clock.elapsedTime + phase
    crown.current.rotation.z = Math.sin(t * 0.8) * 0.04
    crown.current.rotation.x = Math.cos(t * 0.6) * 0.03
  })
  return (
    <group position={position} scale={scale} rotation={[0, rotY, 0]}>
      <mesh geometry={trunk} castShadow receiveShadow>
        <meshStandardMaterial map={bark} roughness={0.95} />
      </mesh>
      <group ref={crown} position={[lean * L, L, 0]}>
        {fronds.map((f, i) => (
          <group key={i} rotation={[0, f.yaw, 0]}>
            <mesh geometry={f.geo} rotation={[0, 0, f.pitch]} castShadow>
              <meshStandardMaterial map={frond} alphaTest={0.45} side={THREE.DoubleSide} roughness={0.75} />
            </mesh>
          </group>
        ))}
        {[0, 1, 2, 3].map((i) => (
          <mesh key={i} position={[Math.cos(i * 1.6) * 0.2, -0.25 - (i % 2) * 0.1, Math.sin(i * 1.6) * 0.2]} castShadow>
            <sphereGeometry args={[0.16, 12, 10]} />
            <meshStandardMaterial color={i % 2 ? '#5e4423' : '#4f6b2a'} roughness={0.7} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

const RED: [string, string] = ['#e63946', '#f8f5ee'], YELLOW: [string, string] = ['#ffd23f', '#2a7fd4']
export function Props() {
  return (
    <group>
      <Palm position={[-17.6, 0.1, -12.6]} scale={1.05} lean={0.1} rotY={0.4} />
      <Palm position={[-10.5, 0.1, -11]} scale={0.95} lean={-0.07} />
      <Palm position={[18.2, 0.1, -9.4]} scale={1.1} lean={-0.1} rotY={2.2} />
      <Palm position={[22.5, 0.1, -2.6]} scale={0.9} lean={0.07} />
      <Palm position={[1.5, 0.05, -14]} scale={1.0} lean={0.06} rotY={1.2} />
      <Palm position={[-20, 0.2, -2]} scale={1.0} lean={0.08} />
      <Palm position={[22, 0.2, -10]} scale={1.1} lean={-0.08} />
      <Parasol position={[-16.6, 0.15, -5.6]} colors={RED} r={1.75} h={2.6} />
      <Parasol position={[18.6, 0.15, -5.4]} colors={YELLOW} r={1.75} h={2.6} rot={0.5} />
      {/* toalha e prancha */}
      <mesh position={[-11.2, 0.16, -1.2]} rotation={[-Math.PI / 2, 0, 0.3]} receiveShadow>
        <planeGeometry args={[1.8, 0.9]} />
        <meshStandardMaterial color="#ff6b9d" roughness={0.95} />
      </mesh>
      <mesh position={[11, 0.55, -5.5]} rotation={[0, 0, 1.45]} scale={[1, 1, 0.35]} castShadow>
        <capsuleGeometry args={[0.24, 2.3, 8, 20]} />
        <meshStandardMaterial color="#2ec4b6" roughness={0.35} />
      </mesh>
    </group>
  )
}
