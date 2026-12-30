"""
Grava em cada modelo (public/models/<id>.glb) o quanto cada ponto da malha é solto: cabelo (canal R) e barra da
roupa (canal G). O jogo usa isso para o cabelo e a roupa atrasarem em relação ao corpo (src/components/PlayerModel.tsx).

Também solta uma perna da bermuda da outra: as paredes de dentro vinham presas metade em cada coxa e, com as pernas
abertas, a bermuda virava saia. No Pedrão, antes disso, sobe a virilha (a malha dele quase não tinha perna).

Nas mãos, marca os dedos e o polegar (atributo _MAO e medidas em extras.mao): o jogo fecha e abre a mão.

Rodar depois de gerar os personagens (não precisa do Blender, só de numpy):
    python3 assets/blender/maciez.py [ids...]
Pode rodar de novo no mesmo arquivo: troca os valores antigos.
"""
import json, os, struct, sys
import numpy as np

PASTA = os.environ.get('MODELOS') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models')
IDS = ['bruninho', 'zeca', 'caua', 'taina', 'pedrao']
TIPO = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
N = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
# folga da roupa: a malha térmica do Zeca é justa; o top e o short da Tainá não balançam
CAMISA = {'bruninho': 1, 'caua': 1, 'pedrao': 0.8, 'zeca': 0.22, 'taina': 0}
BERMUDA = {'bruninho': 1, 'caua': 1, 'pedrao': 0.8, 'zeca': 0.9, 'taina': 0}
CRANIO = np.array([0, 2.03, 0.03])


