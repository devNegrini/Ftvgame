# Melhorias gráficas da noite (24/12)

Branch: `grafico/noite-24-12`. Uma melhoria por commit; screenshots em `/tmp/claude-1000/graficos/`
(tiradas com Chrome headless + SwiftShader, modo gráfico **alto**; o FPS medido lá não vale para GPU real).

Script de captura: `/tmp/claude-1000/s/349351271447/scratchpad/shot.mjs`.

| # | Mudança | Antes | Depois |
|---|---------|-------|--------|
| 1 | Areia da quadra pisoteada: buracos de pisada, torrões mais altos e grão fino que some ao longe (só modo alto, `sandDetail.ts`) | `it00-antes/farol-fundo.png` | `it01-areia/farol-fundo.png` (comparação: `cmp-it01-fundo.png`) |
| 2 | Praia do Farol menos lavada: areia com tom dourado de fim de tarde (antes multiplicava por branco puro e estourava) e névoa começando mais longe (`arenas.ts`) | `it01-areia/farol-diagonal.png` | `it02-farol/farol-diagonal.png` (comparação: `cmp-it02-diagonal.png`) |
