# Futevôlei Arcade 3D

Jogo web 2.5D/3D: React + TypeScript + Tailwind + Three.js (`@react-three/fiber` / `drei`) e física arcade própria.

```bash
npm install
npm run dev      # desenvolvimento
npm run build    # build de produção (dist/)
```

## Modos
Menu em grade (mouse, setas + Enter / Esc, ou controle: direcional + A / B):

| Modo | O que é |
|---|---|
| **Carreira** | A história do futevôlei no Brasil: 19 campeonatos, de 1965 a 2026, cada um com as regras da época e o seu troféu (veja abaixo). Progresso salvo no navegador. |
| **Campeonatos** | Quartas, semi e final em 3 arenas (Copa Verão, Circuito Nacional, Torneio Noturno, Taça das Capitais), cada torneio com o seu troféu. |
| **Rei da Praia** | Você + 3 jogadores, 3 jogos até 7 trocando de dupla; cada um soma os pontos da sua dupla. |
| **Exibição** | Partida rápida contra a CPU (seleção de duplas em 3D, com o personagem girando 360° sob o mouse, + escolha da arena). |
| **2 a 4 jogadores** | No mesmo PC: cada posição pode ser CPU, teclado (WASD, setas, IJKL) ou controle 1–4. |
| **Minigames** | Saque no Alvo, Altinha (roda de 4, por manobras) e Ataque no Alvo, com recordes. |
| **Online** | Até 4 computadores (cada um com 1 ou 2 jogadores): 4 PCs, 2+1+1, 2 e 2… |
| **Treino** | Contra a CPU fácil, sem placar final. |
| **Minha ficha** | Jogos, vitórias, Sharks, bloqueios, aces, títulos e recordes. |

### Carreira
`src/game/carreira.ts`: cada temporada tem o fato real do ano, quartas, semi e final, e um troféu próprio. Vencer abre o ano
seguinte; quem sai no meio volta na mesma fase. As fontes de cada fato estão no topo do arquivo. Adversários, locais das fases
e alguns nomes de torneio são do jogo; 1975, 1982 e 1992 representam "anos 70", "começo dos 80" e "começo dos 90".

O nível (Fácil, Normal, Difícil ou **Ultimate**) é escolhido na carreira e pode mudar entre as partidas; o troféu guarda o menor
nível usado no campeonato. O Ultimate (`ULTIMATE` em `constants.ts`) só melhora os rivais: seu parceiro joga como sempre.

| Ano | Em quadra | Pontos | Rede | Toques | Ataque |
|---|---|---|---|---|---|
| 1965, 1967 e 1975 | 4 × 4 | 15 com vantagem, limite 17 | 2,43 m | 2 ou 3 | cabeçada |
| 1968 | duplas | idem | 2,43 m | 2 ou 3 | cabeçada |
| 1982 a 1990 | trinca: 2 e um reserva | idem | 2,43 m | 2 ou 3 | cabeçada |
| 1992 | trinca | idem | 2,20 m | até 3 | cabeçada |
| 1998 | duplas | idem; final em dois sets de 12 e o terceiro corrido | 2,20 m | até 3 | cabeçada |
| 2002 em diante | duplas | 18 corridos; semi e final em 18, 18 e 15 | 2,20 m | até 3 | + **Shark** e bicicleta |
| 2012 | 4 × 4 | 25 corridos sem diferença de 2; semi e final em 25, 25 e 15 | 2,00 m | até 3 | bicicleta vale 2 |

A tabela mostra a regra da época. Por padrão **todo rali vale ponto**; a vantagem (só marca quem está sacando) é uma chave na tela de
cada ano até 1998. Toque proibido (dois seguidos, 4º toque) não é apitado: ninguém encosta e o ponto sai com a bola na areia. A quadra da carreira tem 18 × 9 m, a medida de todos os regulamentos
encontrados; os outros modos seguem com 16 × 9. Na trinca, o reserva entra pelo menu de pausa.

