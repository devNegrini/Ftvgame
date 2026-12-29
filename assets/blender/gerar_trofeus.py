"""
Troféus: um por temporada da carreira e um por torneio dos Campeonatos, no estilo da arte de referência (bola de couro metálica
no alto, fitas douradas, um jogador no meio, medalhão esmaltado e base de madeira com placa).

  flatpak run org.blender.Blender -b --python assets/blender/gerar_trofeus.py -- <saida> [--so=1965,2002] [--rapido]

Cada ano muda bola, hastes, enfeites, figura, metais, esmalte e base. Sai <saida>/<ano ou id>.png com fundo
transparente; assets/blender/trofeus.sh gera todos e converte para public/trofeus/.
"""
import bpy, bmesh, math, os, random, sys
from mathutils import Vector, Matrix, Quaternion, noise

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['.']
OUT = os.path.abspath(ARGS[0])
SO = next((a[5:].split(',') for a in ARGS if a.startswith('--so=')), None)
RAPIDO = '--rapido' in ARGS

# ------------------------------------------------------------------ temporadas
OURO, OURO2, BRONZE, PRATA, COBRE = (0.95, 0.62, 0.20), (1.0, 0.72, 0.30), (0.62, 0.32, 0.13), (0.80, 0.82, 0.86), (0.86, 0.42, 0.26)
COURO, COURO2 = (0.42, 0.19, 0.07), (0.56, 0.29, 0.12)
AZUL, VERDE, VINHO, PRETO, TURQ, LARANJA, ROXO, AMARELO = (0.01, 0.10, 0.28), (0.01, 0.17, 0.08), (0.24, 0.01, 0.03), (0.012, 0.012, 0.016), (0.0, 0.22, 0.25), (0.55, 0.13, 0.01), (0.10, 0.02, 0.26), (0.75, 0.42, 0.01)
BRANCO = (0.75, 0.75, 0.72)
MOGNO, CLARA, ESCURA = (0.15, 0.028, 0.012), (0.38, 0.19, 0.075), (0.045, 0.02, 0.011)

def T(**k):
    d = dict(bola='32', b1=('m', OURO), b2=('m', COBRE), metal=OURO, haste='fita', n=4, giro=1.1, lado='palmeira', figura='cabeca', esmalte=AZUL,
             base='octo', madeira=MOGNO, pedra=PRETO, alt=1.0)
    d.update(k); return d

TROFEUS = {
    1965: T(faixa='POSTO 6', placa='TORNEIO DO POSTO 6', bola='18', b1=('c', COURO), b2=('c', COURO2), metal=BRONZE, haste='copa', lado='nada', figura='nada', esmalte=VERDE, base='redonda', madeira=ESCURA, alt=.8),
    1967: T(faixa='CASTELINHO', placa='TAÇA CASTELINHO', bola='18', b1=('c', COURO2), b2=('c', COURO), haste='lira', lado='filme', figura='peito', esmalte=VINHO, base='quadrada', madeira=ESCURA, alt=.86),
    1968: T(faixa='CONSTANTE RAMOS', placa='COPA DAS DUPLAS', bola='18', b1=('m', BRONZE), b2=('c', COURO), metal=OURO2, haste='lira', lado='nada', figura='dupla', esmalte=AZUL, base='redonda', madeira=MOGNO, alt=.88),
    1975: T(faixa='PRAIAS DO BRASIL', placa='TAÇA DOS ESTADOS', b1=('c', (0.02, 0.02, 0.02)), b2=('c', (0.75, 0.72, 0.66)), haste='espiral', n=3, giro=2.6, lado='bandeira', figura='chapa', esmalte=VERDE, madeira=CLARA, alt=.9),
    1982: T(faixa='AO VIVO', placa='DESAFIO DA TV', b1=('c', (0.02, 0.02, 0.02)), b2=('m', OURO), haste='fita', n=3, giro=.7, lado='tv', figura='peito', esmalte=LARANJA, base='quadrada', madeira=MOGNO, alt=.92),
    1988: T(faixa='BRASÍLIA', placa='1º CAMPEONATO BRASILEIRO', b1=('m', OURO), b2=('m', PRATA), haste='alvorada', lado='estrela', figura='cabeca', esmalte=AZUL, base='quadrada', madeira=ESCURA, pedra=BRANCO, alt=.96),
    1989: T(faixa='COPACABANA', placa='TAÇA CARIOCA', b1=('c', (0.02, 0.02, 0.02)), b2=('m', PRATA), metal=PRATA, haste='fita', n=4, giro=1.7, lado='onda', figura='chapa', esmalte=PRETO, madeira=ESCURA, alt=.94),
    1990: T(faixa='MACEIÓ', placa='CAMPEONATO BRASILEIRO', b1=('m', OURO2), b2=('m', (0.05, 0.45, 0.42)), haste='espiral', n=4, giro=1.9, lado='jangada', figura='peito', esmalte=TURQ, base='redonda', madeira=CLARA, alt=.96),
    1992: T(faixa='REDE A 2,20 m', placa='COPA REDE NOVA', b1=('m', COBRE), b2=('m', PRATA), haste='lira', lado='rede', figura='cabeca', esmalte=VINHO, base='octo', madeira=MOGNO, alt=.95),
    1998: T(faixa='GOIÂNIA', placa='BRASILEIRO DA CBFv', b1=('e', AMARELO), b2=('m', OURO2), haste='fita', n=5, giro=1.2, lado='louro', figura='cabeca', esmalte=VERDE, base='octo', madeira=MOGNO, alt=1.0),
    2002: T(faixa='A ERA DO SHARK', placa='CIRCUITO BRASILEIRO', b1=('m', OURO), b2=('e', (0.02, 0.10, 0.42)), haste='fita', n=4, giro=1.4, lado='barbatana', figura='shark', esmalte=AZUL, base='octo', madeira=ESCURA, alt=1.03),
    2003: T(faixa='ATENAS', placa='1º CAMPEONATO MUNDIAL', b1=('m', OURO2), b2=('e', (0.7, 0.7, 0.68)), haste='coluna', n=4, lado='louro', figura='shark', esmalte=AZUL, base='grega', madeira=BRANCO, pedra=BRANCO, alt=1.02),
    2004: T(faixa='BRASÍLIA', placa='CAMPEONATO MUNDIAL', b1=('e', (0.01, 0.22, 0.09)), b2=('e', AMARELO), haste='alvorada', lado='palmeira', figura='bicicleta', esmalte=VERDE, base='octo', madeira=ESCURA, pedra=BRANCO, alt=1.04),
    2006: T(faixa='GOIÂNIA', placa='CAMPEONATO BRASILEIRO', b1=('m', OURO), b2=('m', (0.80, 0.36, 0.42)), metal=(0.93, 0.55, 0.38), haste='espiral', n=5, giro=1.6, lado='louro', figura='shark', esmalte=ROXO, base='redonda', madeira=MOGNO, alt=1.03),
    2007: T(faixa='VOLTA AO MUNDO', placa='1º CIRCUITO MUNDIAL', bola='globo', b1=('m', OURO), b2=('e', (0.01, 0.12, 0.36)), haste='fita', n=6, giro=2.0, lado='estrela', figura='chapa', esmalte=TURQ, base='octo', madeira=ESCURA, alt=1.05),
    2012: T(faixa='QUATRO POR QUATRO', placa='DESAFIO MUNDIAL', bola='12', b1=('e', (0.6, 0.08, 0.01)), b2=('m', OURO2), haste='coluna', n=4, lado='estrela', figura='dupla', esmalte=LARANJA, base='quadrada', madeira=ESCURA, alt=1.04),
    2016: T(faixa='RIO', placa='MUNDIAL DE EXIBIÇÃO', bola='12', b1=('m', OURO2), b2=('e', (0.0, 0.26, 0.20)), haste='fita', n=5, giro=2.4, lado='tocha', figura='bicicleta', esmalte=VERDE, base='octo', madeira=CLARA, alt=1.06),
    2022: T(faixa='COMUNIDADES', placa='COPA DAS COMUNIDADES', bola='12', b1=('e', AMARELO), b2=('e', (0.42, 0.02, 0.10)), haste='espiral', n=4, giro=1.3, lado='casas', figura='shark', esmalte=ROXO, base='octo', madeira=MOGNO, alt=1.04),
    # o da carreira completa segue a arte de referência de perto
    2026: T(faixa='REI DA PRAIA', placa='CIRCUITO MUNDIAL', b1=('m', OURO), b2=('m', COBRE), haste='fita', n=4, giro=1.1, lado='palmeira', figura='bicicleta', esmalte=AZUL, base='octo', madeira=MOGNO, alt=1.1),
    # Campeonatos (ids de CUPS em src/game/modes.ts), nas cores de cada torneio; `rodape` vai no lugar do ano
    'verao': T(faixa='COPA VERÃO', placa='DUNAS · COPACABANA · IPANEMA', rodape='COPA VERÃO', b1=('e', (0.80, 0.24, 0.01)), b2=('e', (0.80, 0.76, 0.66)), haste='lira', lado='sol', figura='peito', esmalte=LARANJA, base='redonda', madeira=CLARA, alt=.92),
    'nacional': T(faixa='CIRCUITO NACIONAL', placa='GINÁSIOS DO BRASIL', rodape='CIRCUITO NACIONAL', b1=('m', OURO2), b2=('e', (0.01, 0.10, 0.42)), metal=PRATA, haste='coluna', n=4, lado='bandeira', figura='shark', esmalte=AZUL, base='quadrada', madeira=ESCURA, pedra=BRANCO, alt=1.0),
    'noturno': T(faixa='TORNEIO NOTURNO', placa='SOB OS REFLETORES', rodape='TORNEIO NOTURNO', b1=('m', PRATA), b2=('e', (0.07, 0.015, 0.22)), metal=(0.62, 0.52, 0.92), haste='espiral', n=4, giro=2.2, lado='refletor', figura='cabeca', esmalte=ROXO, base='octo', madeira=(0.03, 0.022, 0.05), alt=1.0),
    'capitais': T(faixa='TAÇA DAS CAPITAIS', placa='FLORIPA · RIO · SÃO PAULO', rodape='TAÇA DAS CAPITAIS', b1=('m', OURO), b2=('e', (0.50, 0.03, 0.02)), haste='fita', n=6, giro=1.6, lado='predios', figura='bicicleta', esmalte=(0.42, 0.03, 0.02), base='grega', madeira=BRANCO, pedra=PRETO, alt=1.08),
}

