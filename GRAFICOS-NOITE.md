# Melhorias gráficas da noite (24/12)

Branch: `grafico/noite-24-12`. Uma melhoria por commit; screenshots em `/tmp/claude-1000/graficos/`
(tiradas com Chrome headless + SwiftShader, modo gráfico **alto**; o FPS medido lá não vale para GPU real).

Script de captura: `/tmp/claude-1000/s/349351271447/scratchpad/shot.mjs`.

| # | Mudança | Antes | Depois |
|---|---------|-------|--------|
| 1 | Areia da quadra pisoteada: buracos de pisada, torrões mais altos e grão fino que some ao longe (só modo alto, `sandDetail.ts`) | `it00-antes/farol-fundo.png` | `it01-areia/farol-fundo.png` (comparação: `cmp-it01-fundo.png`) |
| 2 | Praia do Farol menos lavada: areia com tom dourado de fim de tarde (antes multiplicava por branco puro e estourava) e névoa começando mais longe (`arenas.ts`) | `it01-areia/farol-diagonal.png` | `it02-farol/farol-diagonal.png` (comparação: `cmp-it02-diagonal.png`) |
| 3 | Pôr do Sol em Ipanema: a areia parecia saibro laranja porque toda a luz era laranja. Agora o sol é quente e o preenchimento do céu é lilás (sombras arroxeadas), areia rosada (`arenas.ts`) | `it03-antes/ipanema-fundo.png` | `it03-ipanema2/ipanema-fundo.png` (comparação: `cmp-it03b.png`) |
| 4 | Mar à noite (Jericoacoara): reflexo e espuma tinham cor e força fixas de sol de dia e viravam uma faixa branca de "neve". Agora seguem a luz da arena; de dia fica igual (`World.tsx`, `Sea`) | `it03-antes/jeri-fundo.png` | `it04-mar/jeri-fundo.png` (comparação: `cmp-it04-mar.png`) |
| 5 | Poeira de areia: as nuvens eram discos opacos que só encolhiam (pareciam bolas de algodão cinza, inclusive no ar). Agora são tufos irregulares translúcidos que se desfazem aos poucos, respeitando o tone mapping (`Effects.tsx`, `proctex.ts`) | `it00-antes/circuito-lateral.png` | `it05-poeira/circuito-fundo.png` (zoom: `zoom-it05.png`) |
| 6 | Torcida da praia com a luz da arena: antes era sempre luz fixa de fim de tarde (clara demais à noite, neutra no pôr do sol). Agora segue sol/céu da arena e os refletores à noite (`BeachCrowd.tsx`) | `it04-mar/jeri-fundo.png`, `it03-ipanema2/ipanema-fundo.png` | `it06-torcida/` (zoom: `zoom-it06.png`) |
| 7 | Modo **Leve** (padrão em GPU integrada) também com areia pisoteada: o tom de manchas, torrões e pisadas (só cor, ~5 ruídos/pixel) vale nos dois modos, com contraste maior no Leve; relevo e grão fino seguem só no Alto. FPS medido antes/depois sem diferença (`sandDetail.ts`) | `it07-leve/farol-fundo.png` | `it07-leve-depois/farol-fundo.png` (comparação: `cmp-it07.png`) |
| 8 | Areia fora da quadra: as ondulações eram retas e iguais em toda a praia e viravam listras de "veludo cotelê" ao longe. Agora são sinuosas, em manchas, com areia remexida entre elas; textura com anisotropia 8 (`proctex.ts` `makeSand`, `World.tsx`) | `it03-antes/copacabana-lateral.png` | `it08-dunas/copacabana-lateral.png` (zoom: `zoom-it08.png`) |
| 9 | Céu menos desbotado: a câmera do jogo só vê até ~25° de altura, mas o gradiente só chegava ao azul lá no alto — na tela aparecia quase só o bege do horizonte. Gradiente concentrado na faixa visível (`World.tsx`, `Sky`). (Testei também mais `normalBias` na sombra: sem ganho visível, revertido.) | `it09-sombra/farol-diagonal.png` | `it09-ceu/farol-diagonal.png` (comparação: `cmp-it09.png`) |
| 10 | Faíscas e clarão do impacto voltaram a brilhar: na #5 eles passaram a usar a textura de poeira e viraram fumaça/bolinhas opacas. Agora vão numa malha própria com disco suave e mistura aditiva (poeira continua translúcida) (`Effects.tsx`). Captura com impacto forçado: script `flash.mjs` | `it10-flash-antes.png` | `it10-flash-depois.png` (comparação: `cmp-it10.png`) |
| 11 | Ginásios com clima próprio: torcida e luz ambiente/hemisfério eram fixas e quentes, então os três ginásios pareciam iguais. Agora seguem a luz de cada um, com temperaturas um pouco mais marcadas (Planalto frio, Gerais quente; Circuito igual) (`Gym.tsx`, `arenas.ts`) | `it11-antes/` | `it11-ginasios2/` (comparação: `cmp-it11b.png`) |
