/**
 * Extrai as falas do narrador para gerar os áudios (scripts/voz/gerar.py).
 * Cada fala vira um molde com § no lugar dos nomes/números; os valores possíveis desses
 * espaços (jogadores, duplas, arenas, números) saem como "slots" gerados à parte.
 * Uso (na raiz do projeto): npx esbuild scripts/voz/frases.ts --bundle --platform=node --format=esm --outfile=/tmp/frases.mjs && node /tmp/frases.mjs > frases.json
 */
import { readFileSync } from 'node:fs'
import { N } from '../../src/game/narrator'
import { CHARACTERS } from '../../src/game/characters'
import { ARENAS, LOCAIS } from '../../src/game/arenas'

const S = '§'
const moldes = new Set<string>()
const add = (x: string | string[]) => (Array.isArray(x) ? x : [x]).forEach((t) => moldes.add(t))
for (const v of Object.values(N)) add(typeof v === 'function' ? (v as (...a: string[]) => string[])(S, S, S, S) : v)
// frases fixas faladas pela interface
add(['Narrador ligado! Bora pro jogo!', 'Que pancada! Ponto para a dupla azul!'])
// falas do narrador nos diálogos dos modos (os ${...} viram espaços)
// rodar a partir da raiz do projeto
const modes = readFileSync('src/game/modes.ts', 'utf8') + readFileSync('src/game/carreira.ts', 'utf8')
for (const m of modes.matchAll(/who: 'narrador', text: `([^`]*)`/g)) add(m[1].replace(/\$\{[^}]+\}/g, S))
for (const m of modes.matchAll(/say\(\[?`([^`]*)`/g)) add(m[1].replace(/\$\{[^}]+\}/g, S))

const nomes = CHARACTERS.map((c) => c.nome)
const duplas: string[] = []
for (const a of nomes) for (const b of nomes) if (a !== b) duplas.push(`${a} e ${b}`)
const slots = [...nomes, ...duplas, ...ARENAS.map((a) => a.nome), ...LOCAIS, ...Array.from({ length: 61 }, (_, i) => String(i))]
// nome ou lugar escrito direto na frase também é emenda no jogo (clipsFor): vira espaço aqui
const fixos = new RegExp([...slots].filter((v) => !/^\d/.test(v)).sort((a, b) => b.length - a.length).join('|') + '|\\d+', 'gu')
console.log(JSON.stringify({ moldes: [...moldes].map((m) => m.replace(fixos, S)), slots }, null, 1))