# ------------------------------------------------------------------ materiais
_mat = {}
def nodes(m):
    m.use_nodes = True
    return m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes['Principled BSDF']

def metal(cor, rug=0.2, granulado=0.25):
    k = ('m', cor, rug, granulado)
    if k in _mat: return _mat[k]
    m = bpy.data.materials.new('metal'); n, l, b = nodes(m)
    b.inputs['Base Color'].default_value = (*cor, 1); b.inputs['Metallic'].default_value = 1
    # polido com desgaste leve: o brilho varia e a superfície não fica de plástico
    t = n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = 3.2; t.inputs['Detail'].default_value = 5
    r = n.new('ShaderNodeMapRange'); r.inputs['To Min'].default_value = rug * .7; r.inputs['To Max'].default_value = rug * 1.6
    l.new(t.outputs[0], r.inputs[0]); l.new(r.outputs[0], b.inputs['Roughness'])
    if granulado:
        f = n.new('ShaderNodeTexNoise'); f.inputs['Scale'].default_value = 40; f.inputs['Detail'].default_value = 3
        u = n.new('ShaderNodeBump'); u.inputs['Strength'].default_value = granulado * .35; u.inputs['Distance'].default_value = .02
        l.new(f.outputs[0], u.inputs['Height']); l.new(u.outputs[0], b.inputs['Normal'])
    _mat[k] = m; return m

def esmalte(cor, rug=0.3):
    k = ('e', cor, rug)
    if k in _mat: return _mat[k]
    m = bpy.data.materials.new('esmalte'); n, l, b = nodes(m)
    b.inputs['Base Color'].default_value = (*cor, 1); b.inputs['Roughness'].default_value = rug
    b.inputs['Coat Weight'].default_value = .5; b.inputs['Coat Roughness'].default_value = .16
    _mat[k] = m; return m

def aceso(cor, forca):
    k = ('l', cor, forca)
    if k not in _mat:
        m = bpy.data.materials.new('aceso'); n, l, b = nodes(m)
        b.inputs['Base Color'].default_value = (*cor, 1); b.inputs['Emission Color'].default_value = (*cor, 1); b.inputs['Emission Strength'].default_value = forca
        _mat[k] = m
    return _mat[k]

def esmalte_fosco(cor):
    k = ('ef', cor)
    if k not in _mat:
        m = bpy.data.materials.new('esmalte fosco'); n, l, b = nodes(m)
        b.inputs['Base Color'].default_value = (*[c * 1.15 for c in cor], 1); b.inputs['Roughness'].default_value = .55; b.inputs['Specular IOR Level'].default_value = .18
        _mat[k] = m
    return _mat[k]

def couro(cor):
    k = ('c', cor)
    if k in _mat: return _mat[k]
    m = bpy.data.materials.new('couro'); n, l, b = nodes(m)
    b.inputs['Roughness'].default_value = .42; b.inputs['Coat Weight'].default_value = .35; b.inputs['Coat Roughness'].default_value = .25
    t = n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = 2.5; t.inputs['Detail'].default_value = 6
    r = n.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = .3; r.color_ramp.elements[1].position = .72
    r.color_ramp.elements[0].color = (*[c * .55 for c in cor], 1); r.color_ramp.elements[1].color = (*[min(1, c * 1.25) for c in cor], 1)
    l.new(t.outputs[0], r.inputs[0]); l.new(r.outputs[0], b.inputs['Base Color'])
    v = n.new('ShaderNodeTexVoronoi'); v.inputs['Scale'].default_value = 38
    u = n.new('ShaderNodeBump'); u.inputs['Strength'].default_value = .22; u.inputs['Distance'].default_value = .02
    l.new(v.outputs[0], u.inputs['Height']); l.new(u.outputs[0], b.inputs['Normal'])
    _mat[k] = m; return m

