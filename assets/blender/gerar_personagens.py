"""
Gera os personagens do Futevôlei 3D (Bruninho, Mestre Zeca, Cauã, Tainá, Pedrão)
e a bola, com armature compatível com o rig do jogo (src/game/rig.ts).

Uso (headless):
  flatpak run org.blender.Blender -b --python assets/blender/gerar_personagens.py -- <pasta_do_projeto> [--render]

Saídas:
  public/models/<id>.glb         personagens com esqueleto + pesos (skinning)
  public/models/bola.glb         bola
  assets/blender/personagens.blend
  assets/blender/renders/*.png   (com --render)

Convenções: Blender Z para cima, frente = -Y (vira +Z no glTF, como no jogo).
O lado +X é a esquerda do personagem (perna/braço "0" do rig).
"""
import bpy
import bmesh
import math
import os
import random
import sys
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.getcwd()
RENDER = '--render' in argv
OUT_MODELS = os.path.join(ROOT, 'public', 'models')
OUT_BLEND = os.path.join(ROOT, 'assets', 'blender')
OUT_RENDERS = os.path.join(OUT_BLEND, 'renders')
os.makedirs(OUT_MODELS, exist_ok=True)
os.makedirs(OUT_RENDERS, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------------------------------------------------------------------------
# Esqueleto: mesmas posições do rig do jogo (unidades locais, antes da escala 0.88)
# rig.ts: hips y=0.95; spine +0.10; chest +0.26; neck +0.46; head +0.20
#         perna em (±0.14, -0.05) do quadril; coxa 0.47; canela 0.40
#         ombro em (±0.42, +0.36) do tórax; braço 0.36
# ---------------------------------------------------------------------------
HIPS_Z, SPINE_Z, CHEST_Z, NECK_Z, HEAD_Z = 0.95, 1.05, 1.31, 1.77, 1.97
LEG_X, HIPJ_Z, KNEE_Z, ANKLE_Z = 0.14, 0.90, 0.43, 0.03
ARM_X, SHOULDER_Z, ELBOW_Z, WRIST_Z = 0.42, 1.67, 1.31, 0.97

BONES = [
    # nome, cabeça, cauda, pai
    ('root', (0, 0, 0), (0, 0, 0.3), None),
    ('hips', (0, 0, HIPS_Z), (0, 0, SPINE_Z), 'root'),
    ('spine', (0, 0, SPINE_Z), (0, 0, CHEST_Z), 'hips'),
    ('chest', (0, 0, CHEST_Z), (0, 0, NECK_Z), 'spine'),
    ('neck', (0, 0, NECK_Z), (0, 0, HEAD_Z), 'chest'),
    ('head', (0, 0, HEAD_Z), (0, 0, HEAD_Z + 0.3), 'neck'),
]
for i, s in ((0, 1), (1, -1)):
    x = s * LEG_X
    BONES += [
        (f'leg{i}', (x, 0, HIPJ_Z), (x, 0, KNEE_Z), 'hips'),
        (f'knee{i}', (x, 0, KNEE_Z), (x, 0, ANKLE_Z), f'leg{i}'),
        (f'foot{i}', (x, 0, ANKLE_Z), (x, -0.16, ANKLE_Z), f'knee{i}'),
    ]
    ax = s * ARM_X
    BONES += [
        (f'arm{i}', (ax, 0, SHOULDER_Z), (ax, 0, ELBOW_Z), 'chest'),
        (f'elbow{i}', (ax, 0, ELBOW_Z), (ax, 0, WRIST_Z - 0.06), f'arm{i}'),
    ]
BONE_SEG = {n: (Vector(h), Vector(t)) for n, h, t, _ in BONES if n != 'root'}

# ---------------------------------------------------------------------------
# Personagens (cores e proporções tiradas das artes de referência)
# ---------------------------------------------------------------------------
CHARS = [
    dict(id='bruninho', nome='Bruninho', skin='#b57a52', build='atletico',
         shirt='tank', shirt_color='#22b5d6', trim='#1d3f8f',
         shorts='#1c1c1f', shorts_len=0.50,
         hair='spiky', hair_color='#efe3b8', brow='#2a1a12', eye='#3b2314',
         watch=1, bracelet=1, bandage=1),
    dict(id='zeca', nome='Mestre Zeca', skin='#c28b63', build='medio',
         shirt='long', shirt_color='#eeeeea', trim='#c9c9c4',
         shorts='#c2b48e', shorts_len=0.52,
         hair='short_gray', hair_color='#7a7470', brow='#3a332f', eye='#3b2314',
         mustache='#2b2522', watch=0, bracelet=1, ankle_support=True, age=True),
    dict(id='caua', nome='Cauã', skin='#8a5636', build='atletico',
         shirt='tank', shirt_color='#f47a20', trim='#f5b021',
         shorts='#e9d6a8', shorts_print=('#3f8a3a', '#d98a2b'), shorts_len=0.55,
         hair='afro', hair_color='#3a2416', brow='#1e130c', eye='#2e1a0f',
         headband='#7fd321', goatee='#1e130c', necklace=True, watch=0, bracelet=1),
    dict(id='taina', nome='Tainá', skin='#bd8259', build='feminino',
         shirt='crop', shirt_color='#9ee03a', trim='#86c52c',
         shorts='#1b1b1e', shorts_len=0.66,
         hair='ponytail', hair_color='#1f1613', brow='#1f1613', eye='#3a2213',
         watch=0, wristband=1, lips='#b5605a'),
    dict(id='pedrao', nome='Pedrão', skin='#c98f67', build='forte',
         shirt='tank', shirt_color='#d63a32', trim='#f0ece4',
         shorts='#1f2d4f', shorts_len=0.50,
         hair='curly_short', hair_color='#16110e', brow='#16110e', eye='#2e1a0f',
         goatee='#16110e', watch=1, bracelet=0, big_nose=True),
]


def hexcol(h, a=1.0):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    # sRGB -> linear (o glTF exporta baseColorFactor linear)
    c = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return (*c, a)


_mats = {}


def mat(name, color, rough=0.6, metal=0.0, sheen=0.0):
    key = (name, color, rough, metal)
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new(name)
    if hasattr(m, 'use_nodes'):
        try:
            m.use_nodes = True
        except Exception:
            pass
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = hexcol(color)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    m.diffuse_color = hexcol(color)
    _mats[key] = m
    return m


def link(obj, coll):
    coll.objects.link(obj)
    return obj


def mesh_obj(name, bm, material, coll, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    me.materials.append(material)
    return link(bpy.data.objects.new(name, me), coll)


def sphere(name, r, loc, scale=(1, 1, 1), material=None, coll=None, seg=20, rot=None, cut=None):
    """UV sphere; cut=(ponto, normal) remove o lado negativo do plano."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(8, seg // 2), radius=r)
    M = Matrix.Diagonal((*scale, 1))
    if rot:
        M = Matrix.Rotation(rot[0], 4, 'X') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[2], 4, 'Z') @ M
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    if cut:
        p, n = cut
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=Vector(p),
                               plane_no=Vector(n), clear_inner=True)
    return mesh_obj(name, bm, material, coll)


def ico(name, r, loc, material, coll, sub=1, scale=(1, 1, 1)):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    bmesh.ops.transform(bm, matrix=Matrix.Diagonal((*scale, 1)), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return mesh_obj(name, bm, material, coll)


def tube(name, r, z0, z1, loc_xy, material, coll, seg=16, r1=None, axis_m=None):
    """cilindro vertical (de z0 a z1) — pulseiras, tornozeleiras, faixas"""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r1 if r1 else r, depth=z1 - z0)
    if axis_m:
        bmesh.ops.transform(bm, matrix=axis_m, verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector((loc_xy[0], loc_xy[1], (z0 + z1) / 2)), verts=bm.verts)
    return mesh_obj(name, bm, material, coll)


def box(name, size, loc, material, coll, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    M = Matrix.Rotation(rot[0], 4, 'X') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Diagonal((*size, 1))
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    o = mesh_obj(name, bm, material, coll, smooth=False)
    return o


def bevel_soft(obj, width=0.008):
    """arredonda caixas (sobrancelhas, mostrador do relógio)"""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=width, segments=2, affect='EDGES')
    bm.to_mesh(obj.data)
    bm.free()
    for p in obj.data.polygons:
        p.use_smooth = True


# ---------------------------------------------------------------------------
# Corpo: modificador Skin sobre um grafo de juntas + subdivisão
# ---------------------------------------------------------------------------
BUILDS = {
    # multiplicadores (tronco largura, tronco prof., membros, barriga, quadril, peito)
    'atletico': dict(tw=1.0, td=1.0, limb=1.0, belly=0.0, hip=1.0, chest=1.05, shoulder=1.0),
    'medio': dict(tw=1.02, td=1.05, limb=0.98, belly=0.015, hip=1.0, chest=1.0, shoulder=0.98),
    'feminino': dict(tw=0.84, td=0.9, limb=0.86, belly=0.0, hip=1.12, chest=0.88, shoulder=0.85, female=True),
    'forte': dict(tw=1.32, td=1.55, limb=1.32, belly=0.08, hip=1.25, chest=1.2, shoulder=1.15),
}


def build_body(c, coll):
    B = BUILDS[c['build']]
    tw, td, L = B['tw'], B['td'], B['limb']
    V, E, R, LBL = [], [], [], []

    def v(p, r, lbl):
        V.append(p); R.append(r); LBL.append(lbl)
        return len(V) - 1

    def e(a, b):
        E.append((a, b))

    belly = B['belly']
    pelvis = v((0, 0, 0.93), (0.165 * tw * B['hip'], 0.12 * td), 'torso')
    waist = v((0, -belly * 0.6, 1.08), (0.14 * tw * (1 + belly * 3) * (0.92 if B.get('female') else 1), 0.11 * td * (1 + belly * 4)), 'torso')
    belly_v = v((0, -belly, 1.22), (0.16 * tw * (1 + belly * 2.5), 0.12 * td * (1 + belly * 3)), 'torso')
    chest = v((0, -0.005, 1.40), (0.185 * tw * B['chest'], 0.125 * td * (1 + belly * 1.5)), 'torso')
    chest_up = v((0, 0.0, 1.56), (0.17 * tw * B['shoulder'], 0.11 * td), 'torso')
    neck_b = v((0, 0.005, 1.67), (0.07 * (1.25 if c['build'] == 'forte' else 1), 0.068 * (1.25 if c['build'] == 'forte' else 1)), 'neck')
    neck_t = v((0, 0.01, 1.80), (0.062, 0.06), 'neck')
    for a, b in ((pelvis, waist), (waist, belly_v), (belly_v, chest), (chest, chest_up), (chest_up, neck_b), (neck_b, neck_t)):
        e(a, b)

    for i, s in ((0, 1), (1, -1)):
        # braços
        sh = v((s * 0.34 * B['shoulder'], 0.005, 1.625), (0.085 * L, 0.08 * L), f'shoulder{i}')
        e(chest_up, sh)
        ua = v((s * ARM_X, 0.0, 1.49), (0.062 * L, 0.06 * L), f'arm{i}')
        el = v((s * ARM_X, 0.0, ELBOW_Z), (0.048 * L, 0.048 * L), f'arm{i}')
        fa = v((s * ARM_X, -0.005, 1.15), (0.05 * L, 0.045 * L), f'fore{i}')
        wr = v((s * ARM_X, -0.01, WRIST_Z + 0.02), (0.036 * L, 0.03 * L), f'fore{i}')
        hd = v((s * ARM_X, -0.015, 0.90), (0.045 * L, 0.028 * L), f'hand{i}')
        for a, b in ((sh, ua), (ua, el), (el, fa), (fa, wr), (wr, hd)):
            e(a, b)
        # pernas
        hp = v((s * 0.13 * B['hip'], 0.0, HIPJ_Z - 0.03), (0.1 * L * B['hip'], 0.1 * L), f'thigh{i}')
        e(pelvis, hp)
        th = v((s * LEG_X, -0.005, 0.68), (0.088 * L * (1.06 if B.get('female') else 1), 0.088 * L), f'thigh{i}')
        kn = v((s * LEG_X, -0.01, KNEE_Z + 0.02), (0.062 * L, 0.064 * L), f'shin{i}')
        ca = v((s * LEG_X, 0.012, 0.27), (0.062 * L, 0.06 * L), f'shin{i}')
        an = v((s * LEG_X, 0.01, 0.085), (0.04 * L, 0.042 * L), f'shin{i}')
        ft = v((s * LEG_X, -0.06, 0.045), (0.05 * L, 0.04), f'foot{i}')
        to = v((s * (LEG_X + 0.01), -0.19, 0.035), (0.045 * L, 0.03), f'foot{i}')
        for a, b in ((hp, th), (th, kn), (kn, ca), (ca, an), (an, ft), (ft, to)):
            e(a, b)

    me = bpy.data.meshes.new('esqueleto_skin')
    me.from_pydata(V, E, [])
    obj = link(bpy.data.objects.new(c['id'] + '_skin', me), coll)
    obj.modifiers.new('skin', 'SKIN')
    if not me.skin_vertices:
        me.skin_vertices.new()
    for i, r in enumerate(R):
        sv = me.skin_vertices[0].data[i]
        sv.radius = r
        sv.use_root = (i == pelvis)
    sub = obj.modifiers.new('sub', 'SUBSURF')
    sub.levels = 2
    sub.render_levels = 2
    dg = bpy.context.evaluated_depsgraph_get()
    me2 = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
    bpy.data.objects.remove(obj)
    body = link(bpy.data.objects.new(c['id'] + '_corpo', me2), coll)
    for p in me2.polygons:
        p.use_smooth = True
    return body, (V, LBL)


def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    return (p - (a + ab * t)).length


def nearest_label(p, graph):
    V, LBL = graph
    # rótulo da junta mais próxima (por segmento do grafo, aproximado por pontos)
    best, bl = 1e9, None
    for q, l in zip(V, LBL):
        d = (p - Vector(q)).length
        if d < best:
            best, bl = d, l
    return bl


def paint_body(body, c, graph):
    """Pinta roupa por região (regata/manga longa/top, bermuda) e pele."""
    me = body.data
    m_skin = mat(c['id'] + '_pele', c['skin'], 0.55)
    m_shirt = mat(c['id'] + '_camisa', c['shirt_color'], 0.75)
    m_trim = mat(c['id'] + '_debrum', c['trim'], 0.7)
    m_shorts = mat(c['id'] + '_bermuda', c['shorts'], 0.8)
    mats = [m_skin, m_shirt, m_trim, m_shorts]
    extra = []
    if c.get('shorts_print'):
        extra = [mat(c['id'] + '_estampa1', c['shorts_print'][0], 0.8), mat(c['id'] + '_estampa2', c['shorts_print'][1], 0.8)]
        mats += extra
    me.materials.clear()
    for m in mats:
        me.materials.append(m)
    SK, SH, TR, BE, P1, P2 = 0, 1, 2, 3, 4, 5
    shorts_top = 1.0
    long = c['shirt'] == 'long'
    crop = c['shirt'] == 'crop'
    rnd = random.Random(7)
    leaf_pts = [Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.2, 0.2), rnd.uniform(0.5, 1.0))) for _ in range(40)]
    for poly in me.polygons:
        p = poly.center
        lbl = nearest_label(p, graph)
        idx = SK
        front = p.y < 0
        if lbl == 'torso':
            if p.z <= shorts_top:
                idx = BE
            elif crop:
                idx = SH if p.z > 1.27 else SK
                if 1.27 < p.z < 1.30:
                    idx = TR
            else:
                idx = SH
            if idx in (SH, TR) and not long:
                # decote da regata / top
                top = 1.545 if front else 1.6
                if crop:
                    top = 1.52 if front else 1.58
                if p.z > top:
                    idx = SK
                elif p.z > top - 0.028:
                    idx = TR
            if long and p.z > (1.64 if front else 1.66):
                idx = SK if p.z > 1.665 else TR
        elif lbl and lbl.startswith('shoulder'):
            ax = abs(p.x)
            if long:
                idx = SH
            elif crop:
                idx = SH if ax < 0.19 else (TR if ax < 0.215 else SK)
            else:
                idx = SH if ax < 0.235 else (TR if ax < 0.262 else SK)
            if not long and p.z > 1.665:
                idx = SK
        elif lbl and lbl.startswith('arm'):
            idx = SH if long else SK
        elif lbl and lbl.startswith('fore'):
            idx = SH if (long and p.z > WRIST_Z + 0.03) else SK
            if long and WRIST_Z + 0.03 < p.z < WRIST_Z + 0.055:
                idx = TR
        elif lbl and lbl.startswith('thigh'):
            if p.z > c['shorts_len']:
                idx = BE
                if p.z < c['shorts_len'] + 0.02 and c['build'] != 'feminino':
                    idx = BE
            else:
                idx = SK
        elif lbl == 'neck':
            idx = SK
        if idx == BE and extra:
            # estampa de folhas (manchas) na bermuda do Cauã
            dmin = min((p - q).length for q in leaf_pts)
            if dmin < 0.05:
                k = min(range(len(leaf_pts)), key=lambda j: (p - leaf_pts[j]).length)
                idx = P1 if k % 3 else P2
        poly.material_index = idx


def weight_body(body):
    """Pesos de skinning pela distância aos segmentos dos ossos (suavizados nas juntas)."""
    me = body.data
    groups = {n: body.vertex_groups.new(name=n) for n in BONE_SEG}
    names = list(BONE_SEG)
    for v in me.vertices:
        p = v.co
        ds = []
        for n in names:
            if n == 'head':
                continue
            a, b = BONE_SEG[n]
            d = seg_dist(p, a, b)
            # tronco não puxa braços nem pernas puxam tronco alto
            if n.startswith('arm') or n.startswith('elbow'):
                if abs(p.x) < 0.27:
                    d += 0.2
            if n.startswith('leg') and p.z > 1.0:
                d += 0.3
            if n in ('spine', 'chest', 'hips') and abs(p.x) > 0.3 and p.z > 1.2:
                d += 0.15
            if n.startswith('foot') and p.z > 0.12:
                d += 0.3
            if n.startswith('knee') and p.z < 0.06 and p.y < -0.04:
                d += 0.1
            ds.append((d, n))
        ds.sort()
        top = ds[:3]
        dmin = top[0][0]
        ws = [(math.exp(-(d - dmin) / 0.028), n) for d, n in top]
        tot = sum(w for w, _ in ws)
        for w, n in ws:
            w /= tot
            if w > 0.02:
                groups[n].add([v.index], w, 'REPLACE')


def assign_bone(obj, bone):
    vg = obj.vertex_groups.new(name=bone)
    vg.add([v.index for v in obj.data.vertices], 1.0, 'REPLACE')


# ---------------------------------------------------------------------------
# Cabeça, rosto, cabelo, acessórios
# ---------------------------------------------------------------------------
def build_head(c, coll):
    parts = []  # (obj, bone)
    m_skin = mat(c['id'] + '_pele', c['skin'], 0.55)
    forte = c['build'] == 'forte'
    fem = c['build'] == 'feminino'
    hs = (1.07, 1.0, 1.08) if forte else ((0.93, 0.95, 1.08) if fem else (1.0, 0.97, 1.12))
    R = 0.25
    head = sphere('cabeca', R, (0, 0, HEAD_Z), hs, m_skin, coll, seg=32)
    parts.append(head)
    # mandíbula / queixo (dá forma de rosto em vez de esfera)
    jaw = sphere('mandibula', R * 0.78, (0, -0.03, HEAD_Z - 0.1), (hs[0] * (1.05 if forte else 0.95), 0.95, 0.75), m_skin, coll, seg=28)
    parts.append(jaw)
    # orelhas
    for s in (1, -1):
        parts.append(sphere('orelha', 0.055, (s * R * hs[0] * 0.98, 0.01, HEAD_Z - 0.01), (0.45, 0.7, 1.0), m_skin, coll, seg=14))
    # nariz
    nr = 0.05 if c.get('big_nose') else 0.036
    parts.append(sphere('nariz', nr, (0, -R * hs[1] - 0.005, HEAD_Z - 0.035), (1.0, 0.85, 1.05), m_skin, coll, seg=16))
    # olhos
    m_white = mat('olho_branco', '#f7f5f0', 0.25)
    m_iris = mat(c['id'] + '_iris', c['eye'], 0.3)
    m_pupil = mat('pupila', '#0b0706', 0.2)
    m_hl = mat('brilho', '#ffffff', 0.1)
    ex, ez = 0.085 * hs[0], HEAD_Z + 0.025
    fy = -R * hs[1] * 0.93
    for s in (1, -1):
        parts.append(sphere('olho', 0.047, (s * ex, fy + 0.018, ez), (1.0, 0.6, 1.12 if fem else 1.05), m_white, coll, seg=18))
        parts.append(sphere('iris', 0.03, (s * ex, fy - 0.006, ez - 0.003), (1.0, 0.35, 1.05), m_iris, coll, seg=16))
        parts.append(sphere('pupila', 0.015, (s * ex, fy - 0.012, ez - 0.003), (1.0, 0.3, 1.0), m_pupil, coll, seg=12))
        parts.append(sphere('brilho', 0.006, (s * ex + 0.01, fy - 0.016, ez + 0.01), (1, 1, 1), m_hl, coll, seg=8))
        if fem:
            # cílios (linha escura sobre o olho)
            lash = box('cilios', (0.07, 0.012, 0.008), (s * (ex + 0.006), fy - 0.004, ez + 0.042), mat('cilios', '#120c0a', 0.5), coll, rot=(0, s * 0.2, 0))
            parts.append(lash)
    # sobrancelhas
    m_brow = mat(c['id'] + '_sobrancelha', c['brow'], 0.9)
    bw = 0.022 if c['build'] in ('atletico', 'forte') else 0.016
    if fem:
        bw = 0.012
    for s in (1, -1):
        b = box('sobrancelha', (0.078, 0.02, bw), (s * (ex + 0.005), fy - 0.006, ez + 0.068), m_brow, coll,
                rot=(0.15, 0, s * (-0.12 if fem else -0.06)))
        bevel_soft(b, 0.006)
        parts.append(b)
    # boca: sorriso aberto (meia-elipse escura + dentes) ou sorriso fechado (lábios)
    my = -R * hs[1] * 0.86 - (0.02 if forte else 0)
    mz = HEAD_Z - 0.1
    if c.get('lips'):
        parts.append(sphere('labios', 0.042, (0, my - 0.012, mz), (1.0, 0.35, 0.28), mat(c['id'] + '_labios', c['lips'], 0.45), coll, seg=18))
    else:
        mw = 0.075 if forte else 0.064
        parts.append(sphere('boca', mw, (0, my - 0.004, mz + 0.012), (1.0, 0.35, 0.55), mat('boca', '#4a1418', 0.5), coll, seg=24,
                            cut=((0, 0, mz + 0.012), (0, 0, -1))))
        parts.append(sphere('dentes', mw * 0.92, (0, my - 0.01, mz + 0.006), (1.0, 0.3, 0.2), mat('dentes', '#fbfaf5', 0.3), coll, seg=20,
                            cut=((0, 0, mz + 0.002), (0, 0, -1))))
    # rugas de expressão (Mestre Zeca): leve sulco ao lado da boca
    if c.get('age'):
        for s in (1, -1):
            parts.append(box('ruga', (0.006, 0.006, 0.05), (s * 0.085, my + 0.006, mz + 0.005), mat('ruga', '#9a6a4c', 0.8), coll, rot=(0, s * 0.35, 0)))

    # ---- cabelo
    hc = mat(c['id'] + '_cabelo', c['hair_color'], 0.85)
    hr = R * 1.06
    hscale = (hs[0] * 1.0, hs[1] * 1.0, hs[2] * 1.0)
    kind = c['hair']
    if kind in ('spiky', 'short_gray', 'curly_short', 'ponytail'):
        # calota: corta pela linha do cabelo (mais alta na testa, desce atrás)
        n = Vector((0, 0.42, 1)).normalized()
        cut_z = {'spiky': 0.06, 'short_gray': 0.035, 'curly_short': 0.04, 'ponytail': 0.03}[kind]
        parts.append(sphere('cabelo', hr, (0, 0.01, HEAD_Z), hscale, hc, coll, seg=32, cut=((0, 0, HEAD_Z + cut_z), n)))
        # costeletas
        for s in (1, -1):
            if kind != 'ponytail':
                parts.append(sphere('costeleta', 0.04, (s * R * hs[0] * 0.95, -0.03, HEAD_Z + 0.0), (0.35, 0.6, 1.2), hc, coll, seg=12))
    if kind == 'spiky':
        rnd = random.Random(3)
        for k in range(46):
            # topete platinado com mechas para cima/frente
            th = rnd.uniform(0, 2 * math.pi)
            ph = rnd.uniform(0.0, 0.95)
            dx, dy, dz = math.sin(ph) * math.cos(th), math.sin(ph) * math.sin(th) * 0.95, math.cos(ph)
            if dy > 0.75:
                continue
            base = Vector((dx * hr * hs[0], dy * hr * hs[1], HEAD_Z + dz * hr * hs[2]))
            bm = bmesh.new()
            ln = rnd.uniform(0.07, 0.11) * (1.15 if dy < -0.2 else 1)
            bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=rnd.uniform(0.035, 0.05), radius2=0.004, depth=ln)
            bmesh.ops.translate(bm, vec=Vector((0, 0, ln / 2)), verts=bm.verts)
            dirv = (Vector((dx, dy - 0.35, dz + 0.6))).normalized()
            q = Vector((0, 0, 1)).rotation_difference(dirv)
            bmesh.ops.rotate(bm, cent=Vector((0, 0, 0)), matrix=q.to_matrix(), verts=bm.verts)
            bmesh.ops.translate(bm, vec=base, verts=bm.verts)
            parts.append(mesh_obj('mecha', bm, hc, coll, smooth=False))
    if kind == 'curly_short':
        rnd = random.Random(5)
        for k in range(120):
            th = rnd.uniform(0, 2 * math.pi)
            ph = rnd.uniform(0.0, 1.25)
            dx, dy, dz = math.sin(ph) * math.cos(th), math.sin(ph) * math.sin(th), math.cos(ph)
            if dy < -0.45 and dz < 0.75:
                continue
            p = Vector((dx * hr * hs[0], dy * hr * hs[1] + 0.01, HEAD_Z + dz * hr * hs[2]))
            if p.z < HEAD_Z + 0.03 + 0.42 * (p.y * -1 if p.y < 0 else -p.y):
                continue
            parts.append(ico('cacho', rnd.uniform(0.022, 0.032), p, hc, coll, sub=1))
    if kind == 'afro':
        rnd = random.Random(11)
        # volume de cachos em torno da cabeça (sem cobrir o rosto)
        center = Vector((0, 0.03, HEAD_Z + 0.07))
        ar = Vector((0.33, 0.31, 0.29))
        tries = 0
        n = 0
        while n < 330 and tries < 6000:
            tries += 1
            u = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
            if u.length > 1 or u.length < 0.6:
                continue
            p = center + Vector((u.x * ar.x, u.y * ar.y, u.z * ar.z))
            # rosto livre
            if p.y < -0.12 and p.z < HEAD_Z + 0.12 and abs(p.x) < 0.24:
                continue
            if p.z < HEAD_Z - 0.12 and p.y < 0.05:
                continue
            if p.z < HEAD_Z - 0.2:
                continue
            col = c['hair_color'] if rnd.random() < 0.7 else '#4a2f1d'
            parts.append(ico('cacho', rnd.uniform(0.045, 0.07), p, mat(c['id'] + '_cabelo' + col, col, 0.9), coll, sub=1))
            n += 1
        # faixa verde na testa
        hb = tube('faixa', R * 1.05 * hs[0], HEAD_Z + 0.07, HEAD_Z + 0.14, (0, 0.0), mat(c['id'] + '_faixa', c['headband'], 0.7), coll,
                  seg=32, axis_m=Matrix.Rotation(-0.25, 4, 'X') @ Matrix.Diagonal((1, hs[1] / hs[0] * 1.03, 1, 1)))
        parts.append(hb)
    if kind == 'ponytail':
        # rabo de cavalo alto
        tie = tube('elastico', 0.045, -0.02, 0.02, (0, 0), mat('elastico', '#6b6a3a', 0.6), coll, seg=16,
                   axis_m=Matrix.Rotation(1.1, 4, 'X'))
        tie.location = (0, 0.22, HEAD_Z + 0.17)
        parts.append(tie)
        pts = [(0, 0.24, HEAD_Z + 0.17, 0.06), (0, 0.31, HEAD_Z + 0.12, 0.065), (0, 0.36, HEAD_Z + 0.03, 0.06),
               (0.01, 0.38, HEAD_Z - 0.07, 0.052), (0.03, 0.37, HEAD_Z - 0.17, 0.042), (0.05, 0.34, HEAD_Z - 0.26, 0.03),
               (0.07, 0.3, HEAD_Z - 0.32, 0.018)]
        for (x, y, z, r) in pts:
            parts.append(sphere('rabo', r, (x, y, z), (1.0, 0.85, 1.4), hc, coll, seg=16))
        # franjinha lateral
        parts.append(sphere('mecha_lado', 0.05, (-0.2, -0.12, HEAD_Z + 0.08), (0.5, 0.5, 1.3), hc, coll, seg=12))
    # bigode / cavanhaque
    if c.get('mustache'):
        m_m = mat(c['id'] + '_bigode', c['mustache'], 0.9)
        for s in (1, -1):
            parts.append(sphere('bigode', 0.05, (s * 0.04, my - 0.018, mz + 0.05), (1.0, 0.5, 0.5), m_m, coll, seg=16, rot=(0, s * 0.3, 0)))
    if c.get('goatee'):
        m_g = mat(c['id'] + '_cavanhaque', c['goatee'], 0.9)
        parts.append(sphere('cavanhaque', 0.04, (0, my + 0.02, mz - 0.075), (1.0, 0.6, 1.0), m_g, coll, seg=14))
        parts.append(sphere('bigodinho', 0.045, (0, my - 0.012, mz + 0.045), (1.0, 0.35, 0.25), m_g, coll, seg=14))
    return parts


def build_accessories(c, coll):
    """retorna [(obj, bone)]"""
    out = []
    m_watch = mat('relogio', '#1c1d20', 0.35)
    m_face = mat('relogio_tela', '#0e1418', 0.15, 0.3)

    def wrist_pos(i):
        s = 1 if i == 0 else -1
        return (s * ARM_X, -0.01)

    if c.get('watch') is not None:
        i = c['watch']
        x, y = wrist_pos(i)
        out.append((tube('pulseira_relogio', 0.04, WRIST_Z + 0.0, WRIST_Z + 0.03, (x, y), m_watch, coll, seg=16), f'elbow{i}'))
        fb = box('tela', (0.035, 0.04, 0.03), (x + (0.035 if i == 0 else -0.035), y, WRIST_Z + 0.015), m_face, coll)
        bevel_soft(fb, 0.006)
        out.append((fb, f'elbow{i}'))
    if c.get('bracelet') is not None:
        i = c['bracelet'] if c.get('watch') != c['bracelet'] else 1 - c['bracelet']
        x, y = wrist_pos(i)
        for k, col in enumerate(('#6b4a2b', '#c9b48a', '#2f6b3a')):
            out.append((tube('pulseira', 0.037, WRIST_Z + 0.005 + k * 0.012, WRIST_Z + 0.012 + k * 0.012, (x, y),
                             mat('pulseira' + col, col, 0.7), coll, seg=14), f'elbow{i}'))
    if c.get('wristband') is not None:
        i = c['wristband']
        x, y = wrist_pos(i)
        out.append((tube('munhequeira', 0.043, WRIST_Z - 0.0, WRIST_Z + 0.06, (x, y), mat('munhequeira', '#f4f4f2', 0.9), coll, seg=16), f'elbow{i}'))
    if c.get('bandage') is not None:
        i = c['bandage']
        s = 1 if i == 0 else -1
        m_b = mat('atadura', '#efede6', 0.95)
        out.append((tube('atadura', 0.052, 0.05, 0.2, (s * LEG_X, 0.01), m_b, coll, seg=16, r1=0.048), f'knee{i}'))
        out.append((sphere('atadura_pe', 0.06, (s * LEG_X, -0.04, 0.05), (0.85, 1.25, 0.6), m_b, coll, seg=16), f'foot{i}'))
    if c.get('ankle_support'):
        m_a = mat('tornozeleira', '#1a1a1c', 0.8)
        for i, s in ((0, 1), (1, -1)):
            out.append((tube('tornozeleira', 0.054, 0.04, 0.2, (s * LEG_X, 0.01), m_a, coll, seg=16, r1=0.05), f'knee{i}'))
            out.append((sphere('tornozeleira_pe', 0.058, (s * LEG_X, -0.02, 0.055), (0.9, 1.0, 0.55), m_a, coll, seg=16), f'foot{i}'))
    if c.get('necklace'):
        rnd = random.Random(2)
        cols = ['#c0392b', '#f1c40f', '#27ae60', '#e67e22', '#2c3e50', '#ecf0f1']
        for k in range(26):
            a = k / 26 * 2 * math.pi
            p = (math.sin(a) * 0.085, -math.cos(a) * 0.08 - 0.01, 1.675 - 0.03 * max(0, -math.cos(a)))
            col = cols[k % len(cols)]
            out.append((ico('miçanga', 0.012, p, mat('micanga' + col, col, 0.4), coll, sub=1), 'chest'))
    return out


# ---------------------------------------------------------------------------
def build_armature(name, coll):
    arm = bpy.data.armatures.new(name + '_rig')
    obj = link(bpy.data.objects.new(name + '_rig', arm), coll)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = {}
    for n, h, t, parent in BONES:
        b = arm.edit_bones.new(n)
        b.head, b.tail = Vector(h), Vector(t)
        b.roll = 0
        if parent:
            b.parent = eb[parent]
            b.use_connect = False
        eb[n] = b
    bpy.ops.object.mode_set(mode='OBJECT')
    obj.show_in_front = True
    return obj


def join(objs, name):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    o.data.name = name
    return o


def build_character(c):
    coll = bpy.data.collections.new(c['nome'])
    scene.collection.children.link(coll)
    body, graph = build_body(c, coll)
    paint_body(body, c, graph)
    weight_body(body)
    head_parts = build_head(c, coll)
    for o in head_parts:
        assign_bone(o, 'head')
    acc = build_accessories(c, coll)
    for o, b in acc:
        assign_bone(o, b)
    mesh = join([body] + head_parts + [o for o, _ in acc], c['id'])
    rig = build_armature(c['id'], coll)
    mesh.parent = rig
    mod = mesh.modifiers.new('Armature', 'ARMATURE')
    mod.object = rig
    return rig, mesh, coll


def export_glb(objs, path):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_skins=True,
                              export_yup=True, export_apply=False, export_animations=False)


# ---------------------------------------------------------------------------
# Bola: padrão "estrela" azul e amarelo (triângulos azuis ponta a ponta, pentágonos amarelos)
# Base geométrica: icosaedro; o triângulo central de cada face é azul, os cantos (que se
# juntam em pentágonos ao redor de cada vértice) são amarelos, com costuras em baixo-relevo.
# ---------------------------------------------------------------------------
def build_ball(coll, radius=0.34):
    bm0 = bmesh.new()
    bmesh.ops.create_icosphere(bm0, subdivisions=1, radius=1.0)
    bm0.faces.ensure_lookup_table()
    tris = [[v.co.copy() for v in f.verts] for f in bm0.faces]
    norms = [((a + b + cc) / 3).normalized() for a, b, cc in tris]
    bm0.free()

    def classify(d):
        k = max(range(20), key=lambda i: norms[i].dot(d))
        a, b, cc = tris[k]
        n = norms[k]
        q = d * (n.dot(a) / n.dot(d))
        v0, v1, v2 = b - a, cc - a, q - a
        d00, d01, d11 = v0.dot(v0), v0.dot(v1), v1.dot(v1)
        d20, d21 = v2.dot(v0), v2.dot(v1)
        den = d00 * d11 - d01 * d01
        l1 = (d11 * d20 - d01 * d21) / den
        l2 = (d00 * d21 - d01 * d20) / den
        bc = [1 - l1 - l2, l1, l2]
        mx = max(bc)
        i = bc.index(mx)
        blue = mx < 0.5
        seams = [abs(mx - 0.5)]
        inner = False
        if not blue:
            seams.append(abs(bc[i] - 0.76))
            inner = bc[i] > 0.76
            if bc[i] < 0.76:
                seams.append(min(bc[(i + 1) % 3], bc[(i + 2) % 3]))
        return blue, min(seams), inner

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=6, radius=1.0)
    groove_w = 0.016
    for v in bm.verts:
        d = v.co.normalized()
        blue, s, inner = classify(d)
        depth = 0.0
        if s < groove_w:
            depth = 0.018 * (1 - (s / groove_w) ** 2)
        bump = 0.004 if inner and s > groove_w else 0.0
        v.co = d * radius * (1 - depth + bump)
    m_y = mat('bola_amarelo', '#f3cf2b', 0.45)
    m_b = mat('bola_azul', '#2a52b8', 0.45)
    m_sy = mat('bola_costura_am', '#b8951c', 0.7)
    m_sb = mat('bola_costura_az', '#1b357a', 0.7)
    for f in bm.faces:
        d = f.calc_center_median().normalized()
        blue, s, _ = classify(d)
        if s < groove_w * 0.75:
            f.material_index = 3 if blue else 2
        else:
            f.material_index = 1 if blue else 0
        f.smooth = True
    me = bpy.data.meshes.new('bola')
    bm.to_mesh(me)
    bm.free()
    for m in (m_y, m_b, m_sy, m_sb):
        me.materials.append(m)
    return link(bpy.data.objects.new('bola', me), coll)


# ---------------------------------------------------------------------------
built = []
for i, c in enumerate(CHARS):
    rig, mesh, coll = build_character(c)
    export_glb([rig, mesh], os.path.join(OUT_MODELS, c['id'] + '.glb'))
    built.append((c, rig, mesh))
    print('OK personagem', c['id'], len(mesh.data.vertices), 'vértices')

ball_coll = bpy.data.collections.new('Bola')
scene.collection.children.link(ball_coll)
ball = build_ball(ball_coll)
export_glb([ball], os.path.join(OUT_MODELS, 'bola.glb'))
print('OK bola', len(ball.data.vertices), 'vértices')

# organiza lado a lado no .blend
for k, (c, rig, mesh) in enumerate(built):
    rig.location.x = (k - 2) * 1.1
ball.location = (2.9, -0.4, 0.34)


# ---------------------------------------------------------------------------
def setup_render():
    world = bpy.data.worlds.new('ceu')
    scene.world = world
    try:
        world.use_nodes = True
    except Exception:
        pass
    bg = world.node_tree.nodes.get('Background')
    bg.inputs['Color'].default_value = hexcol('#bfe3ff')
    bg.inputs['Strength'].default_value = 0.9
    sun_d = bpy.data.lights.new('sol', 'SUN')
    sun_d.energy = 3.2
    sun_d.angle = math.radians(6)
    sun = bpy.data.objects.new('sol', sun_d)
    scene.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(50), 0, math.radians(-30))
    fill_d = bpy.data.lights.new('preenchimento', 'AREA')
    fill_d.energy = 300
    fill_d.size = 4
    fill = bpy.data.objects.new('preenchimento', fill_d)
    scene.collection.objects.link(fill)
    fill.location = (2.5, -5, 3)
    fill.rotation_euler = (math.radians(60), 0, math.radians(25))
    # areia
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=12)
    sand = mesh_obj('areia', bm, mat('areia', '#e9cf98', 0.95), scene.collection, smooth=False)
    cam_d = bpy.data.cameras.new('camera')
    cam = bpy.data.objects.new('camera', cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam
    try:
        scene.render.engine = 'CYCLES'
        scene.cycles.samples = 48
        scene.cycles.use_denoising = True
        scene.cycles.device = 'CPU'
    except Exception:
        scene.render.engine = 'BLENDER_EEVEE'
    scene.view_settings.view_transform = 'AgX' if 'AgX' in [i.identifier for i in scene.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'
    return cam, sand


def look_at(obj, target):
    d = Vector(target) - obj.location
    obj.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


if RENDER:
    cam, sand = setup_render()
    scene.render.resolution_x, scene.render.resolution_y = 1600, 900
    cam.data.lens = 50
    cam.location = (0.3, -7.4, 1.6)
    look_at(cam, (0.3, 0, 1.05))
    scene.render.filepath = os.path.join(OUT_RENDERS, 'elenco.png')
    bpy.ops.render.render(write_still=True)
    print('OK render elenco')
    # close de cada personagem (frente, 3/4)
    scene.render.resolution_x, scene.render.resolution_y = 700, 900
    for k, (c, rig, mesh) in enumerate(built):
        x = rig.location.x
        cam.data.lens = 70
        cam.location = (x + 1.6, -4.3, 1.5)
        look_at(cam, (x, 0, 1.08))
        for o in [b for _, b, _ in built]:
            o.hide_render = o is not rig
        for o in [m for _, _, m in built]:
            o.hide_render = o is not mesh
        ball.hide_render = True
        scene.render.filepath = os.path.join(OUT_RENDERS, c['id'] + '.png')
        bpy.ops.render.render(write_still=True)
        print('OK render', c['id'])
    for _, b, m in built:
        b.hide_render = m.hide_render = False
    # pose de teste (chapa) para conferir pesos/skinning
    c, rig, mesh = built[0]
    for o in [m for _, _, m in built]:
        o.hide_render = o is not mesh
    pb = rig.pose.bones
    pb['leg0'].rotation_mode = 'XYZ'
    pb['leg0'].rotation_euler = (math.radians(70), 0, math.radians(-35))
    pb['knee0'].rotation_mode = 'XYZ'
    pb['knee0'].rotation_euler = (math.radians(-80), 0, 0)
    pb['spine'].rotation_mode = 'XYZ'
    pb['spine'].rotation_euler = (math.radians(-12), 0, math.radians(10))
    pb['arm1'].rotation_mode = 'XYZ'
    pb['arm1'].rotation_euler = (0, math.radians(0), math.radians(-60))
    pb['arm0'].rotation_mode = 'XYZ'
    pb['arm0'].rotation_euler = (0, 0, math.radians(55))
    x = rig.location.x
    cam.location = (x + 2.6, -3.6, 1.4)
    look_at(cam, (x, 0, 0.95))
    scene.render.filepath = os.path.join(OUT_RENDERS, 'teste_pose.png')
    bpy.ops.render.render(write_still=True)
    for p in pb:
        p.rotation_euler = (0, 0, 0)
    for _, b, m in built:
        m.hide_render = False
    # bola
    for _, b, m in built:
        m.hide_render = True
    ball.hide_render = False
    ball.rotation_euler = (0.4, 0.2, 0.3)
    cam.data.lens = 85
    cam.location = (ball.location.x + 0.9, ball.location.y - 1.6, 0.75)
    look_at(cam, ball.location)
    scene.render.resolution_x, scene.render.resolution_y = 700, 700
    scene.render.filepath = os.path.join(OUT_RENDERS, 'bola.png')
    bpy.ops.render.render(write_still=True)
    print('OK render bola')
    for _, b, m in built:
        m.hide_render = False

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_BLEND, 'personagens.blend'))
print('OK salvo')
