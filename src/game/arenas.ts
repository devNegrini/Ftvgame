/**
 * Arenas do circuito. Cada uma é um dos dois cenários 3D (praia ou ginásio) com
 * iluminação, céu, mar e névoa próprios.
 */
export interface ArenaDef {
  id: string
  nome: string
  cidade: string
  base: 'praia' | 'ginasio'
  /** hora do dia (texto do menu) */
  hora: string
  /** cor de destaque do cartão no menu */
  cor: string
  sky: { top: string; mid: string; horizon: string; sun: number; stars: boolean; clouds: number; cloudTint: string }
  sea: { deep: string; shallow: string; sky: string }
  hills: [string, string]
  fog: [string, number, number]
  light: {
    amb: number; ambColor: string
    hemiSky: string; hemiGround: string; hemi: number
    sun: number; sunColor: string; sunPos: [number, number, number]
    rim: number; rimColor: string
  }
  /** refletores (praia à noite) */
  flood: boolean
  /** tom da areia (multiplica a textura) */
  sand: string
  /** ginásio: fundo, névoa e luzes */
  gym?: { bg: string; fog: string; light: string; lightI: number; spot: string; spotI: number }
  /** vento médio (m/s); 0 no ginásio */
  vento: number
  /** clima musical da arena (trilha ambiente) */
  vibe: 'samba' | 'bossa' | 'noite' | 'arena'
}

const DAY_SKY = { top: '#2366c9', mid: '#7cbdf0', horizon: '#ffd6a4', sun: 1, stars: false, clouds: 0.95, cloudTint: '#ffffff' }
const DAY_SEA = { deep: '#0b4fa8', shallow: '#27d3c3', sky: '#bfd8ef' }
const DAY_LIGHT = {
  amb: 0.3, ambColor: '#ffecd6', hemiSky: '#b9d8ff', hemiGround: '#caa06c', hemi: 0.95,
  sun: 3.0, sunColor: '#ffe9cf', sunPos: [-13, 12, 13] as [number, number, number], rim: 2.3, rimColor: '#ffbb6e',
}

