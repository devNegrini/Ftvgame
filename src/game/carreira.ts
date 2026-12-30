/**
 * Carreira: a história do futevôlei no Brasil, uma temporada por ano marcante, de 1965 a hoje.
 * Cada temporada é um campeonato (quartas, semi e final) com o troféu daquele ano e as regras da época:
 *  - até o começo dos anos 90 a rede fica a 2,43 m e são obrigatórios 2 ou 3 toques;
 *  - o Shark Attack só existe a partir de 2002, quando foi inventado;
 *  - jogadores: quartetos e duplas nos anos 60 e 70 (as fontes falam em seis por lado bem no começo, mas
 *    com 12 em quadra o jogo ficou cheio demais: 1965 é 4 contra 4), trincas (dois em quadra e um reserva)
 *    dos anos 80 até meados dos 90, duplas daí em diante e quartetos no Mundial 4x4;
 *  - pontos: set de 15 (limite 17) até os anos 90, com todo rali valendo ponto ou, se o jogador ligar, com a
 *    vantagem da época (só marca quem saca); 18 corridos depois, com
 *    semifinal e final em melhor de três; 25 no 4x4.
 *
 * `fato` é o que aconteceu de verdade; o campeonato do jogo só leva nome oficial quando houve um naquele ano.
 * Fontes: Federação Paulista de Futevôlei (futevoleisp.com.br/historia-do-futevolei), PL 1520/2015 da Câmara do
 * Rio (relato de Tatá), Footvolley4ever ("Põe na Prateleira": rede, toques, TV e Shark), TCC da UFF que cita o
 * documentário "Futevôlei As Origens" (Shark em 2002), Wikipedia (anos 70), Time Out Rio (4x4 de 2012),
 * Topend Sports (2016), Atletis (2022) e imprensa do Paraná (Cascavel, 2026).
 * Regras: "Regras Oficiais de Futevôlei" (oocities.org/futevoleibrasil/regras.html, sem data; o site é de 1998 a
 * 2008): 18 × 9 m, vantagem, formas A (15, limite 17) e B (dois sets de 12 e o terceiro corrido) e 4x4 com reserva.
 * Final do Mundial de 2003 na Itália: 18-14, 14-18 e 15-8 (futevolei.com.br/italia.html). Livro da FIFv de 2019:
 * 18 pontos, semifinal e final em 18, 18 e 15. Mundial 4x4: 25 pontos sem diferença de 2, rede a 2 m e bicicleta
 * valendo 2 (Wikipédia). Nenhuma fonte fala em quadra de 16 × 9: a oficial sempre aparece com 18 × 9.
 * Aproximações: o ano em que a vantagem acabou não está documentado (entre as regras antigas e a final de 2003),
 * nem os pontos dos torneios dos anos 60 e 70 (aqui, os do vôlei e das regras antigas).
 * 1975, 1982 e 1992 representam "anos 70", "começo dos 80" e "começo dos 90": as fontes não dão o ano exato.
 */
import { useHud } from './store'
import { startMatch } from './session'
import { CHARACTERS, charById, type Chars4 } from './characters'
import { bumpStats } from './stats'
import { type Rules, type SetSpec } from './constants'
import { ROUNDS, goMenuPage, others, setPost, type Line } from './modes'
import type { Difficulty } from './types'

interface Ctx { eu: string; par: string }
export interface Season {
  ano: number
  torneio: string
  cidade: string
  /** o que aconteceu de verdade no ano */
  fato: string
  /** arena de cada fase e o nome do lugar (o cenário é o mais parecido que o jogo tem) */
  fases: { arena: string; local: string }[]
  /** mudança de regra que estreia aqui */
  novidade?: { titulo: string; texto: string }
  intro: (c: Ctx) => Line[]
  campeao: (c: Ctx) => Line[]
}

/** ano em que cada regra mudou */
export const ANO_REDE = 1992, ANO_SHARK = 2002
const VANTAGEM: SetSpec = { to: 15, lead: 2, cap: 17, sideOut: true, swap: 5 }
const DOZE: SetSpec = { to: 12, lead: 1, cap: 0, sideOut: true, swap: 4 }
const CORRIDO: SetSpec = { to: 18, lead: 2, cap: 0, sideOut: false, swap: 6 }
const DECISIVO: SetSpec = { ...CORRIDO, to: 15, swap: 5 }
const QUARTETO: SetSpec = { to: 25, lead: 1, cap: 0, sideOut: false, swap: 5 }