As regras são `Rules` (`constants.ts`), passadas em `GameOpts.rules`; os outros modos usam sempre as de hoje.
Os troféus vêm de `assets/blender/gerar_trofeus.py`; `assets/blender/trofeus.sh [anos...]` refaz `public/trofeus/<ano>.webp`.
Os dos Campeonatos saem do mesmo gerador, com o id do torneio (`CUPS`, em `modes.ts`) no lugar do ano; as conquistas ficam em `tacas` (`stats.ts`).
Para criar uma temporada: um item em `SEASONS`, um em `TROFEUS` (no gerador) e os áudios do narrador (`scripts/voz/gerar.py`).

### Altinha
Roda de 4 na areia, sem rede (`src/game/altinha.ts`), no formato dos torneios: 2 minutos de apresentação, nota por manobra
e −5 por queda. Num ginásio, a altinha vai para Ipanema e a arena escolhida volta depois.

| Botão | Bola normal | Bola alta (levantada) |
|---|---|---|
| **Tocar** (`K`) | chapa, coxa, peito ou cabeça, conforme a bola (1) | corte de cabeça (10) |
| **Levantar** (`J`) | bola alta para um companheiro atacar | idem |
| **Manobra** (`I`) | letra (5) · lados: voleio (15) · baixo: escorpião (15) | bicicleta (15) · cima: Shark (12) · lados: voleio · baixo: escorpião |

O direcional escolhe para quem a bola vai (nas manobras, qual delas). Segure e **solte no anel verde**: no tempo certo vale
×1,5; segurando até o contato a manobra pode espirrar. A manobra vale cheio na primeira vez e cada vez menos ao repetir;
defender um ataque soma 2 e cada 10 toques sem cair somam 5. Os movimentos (`src/game/manobras.ts`) são poses-chave, e o
ponto de contato com a bola é medido no esqueleto.

### Online
Quem cria a sala roda o jogo (host autoritativo); os outros mandam os comandos e recebem o estado ~30×/s
(`src/game/net.ts`). As salas ficam em `server/relay.mjs`, no caminho `/api/net` do mesmo endereço do jogo:

- **No Vercel** é a função `api/net.mjs` (WebSocket nativo, região São Paulo em `vercel.json`): basta publicar. Cada conexão
  dura no máximo 5 min, então o cliente (`src/game/netLink.ts`) abre a próxima antes e a partida não para. As conexões caem em
  instâncias diferentes, sem memória em comum: o host mantém a sala aberta em todas as que encontrar, e assim qualquer
  convidado a acha. Quem cai volta sozinho para o mesmo lugar em até 15 s.
- **Na rede local** sobe junto com o servidor do jogo:

```bash
npm run dev:rede                     # desenvolvimento, aberto na rede local
npm run build && npm run servidor    # produção (porta 8080, PORT=xxxx para trocar)
```
Os outros abrem no navegador o endereço que aparece no terminal (ex.: `http://192.168.0.10:5173`), vão em **Online** e
entram com o código de 4 letras. No lobby cada um escolhe o lugar; o host escolhe arena, personagens e pontos.

### Som, narrador e Spotify
- **Trilha ambiente** gerada na hora (`src/game/music.ts`, sem arquivos): bossa no menu e o clima da arena na partida
  (samba, bossa, noite ou arena), baixa por baixo da torcida. Liga/desliga e volume em Opções.
- **Narrador** com a voz do navegador em português (`src/game/narrator.ts`): abertura, Shark, cabeçada, bloqueio, ace,
  sequências, match point e fim de jogo. **Torcida** vibra nos pontos.
- **Spotify**: botão no canto superior direito (ou na pausa). Cole o link de qualquer playlist/álbum/música; com o
  Spotify tocando, a trilha do jogo abaixa sozinha. Logado no Spotify no navegador toca completo; sem login, prévias.

