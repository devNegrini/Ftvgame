"""
Gera os personagens do Futevôlei 3D (Bruninho, Mestre Zeca, Cauã, Tainá, Pedrão)
e a bola, com armature compatível com o rig do jogo (src/game/rig.ts).

Uso (headless):
  flatpak run org.blender.Blender -b --python "$PWD/assets/blender/gerar_personagens.py" -- "$PWD" [--render | --retratos] [--so=<id>]

Saídas:
  public/models/<id>.glb         personagens com esqueleto + pesos (skinning)
  public/models/bola.glb         bola
  public/personagens/<id>.png    retratos para o menu (--render ou --retratos)
  assets/blender/personagens.blend
  assets/blender/renders/*.png   (--render)

Técnica:
  - corpo e cabeça em METABALLS (músculos, mandíbula, bochechas e nariz se fundem);
  - roupa como malha própria: regata/top = casca recortada do tronco, bermuda = tubo largo;
  - rosto (olhos, pálpebras, sobrancelhas, boca, barba) colado na superfície por raycast;
  - cabelo nasce da forma da cabeça + mechas / cachos / rabo de cavalo.
Convenções: Blender Z para cima, frente = -Y (vira +Z no glTF, como no jogo).
O lado +X é a esquerda do personagem (perna/braço "0" do rig).
"""
import bpy
import bmesh
import math
import os
import random
import sys
from mathutils import Vector, Matrix, Quaternion, kdtree
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.getcwd()
RENDER = '--render' in argv
PORTRAITS = RENDER or '--retratos' in argv
ONLY = [a.split('=', 1)[1] for a in argv if a.startswith('--so=')]
OUT_MODELS = os.path.join(ROOT, 'public', 'models')
OUT_PORTRAITS = os.path.join(ROOT, 'public', 'personagens')
OUT_BLEND = os.path.join(ROOT, 'assets', 'blender')
OUT_RENDERS = os.path.join(OUT_BLEND, 'renders')
for d in (OUT_MODELS, OUT_RENDERS, OUT_PORTRAITS):
    os.makedirs(d, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------------------------------------------------------------------------
# Esqueleto: mesmas posições do rig do jogo (unidades locais, antes da escala 0.88)
# ---------------------------------------------------------------------------
HIPS_Z, SPINE_Z, CHEST_Z, NECK_Z, HEAD_Z = 0.95, 1.05, 1.31, 1.77, 1.97
LEG_X, HIPJ_Z, KNEE_Z, ANKLE_Z = 0.14, 0.90, 0.43, 0.03
ARM_X, SHOULDER_Z, ELBOW_Z, WRIST_Z = 0.36, 1.67, 1.31, 0.97
HEAD_DROP = 0.035  # a malha da cabeça fica um pouco abaixo do pivô do osso (pescoço mais curto)

BONES = [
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
# Personagens (cores, proporções e traços tirados das artes de referência)
# ---------------------------------------------------------------------------
CHARS = [
    dict(id='bruninho', nome='Bruninho', skin='#b9805a', build='atletico', face='jovem',
         shirt='tank', shirt_color='#1fb0d4', trim='#1c3d8c',
         shorts='#1b1b1e', shorts_len=0.5, shorts_fit=1.0,
         hair='platinado', hair_color='#f1e6bf', hair_color2='#d9c793', brow='#2a1a12', eye='#3b2314',
         watch=1, bracelet=1, bandage=1, smile='aberto', lip='#8a4a38'),
    dict(id='zeca', nome='Mestre Zeca', skin='#c28b63', build='medio', face='maduro',
         shirt='long', shirt_color='#efefeb', trim='#d4d4cf',
         shorts='#c2b48e', shorts_len=0.5, shorts_fit=1.0,
         hair='grisalho', hair_color='#8a8480', hair_color2='#b9b3ae', brow='#3a332f', eye='#3b2314',
         mustache='#2b2522', watch=0, bracelet=1, ankle_support=True, smile='aberto', lip='#94523f'),
    dict(id='caua', nome='Cauã', skin='#8a5636', build='atletico', face='jovem',
         shirt='tank', shirt_color='#f47a20', trim='#f6b321',
         shorts='#ead8ab', shorts_print=('#3f8a3a', '#d9892b', '#6aa84f'), shorts_len=0.52, shorts_fit=1.0,
         drawstring=True,
         hair='afro', hair_color='#3a2416', hair_color2='#4f3420', brow='#1e130c', eye='#2e1a0f',
         headband='#7fd321', goatee='#1e130c', necklace=True, watch=0, bracelet=1, smile='aberto', lip='#5e3022'),
    dict(id='taina', nome='Tainá', skin='#bd8259', build='feminino', face='feminino',
         shirt='crop', shirt_color='#9ee03a', trim='#88c82e',
         shorts='#1b1b1e', shorts_len=0.68, shorts_fit=0.55,
         hair='rabo', hair_color='#1f1613', hair_color2='#33241d', brow='#1f1613', eye='#3a2213',
         watch=0, wristband=1, lips='#b86a5e', smile='fechado'),
    dict(id='pedrao', nome='Pedrão', skin='#c98f67', build='forte', face='redondo',
         shirt='tank', shirt_color='#d43a32', trim='#f2eee6',
         shorts='#1f2d4f', shorts_len=0.5, shorts_fit=1.0,
         hair='cacheado', hair_color='#16110e', hair_color2='#2a201a', brow='#16110e', eye='#2e1a0f',
         goatee='#16110e', watch=1, bracelet=0, big_nose=True, smile='aberto', lip='#94523f'),
]

# Rosto das artes de referência projetado sobre a cabeça (assets/referencias/<id>.jpg).
# Pixels medidos na arte: olho direito do personagem (à esquerda na imagem), olho esquerdo, centro da boca.
ART_FACE = {
    'bruninho': dict(eyes=((820, 354), (912, 362)), mouth=(862, 445), face=(760, 965), chin=510, hair=268),
    'zeca': dict(eyes=((850, 356), (944, 358)), mouth=(900, 455), face=(785, 990), chin=535, hair=300),
    'caua': dict(eyes=((800, 469), (900, 462)), mouth=(858, 555), face=(755, 960), chin=640, hair=418),
    'taina': dict(eyes=((811, 401), (910, 403)), mouth=(860, 485), face=(765, 955), chin=550, hair=312),
    'pedrao': dict(eyes=((846, 443), (938, 454)), mouth=(890, 535), face=(770, 1000), chin=640, hair=352),
}
REF_DIR = os.path.join(ROOT, 'assets', 'referencias')
HEAD_MEAS = {}  # id -> (meia-largura na linha dos olhos, z do queixo, z dos olhos)
# cabelo a partir da silhueta da arte: até onde o volume desce (relativo aos olhos) e extras
ART_HAIR = {
    'bruninho': dict(bottom=0.035, extra=None),
    'zeca': dict(bottom=0.03, extra=None),
    'pedrao': dict(bottom=0.03, extra=None),
    'caua': dict(bottom=-0.2, extra='cachos', wide=1.0),
    'taina': dict(bottom=0.015, extra='rabo', clamp=1.12,
                  tail=[(745, 195), (690, 240), (632, 300), (592, 370), (566, 440), (556, 510), (562, 562)]),
}

BUILDS = {
    'atletico': dict(tw=1.0, td=1.0, limb=1.0, belly=0.0, hip=1.0, sh=1.0, pec=1.0, neck=1.0),
    'medio': dict(tw=1.03, td=1.05, limb=0.97, belly=0.35, hip=1.02, sh=0.98, pec=0.75, neck=1.0),
    'feminino': dict(tw=0.86, td=0.9, limb=0.86, belly=0.0, hip=1.14, sh=0.86, pec=0.0, neck=0.86, female=True),
    'forte': dict(tw=1.28, td=1.45, limb=1.3, belly=1.0, hip=1.22, sh=1.12, pec=0.8, neck=1.3),
}

# ---------------------------------------------------------------------------
# utilidades
# ---------------------------------------------------------------------------
def hexcol(h, a=1.0):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    c = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return (*c, a)


def mixc(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(4))


def sstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


_mats = {}


def mat(name, color, rough=0.6, metal=0.0):
    key = (name, color, rough, metal)
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new(name)
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = hexcol(color)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    m.diffuse_color = hexcol(color)
    _mats[key] = m
    return m


def vcol_material(name, rough=0.65):
    """material branco que usa a cor por vértice 'Col' (vira COLOR_0 no glTF)"""
    key = ('vcol', name)
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (1, 1, 1, 1)
    bsdf.inputs['Roughness'].default_value = rough
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    _mats[key] = m
    return m


def skin_material(c):
    """pele: cor base × cor por vértice 'Col' (vermelhidão / palmas / joelhos)"""
    key = ('pele', c['id'])
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new(c['id'] + '_pele')
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    mx = nt.nodes.new('ShaderNodeMix')
    mx.data_type = 'RGBA'
    mx.blend_type = 'MULTIPLY'
    mx.inputs[0].default_value = 1.0
    mx.inputs[6].default_value = hexcol(c['skin'])
    nt.links.new(vc.outputs['Color'], mx.inputs[7])
    nt.links.new(mx.outputs[2], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.5
    m.diffuse_color = hexcol(c['skin'])
    _mats[key] = m
    return m


def skin_tint(p, hz):
    """multiplicador de cor da pele por região (coordenadas do personagem)"""
    red = light = dark = 0.0

    def near(c, r):
        d = (p - Vector(c)).length
        return max(0.0, 1 - d / r)
    red += 0.55 * near((0, -0.2, hz - 0.04), 0.055)  # nariz
    for s in (1, -1):
        red += 0.4 * near((s * 0.085, -0.12, hz - 0.04), 0.065)  # bochechas
        red += 0.3 * near((s * LEG_X, -0.06, KNEE_Z + 0.01), 0.07)  # joelhos
        dark += 0.18 * near((s * ARM_X, 0.04, ELBOW_Z), 0.06)  # cotovelos
        if p.z < 0.93 and abs(p.x) > ARM_X - 0.06:
            red += 0.18  # mãos / nós dos dedos
            if abs(p.x) < ARM_X:
                light += 0.12  # palmas (voltadas para o corpo)
    if abs(p.x) > 0.15 and abs(p.z - hz) < 0.07 and abs(p.y) < 0.06:
        red += 0.35  # orelhas
    if p.z < 0.03:
        light += 0.18  # solas
    if hz - 0.21 < p.z < hz - 0.12 and p.y < -0.06:
        dark += 0.06  # sombra de barba / queixo
    r = 1 + 0.05 * red + 0.05 * light - 0.14 * dark
    g = 1 - 0.13 * red + 0.04 * light - 0.14 * dark
    b = 1 - 0.13 * red + 0.03 * light - 0.13 * dark
    return (r, g, b, 1.0)


def set_vcol(obj, fn=None):
    """cria 'Col' (branco por padrão, ou fn(vertice) -> cor)"""
    me = obj.data
    if 'Col' not in me.color_attributes:
        me.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='POINT')
    at = me.color_attributes['Col']
    for v in me.vertices:
        at.data[v.index].color = fn(v) if fn else (1, 1, 1, 1)


COLL = None  # coleção do personagem atual
LEGS_CUR = []


def obj_from_bm(name, bm, material, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = smooth
    me.materials.append(material)
    o = bpy.data.objects.new(name, me)
    COLL.objects.link(o)
    return o


def xform_bm(bm, rot=None, loc=(0, 0, 0)):
    if rot is not None:
        M = rot.to_matrix().to_4x4() if isinstance(rot, Quaternion) else rot
        bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)


def sphere(name, r, loc, material, scale=(1, 1, 1), rot=None, seg=18, keep=None, bend=None):
    """UV sphere. keep=(normal, offset): mantém só o lado n·p > offset (espaço local, após a escala).
    bend=f(co)->Vector deforma os vértices (local, antes de rot/loc)."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(8, seg // 2), radius=r)
    bmesh.ops.transform(bm, matrix=Matrix.Diagonal((*scale, 1)), verts=bm.verts)
    if keep:
        n, off = keep
        n = Vector(n).normalized()
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=n * off, plane_no=n, clear_inner=True)
    if bend:
        for v in bm.verts:
            v.co = bend(v.co)
    xform_bm(bm, rot=rot, loc=loc)
    return obj_from_bm(name, bm, material)


def ico(name, r, loc, material, sub=1):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return obj_from_bm(name, bm, material)


def ring(name, r, z0, z1, xy, material, seg=20, r1=None, rot=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r1 or r, depth=z1 - z0)
    if rot is not None:
        xform_bm(bm, rot=rot)
    bmesh.ops.translate(bm, vec=Vector((xy[0], xy[1], (z0 + z1) / 2)), verts=bm.verts)
    return obj_from_bm(name, bm, material)


def look_quat(direction):
    """quaternion que leva +Z local para 'direction'"""
    return Vector((0, 0, 1)).rotation_difference(Vector(direction).normalized())


# ---------------------------------------------------------------------------
# Metaballs
# ---------------------------------------------------------------------------
F = 0.575  # raio visível / raio do elemento (calibrado: threshold 0.6, rigidez 2)


class MB:
    _n = 0

    def __init__(self, res):
        MB._n += 1
        self.name = f'mbfam{MB._n:03d}'
        self.mb = bpy.data.metaballs.new(self.name)
        self.mb.resolution = res
        self.mb.render_resolution = res
        self.mb.threshold = 0.6
        self.ob = bpy.data.objects.new(self.name, self.mb)
        scene.collection.objects.link(self.ob)

    def ball(self, co, r, stiff=2.0):
        e = self.mb.elements.new(type='BALL')
        e.co, e.radius, e.stiffness = Vector(co), r / F, stiff

    def ell(self, co, size, rot=None, stiff=2.0):
        R = max(size)
        e = self.mb.elements.new(type='ELLIPSOID')
        e.co, e.radius, e.stiffness = Vector(co), R / F, stiff
        e.size_x, e.size_y, e.size_z = size[0] / R, size[1] / R, size[2] / R
        if rot is not None:
            e.rotation = rot

    def cap(self, a, b, r, stiff=2.0):
        a, b = Vector(a), Vector(b)
        d = b - a
        e = self.mb.elements.new(type='CAPSULE')
        e.co, e.radius, e.stiffness = (a + b) / 2, r / F, stiff
        e.size_x = d.length / 2
        e.rotation = Vector((1, 0, 0)).rotation_difference(d.normalized())

    def to_obj(self, name, material, smooth_iters=1, decimate=0.3):
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(self.ob.evaluated_get(dg))
        bpy.data.objects.remove(self.ob)
        bpy.data.metaballs.remove(self.mb)
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        for _ in range(smooth_iters):
            bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        bm.normal_update()
        bpy.data.meshes.remove(me)
        o = obj_from_bm(name, bm, material)
        if decimate < 1.0:
            mod = o.modifiers.new('dec', 'DECIMATE')
            mod.ratio = decimate
            dg = bpy.context.evaluated_depsgraph_get()
            me2 = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
            o.modifiers.clear()
            old = o.data
            o.data = me2
            bpy.data.meshes.remove(old)
            for p in me2.polygons:
                p.use_smooth = True
        return o


# ---------------------------------------------------------------------------
# Corpo
# ---------------------------------------------------------------------------
def build_body(c):
    """retorna (tronco, [braços], [pernas]) — malhas de pele"""
    B = BUILDS[c['build']]
    tw, td, L, bel, hip, sh = B['tw'], B['td'], B['limb'], B['belly'], B['hip'], B['sh']
    fem = B.get('female', False)
    m_skin = skin_material(c)

    # ---------------- tronco (com pescoço e quadril)
    t = MB(0.011)
    t.ell((0, 0.012, 0.935), (0.155 * hip * tw ** 0.5, 0.11 * td, 0.1))  # pelve
    for s in (1, -1):
        t.ball((s * 0.07 * hip, 0.055 * td, 0.885), 0.08 * hip * (1.05 if fem else 1))  # glúteos
    waist_w = 0.118 if fem else 0.13
    t.ell((0, 0.0, 1.09), (waist_w * tw * (1 + 0.25 * bel), 0.095 * td * (1 + 0.15 * bel), 0.13))  # abdome
    if bel:
        t.ell((0, -0.045 * bel, 1.12), (0.15 * tw, 0.12 * bel + 0.02, 0.13 + 0.03 * bel))  # barriga
    t.ell((0, 0.008, 1.35), (0.175 * tw * sh, 0.115 * td, 0.17))  # caixa torácica
    t.ell((0, 0.02, 1.42), (0.17 * tw * sh, 0.1 * td, 0.14))
    if B['pec']:
        for s in (1, -1):
            t.ell((s * 0.08 * tw, -0.065 * td, 1.45), (0.088 * tw, 0.032 * B['pec'] * td + 0.01, 0.06))  # peitoral
    if fem:
        for s in (1, -1):
            t.ell((s * 0.068, -0.075, 1.4), (0.058, 0.05, 0.05))  # busto
    for s in (1, -1):
        t.ell((s * 0.13 * tw * sh, 0.045, 1.36), (0.06, 0.06, 0.12))  # dorsais (V)
        t.ell((s * 0.12 * sh, 0.02, 1.625), (0.1 * sh, 0.065, 0.05), rot=Quaternion((0, 1, 0), s * 0.32))  # trapézio
        t.ell((s * 0.24 * sh * tw ** 0.5, 0.008, 1.58), (0.075, 0.075, 0.07))  # ombro
        t.ell((s * (ARM_X - 0.025), 0.004, 1.575), (0.06 * L * sh, 0.064 * L, 0.08 * L))  # deltoide
    t.ell((0, 0.01, 1.565), (0.2 * tw * sh, 0.095 * td, 0.075))  # alto do peito / ombros
    t.cap((0, 0.018, 1.6), (0, 0.025, 1.8), 0.078 * B['neck'])  # pescoço
    t.ell((0, 0.03, 1.66), (0.09 * B['neck'], 0.07, 0.05))  # base do pescoço / nuca
    torso = t.to_obj(c['id'] + '_tronco', m_skin)

    # ---------------- braços (família separada: não grudam no tronco)
    arms = []
    for i, s in ((0, 1), (1, -1)):
        a = MB(0.008)
        x = s * ARM_X
        a.cap((x, 0.0, 1.56), (x, 0.0, ELBOW_Z), 0.05 * L)  # braço
        a.ell((x, -0.022, 1.47), (0.042 * L, 0.04 * L, 0.075 * L))  # bíceps
        a.ell((x, 0.022, 1.48), (0.04 * L, 0.035 * L, 0.08 * L))  # tríceps
        a.cap((x, 0.0, ELBOW_Z), (x, -0.008, WRIST_Z + 0.01), 0.04 * L)  # antebraço
        a.ell((x, -0.01, 1.22), (0.043 * L, 0.042 * L, 0.07 * L))  # massa do antebraço
        # mão (palma voltada para o corpo): palma + dedos juntos + polegar
        hx = x + s * 0.002
        a.ell((hx, -0.012, 0.9), (0.025 * L, 0.05 * L, 0.055))
        for k, yy in enumerate((-0.034, -0.012, 0.01, 0.031)):
            a.cap((hx, yy * L - 0.008, 0.87), (hx - s * 0.005, yy * L - 0.012, 0.79 + 0.012 * abs(k - 1.5)), 0.0135 * L)
        a.cap((hx - s * 0.016, -0.042 * L, 0.91), (hx - s * 0.024, -0.068 * L, 0.858), 0.014 * L)
        arms.append(a.to_obj(f"{c['id']}_braco{i}", m_skin))

    # ---------------- pernas
    legs = []
    for i, s in ((0, 1), (1, -1)):
        g = MB(0.01)
        x = s * LEG_X
        g.cap((s * 0.12 * hip, 0.0, 0.88), (x, -0.005, KNEE_Z + 0.03), 0.082 * L * (1.06 if fem else 1))  # coxa
        g.ell((x, -0.04, 0.66), (0.065 * L, 0.05 * L, 0.13 * L))  # quadríceps
        g.ell((x - s * 0.01, 0.02, 0.7), (0.06 * L, 0.05 * L, 0.12 * L))  # posterior
        g.ball((x, -0.012, KNEE_Z + 0.01), 0.055 * L)  # joelho
        g.cap((x, 0.0, KNEE_Z), (x, 0.012, 0.11), 0.045 * L)  # canela
        g.ell((x, 0.035, 0.3), (0.05 * L, 0.045 * L, 0.095 * L))  # panturrilha
        g.cap((x, 0.012, 0.13), (x, 0.012, 0.07), 0.036 * L)  # tornozelo
        # pé descalço: calcanhar, planta, dedos
        g.ball((x, 0.02, 0.045), 0.04 * L)
        g.ell((x + s * 0.005, -0.06, 0.035), (0.045 * L, 0.085, 0.032))
        g.ell((x + s * 0.008, -0.135, 0.025), (0.047 * L, 0.035, 0.022))
        legs.append(g.to_obj(f"{c['id']}_perna{i}", m_skin))
    return torso, arms, legs


# ---------------------------------------------------------------------------
# Roupa
# ---------------------------------------------------------------------------
def shell(src, keep_face, thick, name, material):
    """copia as faces de src que passam em keep_face(centro), afasta pela normal e
    suaviza a borda (bainha/decote limpos)."""
    bm = bmesh.new()
    bm.from_mesh(src.data)
    bm.normal_update()
    dead = [f for f in bm.faces if not keep_face(f.calc_center_median())]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * thick
    for _ in range(4):
        border = [v for v in bm.verts if v.is_boundary]
        bmesh.ops.smooth_vert(bm, verts=border, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    return obj_from_bm(name, bm, material)


def trim_colors(obj, base, trim, is_trim_border, width=0.02):
    """pinta 'Col': cor base e debrum perto das bordas escolhidas"""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    pts = [v.co.copy() for v in bm.verts if v.is_boundary and is_trim_border(v.co)]
    bm.free()
    kd = kdtree.KDTree(max(1, len(pts)))
    for k, p in enumerate(pts):
        kd.insert(p, k)
    kd.balance()
    B, T = hexcol(base), hexcol(trim)

    def fn(v):
        if not pts:
            return B
        _, _, d = kd.find(v.co)
        return mixc(T, B, sstep(width * 0.7, width * 1.15, d))
    set_vcol(obj, fn)


def build_clothes(c, torso, arms):
    out = []
    B = BUILDS[c['build']]
    kind = c['shirt']
    m_cloth = vcol_material(c['id'] + ('_lycra' if kind == 'long' else '_camisa'), 0.78)
    m_shorts = vcol_material(c['id'] + '_bermuda', 0.85)
    sw = B['sh'] * (1 + 0.25 * (B['tw'] - 1))

    if kind in ('tank', 'crop'):
        arm_x = (0.16 if kind == 'crop' else 0.2) * sw
        bottom = 1.3 if kind == 'crop' else 0.975

        def keep(p):
            ax = abs(p.x)
            if p.z < bottom:
                return False
            if p.y < 0:
                yb = -p.y
                neck = (1.575 if kind == 'crop' else 1.625) + 2.2 * ax * ax - 0.3 * yb
            else:
                neck = 1.6 - 0.6 * ax if kind == 'crop' else 1.64 + 1.5 * ax * ax
            if p.z > neck:
                return False
            if p.z > 1.46 and ax > arm_x + max(0.0, 1.5 - p.z) * 2.5:
                return False  # cava
            return True
        shirt = shell(torso, keep, 0.006 if kind == 'crop' else 0.013, c['id'] + '_camisa', m_cloth)
        trim_colors(shirt, c['shirt_color'], c['trim'], lambda p: p.z > bottom + 0.05, 0.018 if kind == 'tank' else 0.012)
        out.append(shirt)
    elif kind == 'long':
        def keep_t(p):
            return 0.975 < p.z < 1.655 + 1.2 * p.x * p.x
        shirt = shell(torso, keep_t, 0.012, c['id'] + '_camisa', m_cloth)
        trim_colors(shirt, c['shirt_color'], c['trim'], lambda p: p.z > 1.5, 0.016)
        out.append(shirt)
        for i, a in enumerate(arms):
            sl = shell(a, lambda p: p.z > WRIST_Z + 0.03, 0.011, f"{c['id']}_manga{i}", m_cloth)
            trim_colors(sl, c['shirt_color'], c['trim'], lambda p: p.z < 1.2, 0.022)
            out.append(sl)

    # ---------------- bermuda
    fit = c['shorts_fit']
    L, hip, tw, td = B['limb'], B['hip'], B['tw'], B['td']
    top, hem = 1.04, c['shorts_len']

    def extent(objs, z0, xsign=0, cx=0.0):
        """meia-largura e meia-profundidade do corpo na altura z0 (lado xsign)"""
        ax, ay, cy = 0.0, 0.0, []
        pts = [v.co for o in objs for v in o.data.vertices if abs(v.co.z - z0) < 0.02 and (xsign == 0 or v.co.x * xsign > 0.02)]
        if not pts:
            return 0.1, 0.1, 0.0
        cy = sum(p.y for p in pts) / len(pts)
        ax = max(abs(p.x - cx) for p in pts)
        ay = max(abs(p.y - cy) for p in pts)
        return ax, ay, cy

    if fit < 0.8:
        # short justo: casca do próprio corpo (quadril + coxas)
        legs_src = LEGS_CUR
        parts_sh = [shell(torso, lambda p: p.z < top, 0.008, 'short_t', m_shorts)]
        for g in legs_src:
            parts_sh.append(shell(g, lambda p: hem < p.z < 0.95, 0.008, 'short_l', m_shorts))
        bpy.ops.object.select_all(action='DESELECT')
        for o in parts_sh:
            o.select_set(True)
        bpy.context.view_layer.objects.active = parts_sh[0]
        bpy.ops.object.join()
        shorts = bpy.context.view_layer.objects.active
        shorts.name = c['id'] + '_bermuda'
        bm = None
    else:
        loose = 1.0 + 0.3 * fit
        wx, wy, wcy = extent([torso], 1.0)
        hx_, hy_, hcy = extent([torso], 0.9)
        V = [(0, wcy, 1.05), (0, hcy, 0.9)]
        R_ = [(wx * 1.12 + 0.02, wy * 1.12 + 0.02), (hx_ * 1.12 + 0.024, hy_ * 1.12 + 0.024)]
        E = [(0, 1)]
        for s_, g in zip((1, -1), LEGS_CUR):
            tx, ty, tcy = extent([g], 0.8, s_, s_ * 0.115 * hip)
            kx, ky, kcy = extent([g], hem + 0.02, s_, s_ * LEG_X)
            V += [(s_ * 0.115 * hip, tcy, 0.8), (s_ * (LEG_X + 0.012), kcy, hem - 0.04)]
            R_ += [(tx * loose * 1.1 + 0.014, ty * loose * 1.1 + 0.014), (kx * loose * 1.2 + 0.016, ky * loose * 1.2 + 0.016)]
            n = len(V)
            E += [(1, n - 2), (n - 2, n - 1)]
        me = bpy.data.meshes.new('bermuda_skin')
        me.from_pydata(V, E, [])
        sk = bpy.data.objects.new('bermuda_skin', me)
        COLL.objects.link(sk)
        sk.modifiers.new('skin', 'SKIN')
        if not me.skin_vertices:
            me.skin_vertices.new()
        for k, r in enumerate(R_):
            me.skin_vertices[0].data[k].radius = r
            me.skin_vertices[0].data[k].use_root = (k == 0)
        sub = sk.modifiers.new('sub', 'SUBSURF')
        sub.levels = 2
        dg = bpy.context.evaluated_depsgraph_get()
        me2 = bpy.data.meshes.new_from_object(sk.evaluated_get(dg))
        bpy.data.objects.remove(sk)
        bm = bmesh.new()
        bm.from_mesh(me2)
        bpy.data.meshes.remove(me2)
        for z0, keep_up in ((top, False), (hem, True)):
            geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, z0), plane_no=(0, 0, 1))
            dead = [f for f in bm.faces if (f.calc_center_median().z < z0) == keep_up]
            bmesh.ops.delete(bm, geom=dead, context='FACES')
        bm.normal_update()
    if bm is not None:
        shorts = obj_from_bm(c['id'] + '_bermuda', bm, m_shorts)
    base = hexcol(c['shorts'])
    darker = mixc(base, (0, 0, 0, 1), 0.25)
    prints = [hexcol(x) for x in c.get('shorts_print', ())]
    rnd = random.Random(9)
    leaves = []
    for _ in range(90 if prints else 0):
        p = Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.2, 0.2), rnd.uniform(hem, top)))
        ang = rnd.uniform(0, math.pi)
        leaves.append((p, Vector((math.cos(ang), 0, math.sin(ang))), rnd.randrange(len(prints))))

    def fn(v):
        p = v.co
        col = base
        if p.z > top - 0.035 or p.z < hem + 0.02:
            col = mixc(base, darker, 0.6)  # cós e barra
        for q, ax, k in leaves:
            d = p - q
            along = d.dot(ax)
            perp = (d - ax * along).length
            dd = math.hypot(along / 0.085, perp / 0.028)  # folha alongada
            if dd < 1.0:
                col = mixc(col, prints[k], sstep(1.0, 0.7, dd))
        return col
    set_vcol(shorts, fn)
    out.append(shorts)
    if c.get('drawstring'):
        m_d = mat('cordao', '#f3f1ea', 0.8)
        for s in (1, -1):
            out.append(ring('cordao', 0.0045, 0.93, 1.03, (s * 0.02, -0.142 * td - 0.01), m_d, seg=8))
    return out


# ---------------------------------------------------------------------------
# Cabeça e rosto
# ---------------------------------------------------------------------------
class Surf:
    """raycast na cabeça para colar traços do rosto"""

    def __init__(self, obj):
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        self.bvh = BVHTree.FromBMesh(bm)
        bm.free()

    def front(self, x, z):
        hit = self.bvh.ray_cast(Vector((x, -1.0, z)), Vector((0, 1, 0)))
        if hit[0] is None:
            return Vector((x, -0.15, z)), Vector((0, -1, 0))
        return hit[0], hit[1]

    def radial(self, origin, d):
        d = Vector(d).normalized()
        hit = self.bvh.ray_cast(Vector(origin) + d * 1.0, -d)
        return (hit[0], hit[1]) if hit[0] is not None else (None, None)


def build_head(c):
    parts = []
    m_skin = skin_material(c)
    face = c['face']
    fw = {'jovem': 1.0, 'maduro': 1.0, 'feminino': 0.93, 'redondo': 1.12}[face]
    hz = HEAD_Z - HEAD_DROP
    h = MB(0.0065)
    h.ell((0, 0.015, hz + 0.035), (0.175 * fw, 0.19, 0.2))  # crânio
    h.ell((0, -0.025, hz - 0.07), (0.145 * fw * (1.08 if face == 'redondo' else 1), 0.15, 0.125))  # mandíbula
    for s in (1, -1):
        h.ball((s * 0.085 * fw, -0.095, hz - 0.02), 0.056 * (1.2 if face == 'redondo' else 1))  # maçãs do rosto
        h.ball((s * 0.08 * fw, -0.055, hz - 0.125), 0.048 * (1.2 if face == 'redondo' else (0.85 if face == 'feminino' else 1)))  # ângulo da mandíbula
    chin_r = 0.044 if face != 'feminino' else 0.036
    h.ball((0, -0.12, hz - 0.155 - (0.008 if face == 'maduro' else 0)), chin_r)  # queixo
    h.ell((0, -0.135, hz + 0.07), (0.12 * fw, 0.05, 0.04))  # testa / arco das sobrancelhas
    big = c.get('big_nose')
    nr = 0.03 if big else (0.02 if face == 'feminino' else 0.024)
    h.cap((0, -0.16, hz + 0.02), (0, -0.19 - (0.012 if big else 0), hz - 0.035), nr * 0.75)  # dorso do nariz
    h.ball((0, -0.195 - (0.015 if big else 0), hz - 0.04), nr)  # ponta do nariz
    for s in (1, -1):
        h.ball((s * nr * 0.9, -0.18 - (0.01 if big else 0), hz - 0.048), nr * 0.62)  # asas do nariz
    head = h.to_obj(c['id'] + '_cabeca', m_skin, smooth_iters=1, decimate=0.4)
    parts.append(head)
    S = Surf(head)
    ez_ = hz + 0.022
    pr, _ = S.radial((0, 0.0, ez_), (1, 0, 0))
    chin_z = min(v.co.z for v in head.data.vertices if v.co.y < -0.06 and abs(v.co.x) < 0.04)
    HEAD_MEAS[c['id']] = (abs(pr.x) if pr else 0.17 * fw, chin_z, ez_)
    sp = ART_FACE.get(c['id'])
    if c.get('art') and sp and 'hair' in sp:
        cy = (sp['eyes'][0][1] + sp['eyes'][1][1]) / 2
        sz = (ez_ - chin_z) / (sp['chin'] - cy)
        c['hairline'] = ez_ + (cy - sp['hair']) * sz - hz  # acima do centro da cabeça
        art = load_art(c)
        if art:
            art_mapping(c, art)
    if c.get('art'):
        # o rosto vem pintado da arte: só orelhas e cabelo em 3D
        for s in (1, -1):
            e = MB(0.005)
            p, n = S.radial((0, 0.0, hz - 0.005), (s, 0.05, 0))
            p = p or Vector((s * 0.17, 0, hz))
            e.ell(p + Vector((s * 0.008, 0.01, 0)), (0.018, 0.035, 0.052), rot=Quaternion((0, 0, 1), s * 0.35))
            e.ball(p + Vector((s * 0.004, 0.01, -0.035)), 0.017)
            parts.append(e.to_obj('orelha', m_skin, decimate=0.25))
        art = _ART.get(c['id'])
        if art and c['id'] in ART_HAIR:
            parts += build_art_hair(c, head, S, art)
        else:
            parts += build_hair(c, head, S)
        return parts

    # orelhas
    for s in (1, -1):
        e = MB(0.005)
        p, n = S.radial((0, 0.0, hz - 0.005), (s, 0.05, 0))
        p = p or Vector((s * 0.17, 0, hz))
        e.ell(p + Vector((s * 0.008, 0.01, 0)), (0.018, 0.035, 0.052), rot=Quaternion((0, 0, 1), s * 0.35))
        e.ball(p + Vector((s * 0.004, 0.01, -0.035)), 0.017)
        parts.append(e.to_obj('orelha', m_skin, decimate=0.25))
    # narinas
    m_dark = mat('narina', '#3a1d14', 0.8)
    for s in (1, -1):
        p, n = S.front(s * nr * 0.55, hz - 0.058)
        parts.append(sphere('narina', 0.007, p + Vector((0, 0.003, 0.004)), m_dark, scale=(1.2, 1, 0.6), seg=10))

    # ---- olhos (grandes, estilo animação), pálpebra superior, cílios
    m_white = mat('olho_branco', '#f6f3ec', 0.25)
    m_iris = mat(c['id'] + '_iris', c['eye'], 0.3)
    m_pupil = mat('pupila', '#0a0605', 0.2)
    m_hl = mat('brilho', '#ffffff', 0.05)
    er = 0.035 if face != 'feminino' else 0.036
    ex, ez = 0.066 * fw, hz + 0.022
    for s in (1, -1):
        p, n = S.front(s * ex, ez)
        ctr = p - n * er * 0.45
        parts.append(sphere('olho', er, ctr, m_white, seg=20))
        gaze = (n * 0.4 + Vector((0, -1, 0))).normalized()
        q = look_quat(gaze)
        parts.append(sphere('iris', er * 0.66, ctr + gaze * er * 0.86, m_iris, scale=(1, 1, 0.35), rot=q, seg=18))
        parts.append(sphere('pupila', er * 0.32, ctr + gaze * er * 0.96, m_pupil, scale=(1, 1, 0.3), rot=q, seg=12))
        parts.append(sphere('brilho', er * 0.13, ctr + gaze * er * 1.0 + Vector((s * er * 0.2, 0, er * 0.25)), m_hl, seg=8))
        # pálpebra superior (pele) cobrindo o alto do olho
        lid_tilt = Quaternion((0, 1, 0), -s * 0.12) @ Quaternion((1, 0, 0), -0.25)
        parts.append(sphere('palpebra', er * 1.1, ctr, m_skin, rot=lid_tilt, seg=20, keep=((0, 0, 1), er * 0.5)))
        if face == 'feminino':
            m_l = mat('cilios', '#120c0a', 0.5)
            parts.append(sphere('cilios', er * 1.14, ctr, m_l, scale=(1.06, 1, 0.25), rot=lid_tilt, seg=20,
                                keep=((0, -1, 0.15), er * 0.55)))
        if face == 'maduro':
            parts.append(sphere('olheira', er * 0.95, ctr + Vector((0, -0.004, -er * 0.55)), m_skin, scale=(1.1, 0.7, 0.45), seg=14))

    # ---- sobrancelhas: arco de elipsoides colados na testa
    m_brow = mat(c['id'] + '_sobrancelha', c['brow'], 0.9)
    thick = {'jovem': 0.011, 'maduro': 0.012, 'feminino': 0.0065, 'redondo': 0.012}[face]
    arch = 0.012 if face == 'feminino' else 0.006
    for s in (1, -1):
        for k in range(6):
            t = k / 5 * 2 - 1  # -1 (dentro) .. 1 (fora)
            x = s * (ex + t * 0.033)
            z = ez + er + 0.024 + arch * (1 - t * t) - (0.006 * t if face == 'feminino' else -0.002 * t)
            p, n = S.front(x, z)
            w = thick * (1.15 - 0.35 * max(0, t))
            parts.append(sphere('sobrancelha', 1.0, p + n * 0.002, m_brow, scale=(0.014, w * 0.9, w), rot=look_quat(n), seg=10))

    # ---- boca
    mz = hz - 0.095
    p, n = S.front(0, mz)
    if c['smile'] == 'aberto':
        mw = 0.066 * fw
        curve = 0.5 if face != 'maduro' else 0.42

        def bend(co, k=curve):
            return Vector((co.x, co.y + 0.35 * co.x * co.x / mw, co.z + k * co.x * co.x / mw))
        base_p = p + Vector((0, 0.005, 0.004))
        m_lip = mat(c['id'] + '_labio', c.get('lip', '#8a4a38'), 0.5)
        parts.append(sphere('labio', mw * 1.1, base_p + Vector((0, 0.005, 0.0)), m_lip, scale=(1, 0.32, 0.5), seg=24,
                            keep=((0, 0, -1), -0.004), bend=bend))
        parts.append(sphere('boca', mw, base_p + Vector((0, -0.004, 0)), mat('boca', '#3d0f12', 0.6), scale=(1, 0.32, 0.45), seg=24,
                            keep=((0, 0, -1), 0.0), bend=bend))
        parts.append(sphere('dentes', mw * 0.9, base_p + Vector((0, -0.008, -0.001)), mat('dentes', '#fbfaf4', 0.3), scale=(1, 0.3, 0.22),
                            seg=24, keep=((0, 0, -1), 0.0), bend=bend))
        parts.append(sphere('lingua', mw * 0.5, base_p + Vector((0, -0.003, -mw * 0.28)), mat('lingua', '#b5545a', 0.5), scale=(1, 0.3, 0.3), seg=14))
    else:
        mw = 0.042

        def bend(co):
            return Vector((co.x, co.y + 0.35 * co.x * co.x / mw, co.z + 0.35 * co.x * co.x / mw))
        m_l = mat(c['id'] + '_labios', c.get('lips', '#a45a4c'), 0.4)
        parts.append(sphere('labio_sup', mw, p + Vector((0, 0.002, 0.008)), m_l, scale=(1, 0.3, 0.26), seg=20, bend=bend))
        parts.append(sphere('labio_inf', mw * 0.9, p + Vector((0, 0.0, -0.008)), m_l, scale=(1, 0.36, 0.3), seg=20, bend=bend))
        parts.append(sphere('linha_boca', mw * 0.95, p + Vector((0, -0.004, 0.0)), mat('boca', '#3d0f12', 0.6), scale=(1, 0.1, 0.06), seg=16, bend=bend))
    if face == 'maduro':
        m_r = mat(c['id'] + '_ruga', '#9c6a4b', 0.8)
        for s in (1, -1):
            for k in range(4):
                pp, nn = S.front(s * (0.06 + k * 0.006), mz + 0.03 - k * 0.018)
                parts.append(sphere('ruga', 0.004, pp, m_r, scale=(1, 0.6, 2.2), seg=8))

    # ---- barba / bigode
    if c.get('mustache'):
        m_m = mat(c['id'] + '_bigode', c['mustache'], 0.9)
        for k in range(9):
            t = k / 8 * 2 - 1
            pp, nn = S.front(t * 0.062, mz + 0.03 - 0.022 * t * t)
            w = 0.017 * (1 - 0.45 * abs(t)) + 0.006
            parts.append(sphere('bigode', 1.0, pp + nn * 0.004, m_m, scale=(0.016, w, w * 0.8), rot=look_quat(nn), seg=10))
    if c.get('goatee'):
        m_g = mat(c['id'] + '_cavanhaque', c['goatee'], 0.9)
        for k in range(7):
            t = k / 6 * 2 - 1
            pp, nn = S.front(t * 0.022, mz - 0.055 - 0.008 * (1 - t * t))
            parts.append(sphere('cavanhaque', 1.0, pp + nn * 0.002, m_g, scale=(0.01, 0.016, 0.005), rot=look_quat(nn), seg=10))
        for k in range(3):
            pp, nn = S.front(0, mz - 0.03 - k * 0.01)
            parts.append(sphere('cavanhaque', 1.0, pp + nn * 0.002, m_g, scale=(0.008, 0.008, 0.004), rot=look_quat(nn), seg=8))
        for s in (1, -1):
            for k in range(4):
                t = k / 3
                pp, nn = S.front(s * (0.01 + t * 0.04), mz + 0.026 - 0.012 * t)
                parts.append(sphere('bigodinho', 1.0, pp + nn * 0.002, m_g, scale=(0.012, 0.005, 0.005), rot=look_quat(nn), seg=8))

    parts += build_hair(c, head, S)
    return parts


def hairline_ok(p, front_z, side_z, back_z):
    """acima da linha do cabelo? (frente -y, costas +y)"""
    if p.y < 0:
        lim = side_z + (front_z - side_z) * min(1.0, -p.y / 0.16)
    else:
        lim = side_z + (back_z - side_z) * min(1.0, p.y / 0.17)
    return p.z > HEAD_Z - HEAD_DROP + lim


def build_hair(c, head, S):
    parts = []
    HZ = HEAD_Z - HEAD_DROP
    kind = c['hair']
    hc, hc2 = hexcol(c['hair_color']), hexcol(c['hair_color2'])
    m_hair = vcol_material(c['id'] + '_cabelo', 0.85)
    rnd = random.Random(sum(map(ord, c['id'])))
    fz, sz, bz, th = {
        'platinado': (0.085, 0.03, -0.09, 0.016),
        'grisalho': (0.105, 0.025, -0.1, 0.013),
        'cacheado': (0.09, 0.03, -0.11, 0.012),
        'rabo': (0.085, 0.045, -0.13, 0.012),
        'afro': (0.07, 0.0, -0.14, 0.03),
    }[kind]
    if c.get('hairline') is not None:
        fz = c['hairline'] + 0.01
    cap = shell(head, lambda p: hairline_ok(p, fz, sz, bz), th, c['id'] + '_cabelo', m_hair)
    set_vcol(cap, lambda v: mixc(hc, hc2, rnd.random() * 0.6))
    parts.append(cap)

    verts_top = [v.co.copy() for v in cap.data.vertices]
    normals = [v.normal.copy() for v in cap.data.vertices]
    m_solid = mat(c['id'] + '_cabelo_s', c['hair_color'], 0.85)
    m_solid2 = mat(c['id'] + '_cabelo_s2', c['hair_color2'], 0.85)

    hcenter = Vector((0, 0.01, HZ + 0.02))
    if kind == 'platinado':
        # topete platinado: mechas curtas espetadas para cima/frente, laterais rentes
        def mk(p, n, d):
            if p.z < HZ + 0.075 or (p.y < -0.12 and p.z < HZ + 0.11):
                return []
            if not hairline_ok(p, fz + 0.01, sz, bz):
                return []
            front = sstep(0.0, 0.16, -p.y)
            ax = (n * 0.5 + Vector((0, 0.25 - 0.3 * front, 0.85))).normalized()
            ln = 0.06 + 0.035 * front + rnd.uniform(-0.008, 0.01)
            return [(p + ax * ln * 0.25, (0.04, 0.032, ln), ax)]
        parts.append(hair_clumps(S, hcenter, fib_dirs(150, 0.1), mk, m_solid, base=(lambda p: hairline_ok(p, fz, sz, bz), 0.02)))
    elif kind == 'cacheado':
        cand = [(p, n) for p, n in zip(verts_top, normals) if p.z > HZ + 0.04]
        rnd.shuffle(cand)
        for p, n in cand[:380]:
            parts.append(ico('cacho', rnd.uniform(0.013, 0.019), p + n * 0.006, m_solid if rnd.random() < 0.7 else m_solid2, sub=1))
    elif kind == 'grisalho':
        # penteado para trás: mechas deitadas no topo, têmporas mais claras
        def comb(v):
            side = sstep(0.1, 0.15, abs(v.co.x))
            return mixc(hc, hc2, 0.15 + 0.6 * side)
        set_vcol(cap, comb)

        def mk(p, n, d):
            if p.z < HZ + 0.1 or p.y > 0.12:
                return []
            back = Vector((0, 1, 0))
            tang = (back - n * back.dot(n)).normalized()
            ax = (tang * 0.85 + n * 0.15).normalized()
            return [(p + n * 0.008, (0.032, 0.016, 0.055), ax)]
        parts.append(hair_clumps(S, hcenter, fib_dirs(160, 0.25), mk, m_solid, base=(lambda p: hairline_ok(p, fz, sz, bz), 0.012)))
    elif kind == 'rabo':
        # cabelo puxado para trás (volume liso no topo) + rabo de cavalo alto
        def mk(p, n, d):
            if p.z < HZ + 0.07 or (p.y < -0.13 and p.z < HZ + 0.12):
                return []
            to_tail = (Vector((0, 0.17, HZ + 0.14)) - p)
            tang = (to_tail - n * to_tail.dot(n)).normalized()
            return [(p + n * 0.006, (0.034, 0.015, 0.06), (tang * 0.9 + n * 0.1).normalized())]
        parts.append(hair_clumps(S, hcenter, fib_dirs(160, 0.1), mk, m_solid, base=(lambda p: hairline_ok(p, fz, sz, bz), 0.016)))
        base = Vector((0, 0.17, HZ + 0.14))
        tie = ring('elastico', 0.032, -0.012, 0.012, (0, 0), mat('elastico', '#6d6a3c', 0.6), seg=16, rot=Quaternion((1, 0, 0), 1.0))
        tie.location = base
        parts.append(tie)
        for k in range(14):
            t = k / 13
            p = Vector((0.03 * math.sin(t * 2.4), 0.19 + 0.13 * math.sin(t * 1.7), HZ + 0.15 - 0.5 * t))
            r = 0.045 * (1 - 0.75 * t) + 0.01
            parts.append(sphere('rabo', r, p, m_solid if k % 2 else m_solid2, scale=(1.0, 0.9, 1.3), seg=14))
        for s in (1, -1):
            p, n = S.radial((0, -0.02, HZ + 0.06), (s, -0.4, 0))
            if p:
                parts.append(sphere('mecha_lado', 1.0, p + n * 0.012, m_solid, scale=(0.012, 0.016, 0.06),
                                    rot=Quaternion((0, 1, 0), -s * 0.25), seg=10))
    elif kind == 'afro':
        center = Vector((0, 0.035, HZ + 0.06))
        ar = Vector((0.27, 0.27, 0.25))
        n = 0
        tries = 0
        while n < 520 and tries < 9000:
            tries += 1
            u = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
            if u.length > 1 or u.length < 0.72:
                continue
            p = center + Vector((u.x * ar.x, u.y * ar.y, u.z * ar.z))
            if p.y < -0.06 and p.z < HZ + 0.12 and abs(p.x) < 0.2:
                continue  # rosto
            if p.y < 0.0 and p.z < HZ - 0.02:
                continue
            if p.z < HZ - 0.16:
                continue
            hb0 = HZ + (c['hairline'] - 0.06 if c.get('hairline') is not None else 0.06)
            if p.y < 0.02 and hb0 < p.z < hb0 + 0.1:
                continue  # faixa visível
            parts.append(ico('cacho', rnd.uniform(0.028, 0.044), p, m_solid if rnd.random() < 0.7 else m_solid2, sub=1))
            n += 1
        b0 = HZ + (c['hairline'] - 0.045 if c.get('hairline') is not None else 0.07)
        parts.append(fitted_band(S, b0, b0 + 0.072, 0.042, mat(c['id'] + '_faixa', c['headband'], 0.75), tilt=-0.22))
    return parts


def build_art_hair(c, head, S, art):
    """Cabelo com a silhueta da arte: para cada altura mede a largura do cabelo contra o céu
    e monta um anel de metaballs (contorna a cabeça por trás e pelos lados; não cobre o rosto)."""
    import numpy as np
    parts = []
    cfg = ART_HAIR[c['id']]
    HZ = HEAD_Z - HEAD_DROP
    hc, hc2 = hexcol(c['hair_color']), hexcol(c['hair_color2'])
    m_hair = vcol_material(c['id'] + '_cabelo', 0.85)
    m_solid = mat(c['id'] + '_cabelo_s', c['hair_color'], 0.85)
    rnd = random.Random(sum(map(ord, c['id'])) + 5)
    hl = c.get('hairline', 0.09)
    # couro cabeludo coberto (casca fina rente à cabeça)
    cap = shell(head, lambda p: hairline_ok(p, hl + 0.01, 0.03, -0.11), 0.01, c['id'] + '_cabelo', m_hair)
    set_vcol(cap, lambda v: mixc(hc, hc2, rnd.random() * 0.5))
    parts.append(cap)

    alpha = art['alpha']
    H, W = alpha.shape
    cx, cy, sx, sz, ez = art['cx'], art['cy'], art['sx'], art['sz'], art['ez']
    hw = HEAD_MEAS[c['id']][0]
    hairline_z = HZ + hl

    def row_extent(z):
        v = cy - (z - ez) / sz  # linha na arte (de cima para baixo)
        row = int(round(H - 1 - v))  # alfa guardado de baixo para cima
        if row < 0 or row >= H:
            return None
        a = alpha[row]
        uc = int(round(cx))
        lim = int(cfg.get('clamp', 9) * hw / sx)
        if a[uc] < 0.5:
            # linha acima da cabeça: procura cabelo perto do centro
            idx = np.nonzero(a[max(0, uc - lim):uc + lim] > 0.5)[0]
            if len(idx) == 0:
                return None
            uc = max(0, uc - lim) + int(idx[len(idx) // 2])
        ul = uc
        gap = 0
        while ul > 1 and ul > cx - lim:
            if a[ul - 1] > 0.5:
                gap = 0
            else:
                gap += 1
                if gap > 6:
                    break
            ul -= 1
        ur = uc
        gap = 0
        while ur < W - 2 and ur < cx + lim:
            if a[ur + 1] > 0.5:
                gap = 0
            else:
                gap += 1
                if gap > 6:
                    break
            ur += 1
        return (ul - cx) * sx, (ur - cx) * sx

    # topo do cabelo na arte, limitado a uma altura acima do topo real da cabeça
    # (evita confundir nuvens/fundo da arte com cabelo)
    ptop, _ = S.radial((0, 0.015, HZ), (0, 0, 1))
    head_top = ptop.z if ptop else HZ + 0.22
    z_cap = head_top + (0.2 if cfg.get('wide') else 0.085)
    z_top = ez + 0.05
    prev = None
    for k in range(400):
        z = ez + 0.05 + k * 0.004
        ext = row_extent(z)
        if ext is None or z > z_cap:
            break
        if prev and (ext[1] < prev[0] or ext[0] > prev[1]):
            break  # linha não encosta na de baixo: não é o mesmo cabelo
        prev = ext
        z_top = z
    z_bot = ez + cfg['bottom']
    rb = 0.032
    m = MB(0.009)
    z = z_top - rb * 0.4
    rows = 0
    while z > z_bot:
        ext = row_extent(z)
        if ext:
            xl, xr = ext
            # contorno da cabeça nesta altura (raycast): o cabelo abraça a cabeça
            pf, _ = S.radial((0, 0.015, z), (0, -1, 0))
            pb, _ = S.radial((0, 0.015, z), (0, 1, 0))
            pl, _ = S.radial((0, 0.015, z), (-1, 0, 0))
            pr_, _ = S.radial((0, 0.015, z), (1, 0, 0))
            thick = 0.014
            if pf and pb and pl and pr_:
                head_a = (pr_.x - pl.x) / 2
                head_b = (pb.y - pf.y) / 2
                yc = (pb.y + pf.y) / 2
            else:
                head_a, head_b, yc = 0.0, 0.0, 0.02
            sil_a = (xr - xl) / 2
            if z < hairline_z and not cfg.get('wide'):
                sil_a = min(sil_a, head_a + 0.012)  # laterais curtas e rentes
            extra = max(0.0, sil_a - head_a)
            a_ = max(head_a + thick, sil_a) - rb * 0.5
            b_ = head_b + thick + extra * (0.9 if cfg.get('wide') else 0.5) - rb * 0.5
            x0 = (xl + xr) / 2 if extra > 0.02 else 0.0
            if a_ < 0.03 or b_ < 0.03:
                z -= 0.016
                continue
            n = max(10, int(2 * math.pi * max(a_, b_) / 0.02))
            near_brow = z < hairline_z + 0.07
            for k in range(n):
                t = k / n * 2 * math.pi
                x = x0 + a_ * math.cos(t)
                bb = b_
                if math.sin(t) < 0 and near_brow and cfg.get('wide'):
                    bb = head_b + thick + extra * 0.25 - rb * 0.5  # frente rente perto da testa
                y = yc + bb * math.sin(t)
                # abaixo da linha do cabelo não passa na frente do rosto
                if z < hairline_z + rb * 0.9 and y < yc - 0.2 * b_ and abs(x) < hw * 0.92:
                    continue
                m.ball((x, y, z), rb)
                if cfg['extra'] == 'cachos' and rnd.random() < 0.35:
                    d = Vector((x - x0, y - yc, 0)).normalized()
                    m.ball((x + d.x * 0.02, y + d.y * 0.02, z + rnd.uniform(-0.012, 0.012)), rnd.uniform(0.022, 0.032))
            rows += 1
        z -= 0.016
    # tampa do topo
    ext = row_extent(z_top - 0.01)
    if ext:
        m.ell(((ext[0] + ext[1]) / 2, 0.02, z_top - 0.03), (max(0.04, (ext[1] - ext[0]) / 2 - 0.02), 0.14, 0.03))
    parts.append(m.to_obj(c['id'] + '_cabelo_massa', m_solid, smooth_iters=1, decimate=0.35))

    if cfg['extra'] == 'rabo':
        # rabo de cavalo liso (metaball) seguindo o caminho desenhado na arte, com mechas
        pts = cfg['tail']
        P = []
        for k, (u, v) in enumerate(pts):
            t = k / (len(pts) - 1)
            P.append((Vector(((u - cx) * sx, 0.13 - 0.085 * t, ez - (v - cy) * sz)), t))
        tail = MB(0.007)
        for (a, ta), (b, tb) in zip(P[:-1], P[1:]):
            ra = 0.036 * (1 - 0.6 * ta) + 0.008
            rb2 = 0.036 * (1 - 0.6 * tb) + 0.008
            tail.cap(a, b, (ra + rb2) / 2)
            for j in (-1, 1):  # mechas laterais que se abrem na ponta
                off = Vector((j * 0.012 * (1 + 2 * tb), j * 0.008, 0))
                tail.cap(a + off * 0.5, b + off, (ra + rb2) / 2 * 0.6)
        parts.append(tail.to_obj(c['id'] + '_cabelo_rabo', m_solid, smooth_iters=1, decimate=0.4))
        tie = ring('elastico', 0.026, -0.01, 0.01, (0, 0), mat('elastico', '#6d6a3c', 0.6), seg=16, rot=Quaternion((1, 0, 0), 1.0))
        tie.location = P[0][0]
        parts.append(tie)
    return parts


def fib_dirs(n, zmin=-1.0):
    """direções quase uniformes na esfera (Fibonacci), só com z >= zmin"""
    out = []
    g = math.pi * (3 - math.sqrt(5))
    for k in range(n):
        z = 1 - 2 * (k + 0.5) / n
        if z < zmin:
            continue
        r = math.sqrt(max(0.0, 1 - z * z))
        out.append(Vector((math.cos(g * k) * r, math.sin(g * k) * r, z)))
    return out


def hair_clumps(S, center, dirs, make, material, res=0.006, name='mechas', base=None):
    """massa de cabelo: camada base contínua (bolas densas acima da linha do cabelo,
    base=(keep(p), espessura)) + mechas alongadas na mesma família, tudo fundido.
    make(p, n, d) -> lista de (centro, (sx,sy,sz), direção_do_eixo_z) ou []"""
    m = MB(res)
    if base:
        keep, t = base
        rb = 0.034
        for d in fib_dirs(900, -0.6):
            p, n = S.radial(center, d)
            if p is not None and keep(p):
                m.ball(p + n * (t - rb * 0.55), rb)
    for d in dirs:
        p, n = S.radial(center, d)
        if p is None:
            continue
        for co, size, ax in make(p, n, d):
            m.ell(co, size, rot=look_quat(ax))
    return m.to_obj(name, material, smooth_iters=1, decimate=0.35)


def fitted_band(S, z0, z1, off, material, tilt=0.0, seg=48):
    """faixa (anel) que acompanha a superfície da cabeça"""
    bm = bmesh.new()
    rows = []
    for z in (z0, z1):
        row = []
        for k in range(seg):
            a = k / seg * 2 * math.pi
            d = Vector((math.sin(a), -math.cos(a), 0))
            zz = z + tilt * d.y * 0.25
            p, n = S.radial((0, 0.01, zz), d)
            if p is None:
                p, n = Vector((0, 0.01, zz)) + d * 0.18, d
            row.append(bm.verts.new(p + n * off))
        rows.append(row)
    for k in range(seg):
        bm.faces.new((rows[0][k], rows[0][(k + 1) % seg], rows[1][(k + 1) % seg], rows[1][k]))
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.008)
    bm.normal_update()
    return obj_from_bm('faixa', bm, material)


def build_accessories(c):
    out = []
    m_watch = mat('relogio', '#1c1d20', 0.35)
    m_face = mat('relogio_tela', '#101820', 0.12, 0.3)

    def wrist(i):
        s = 1 if i == 0 else -1
        return s, (s * ARM_X, -0.008)
    if c.get('watch') is not None:
        i = c['watch']
        s, (x, y) = wrist(i)
        out.append((ring('pulseira_relogio', 0.034, WRIST_Z + 0.0, WRIST_Z + 0.026, (x, y), m_watch, seg=18), f'elbow{i}'))
        out.append((sphere('tela', 0.02, (x + s * 0.03, y, WRIST_Z + 0.013), m_face, scale=(0.5, 1.0, 0.85), seg=12), f'elbow{i}'))
    if c.get('bracelet') is not None:
        i = c['bracelet'] if c.get('watch') != c['bracelet'] else 1 - c['bracelet']
        s, (x, y) = wrist(i)
        for k, col in enumerate(('#6b4a2b', '#c9b48a', '#2f6b3a')):
            out.append((ring('pulseira', 0.032, WRIST_Z + 0.004 + k * 0.011, WRIST_Z + 0.01 + k * 0.011, (x, y),
                             mat('pulseira' + col, col, 0.7), seg=14), f'elbow{i}'))
    if c.get('wristband') is not None:
        i = c['wristband']
        s, (x, y) = wrist(i)
        out.append((ring('munhequeira', 0.038, WRIST_Z - 0.005, WRIST_Z + 0.05, (x, y), mat('munhequeira', '#f4f4f2', 0.95), seg=18), f'elbow{i}'))
    if c.get('bandage') is not None:
        i = c['bandage']
        s = 1 if i == 0 else -1
        m_b = mat('atadura', '#efede6', 0.95)
        out.append((ring('atadura', 0.043, 0.055, 0.19, (s * LEG_X, 0.012), m_b, seg=18, r1=0.04), f'knee{i}'))
        out.append((sphere('atadura_pe', 0.05, (s * LEG_X + s * 0.004, -0.035, 0.045), m_b, scale=(0.95, 1.3, 0.6), seg=16), f'foot{i}'))
    if c.get('ankle_support'):
        m_a = mat('tornozeleira', '#1a1a1c', 0.8)
        for i, s in ((0, 1), (1, -1)):
            out.append((ring('tornozeleira', 0.044, 0.045, 0.2, (s * LEG_X, 0.012), m_a, seg=18, r1=0.041), f'knee{i}'))
            out.append((sphere('tornozeleira_pe', 0.05, (s * LEG_X, -0.02, 0.05), m_a, scale=(1.0, 1.05, 0.55), seg=16), f'foot{i}'))
    if c.get('necklace'):
        cols = ['#c0392b', '#f1c40f', '#27ae60', '#e67e22', '#2c3e50', '#ecf0f1']
        for k in range(30):
            a = k / 30 * 2 * math.pi
            p = (math.sin(a) * 0.092, -math.cos(a) * 0.088 + 0.015, 1.655 - 0.04 * max(0.0, -math.cos(a)))
            col = cols[k % len(cols)]
            out.append((ico('micanga', 0.0095, p, mat('micanga' + col, col, 0.4), sub=1), 'chest'))
    return out


# ---------------------------------------------------------------------------
# Pesos, armature, junção, exportação
# ---------------------------------------------------------------------------
def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    return (p - (a + ab * t)).length


def weight_mesh(obj, allowed=None):
    """pesos pela distância aos ossos (suaves nas juntas). allowed: ossos permitidos"""
    names = [n for n in BONE_SEG if n != 'head' and (allowed is None or n in allowed)]
    groups = {n: (obj.vertex_groups.get(n) or obj.vertex_groups.new(name=n)) for n in names}
    for v in obj.data.vertices:
        p = v.co
        ds = []
        for n in names:
            a, b = BONE_SEG[n]
            d = seg_dist(p, a, b)
            if n.startswith('leg') and p.z > 1.0:
                d += 0.3
            if n.startswith('foot') and p.z > 0.12:
                d += 0.3
            if n in ('spine', 'chest', 'hips') and abs(p.x) > 0.3 and p.z > 1.2:
                d += 0.15
            ds.append((d, n))
        ds.sort()
        top = ds[:3]
        dmin = top[0][0]
        soft = 0.05 if (abs(p.x) > 0.2 and p.z > 1.5) else 0.03
        ws = [(math.exp(-(d - dmin) / soft), n) for d, n in top]
        tot = sum(w for w, _ in ws)
        for w, n in ws:
            w /= tot
            if w > 0.02:
                groups[n].add([v.index], w, 'REPLACE')


def assign_bone(obj, bone):
    vg = obj.vertex_groups.new(name=bone)
    vg.add([v.index for v in obj.data.vertices], 1.0, 'REPLACE')


def build_armature(name):
    arm = bpy.data.armatures.new(name + '_rig')
    obj = bpy.data.objects.new(name + '_rig', arm)
    COLL.objects.link(obj)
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
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    o.data.name = name
    return o


def build_character(c):
    global COLL
    art = load_art(c)
    if art:
        c['skin'] = '#%02x%02x%02x' % tuple(int(max(0, min(1, x)) * 255) for x in art['skin_srgb'])
        c['art'] = True
        print('pele da arte', c['id'], c['skin'])
    COLL = bpy.data.collections.new(c['nome'])
    scene.collection.children.link(COLL)
    global LEGS_CUR
    torso, arms, legs = build_body(c)
    LEGS_CUR = legs
    clothes = build_clothes(c, torso, arms)
    body_parts = [torso] + arms + legs + clothes
    hz = HEAD_Z - HEAD_DROP
    for o in [torso] + arms + legs:
        set_vcol(o, lambda v: skin_tint(v.co, hz))
    for o in body_parts:
        if 'Col' not in o.data.color_attributes:
            set_vcol(o)
    weight_mesh(torso, {'hips', 'spine', 'chest', 'neck', 'leg0', 'leg1', 'arm0', 'arm1'})
    for i, a in enumerate(arms):
        weight_mesh(a, {'chest', f'arm{i}', f'elbow{i}'})
    for i, g in enumerate(legs):
        weight_mesh(g, {'hips', f'leg{i}', f'knee{i}', f'foot{i}'})
    for o in clothes:
        if '_manga' in o.name:
            i = int(o.name.split('_manga')[1][0])
            weight_mesh(o, {'chest', f'arm{i}', f'elbow{i}'})
        else:
            weight_mesh(o, {'hips', 'spine', 'chest', 'neck', 'leg0', 'leg1', 'knee0', 'knee1', 'arm0', 'arm1'})
    head_parts = build_head(c)
    for o in head_parts:
        assign_bone(o, 'head')
        if 'Col' not in o.data.color_attributes:
            if o.data.materials and o.data.materials[0].name.endswith('_pele'):
                set_vcol(o, lambda v: skin_tint(v.co, hz))
            else:
                set_vcol(o)
    acc = build_accessories(c)
    for o, b in acc:
        assign_bone(o, b)
        set_vcol(o)
    mesh = join(body_parts + head_parts + [o for o, _ in acc], c['id'])
    texture_character(c, mesh)
    rig = build_armature(c['id'])
    mesh.parent = rig
    mod = mesh.modifiers.new('Armature', 'ARMATURE')
    mod.object = rig
    return rig, mesh


# ---------------------------------------------------------------------------
# Texturas: detalhe procedural (pele, tecido, cabelo) assado num atlas por personagem
# ---------------------------------------------------------------------------
TEX = 2048
AO_TECIDO = None  # cor da regata: o braço em repouso não deixa a sombra dele gravada na lateral
AO_LOIRO = False  # cabelo claro: a sombra nas mechas sai dourada e leve (neutra, virava cinza)
AO_MIN = 0.3  # o quanto a oclusão ambiente assada pode escurecer a cor (0 = até preto)


def _n(nt, kind, **inputs):
    node = nt.nodes.new(kind)
    for k, v in inputs.items():
        node.inputs[k].default_value = v
    return node


def _coords(nt, scale=(1, 1, 1), rot=(0, 0, 0)):
    tc = nt.nodes.new('ShaderNodeTexCoord')
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = scale
    mp.inputs['Rotation'].default_value = rot
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    return mp.outputs['Vector']


def _noise(nt, vec, scale, detail=3.0, rough=0.55):
    nz = _n(nt, 'ShaderNodeTexNoise', Scale=scale, Detail=detail, Roughness=rough)
    nt.links.new(vec, nz.inputs['Vector'])
    return nz.outputs['Fac']


def _wave(nt, vec, scale, axis, distortion=0.0):
    w = nt.nodes.new('ShaderNodeTexWave')
    w.wave_type = 'BANDS'
    w.bands_direction = axis
    w.inputs['Scale'].default_value = scale
    w.inputs['Distortion'].default_value = distortion
    nt.links.new(vec, w.inputs['Vector'])
    return w.outputs['Fac']


def _remap(nt, fac, lo, hi, a=0.0, b=1.0):
    mr = _n(nt, 'ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = a
    mr.inputs['From Max'].default_value = b
    mr.inputs['To Min'].default_value = lo
    mr.inputs['To Max'].default_value = hi
    nt.links.new(fac, mr.inputs['Value'])
    return mr.outputs['Result']


def _mul(nt, a, b):
    m = _n(nt, 'ShaderNodeMath')
    m.operation = 'MULTIPLY'
    nt.links.new(a, m.inputs[0])
    nt.links.new(b, m.inputs[1])
    return m.outputs['Value']


def _tint_base(nt, bsdf, fac):
    """Base Color *= fac (escalar)"""
    sock = bsdf.inputs['Base Color']
    mx = nt.nodes.new('ShaderNodeMix')
    mx.data_type = 'RGBA'
    mx.blend_type = 'MULTIPLY'
    mx.inputs[0].default_value = 1.0
    if sock.links:
        nt.links.new(sock.links[0].from_socket, mx.inputs[6])
    else:
        mx.inputs[6].default_value = sock.default_value[:]
    nt.links.new(fac, mx.inputs[7])
    nt.links.new(mx.outputs[2], sock)


def _bumps(nt, bsdf, layers):
    prev = None
    for h, strength, dist in layers:
        b = _n(nt, 'ShaderNodeBump', Strength=strength, Distance=dist)
        nt.links.new(h, b.inputs['Height'])
        if prev is not None:
            nt.links.new(prev, b.inputs['Normal'])
        prev = b.outputs['Normal']
    if prev is not None:
        nt.links.new(prev, bsdf.inputs['Normal'])


def _ridge(nt, vec, scale, detail=2.0):
    """ruído em cristas (1-|2n-1|): vincos de tecido / rugas"""
    f = _noise(nt, vec, scale, detail, 0.5)
    sub = _n(nt, 'ShaderNodeMath')
    sub.operation = 'SUBTRACT'
    nt.links.new(f, sub.inputs[0])
    sub.inputs[1].default_value = 0.5
    ab = _n(nt, 'ShaderNodeMath')
    ab.operation = 'ABSOLUTE'
    nt.links.new(sub.outputs[0], ab.inputs[0])
    pw = _n(nt, 'ShaderNodeMath')
    pw.operation = 'POWER'
    nt.links.new(ab.outputs[0], pw.inputs[0])
    pw.inputs[1].default_value = 0.6
    inv = _n(nt, 'ShaderNodeMath')
    inv.operation = 'SUBTRACT'
    inv.inputs[0].default_value = 1.0
    nt.links.new(pw.outputs[0], inv.inputs[1])
    return inv.outputs[0]


def add_detail(m):
    """microdetalhe conforme o tipo do material (pelo nome). Escalas em unidades do
    personagem (~2,2 de altura): ruído 250 ≈ 4 mm; onda 100 ≈ 6 mm de período."""
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    if bsdf is None:
        return
    name = m.name
    rough = bsdf.inputs['Roughness']
    if name.endswith('_pele') or name in ('narina',):
        v = _coords(nt)
        _tint_base(nt, bsdf, _remap(nt, _noise(nt, v, 9, 4), 0.86, 1.08))  # variação ampla de tom
        _tint_base(nt, bsdf, _remap(nt, _noise(nt, v, 70, 3), 0.9, 1.05))  # manchas
        _tint_base(nt, bsdf, _remap(nt, _noise(nt, v, 260, 1), 0.94, 1.03))  # poros (cor)
        nt.links.new(_remap(nt, _noise(nt, v, 25, 2), 0.36, 0.62), rough)
        _bumps(nt, bsdf, [(_noise(nt, v, 260, 1), 0.35, 0.002),  # poros
                          (_ridge(nt, v, 60, 2), 0.12, 0.003),  # linhas finas
                          (_noise(nt, v, 14, 2), 0.1, 0.01)])  # irregularidade
    elif name.endswith('_camisa'):
        v = _coords(nt)
        knit = _mul(nt, _wave(nt, v, 95, 'X'), _wave(nt, v, 95, 'Z'))
        vor = _n(nt, 'ShaderNodeTexVoronoi', Scale=150.0)
        nt.links.new(v, vor.inputs['Vector'])
        holes = _remap(nt, vor.outputs['Distance'], 0.7, 1.0, 0.0, 0.3)  # furinhos do dry-fit
        folds = _ridge(nt, _coords(nt, (1.0, 1.0, 3.2)), 2.4, 2)  # vincos horizontais
        _tint_base(nt, bsdf, holes)
        _tint_base(nt, bsdf, _remap(nt, folds, 0.88, 1.03))
        _tint_base(nt, bsdf, _remap(nt, _noise(nt, v, 20, 3), 0.92, 1.05))
        rough.default_value = 0.82
        _bumps(nt, bsdf, [(knit, 0.5, 0.0015), (vor.outputs['Distance'], 0.45, 0.0015), (folds, 0.55, 0.022)])
    elif name.endswith('_lycra'):
        v = _coords(nt)
        knit = _wave(nt, v, 130, 'Z')
        folds = _ridge(nt, _coords(nt, (1.2, 1.2, 2.6)), 2.4, 2)
        _tint_base(nt, bsdf, _remap(nt, folds, 0.86, 1.03))
        _tint_base(nt, bsdf, _remap(nt, _noise(nt, v, 25, 3), 0.94, 1.03))
        rough.default_value = 0.55
        _bumps(nt, bsdf, [(knit, 0.35, 0.001), (folds, 0.5, 0.02)])
    elif name.endswith('_bermuda'):
        v = _coords(nt)
        twill = _wave(nt, v, 110, 'DIAGONAL')
        folds = _ridge(nt, _coords(nt, (1.6, 1.6, 2.4)), 2.4, 2)  # vincos
        _tint_base(nt, bsdf, _remap(nt, twill, 0.9, 1.04))
        _tint_base(nt, bsdf, _remap(nt, folds, 0.86, 1.04))
        _tint_base(nt, bsdf, _remap(nt, _noise(nt, v, 12, 4), 0.85, 1.08))  # desbotado
        rough.default_value = 0.9
        _bumps(nt, bsdf, [(twill, 0.5, 0.0015), (folds, 0.6, 0.025)])
    elif '_cabelo' in name:
        v = _coords(nt, (1, 1, 0.15))  # fios alongados
        strands = _noise(nt, _coords(nt, (220, 220, 30)), 1, 2)
        _tint_base(nt, bsdf, _remap(nt, strands, 0.55, 1.2))
        _tint_base(nt, bsdf, _remap(nt, _noise(nt, _coords(nt), 18, 3), 0.85, 1.1))
        rough.default_value = 0.5
        _bumps(nt, bsdf, [(strands, 0.8, 0.003), (_ridge(nt, _coords(nt, (60, 60, 12)), 1, 2), 0.5, 0.004)])
    elif name.endswith('_faixa') or name.startswith('munhequeira') or name.startswith('tornozeleira'):
        v = _coords(nt)
        loops = _noise(nt, v, 220, 1)
        _tint_base(nt, bsdf, _remap(nt, loops, 0.78, 1.05))
        rough.default_value = 0.95
        _bumps(nt, bsdf, [(loops, 0.8, 0.002)])
    elif name.startswith('atadura'):
        v = _coords(nt)
        gauze = _mul(nt, _wave(nt, v, 80, 'X'), _wave(nt, v, 80, 'Z'))
        _tint_base(nt, bsdf, _remap(nt, gauze, 0.84, 1.0))
        _bumps(nt, bsdf, [(gauze, 0.6, 0.002)])
    elif name.startswith('olho_branco'):
        rough.default_value = 0.08
    elif name.endswith('_iris'):
        v = _coords(nt)
        _tint_base(nt, bsdf, _remap(nt, _noise(nt, v, 300, 2), 0.6, 1.5))
        rough.default_value = 0.1
    elif name.startswith('dentes') or name.startswith('lingua') or 'labio' in name:
        rough.default_value = 0.25
    elif '_bigode' in name or '_cavanhaque' in name or '_sobrancelha' in name:
        v = _coords(nt, (1, 1, 0.3))
        hair = _noise(nt, _coords(nt, (400, 400, 120)), 1, 1)
        _tint_base(nt, bsdf, _remap(nt, hair, 0.6, 1.2))
        rough.default_value = 0.7
        _bumps(nt, bsdf, [(hair, 0.7, 0.0015)])


_ART = {}


def load_art(c):
    """carrega a arte, remove o céu (alfa) e calcula o mapeamento pixel -> modelo"""
    import numpy as np
    if c['id'] in _ART:
        return _ART[c['id']]
    path = os.path.join(REF_DIR, c['id'] + '.jpg')
    spec = ART_FACE.get(c['id'])
    if not spec or not os.path.exists(path):
        _ART[c['id']] = None
        return None
    src = bpy.data.images.load(path)
    W, H = src.size
    px = np.empty(W * H * 4, dtype=np.float32)
    src.pixels.foreach_get(px)
    px = px.reshape(H, W, 4)  # linhas de baixo para cima
    r, g, b = px[..., 0], px[..., 1], px[..., 2]
    sky = (b > r + 0.1) & (b > g + 0.015) & ((r + g + b) / 3 > 0.35)
    alpha = np.where(sky, 0.0, 1.0).astype(np.float32)
    # erosão simples para não puxar halo do fundo
    for _ in range(3):
        a2 = alpha.copy()
        a2[1:, :] = np.minimum(a2[1:, :], alpha[:-1, :]); a2[:-1, :] = np.minimum(a2[:-1, :], alpha[1:, :])
        a2[:, 1:] = np.minimum(a2[:, 1:], alpha[:, :-1]); a2[:, :-1] = np.minimum(a2[:, :-1], alpha[:, 1:])
        alpha = a2
    px[..., 3] = alpha
    img = bpy.data.images.new(c['id'] + '_arte', W, H, alpha=True)
    img.pixels.foreach_set(px.ravel())
    img.pack()
    bpy.data.images.remove(src)
    (lx, ly), (rx, ry) = spec['eyes']
    mx_, my_ = spec['mouth']
    cy = (ly + ry) / 2
    # tom de pele = média das bochechas da arte (evita emenda de cor)
    yy = int(cy + 0.55 * (my_ - cy))
    cheeks = []
    for xx in (int(lx - 0.1 * (rx - lx)), int(rx + 0.1 * (rx - lx))):
        blk = px[H - 1 - (yy + 8):H - 1 - (yy - 8), xx - 8:xx + 8, :3]
        cheeks.append(blk.reshape(-1, 3).mean(axis=0))
    skin_srgb = np.mean(cheeks, axis=0)  # pixels de JPEG já vêm em sRGB
    res = dict(img=img, W=W, H=H, spec=spec, skin_srgb=tuple(float(v) for v in skin_srgb), alpha=alpha)
    _ART[c['id']] = res
    return res


def art_mapping(c, art):
    """encaixa o contorno do rosto da arte no da cabeça 3D (largura na linha dos olhos e queixo)"""
    hw, chin_z, ez = HEAD_MEAS[c['id']]
    sp = art['spec']
    (lx, ly), (rx, ry) = sp['eyes']
    fl, fr = sp['face']
    cy = (ly + ry) / 2
    art.update(cx=(fl + fr) / 2, cy=cy, sx=(2 * hw * 0.94) / (fr - fl), sz=(ez - chin_z) / (sp['chin'] - cy), ez=ez,
               chin=chin_z, hw=hw)
    if c.get('hairline') is not None:
        art['hairline_z'] = HEAD_Z - HEAD_DROP + c['hairline']


def add_art_projection(m, art, hair=False):
    """Base Color = mistura(base atual, arte projetada de frente) — só no rosto, de frente"""
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    if bsdf is None or art is None:
        return
    W, H = art['W'], art['H']
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Object'], sep.inputs['Vector'])
    # u = cx/W + x/(sx*W) ; v = 1 - cy/H + (z - ez)/(sz*H)
    def lin(sock, a, b):
        m1 = _n(nt, 'ShaderNodeMath'); m1.operation = 'MULTIPLY_ADD'
        nt.links.new(sock, m1.inputs[0]); m1.inputs[1].default_value = a; m1.inputs[2].default_value = b
        return m1.outputs[0]
    u = lin(sep.outputs['X'], 1 / (art['sx'] * W), art['cx'] / W)
    v = lin(sep.outputs['Z'], 1 / (art['sz'] * H), 1 - art['cy'] / H - art['ez'] / (art['sz'] * H))
    comb = nt.nodes.new('ShaderNodeCombineXYZ')
    nt.links.new(u, comb.inputs['X']); nt.links.new(v, comb.inputs['Y'])
    it = nt.nodes.new('ShaderNodeTexImage')
    it.image = art['img']
    it.extension = 'CLIP'
    it.interpolation = 'Cubic'
    nt.links.new(comb.outputs['Vector'], it.inputs['Vector'])
    # de frente (normal apontando para -Y) e acima do queixo
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    dot = _n(nt, 'ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'
    nt.links.new(geo.outputs['Normal'], dot.inputs[0]); dot.inputs[1].default_value = (0, -1, 0)
    facing = _remap(nt, dot.outputs['Value'], 0.0, 1.0, 0.3, 0.72)
    below = _remap(nt, sep.outputs['Z'], 0.0, 1.0, art['chin'] - 0.02, art['chin'] + 0.015)  # some no pescoço
    top = art.get('hairline_z', art['ez'] + 0.1)
    if hair:
        # cabelo: acima da linha do cabelo, ou nas laterais (fora da largura do rosto)
        upper = _remap(nt, sep.outputs['Z'], 0.0, 1.0, top - 0.02, top + 0.005)
        ax = _n(nt, 'ShaderNodeMath'); ax.operation = 'ABSOLUTE'
        nt.links.new(sep.outputs['X'], ax.inputs[0])
        side = _remap(nt, ax.outputs[0], 0.0, 1.0, art['hw'] * 0.85, art['hw'] * 1.0)
        mx_ = _n(nt, 'ShaderNodeMath'); mx_.operation = 'MAXIMUM'
        nt.links.new(upper, mx_.inputs[0]); nt.links.new(side, mx_.inputs[1])
        f = _mul(nt, _mul(nt, facing, mx_.outputs[0]), it.outputs['Alpha'])
    else:
        above = _remap(nt, sep.outputs['Z'], 1.0, 0.0, top - 0.015, top + 0.01)  # some na linha do cabelo (cabelo é 3D)
        f = _mul(nt, _mul(nt, _mul(nt, facing, below), above), it.outputs['Alpha'])
    sock = bsdf.inputs['Base Color']
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MIX'
    nt.links.new(f, mx.inputs[0])
    if sock.links:
        nt.links.new(sock.links[0].from_socket, mx.inputs[6])
    else:
        mx.inputs[6].default_value = sock.default_value[:]
    nt.links.new(it.outputs['Color'], mx.inputs[7])
    nt.links.new(mx.outputs[2], sock)


def _unwrap(mesh):
    """UV automático; a cabeça é ampliada antes para ganhar mais pixels de textura"""
    me = mesh.data
    gi = mesh.vertex_groups['head'].index
    hz = HEAD_Z - HEAD_DROP
    c0 = Vector((0, 0, hz))
    big = 1.8
    sel = []
    for v in me.vertices:
        if any(g.group == gi and g.weight > 0.5 for g in v.groups):
            sel.append(v.index)
            v.co = c0 + (v.co - c0) * big
    bpy.ops.object.select_all(action='DESELECT')
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = mesh
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0015, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    for i in sel:
        v = me.vertices[i]
        v.co = c0 + (v.co - c0) / big


def _img(name, size, data=False):
    im = bpy.data.images.new(name, size, size, alpha=False)
    if data:
        im.colorspace_settings.name = 'Non-Color'
    return im


def sem_oclusao(me, ao):
    """tira a oclusão da pele em volta da base do pescoço, onde as duas malhas se cruzam (SEM_AO: z0, z1, raio, y)"""
    import numpy as np
    z0, z1, raio, y = SEM_AO
    uvs, at = me.uv_layers['atlas'].uv, me.attributes.get('pele')
    img = ao.reshape(TEX, TEX, 1)
    for p in me.polygons:
        q = p.center
        if not (z0 < q.z < z1) or math.hypot(q.x, q.y - y) > raio or at is None or at.data[p.index].value != 1:
            continue
        T = np.array([uvs[i].vector[:] for i in p.loop_indices]) * TEX
        for k in range(1, len(T) - 1):
            a, b, c_ = T[0], T[k], T[k + 1]
            lo, hi = np.floor(np.minimum(np.minimum(a, b), c_)).astype(int) - 2, np.ceil(np.maximum(np.maximum(a, b), c_)).astype(int) + 3
            lo, hi = np.maximum(lo, 0), np.minimum(hi, TEX)
            X, Y = np.meshgrid(np.arange(lo[0], hi[0]) + 0.5, np.arange(lo[1], hi[1]) + 0.5)
            dn = (b[0] - a[0]) * (c_[1] - a[1]) - (c_[0] - a[0]) * (b[1] - a[1])
            if abs(dn) < 1e-9:
                continue
            u = ((X - a[0]) * (c_[1] - a[1]) - (c_[0] - a[0]) * (Y - a[1])) / dn
            v = ((b[0] - a[0]) * (Y - a[1]) - (X - a[0]) * (b[1] - a[1])) / dn
            m = (u > -0.15) & (v > -0.15) & (u + v < 1.15)
            img[lo[1]:hi[1], lo[0]:hi[0], 0][m] = 1.0


def texture_character(c, mesh):
    import numpy as np
    me = mesh.data
    art = load_art(c)
    if art:
        art_mapping(c, art)
    for m in me.materials:
        add_detail(m)
        if art and m.name.endswith('_faixa'):
            pass
        elif art and '_cabelo' in m.name:
            if c['id'] in ART_HAIR:
                add_art_projection(m, art, hair=True)
        elif art:
            add_art_projection(m, art)
    _unwrap(mesh)
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.render.bake.margin = 24 if TEX >= 2048 else 12
    targets = {k: _img(f"{c['id']}_{k}", TEX, k != 'cor') for k in ('cor', 'normal', 'rugosidade', 'ao')}
    nodes = []
    for m in me.materials:
        tn = m.node_tree.nodes.new('ShaderNodeTexImage')
        m.node_tree.nodes.active = tn
        nodes.append(tn)
    bpy.ops.object.select_all(action='DESELECT')
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = mesh

    def bake(kind, img, samples, **kw):
        scene.cycles.samples = samples
        for tn in nodes:
            tn.image = img
        bpy.ops.object.bake(type=kind, use_clear=True, **kw)
    bake('DIFFUSE', targets['cor'], 4, pass_filter={'COLOR'})
    bake('NORMAL', targets['normal'], 4, normal_space='TANGENT')
    bake('ROUGHNESS', targets['rugosidade'], 1)
    # sombra só de dobras pequenas: com alcance maior o braço e as coxas em repouso manchavam a roupa
    if scene.world is None:
        scene.world = bpy.data.worlds.new('bake')
    scene.world.light_settings.distance = 0.05
    abre = globals().get('ABRE_POSE')  # sombra assada com braços e pernas abertos: sem mancha fixa na axila
    volta = abre(mesh) if abre else None
    bake('AO', targets['ao'], globals().get('AO_AMOSTRAS', 24))
    if volta:
        volta()
    # oclusão ambiente multiplicada na cor (sombra de contato: cabelo, axilas, dobras)
    n = TEX * TEX * 4
    col = np.empty(n, dtype=np.float32)
    ao = np.empty(n, dtype=np.float32)
    targets['cor'].pixels.foreach_get(col)
    targets['ao'].pixels.foreach_get(ao)
    col = col.reshape(-1, 4)
    ao = ao.reshape(-1, 4)[:, :1]
    if globals().get('SEM_AO'):
        sem_oclusao(me, ao)
    k = np.repeat(AO_MIN + (1 - AO_MIN) * np.clip(ao, 0, 1) ** 1.15, 3, axis=1)
    for cor_ in AO_TECIDO or ():
        ref = np.array([int(cor_.lstrip('#')[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=np.float32)
        croma = lambda q: q / np.maximum(q.sum(axis=1, keepdims=True), 1e-3)
        pano = (np.abs(croma(col[:, :3]) - croma(ref[None, :])).sum(axis=1) < 0.09) & (col[:, :3].max(axis=1) > 0.6 * float(ref.max()))
        print('tecido', c['id'], round(100 * float(pano.mean()), 1), '% do atlas')
        k[pano] = k[pano] ** 0.35
    if AO_LOIRO:
        claro = (col[:, 0] > 0.6) & (col[:, 2] > 0.5 * col[:, 0]) & (col[:, 0] > col[:, 2] * 1.04)
        k[claro] = k[claro] ** np.array([0.22, 0.34, 0.75], dtype=np.float32)
    col[:, :3] *= k
    targets['cor'].pixels.foreach_set(col.ravel())
    for k in ('cor', 'normal', 'rugosidade'):
        targets[k].pack()
    bpy.data.images.remove(targets['ao'])

    # material único com o atlas (cor + normal + rugosidade)
    atlas = bpy.data.materials.new(c['id'] + '_atlas')
    nt = atlas.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    t_col = nt.nodes.new('ShaderNodeTexImage')
    t_col.image = targets['cor']
    nt.links.new(t_col.outputs['Color'], bsdf.inputs['Base Color'])
    t_nrm = nt.nodes.new('ShaderNodeTexImage')
    t_nrm.image = targets['normal']
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(t_nrm.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    t_r = nt.nodes.new('ShaderNodeTexImage')
    t_r.image = targets['rugosidade']
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(t_r.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    bsdf.inputs['Metallic'].default_value = 0.0
    me.materials.clear()
    me.materials.append(atlas)
    for p in me.polygons:
        p.material_index = 0
    if 'Col' in me.color_attributes:
        me.color_attributes.remove(me.color_attributes['Col'])


def export_glb(objs, path):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_skins=True,
                              export_yup=True, export_apply=False, export_animations=False,
                              export_vertex_color='ACTIVE', export_tangents=True,
                              export_image_format='JPEG', export_jpeg_quality=88)


# ---------------------------------------------------------------------------
# Bola: padrão "estrela" azul e amarelo (triângulos azuis ponta a ponta, pentágonos amarelos)
# ---------------------------------------------------------------------------
def build_ball(radius=0.34):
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
        depth = 0.018 * (1 - (s / groove_w) ** 2) if s < groove_w else 0.0
        bump = 0.004 if inner and s > groove_w else 0.0
        v.co = d * radius * (1 - depth + bump)
    me = bpy.data.meshes.new('bola')
    bm.to_mesh(me)
    bm.free()
    Y, Bl, SY, SB = hexcol('#f3cf2b'), hexcol('#2a52b8'), hexcol('#b3901a'), hexcol('#1a2f6e')
    at = me.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='POINT')
    for v in me.vertices:
        blue, s_, _ = classify(v.co.normalized())
        base, seam = (Bl, SB) if blue else (Y, SY)
        at.data[v.index].color = mixc(seam, base, sstep(groove_w * 0.35, groove_w * 1.1, s_))
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(vcol_material('bola', 0.45))
    o = bpy.data.objects.new('bola', me)
    COLL.objects.link(o)
    return o


# ---------------------------------------------------------------------------
built = []
for c in CHARS:
    if ONLY and c['id'] not in ONLY:
        continue
    rig, mesh = build_character(c)
    export_glb([rig, mesh], os.path.join(OUT_MODELS, c['id'] + '.glb'))
    rig.location.x = 50 + 5 * len(built)  # tira do caminho: o bake de AO do próximo não pode ver este
    built.append((c, rig, mesh))
    print('OK personagem', c['id'], len(mesh.data.vertices), 'vértices')

COLL = bpy.data.collections.new('Bola')
scene.collection.children.link(COLL)
ball = build_ball()
if not ONLY:
    export_glb([ball], os.path.join(OUT_MODELS, 'bola.glb'))
    print('OK bola', len(ball.data.vertices), 'vértices')

n_built = len(built)
for k, (c, rig, mesh) in enumerate(built):
    rig.location.x = (k - (n_built - 1) / 2) * 1.1
ball.location = ((n_built + 1) / 2 * 1.1 - 0.2, -0.4, 0.34)


# ---------------------------------------------------------------------------
def setup_render():
    global COLL
    world = bpy.data.worlds.new('ceu')
    scene.world = world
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
    COLL = scene.collection
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=12)
    sand = obj_from_bm('areia', bm, mat('areia', '#e9cf98', 0.95), smooth=False)
    cam_d = bpy.data.cameras.new('camera')
    cam = bpy.data.objects.new('camera', cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.cycles.device = 'CPU'
    scene.view_settings.view_transform = 'AgX'
    return cam, sand


def look_at(obj, target):
    d = Vector(target) - obj.location
    obj.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


def only(mesh_visible):
    for _, b, m in built:
        m.hide_render = m is not mesh_visible
    ball.hide_render = True


if PORTRAITS or RENDER:
    cam, sand = setup_render()

if RENDER:
    scene.render.resolution_x, scene.render.resolution_y = 1600, 900
    cam.data.lens = 50
    cam.location = (0.3, -7.4, 1.6)
    look_at(cam, (0.3, 0, 1.05))
    scene.render.filepath = os.path.join(OUT_RENDERS, 'elenco.png')
    bpy.ops.render.render(write_still=True)
    print('OK render elenco')
    for c, rig, mesh in built:
        only(mesh)
        x = rig.location.x
        scene.render.resolution_x, scene.render.resolution_y = 700, 900
        cam.data.lens = 70
        cam.location = (x + 1.6, -4.3, 1.5)
        look_at(cam, (x, 0, 1.08))
        scene.render.filepath = os.path.join(OUT_RENDERS, c['id'] + '.png')
        bpy.ops.render.render(write_still=True)
        cam.data.lens = 100
        cam.location = (x + 0.45, -2.2, 1.98)
        look_at(cam, (x, 0, 1.92))
        scene.render.resolution_x = scene.render.resolution_y = 600
        scene.render.filepath = os.path.join(OUT_RENDERS, c['id'] + '_rosto.png')
        bpy.ops.render.render(write_still=True)
        print('OK render', c['id'])
    # pose de teste (chapa) para conferir pesos/skinning
    c, rig, mesh = built[0]
    only(mesh)
    pb = rig.pose.bones
    for name, rot in (('leg0', (70, 0, -35)), ('knee0', (-80, 0, 0)), ('spine', (-12, 0, 10)), ('arm1', (0, 0, -60)), ('arm0', (0, 0, 55))):
        pb[name].rotation_mode = 'XYZ'
        pb[name].rotation_euler = tuple(math.radians(a) for a in rot)
    x = rig.location.x
    scene.render.resolution_x, scene.render.resolution_y = 700, 900
    cam.data.lens = 70
    cam.location = (x + 2.6, -3.6, 1.4)
    look_at(cam, (x, 0, 0.95))
    scene.render.filepath = os.path.join(OUT_RENDERS, 'teste_pose.png')
    bpy.ops.render.render(write_still=True)
    for p in pb:
        p.rotation_euler = (0, 0, 0)
    if not ONLY:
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

if PORTRAITS:
    sand.hide_render = True
    scene.render.film_transparent = True
    scene.cycles.samples = 32
    scene.render.resolution_x = scene.render.resolution_y = 320
    for c, rig, mesh in built:
        only(mesh)
        x = rig.location.x
        cam.data.lens = 80
        cam.location = (x + 0.35, -2.6, 1.95)
        look_at(cam, (x, 0, 1.82))
        scene.render.filepath = os.path.join(OUT_PORTRAITS, c['id'] + '.png')
        bpy.ops.render.render(write_still=True)
        print('OK retrato', c['id'])
    sand.hide_render = False
    scene.render.film_transparent = False

for _, b, m in built:
    m.hide_render = False
if not ONLY:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_BLEND, 'personagens.blend'))
print('OK salvo')