/** formato dos sets no ano e na fase (0 = quartas, 1 = semifinal, 2 = final) */
function setsFor(ano: number, fase: number): SetSpec[] {
  if (ano < 1998) return [VANTAGEM]
  if (ano < ANO_SHARK) return fase < 2 ? [VANTAGEM] : [DOZE, DOZE, { ...DOZE, lead: 2, sideOut: false }]
  if (ano === 2012) return fase < 1 ? [QUARTETO] : [QUARTETO, QUARTETO, { ...QUARTETO, to: 15 }]
  return fase < 1 ? [CORRIDO] : [CORRIDO, CORRIDO, DECISIVO]
}
/** jogadores de cada lado */
const sideFor = (ano: number): Rules['side'] => (ano <= 1967 || ano === 1975 || ano === 2012 ? 4 : 2)

/** o ano tinha vantagem? (vira opção: metade dos ralis não mexe no placar e parecia ponto perdido) */
export const temVantagem = (ano: number) => ano < ANO_SHARK

export const rulesFor = (ano: number, fase = 0, vantagem = false): Rules => ({
  shark: ano >= ANO_SHARK, netH: ano === 2012 ? 2 : ano < ANO_REDE ? 2.43 : 2.2, minTouches: ano < ANO_REDE ? 2 : 1,
  halfW: 9, side: sideFor(ano), reserve: ano >= 1980 && ano < 1995, sets: setsFor(ano, fase).map((x) => ({ ...x, sideOut: x.sideOut && vantagem })), bike2: ano === 2012,
})

/** "15 com vantagem", "2 sets de 18"… */
export function setsLabel(sets: SetSpec[]) {
  const [a] = sets
  return `${sets.length > 1 ? `melhor de 3 sets de ${a.to}` : `até ${a.to}`}${a.sideOut ? ' com vantagem' : ''}`
}
export const sideLabel = (r: Rules) => (r.reserve ? 'Trinca: 2 em quadra e 1 reserva' : r.side === 2 ? 'Duplas' : `${r.side} contra ${r.side}`)

/* ------------------------------------------------------------------ níveis */

export const NIVEIS: { id: Difficulty; nome: string; desc: string; cor: string }[] = [
  { id: 'easy', nome: 'Fácil', desc: 'Rivais lentos, que erram bastante.', cor: '#3bd46b' },
  { id: 'normal', nome: 'Normal', desc: 'Jogo equilibrado.', cor: '#7fe3ff' },
  { id: 'hard', nome: 'Difícil', desc: 'Rivais rápidos, que erram pouco.', cor: '#ff9a3c' },
  { id: 'ultimate', nome: 'Ultimate', desc: 'O mais difícil: defendem quase tudo, atacam mais forte e a sua defesa tem menos tempo.', cor: '#ff3b5c' },
]
const ORDEM = NIVEIS.map((n) => n.id)
export const nivelById = (id: Difficulty) => NIVEIS.find((n) => n.id === id) ?? NIVEIS[1]

const f = (arena: string, local: string) => ({ arena, local })