### Vento e trajetória na areia
- **Vento** nas praias (Jericoacoara venta mais; ginásios sem vento): muda um pouco a cada ponto e empurra a bola
  (`WIND` em `src/game/geom.ts`). No saque você compensa sozinho; nos outros toques parte do desvio é compensada.
  Indicador "Vento X km/h" com seta no canto superior esquerdo, e areia e folhas voando na direção do vento.
- **Trajetória na areia**: faixa no chão do ponto da bola até onde ela vai cair (já curvando com o vento).

### Arenas
Praia do Farol, Arena Copacabana, Pôr do Sol em Ipanema, Noite em Jericoacoara (refletores), Arena das Dunas,
Ginásio do Circuito, Arena do Planalto e Ginásio das Gerais (`src/game/arenas.ts`: céu, mar, luz, névoa e trilha).

- **Futevôlei 2×2:** até 12 pontos (diferença mínima de 2), 3 toques por lado (indicador 1/3, 2/3, 3/3 sobre quem tocou)
  e **ninguém toca duas vezes seguidas**: um passa para o outro (o anel de quem acabou de tocar fica vermelho).
  O saque alterna entre os parceiros a cada troca de saque e tem que passar a rede direto.
- **Saque no montinho:** a bola fica num montinho de areia atrás da linha de fundo. O sacador mira com o direcional
  (no plano de TV, esquerda/direita da tela), aperta `F` (J2: `Enter`) para começar a barra de força, que vai e volta,
  e aperta de novo para correr e chutar com o peito do pé. Força fraca bate na rede, faixa verde entra (mais força =
  mais fundo), força demais sai. A CPU escolhe a faixa longe dos adversários e erra mais no fácil.
  Ponto: bola na areia do lado adversário, bola fora das linhas (comprimento ou largura), 4º toque, dois toques seguidos
  do mesmo jogador ou o time que sacou tocar de novo antes de a bola cruzar.
- **Controle 2×2:** você controla **um** jogador (marcado com **J1/J2**) e o parceiro é sempre da CPU. Quem vai em cada bola
  é decidido pela proximidade (o seu anel pulsa quando a bola é sua; o parceiro cobre a dele).
  Enquanto a bola vem você escolhe: **Q levantar** (passe/levantada para o parceiro) ou **E mandar** (de primeira, ou ataque
  de segunda colocado). **Sem apertar nenhum botão a bola passa** (o seu jogador só toca na bola com uma ação escolhida:
  Q, E, Espaço/cabeçada, F/Shark ou a defesa no tempo certo); um aviso "Q · E" (ou "ESP·F·E" no ataque) pisca sobre ele
  quando a bola é sua e está chegando. Durante a comemoração do ponto e o replay o jogador não se mexe. Se o parceiro recebe, ele levanta para você; se você levanta para
  ele no 2º toque, ele ataca. O 3º toque sempre vai para o outro lado (direcional escolhe profundidade e faixa).
  **Só o botão de levantar (`J`) levanta**, no 1º ou no 2º toque; `K` é passe (mais baixo e longe da rede) ou ataque.
- **Ataque curto:** `L` (controle `B/○`, celular `CURTO`) arma; o próximo Shark (`K`) ou cabeçada (`J`) cai logo atrás da rede
  e passa por cima do bloqueio (`SHORT` em `constants.ts`). Apertar de novo desarma.
- **Salvar no chão** (`tryDive` em `engine.ts`, `DIVE` em `constants.ts`, poses em `DIVES`, `pose.ts`): quando
  chegaria atrasado no toque, o jogador dá uma rasteira e salva **com o pé**: na frente desliza sentado (`carrinho`, 0,65 s até ficar
  de pé); do lado ou com a bola já passando dele, gira e varre com a perna (`lado`, 0,9 s). Ele mira onde intercepta a bola
  (`saveSpot`), não onde ela cai; se ela vem até o corpo, defende em pé (`crossing`). Ninguém toca de costas nem de nuca.
  Quem não reagiu (CPU que não leu o ataque, humano que não apertou) também se joga na bola que cai perto, na frente ou atrás
  (`lastTry`, `DIVE.try`): no ataque quase sempre chega um instante atrasado.
  O que ele aperta enquanto se levanta já vale para a próxima bola.
