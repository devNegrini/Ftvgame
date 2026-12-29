"""
Cabeças esculpidas dos personagens (estilo animação 3D das artes), sem Blender: só numpy.

A cabeça é um campo de distância: crânio + rosto por seções, órbitas, pálpebras em volta do globo ocular,
nariz, lábios, boca aberta e orelhas, tudo unido com transições suaves. `esculpir` devolve a malha e
`pintar` a cor do rosto visto de frente. As duas usam as mesmas curvas de olho e boca: pintura e relevo
sempre coincidem.

Unidades: hw (meia largura do rosto na linha dos olhos). Origem no meio dos olhos, x = esquerda do
personagem, y = para trás (rosto em -y), z = para cima.
"""
import numpy as np

# boca/queixo/topo: distância a partir dos olhos · nariz: altura da ponta (fração olhos→boca)
# mand: meia largura na boca, no meio do caminho e no queixo · pesc: meia largura do pescoço
# olho: x do centro do olho · R: raio do globo · ab: abertura (meia largura, para cima, para baixo) · canto: canto de fora mais alto
# np/nr/na: saliência, raio da ponta e abertura das asas do nariz
# bl: meia largura da boca, cs: quanto os cantos sobem, ho: altura da boca aberta, ls/li: lábios
# mq: maçãs do rosto (tamanho, saliência) · sulco: do nariz ao canto da boca
# sob: sobrancelha (altura, arco, inclinação, espessura, x0, x1)
CAB = {
    'bruninho': dict(boca=0.84, queixo=1.45, topo=1.40, nariz=0.55, mand=(0.86, 0.74, 0.46), pesc=0.66,
                     olho=0.44, R=0.30, ab=(0.262, 0.140, 0.118), canto=0.014, iris=0.158,
                     np=0.16, nr=0.125, na=0.135, bl=0.38, cs=0.10, ho=0.16, ls=0.060, li=0.090,
                     mq=(0.30, 0.03), sulco=0.008, orelha=1.12, sob=(0.355, 0.035, 0.015, 0.072, 0.14, 0.78)),
    'zeca': dict(boca=0.90, queixo=1.58, topo=1.40, nariz=0.57, mand=(0.93, 0.85, 0.60), pesc=0.80,
                 olho=0.44, R=0.285, ab=(0.248, 0.112, 0.092), canto=0.0, iris=0.138,
                 np=0.22, nr=0.150, na=0.165, bl=0.38, cs=0.09, ho=0.18, ls=0.04, li=0.08,
                 mq=(0.30, 0.04), sulco=0.022, orelha=1.18, sob=(0.325, 0.045, 0.01, 0.086, 0.13, 0.80), rugas=1.0),
    'caua': dict(boca=0.85, queixo=1.50, topo=1.38, nariz=0.55, mand=(0.84, 0.70, 0.43), pesc=0.60,
                 olho=0.46, R=0.315, ab=(0.275, 0.158, 0.132), canto=0.012, iris=0.175,
                 np=0.14, nr=0.140, na=0.165, bl=0.42, cs=0.12, ho=0.18, ls=0.07, li=0.095,
                 mq=(0.30, 0.03), sulco=0.008, orelha=1.12, sob=(0.405, 0.045, 0.015, 0.070, 0.16, 0.78)),
    'taina': dict(boca=0.84, queixo=1.40, topo=1.40, nariz=0.60, mand=(0.83, 0.66, 0.36), pesc=0.52,
                  olho=0.465, R=0.325, ab=(0.300, 0.138, 0.112), canto=0.050, iris=0.165,
                  np=0.12, nr=0.092, na=0.095, bl=0.29, cs=0.055, ho=0.0, ls=0.080, li=0.110,
                  mq=(0.28, 0.02), sulco=0.0, orelha=1.0, sob=(0.320, 0.03, 0.075, 0.060, 0.15, 0.84), cilios=1.0),
    'pedrao': dict(boca=0.76, queixo=1.42, topo=1.32, nariz=0.50, mand=(1.03, 0.97, 0.66), pesc=0.92,
                   olho=0.40, R=0.265, ab=(0.232, 0.138, 0.112), canto=0.0, iris=0.136,
                   np=0.20, nr=0.170, na=0.170, bl=0.43, cs=0.14, ho=0.26, ls=0.045, li=0.07,
                   mq=(0.36, 0.07), sulco=0.014, orelha=1.12, sob=(0.385, 0.055, -0.02, 0.072, 0.12, 0.70)),
}
N_SEC = 2.35  # expoente das seções do rosto (2 = elipse; maior = mais "caixa")


def sst(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def curva(xs, ys):
    """interpolação cúbica monótona (Fritsch-Carlson), vetorizada; constante fora das pontas"""
    xs, ys = np.asarray(xs, float), np.asarray(ys, float)
    h, d = np.diff(xs), np.diff(ys) / np.diff(xs)
    m = np.concatenate([[d[0]], np.where(d[:-1] * d[1:] > 0, 2 * d[:-1] * d[1:] / np.where(d[:-1] + d[1:] == 0, 1, d[:-1] + d[1:]), 0), [d[-1]]])

    def f(x):
        x = np.clip(x, xs[0], xs[-1])
        i = np.clip(np.searchsorted(xs, x) - 1, 0, len(xs) - 2)
        t = (x - xs[i]) / h[i]
        return ((2 * t ** 3 - 3 * t * t + 1) * ys[i] + (t ** 3 - 2 * t * t + t) * h[i] * m[i]
                + (3 * t * t - 2 * t ** 3) * ys[i + 1] + (t ** 3 - t * t) * h[i] * m[i + 1])
    return f


def elips(x, y, z, c, r):
    px, py, pz = (x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]
    k0 = np.sqrt(px * px + py * py + pz * pz)
    k1 = np.sqrt((px / r[0]) ** 2 + (py / r[1]) ** 2 + (pz / r[2]) ** 2)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)