export const SEASONS: Season[] = [
  {
    ano: 1965, torneio: 'Torneio do Posto 6', cidade: 'Copacabana, Rio de Janeiro',
    fato: 'Com o futebol proibido na praia, Octávio de Moraes, o Tatá, e os amigos levam a bola para a rede de vôlei. Em 1965 o jogo chega ao Posto 6 e ganha nome: quase foi "pévolei", ficou futevôlei.',
    fases: [f('copacabana', 'Copacabana'), f('copacabana', 'Copacabana'), f('ipanema', 'Copacabana')],
    intro: (c) => [
      { who: 'tecnica', text: `Senta aqui, ${c.eu}. Este álbum guarda a história inteira do futevôlei. Você e ${c.par} vão jogar cada página.` },
      { who: 'narrador', text: `Copacabana, anos sessenta. A bola não pode rolar na areia, então a turma do Posto Seis joga por cima da rede.` },
      { who: 'tecnica', text: `Aqui são quatro de cada lado, rede alta e set de 15. E nada de Shark, que ponto se faz de cabeça!` },
    ],
    campeao: (c) => [{ who: 'narrador', text: `${c.eu} e ${c.par} são os primeiros campeões do Posto Seis!` }, { who: 'tecnica', text: `Primeira taça do álbum. Tem muita página pela frente.` }],
  },
  {
    ano: 1967, torneio: 'Taça Castelinho', cidade: 'Ipanema, Rio de Janeiro',
    fato: 'Carlinhos Niemeyer filma o futevôlei em frente ao Castelinho, e o jogo aparece na televisão e no cinema pela primeira vez. Seis por lado era gente demais, a bola não caía: nos anos 60 e 70 também se jogava em quartetos.',
    fases: [f('copacabana', 'Ipanema'), f('ipanema', 'Ipanema'), f('ipanema', 'Ipanema')],
    intro: (c) => [
      { who: 'narrador', text: `Tem câmera na praia! Hoje o futevôlei vai parar no cinema.` },
      { who: c.par, text: `Capricha no peito, ${c.eu}. Vai que a gente aparece no jornal da sessão das oito!` },
    ],
    campeao: () => [{ who: 'narrador', text: `Corta! Essa cena ficou perfeita: temos campeões no Castelinho!` }],
  },
  {
    ano: 1968, torneio: 'Copa das Duplas', cidade: 'Constante Ramos, Copacabana',
    fato: 'O jogo chega à altura da Rua Constante Ramos. Os times, que começaram com até seis de cada lado, encolhem: joga-se em dupla e até um contra um.',
    fases: [f('copacabana', 'Copacabana'), f('copacabana', 'Copacabana'), f('ipanema', 'Copacabana')],
    intro: (c) => [
      { who: 'tecnica', text: `Eram quatro de cada lado, agora são só dois. Em dupla não tem onde se esconder: cada um cobre metade da quadra.` },
      { who: c.par, text: `Eu recebo, você levanta, eu ataco. Depois a gente troca.` },
    ],
    campeao: (c) => [{ who: 'narrador', text: `Dois contra dois, e a dupla é ${c.eu} e ${c.par}!` }],
  },
  {
    ano: 1975, torneio: 'Taça dos Estados', cidade: 'Recife, Salvador e Florianópolis',
    fato: 'Nos anos 70 o futevôlei sai do Rio e se espalha por Recife, Salvador, Brasília, Goiânia, Santos e Florianópolis.',
    fases: [f('dunas', 'Recife'), f('farol', 'Florianópolis'), f('copacabana', 'Salvador')],
    intro: (c) => [
      { who: 'narrador', text: `O futevôlei pegou a estrada. Agora tem rede armada de norte a sul.` },
      { who: 'tecnica', text: `Aqui se joga em quarteto, ${c.eu}. E cada praia tem o seu vento: olha a setinha antes de sacar.` },
    ],
    campeao: () => [{ who: 'narrador', text: `Do Recife a Florianópolis, não teve quem parasse essa dupla!` }],
  },
  {
    ano: 1982, torneio: 'Desafio da TV', cidade: 'Rio de Janeiro',
    fato: 'No começo dos anos 80, Luciano do Valle promove desafios de futevôlei ao vivo na Bandeirantes. A rede tinha 2,43 m, o set era com vantagem e o jogo era das trincas: dois em quadra e um na reserva.',
    fases: [f('ipanema', 'Ipanema'), f('copacabana', 'Copacabana'), f('jeri', 'Copacabana')],
    intro: (c) => [
      { who: 'narrador', text: `Estamos ao vivo! O Brasil inteiro vai ver futevôlei na sala de casa.` },
      { who: c.par, text: `Ao vivo? Então minha mãe tá vendo. E olha, agora a gente é trinca: cansou, pausa e chama o reserva!` },
    ],
    campeao: (c) => [{ who: 'narrador', text: `Você viu ao vivo! ${c.eu} e ${c.par} vencem o Desafio da TV!` }],
  },
  {
    ano: 1988, torneio: '1º Campeonato Brasileiro', cidade: 'Brasília',
    fato: 'Em agosto de 1988, segundo o relato de Tatá, Brasília recebe o primeiro Campeonato Brasileiro. Vence a trinca Ayrton, Beto e Renan.',
    fases: [f('farol', 'Brasília'), f('farol', 'Brasília'), f('planalto', 'Brasília')],
    intro: (c) => [
      { who: 'narrador', text: `Praia sem mar! A capital do país recebe o primeiro Campeonato Brasileiro de Futevôlei.` },
      { who: 'tecnica', text: `Agora é oficial, ${c.eu}. Quem ganhar aqui é campeão do Brasil.` },
    ],
    campeao: (c) => [{ who: 'narrador', text: `Campeões do Brasil! ${c.eu} e ${c.par} fazem história em Brasília!` }],
  },
  {
    ano: 1989, torneio: 'Taça Carioca', cidade: 'Copacabana, Rio de Janeiro',
    fato: 'Nasce no Rio a ACAF, Associação Carioca de Futevôlei, a primeira associação do esporte.',
    fases: [f('copacabana', 'Copacabana'), f('ipanema', 'Ipanema'), f('copacabana', 'Copacabana')],
    intro: (c) => [
      { who: 'tecnica', text: `De volta para casa. Os cariocas montaram a primeira associação, e agora tem tabela, juiz e tudo.` },
      { who: c.par, text: `Tem juiz? Então vou parar de discutir se a bola foi fora.` },
    ],
    campeao: () => [{ who: 'narrador', text: `A taça carioca tem dono, e o calçadão aplaude de pé!` }],
  },
  {
    ano: 1990, torneio: 'Campeonato Brasileiro', cidade: 'Maceió',
    fato: 'Depois de duas edições em Brasília, o Brasileiro vai para Maceió, e o time de Renan fica com o título de novo.',
    fases: [f('dunas', 'Maceió'), f('ipanema', 'Maceió'), f('jeri', 'Maceió')],
    intro: (c) => [
      { who: 'narrador', text: `Mar verde, coqueiro e jangada: o Brasileiro chegou ao Nordeste.` },
      { who: 'tecnica', text: `Aproveita, ${c.eu}: é o último campeonato do álbum com a rede lá em cima.` },
    ],
    campeao: () => [{ who: 'narrador', text: `Maceió consagra os campeões brasileiros! Que festa na areia!` }],
  },
  {
    ano: 1992, torneio: 'Copa Rede Nova', cidade: 'Rio de Janeiro',
    fato: 'No começo dos anos 90 Ayrton Brandão baixa a rede de 2,43 m para 2,20 m e libera a devolução no primeiro toque. O jogo passa a ser do ataque.',
    novidade: { titulo: 'REDE NOVA: 2,20 m', texto: 'A rede baixou 23 centímetros e a primeira bola já pode voltar direto: use DEVOLVER na recepção para pegar os rivais fora do lugar.' },
    fases: [f('ipanema', 'Ipanema'), f('copacabana', 'Copacabana'), f('copacabana', 'Copacabana')],
    intro: (c) => [
      { who: 'tecnica', text: `Olha só: baixaram a rede para dois metros e vinte! E agora vale devolver de primeira. As trincas estão com os dias contados.` },
      { who: c.par, text: `Rede baixa? Hoje minha cabeçada vai fazer buraco na areia.` },
    ],
    campeao: () => [{ who: 'narrador', text: `Rede nova, jogo novo, e já temos campeões!` }],
  },
  {
    ano: 1998, torneio: 'Brasileiro da CBFv', cidade: 'Goiânia',
    fato: 'É fundada em Goiânia a Confederação Brasileira de Futevôlei (CBFv), que passa a organizar os campeonatos brasileiros.',
    fases: [f('mineirinho', 'Goiânia'), f('mineirinho', 'Goiânia'), f('circuito', 'Goiânia')],
    intro: (c) => [
      { who: 'narrador', text: `O futevôlei agora tem confederação, e a casa dela é Goiânia.` },
      { who: 'tecnica', text: `Ginásio não tem vento, ${c.eu}. Aqui só ganha quem tem técnica.` },
    ],
    campeao: (c) => [{ who: 'narrador', text: `${c.eu} e ${c.par} são campeões do Brasileiro em Goiânia!` }],
  },
  {
    ano: 2002, torneio: 'Circuito Brasileiro', cidade: 'Brasília, Recife e Goiânia',
    fato: 'O ano que mudou tudo: Léo Tubarão cria a cortada com a sola do pé por cima da rede, o Shark Attack. No mesmo ano nascem o Circuito Brasileiro masculino e a Federação Internacional (FIFv).',
    novidade: { titulo: 'SHARK ATTACK LIBERADO', texto: 'Com a bola levantada perto da rede, segure TOCAR (ATACAR no celular) e solte antes de ela chegar: o atleta salta e desce a sola do pé. No máximo da força, vira bicicleta. Cuidado: os rivais também aprenderam.' },
    fases: [f('planalto', 'Brasília'), f('dunas', 'Recife'), f('mineirinho', 'Goiânia')],
    intro: (c) => [
      { who: 'narrador', text: `Preparem-se: o futevôlei nunca mais vai ser o mesmo.` },
      { who: 'tecnica', text: `Um carioca apareceu cortando com a sola do pé, por cima da rede! Estão chamando de Shark Attack.` },
      { who: c.par, text: `Com o PÉ? Lá em cima? ${c.eu}, a gente precisa aprender isso agora.` },
    ],
    campeao: (c) => [{ who: 'narrador', text: `É a era do tubarão! ${c.eu} e ${c.par} vencem o Circuito Brasileiro!` }, { who: 'tecnica', text: `Quem não souber dar Shark daqui para a frente vai ficar olhando a bola passar.` }],
  },
  {
    ano: 2003, torneio: '1º Campeonato Mundial', cidade: 'Atenas, Grécia',
    fato: 'A FIFv organiza em Atenas o primeiro Campeonato Mundial, com 18 duplas. Helinho e Magrão são os primeiros campeões do mundo. A vantagem ficou para trás: todo rali vale ponto, em sets de 18.',
    fases: [f('dunas', 'Atenas'), f('ipanema', 'Atenas'), f('jeri', 'Atenas')],
    intro: (c) => [
      { who: 'narrador', text: `Da areia de Copacabana para a terra dos deuses: começa o primeiro Mundial!` },
      { who: c.par, text: `${c.eu}, aprendi uma palavra em grego: vitória. Quer dizer, em português mesmo.` },
    ],
    campeao: (c) => [{ who: 'narrador', text: `Campeões do mundo! ${c.eu} e ${c.par} no topo do Olimpo!` }],
  },
  {
    ano: 2004, torneio: 'Campeonato Mundial', cidade: 'Brasília',
    fato: 'Em abril o Mundial é disputado no Brasil pela primeira vez, em Brasília. Belo e Marcelinho ficam com o título.',
    fases: [f('farol', 'Brasília'), f('planalto', 'Brasília'), f('planalto', 'Brasília')],
    intro: (c) => [
      { who: 'narrador', text: `O mundo inteiro na capital: o Mundial agora é em casa.` },
      { who: 'tecnica', text: `Jogar em casa pesa, ${c.eu}. Respira e joga simples: passe, levantada, ataque.` },
    ],
    campeao: () => [{ who: 'narrador', text: `O título mundial fica no Brasil! Brasília vem abaixo!` }],
  },
  {
    ano: 2006, torneio: 'Campeonato Brasileiro', cidade: 'Goiânia',
    fato: 'A CBFv oficializa o Brasileiro feminino, com a primeira etapa em Goiânia. As campeãs são Marcinha e Lana, do Distrito Federal.',
    fases: [f('circuito', 'Goiânia'), f('mineirinho', 'Goiânia'), f('mineirinho', 'Goiânia')],
    intro: () => [
      { who: 'tecnica', text: `Esperei muito por esta página: agora as mulheres também têm o seu Campeonato Brasileiro.` },
      { who: 'taina', text: `E quem duvidava que venha receber o meu Shark.` },
    ],
    campeao: () => [{ who: 'narrador', text: `Goiânia lotada, e que final! Temos campeões brasileiros!` }],
  },
  {
    ano: 2007, torneio: '1º Circuito Mundial', cidade: 'Etapas pelo Brasil',
    fato: 'É criado o primeiro Circuito Mundial de Futevôlei masculino: em vez de um torneio só, etapas ao longo do ano.',
    fases: [f('copacabana', 'Rio de Janeiro'), f('planalto', 'Brasília'), f('circuito', 'São Paulo')],
    intro: (c) => [
      { who: 'narrador', text: `Mala pronta: agora o Mundial é um circuito, com uma etapa atrás da outra.` },
      { who: c.par, text: `Praia, ginásio, avião. ${c.eu}, você trouxe o protetor solar?` },
    ],
    campeao: (c) => [{ who: 'narrador', text: `Etapa por etapa, ${c.eu} e ${c.par} conquistam o Circuito Mundial!` }],
  },
  {
    ano: 2012, torneio: 'Desafio Mundial', cidade: 'Copacabana, Rio de Janeiro',
    fato: 'De 8 a 10 de março, oito equipes disputam o Mundial de Futevôlei 4x4 em frente ao Copacabana Palace. A rede desce para 2 m, os sets vão a 25 e ponto de bicicleta vale 2. O Brasil de Renato Gaúcho é campeão.',
    novidade: { titulo: '4 CONTRA 4, BICICLETA VALE 2', texto: 'Rede a 2 metros e quatro de cada lado. Com a bola levantada perto da rede, segure TOCAR até a força máxima: a bicicleta vale dois pontos.' },
    fases: [f('copacabana', 'Copacabana'), f('ipanema', 'Copacabana'), f('jeri', 'Copacabana')],
    intro: (c) => [
      { who: 'narrador', text: `Arena montada em Copacabana, com arquibancada cheia de frente para o mar.` },
      { who: 'tecnica', text: `Hoje é quarteto, ${c.eu}. A levantada vai te procurar, e bicicleta vale dois pontos. Capricha!` },
    ],
    campeao: () => [{ who: 'narrador', text: `Copacabana coroa os seus campeões, com o mar de testemunha!` }],
  },
  {
    ano: 2016, torneio: 'Mundial de Exibição', cidade: 'Copacabana, Rio de Janeiro',
    fato: 'No ano dos Jogos do Rio, o futevôlei se apresenta ao mundo num torneio de exibição em Copacabana, com 24 seleções.',
    fases: [f('ipanema', 'Rio de Janeiro'), f('copacabana', 'Rio de Janeiro'), f('copacabana', 'Rio de Janeiro')],
    intro: (c) => [
      { who: 'narrador', text: `O planeta está no Rio, e o futevôlei vai se apresentar onde tudo começou.` },
      { who: 'tecnica', text: `Lembra do Posto Seis? Cinquenta anos depois, o mundo veio ver, ${c.eu}.` },
    ],
    campeao: () => [{ who: 'narrador', text: `Diante do mundo inteiro, o ouro da areia é do Brasil!` }],
  },
  {
    ano: 2022, torneio: 'Copa das Comunidades', cidade: 'Por todo o Brasil',
    fato: 'A CBFv lança o Favela Open, que leva o futevôlei a cerca de 300 comunidades do país.',
    fases: [f('jeri', 'Recife'), f('mineirinho', 'Belo Horizonte'), f('ipanema', 'Rio de Janeiro')],
    intro: (c) => [
      { who: 'narrador', text: `Tem quadra de areia em cada canto do país, e craque novo aparecendo todo dia.` },
      { who: c.par, text: `Essa molecada já nasce dando Shark, ${c.eu}. Vamos ter que suar.` },
    ],
    campeao: (c) => [{ who: 'narrador', text: `${c.eu} e ${c.par} levantam a taça no meio da comunidade! Que festa!` }],
  },
  {
    ano: 2026, torneio: 'Circuito Mundial', cidade: 'Cascavel, Paraná',
    fato: 'Depois de nove anos parado, o Circuito Mundial volta em Cascavel, no Paraná, com mais de 20 duplas. Índio e Felipe, da Bahia, são campeões invictos.',
    fases: [f('farol', 'Cascavel'), f('circuito', 'Cascavel'), f('circuito', 'Cascavel')],
    intro: (c) => [
      { who: 'narrador', text: `Última página do álbum. O Circuito Mundial está de volta, e só uma dupla vira Rei da Praia.` },
      { who: 'tecnica', text: `Da rede alta do Posto Seis até aqui, vocês jogaram a história toda. Agora escrevam o fim.` },
      { who: c.par, text: `Uma última taça, ${c.eu}. A mais bonita de todas.` },
    ],
    campeao: (c) => [{ who: 'narrador', text: `É o Rei da Praia! ${c.eu} e ${c.par} são campeões do Circuito Mundial!` }, { who: 'tecnica', text: `Fechei o álbum. Quer dizer, até vocês inventarem a próxima página.` }],
  },
]