- **Contato com a bola:** a hitbox só diz quem alcança; a bola segue no próprio voo até encostar no corpo (`ripe`) e sai rente
  à pele. No ataque o salto é guiado para o pé ou a testa encontrar a bola (`guideStrike`, `STRIKE`).
- **Ataques:** cabeçada (Espaço no tempo certo, janela larga, 14 m/s) é o ataque fácil; o Shark Attack (F) é mais forte
  (17,5 m/s) mas tem janela curta e o pé alcança menos — precisa de tempo e posição.

## Personagens
Bruninho, Mestre Zeca, Cauã, Tainá e Pedrão — escolha os 4 da partida na seleção de duplas.
Os modelos (`public/models/*.glb`), os retratos (`public/personagens/`) e a bola são gerados no Blender por
`assets/blender/gerar_personagens.py`:

```bash
flatpak run org.blender.Blender -b --python "$PWD/assets/blender/gerar_personagens.py" -- "$PWD" [--render | --retratos]
```

Corpo, rosto e cabelo são feitos com metaballs (músculos, mandíbula, nariz e mechas se fundem); a roupa é malha
própria (regata/top recortados do tronco, bermuda larga medida no corpo) e os traços do rosto são colados na cabeça
por raycast. Use `--so=<id>` para gerar só um personagem enquanto ajusta.
Depois de montado, cada personagem ganha UV e as texturas procedurais (pele, trama dos tecidos, vincos, fios de
cabelo) são assadas no Cycles num atlas 2048² — cor (com oclusão ambiente), normal e rugosidade — embutido no `.glb`.
A geração completa leva ~6 min.

Cada `.glb` tem o mesmo esqueleto do rig do jogo; `src/components/PlayerModel.tsx` copia a pose do rig para os ossos
(compensando a orientação de repouso do Blender), então o modelo coincide com a hitbox. O tamanho dos personagens é
`RIG_SCALE` em `src/game/rig.ts` (1,00): as alturas de contato (`SHARK_Y`, `HEADER_Y`, `STYLE_Y`) acompanham por `SIZE`.

### Personagens realistas e torcida
- `assets/blender/gerar_personagens_realistas.py` — **gerador em uso**: personagens no estilo das artes de
  `assets/referencias/` sobre humanos do **MPFB2 / MakeHuman** (assets CC0), com corpo engrossado por
  personagem (`STYLE`). A cabeça é esculpida em `assets/blender/cabeca.py` (medidas de cada um em `CAB`: olhos, nariz,
  boca, queixo, sobrancelhas…) e costurada no pescoço: globo ocular, pálpebras que piscam (ossos `palp0`/`palp1`),
  lábios, dentes e orelhas são geometria, e a pintura usa as mesmas curvas do relevo. Cabelo, bigode, faixa, debrum e acessórios esculpidos, estampa da bermuda do Cauã desenhada por `estampa.py` (folhas da arte, repete sem emenda). Pesos de animação
  do MPFB mapeados para o esqueleto do jogo (`src/game/rig.ts`).
  Requer o add-on MPFB2 no Blender e os pacotes em `assets/blender/vendor/` extraídos na pasta de dados do MPFB.
  `--render` gera modelos, renders e retratos (~4,5 min); `--rapido --render --so=<id>` só renderiza, sem bake (~15 s); `--previa`
  exporta com textura menor, para conferir no jogo em menos de um minuto.
- `assets/blender/maciez.py` — **rodar depois de gerar os personagens** (`python3 assets/blender/maciez.py`, sem Blender): grava
  no `.glb` o que é solto (cabelo e barra da roupa, para o balanço em `PlayerModel.tsx`) e separa as pernas da bermuda, além de marcar
  dedos e polegar (`_MAO`), para a mão abrir e fechar.