def madeira(cor):
    k = ('w', cor)
    if k in _mat: return _mat[k]
    m = bpy.data.materials.new('madeira'); n, l, b = nodes(m)
    c = n.new('ShaderNodeTexCoord'); mp = n.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (.6, .6, 5)
    t = n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = 2.2; t.inputs['Detail'].default_value = 8; t.inputs['Distortion'].default_value = 1.2
    r = n.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = .32; r.color_ramp.elements[1].position = .7
    r.color_ramp.elements[0].color = (*[v * .4 for v in cor], 1); r.color_ramp.elements[1].color = (*[v * 1.35 for v in cor], 1)
    l.new(c.outputs['Object'], mp.inputs[0]); l.new(mp.outputs[0], t.inputs[0]); l.new(t.outputs[0], r.inputs[0]); l.new(r.outputs[0], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = .32; b.inputs['Coat Weight'].default_value = .8; b.inputs['Coat Roughness'].default_value = .12
    _mat[k] = m; return m

def marmore(cor):
    k = ('p', cor)
    if k in _mat: return _mat[k]
    m = bpy.data.materials.new('marmore'); n, l, b = nodes(m)
    claro = sum(cor) > 1.5
    t = n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = 1.6; t.inputs['Detail'].default_value = 10; t.inputs['Distortion'].default_value = 1.6
    r = n.new('ShaderNodeValToRGB'); e = r.color_ramp.elements
    veio = (.30, .30, .32) if claro else (.42, .38, .32)
    e[0].position = .47; e[0].color = (*cor, 1); e[1].position = .53; e[1].color = (*cor, 1)
    x = e.new(.5); x.color = (*veio, 1)
    l.new(t.outputs[0], r.inputs[0]); l.new(r.outputs[0], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = .18; b.inputs['Coat Weight'].default_value = .5
    _mat[k] = m; return m

def mat_de(d):
    return {'m': lambda c: metal(c, .24, .8), 'c': couro, 'e': lambda c: esmalte(c, .3)}[d[0]](d[1])

# ------------------------------------------------------------------ malhas
def objeto(nome, verts, faces, mat, liso=True, fmat=None, bevel=0, sub=0):
    me = bpy.data.meshes.new(nome); me.from_pydata([tuple(v) for v in verts], [], faces)
    for m in (mat if isinstance(mat, list) else [mat]): me.materials.append(m)
    if fmat:
        for p, i in zip(me.polygons, fmat): p.material_index = i
    me.validate(); me.update()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(nome, me); bpy.context.scene.collection.objects.link(o)
    for p in me.polygons: p.use_smooth = liso
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 3; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(35); b.harden_normals = False
        for p in me.polygons: p.use_smooth = False
    if sub:
        s = o.modifiers.new('s', 'SUBSURF'); s.levels = s.render_levels = sub
    return o

def torno(perfil, mat, z0=0, seg=96, lados=None, fase=0, bevel=0):
    """sólido de revolução; com `lados` vira prisma (octógono, quadrado) de quinas retas"""
    n = lados or seg; vs, fs = [], []
    k = 1 / math.cos(math.pi / n) if lados else 1
    for r, z in perfil:
        for i in range(n):
            a = 2 * math.pi * i / n + fase
            vs.append((r * k * math.cos(a), r * k * math.sin(a), z0 + z))
    m = len(perfil)
    for j in range(m - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            fs.append((a, b, b + n, a + n))
    fs.append(tuple(range(n - 1, -1, -1))); fs.append(tuple((m - 1) * n + i for i in range(n)))
    return objeto('torno', vs, fs, mat, liso=not lados, bevel=bevel)

def caixa(c, d, mat, bevel=.02, rot=None):
    x, y, z = (v / 2 for v in d); R = rot or Matrix()
    vs = [Vector(c) + R @ Vector((sx * x, sy * y, sz * z)) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    return objeto('caixa', vs, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat, liso=False, bevel=bevel)

def esfera(c, r, mat, esc=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=r, location=c); o = bpy.context.object
    o.scale = esc; o.data.materials.append(mat); bpy.ops.object.shade_smooth(); return o

def varre(P, larg, esp, dirn, mat, n=72, m=20, quina=3.0):
    """fita: seção arredondada (larg × esp) andando por P(t); dirn(t) = para onde a face larga olha"""
    vs, fs = [], []
    for i in range(n + 1):
        t = i / n; p = Vector(P(t)); tg = (Vector(P(min(1, t + .004))) - Vector(P(max(0, t - .004)))).normalized()
        nn = Vector(dirn(t)); nn = (nn - tg * nn.dot(tg)).normalized(); bb = tg.cross(nn)
        w, h = larg(t) / 2, esp(t) / 2
        for j in range(m):
            a = 2 * math.pi * j / m; ca, sa = math.cos(a), math.sin(a)
            e = 2 / quina
            vs.append(p + bb * (w * math.copysign(abs(ca) ** e, ca)) + nn * (h * math.copysign(abs(sa) ** e, sa)))
    for i in range(n):
        for j in range(m):
            a, b = i * m + j, i * m + (j + 1) % m
            fs.append((a, b, b + m, a + m))
    fs.append(tuple(range(m - 1, -1, -1))); fs.append(tuple(n * m + j for j in range(m)))
    return objeto('fita', vs, fs, mat)

def tubo(pts, r, mat, m=12):
    pts = [Vector(p) for p in pts]; n = len(pts) - 1
    def P(t):
        x = min(max(t, 0), 1) * n; i = min(int(x), n - 1); return pts[i].lerp(pts[i + 1], x - i)
    rr = r if callable(r) else (lambda t: r)
    return varre(P, lambda t: 2 * rr(t), lambda t: 2 * rr(t), lambda t: (0, -1, 0.001), mat, n=max(n, 12) if n > 1 else 4, m=m, quina=2)

def placa(poly, y, prof, mat, bevel=.012):
    """contorno no plano XZ (de frente para a câmera) com espessura"""
    n = len(poly); vs = [(x, y, z) for x, z in poly] + [(x, y + prof, z) for x, z in poly]
    fs = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
    return objeto('placa', vs, fs, mat, liso=False, bevel=bevel)

FONTE = None
def texto(s, c, larg, alt, mat, prof=.03, curva=0.0, sep=1.0):
    """texto em relevo de frente para a câmera, cabendo em larg × alt"""
    global FONTE
    if FONTE is None:
        for f in ('/run/host/fonts/open-sans/OpenSans-ExtraBold.ttf', '/usr/share/fonts/open-sans/OpenSans-ExtraBold.ttf', '/run/host/fonts/julietaula-montserrat-fonts/Montserrat-ExtraBold.otf'):
            if os.path.exists(f): FONTE = bpy.data.fonts.load(f); break
    cu = bpy.data.curves.new('txt', 'FONT'); cu.body = s
    if FONTE: cu.font = FONTE
    cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.size = 1; cu.extrude = prof; cu.bevel_depth = .012; cu.bevel_resolution = 2; cu.space_character = sep
    o = bpy.data.objects.new('txt', cu); bpy.context.scene.collection.objects.link(o); cu.materials.append(mat)
    bpy.context.view_layer.update()
    d = o.dimensions; k = min(larg / max(d.x, 1e-3), alt / max(d.y, 1e-3))
    cu.extrude = prof / k; cu.bevel_depth = min(.012, .012 / k * .6)
    o.scale = (k, k, k); o.rotation_euler = (math.pi / 2, 0, 0); o.location = c
    bpy.context.view_layer.update()
    # centraliza pela caixa real (o acento e a cedilha puxam o centro da fonte)
    bb = [o.matrix_world @ Vector(v) for v in o.bound_box]; o.location.z += c[2] - (min(v.z for v in bb) + max(v.z for v in bb)) / 2
    return o

# ------------------------------------------------------------------ bola
def gomos(tipo):
    """polígonos esféricos (vetores unitários em volta) e a cor de cada um"""
    if tipo in ('32', '12'):
        bm = bmesh.new()
        if tipo == '32':
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1)
            vs, fs = [v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces]
            pol = []
            for f in fs:  # hexágonos: corta cada aresta em 1/3
                q = []
                for i in range(3):
                    a, b = vs[f[i]], vs[f[(i + 1) % 3]]; q += [a.lerp(b, 1 / 3), a.lerp(b, 2 / 3)]
                pol.append((q, 1))
            for i, v in enumerate(vs):
                viz = [vs[j] for j in {j for f in fs if i in f for j in f} - {i}]
                pol.append(([v.lerp(w, 1 / 3) for w in viz], 0))
        else:
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1)
            vs, fs = [v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces]
            pol = [([sum((vs[j] for j in f), Vector()) for f in fs if i in f], 0 if abs(v.z) > .9 or i % 2 else 1) for i, v in enumerate(vs)]
        bm.free()
    else:  # 18 gomos: seis faces de cubo com três tiras cada, como as bolas antigas
        pol = []
        for ax in range(3):
            for s in (-1, 1):
                for k in range(3):
                    u0, u1 = -1 + 2 * k / 3, -1 + 2 * (k + 1) / 3
                    q = []
                    for u, v in ((u0, -1), (u1, -1), (u1, 1), (u0, 1)):
                        p = [0, 0, 0]; p[ax] = s; p[(ax + 1) % 3] = u; p[(ax + 2) % 3] = v; q.append(Vector(p))
                    pol.append((q, k % 2))
    r = []
    for q, c in pol:
        ctr = sum(q, Vector()).normalized(); e1 = ctr.orthogonal().normalized(); e2 = ctr.cross(e1)
        q = sorted((v.normalized() for v in q), key=lambda v: math.atan2(v.dot(e2), v.dot(e1)))
        r.append((q, ctr, c))
    return r

def bola(c, R, t):
    c = Vector(c); m1, m2 = mat_de(t['b1']), mat_de(t['b2'])
    G = Quaternion((1, 0, 0), .32) @ Quaternion((0, 0, 1), .3)
    if t['bola'] == 'globo': return globo(c, R, m1, m2)
    pts, fs, fm, linha = [], [], [], []
    N = 10 if RAPIDO else 16
    for q, ctr, cor in gomos(t['bola']):
        nb = [q[i].cross(q[(i + 1) % len(q)]).normalized() for i in range(len(q))]
        def sobe(p):
            d = min(math.asin(max(-1, min(1, p.dot(n)))) for n in nb)  # distância à costura
            return p * R * (1 - .038 * math.exp(-(d / .032) ** 2))
        for i in range(len(q)):
            a, b, o = q[i], q[(i + 1) % len(q)], len(pts)
            for u in range(N + 1):
                for v in range(u + 1):
                    p = ctr * (1 - u / N) + (a * (1 - v / u) + b * (v / u) if u else Vector()) * (u / N)
                    pts.append(c + G @ sobe(p.normalized()))
            ix = lambda u, v: o + u * (u + 1) // 2 + v
            for u in range(N):
                for v in range(u + 1):
                    fs.append((ix(u, v), ix(u + 1, v), ix(u + 1, v + 1))); fm.append(cor)
                    if v < u: fs.append((ix(u, v), ix(u + 1, v + 1), ix(u, v + 1))); fm.append(cor)
            # pespontos acompanhando a costura
            comp = a.angle(b); k = max(3, int(comp / .062))
            for j in range(k):
                p0 = a.lerp(b, (j + .22) / k).normalized(); p1 = a.lerp(b, (j + .78) / k).normalized()
                linha.append([((p + nb[i] * .062).normalized(), nb[i]) for p in (p0, p1)])
    o = objeto('bola', pts, fs, [m1, m2], fmat=fm)
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=R * .0008); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
    for p in o.data.polygons: p.use_smooth = True
    vs, f2 = [], []
    for (p0, n0), (p1, _) in linha:
        i = len(vs); up = p0; lat = n0 * .0065
        for p in (p0, p1):
            for s, h in ((-1, .992), (-1, 1.004), (1, 1.004), (1, .992)): vs.append(c + G @ ((p + lat * s) * R * h))
        f2 += [(i, i + 1, i + 5, i + 4), (i + 1, i + 2, i + 6, i + 5), (i + 2, i + 3, i + 7, i + 6), (i, i + 3, i + 2, i + 1), (i + 4, i + 5, i + 6, i + 7)]
    objeto('pespontos', vs, f2, couro((.10, .035, .015)) if t['b1'][0] != 'c' else couro((.62, .5, .32)), liso=False)

def globo(c, R, m1, m2):
    """bola-mundo: mar esmaltado, continentes em relevo dourado e os meridianos"""
    esfera(c, R * .985, m2)
    n, pts, fs = (90 if RAPIDO else 170), [], []
    for i in range(n + 1):
        for j in range(2 * n):
            a, b = math.pi * i / n, math.pi * j / n
            p = Vector((math.sin(a) * math.cos(b), math.sin(a) * math.sin(b), math.cos(a)))
            v = noise.fractal(p * 1.55 + Vector((3.1, 1.7, .4)), .9, 2.1, 5)
            h = max(0, min(1, (v - .02) / .05)); pts.append(c + p * R * (.97 + .045 * h))
    for i in range(n):
        for j in range(2 * n):
            a, b = i * 2 * n + j, i * 2 * n + (j + 1) % (2 * n); fs.append((a, b, b + 2 * n, a + 2 * n))
    objeto('terra', pts, fs, m1)
    for ang in (0, 45, 90, 135):
        bpy.ops.mesh.primitive_torus_add(major_radius=R * 1.003, minor_radius=.014, major_segments=96, location=c, rotation=(math.pi / 2, 0, math.radians(ang + 20))); bpy.context.object.data.materials.append(m1); bpy.ops.object.shade_smooth()

# ------------------------------------------------------------------ jogador
# juntas no plano da câmera (x, z) + profundidade y; altura do corpo ≈ 1,75
POSES = {
    # bicicleta: de costas para o chão, perna de cima batendo na bola
    'bicicleta': dict(cab=(-.62, 0, .30), pesc=(-.44, 0, .16), peito=(-.30, 0, .04), bacia=(.12, 0, -.10), oE=(-.38, -.17, .10), oD=(-.38, .17, .12), cE=(-.52, -.30, -.12), mE=(-.40, -.34, -.38), cD=(-.16, .30, .34), mD=(-.06, .30, .58),
                      qE=(.14, -.09, -.12), qD=(.14, .09, -.08), jE=(.56, -.12, -.22), pE=(.40, -.12, -.62), jD=(.34, .08, .36), pD=(.50, .06, .80), bE=(.52, -.14, -.70), bD=(.44, .05, .92), bola=(.36, .04, 1.05)),
    # cabeçada no alto: corpo arqueado, braços abertos, pernas para trás
    'cabeca': dict(cab=(.10, 0, .92), pesc=(.04, 0, .72), peito=(-.02, 0, .52), bacia=(-.06, 0, .08), oE=(-.18, -.10, .64), oD=(.22, .08, .62), cE=(-.44, -.16, .50), mE=(-.58, -.20, .74), cD=(.48, .06, .52), mD=(.62, .02, .76),
                   qE=(-.15, -.04, .04), qD=(.04, .04, .04), jE=(-.10, -.12, -.40), pE=(-.42, .10, -.62), jD=(.16, .0, -.40), pD=(-.10, .16, -.70), bE=(-.55, .14, -.66), bD=(-.22, .20, -.80), bola=(.30, -.03, 1.13)),
    # Shark: sola do pé por cima da bola, corpo caindo para trás
    'shark': dict(cab=(-.60, 0, .52), pesc=(-.42, 0, .38), peito=(-.28, 0, .24), bacia=(.0, 0, -.06), oE=(-.40, -.17, .26), oD=(-.32, .17, .34), cE=(-.66, -.28, .10), mE=(-.82, -.30, -.12), cD=(-.40, .34, .58), mD=(-.22, .38, .78),
                  qE=(.02, -.09, -.10), qD=(.03, .09, -.04), jE=(.22, -.14, -.50), pE=(-.08, -.10, -.82), jD=(.38, .06, .32), pD=(.66, .04, .74), bE=(.04, -.12, -.92), bD=(.84, .03, .70), bola=(.80, .03, .54)),
    # domínio no peito: tronco para trás, braços abertos
    'peito': dict(cab=(-.24, 0, .78), pesc=(-.16, 0, .60), peito=(-.08, 0, .44), bacia=(.04, 0, .02), oE=(-.28, -.14, .48), oD=(.06, .14, .54), cE=(-.54, -.22, .40), mE=(-.74, -.28, .60), cD=(.34, .20, .50), mD=(.54, .16, .74),
                  qE=(-.05, -.06, -.02), qD=(.12, .06, -.02), jE=(-.06, -.12, -.46), pE=(-.24, .0, -.84), jD=(.36, .04, -.38), pD=(.26, .10, -.82), bE=(-.12, -.05, -.92), bD=(.42, .06, -.90), bola=(.12, -.06, .74)),
    # chapa: parte de dentro do pé levantada para passar
    'chapa': dict(cab=(-.20, 0, .80), pesc=(-.14, 0, .60), peito=(-.10, 0, .42), bacia=(-.04, 0, .0), oE=(-.31, -.08, .52), oD=(.06, .08, .52), cE=(-.56, -.10, .38), mE=(-.72, -.16, .62), cD=(.28, .10, .34), mD=(.50, .06, .46),
                  qE=(-.13, -.04, -.04), qD=(.06, .04, -.04), jE=(-.16, -.10, -.46), pE=(-.16, .02, -.90), jD=(.42, -.02, -.18), pD=(.64, -.06, -.52), bE=(-.04, -.10, -.94), bD=(.80, -.10, -.42), bola=(.86, -.10, -.18)),
}
def jogador(pose, c, k, mat, espelha=False):
    J = {n: Vector(v) for n, v in POSES[pose].items()}
    if espelha: J = {n: Vector((-v.x, v.y, v.z)) for n, v in J.items()}
    B = []  # (centro, raio)
    def osso(a, b, r0, r1, meio=None, n=12):
        for i in range(n + 1):
            t = i / n; r = r0 + (r1 - r0) * t
            if meio: r += meio * math.sin(math.pi * min(1, t * 1.35)) ** 2 if t < .74 else 0
            B.append((J[a].lerp(J[b], t) if isinstance(a, str) else a.lerp(b, t), r))
    esp = lambda a, b, t: J[a].lerp(J[b], t)
    # tronco: ombros largos afinando na cintura
    for i in range(9):
        t = i / 8; m = J['peito'].lerp(J['bacia'], t); lado = (J['oD'] - J['oE']).normalized().lerp((J['qD'] - J['qE']).normalized(), t).normalized()
        w = .115 - .045 * math.sin(math.pi * min(1, t * 1.15)) * 1.0
        for s in (-1, -.5, 0, .5, 1): B.append((m + lado * w * s, .098 - .016 * math.sin(math.pi * t)))
    osso('oE', 'oD', .072, .072); osso('peito', 'pesc', .11, .058); osso('pesc', 'cab', .052, .056)
    d = (J['cab'] - J['pesc']).normalized()
    for i in range(5): B.append((J['cab'] + d * (.015 + .03 * i), .092 - .004 * abs(i - 2)))
    for L in 'ED':
        osso('o' + L, 'c' + L, .062, .043, .012); osso('c' + L, 'm' + L, .045, .028, .010)
        f = (J['m' + L] - J['c' + L]).normalized()
        for i in range(4): B.append((J['m' + L] + f * .028 * i, .034 - .003 * i))
        osso('q' + L, 'j' + L, .098, .060, .010); osso('j' + L, 'p' + L, .060, .036, .022); osso('p' + L, 'b' + L, .042, .032, n=6)
        # bermuda até quase o joelho, com a barra marcada
        a, b = J['q' + L], J['j' + L]
        for i in range(12): B.append((a.lerp(b, .62 * i / 11), .112 - .010 * i / 11 + (.007 if i > 9 else 0)))
    B = [(p, q * 1.12) for p, q in B]
    pts, fs = [], []
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)
    sv, sf = [v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces]; bm.free()
    for p, r in B:
        o = len(pts); pts += [Vector(c) + (p + v * r) * k for v in sv]; fs += [[o + i for i in f] for f in sf]
    o = objeto('jogador', pts, fs, mat)
    r = o.modifiers.new('r', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = .016 * k if not RAPIDO else .026 * k; r.use_smooth_shade = True
    s = o.modifiers.new('s', 'SMOOTH'); s.factor = .5; s.iterations = 4
    pb = Vector(c) + J['bola'] * k
    esfera(pb, .135 * k, mat)
    for rot in ((0, 0, 0), (math.pi / 2, 0, .5), (0, math.pi / 2, .4)):
        bpy.ops.mesh.primitive_torus_add(major_radius=.135 * k, minor_radius=.007 * k, major_segments=48, location=pb, rotation=rot); bpy.context.object.data.materials.append(mat); bpy.ops.object.shade_smooth()

# ------------------------------------------------------------------ enfeites dos lados
def folha(a, b, larg, mat, dobra=.25):
    """folha de coqueiro: nervura curva com folíolos dos dois lados"""
    a, b = Vector(a), Vector(b); L = (b - a).length
    P = lambda t: a.lerp(b, t) + Vector((0, 0, math.sin(math.pi * min(1, t * 1.05)) * L * dobra))
    vs, fs = [], []; n = 13
    for i in range(1, n):
        t = i / n; p, tg = P(t), (P(min(1, t + .02)) - P(t - .02)).normalized()
        lat = tg.cross(Vector((0, 0, 1))); lat = lat.normalized() if lat.length > 1e-3 else Vector((0, 1, 0)); cima = lat.cross(tg)
        w = larg * math.sin(math.pi * (.16 + .8 * t)) ** .7
        for s in (-1, 1):
            o = len(vs); ponta = p + lat * s * w + tg * w * .75 - cima * w * .45
            for q in (p - tg * L * .032, p + tg * L * .045, ponta): vs += [q + cima * .012, q - cima * .012]
            fs += [(o, o + 2, o + 4), (o + 1, o + 5, o + 3), (o, o + 4, o + 5, o + 1), (o + 2, o + 3, o + 5, o + 4), (o, o + 1, o + 3, o + 2)]
    objeto('foliolos', vs, fs, mat, liso=False)
    tubo([P(i / 10) for i in range(11)], lambda t: .022 * (1 - .7 * t), mat, 8)

def palmeira(x, z, h, mat, s):
    pts = [Vector((x + s * .30 * (t ** 1.7) * h / 1.6, -.15, z + h * t)) for t in (i / 12 for i in range(13))]
    tubo(pts, lambda t: .075 - .03 * t + .008 * (1 if int(t * 48) % 4 == 0 else 0), mat)
    for i in range(1, 9): esfera(pts[0].lerp(pts[-1], 0) if False else pts[i], .073 - .0025 * i, mat, (1, 1, .35))
    top = pts[-1]
    for i in range(9):
        a = 2 * math.pi * i / 9 + .3; r = .78
        folha(top, top + Vector((math.cos(a) * r, math.sin(a) * r * .7, -.12 + .34 * math.sin(i * 2.4))), .17, mat)
    for i in range(3): esfera(top + Vector((.07 * math.cos(i * 2.1), -.06, -.07 + .03 * math.sin(i * 2.1))), .055, mat)

def estrela5(cx, cz, r, y, prof, mat):
    placa([(cx + (r if i % 2 == 0 else r * .42) * math.sin(math.pi * i / 5), cz + (r if i % 2 == 0 else r * .42) * math.cos(math.pi * i / 5)) for i in range(10)], y, prof, mat, bevel=.03)

def louro(cx, cz, h, s, y, mat, n=8, esc=1.0):
    """ramo de louro subindo em arco; s = lado"""
    P = lambda t: Vector((cx + s * h * .52 * math.sin(t * 2.2), y, cz + h * (t * 1.0)))
    tubo([P(i / 14) for i in range(15)], lambda t: .022 * esc * (1 - .5 * t), mat, 8)
    for i in range(n):
        t = .06 + .92 * i / (n - 1); p = P(t); tg = (P(min(1, t + .02)) - P(t - .02)).normalized()
        for l in ((-1, 1) if i < n - 1 else (0,)):
            d = (Quaternion((0, 1, 0), l * .72) @ tg); c = p + d * .125 * h * .9
            o = esfera(c, .1 * h, mat, (.36, .22, 1.15)); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d)