/** arte do troféu: ano da carreira ou id do torneio dos Campeonatos */
export const trophyUrl = (ano: number | string) => `./trofeus/${ano}.webp`

/* ------------------------------------------------------------------ progresso */

export interface Career {
  eu: string
  par: string
  /** temporada mais avançada já aberta (índice em SEASONS) */
  aberta: number
  /** anos com título */
  titulos: number[]
  /** campeonatos em andamento, por temporada: fase e o menor nível usado nele */
  runs: Record<number, { fase: number; nivel: Difficulty }>
  /** última temporada jogada */
  ultima: number
  /** anos até 1998 com a vantagem da época */
  vantagem: boolean
  /** nível escolhido (pode mudar a qualquer hora) e o melhor nível de cada título */
  nivel: Difficulty
  niveis: Record<string, Difficulty>
}
const KEY = 'futevolei-3d-carreira-v2'
/** carreira antiga (8 capítulos): só o nome da dupla é reaproveitado */
const OLD_KEY = 'futevolei-3d-carreira'

function read(key: string) { try { return JSON.parse(localStorage.getItem(key) || 'null') } catch { return null } }
export function loadCareer(): Career | null {
  const v = read(KEY)
  if (!v || !v.eu || !v.par) return null
  const max = SEASONS.length - 1
  const ok = (n: unknown): n is Difficulty => ORDEM.includes(n as Difficulty)
  const nivel = ok(v.nivel) ? v.nivel : 'normal'
  // (antes só cabia um campeonato em andamento, em `run`)
  const runs: Career['runs'] = {}
  for (const [k, r] of Object.entries({ ...(v.run ? { [v.run.s]: v.run } : {}), ...(v.runs ?? {}) }) as [string, { fase: number; nivel?: unknown }][]) {
    if (SEASONS[+k]?.fases[r?.fase]) runs[+k] = { fase: r.fase, nivel: ok(r.nivel) ? r.nivel : nivel }
  }
  return { eu: v.eu, par: v.par, aberta: Math.min(max, Math.max(0, v.aberta | 0)), titulos: Array.isArray(v.titulos) ? v.titulos : [], runs, ultima: v.ultima ?? v.run?.s ?? -1, vantagem: v.vantagem === true, nivel, niveis: v.niveis ?? {} }
}
export function saveCareer(c: Career | null) {
  try { if (c) localStorage.setItem(KEY, JSON.stringify(c)); else localStorage.removeItem(KEY) } catch { /* ignore */ }
}
export const oldPair = (): { eu: string; par: string } | null => { const v = read(OLD_KEY); return v?.eu && v?.par ? { eu: v.eu, par: v.par } : null }