def suave(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def ler(j, b, i):
    a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; t = TIPO[a['componentType']]; c = N[a['type']]
    assert v.get('byteStride', c * np.dtype(t).itemsize) == c * np.dtype(t).itemsize
    return np.frombuffer(b, t, a['count'] * c, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, c)


def pecas(pos, idx):
    """peças soltas da malha (pontos na mesma posição contam como um só)"""
    _, w = np.unique(np.round(pos * 1e5).astype(np.int64), axis=0, return_inverse=True)
    w = w.ravel(); t = w[idx.reshape(-1, 3)]; r = np.arange(w.max() + 1)
    while True:
        novo = r.copy(); m = r[t].min(1)
        for c in range(3): np.minimum.at(novo, t[:, c], m)
        novo = novo[novo]
        if (novo == r).all(): return r[w]
        r = novo


def pesos(id, j, b, pr):
    A = pr['attributes']; pos = ler(j, b, A['POSITION']).astype(float); idx = ler(j, b, pr['indices']).ravel()
    J = ler(j, b, A['JOINTS_0']); W = ler(j, b, A['WEIGHTS_0']).astype(float); W /= W.sum(1, keepdims=True)
    nomes = [j['nodes'][n]['name'] for n in j['skins'][0]['joints']]
    osso = np.zeros((len(pos), len(nomes)))
    for c in range(4): np.add.at(osso, (np.arange(len(pos)), J[:, c]), W[:, c])
    cabeca = osso[:, nomes.index('head')]; braco = sum(osso[:, nomes.index(n)] for n in ('arm0', 'arm1', 'elbow0', 'elbow1'))
    out = np.zeros((len(pos), 4))
    # cabelo: quanto mais longe do crânio, mais solto; sobrancelha, bigode e faixa na frente do rosto ficam presos
    longe = np.clip((np.linalg.norm(pos - CRANIO, axis=1) - 0.165) / 0.3, 0, 1) ** 1.35
    fundo = np.maximum(suave((0.14 - pos[:, 2]) / 0.08), suave((pos[:, 1] - 2.14) / 0.05))
    out[:, 0] = np.where(cabeca > 0.95, longe * fundo, 0)
    P = pecas(pos, idx)
    for q in np.unique(P):
        s = P == q; p = pos[s]; lo, hi = p.min(0), p.max(0); larga = hi[0] - lo[0] > 0.4
        if cabeca[s].mean() > 0.5 or not larga and not (lo[1] > 0.9 and hi[1] < 1.5 and braco[s].mean() < 0.05 and s.sum() > 200): continue
        if larga and hi[1] < 1.3 and lo[1] < 0.85: out[s, 1] = BERMUDA[id] * suave((1.0 - p[:, 1]) / 0.28)
        elif lo[1] > 0.9: out[s, 1] = CAMISA[id] * suave((lo_camisa(id) + 0.34 - p[:, 1]) / 0.34) * (1 - np.clip(braco[s] * 3, 0, 1))
    return np.round(out * 255).astype(np.uint8)


def separa_pernas(id, j, b, pr):
    """abaixo da virilha cada tubo da bermuda (e a coxa dentro dele) segue só a sua perna; devolve o buffer corrigido"""
    A = pr['attributes']; pos = ler(j, b, A['POSITION']).astype(float); idx = ler(j, b, pr['indices']).ravel().reshape(-1, 3)
    J = ler(j, b, A['JOINTS_0']); W = ler(j, b, A['WEIGHTS_0']).copy()
    nomes = [j['nodes'][n]['name'] for n in j['skins'][0]['joints']]; L = [nomes.index('leg0'), nomes.index('leg1')]
    soma = W.sum(1).astype(float); w = [np.where(J == l, W, 0).sum(1) / soma for l in L]
    P = pecas(pos, idx)
    berm = [q for q in np.unique(P) if np.ptp(pos[P == q][:, 0]) > 0.4 and pos[P == q][:, 1].max() < 1.3 and pos[P == q][:, 1].min() < 0.85]
    if not berm: return b
    b2 = P == berm[0]; tb = idx[b2[idx].all(1)]
    # virilha: a altura mais alta em que cortar a bermuda ainda deixa dois tubos
    for yc in np.arange(0.92, 0.7, -0.005):
        t = tb[(pos[tb, 1] < yc).all(1)]
        if not len(t): return b
        q = pecas(pos, t.ravel()); v = np.unique(t); u, n = np.unique(q[v], return_counts=True)
        if (n > 40).sum() == 2: break
    else: return b
    t = idx[(pos[idx, 1] < yc).all(1)]; q = pecas(pos, t.ravel()); v = np.unique(t); mexe = 0
    for u in np.unique(q[v]):
        s = v[q[v] == u]; x = pos[s, 0].mean()
        if abs(x) < 0.03 or (w[0][s] + w[1][s]).mean() < 0.3: continue
        dela, outra = (L[0], L[1]) if x > 0 else (L[1], L[0])
        k = suave((yc - pos[s, 1]) / 0.07)
        for i, kk in zip(s, k):
            a = np.flatnonzero(J[i] == dela); o = np.flatnonzero(J[i] == outra)
            if not len(o) or W[i, o].sum() == 0: continue
            if not len(a): continue
            m = W[i, o].sum() * kk
            W[i, a[0]] += np.array(m, W.dtype); W[i, o] = (W[i, o] * (1 - kk)).astype(W.dtype); mexe += 1
    a = j['accessors'][A['WEIGHTS_0']]; o = j['bufferViews'][a['bufferView']].get('byteOffset', 0) + a.get('byteOffset', 0)
    print(id, 'virilha', round(yc, 3), '· pontos soltos da outra perna', mexe)
    return b[:o] + W.tobytes() + b[o + W.nbytes:]


def bermuda(pos, idx):
    P = pecas(pos, idx)
    for q in np.unique(P):
        s = P == q; p = pos[s]
        if np.ptp(p[:, 0]) > 0.4 and p[:, 1].max() < 1.3 and p[:, 1].min() < 0.85: return s
    return None


def sobe_virilha(id, j, b, pr, alvo=0.8):
    """virilha baixa demais: puxa o meio da frente, das costas e as paredes de dentro para cima, sem mexer na barra"""
    A = pr['attributes']; pos = ler(j, b, A['POSITION']).copy(); idx = ler(j, b, pr['indices']).ravel()
    s = bermuda(pos.astype(float), idx)
    if s is None: return b
    barra = pos[s, 1].min(); tb = idx.reshape(-1, 3); tb = tb[s[tb].all(1)]
    # altura em que a bermuda se divide em duas pernas
    for atual in np.arange(0.9, barra + 0.01, -0.004):
        c = tb[(pos[tb, 1] < atual).all(1)]
        if not len(c): return b
        v = np.unique(c); _, n = np.unique(pecas(pos.astype(float), c.ravel())[v], return_counts=True)
        if (n > 25).sum() >= 2: break
    else: atual = barra + 0.03
    if atual > alvo - 0.04: return b # já tem pernas
    x, y = pos[s, 0].astype(float), pos[s, 1].astype(float)
    novo = np.interp(y, [barra, atual, 0.95, 2], [barra, alvo, 0.95, 2])
    perto = 1 - suave((np.abs(x) - 0.015) / 0.1)
    velho = pos.copy(); pos[s, 1] = y + (novo - y) * perto
    # normais novas só no que mudou (pontos na mesma posição dividem a normal, com o lado que tinham)
    _, w = np.unique(np.round(velho * 1e5).astype(np.int64), axis=0, return_inverse=True); w = w.ravel()
    t = idx.reshape(-1, 3); t = t[s[t].all(1)]; f = np.cross(pos[t[:, 1]] - pos[t[:, 0]], pos[t[:, 2]] - pos[t[:, 0]])
    ac = np.zeros((w.max() + 1, 3))
    for c in range(3): np.add.at(ac, w[t[:, c]], f)
    n = ac[w]; n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    N0 = ler(j, b, A['NORMAL']).copy(); muda = s & (np.abs(pos[:, 1] - velho[:, 1]) > 1e-4)
    lado = np.where((n * N0).sum(1, keepdims=True) < 0, -1, 1); N0[muda] = (n * lado)[muda]
    for nome, v in (('POSITION', pos), ('NORMAL', N0)):
        a = j['accessors'][A[nome]]; o = j['bufferViews'][a['bufferView']].get('byteOffset', 0) + a.get('byteOffset', 0)
        v = v.astype(np.float32); b = b[:o] + v.tobytes() + b[o + v.nbytes:]
    print(id, 'virilha subiu de', round(float(atual), 3), 'para', alvo, '·', int(muda.sum()), 'pontos')
    return b


def maos(id, j, b, pr):
    """dedos (R = 1, G = comprimento / 0,25 m) e polegar (B = 0 na base … 1 na ponta); medidas da mão em extras"""
    A = pr['attributes']; pos = ler(j, b, A['POSITION']).astype(float); idx = ler(j, b, pr['indices']).ravel()
    J = ler(j, b, A['JOINTS_0']); W = ler(j, b, A['WEIGHTS_0']).astype(float); W /= W.sum(1, keepdims=True)
    nomes = [j['nodes'][n]['name'] for n in j['skins'][0]['joints']]; out = np.zeros((len(pos), 4)); med = None
    for lado, o in ((1, 'elbow0'), (-1, 'elbow1')):
        s = (np.where(J == nomes.index(o), W, 0).sum(1) > 0.9) & (pos[:, 1] < 1.12)
        t = idx.reshape(-1, 3); t = t[s[t].all(1)]; ponta = pos[s, 1].min(); base = None
        for y in np.arange(0.95, ponta + 0.03, -0.003): # corte mais alto com os quatro dedos soltos
            c = t[(pos[t, 1] < y).all(1)]
            if not len(c): break
            q = pecas(pos, c.ravel()); v = np.unique(c); u, n = np.unique(q[v], return_counts=True)
            ds = [v[q[v] == k] for k, m in zip(u, n) if m > 60]
            pol = [d for d in ds if pos[d, 2].max() > pos[s, 2].max() - 0.02]; ds = [d for d in ds if not any(d is p for p in pol)]
            if len(ds) == 4: base = y; break
        assert base, id + ': dedos não separaram'
        yb = base + 0.014
        # polegar: tudo que fica para a frente da palma, da raiz até a ponta
        z1 = pos[s, 2].max(); tip = pos[s][pos[s, 2] > z1 - 0.004].mean(0); palma = s & (np.abs(pos[:, 1] - yb) < 0.012)
        zi = max(pos[d, 2].max() for d in ds)
        raiz = np.array([tip[0] + lado * 0.03, tip[1] + (z1 - zi) * 1.15, zi - 0.012])
        eixo = tip - raiz; comp = np.linalg.norm(eixo[1:]); eixo = eixo[1:] / comp
        ao = (pos[:, 1:] - raiz[1:]) @ eixo; fora = np.abs((pos[:, 1:] - raiz[1:]) @ np.array([-eixo[1], eixo[0]]))
        ehp = s & (ao > 0) & (pos[:, 2] > zi - 0.012 + 0.004) & (pos[:, 1] > tip[1] - 0.02) & (fora < 0.05)
        out[ehp, 2] = suave(ao[ehp] / comp / 0.45)
        dedo = s & (pos[:, 1] < yb) & ~ehp; out[dedo, 0] = 1
        for d in ds: out[d, 1] = (yb - pos[d, 1].min()) / 0.25
        falta = dedo & (out[:, 1] == 0)
        for i in np.flatnonzero(falta): out[i, 1] = out[ds[int(np.argmin([np.abs(pos[d, 2] - pos[i, 2]).min() for d in ds]))][0], 1]
        if lado == 1: med = [round(float(v), 4) for v in (yb, pos[palma, 0].mean(), np.mean([pos[d, 2].mean() for d in ds]), raiz[1], raiz[2])]
    print(id, 'mão', med, 'dedos', int(out[:, 0].sum()), 'polegar', int((out[:, 2] > 0).sum()))
    return np.round(np.clip(out, 0, 1) * 255).astype(np.uint8), med


def grava(j, b, A, nome, w):
    if nome in A:
        v = j['bufferViews'][j['accessors'][A[nome]]['bufferView']]; o = v['byteOffset']
        return b[:o] + w.tobytes() + b[o + v['byteLength']:]
    b += b'\0' * (-len(b) % 4)
    j['bufferViews'].append({'buffer': 0, 'byteOffset': len(b), 'byteLength': w.nbytes, 'target': 34962})
    j['accessors'].append({'bufferView': len(j['bufferViews']) - 1, 'componentType': 5121, 'normalized': True, 'count': len(w), 'type': 'VEC4'})
    A[nome] = len(j['accessors']) - 1
    return b + w.tobytes()


def lo_camisa(id): return 0.95 if id == 'pedrao' else 1.05


for id in sys.argv[1:] or IDS:
    f = os.path.join(PASTA, id + '.glb'); d = open(f, 'rb').read()
    n = struct.unpack('<I', d[12:16])[0]; j = json.loads(d[20:20 + n]); b = d[20 + n + 8:]
    b = b[:j['buffers'][0]['byteLength']]
    for m in j['meshes']:
        for pr in m['primitives']:
            if j['materials'][pr['material']]['name'].endswith('_pele'):
                w, med = maos(id, j, b, pr); b = grava(j, b, pr['attributes'], '_MAO', w); m.setdefault('extras', {})['mao'] = med
            if j['materials'][pr['material']]['name'].endswith('_fios'):
                w = pesos(id, j, b, pr); b = grava(j, b, pr['attributes'], '_SOLTO', w); print(id, 'fios', int((w[:, 0] > 8).sum()))
            if not j['materials'][pr['material']]['name'].endswith('_atlas'): continue
            if not m.get('extras', {}).get('virilha'):
                antes = b; b = sobe_virilha(id, j, b, pr); m.setdefault('extras', {})['virilha'] = 1
                if b is not antes: m['extras'].pop('pernas', None)
            if not m.get('extras', {}).get('pernas'): # uma vez só por modelo gerado
                b = separa_pernas(id, j, b, pr); m.setdefault('extras', {})['pernas'] = 1
            w = pesos(id, j, b, pr); A = pr['attributes']
            b = grava(j, b, A, '_SOLTO', w)
            print(id, 'cabelo', int((w[:, 0] > 8).sum()), 'máx', w[:, 0].max(), '· roupa', int((w[:, 1] > 8).sum()), 'máx', w[:, 1].max())
    b += b'\0' * (-len(b) % 4); j['buffers'][0]['byteLength'] = len(b)
    t = json.dumps(j, separators=(',', ':'), ensure_ascii=False).encode(); t += b' ' * (-len(t) % 4)
    open(f, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(t) + len(b)) + struct.pack('<II', len(t), 0x4E4F534A) + t + struct.pack('<II', len(b), 0x004E4942) + b)