def lado(t, m, zb, esm):
    k = t['lado']; z = zb + .25
    for s in (-1, 1):
        x = s * 1.62
        if k == 'palmeira': palmeira(s * 1.12, z, 1.65, m, s)
        elif k == 'estrela':
            for i, (dx, dz, r) in enumerate(((0, 1.72, .34), (.34, 1.12, .23), (.52, .66, .16))):
                xx = s * (1.38 + dx); tubo([(s * (1.0 + dx * .5), -.05, z), (s * (1.25 + dx), -.05, z + dz * .5), (xx, -.05, z + dz)], .028, m, 8); estrela5(xx, z + dz, r, -.16, .13, m)
        elif k == 'louro': louro(s * 1.12, z, 1.95, s, -.2, m, n=9)
        elif k == 'onda':
            for i, e in enumerate((1.0, .72, .5)):
                cx, cz = s * (1.18 + .36 * i), z + .02
                P = lambda u, cx=cx, cz=cz, e=e, s=s: (cx + s * e * (.10 + .52 * math.cos(-1.2 + 4.6 * u) * (1 - .62 * u)), -.12 - .10 * i, cz + e * (.62 + .66 * math.sin(-1.2 + 4.6 * u) * (1 - .62 * u) + .25 * u))
                varre(P, lambda u, e=e: .30 * e * (1 - .75 * u) + .04, lambda u, e=e: .13 * e * (1 - .55 * u) + .02, lambda u: (0, 0.01, 1) if False else (math.cos(-1.2 + 4.6 * u) * s, 0, math.sin(-1.2 + 4.6 * u)), m, n=60)
        elif k == 'bandeira':
            for i, e in enumerate((1.0, .78)):
                xb = s * (1.18 + .52 * i); H = 2.0 * e; tubo([(xb, -.1, z - .1), (xb + s * .10, -.1, z + H)], .028, m, 8); esfera((xb + s * .10, -.1, z + H + .03), .055, m)
                vs, fs = [], []; A, C = 14, 6; w = .62 * e; hh = .44 * e
                for a in range(A + 1):
                    for c in range(C + 1): vs.append((xb + s * (.10 + w * a / A), -.1 + .07 * math.sin(a / A * 7), z + H - .04 - hh * c / C + .035 * math.sin(a / A * 7 + 1)))
                for a in range(A):
                    for c in range(C): q = a * (C + 1) + c; fs.append((q, q + 1, q + C + 2, q + C + 1))
                o = objeto('pano', vs, fs, esm if i == 0 else m); sd = o.modifiers.new('e', 'SOLIDIFY'); sd.thickness = .025
        elif k == 'tv':
            cx, cz = s * 1.62, z + 1.0; tubo([(s * 1.05, -.1, z), (cx, -.1, cz - .3)], .05, m, 10)
            caixa((cx, -.1, cz), (.92, .42, .70), m, .07); caixa((cx - .10, -.315, cz + .01), (.58, .05, .50), esmalte((.02, .035, .05), .08), .05)
            for q in (-.13, .02): esfera((cx + .32, -.32, cz + .1 + q), .05, metal(PRATA))
            for q in (-1, 1): tubo([(cx, -.1, cz + .33), (cx + q * .30, -.1, cz + .82)], .018, m, 6); esfera((cx + q * .30, -.1, cz + .83), .035, m)
        elif k == 'filme':
            cx, cz = s * 1.52, z + 1.15; tubo([(s * 1.05, -.1, z), (cx, -.1, cz - .4)], .045, m, 10)
            bpy.ops.mesh.primitive_torus_add(major_radius=.42, minor_radius=.055, major_segments=64, location=(cx, -.1, cz), rotation=(math.pi / 2, 0, 0)); bpy.context.object.data.materials.append(m); bpy.ops.object.shade_smooth()
            esfera((cx, -.1, cz), .12, m, (1, .6, 1))
            for i in range(5):
                a = 2 * math.pi * i / 5 + .3; tubo([(cx, -.1, cz), (cx + .42 * math.cos(a), -.1, cz + .42 * math.sin(a))], .035, m, 8)
            varre(lambda u: (cx + s * (.40 - .15 * u + .12 * math.sin(u * 6)), -.1, cz - .1 - 1.05 * u), lambda u: .17, lambda u: .025, lambda u: (0, -1, .2 * math.cos(u * 6)), esm, n=40)
        elif k == 'jangada':
            cx, cz = s * 1.60, z + .55; varre(lambda u: (cx - .55 + 1.1 * u, -.12, cz + .16 * (2 * u - 1) ** 2), lambda u: .30, lambda u: .09, lambda u: (0, 0, 1), m, n=30)
            tubo([(cx, -.12, cz), (cx + s * .05, -.12, cz + 1.45)], .03, m, 8); tubo([(cx, -.12, cz - .02), (s * 1.0, -.1, z - .1)], .05, m, 8)
            placa([(cx + s * .06, cz + 1.42), (cx + s * .02, cz + .16), (cx - s * .50, cz + .22), (cx - s * .30, cz + .75)], -.16, .05, esm, .02)
        elif k == 'rede':
            x0, x1 = s * 1.05, s * 2.0; zt, zb2 = z + 1.45, z + .72
            tubo([(x1, -.1, z - .15), (x1, -.1, z + 1.72)], .05, m, 10); esfera((x1, -.1, z + 1.75), .075, m)
            for zz in (zt, zb2): tubo([(x0, -.1, zz), (x1, -.1, zz)], .035, m, 8)
            for i in range(1, 8): tubo([(x0 + (x1 - x0) * i / 8, -.1, zb2), (x0 + (x1 - x0) * i / 8, -.1, zt)], .010, m, 6)
            for i in range(1, 6): tubo([(x0, -.1, zb2 + (zt - zb2) * i / 6), (x1, -.1, zb2 + (zt - zb2) * i / 6)], .010, m, 6)
        elif k == 'barbatana':
            for i, e in enumerate((1.0, .66)):
                x0 = s * (1.10 + .62 * i); Q = []
                for j in range(17): u = j / 16; Q.append((x0 + s * e * (.10 + .60 * u - .10 * math.sin(math.pi * u)), z - .05 + e * 1.62 * (u ** .72)))
                for j in range(1, 17): u = 1 - j / 16; Q.append((x0 + s * e * (.70 + .10 * (1 - u) - .22 * math.sin(math.pi * u) + .0), z - .05 + e * 1.62 * u ** 1.15))
                placa(Q, -.14 - .12 * i, .12, m, .04)
        elif k == 'tocha':
            cx = s * 1.48; varre(lambda u: (s * 1.10 + (cx - s * 1.10) * u, -.1, z + 1.10 * u), lambda u: .13 + .22 * u ** 2, lambda u: .13 + .22 * u ** 2, lambda u: (0, -1, 0), m, quina=2)
            for i, (dx, e) in enumerate(((0, 1), (-.10, .72), (.11, .66))):
                varre(lambda u, dx=dx, e=e: (cx + s * .04 + dx + .07 * math.sin(u * 5 + i), -.1 - .03 * i, z + 1.08 + .72 * e * u), lambda u, e=e: .30 * e * math.sin(math.pi * (.22 + .78 * u)) ** .8 + .004, lambda u, e=e: .20 * e * math.sin(math.pi * (.22 + .78 * u)) + .004, lambda u: (0, -1, 0), esmalte((.85, .22, .01), .15) if i == 0 else m, n=30, quina=2)
        elif k == 'sol':
            cx, cz = s * 1.66, z + 1.12; tubo([(s * 1.02, -.1, z), (s * 1.40, -.1, z + .42), (cx, -.1, cz - .3)], .045, m, 10)
            placa([(cx + r * math.sin(math.pi * i / 12), cz + r * math.cos(math.pi * i / 12)) for i in range(24) for r in ((.62 if i % 4 == 0 else .50) if i % 2 == 0 else .33,)], -.14, .09, m, .015)
            d = torno([(.29, 0), (.29, .05), (.24, .10), (.02, .13)], esm); d.rotation_euler = (math.pi / 2, 0, 0); d.location = (cx, -.13, cz)
        elif k == 'refletor':
            cx, H = s * 1.62, 2.15; tubo([(cx, -.1, z - .15), (cx, -.1, z + H)], lambda u: .065 - .02 * u, m, 10)
            for q in range(6): zz = z + .1 + H * .13 * q; tubo([(cx, -.1, zz), (cx + s * (-.16 if q % 2 else .16), -.1, zz + .12)], .016, m, 6)
            inc = Matrix.Rotation(-.22, 4, 'X').to_3x3(); c0 = Vector((cx, -.14, z + H + .12)); caixa(c0, (.98, .12, .62), m, .03, rot=inc)
            for i in range(3):
                for j in range(2):
                    f = c0 + inc @ Vector(((i - 1) * .30, -.07, (j - .5) * .28)); esfera(f, .125, m, (1, .35, 1)); esfera(f + Vector((0, -.03, 0)), .10, aceso((1, .93, .74), 2.2), (1, .4, 1))
            estrela5(s * 1.18, z + .95, .17, -.16, .08, m); tubo([(s * 1.0, -.1, z), (s * 1.18, -.1, z + .85)], .02, m, 8)
        elif k == 'predios':
            for i, (dx, larg, H) in enumerate(((0, .36, 1.05), (.36, .32, 1.62), (.70, .30, 1.22), (1.0, .26, .78))):
                cx, yy = s * (1.16 + dx), -.12 + .05 * (i % 2); caixa((cx, yy, z - .1 + H / 2), (larg, .30, H), m if i % 2 else esm, .015); caixa((cx, yy, z - .1 + H), (larg + .05, .35, .05), m, .01)
                for a in range(int(H / .17) - 1):
                    for b in (-1, 0, 1): caixa((cx + b * larg * .29, yy - .155, z + .06 + a * .17), (larg * .17, .02, .085), aceso((1, .72, .30), .55), .004)
            tubo([(s * 1.52, -.07, z + 1.5), (s * 1.52, -.07, z + 1.98)], lambda u: .022 * (1 - .6 * u), m, 8)
        elif k == 'casas':
            cores = [(.55, .06, .02), (.75, .40, .02), (.02, .22, .30), (.05, .30, .10), (.35, .04, .20)]; j = 0
            for a, (n, zz) in enumerate(((3, 0), (2, .46), (1, .92))):
                for i in range(n):
                    cx = s * (1.16 + .42 * i + .10 * a); caixa((cx, -.12 + .1 * a, z + zz + .16), (.38, .34, .42), m if (i + a) % 2 else esmalte(cores[(j) % 5]), .02); caixa((cx, -.12 + .1 * a, z + zz + .40), (.44, .40, .05), m, .01); caixa((cx, -.30 + .1 * a, z + zz + .15), (.13, .03, .15), esmalte((.9, .6, .15)), .008); j += 1

