# Futevôlei Arcade 3D

Jogo web 2.5D/3D: React + TypeScript + Tailwind + Three.js (`@react-three/fiber` / `drei`) e física arcade própria.

```bash
npm install
npm run dev      # desenvolvimento
npm run build    # build de produção (dist/)
```

## Modos (só futevôlei 2×2)
| Tecla | Modo |
|---|---|
| 1 | **Partida:** você + parceiro CPU contra dupla da CPU (Fácil / Normal / Difícil) |
| 2 | **2 Jogadores:** J1 e J2 no mesmo teclado, cada um com parceiro CPU |

**Menus:** tela título (↑/↓ + Enter; painéis de Opções e Controles) → **seleção de duplas**: os 4 personagens aparecem
em 3D na beira da quadra (`src/components/Lineup.tsx`), time azul à esquerda e laranja à direita. Escolha os 2 de cada
dupla: ↑/↓ troca o jogador (slot), ←/→ ou 1–5 troca o personagem (os 4 são sempre diferentes; escolher um já usado troca
os dois de lugar), Enter começa, Esc volta. A escolha fica salva.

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
(compensando a orientação de repouso do Blender), então o modelo coincide com a hitbox.

### Personagens realistas e torcida
- `assets/blender/gerar_personagens_realistas.py` — personagens a partir de humanos do **MPFB2 / MakeHuman** (assets CC0):
  pele real escolhida pelo tom da arte, cabelos e olhos reais, sorriso (pacote `faceunits01`), roupas recortadas do corpo
  e pesos de animação do MPFB mapeados para o esqueleto do jogo (proporções reais em `src/game/rig.ts`).
  Requer o add-on MPFB2 no Blender e os pacotes em `assets/blender/vendor/` extraídos na pasta de dados do MPFB.
- `assets/blender/gerar_torcida.py` — 12 torcedores MPFB renderizados em 3 poses (sentado, de pé, comemorando);
  o atlas `public/torcida/atlas.webp` vira a torcida da arena (impostores virados para a câmera).

## Controles
- **J1:** `W`/`A`/`S`/`D` mover · `Espaço` pular/cabeçada · `F` Shark · `Q` levantar · `E` mandar (no modo solo as teclas do J2 também funcionam)
- **J2:** setas mover · `Shift dir.`/`Numpad0` pular/cabeçada · `Enter` Shark · `.`/`Numpad1` levantar · `;`/`Numpad2` mandar
- O direcional é relativo à câmera de controle (lateral ou fundo), nunca aos cortes do modo TV.
- `C` câmera · `P`/`Esc` pausa · `R` reiniciar · `Q` menu (pausado) · `M` som · `G` gráficos alto/leve · `H` mostra a hitbox dinâmica (debug)

## Câmeras (`C` ou menu)
- **TV** (padrão): diretor com cortes. Plano por trás do sacador no saque, transmissão lateral no rali (enquadra os 4
  jogadores + bola), "soco" de zoom e câmera lenta no Shark Attack e órbita em volta de onde a bola caiu no ponto.
- **Lateral:** só a transmissão lateral. **Fundo:** atrás do seu time (modo contra a CPU).

## Bloqueio
Colado na rede (até 1,7 m), o Shark (`F`) contra um ataque adversário vira **bloqueio**: o pé passa até 0,6 m por cima
da rede e a bola rebate para baixo no campo de quem atacou ("BLOQUEIO!"). O tempo é o do atacante: suba junto com ele.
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

## Cenários
Ginásio (arena coberta com quadra de areia; estrutura provisória em `src/components/Gym.tsx`) ou praia.
- **Fundamentos automáticos:** parado no chão o jogador prepara **peito** (bola na altura do tronco) ou **chapa**
  (bola na cintura/joelho); **pulando** ele faz a **cabeçada**; o ataque é o **Shark Attack** (o direcional
  encurta/alonga a cortada).

## Arquitetura
- `src/game/engine.ts` — física 3D (X comprimento, Z largura, Y altura), regras 2×2, troca automática do jogador controlado,
  mira por ponto-alvo (`solveShot`/`clearNet`), colisores (rede com fita, ossos do rig em cápsula 3D), passo fixo de 120 Hz.
  Sem dependência de DOM/React, então roda em Node para testes.
- `src/game/geom.ts` — previsão balística com arrasto, regras de toque (`canTouch`), orientação do corpo (`desiredYaw`), mira no "buraco".
- `src/game/rig.ts` — esqueleto articulado (`THREE.Group` aninhados: `hips → spine → chest → neck → head`,
  `leg → knee → foot`, `arm → elbow`), canais de pose e `damp` independente do frame-rate.
- `src/game/pose.ts` — biomecânica: corrida na areia, peito, chapa, cabeçada, Shark Attack em 3 fases
  (impulsão → tesoura → chicote/aterrissagem) e flexão na queda. Roda no passo fixo do motor e lê
  `getWorldPosition` do pé, tórax e cabeça: a colisão com a bola usa esses ossos (hitbox dinâmica).
- `src/game/ai.ts` — CPU 2×2: quem joga a bola (`game.recv`), cobertura do parceiro, passe → levantada → ataque, pulo e Shark Attack.
- `src/game/session.ts`, `store.ts` — estado mutável do jogo (lido por `useFrame`) e store Zustand só para a HUD.
- `src/game/proctex.ts` — texturas procedurais do cenário (areia com ondulações, malha da rede, folhas, nuvens, marcas).
- `src/components/` — cena 3D (céu, mar animado, coqueiros, rede), personagens procedurais (copiam a pose do rig do motor), bola Mikasa, efeitos, HUD e menu.
