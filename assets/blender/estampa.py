"""
Desenha a estampa da bermuda do Cauã (folhas de palmeira verdes e laranja sobre areia, como na arte), que se repete
sem emenda: assets/blender/estampa_caua.png. Rodar só para mudar o desenho (precisa de Pillow e numpy):
    python3 assets/blender/estampa.py
"""
import math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

N, S = 1024, 2  # lado final e superamostragem
W = N * S
rnd = random.Random(12)
img = Image.new('RGB', (W, W), '#e4c994')


def pinta(poligonos, cor, alfa):
    """pinta os polígonos repetidos nas nove posições vizinhas (a estampa emenda) com textura de aquarela"""
    global img
    m = Image.new('L', (W, W), 0)
    d = ImageDraw.Draw(m)
    for p in poligonos:
        for ox in (-W, 0, W):
            for oy in (-W, 0, W):
                d.polygon([(x + ox, y + oy) for x, y in p], fill=255)
    r = np.random.RandomState(rnd.randrange(9999)).rand(12, 12)
    r = np.pad(r, ((0, 1), (0, 1)), mode='wrap')
    agua = np.asarray(Image.fromarray((r * 255).astype(np.uint8)).resize((W, W), Image.BICUBIC), float) / 255
    a = np.asarray(m.filter(ImageFilter.GaussianBlur(1.5)), float) / 255 * alfa * (0.72 + 0.4 * agua)
    c = np.array([int(cor[i:i + 2], 16) for i in (1, 3, 5)], float)
    b = np.asarray(img, float)
    img = Image.fromarray(np.clip(b + (c - b) * np.clip(a, 0, 1)[..., None], 0, 255).astype(np.uint8))


def palma(x, y, ang, L, n=10, curva=0.35, larg=0.050, abre=0.95):
    """folha de palmeira: talo curvo e folíolos finos dos dois lados"""
    P, a = [(x, y)], ang
    for i in range(n * 2):
        a += curva / (n * 2)
        P.append((P[-1][0] + math.cos(a) * L / (n * 2), P[-1][1] + math.sin(a) * L / (n * 2)))
    out = []
    e = L * 0.008
    out.append([(p[0] + e, p[1] + e) for p in P] + [(p[0] - e, p[1] - e) for p in reversed(P)])
    for i in range(2, n * 2 + 1):
        t = i / (n * 2)
        q, p0 = P[i], P[i - 1]
        a = math.atan2(q[1] - p0[1], q[0] - p0[0])
        c = L * (0.18 + 0.42 * math.sin(math.pi * min(1, 0.15 + 0.80 * t)) ** 0.9) * (1 - 0.45 * t * t)
        for s in (1, -1):
            b = a + s * abre * (1 - 0.55 * t) + rnd.uniform(-0.05, 0.05)
            w = L * larg * (1 - 0.4 * t)
            ux, uy = math.cos(b), math.sin(b)
            m = (q[0] + ux * c * 0.45, q[1] + uy * c * 0.45)
            out.append([q, (m[0] - uy * w / 2, m[1] + ux * w / 2), (q[0] + ux * c, q[1] + uy * c), (m[0] + uy * w / 2, m[1] - ux * w / 2)])
    return out


# fundo: folhas apagadas · frente: verdes escuras e laranja, espalhadas em grade com desvio
for k in range(9):
    pinta(palma(rnd.uniform(0, W), rnd.uniform(0, W), rnd.uniform(0, 6.28), W * rnd.uniform(0.20, 0.28), larg=0.08), rnd.choice(('#d9b878', '#c9bf86', '#e0b27a')), 0.55)
verdes, laranjas = ['#2f6b52', '#3c7a4e', '#5d8a45', '#4a7f58', '#2c6350'], ['#d9772f', '#c9662a', '#e08a3a']
pos = [(i, j) for i in range(4) for j in range(4)]
rnd.shuffle(pos)
for k, (i, j) in enumerate(pos):
    cx, cy = (i + 0.5 + 0.5 * (j % 2) + rnd.uniform(-0.12, 0.12)) * W / 4, (j + 0.5 + rnd.uniform(-0.12, 0.12)) * W / 4
    ang, L = rnd.uniform(0, 6.28), W * rnd.uniform(0.21, 0.27)
    pinta(palma(cx - math.cos(ang) * L / 2, cy - math.sin(ang) * L / 2, ang, L, curva=rnd.uniform(-0.6, 0.6), larg=0.062), laranjas[k % 3] if (i + 2 * j) % 4 == 1 else verdes[k % 5], 0.92)
img.resize((N, N), Image.LANCZOS).save(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'estampa_caua.png'), optimize=True)