# ------------------------------------------------------------------ hastes
def hastes(t, zb, zc, R, m):
    """seguram a bola: vão de zb (cone da base) até a barriga da bola em zc"""
    h, n, H = t['haste'], t['n'], zc - zb
    if h in ('fita', 'espiral'):
        for i in range(n):
            a0 = 2 * math.pi * (i + .5) / n + .4
            sg = 1
            if h == 'fita':  # pares espelhados dos lados; as que sobram ficam atrás
                sd = 1 if i % 2 == 0 else -1; par = i // 2
                ang = [-.42, .62, 1.25][par]
                a0, sg = (ang, 1) if sd > 0 else (math.pi - ang, -1)
                if n % 2 and i == n - 1: a0, sg = math.pi / 2, 1
            def P(u, a0=a0, sg=sg):
                a = a0 + sg * t['giro'] * (u - .5) * (1 if h == 'espiral' else .55)
                r = .42 + (R * 1.0 - .42) * (u ** 1.45) + .42 * math.sin(math.pi * u) ** 2 * (1 if h == 'fita' else .7)
                return (r * math.cos(a), r * math.sin(a), zb + (H + R * .14) * u)
            D = lambda u, P=P: (P(u)[0], P(u)[1], .0)
            varre(P, lambda u: (.60 if h == 'fita' else .46) - .20 * u + (.10 * math.sin(math.pi * u) if h == 'fita' else 0) - (.26 * max(0, u - .82) / .18), lambda u: .13 - .045 * u, D, m, n=90, quina=3.4)
        # uma fita que se solta na frente, como na arte
        if h == 'fita':
            P = lambda u: (.40 + 1.0 * u + .18 * math.sin(u * 3.0), -.62 - .30 * math.sin(math.pi * u), zb + H * (.98 - .66 * u + .10 * math.sin(u * 4)))
            varre(lambda u: (R * .60 - .10 * math.sin(math.pi * u) + .62 * u ** 2, -R * .55 - .25 * math.sin(math.pi * u), zc - R * .72 - H * .52 * u), lambda u: .30 * (1 - .15 * u), lambda u: .05, lambda u: (.35 - .7 * u, -1, .2), m, n=60, quina=4)
    elif h == 'lira':
        for s in (-1, 1):
            for y in (-.42, .42):
                P = lambda u, s=s, y=y: (s * (.34 + 1.05 * math.sin(math.pi * min(1, u * .86)) ** 1.1 * (1 - .10 * u) + .18 * u), y * (1 - .1 * u), zb + (H + .1) * u)
                varre(P, lambda u: .34 - .10 * u, lambda u: .15 - .04 * u, lambda u, P=P: (P(u)[0], 0, 0), m, n=80)
        torno([(R * .62, 0), (R * .74, .05), (R * .80, .14), (R * .74, .16)], m, zc - R * .80)
    elif h == 'coluna':
        for i in range(n):
            a = 2 * math.pi * (i + .5) / n; c = Vector((1.12 * math.copysign(1, math.cos(a)), .62 * math.copysign(1, math.sin(a)), 0)); vs, fs = [], []; S = 48; K = 14
            for j in range(K + 1):
                u = j / K; rr = (.185 - .035 * u + .012 * math.sin(math.pi * u))
                for q in range(S): b = 2 * math.pi * q / S; rq = rr * (1 - .075 * abs(math.sin(b * 6)) ** .6 * 0 - .07 * (.5 + .5 * math.cos(b * 12))); vs.append(c + Vector((rq * math.cos(b), rq * math.sin(b), zb + .1 + (H - R * .62) * u)))
            for j in range(K):
                for q in range(S): x, y = j * S + q, j * S + (q + 1) % S; fs.append((x, y, y + S, x + S))
            objeto('coluna', vs, fs, m)
            for zz in (zb + .06, zb + .1 + H - R * .62 + .03): caixa(c + Vector((0, 0, zz)), (.46, .46, .10), m, .02); torno([(.20, 0), (.235, .03), (.20, .07)], m, zz + (.05 if zz < zb + .5 else -.12)).location = c
        torno([(1.40, 0), (1.48, .04), (1.48, .14), (1.30, .18), (.92, .20)], m, zb + H - R * .62 + .17)
        torno([(R * .50, 0), (R * .66, .10), (R * .74, .22), (R * .66, .24)], m, zb + H - R * .62 + .34 - .06)
    elif h == 'alvorada':
        # colunas do Palácio da Alvorada: losango curvo que toca o chão e o teto em ponta
        for a in (math.radians(v) for v in (-14, 32, 68, 112, 148, 194)):
            c = Vector((math.cos(a), math.sin(a), 0)); tg = Vector((-math.sin(a), math.cos(a), 0))
            varre(lambda u, c=c: tuple(c * (.80 + .42 * u ** 1.5 + .28 * math.sin(math.pi * u)) + Vector((0, 0, zb + (H + .05) * u))), lambda u: .05 + .46 * (math.sin(math.pi * min(1, u / .84)) ** 1.6 if u < .42 else math.sin(math.pi * (.5 + .5 * (u - .42) / .58)) ** 1.6), lambda u: .07 + .05 * math.sin(math.pi * u), lambda u, c=c: tuple(c), m, n=80, quina=4)
        torno([(R * .62, 0), (R * .80, .06), (R * .86, .15), (R * .78, .17)], m, zc - R * .72)
    elif h == 'copa':
        pf = [(.20, 0), (.17, .20), (.15, .45), (.24, .55), (.17, .66), (.22, .82), (.62, 1.02), (1.05, 1.42), (1.28, 1.95), (1.34, 2.5), (1.46, 2.58), (1.46, 2.68), (1.36, 2.70), (1.2, 2.55)]
        torno([(r, z * H / 2.95) for r, z in suave(pf)], m, zb)
        for s in (-1, 1):
            A = lambda u: math.radians(-128 + 250 * u)
            P = lambda u, s=s: (s * (1.36 + .52 * math.cos(A(u))), 0, zb + H * .62 + .56 * math.sin(A(u)))
            varre(P, lambda u: .19 - .05 * math.sin(math.pi * u), lambda u: .13, lambda u, s=s: (s * math.cos(A(u)), 0, math.sin(A(u))), m, n=60, quina=2.4)
            esfera((s * 1.90, 0, zb + H * .62), .10, m)