def capsula(x, y, z, a, b, ra, rb):
    a, b = np.array(a, float), np.array(b, float)
    d = b - a
    t = np.clip(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / (d @ d), 0, 1)
    return np.sqrt((x - a[0] - d[0] * t) ** 2 + (y - a[1] - d[1] * t) ** 2 + (z - a[2] - d[2] * t) ** 2) - (ra + (rb - ra) * t)


class Cabeca:
    def __init__(self, cid):
        self.id = cid
        self.p = p = CAB[cid]
        q, b, T = p['queixo'], p['boca'], p['topo']
        m0, m1, m2 = p['mand']
        self.W = curva([-q, -(q + b) / 2, -b, -0.42 * b, 0.0, 0.4, 0.8], [m2, m1, m0, 0.55 + 0.45 * m0, 0.985, 0.98, 0.92])
        self.F = curva([-q, -(q + b) / 2 - 0.04, -b, -0.4 * b, 0.0, 0.3, 0.8], [0.90, 0.86, 0.95, 0.95, 0.94, 0.985, 0.88])
        self.B = curva([-q, -b, 0.0, 0.8], [0.12, 0.45, 0.85, 0.9])
        self.zt = -p['nariz'] * b
        self.colo = dict(az=np.array([0, np.pi]), r=np.array([1.0, 1.0]) * p['pesc'], y=0.16, z=-q - 0.3)  # base do pescoço; o gerador mede no corpo
        self.ye = -self.frente(p['olho'], 0.0) + p['R'] - 0.012  # centro do globo ocular
        self.ec = np.array([p['olho'], self.ye, 0.0])

    # --- curvas comuns ao relevo e à pintura -------------------------------------------------
    def frente(self, x, z):
        """profundidade da frente do rosto (sem nariz, lábios nem órbitas)"""
        return self.F(z) * np.maximum(1 - np.minimum(np.abs(x) / self.W(z), 0.999) ** N_SEC, 0) ** (1 / N_SEC)

    def palpebra(self, x):
        """(t, z de cima, z de baixo) da abertura do olho; t: -1 canto de dentro … 1 canto de fora"""
        p = self.p
        a, hu, hl = p['ab']
        t = (np.abs(x) - p['olho']) / a
        s = np.minimum(np.abs(t), 1)
        base = p['canto'] * t - 0.02
        # em cima o ponto mais alto fica um pouco para dentro; embaixo, para fora
        tu, tl = np.clip(np.abs(t + 0.12 * (1 - t * t)), 0, 1), np.clip(np.abs(t - 0.12 * (1 - t * t)), 0, 1)
        up = base + hu * np.maximum(1 - tu ** 2.3, 0) ** 0.85
        lo = base - hl * np.maximum(1 - tl ** 2.2, 0) ** 0.9
        ov = np.maximum(np.abs(t) - 1, 0) * a
        return t, np.where(s < 1, up, base - ov), np.where(s < 1, lo, base + ov)

    def olho2d(self, x, z):
        """< 0 dentro da abertura do olho"""
        t, u, l = self.palpebra(x)
        return np.maximum(z - u, l - z)

    def labios(self, x):
        """(t, linha do lábio de cima, linha do lábio de baixo): os dois limites da abertura"""
        p = self.p
        t = np.abs(x) / p['bl']
        base = -p['boca'] + 0.45 * p['ho'] + p['cs'] * (np.minimum(t, 1.15) ** 1.9 - 0.35)
        abre = p['ho'] * np.maximum(1 - np.minimum(t, 1) ** 3.0, 0) ** 0.6
        return t, base, base - abre

    def boca2d(self, x, z):
        t, u, l = self.labios(x)
        inc = 1 / np.sqrt(1 + (1.9 * self.p['cs'] / self.p['bl'] * np.minimum(t, 1)) ** 2)
        return np.maximum(np.maximum(z - u, l - z) * inc, (np.abs(x) - self.p['bl']))

    def labio_rel(self, x, z):
        """posição dentro do lábio (0..1 da abertura à borda) de cima e de baixo, e a força (some nos cantos)"""
        p = self.p
        t, u, l = self.labios(x)
        g = np.maximum(1 - (np.minimum(t, 1.06) / 1.06) ** 2.4, 0) ** 0.7
        arco = 1 - 0.22 * np.exp(-(x / 0.05) ** 2) + 0.12 * np.exp(-((np.abs(x) - 0.09) / 0.05) ** 2)  # arco do cupido
        hs, hi = p['ls'] * (0.25 + 0.75 * g) * arco, p['li'] * (0.2 + 0.8 * g)
        return (z - u) / hs, (l - z) / hi, g * (t < 1.06)

    # --- campo de distância --------------------------------------------------------------------
    def campo(self, x, y, z, olhos=True):
        p = self.p
        x = np.abs(x)
        q, b, T, e = p['queixo'], p['boca'], p['topo'], p['olho']
        # rosto por seções
        W, D = self.W(z), np.where(y < 0, self.F(z), self.B(z))
        a_, b_ = x / W, np.abs(y) / D
        n = N_SEC
        g = np.maximum(a_ ** n + b_ ** n, 1e-9) ** (1 / n)
        gr = np.sqrt((a_ ** (n - 1) / W) ** 2 + (b_ ** (n - 1) / D) ** 2) * g ** (1 - n)
        f = np.maximum((g - 1) / np.maximum(gr, 1e-6), -0.6)
        f = smax(f, z - 0.62, 0.45)
        # embaixo: do queixo sobe até o ângulo da mandíbula
        s = 0.42 * q / 1.05
        f = smax(f, ((-q - 0.035 + (y + 0.9) * s) - z) / np.sqrt(1 + s * s), 0.17)
        zc = 0.27
        f = smin(f, elips(x, y, z, (0, 0.10, zc), (1.015, 1.10, T - zc)), 0.22)
        # queixo e maçãs do rosto
        f = smin(f, elips(x, y, z, (0, -0.70, -q + 0.17), (0.30 * p['mand'][2] / 0.4, 0.235, 0.17)), 0.16)
        mr, ms = p['mq']
        yc = -self.frente(0.56, -0.42 * b) + mr - ms
        f = smin(f, elips(x, y, z, (0.56, yc, -0.45 * b), (mr, mr, 0.86 * mr)), 0.2)
        # volume em volta da boca
        f = smin(f, elips(x, y, z, (0, -0.66, -b + 0.03), (0.46, 0.335, 0.34)), 0.24)
        # órbitas
        f = smax(f, -elips(x, y, z, (e, -1.13, 0.0), (0.33, 0.235, 0.25)), 0.16)
        # nariz: dorso, ponta e asas
        zt, yf = self.zt, -self.F(self.zt)
        nr, na = p['nr'], p['na']
        yt = yf - p['np'] + nr * 0.55
        f = smin(f, capsula(x, y, z, (0, -0.90, 0.10), (0, yt + 0.03, zt + 0.06), 0.075, nr * 0.80), 0.13)
        f = smin(f, elips(x, y, z, (0, yt, zt), (nr * 1.08, nr, nr * 0.95)), 0.08)
        f = smin(f, elips(x, y, z, (na, yf - 0.02, zt - 0.035), (nr * 0.72, nr * 0.95, nr * 0.68)), 0.055)
        f = smax(f, -elips(x, y, z, (na * 0.55, yt + 0.02, zt - nr * 0.98), (nr * 0.36, nr * 0.55, nr * 0.34)), 0.04)
        fr = sst(-0.45, -0.62, y)  # só a frente recebe os relevos do rosto
        # sulco do nariz ao canto da boca
        if p['sulco']:
            _, u, _l = self.labios(np.full_like(x, p['bl']))
            z0, z1 = zt + 0.0, u + 0.02
            tt = np.clip((z0 - z) / (z0 - z1), 0, 1)
            xs = (na + nr * 0.85) + (p['bl'] + 0.12 - na - nr * 0.85) * tt ** 0.8
            f = f + fr * p['sulco'] * np.exp(-((x - xs) / 0.055) ** 2) * sst(z0 + 0.06, z0 - 0.06, z) * sst(z1 - 0.12, z1 + 0.02, z)
        if p.get('rugas'):
            for zr, am in ((0.62, 0.010), (0.75, 0.009)):
                f = f + fr * am * np.exp(-((z - zr - 0.03 * np.cos(x * 5)) / 0.022) ** 2) * sst(0.6, 0.35, x)
        # canaleta entre o nariz e o lábio
        f = f + fr * 0.012 * np.exp(-(x / 0.045) ** 2) * sst(zt - 0.12, zt - 0.17, z) * sst(-b + 0.02, -b + 0.08, z)
        # lábios
        rs, ri, gl = self.labio_rel(x, z)
        dome = lambda r: np.sqrt(np.clip(1 - (2 * np.clip(r, -0.2, 1.2) - 1) ** 2, 0, 1))
        f = f - fr * gl * (0.034 * dome(rs) * (rs > -0.1) + 0.048 * dome(ri) * (ri > -0.1))
        f = f + fr * 0.022 * np.exp(-((ri - 1.55) / 0.5) ** 2) * gl  # sombra sob o lábio de baixo
        # canto da boca: covinha
        tb, ub, _ = self.labios(x)
        f = f + fr * 0.022 * np.exp(-((x - p['bl'] - 0.02) ** 2 + (z - self.labios(np.array(p['bl']))[1]) ** 2) / 0.05 ** 2)
        o = self.boca2d(x, z)
        if p['ho'] > 0:
            f = smax(f, -np.maximum(o, y + self.F(-b) - 0.36), 0.022)
        else:
            f = f + fr * 0.03 * np.exp(-((z - ub) / 0.012) ** 2) * sst(1.06, 0.92, tb)
        # pálpebras: casca em volta do globo, com a abertura recortada
        if olhos:
            de = np.sqrt((x - e) ** 2 + (y - self.ye) ** 2 + z * z) - (p['R'] + 0.036)
            f = smin(f, de, 0.07)
            t, u, l = self.palpebra(x)
            on = sst(1.12, 0.85, np.abs(t)) * fr
            f = f + on * 0.012 * np.exp(-((z - u - 0.075) / 0.02) ** 2)    # dobra da pálpebra de cima
            f = f + on * 0.004 * np.exp(-((z - l + 0.085) / 0.03) ** 2)    # bolsa embaixo
            f = smax(f, -np.maximum(self.olho2d(x, z), y - self.ye), 0.016)
        # orelhas
        k = p['orelha']
        ex, ey, ez = 1.03, 0.16, -0.16
        ca, sa = np.cos(0.88), np.sin(0.88)
        cb, sb = np.cos(0.22), np.sin(0.22)
        dx, dy, dz = x - ex, y - ey, z - ez
        lx, ly = dx * ca - dy * sa, dx * sa + dy * ca  # a borda de trás abre para fora
        ly, lz = ly * cb - dz * sb, ly * sb + dz * cb
        ly = ly + 0.10 * lz * sst(0, -0.35, lz)  # lóbulo para a frente
        o1 = elips(lx, ly, lz, (0.05, 0.02, 0), (0.085 * k, 0.215 * k * 1.0, 0.33 * k))
        o1 = smax(o1, -elips(lx, ly, lz, (0.130, 0.0, 0.03), (0.085 * k, 0.150 * k, 0.245 * k)), 0.03)
        o1 = smin(o1, elips(lx, ly, lz, (0.070, 0.04, 0.02), (0.045, 0.035 * k, 0.15 * k)), 0.035)  # dobra interna
        o1 = smin(o1, elips(lx, ly, lz, (0.06, -0.15 * k, -0.03), (0.05, 0.05, 0.075)), 0.04)
        f = smin(f, o1, 0.055)
        # pescoço: contorno medido no corpo (raio por ângulo), afinando para entrar nos ombros
        co = self.colo
        yn = co['y'] + (0.17 - co['y']) * sst(co['z'] + 0.05, -0.45, z)
        dy = y - yn
        rho = np.sqrt(x * x + dy * dy)
        pr = np.interp(np.arctan2(x, -dy), co['az'], co['r'])
        up = sst(co['z'], -0.5 * q, z)
        pr = (pr + (p['pesc'] * 0.96 - pr) * 0.6 * up) * (0.86 + 0.14 * sst(co['z'] - 0.22, co['z'] - 0.02, z))
        nk = np.maximum((rho - pr) * 0.94, z + 0.30 * q)
        f = smin(f, nk, 0.13)
        return f

    # --- malha -----------------------------------------------------------------------------------
    def esculpir(self, h=0.022, zmin=None):
        """superfície do campo (surface nets + projeção): vértices (n, 3) e quadriláteros (m, 4)"""
        p = self.p
        zmin = -p['queixo'] - 0.75 if zmin is None else zmin
        nx = int(np.ceil(1.42 / h)) + 1
        xs = (np.arange(-nx, nx + 1)) * h
        ys = np.arange(-1.45, 1.42, h)
        zs = np.arange(zmin, p['topo'] + 0.08, h)
        half = xs[nx:]
        # avalia de 4 em 4 e refina só as células perto da superfície
        g = [np.append(np.arange(0, len(a), 4), len(a) - 1) for a in (half, ys, zs)]
        A = np.meshgrid(half[g[0]], ys[g[1]], zs[g[2]], indexing='ij')
        G = self.campo(*[a.ravel() for a in A]).reshape(A[0].shape)
        perto = np.abs(G) < 7.5 * h
        q = [np.minimum((np.arange(len(a)) + 2) // 4, len(k) - 1) for a, k in zip((half, ys, zs), g)]
        F = G[np.ix_(*q)].astype(np.float32)
        ii = np.nonzero(perto[np.ix_(*q)])
        F[ii] = self.campo(half[ii[0]], ys[ii[1]], zs[ii[2]])
        F = np.concatenate([F[:0:-1], F], axis=0)
        V, Q = redes(F, (xs[0], ys[0], zs[0]), h)
        for _ in range(4):  # encosta os vértices na superfície exata
            f, g = self.grad(V)
            V = V - (np.clip(f, -h, h) / np.maximum((g * g).sum(1), 0.09))[:, None] * g
        return V, Q

    def grad(self, V, e=0.004):
        f0 = self.campo(V[:, 0], V[:, 1], V[:, 2])
        g = np.stack([(self.campo(*(V + d).T) - self.campo(*(V - d).T)) / (2 * e) for d in np.eye(3) * e], axis=1)
        return f0, g

    def pele_y(self, x, z, y0=-1.6, y1=0.0, olhos=True):
        """y da superfície vista de frente em (x, z): marcha pelo campo"""
        x, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(z, float))
        y = np.full(x.shape, y0)
        for _ in range(70):
            d = np.maximum(self.campo(x, y, z, olhos), 0) * 0.8
            y = np.minimum(y + d, y1)
            if np.max(np.where(y < y1, d, 0)) < 0.0015:
                break
        return y


def redes(F, org, h):
    """surface nets: um vértice por célula cortada pela superfície, um quadrilátero por aresta cortada"""
    S = F < 0
    nx, ny, nz = F.shape
    acc = np.zeros((nx - 1, ny - 1, nz - 1, 3), np.float32)
    cnt = np.zeros((nx - 1, ny - 1, nz - 1), np.float32)
    corners = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    sub = lambda A, c: A[c[0]:nx - 1 + c[0], c[1]:ny - 1 + c[1], c[2]:nz - 1 + c[2]]
    for a in corners:
        for ax in range(3):
            if a[ax] == 1:
                continue
            b = list(a)
            b[ax] = 1
            fa, fb = sub(F, a), sub(F, b)
            m = sub(S, a) != sub(S, b)
            t = np.where(m, fa / np.where(m, fa - fb, 1), 0)
            for d in range(3):
                acc[..., d] += np.where(m, a[d] + (t if d == ax else 0), 0)
            cnt += m
    ok = cnt > 0
    idx = np.full(ok.shape, -1, np.int64)
    idx[ok] = np.arange(ok.sum())
    base = np.argwhere(ok)
    V = (base + acc[ok] / cnt[ok][:, None]) * h + np.array(org)
    quads = []
    for ax in range(3):
        u, v = [(1, 2), (2, 0), (0, 1)][ax]
        sl0, sl1 = [slice(1, -1)] * 3, [slice(1, -1)] * 3
        sl0[ax], sl1[ax] = slice(0, -1), slice(1, None)
        s0, s1 = S[tuple(sl0)], S[tuple(sl1)]
        for inv in (False, True):
            pts = np.argwhere((s0 & ~s1) if not inv else (~s0 & s1))
            off = np.ones(3, int)
            off[ax] = 0
            pts = pts + off
            c = []
            for du, dv in ((-1, -1), (0, -1), (0, 0), (-1, 0)):
                w = pts.copy()
                w[:, u] += du
                w[:, v] += dv
                c.append(idx[w[:, 0], w[:, 1], w[:, 2]])
            qd = np.stack(c, axis=1)
            quads.append(qd if not inv else qd[:, ::-1])
    return V.astype(np.float64), np.concatenate(quads)


# ---------------------------------------------------------------------------------------------------
def ruido(x, z, esc, sem=0):
    """ruído suave 2D (valor), 0..1"""
    r = np.random.RandomState(sem).rand(64, 64)
    u, v = x * esc + 7.3, z * esc + 3.1
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    a, b = u - i, v - j
    a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
    g = lambda p, q: r[p % 64, q % 64]
    return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b


def cor(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def pintar(cab, X, Z, pele, labio, barba=None):
    """cor (sRGB) da pele vista de frente nos pontos (X, Z): rubor, lábios, pálpebras, barba por fazer e
    cavanhaque. Nada de luz ou sombra forte aqui: isso é da cena."""
    p, e = cab.p, cab.p['olho']
    ax = np.abs(X)
    C = np.broadcast_to(cor(pele), X.shape + (3,)).copy()
    sk = cor(pele)
    quente, fundo = np.clip(sk * [1.03, 0.80, 0.74], 0, 1), sk * [0.80, 0.66, 0.60]

    def sobre(c, a):
        C[:] = C + (np.asarray(c) - C) * np.clip(a, 0, 1)[..., None]
    bola = lambda cx, cz, rx, rz: np.exp(-((ax - cx) / rx) ** 2 - ((Z - cz) / rz) ** 2)
    sobre(np.clip(sk * 1.07, 0, 1), 0.5 * bola(0, 0.55, 0.5, 0.3))
    sobre(quente, 0.36 * bola(0.60, -0.45 * p['boca'], 0.25, 0.19))
    sobre(quente, 0.42 * bola(0, cab.zt, p['nr'] * 1.7, p['nr'] * 1.4))
    sobre(quente, 0.30 * bola(0, -p['queixo'] + 0.1, 0.25, 0.14))
    # pálpebras: tom mais fechado perto da linha dos cílios e na dobra
    t, u, l = cab.palpebra(X)
    on = sst(1.25, 0.8, np.abs(t))
    sobre(fundo, 0.32 * on * np.exp(-((Z - u - 0.05) / 0.06) ** 2))
    sobre(fundo, 0.10 * on * np.exp(-((Z - l + 0.03) / 0.045) ** 2))
    if p.get('cilios'):
        sobre(sk * [0.72, 0.50, 0.46], 0.55 * on * sst(0.11, 0.0, Z - u) * (Z > u - 0.03))
    sobre(quente, 0.8 * sst(0.05, 0.0, np.hypot(ax - e + p['ab'][0], (Z + 0.02 + p['canto']) * 1.2)))  # carúncula
    if p['sulco'] > 0.012:
        zt = cab.zt
        z1 = float(cab.labios(np.array(p['bl']))[1])
        tt = np.clip((zt - Z) / (zt - z1), 0, 1)
        x0 = p['na'] + p['nr'] * 0.85
        xs = x0 + (p['bl'] + 0.12 - x0) * tt ** 0.8
        sobre(fundo, 14 * p['sulco'] * np.exp(-((ax - xs) / 0.03) ** 2) * sst(zt + 0.05, zt - 0.05, Z) * sst(z1 - 0.1, z1 + 0.02, Z))
    if p.get('rugas'):
        for zr in (0.62, 0.75):
            sobre(fundo, 0.30 * np.exp(-((Z - zr - 0.03 * np.cos(ax * 5)) / 0.014) ** 2) * sst(0.58, 0.35, ax))
        for k in (-1, 0, 1):  # pés de galinha
            zz = -0.01 + k * 0.05 + (ax - e - p['ab'][0]) * 0.55 * k
            sobre(fundo, 0.35 * np.exp(-((Z - zz) / 0.010) ** 2) * sst(e + p['ab'][0] + 0.03, e + p['ab'][0] + 0.07, ax) * sst(e + p['ab'][0] + 0.22, e + p['ab'][0] + 0.12, ax))
    fio = ruido(X * 1.0, Z * 0.28, 46, 1) * 0.6 + ruido(X, Z * 0.4, 90, 2) * 0.4
    if barba and barba.get('sombra'):  # barba por fazer
        zb = -p['boca'] + 0.24 - 0.55 * sst(0.75, 0.25, ax) * 0 + 0.55 * sst(0.55, 1.0, ax)
        m = sst(zb + 0.12, zb - 0.12, Z)
        sobre(cor(barba['cor']) * 0.5 + sk * 0.5, barba['sombra'] * m * (0.75 + 0.5 * fio))
    if barba and barba.get('cavanhaque'):
        sobre(cor(barba['cor']), cavanhaque(cab, X, Z, fio) * 0.96)
    # lábios
    rs, ri, gl = cab.labio_rel(X, Z)
    lb = cor(labio)
    ms = sst(1.08, 0.86, rs) * (rs > -0.6) * sst(0.0, 0.16, gl)
    mi = sst(1.06, 0.80, ri) * (ri > -0.6) * sst(0.0, 0.16, gl)
    sobre(lb * 0.90, 0.92 * ms)
    sobre(lb * 1.05, 0.88 * mi)
    sobre(np.clip(lb * 1.25 + 0.05, 0, 1), 0.30 * mi * np.exp(-((ri - 0.45) / 0.22) ** 2) * sst(0.75, 0.2, ax / p['bl']))
    if p['ho'] > 0:
        o = cab.boca2d(X, Z)
        sobre(lb * 0.55, sst(0.012, -0.004, o))
    else:
        tb, ub, _ = cab.labios(X)
        sobre(lb * 0.42, 0.9 * np.exp(-((Z - ub) / 0.011) ** 2) * sst(1.10, 0.95, tb))
    return np.clip(C, 0, 1)


def forma_cavanhaque(p):
    """(meia largura, z do meio, meia altura) da mancha oval do queixo"""
    larg = 0.27 + 0.10 * (p['mand'][2] - 0.43) / 0.23
    zt = -p['boca'] - 0.55 * p['ho'] - p['li'] - 0.10  # logo abaixo do lábio
    zb = -p['queixo'] - 0.04
    return larg, zb + 0.10, (zt - zb) * 0.62


def cavanhaque(cab, X, Z, fio=0.5):
    """0..1: mancha oval do cavanhaque, com um bico até perto do lábio e contorno irregular de pelos"""
    larg, zm, alt = forma_cavanhaque(cab.p)
    ax = np.abs(X)
    r = np.sqrt((ax / larg) ** 2.2 + (np.maximum(Z - zm, 0) / alt) ** 2)
    return sst(1.10, 0.86, r + (fio - 0.5) * 0.30) * sst(-cab.p['queixo'] - 0.16, -cab.p['queixo'] - 0.02, Z)


# --- peças do rosto (malhas soltas: vértices, faces e cor sRGB por vértice) --------------------------
def tubo(pts, larg, prof, nrm, cor0, cor1=None, seg=8):
    """tubo achatado: larg = meia largura (na superfície), prof = meia espessura (na direção nrm)"""
    pts, nrm = np.asarray(pts, float), np.asarray(nrm, float)
    n = len(pts)
    T = np.gradient(pts, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    N = nrm - T * (nrm * T).sum(1, keepdims=True)
    N /= np.linalg.norm(N, axis=1, keepdims=True)
    B = np.cross(T, N)
    a = 2 * np.pi * np.arange(seg) / seg
    larg, prof = np.broadcast_to(larg, n), np.broadcast_to(prof, n)
    V = pts[:, None] + B[:, None] * (np.cos(a)[None, :, None] * larg[:, None, None]) + N[:, None] * (np.sin(a)[None, :, None] * prof[:, None, None])
    t = np.linspace(0, 1, n)[:, None, None]
    C = np.asarray(cor0) * (1 - t) + np.asarray(cor0 if cor1 is None else cor1) * t
    C = np.broadcast_to(C, V.shape).reshape(-1, 3)
    F = [(i * seg + k, i * seg + (k + 1) % seg, (i + 1) * seg + (k + 1) % seg, (i + 1) * seg + k) for i in range(n - 1) for k in range(seg)]
    F += [tuple(range(seg))[::-1], tuple((n - 1) * seg + k for k in range(seg))]
    return V.reshape(-1, 3), F, C, seg


def junta(partes):
    """uma malha só; o 4º campo (nº de lados do tubo) vira a lista de peças: (primeiro vértice, vértices, lados)"""
    V, F, C, pecas, o = [], [], [], [], 0
    for q in partes:
        v, f, c = q[:3]
        V.append(v)
        C.append(c)
        F += [tuple(i + o for i in k) for k in f]
        pecas.append((o, len(v), q[3] if len(q) > 3 else 0))
        o += len(v)
    return np.concatenate(V), F, np.concatenate(C), pecas


def normais(cab, P, olhos=True):
    e = 0.006
    g = np.stack([cab.campo(*(P + d).T, olhos) - cab.campo(*(P - d).T, olhos) for d in np.eye(3) * e], axis=1)
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)


def na_pele(cab, x, z, sobe=0.0, olhos=True):
    x, z = np.asarray(x, float), np.asarray(z, float)
    P = np.stack([x, cab.pele_y(x, z, olhos=olhos), z], axis=1)
    N = normais(cab, P, olhos)
    return P + N * np.broadcast_to(sobe, len(P))[:, None], N


def sobrancelhas(cab, c1, c2, sem=3):
    """massa cheia com fios em relevo por cima, no desenho grosso das artes"""
    alt, arco, inc, esp, x0, x1 = cab.p['sob']
    rnd = np.random.RandomState(sem)
    out = []
    linha = lambda t: (x0 + (x1 - x0) * t, alt + arco * (1 - ((t - 0.58) / 0.58) ** 2) + inc * (t - 0.4) * 2 - 0.05 * sst(0.7, 1.0, t))
    meia = lambda t: esp * (0.80 + 0.2 * sst(0, 0.25, t)) * (1 - 0.72 * sst(0.45, 1.0, t))
    for s in (1, -1):
        t = np.linspace(0, 1, 16)
        x, z = linha(t)
        P, N = na_pele(cab, s * x, z, 0.004)
        w = meia(t) * (0.55 + 0.45 * sst(-0.02, 0.10, t))
        out.append(tubo(P, w, 0.030, N, c1, seg=10))
        for k in range(46):  # fios: nascem embaixo e deitam para fora
            t0 = rnd.uniform(0.0, 0.88)
            tt = np.linspace(t0, min(1.02, t0 + rnd.uniform(0.14, 0.24)), 5)
            v0 = rnd.uniform(-0.85, 0.5)
            x, z = linha(tt)
            z = z + meia(np.clip(tt, 0, 1)) * (v0 + np.linspace(0, 0.55 * (1 - t0), 5))
            P, N = na_pele(cab, s * x, z, 0.026)
            r = 0.013 * np.array([0.5, 1, 1, 0.75, 0.15])
            out.append(tubo(P, r, r * 0.8, N, c1 + (c2 - c1) * rnd.uniform(0, 0.8), seg=5))
    return junta(out)


def cilios(cab, cor_, fortes=False):
    """linha escura na borda da pálpebra de cima (e cílios de verdade na Tainá)"""
    p = cab.p
    out = []
    a = p['ab'][0]
    for s in (1, -1):
        t = np.linspace(-0.97, 1.10 if fortes else 1.02, 22)
        x = p['olho'] + a * t
        _, u, _l = cab.palpebra(np.minimum(x, p['olho'] + a * 0.999))
        z = u + (0.05 * np.maximum(t - 0.95, 0) / 0.15 if fortes else 0)
        r2 = (p['R'] + 0.034) ** 2 - (x - p['olho']) ** 2 - z ** 2
        P = np.stack([s * x, cab.ye - np.sqrt(np.maximum(r2, 0.01)), z + 0.002], axis=1)
        N = P - np.array([s * p['olho'], cab.ye, 0])
        N /= np.linalg.norm(N, axis=1, keepdims=True)
        g = (0.027 if fortes else 0.017) * (0.35 + 0.65 * sst(-1, 0.1, t)) * (1 - 0.8 * sst(0.92, 1.1, t))
        out.append(tubo(P, g, 0.014, N, cor_, seg=6))
        if fortes:
            for k, tk in enumerate(np.linspace(-0.45, 1.0, 11)):
                i = int(np.argmin(np.abs(t - tk)))
                L = 0.045 + 0.055 * sst(-0.4, 0.95, tk)
                d = N[i] * 0.55 + np.array([s * (0.15 + 0.75 * max(tk, 0)), 0, 0.75])
                d /= np.linalg.norm(d)
                q = np.linspace(0, 1, 5)[:, None]
                Q = P[i] + d * L * q + np.array([0, 0, 0.35 * L]) * q ** 2
                out.append(tubo(Q, 0.013 * (1 - 0.85 * q[:, 0]), 0.008 * (1 - 0.8 * q[:, 0]), np.repeat(N[i][None], 5, 0), cor_, seg=5))
    return junta(out)


LARG_DENTES = np.array([0.115, 0.10, 0.105, 0.09, 0.09, 0.09, 0.09])


def dentes(cab):
    """arcada de cima (fita curva) e língua: vértices, faces e UV (0..1 na faixa dos dentes / da língua)"""
    p = cab.p
    bl, ho, b = p['bl'], p['ho'], p['boca']
    if ho <= 0:
        return None
    nx, nz = 49, 8
    x = np.linspace(-0.97 * bl, 0.97 * bl, nx)
    _, u, l = cab.labios(x)
    base = -cab.frente(x * 0.98, np.full(nx, -b)) + 0.026 + 0.10 * (np.abs(x) / bl) ** 2
    alt = min(0.135, 0.80 * ho) * (1 - 0.30 * (np.abs(x) / bl) ** 2)
    V, T = [], []
    for k in range(nz):
        q = k / (nz - 1)
        V.append(np.stack([x, base + 0.3 * max(0, q - 0.72) ** 2, u + 0.045 - (alt + 0.045) * q], axis=1))
        T.append(np.stack([(x / (0.97 * bl) + 1) / 2, np.full(nx, 1 - q)], axis=1))
    V.append(V[-1] + np.array([0, 0.05, 0.0]))
    T.append(T[-1])
    F = [(k * nx + i, k * nx + i + 1, (k + 1) * nx + i + 1, (k + 1) * nx + i) for k in range(nz) for i in range(nx - 1)]
    V, T = np.concatenate(V), np.concatenate(T)
    F = para_fora(V, F, [0, 2.0, -b])
    ling = None
    if ho > 0.15:
        a, e_ = np.meshgrid(np.linspace(0, 2 * np.pi, 20, endpoint=False), np.linspace(0, np.pi, 11), indexing='ij')
        c = np.array([0, -cab.F(-b) + 0.24, float(l[nx // 2]) + 0.012])
        r = np.array([0.62 * bl, 0.16, 0.062])
        P = np.stack([np.cos(a) * np.sin(e_) * r[0], np.sin(a) * np.sin(e_) * r[1], np.cos(e_) * r[2]], axis=-1).reshape(-1, 3) + c
        G = [(i * 11 + j, i * 11 + j + 1, ((i + 1) % 20) * 11 + j + 1, ((i + 1) % 20) * 11 + j) for i in range(20) for j in range(10)]
        ling = (P, para_fora(P, G, c))
    return V, F, T, ling


def pintar_dentes(cab, U, V):
    """textura da arcada: dentes brancos com separação suave, gengiva em cima e cantos na sombra do lábio"""
    bl = cab.p['bl']
    ax = np.abs(U * 2 - 1) * 0.97 * bl
    bordas = np.concatenate([[0], np.cumsum(LARG_DENTES)])
    d = np.min(np.abs(ax[..., None] - bordas), axis=-1)
    C = np.broadcast_to(np.array([0.99, 0.975, 0.945]), U.shape + (3,)).copy()

    def sobre(c, a):
        C[:] = C + (np.asarray(c) - C) * np.clip(a, 0, 1)[..., None]
    sobre([0.74, 0.66, 0.60], 0.55 * np.exp(-(d / 0.005) ** 2))
    sobre([0.80, 0.70, 0.64], 0.35 * sst(0.72, 1.0, V))
    sobre([0.55, 0.40, 0.36], 0.55 * sst(0.70, 1.0, ax / bl))
    return C


def cor_do_olho(cab, dx, dz, iris1, iris2, tam=1.0):
    """cor do globo ocular visto de frente; dx, dz relativos ao centro da pupila (hw)"""
    ri = cab.p['iris'] * tam
    r = np.hypot(dx, dz)
    C = np.broadcast_to(np.array([0.965, 0.955, 0.94]), r.shape + (3,)).copy()

    def sobre(c, a):
        C[:] = C + (np.asarray(c) - C) * np.clip(a, 0, 1)[..., None]
    sobre([0.86, 0.72, 0.68], 0.6 * sst(ri * 1.5, ri * 2.4, r))
    ang = np.arctan2(dz, dx)
    fib = 0.5 + 0.5 * np.sin(ang * 23 + 2 * np.sin(ang * 7)) * np.sin(ang * 11 + 1)
    c1, c2 = cor(iris1), cor(iris2)
    ir = c1 + (c2 - c1) * np.clip(sst(0.35, -0.9, dz / ri) * 0.9 + 0.25 * fib * sst(0.3, 0.7, r / ri), 0, 1)[..., None]
    m = sst(ri * 1.03, ri * 0.95, r)[..., None]
    C[:] = C * (1 - m) + ir * m
    sobre(c1 * 0.35, np.exp(-((r - ri * 0.97) / (ri * 0.10)) ** 2) * 0.9)
    sobre([0.02, 0.015, 0.015], sst(ri * 0.53, ri * 0.46, r))
    return C


def brilho_do_olho(cab, dx, dz, C, tam=1.0):
    """reflexo pintado: dá vida ao olhar mesmo com a luz de cima do ginásio"""
    ri = cab.p['iris'] * tam
    a = sst(ri * 0.27, ri * 0.20, np.hypot(dx - 0.33 * ri, dz - 0.40 * ri))
    b = 0.55 * sst(ri * 0.16, ri * 0.08, np.hypot(dx + 0.38 * ri, dz + 0.42 * ri))
    a = np.maximum(a, b)[..., None]
    return C * (1 - a) + a


def globo(cab, s, nu=40, nv=28):
    """meia esfera da frente do olho do lado s: vértices, faces e (dx, dz) em relação à pupila"""
    p = cab.p
    R = p['R']
    th = np.linspace(0, np.pi * 0.52, nv)
    ph = np.linspace(0, 2 * np.pi, nu, endpoint=False)
    D = np.stack([np.outer(np.sin(th), np.cos(ph)), -np.outer(np.cos(th), np.ones(nu)), np.outer(np.sin(th), np.sin(ph))], axis=-1).reshape(-1, 3)
    V = D * R + np.array([s * p['olho'], cab.ye, 0])
    F = [(i * nu + k, i * nu + (k + 1) % nu, (i + 1) * nu + (k + 1) % nu, (i + 1) * nu + k) for i in range(nv - 1) for k in range(nu)]
    return V, F, D[:, [0, 2]] * R


def bigode(cab, c1, c2, sem=5):
    """bigode cheio: massa por baixo e fios grossos penteados do meio para fora e para baixo"""
    p = cab.p
    rnd = np.random.RandomState(sem)
    c1, c2 = np.asarray(c1, float), np.asarray(c2, float)
    out = []
    L = p['bl'] + 0.10

    def eixo(t):  # linha do meio do bigode
        x = 0.01 + L * t
        u = cab.labios(np.minimum(x, p['bl']))[1]
        return x, u + 0.128 - 0.03 * t - 0.11 * t ** 3
    meia = lambda t: 0.088 * (1 - 0.1 * t) * (1 - 0.75 * sst(0.55, 1.0, t))
    for s in (1, -1):
        t = np.linspace(0, 1, 16)
        x, z = eixo(t)
        P, N = na_pele(cab, s * x, z, 0.022)
        out.append(tubo(P, meia(t), 0.060 * (1 - 0.6 * t ** 2), N, c1 * 0.8, seg=10))
        for k in range(85):
            t0 = rnd.uniform(0.0, 0.80) if k > 12 else 0.0
            v0 = rnd.uniform(-0.9, 0.95)
            tt = np.linspace(t0, min(1.05, t0 + rnd.uniform(0.18, 0.34)), 7)
            q = np.linspace(0, 1, 7)
            x, z = eixo(tt)
            z = z + meia(np.clip(tt, 0, 1)) * (v0 - 0.45 * q)
            P, N = na_pele(cab, s * x, z, 0.066 * np.sqrt(np.clip(1.05 - v0 * v0, 0.1, 1)) * (1 - 0.5 * np.clip(tt, 0, 1) ** 2) + 0.012 * np.sin(np.pi * q))
            rr = rnd.uniform(0.013, 0.020) * np.array([0.5, 0.9, 1, 1, 0.85, 0.55, 0.1])
            out.append(tubo(P, rr, rr * 0.8, N, c1 + (c2 - c1) * rnd.uniform(0, 1) ** 2, seg=5))
    return junta(out)


def palpebra_movel(cab, s, nu=15, nv=9):
    """calota escondida sob a pálpebra de cima; gira em volta do eixo x do olho para piscar. Devolve a malha
    já recolhida; PISCA é o giro (rad) que fecha o olho."""
    p = cab.p
    r = p['R'] + 0.014
    a, hu, hl = p['ab']
    sobe = np.arcsin(min(0.95, (hu + 0.055) / r))
    az, el = np.meshgrid(np.linspace(-1.25, 1.25, nu), sobe + np.linspace(0, 1.05, nv), indexing='ij')
    D = np.stack([np.sin(az), -np.cos(az) * np.cos(el), np.cos(az) * np.sin(el)], axis=-1).reshape(-1, 3)
    F = [(i * nv + j, i * nv + j + 1, (i + 1) * nv + j + 1, (i + 1) * nv + j) for i in range(nu - 1) for j in range(nv - 1)]
    return D * r + np.array([s * p['olho'], cab.ye, 0]), F


def giro_piscar(cab):
    p = cab.p
    r = p['R'] + 0.014
    return float(np.arcsin(min(0.95, (p['ab'][1] + 0.055) / r)) + np.arcsin((p['ab'][2] + 0.02) / r))


def fios_do_queixo(cab, c1, c2, sem=9, n=150):
    """fios curtos em relevo sobre a mancha do cavanhaque, penteados para baixo e para o meio"""
    rnd = np.random.RandomState(sem)
    larg, zm, alt = forma_cavanhaque(cab.p)
    zb = -cab.p['queixo'] + 0.02
    c1, c2 = np.asarray(c1, float), np.asarray(c2, float)
    out = []
    for _ in range(n):
        a = rnd.uniform(-0.96, 0.96)
        topo = zm + alt * np.sqrt(max(0.0, 1 - abs(a) ** 2.2))
        z0 = zb + (topo - zb) * rnd.uniform(0.1, 1.0)
        L = rnd.uniform(0.09, 0.16)
        q = np.linspace(0, 1, 5)
        x, z = larg * a * (1 - 0.22 * q), np.maximum(z0 - L * q, -cab.p['queixo'] + 0.03)
        if z[0] - z[-1] < 0.05:
            continue
        if np.ptp(cab.pele_y(x, z)) > 0.16:  # passou para baixo do queixo
            continue
        P, N = na_pele(cab, x, z, 0.006 + 0.020 * np.sin(np.pi * np.minimum(q + 0.1, 1)))
        r = rnd.uniform(0.011, 0.017) * np.array([0.45, 1, 1, 0.7, 0.15])
        out.append(tubo(P, r, r * 0.8, N, c1 + (c2 - c1) * rnd.uniform(0, 1) ** 2, seg=5))
    return junta(out)


def para_fora(V, F, centro):
    """faces com a frente virada para longe do centro (o jogo não desenha o verso)"""
    V, c = np.asarray(V), np.asarray(centro, float)
    out = []
    for f in F:
        q = V[list(f)]
        n = np.cross(q[1] - q[0], q[2] - q[0]) + np.cross(q[2] - q[0], q[-1] - q[0])
        out.append(tuple(f) if n @ (q.mean(0) - c) >= 0 else tuple(f)[::-1])
    return out