export const ARENAS: ArenaDef[] = [
  {
    id: 'farol', nome: 'Praia do Farol', cidade: 'Florianópolis · SC', base: 'praia', hora: 'Fim de tarde', cor: '#ffb347',
    sky: DAY_SKY, sea: DAY_SEA, hills: ['#3f7d4a', '#4c8a52'], fog: ['#efd6bb', 95, 380], light: DAY_LIGHT,
    flood: false, sand: '#eedcc4', vibe: 'bossa', vento: 2.2,
  },
  {
    id: 'copacabana', nome: 'Arena Copacabana', cidade: 'Rio de Janeiro · RJ', base: 'praia', hora: 'Meio-dia', cor: '#2fb6ff',
    sky: { ...DAY_SKY, top: '#1557c9', mid: '#5fb0f5', horizon: '#d8ecff', sun: 0.6, clouds: 0.8 },
    sea: { deep: '#0a5cb8', shallow: '#2fe0d0', sky: '#d4e8ff' }, hills: ['#2f6e3d', '#3c7e46'], fog: ['#dceeff', 90, 420],
    light: { ...DAY_LIGHT, amb: 0.42, ambColor: '#ffffff', hemiSky: '#cfe6ff', hemi: 1.1, sun: 3.4, sunColor: '#fffaf0', sunPos: [-4, 22, 8], rim: 1.2, rimColor: '#ffffff' },
    flood: false, sand: '#fff6ea', vibe: 'samba', vento: 1.6,
  },
  {
    id: 'ipanema', nome: 'Pôr do Sol em Ipanema', cidade: 'Rio de Janeiro · RJ', base: 'praia', hora: 'Pôr do sol', cor: '#ff6f61',
    sky: { top: '#3a3f8f', mid: '#e0707a', horizon: '#ffb057', sun: 1.8, stars: false, clouds: 0.9, cloudTint: '#ffb9a0' },
    sea: { deep: '#2a3a8a', shallow: '#c87a8a', sky: '#ffb08a' }, hills: ['#4a3a5e', '#5a4468'], fog: ['#f0a98a', 60, 320],
    // sol quente e rasante, preenchimento frio (lilás) vindo do céu: sombras arroxeadas em vez de tudo laranja
    light: { amb: 0.28, ambColor: '#d9c2d6', hemiSky: '#9c8fd0', hemiGround: '#a07a62', hemi: 1.0, sun: 2.4, sunColor: '#ffc292', sunPos: [-18, 5, 12], rim: 2.4, rimColor: '#ff8c56' },
    flood: false, sand: '#eedfdc', vibe: 'bossa', vento: 2.6,
  },
  {
    id: 'jeri', nome: 'Noite em Jericoacoara', cidade: 'Jijoca · CE', base: 'praia', hora: 'Noite · refletores', cor: '#7b6cff',
    sky: { top: '#050a1f', mid: '#0e1a3e', horizon: '#26305a', sun: 0, stars: true, clouds: 0.25, cloudTint: '#5a6a9a' },
    sea: { deep: '#040c26', shallow: '#123a5a', sky: '#1a2848' }, hills: ['#0e1a22', '#132228'], fog: ['#0c1430', 50, 260],
    light: { amb: 0.12, ambColor: '#9fb4ff', hemiSky: '#3a4a8a', hemiGround: '#3a2a1a', hemi: 0.35, sun: 0.6, sunColor: '#a8bcff', sunPos: [10, 30, -20], rim: 0.5, rimColor: '#6a7aff' },
    flood: true, sand: '#e4dcd0', vibe: 'noite', vento: 4.0,
  },
  {
    id: 'dunas', nome: 'Arena das Dunas', cidade: 'Natal · RN', base: 'praia', hora: 'Manhã', cor: '#ffd23f',
    sky: { ...DAY_SKY, top: '#2e7ad6', mid: '#9bd0f5', horizon: '#fff0c8', sun: 0.9, clouds: 0.6 },
    sea: { deep: '#0c62b0', shallow: '#3ae8d6', sky: '#e2f0ff' }, hills: ['#e8cf98', '#dcc08c'], fog: ['#fff2dc', 80, 400],
    light: { ...DAY_LIGHT, amb: 0.36, ambColor: '#fff4e0', sun: 3.2, sunColor: '#fff1d8', sunPos: [14, 14, 10], rim: 1.6, rimColor: '#ffd9a0' },
    flood: false, sand: '#fff0d8', vibe: 'samba', vento: 3.2,
  },
  {
    id: 'circuito', nome: 'Ginásio do Circuito', cidade: 'São Paulo · SP', base: 'ginasio', hora: 'Arena coberta', cor: '#2f7bff',
    sky: DAY_SKY, sea: DAY_SEA, hills: ['#3f7d4a', '#4c8a52'], fog: ['#1f232b', 50, 130], light: DAY_LIGHT,
    flood: false, sand: '#ffffff', vibe: 'arena', vento: 0,
    gym: { bg: '#14171d', fog: '#1f232b', light: '#fff3e0', lightI: 2.6, spot: '#fff1dc', spotI: 180 },
  },
  {
    id: 'planalto', nome: 'Arena do Planalto', cidade: 'Brasília · DF', base: 'ginasio', hora: 'Luz fria · final', cor: '#5fd3ff',
    sky: DAY_SKY, sea: DAY_SEA, hills: ['#3f7d4a', '#4c8a52'], fog: ['#141c2a', 45, 120], light: DAY_LIGHT,
    flood: false, sand: '#f0f4ff', vibe: 'arena', vento: 0,
    gym: { bg: '#0a1220', fog: '#13203a', light: '#d4e4ff', lightI: 2.9, spot: '#bcd4ff', spotI: 220 },
  },
  {
    id: 'mineirinho', nome: 'Ginásio das Gerais', cidade: 'Belo Horizonte · MG', base: 'ginasio', hora: 'Luz quente', cor: '#ff8a1f',
    sky: DAY_SKY, sea: DAY_SEA, hills: ['#3f7d4a', '#4c8a52'], fog: ['#2a1f18', 45, 120], light: DAY_LIGHT,
    flood: false, sand: '#ffe8cc', vibe: 'arena', vento: 0,
    gym: { bg: '#1c120a', fog: '#2e1f14', light: '#ffd09c', lightI: 2.4, spot: '#ffbc7e', spotI: 200 },
  },
]

export const arenaById = (id: string) => ARENAS.find((a) => a.id === id) ?? ARENAS[0]
/** compatibilidade com a preferência antiga ('praia' | 'ginasio') */
export const migrateArena = (v: string | null) => (v === 'praia' ? 'farol' : v === 'ginasio' ? 'circuito' : v && ARENAS.some((a) => a.id === v) ? v : 'circuito')
/** lugares da carreira que o narrador fala no lugar do nome da arena (têm áudio próprio) */
export const LOCAIS = ['Copacabana', 'Ipanema', 'Recife', 'Florianópolis', 'Salvador', 'Brasília', 'Maceió', 'Goiânia', 'Atenas', 'Rio de Janeiro', 'São Paulo', 'Belo Horizonte', 'Cascavel']