def suave(p, k=3):
    for _ in range(k):
        q = [p[0]]
        for a, b in zip(p, p[1:]): q += [(a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25), (a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75)]
        p = q + [p[-1]]
    return p

# ------------------------------------------------------------------ base, medalhão e placa
def base(t, ano):
    w, pd = madeira(t['madeira']) if t['base'] != 'grega' else marmore(BRANCO), marmore(t['pedra']); lat = metal(OURO2, .26, .5)
    esc = metal((.12, .07, .03), .5, 0)
    k = t['base']
    if k == 'redonda': lados, fase, larg = None, 0, 2.02
    elif k in ('quadrada', 'grega'): lados, fase, larg = 4, math.pi / 4, 1.86
    else: lados, fase, larg = 8, math.pi / 8, 1.92
    pf = [(larg + .16, 0), (larg + .20, .06), (larg + .20, .20), (larg + .06, .32), (larg, .38), (larg, 1.10), (larg + .05, 1.14), (larg + .05, 1.22), (larg - .06, 1.26)]
    if k == 'grega': pf = [(larg + .42, 0), (larg + .42, .16), (larg + .22, .16), (larg + .22, .32), (larg, .32), (larg, 1.16), (larg + .10, 1.18), (larg + .10, 1.28)]
    torno(pf, w, 0, lados=lados, fase=fase, bevel=.03)
    torno([(larg - .16, 0), (larg - .16, .16), (larg - .22, .20)], pd, 1.26, lados=lados, fase=fase, bevel=.03)
    y = -larg - (.02 if k != 'redonda' else .06)
    # largura da face da frente: o octógono é mais estreito
    lf = {None: 1.9, 4: 2.7, 8: 1.50}[lados]
    caixa((0, y, .74), (lf, .07, .60), lat, .025)
    tx = metal((.10, .055, .02), .45, 0)
    texto('CAMPEÃO', (0, y - .035, .885), lf * .56, .15, tx, .012)
    texto(t['placa'], (0, y - .035, .715), lf * .90, .095, tx, .012)
    if 'rodape' in t: texto(t['rodape'], (0, y - .035, .56), lf * .90, .13, tx, .012)
    else: texto(str(ano), (0, y - .035, .56), lf * .5, .14, tx, .012, sep=1.25)
    for sx in (-1, 1):
        for sz in (-1, 1): esfera((sx * (lf / 2 - .07), y - .038, .74 + sz * .23), .025, lat, (1, .5, 1)); 
    if lados == 8:
        for s in (-1, 1):
            a = s * math.pi / 4; R = Matrix.Rotation(a, 4, 'Z').to_3x3(); c = R @ Vector((0, y, .74)); caixa(c, (1.16, .06, .56), lat, .02, rot=R)
            for sx in (-1, 1):
                for sz in (-1, 1): esfera(c + R @ Vector((sx * .5, -.035, sz * .21)), .022, esc)
    return 1.46

