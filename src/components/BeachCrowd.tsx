/**
 * Torcida da praia com os mesmos impostores realistas do ginásio (public/torcida/atlas.webp,
 * humanos do MPFB2 renderizados no Blender): cartões virados para a câmera, um único draw call.
 * Na praia só entram as variações de roupa leve (camiseta/top) e todos ficam de pé: o quadro
 * "sentado" foi renderizado numa cadeira e flutuaria sobre a areia.
 * Reage aos lances como a do ginásio: o lado que fez o ponto pula com os braços para cima
 * e, nas cortadas, parte da torcida levanta os braços.
 */
import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { session } from '../game/session'
import type { GameEvent } from '../game/types'
import { duneHeight, useArena } from './World'
import { FAN_GLSL } from '../game/fanShader'

export interface BeachFan { x: number; z: number; team: number }

/** colunas do atlas com roupa de verão (sem jaqueta nem camisa xadrez de manga longa) */
const LIGHT_CLOTHES = [1, 2, 3, 4, 6, 7, 10, 11]

export function BeachCrowd({ fans }: { fans: BeachFan[] }) {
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
    const n = fans.length
    const P = new Float32Array(n * 3), V = new Float32Array(n), S = new Float32Array(n), T = new Float32Array(n)
    fans.forEach((f, i) => {
      P[i * 3] = f.x; P[i * 3 + 1] = duneHeight(f.x, f.z) + 0.04; P[i * 3 + 2] = f.z
      const seed = (Math.sin(i * 91.7 + f.x * 12.3) * 43758.5453) % 1
      S[i] = Math.abs(seed)
      V[i] = LIGHT_CLOTHES[(i * 5 + Math.floor(S[i] * 7)) % LIGHT_CLOTHES.length]
      T[i] = f.team
    })
    g.setAttribute('aPos', new THREE.InstancedBufferAttribute(P, 3))
    g.setAttribute('aVar', new THREE.InstancedBufferAttribute(V, 1))
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(S, 1))
    g.setAttribute('aTeam', new THREE.InstancedBufferAttribute(T, 1))
    g.instanceCount = n
    return g
  }, [fans])

  const mat = useMemo(() => new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      map: { value: null }, uTime: { value: 0 }, uCheer: { value: new THREE.Vector2(-99, -99) }, uWave: { value: -99 },
      // fim de tarde: luz quente de frente e um pouco de céu azul nas sombras do cartão
      uSun: { value: new THREE.Color('#fff0dc') }, uSky: { value: new THREE.Color('#bcd2ec') },
    }]),
    vertexShader: `
      attribute vec3 aPos; attribute float aVar; attribute float aSeed; attribute float aTeam;
      uniform float uTime; uniform vec2 uCheer; uniform float uWave;
      varying vec2 vUv; varying float vShade; varying float vH; varying float vNear; varying vec3 vFan;
      #include <fog_pars_vertex>
      void main(){
        float t0 = aTeam < 0.5 ? uCheer.x : uCheer.y;
        float age = uTime - t0 - aSeed * 0.35;
        float k = (age > 0.0 && age < 2.6) ? 1.0 : 0.0;
        float wage = uTime - uWave - aSeed * 0.5;
        float w = (wage > 0.0 && wage < 1.2 && aSeed > 0.5) ? 1.0 : 0.0;
        float frame = 1.0;                                    // 1 em pé, 2 braços para cima
        if (k > 0.5) frame = fract(age * 1.4 + aSeed * 3.0) > 0.45 ? 2.0 : 1.0;
        else if (w > 0.5) frame = 2.0;
        float hop = k * abs(sin(age * 7.5 + aSeed * 6.0)) * 0.18;
        float s = 0.84 + 0.12 * fract(aSeed * 13.7);
        vec3 toCam = cameraPosition - aPos; toCam.y = 0.0;
        vec3 fwd = normalize(toCam);
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
        // balanço do peso de um pé para o outro
        float sway = sin(uTime * (0.9 + aSeed) + aSeed * 40.0) * 0.02 * position.y;
        vec3 wp = aPos + right * (position.x * 1.05 * s + sway) + vec3(0.0, (position.y * 2.1 - 0.08) * s + hop, 0.0);
        // perto da câmera (replay, saque, órbita do ponto) o torcedor some: nunca fica na frente da jogada
        vNear = smoothstep(7.5, 9.0, distance(cameraPosition, aPos + vec3(0.0, 1.0, 0.0)));
        vUv = vec2((aVar + uv.x) / 12.0, (2.0 - frame + uv.y) / 3.0);
        vShade = 0.88 + 0.12 * fract(aSeed * 7.3);
        vH = position.y;
        vFan = vec3(aVar, aSeed, 2.0 - frame); // figura, sorteio e linha do atlas
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D map; uniform vec3 uSun; uniform vec3 uSky;
      varying vec2 vUv; varying float vShade; varying float vH; varying float vNear; varying vec3 vFan;
      #include <fog_pars_fragment>
      ${FAN_GLSL}
      void main(){
        if (vNear < 0.02 || fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > vNear) discard;
        // dentro do quadro da figura: x −0,5..0,5 e altura 0..1
        float v = floor(vFan.x + 0.5), waist = fanWaist(v), y = vH;
        vec2 uv = vUv;
        bool shorts = v < 9.5 || v > 10.5;                      // a figura 10 já está de short
        float hem = waist * (0.52 + 0.12 * fract(vFan.y * 5.3)); // barra da bermuda
        if (shorts && y < hem * 0.92) {
          // perna de fora: mais fina que a calça
          float x = uv.x * 12.0 - v - 0.5, side = x < 0.0 ? -1.0 : 1.0;
          float mid = side * waist * mix(0.40, 0.24, y / waist);
          uv.x = (v + 0.5 + mid + (x - mid) * 1.42) / 12.0;
        }
        vec4 c = texture2D(map, uv);
        if (c.a < 0.5) discard;
        vec3 tint = fanColor(vFan.y * 7.13);
        if (y > waist - 0.01) c.rgb = fanShirt(c.rgb, v, y, tint, step(0.35, fract(vFan.y * 3.7)));
        else if (shorts && (y < 0.1 || fanIsSkin(c.rgb) < 0.5)) {
          float lum = dot(c.rgb, vec3(0.3, 0.55, 0.15)) / (v == 4.0 || v == 7.0 ? 0.035 : 0.16);
          if (y < hem) c.rgb = fanSkin(v) * mix(0.82, 1.08, clamp(lum - 0.4, 0.0, 1.0)) * (y < hem * 0.5 && y > 0.1 ? 1.0 : 0.94);
          else c.rgb = fanColor(vFan.y * 11.9 + 0.37) * 0.8 * clamp(lum, 0.55, 1.35);
        }
        // pés mais escuros (contato com a areia), cabeça pega mais céu
        float ao = smoothstep(0.0, 0.18, vH) * 0.25 + 0.75;
        vec3 light = mix(uSky, uSun, 0.55 + 0.45 * vH) * ao;
        gl_FragColor = vec4(c.rgb * light * vShade, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }), [])
  useEffect(() => { mat.uniforms.map.value = atlas }, [mat, atlas])

  // luz do cartão segue a arena: de dia ≈ como antes; no pôr do sol fica quente/lilás; à noite, refletores
  const th = useArena()
  useEffect(() => {
    const L = th.light
    const k = THREE.MathUtils.clamp(L.sun / 3, 0, 1.15)
    const sun = (mat.uniforms.uSun.value as THREE.Color).set(L.sunColor).lerp(new THREE.Color('#ffffff'), 0.25).multiplyScalar(0.35 + 0.65 * k)
    const sky = (mat.uniforms.uSky.value as THREE.Color).set(L.hemiSky).lerp(new THREE.Color('#ffffff'), 0.15).multiplyScalar(THREE.MathUtils.clamp(L.hemi / 0.95, 0.3, 1.1) * (0.55 + 0.45 * Math.min(k, 1)))
    if (th.flood) { sun.lerp(new THREE.Color('#fff4e6').multiplyScalar(0.82), 0.75); sky.multiplyScalar(1.3) }
  }, [mat, th])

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

  // sombra de contato de cada torcedor (círculo suave alongado para o lado oposto ao sol)
  const blob = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const x = c.getContext('2d')!
    const gr = x.createRadialGradient(32, 32, 2, 32, 32, 32)
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)')
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64)
    return new THREE.CanvasTexture(c)
  }, [])
  const blobs = useMemo(() => {
    const shade = new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, opacity: 0.8 })
    // a sombra some junto com o torcedor que está perto demais da câmera
    shade.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vNear;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvNear = smoothstep(7.5, 9.0, distance(cameraPosition, (modelMatrix * instanceMatrix * vec4(0.0, 1.0, 0.0, 1.0)).xyz));')
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vNear;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vNear;')
    }
    const m = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.9, 1.5).rotateX(-Math.PI / 2),
      shade,
      fans.length,
    )
    const o = new THREE.Object3D()
    fans.forEach((f, i) => {
      o.position.set(f.x + 0.25, duneHeight(f.x, f.z) + 0.07, f.z - 0.35)
      o.rotation.set(0, -0.75, 0)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
    })
    m.renderOrder = 1
    return m
  }, [fans, blob])

  return (
    <>
      <primitive object={blobs} />
      <mesh geometry={geo} material={mat} frustumCulled={false} />
    </>
  )
}