- `assets/blender/gerar_torcida.py` — 12 torcedores MPFB renderizados em 3 poses (sentado, de pé, comemorando);
  o atlas `public/torcida/atlas.webp` vira a torcida da arena (impostores virados para a câmera).

## Controles
- **J1 (WASD):** mover · `Espaço` cabeçada · `F` Shark · `Q` levantar · `E` mandar (sozinho, as setas e o controle também movem o J1)
- **J2 (setas):** mover · `Shift dir.`/`Ctrl dir.`/`Numpad0` cabeçada · `Enter`/`Numpad3` Shark · `.`/`Numpad1` levantar · `;`/`Numpad2` mandar
- **J3 (IJKL):** mover · `U` cabeçada · `O` Shark · `7` levantar · `8` mandar
- **Celular (toque):** com a tela deitada, polegar esquerdo em qualquer ponto da metade esquerda = analógico; à direita `ATACAR`, `DEFENDER` e um botão que muda com a jogada (`src/game/touchPad.ts`);
  em cima, câmera e pausa. Abra no celular o endereço da rede local (`npm run dev:rede`). Android entra em tela cheia deitada sozinho; no iPhone, vire o aparelho.
- **Controle (Xbox/PS):** analógico/direcional move · `A` cabeçada · `B`/`RB` Shark · `X`/`LB` levantar · `Y`/`LT` mandar · `Start` pausa
- O direcional é relativo à câmera de controle (lateral ou fundo), nunca aos cortes do modo TV; no saque, só o sacador mira no plano de TV.
- `C` câmera · `P`/`Esc` pausa · `R` reiniciar · `Q` menu (pausado) · `M` som · `G` gráficos alto/leve · `H` mostra a hitbox dinâmica (debug)

## Câmeras (`C` ou menu)
- **Diagonal** (padrão): alta e de 3/4, quadra inteira sempre à vista, acompanha a bola de leve e sem cortes.
- **TV** (padrão): diretor com cortes. Plano por trás do sacador no saque, transmissão lateral no rali (enquadra os 4
  jogadores + bola), "soco" de zoom e câmera lenta no Shark Attack e órbita em volta de onde a bola caiu no ponto.
- **Lateral:** só a transmissão lateral. **Fundo:** atrás do seu time (modo contra a CPU).

## Bloqueio
Colado na rede (até 1,7 m), o Shark (`F`) contra um ataque adversário vira **bloqueio**: o pé sobe rente à rede, sem
passar para o outro lado (`NET_GAP`), e a bola rebate para baixo no campo de quem atacou ("BLOQUEIO!"). O tempo é o do atacante: suba junto com ele.
O contato do bloqueio **não conta como toque**: na recuperação a dupla ainda tem os 3 toques e o primeiro pode ser de
qualquer um, inclusive de quem bloqueou (para a regra de bola fora, a bola continua sendo da dupla que bloqueou).
A CPU também bloqueia: o jogador mais perto da rede vai para ela quando o adversário levanta (chance pela dificuldade)
e sobe junto com o atacante; o parceiro cobre o fundo.

## Replay
Depois de cada ponto de ataque (Shark ou cabeçada) a jogada repete em câmera lenta (0,5×, últimos ~2 s), vista de uma
câmera baixa atrás da linha de fundo do lado onde a bola caiu — como na transmissão. `Espaço`/`Enter`/`F` pulam.
O motor fica pausado e os quadros gravados (bola, jogadores e ossos do rig) são escritos de volta no estado
(`src/game/replay.ts`).

## Referência: jogo profissional
Análise da final do 24º Circuito Futevôlei Brasil (quadros em `assets/referencias/final-cfb-24/`): quem recebe é quem
ataca — o recebedor passa alto para o meio (4–5 m da rede), o parceiro levanta de peito colado na rede e o recebedor
vem do fundo atacar. A IA segue esse fluxo.