def medalhao(t, z, m, y):
    """disco esmaltado com CAMPEÃO, louros e a faixa do torneio"""
    R = .98; e = esmalte_fosco(t['esmalte'])
    d = torno([(R * .9, 0), (R + .02, .02), (R + .06, .08), (R + .06, .17), (R - .01, .22), (R - .05, .20), (R - .06, .15), (.02, .15)], m); d.rotation_euler = (math.pi / 2, 0, 0); d.location = (0, y + .2, z)
    f = torno([(R - .055, 0), (R - .055, .012)], e, bevel=.001); f.rotation_euler = (math.pi / 2, 0, 0); f.location = (0, y + .055, z)
    for s in (-1, 1): louro(s * .30, z + .30, .50, s, y + .01, m, n=6, esc=.7); louro(s * .52, z - .66, .42, s, y + .01, m, n=5, esc=.6)
    texto('CAMPEÃO', (0, y + .04, z + .12), 1.66, .34, m, .035)
    # faixa que passa na frente com as pontas dobradas
    varre(lambda u: (-1.02 + 2.04 * u, y - .12 - .07 * math.sin(math.pi * u), z - .43 - .05 * math.cos((u - .5) * math.pi) + .05), lambda u: .36, lambda u: .035, lambda u: (.22 * (u - .5), -1, 0), m, n=50, quina=6)
    for s in (-1, 1): placa([(s * .86, z - .40), (s * 1.24, z - .48), (s * 1.12, z - .64), (s * 1.26, z - .80), (s * .84, z - .74)], y - .02, .035, m, .008)
    texto(t['faixa'], (0, y - .205, z - .43), 1.50, .165, metal((.10, .055, .02), .45, 0), .012).rotation_euler = (math.pi / 2, 0, 0)