export const seasonCtx = (c: Career): Ctx => ({ eu: charById(c.eu).nome, par: charById(c.par).nome })
/** fase em que o jogador está nesta temporada (0 se o campeonato não começou) */
export const faseAtual = (c: Career, s: number) => c.runs[s]?.fase ?? 0
/** temporada para continuar: a última jogada, se ficou no meio, ou a mais nova */
export const temporadaAtual = (c: Career) => (c.runs[c.ultima] ? c.ultima : c.aberta)

const menor = (a: Difficulty, b: Difficulty) => (ORDEM.indexOf(a) < ORDEM.indexOf(b) ? a : b)

/** adversários da fase: os três que sobram do elenco formam uma dupla diferente em cada uma */
export function rivals(c: Career, s: number, fase: number): [string, string] {
  const [x, y, z] = others([c.eu, c.par], s + 1)
  return ([[x, y], [x, z], [y, z]] as [string, string][])[(fase + s) % 3]
}

/** apelidos de quem completa os times maiores (o elenco tem cinco, então alguns rostos se repetem) */
const APELIDOS: Record<string, string[]> = { bruninho: ['Nando', 'Lico', 'Beto'], zeca: ['Seu Bira', 'Tonho', 'Seu Nelo'], caua: ['Juca', 'Dudu', 'Bola'], taina: ['Nina', 'Lu', 'Bia'], pedrao: ['Caco', 'Zezão', 'Tuca'] }