Dos mesmos quadros saíram os movimentos de `src/game/pose.ts`: no **Shark** o corpo vira de cabeça para baixo com o pé
acima da fita, cai sentado de lado com a mão na areia e levanta por três apoios; na **defesa**, mãos nos joelhos antes do
saque, base baixa e aberta com o rival na bola, saltinho no golpe e passada larga até a bola (ou no chão, se ela vem rente).
O pé do Shark segue um arco fixo (`STRIKE_ARC`): ele é a hitbox, então mudar o tronco não muda a dificuldade.

## Cenários
Ginásio (arena coberta com quadra de areia; estrutura provisória em `src/components/Gym.tsx`) ou praia.
- **Fundamentos automáticos:** parado no chão o jogador prepara **peito** (bola na altura do tronco) ou **chapa**
  (bola na cintura/joelho); **pulando** ele faz a **cabeçada**; o ataque é o **Shark Attack** (o direcional
  encurta/alonga a cortada).

## Arquitetura
- `src/game/engine.ts` — física 3D (X comprimento, Z largura, Y altura), regras 2×2, troca automática do jogador controlado,
  mira por ponto-alvo (`solveShot`/`clearNet`), colisores (rede com fita, ossos do rig em cápsula 3D), passo fixo de 120 Hz.
  Alturas reais: pulo de ~0,65 m e Shark de ~0,85 m; a bola tem gravidade um pouco maior (13,7) para o passe andar ligeiro sem acelerar os jogadores. Ritmo geral em `GAME_SPEED` (`constants.ts`); a bola encosta no corpo antes de sair (`Ball.hold`).
  Sem dependência de DOM/React, então roda em Node para testes.
- `src/game/geom.ts` — previsão balística com arrasto, regras de toque (`canTouch`), orientação do corpo (`desiredYaw`), mira no "buraco".
- `src/game/rig.ts` — esqueleto articulado (`THREE.Group` aninhados: `hips → spine → chest → neck → head`,
  `leg → knee → foot`, `arm → elbow`), canais de pose e `damp` independente do frame-rate.
- `src/game/pose.ts` — biomecânica: corrida na areia, peito, chapa, cabeçada, Shark Attack em 3 fases
  (impulsão → tesoura → chicote/aterrissagem) e flexão na queda. Roda no passo fixo do motor e lê
  `getWorldPosition` do pé, tórax e cabeça: a colisão com a bola usa esses ossos (hitbox dinâmica).
- `src/game/gait.ts` — passo na areia: o pé de apoio fica plantado no mundo e a perna é resolvida por alvo (IK), para
  qualquer direção; parado, dá passos de ajuste. `reachLeg` leva a face interna do pé até a bola no passe de chapa.
- `src/game/smooth.ts` — desenha entre os dois últimos passos do motor (sem tremor em qualquer taxa de quadros); o estado
  verdadeiro volta antes do passo seguinte, então a partida é a mesma.
- `STYLES` em `pose.ts` — o jeito de cada personagem se mexer (ritmo, ginga, braços, como espera o saque).
- `src/components/Party.tsx`, `BeachProps.tsx` — papel picado do fim de jogo; guarda-sóis de gomos e cadeiras da praia.
- `src/game/ai.ts` — CPU 2×2: quem joga a bola (`game.recv`), cobertura do parceiro, passe → levantada → ataque, pulo e Shark Attack.
- `src/game/session.ts`, `store.ts` — estado mutável do jogo (lido por `useFrame`) e store Zustand só para a HUD.
- `src/game/proctex.ts` — texturas procedurais do cenário (areia com ondulações, malha da rede, folhas, nuvens, marcas).
- `src/components/` — cena 3D (céu, mar animado, coqueiros, rede), personagens procedurais (copiam a pose do rig do motor), bola Mikasa, efeitos, HUD e menu.