def monta(ano, t):
    m = metal(t['metal']); z = base(t, ano)
    # cone dourado
    cone = [(1.52, 0), (1.56, .05), (1.54, .14), (1.44, .19), (1.36, .22), (1.16, .42), (.92, .82), (.72, 1.25), (.58, 1.55), (.40, 1.62)]
    torno(suave(cone, 2), m, z)
    zb, R = z + 1.25, 1.42 * (.92 + .08 * t['alt'])
    H = 4.1 * t['alt']; zc = zb + H + R * .28
    hastes(t, zb, zc, R, m)
    if t['haste'] == 'copa': zc = zb + 2.7 * H / 2.95 + R * .66
    bola((0, 0, zc), R, t)
    # vão entre o medalhão e a bola: a figura fica inteira ali, um pouco à frente das hastes
    z0, z1 = z + 2.10, zc - R * .93; meio = (z0 + z1) / 2; e = (z1 - z0) / 2.05
    y = -1.0 if t['haste'] == 'espiral' else -.72
    if t['figura'] == 'dupla':
        jogador('chapa', (.52, y - .2, meio - .10), .84 * e, m, espelha=True); jogador('cabeca', (-.50, y + .1, meio - .10), .84 * e, m)
    elif t['figura'] != 'nada':
        POS = {'cabeca': (.0, -.18, .92), 'peito': (.08, -.06, .98), 'chapa': (-.06, -.02, 1.0), 'shark': (.0, .10, 1.10), 'bicicleta': (.02, -.16, 1.12)}[t['figura']]
        jogador(t['figura'], (POS[0], y, meio + POS[1] * e), POS[2] * e, m)
    if t['figura'] != 'nada': tubo([(0, -.2, zb), (0, y + .25, z0 + .1), (0, y + .06, meio)], .05, m, 10)  # segura o jogador
    lado(t, m, z + .1, esmalte(t['esmalte']))
    medalhao(t, z + 1.10, m, -1.60)
    return zc + R

# ------------------------------------------------------------------ cena
def cena(topo):
    sc = bpy.context.scene
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; n, l = w.node_tree.nodes, w.node_tree.links
    # praia refletida no metal: céu azul em cima, clarão no horizonte, areia embaixo
    c = n.new('ShaderNodeTexCoord'); s = n.new('ShaderNodeSeparateXYZ'); r = n.new('ShaderNodeValToRGB'); mr = n.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = -1; l.new(c.outputs['Generated'], s.inputs[0]); l.new(s.outputs['Z'], mr.inputs[0]); l.new(mr.outputs[0], r.inputs[0])
    e = r.color_ramp.elements; e[0].position = 0; e[0].color = (.16, .095, .045, 1); e[1].position = 1; e[1].color = (.10, .26, .62, 1)
    for p, q in ((.40, (.55, .36, .19)), (.485, (.42, .30, .20)), (.505, (.95, .95, .92)), (.60, (.62, .78, .95)), (.75, (.25, .48, .85))): x = e.new(p); x.color = (*q, 1)
    l.new(r.outputs[0], n['Background'].inputs[0]); n['Background'].inputs[1].default_value = .85
    def luz(p, alvo, tam, forca, cor):
        d = bpy.data.lights.new('l', 'AREA'); d.size = tam; d.energy = forca; d.color = cor; o = bpy.data.objects.new('l', d); sc.collection.objects.link(o)
        o.location = p; o.rotation_euler = (Vector(alvo) - Vector(p)).to_track_quat('-Z', 'Y').to_euler()
    luz((-7, -7, 11), (0, 0, 4), 3.5, 1500, (1, .93, .80)); luz((8, -5, 6), (0, 0, 4), 4, 520, (.85, .92, 1)); luz((3, 8, 10), (0, 0, 5), 4, 1100, (1, .86, .62)); luz((0, -10, 2.5), (0, 0, 3), 5, 260, (1, .95, .88))
    cam = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', cam); sc.collection.objects.link(o); sc.camera = o
    ALT = 9.9  # enquadramento fixo: os troféus mais novos ficam mesmo maiores
    cam.lens = 85; cam.sensor_fit = 'VERTICAL'; cam.sensor_height = 36
    o.location = (0, -ALT * 1.06 * 85 / 36, 5.6); o.rotation_euler = (Vector((0, 0, ALT / 2 - .32)) - o.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 12 if RAPIDO else 72; sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 6; sc.cycles.caustics_reflective = sc.cycles.caustics_refractive = False
    sc.render.film_transparent = True; sc.render.resolution_x, sc.render.resolution_y = (340, 500) if RAPIDO else (660, 970)
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = .25

for ano, t in TROFEUS.items():
    if SO and str(ano) not in SO: continue
    bpy.ops.wm.read_factory_settings(use_empty=True); _mat.clear(); FONTE = None
    random.seed(ano); cena(monta(ano, t))
    bpy.context.scene.render.filepath = os.path.join(OUT, f'{ano}.png'); bpy.ops.render.render(write_still=True)
    print('OK trofeu', ano, flush=True)