/** companheiros além das duplas: índices 4 em diante de game.players (par = seu time, ímpar = rivais) */
function extras(chars: Chars4, side: number) {
  const out: { id: string; nome: string }[] = [], uso: Record<string, number> = {}
  const times = [[chars[0], chars[2]], [chars[1], chars[3]]]
  for (let slot = 2; slot < side; slot++) for (const t of [0, 1]) {
    // sem repetir rosto no mesmo time enquanto der
    const livres = CHARACTERS.map((c) => c.id).filter((id) => !times[t].includes(id))
    const pool = livres.length ? livres : CHARACTERS.map((c) => c.id)
    const id = pool[(slot * 3 + t) % pool.length], n = uso[id] ?? 0
    uso[id] = n + 1
    times[t].push(id)
    out.push({ id, nome: APELIDOS[id][n % APELIDOS[id].length] })
  }
  return out
}

/* ------------------------------------------------------------------ partidas */

export function playSeason(s: number) {
  const c = loadCareer()
  if (!c || s > c.aberta) return
  const S = SEASONS[s], fase = faseAtual(c, s), F = S.fases[fase]
  const R = rulesFor(S.ano, fase, c.vantagem), antes = c.runs[s]
  c.runs[s] = { fase, nivel: fase === 0 || !antes ? c.nivel : menor(c.nivel, antes.nivel) }
  c.ultima = s
  saveCareer(c)
  const [r1, r2] = rivals(c, s, fase)
  const chars: Chars4 = [c.eu, r1, c.par, r2]
  // trinca: o reserva é quem sobrou do elenco
  const reserva = R.reserve ? CHARACTERS.find((q) => !chars.includes(q.id))!.id : null
  useHud.getState().set({ chars, extras: extras(chars, R.side), reserva, arena: F.arena, careerAno: s })
  setPost(null)
  startMatch({
    kind: 'carreira', mode: 'fute-cpu', diff: c.nivel, narrate: true, rules: R, local: F.local,
    title: `${S.ano} · ${S.torneio} · ${ROUNDS[fase]}`,
    onEnd: (winner) => endPhase(s, fase, winner === 0),
  })
}

function endPhase(s: number, fase: number, won: boolean) {
  const c = loadCareer()
  if (!c) return
  const S = SEASONS[s], ctx = seasonCtx(c), last = s === SEASONS.length - 1
  const sub = `${S.torneio} ${S.ano} · ${ROUNDS[fase]}`
  const voltar = (ano: number | null) => () => { useHud.getState().set({ careerAno: ano }); goMenuPage('carreira') }
  if (!won) {
    setPost({
      title: 'DERROTA', sub, color: '#ff6b6b',
      lines: [{ who: 'tecnica', text: rulesFor(S.ano).shark ? `Faz parte. Olha onde a bola vai cair, aperta cedo e tenta essa fase de novo.` : `Rali longo se ganha com paciência: passe alto, levantada perto da rede e cabeçada no canto vazio. De novo!` }],
      buttons: [{ label: 'Jogar a fase de novo', action: () => playSeason(s), primary: true }, { label: 'Carreira', action: voltar(s) }],
    })
    return
  }
  if (fase < S.fases.length - 1) {
    c.runs[s] = { fase: fase + 1, nivel: c.runs[s]?.nivel ?? c.nivel }
    saveCareer(c)
    const [r1, r2] = rivals(c, s, fase + 1)
    setPost({
      title: 'CLASSIFICADOS!', sub, color: '#7fe3ff',
      lines: [{ who: 'tecnica', text: `Vitória! Na ${ROUNDS[fase + 1].toLowerCase()} vêm ${charById(r1).nome} e ${charById(r2).nome}. Bebe uma água e volta.` }],
      buttons: [{ label: `Jogar a ${ROUNDS[fase + 1]}`, action: () => playSeason(s), primary: true }, { label: 'Carreira', action: voltar(s) }],
    })
    return
  }
  // campeões: troféu do ano e a próxima temporada abre
  const nivel = c.runs[s]?.nivel ?? c.nivel, antes = c.niveis[S.ano]
  if (!antes || menor(antes, nivel) === antes) c.niveis[S.ano] = nivel
  delete c.runs[s]
  if (!c.titulos.includes(S.ano)) c.titulos.push(S.ano)
  c.aberta = Math.max(c.aberta, Math.min(SEASONS.length - 1, s + 1))
  saveCareer(c)
  bumpStats((st) => { st.titulos++ })
  setPost({
    title: 'CAMPEÕES!', sub: `${S.torneio} · ${S.ano} · nível ${nivelById(nivel).nome}`, color: '#ffd23f', trofeu: S.ano, lines: S.campeao(ctx),
    buttons: [
      ...(last ? [] : [{ label: `Ir para ${SEASONS[s + 1].ano}`, action: voltar(s + 1), primary: true }]),
      { label: 'Sala de troféus', action: voltar(null), primary: last },
    ],
  })
}
