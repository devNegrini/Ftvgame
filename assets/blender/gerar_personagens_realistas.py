"""
Personagens REALISTAS do Futevôlei 3D, a partir de humanos do MPFB2 (MakeHuman, CC0).

Requer o add-on MPFB2 instalado no Blender e os pacotes de assets CC0
(makehuman_system_assets, hair01, skins01) na pasta de dados do MPFB.

Uso:
  flatpak run org.blender.Blender -b --python "$PWD/assets/blender/gerar_personagens_realistas.py" -- "$PWD" [--render] [--so=<id>]

Reaproveita do gerador estilizado (gerar_personagens.py): utilidades, acessórios, bake de
texturas (atlas) e exportação. O esqueleto do jogo (src/game/rig.ts) usa as proporções
abaixo (medidas de um humano MPFB escalado para 2,10 de altura).
"""
import os
import sys
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Quaternion

HERE = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(HERE, 'gerar_personagens.py'), encoding='utf-8').read()
exec(_src.split('\nbuilt = []')[0], globals())  # utilidades do gerador estilizado
_tail = _src.split('\ndef setup_render():')[1].split('\nif PORTRAITS or RENDER:')[0]
exec('def setup_render():' + _tail, globals())  # render / câmera / only()

import addon_utils  # noqa: E402
addon_utils.enable('bl_ext.user_default.mpfb', default_set=False)  # só nesta execução
from bl_ext.user_default.mpfb.services.humanservice import HumanService  # noqa: E402
from bl_ext.user_default.mpfb.services.assetservice import AssetService  # noqa: E402
from bl_ext.user_default.mpfb.services.faceservice import FaceService  # noqa: E402

# ---------------------------------------------------------------------------
# Esqueleto do jogo com proporções reais (manter igual a src/game/rig.ts)
# ---------------------------------------------------------------------------
TARGET_H = 2.10
HIPS_Z = 1.143
SPINE_Z = HIPS_Z + 0.104
CHEST_Z = SPINE_Z + 0.151
NECK_Z = CHEST_Z + 0.416
HEAD_Z = NECK_Z + 0.118
HEAD_DROP = -0.1  # centro do crânio fica ~0,1 acima do pivô do osso da cabeça
LEG_X, HIPJ_Z = 0.133, HIPS_Z - 0.005
THIGH, SHIN = 0.51, 0.546
KNEE_Z = HIPJ_Z - THIGH
ANKLE_Z = KNEE_Z - SHIN
ARM_X, SHOULDER_Z = 0.242, CHEST_Z + 0.29
UPPER, FORE = 0.306, 0.326
ELBOW_Z = SHOULDER_Z - UPPER
WRIST_Z = ELBOW_Z - FORE

BONES = [
    ('root', (0, 0, 0), (0, 0, 0.3), None),
    ('hips', (0, 0, HIPS_Z), (0, 0, SPINE_Z), 'root'),
    ('spine', (0, 0, SPINE_Z), (0, 0, CHEST_Z), 'hips'),
    ('chest', (0, 0, CHEST_Z), (0, 0, NECK_Z), 'spine'),
    ('neck', (0, 0, NECK_Z), (0, 0, HEAD_Z), 'chest'),
    ('head', (0, 0, HEAD_Z), (0, 0, HEAD_Z + 0.25), 'neck'),
]
for i, s in ((0, 1), (1, -1)):
    BONES += [
        (f'leg{i}', (s * LEG_X, 0, HIPJ_Z), (s * LEG_X, 0, KNEE_Z), 'hips'),
        (f'knee{i}', (s * LEG_X, 0, KNEE_Z), (s * LEG_X, 0, ANKLE_Z), f'leg{i}'),
        (f'foot{i}', (s * LEG_X, 0, ANKLE_Z), (s * LEG_X, -0.16, ANKLE_Z), f'knee{i}'),
        (f'arm{i}', (s * ARM_X, 0, SHOULDER_Z), (s * ARM_X, 0, ELBOW_Z), 'chest'),
        (f'elbow{i}', (s * ARM_X, 0, ELBOW_Z), (s * ARM_X, 0, WRIST_Z), f'arm{i}'),
    ]
BONE_SEG = {n: (Vector(h), Vector(t)) for n, h, t, _ in BONES if n != 'root'}
ART_FACE.clear()  # rosto realista do MPFB (sem projeção da arte)

# grupos do MPFB (rig game_engine) -> ossos do jogo ('_l' = esquerda = +X = lado 0)
MAP = {'pelvis': 'hips', 'spine_01': 'spine', 'spine_02': 'spine', 'spine_03': 'chest',
       'clavicle_l': 'chest', 'clavicle_r': 'chest', 'neck_01': 'neck', 'head': 'head'}
for side, i in (('l', 0), ('r', 1)):
    MAP.update({f'thigh_{side}': f'leg{i}', f'calf_{side}': f'knee{i}', f'foot_{side}': f'foot{i}', f'ball_{side}': f'foot{i}',
                f'upperarm_{side}': f'arm{i}', f'lowerarm_{side}': f'elbow{i}', f'hand_{side}': f'elbow{i}'})
    for f in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        for k in (1, 2, 3):
            MAP[f'{f}_0{k}_{side}'] = f'elbow{i}'

# ---------------------------------------------------------------------------
# Elenco (fenótipo MPFB + cores da arte)
# ---------------------------------------------------------------------------
REAL = {
    'bruninho': dict(pheno=dict(gender=1.0, age=0.38, muscle=0.72, weight=0.42, proportions=0.85, height=0.55),
                     race=dict(african=0.45, caucasian=0.45, asian=0.1), hair='short02.mhclo', brows='eyebrow001.mhclo',
                     skins=['young_african_male', 'young_caucasian_male', 'young_caucasian_male2', 'young_asian_male']),
    'zeca': dict(pheno=dict(gender=1.0, age=0.78, muscle=0.5, weight=0.6, proportions=0.55, height=0.5),
                 race=dict(caucasian=0.6, african=0.25, asian=0.15), hair='short01.mhclo', brows='eyebrow003.mhclo',
                 skins=['middleage_caucasian_male', 'middleage_african_male', 'middleage_asian_male', 'old_caucasian_male']),
    'caua': dict(pheno=dict(gender=1.0, age=0.4, muscle=0.7, weight=0.38, proportions=0.85, height=0.55),
                 race=dict(african=0.85, caucasian=0.15, asian=0.0), hair='afro01.mhclo', brows='eyebrow001.mhclo',
                 skins=['young_african_male', 'middleage_african_male']),
    'taina': dict(pheno=dict(gender=0.0, age=0.4, muscle=0.62, weight=0.38, proportions=0.88, height=0.45, cupsize=0.45, firmness=0.7),
                  race=dict(caucasian=0.45, african=0.3, asian=0.25), hair='ponytail01.mhclo', brows='eyebrow011.mhclo',
                  skins=['toigo_light_skin_female_bronze', 'young_caucasian_female', 'young_african_female', 'young_asian_female',
                         'callharvey3d_midtoned_female']),
    'pedrao': dict(pheno=dict(gender=1.0, age=0.55, muscle=0.3, weight=1.0, proportions=0.15, height=0.4),
                   race=dict(caucasian=0.5, african=0.3, asian=0.2), hair='short04.mhclo', brows='eyebrow002.mhclo',
                   skins=['young_caucasian_male', 'young_caucasian_male2', 'middleage_caucasian_male', 'young_african_male']),
}
# sorriso de cada um, como nas artes (ARKit face units do pacote faceunits01)
EXPR = {
    'bruninho': dict(mouthSmileLeft=0.85, mouthSmileRight=0.85, cheekSquintLeft=0.35, cheekSquintRight=0.35,
                     jawOpen=0.12, mouthUpperUpLeft=0.25, mouthUpperUpRight=0.25),
    'zeca': dict(mouthSmileLeft=0.75, mouthSmileRight=0.75, cheekSquintLeft=0.45, cheekSquintRight=0.45,
                 jawOpen=0.1, mouthUpperUpLeft=0.2, mouthUpperUpRight=0.2, eyeSquintLeft=0.2, eyeSquintRight=0.2),
    'caua': dict(mouthSmileLeft=0.9, mouthSmileRight=0.9, cheekSquintLeft=0.3, cheekSquintRight=0.3,
                 jawOpen=0.15, mouthUpperUpLeft=0.3, mouthUpperUpRight=0.3),
    'taina': dict(mouthSmileLeft=0.45, mouthSmileRight=0.45, cheekSquintLeft=0.15, cheekSquintRight=0.15),
    'pedrao': dict(mouthSmileLeft=0.95, mouthSmileRight=0.95, cheekSquintLeft=0.5, cheekSquintRight=0.5,
                   jawOpen=0.22, mouthUpperUpLeft=0.35, mouthUpperUpRight=0.35, eyeSquintLeft=0.25, eyeSquintRight=0.25),
}
HAIR_SCALE = {'caua': 1.32}
# tom de pele medido na bochecha das artes (sRGB)
ART_SKIN = {'bruninho': '#d18a62', 'zeca': '#db926c', 'caua': '#b26b48', 'taina': '#e09164', 'pedrao': '#d48a63'}
# barra da bermuda (acima do joelho, proporção real)
SHORTS_HEM = {'bruninho': KNEE_Z + 0.09, 'zeca': KNEE_Z + 0.08, 'caua': KNEE_Z + 0.1, 'taina': KNEE_Z + 0.3, 'pedrao': KNEE_Z + 0.09}


def srgb_hex_to_lin(h):
    return hexcol(h)[:3]


def mean_texture_color(img):
    import numpy as np
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    sub = px[::97]
    sub = sub[sub[:, 3] > 0.5]
    return sub[:, :3].mean(axis=0)  # sRGB


def pick_skin(c, cfg):
    """escolhe a pele MPFB cuja cor média é mais próxima da arte; devolve (arquivo, fator de correção sRGB)"""
    import numpy as np
    art = np.array([int(ART_SKIN[c['id']].lstrip('#')[i:i + 2], 16) / 255 for i in (0, 2, 4)])
    # as artes são renderizações bem iluminadas: compara com a pele um pouco escurecida
    target = art * 0.78
    best = None
    for name in cfg['skins']:
        mh = AssetService.find_asset_absolute_path(name + '.mhmat', 'skins')
        if not mh:
            continue
        tex = None
        for line in open(mh, encoding='utf-8', errors='ignore'):
            if line.strip().startswith('diffuseTexture'):
                tex = os.path.join(os.path.dirname(mh), os.path.basename(line.split()[1]))
        if not tex or not os.path.exists(tex):
            continue
        img = bpy.data.images.load(tex)
        mean = mean_texture_color(img)
        bpy.data.images.remove(img)
        d = float(np.linalg.norm(mean - target))
        if best is None or d < best[0]:
            best = (d, name, mean)
    if best is None:
        return None, (1, 1, 1)
    d, name, mean = best
    fac = np.clip(target / np.maximum(mean, 1e-3), 0.45, 1.4)
    print('pele', c['id'], name, 'dist', round(d, 3), 'fator', [round(float(x), 2) for x in fac])
    return name + '.mhmat', tuple(float(x) for x in fac)


# ---------------------------------------------------------------------------
def tint_material(m, fac=None, color=None, lum_scale=1.0):
    """fac: multiplica a cor base (pele). color: substitui pela luminância × cor (cabelo)."""
    nt = m.node_tree
    bsdf = next((n for n in nt.nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled'), None)
    if bsdf is None:
        return
    sock = bsdf.inputs['Base Color']
    src = sock.links[0].from_socket if sock.links else None
    if color is not None and src is not None:
        bw = nt.nodes.new('ShaderNodeRGBToBW')
        nt.links.new(src, bw.inputs['Color'])
        mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'
        nt.links.new(bw.outputs['Val'], mul.inputs[0]); mul.inputs[1].default_value = lum_scale
        mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'
        mx.inputs[0].default_value = 1.0
        mx.inputs[6].default_value = hexcol(color)
        nt.links.new(mul.outputs[0], mx.inputs[7])
        nt.links.new(mx.outputs[2], sock)
    elif fac is not None and src is not None:
        mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'
        mx.inputs[0].default_value = 1.0
        nt.links.new(src, mx.inputs[6])
        # o fator está em sRGB; aproximação linear ~ fator^2.2
        mx.inputs[7].default_value = (fac[0] ** 2.2, fac[1] ** 2.2, fac[2] ** 2.2, 1.0)
        nt.links.new(mx.outputs[2], sock)


def tint_image_pixels(m, color, gain=1.0):
    """tinge a textura (luminância × cor), mantendo o alfa — o glTF exporta a imagem já colorida"""
    import numpy as np
    bsdf = next((n for n in m.node_tree.nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled'), None)
    # imagem que alimenta a cor (seguindo os links a partir do Base Color)
    node = None
    stack = [bsdf.inputs['Base Color']] if bsdf else []
    seen = set()
    while stack and node is None:
        sock = stack.pop()
        for lk in sock.links:
            n = lk.from_node
            if n.bl_idname == 'ShaderNodeTexImage' and n.image:
                node = n
                break
            if n.name not in seen:
                seen.add(n.name)
                stack.extend(i for i in n.inputs if i.is_linked)
    if node is None:
        node = next((n for n in m.node_tree.nodes if n.bl_idname == 'ShaderNodeTexImage' and n.image), None)
    if node is None:
        return
    orig = node.image
    w, h = orig.size
    px = np.empty(w * h * 4, dtype=np.float32)
    orig.pixels.foreach_get(px)
    # imagem nova (gerada) com os pixels tingidos: o exportador usa os pixels, não o arquivo original
    img = bpy.data.images.new(orig.name.split('.')[0] + '_tinta_' + color.lstrip('#'), w, h, alpha=True)
    for n in m.node_tree.nodes:  # cor e alfa usam a mesma imagem: troca em todos
        if n.bl_idname == 'ShaderNodeTexImage' and n.image == orig:
            n.image = img
    px = px.reshape(-1, 4)
    lum = 0.3 * px[:, 0] + 0.59 * px[:, 1] + 0.11 * px[:, 2]
    vis = px[:, 3] > 0.3
    mean = float(lum[vis].mean()) if vis.any() else 0.3
    col = np.array([int(color.lstrip('#')[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=np.float32)  # sRGB
    k = np.clip(lum / max(mean, 0.03) * gain, 0, 1.6)[:, None]
    px[:, :3] = np.clip(k * col[None, :], 0, 1)
    img.pixels.foreach_set(px.ravel())
    img.update()


def make_human(c):
    cfg = REAL[c['id']]
    info = HumanService._create_default_human_info_dict()
    info['phenotype'].update(cfg['pheno'])
    info['phenotype']['race'] = cfg['race']
    skin, fac = pick_skin(c, cfg)
    info.update(eyes='high-poly.mhclo', eyebrows=cfg['brows'], eyelashes='eyelashes01.mhclo', hair=cfg['hair'],
                teeth='teeth_base.mhclo' if EXPR.get(c['id'], {}).get('jawOpen') else '',
                skin_mhmat=skin or '', skin_material_type='MAKESKIN', rig='game_engine')
    info['alternative_materials'] = {}
    st = HumanService.get_default_deserialization_settings()
    st['subdiv_levels'] = 0
    base = HumanService.deserialize_from_dict(info, st)
    if EXPR.get(c['id']):
        try:
            FaceService.set_expression(base, EXPR[c['id']])
        except Exception as e:
            print('expressao falhou', c['id'], e)
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE' and o.name.startswith(base.name))
    parts = [o for o in bpy.data.objects if o.type == 'MESH' and (o is base or o.parent in (base, rig))]
    return base, rig, parts, fac


def straighten(rig):
    """pose de repouso do jogo: braços pendentes (5° para fora) e pernas retas"""
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE')
    pbs = rig.pose.bones
    down = Vector((0, 0, -1))

    def aim(name, target):
        pb = pbs[name]
        bpy.context.view_layer.update()
        d = (pb.tail - pb.head).normalized()
        q = d.rotation_difference(target.normalized())
        h = pb.head.copy()
        pb.matrix = Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h) @ pb.matrix
        bpy.context.view_layer.update()
    for side, sx in (('l', 1), ('r', -1)):
        a = math.radians(9)
        arm_dir = Vector((sx * math.sin(a), 0, -math.cos(a)))
        aim(f'upperarm_{side}', arm_dir)
        aim(f'lowerarm_{side}', arm_dir)
        aim(f'hand_{side}', Vector((sx * 0.05, -0.12, -1)))
        aim(f'thigh_{side}', down)
        aim(f'calf_{side}', down)
    bpy.ops.object.mode_set(mode='OBJECT')


def bake_pose(parts, rig):
    """aplica todos os modificadores (armature, máscara de helpers, ajuste de roupas) nas malhas"""
    out = []
    for o in parts:
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.convert(target='MESH')
        o.parent = None
        o.matrix_world = o.matrix_world  # mantém
        out.append(o)
    bpy.data.objects.remove(rig)
    return out


def scale_all(objs, s):
    for o in objs:
        o.data.transform(Matrix.Diagonal((s, s, s, 1)) @ o.matrix_world)
        o.matrix_world = Matrix.Identity(4)


def remap_weights(body):
    """soma os pesos dos ossos MPFB nos ossos do jogo"""
    me = body.data
    names = {vg.index: vg.name for vg in body.vertex_groups}
    acc = [dict() for _ in me.vertices]
    for v in me.vertices:
        for g in v.groups:
            tgt = MAP.get(names.get(g.group, ''))
            if tgt and g.weight > 0:
                acc[v.index][tgt] = acc[v.index].get(tgt, 0.0) + g.weight
    for vg in list(body.vertex_groups):
        body.vertex_groups.remove(vg)
    groups = {n: body.vertex_groups.new(name=n) for n in BONE_SEG}
    for i, d in enumerate(acc):
        tot = sum(d.values())
        if tot <= 0:
            groups['hips'].add([i], 1.0, 'REPLACE')
            continue
        for n, w in d.items():
            groups[n].add([i], w / tot, 'REPLACE')


def dominant_groups(obj):
    """osso dominante de cada vértice"""
    names = {vg.index: vg.name for vg in obj.vertex_groups}
    dom = []
    for v in obj.data.vertices:
        best = max(v.groups, key=lambda g: g.weight, default=None)
        dom.append(names.get(best.group) if best else None)
    return dom


def shell_dom(src, keep, thick, name, material):
    """casca de roupa: faces cujos vértices passam em keep(co, osso_dominante)"""
    dom = dominant_groups(src)
    bm = bmesh.new()
    bm.from_mesh(src.data)
    bm.normal_update()
    dead = [f for f in bm.faces if not all(keep(v.co, dom[v.index]) for v in f.verts)]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * thick
    for _ in range(4):
        border = [v for v in bm.verts if v.is_boundary]
        bmesh.ops.smooth_vert(bm, verts=border, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    return obj_from_bm(name, bm, material)


def shell_torso(src, keep, thick, name, material, hem_z, torso_groups, top_z=None):
    """casca de camisa com barra reta (corte num plano) e o atributo 'tronco' (1 = vértice do
    tronco/quadril, 0 = manga), usado pelo caimento para não mexer nos braços"""
    dom = dominant_groups(src)
    bm = bmesh.new()
    bm.from_mesh(src.data)
    lay = bm.verts.layers.float.new('tronco')
    for v in bm.verts:
        v[lay] = 1.0 if dom[v.index] in torso_groups else 0.0
    bm.normal_update()
    dead = [f for f in bm.faces if not all(keep(v.co, dom[v.index]) for v in f.verts)]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * thick
    # barra reta: corta no plano z = hem_z e descarta o que sobrou embaixo
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, hem_z), plane_no=(0, 0, 1))
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z < hem_z], context='FACES')
    if top_z is not None:  # cós reto
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, top_z), plane_no=(0, 0, 1))
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z > top_z], context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    for _ in range(8):  # cavas e gola sem serrilhado (barra e cós retos ficam como estão)
        border = [v for v in bm.verts if v.is_boundary and v.co.z > hem_z + 0.03 and (top_z is None or v.co.z < top_z - 0.03)]
        bmesh.ops.smooth_vert(bm, verts=border, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    return obj_from_bm(name, bm, material)


def _fold(a, z, n, amp, seed):
    """dobras verticais: soma de senos no ângulo em volta do corpo, com fase que deriva com a altura"""
    return amp * (0.65 * math.sin(a * n + seed + z * 3.0) + 0.35 * math.sin(a * (n * 2 + 1) - seed * 1.7 + z * 5.0))


def drape_shirt(obj, z_top, z_hem, amount=0.85, folds=0.009, n=7, seed=0.0):
    """caimento: abaixo do peito o tecido deixa de abraçar a cintura e cai reto a partir do
    contorno do peito/costas; dobras verticais crescem em direção à barra, que abre um pouco"""
    me = obj.data
    tron = me.attributes.get('tronco')
    vs = me.vertices
    w = [tron.data[i].value if tron else 1.0 for i in range(len(vs))]
    ref = [v.co for i, v in enumerate(vs) if w[i] > 0.5 and abs(v.co.z - z_top) < 0.025]
    if not ref:
        return
    cy = sum(p.y for p in ref) / len(ref)
    bins = 48
    rmax = [0.0] * bins
    for p in ref:
        a = math.atan2(p.y - cy, p.x)
        k = int((a + math.pi) / (2 * math.pi) * bins) % bins
        rmax[k] = max(rmax[k], math.hypot(p.x, p.y - cy))
    for _ in range(2):  # fecha buracos e suaviza a tabela
        rmax = [max(rmax[k], 0.5 * (rmax[k - 1] + rmax[(k + 1) % bins])) for k in range(bins)]
    for i, v in enumerate(vs):
        if w[i] < 0.5 or v.co.z > z_top:
            continue
        t = sstep(z_top, z_hem, v.co.z)
        dx, dy = v.co.x, v.co.y - cy
        r = math.hypot(dx, dy)
        if r < 1e-5:
            continue
        a = math.atan2(dy, dx)
        f = (a + math.pi) / (2 * math.pi) * bins - 0.5
        k0 = int(math.floor(f)) % bins
        fr = f - math.floor(f)
        rr = rmax[k0] * (1 - fr) + rmax[(k0 + 1) % bins] * fr
        target = max(r, r + (rr * 0.985 - r) * amount * t)
        target += t * t * (0.012 + _fold(a, v.co.z, n, folds, seed))
        v.co.x = dx / r * target
        v.co.y = cy + dy / r * target


def shirt_over(shirt, shorts, gap=0.009, z_max=None):
    """a camisa cai por fora da bermuda: vértices da camisa que ficaram dentro dela são empurrados
    para fora da superfície (sem interpenetração no cós)"""
    from mathutils.bvhtree import BVHTree
    dg = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(shorts, dg)
    for v in shirt.data.vertices:
        if z_max is not None and v.co.z > z_max:
            continue
        hit = tree.find_nearest(v.co, 0.08)
        if hit[0] is None:
            continue
        loc, nrm = hit[0], hit[1]
        d = (v.co - loc).dot(nrm)
        if d < gap:
            v.co = v.co + nrm * (gap - d)


def restrict_weights(obj, allowed, only_attr=None):
    """remove pesos de ossos fora de `allowed` (ex.: a bermuda larga encosta nas mãos e herdava o
    osso do antebraço → ponta saindo da barra em movimento) e renormaliza. only_attr: só nos
    vértices com esse atributo = 1 (o tronco da camisa; as mangas continuam nos braços)"""
    me = obj.data
    att = me.attributes.get(only_attr) if only_attr else None
    names = {vg.index: vg.name for vg in obj.vertex_groups}
    fallback = obj.vertex_groups.get('hips') or obj.vertex_groups.new(name='hips')
    for v in me.vertices:
        if att is not None and att.data[v.index].value < 0.5:
            continue
        bad = [g.group for g in v.groups if names.get(g.group) not in allowed]
        for gi in bad:
            obj.vertex_groups[gi].remove([v.index])
        tot = sum(g.weight for g in v.groups)
        if tot < 1e-4:
            fallback.add([v.index], 1.0, 'REPLACE')
        else:
            for g in v.groups:
                g.weight /= tot


def drape_tube(bm, z_top, z_hem, folds=0.007, n=5, seed=0.0, flare=0.012):
    """dobras verticais e barra levemente aberta numa perna de bermuda (bmesh de tubo)"""
    for v in bm.verts:
        t = sstep(z_top, z_hem, v.co.z)
        if t <= 0:
            continue
        side = 1 if v.co.x > 0 else -1
        cx = side * (LEG_X + 0.006)
        dx, dy = v.co.x - cx, v.co.y
        r = math.hypot(dx, dy)
        if r < 1e-5:
            continue
        a = math.atan2(dy, dx)
        dr = t * (flare * t + _fold(a, v.co.z, n, folds, seed + side))
        v.co.x = cx + dx / r * (r + dr)
        v.co.y = dy / r * (r + dr)


def transfer_weights(dst, src):
    mod = dst.modifiers.new('dt', 'DATA_TRANSFER')
    mod.object = src
    mod.use_vert_data = True
    mod.data_types_verts = {'VGROUP_WEIGHTS'}
    mod.vert_mapping = 'POLYINTERP_NEAREST'
    mod.layers_vgroup_select_src = 'ALL'
    mod.layers_vgroup_select_dst = 'NAME'
    for n in BONE_SEG:
        if n not in dst.vertex_groups:
            dst.vertex_groups.new(name=n)
    bpy.ops.object.select_all(action='DESELECT')
    dst.select_set(True)
    bpy.context.view_layer.objects.active = dst
    bpy.ops.object.modifier_apply(modifier=mod.name)


def build_real_clothes(c, body):
    out = []
    kind = c['shirt']
    m_shirt = vcol_material(c['id'] + ('_lycra' if kind == 'long' else '_camisa'), 0.78)
    m_shorts = vcol_material(c['id'] + '_bermuda', 0.85)
    TORSO = {'hips', 'spine', 'chest', 'neck'}
    ARMS = {'arm0', 'arm1', 'elbow0', 'elbow1'}
    LEGS = {'leg0', 'leg1', 'knee0', 'knee1'}
    if kind in ('tank', 'crop'):
        bottom = CHEST_Z - 0.05 if kind == 'crop' else HIPS_Z - 0.03
        arm_x = ARM_X * (0.66 if kind == 'crop' else 0.8)

        def keep(p, d):
            # regata: quadril dominado pela coxa também entra (senão a barra fica serrilhada nas laterais)
            if d not in TORSO and not (kind == 'tank' and d in LEGS and p.z > bottom - 0.06):
                return False
            ax = abs(p.x)
            if p.z < bottom - 0.05:
                return False
            if p.y < 0:
                neck = NECK_Z - (0.13 if kind == 'crop' else 0.075) + 2.2 * ax * ax + 0.3 * p.y
            else:
                neck = NECK_Z - 0.05 + 1.5 * ax * ax
            if p.z > neck:
                return False
            if p.z > CHEST_Z + 0.08 and ax > arm_x + max(0.0, CHEST_Z + 0.13 - p.z) * 2.5:
                return False
            return True
        if kind == 'tank':
            shirt = shell_torso(body, keep, 0.012, c['id'] + '_camisa', m_shirt, bottom, TORSO | LEGS)
            drape_shirt(shirt, CHEST_Z + 0.12, bottom, amount=0.85, folds=0.011, n=7, seed=len(c['id']))
        else:  # top cropped justo: sem caimento, só a barra reta
            shirt = shell_torso(body, keep, 0.006, c['id'] + '_camisa', m_shirt, bottom, TORSO)
        trim_colors(shirt, c['shirt_color'], c['trim'], lambda p: p.z > bottom + 0.05, 0.02 if kind == 'tank' else 0.014)
        out.append(shirt)
    else:
        def keep(p, d):
            if d in TORSO or d in LEGS:
                return HIPS_Z - 0.09 < p.z < NECK_Z - 0.03 + 1.2 * p.x * p.x
            if d in ARMS:
                return p.z > WRIST_Z + 0.04
            return False
        shirt = shell_torso(body, keep, 0.011, c['id'] + '_camisa', m_shirt, HIPS_Z - 0.03, TORSO | LEGS)
        drape_shirt(shirt, CHEST_Z + 0.12, HIPS_Z - 0.03, amount=0.8, folds=0.011, n=7, seed=len(c['id']))
        trim_colors(shirt, c['shirt_color'], c['trim'], lambda p: p.z > CHEST_Z or p.z < ELBOW_Z, 0.018)
        out.append(shirt)

    hem = SHORTS_HEM[c['id']]
    top = HIPS_Z + 0.13
    if c['shorts_fit'] < 0.8:
        shorts = shell_torso(body, lambda p, d: (d in LEGS or d in ('hips', 'spine')) and hem - 0.05 < p.z < top + 0.05, 0.008,
                             c['id'] + '_bermuda', m_shorts, hem, set(), top_z=top)
    else:
        # bermuda larga: tubo medido no corpo (cintura, quadril, coxas)
        verts = body.data.vertices
        dom = dominant_groups(body)

        def extent(z0, xsign=0, cx=0.0, groups=None):
            pts = [verts[i].co for i in range(len(verts)) if abs(verts[i].co.z - z0) < 0.02 and
                   (groups is None or dom[i] in groups) and (xsign == 0 or verts[i].co.x * xsign > 0.01)]
            if not pts:
                return 0.15, 0.12, 0.0
            cy = sum(p.y for p in pts) / len(pts)
            return max(abs(p.x - cx) for p in pts), max(abs(p.y - cy) for p in pts), cy
        wx, wy, wcy = extent(HIPS_Z + 0.08, groups=TORSO)
        hx, hy, hcy = extent(HIPS_Z - 0.06, groups=TORSO | LEGS)
        V = [(0, wcy, top + 0.12), (0, hcy, HIPS_Z - 0.06)]
        R_ = [(wx * 1.06 + 0.015, wy * 1.08 + 0.018), (hx * 1.04 + 0.018, hy * 1.08 + 0.022)]
        E = [(0, 1)]
        for s_, side in ((1, 0), (-1, 1)):
            lg = {f'leg{side}', f'knee{side}'}
            tx, ty, tcy = extent(HIPS_Z - 0.2, s_, s_ * LEG_X, lg)
            kx, ky, kcy = extent(hem + 0.02, s_, s_ * LEG_X, lg)
            # a perna continua abaixo da barra: o corte cai na parte reta do tubo (sem o "balão"
            # da ponta arredondada do skin)
            V += [(s_ * LEG_X * 0.95, tcy, HIPS_Z - 0.2), (s_ * (LEG_X + 0.014), kcy, hem - 0.18)]
            R_ += [(tx * 1.1 + 0.012, ty * 1.12 + 0.014), (kx * 1.2 + 0.02, ky * 1.2 + 0.02)]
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
        sub.levels = 3
        dg = bpy.context.evaluated_depsgraph_get()
        me2 = bpy.data.meshes.new_from_object(sk.evaluated_get(dg))
        bpy.data.objects.remove(sk)
        bm = bmesh.new()
        bm.from_mesh(me2)
        bpy.data.meshes.remove(me2)
        for z0, keep_up in ((top, False), (hem, True)):
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, z0), plane_no=(0, 0, 1))
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.calc_center_median().z < z0) == keep_up], context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        drape_tube(bm, HIPS_Z - 0.1, hem, folds=0.01, n=5, seed=len(c['id']) * 0.7)
        bm.normal_update()
        shorts = obj_from_bm(c['id'] + '_bermuda', bm, m_shorts)
    base = hexcol(c['shorts'])
    darker = mixc(base, (0, 0, 0, 1), 0.25)
    prints = [hexcol(x) for x in c.get('shorts_print', ())]
    import random as _r
    rr = _r.Random(9)
    leaves = []
    for _ in range(90 if prints else 0):
        p = Vector((rr.uniform(-0.35, 0.35), rr.uniform(-0.25, 0.25), rr.uniform(hem, top)))
        ang = rr.uniform(0, math.pi)
        leaves.append((p, Vector((math.cos(ang), 0, math.sin(ang))), rr.randrange(len(prints))))

    def fn(v):
        p = v.co
        col = base
        if p.z > top - 0.04 or p.z < hem + 0.02:
            col = mixc(base, darker, 0.6)
        for q, ax, k in leaves:
            d = p - q
            along = d.dot(ax)
            perp = (d - ax * along).length
            dd = math.hypot(along / 0.1, perp / 0.032)
            if dd < 1.0:
                col = mixc(col, prints[k], sstep(1.0, 0.7, dd))
        return col
    set_vcol(shorts, fn)
    out.append(shorts)
    if kind in ('tank', 'long'):
        shirt_over(out[0], shorts, z_max=top + 0.02)
    if c.get('drawstring'):
        m_d = mat('cordao', '#f3f1ea', 0.8)
        for s_ in (1, -1):
            p, _n = Surf(shorts).front(s_ * 0.02, top - 0.04)
            out.append(ring('cordao', 0.005, top - 0.13, top - 0.02, (s_ * 0.02, p.y - 0.004), m_d, seg=8))
    return out


def face_landmarks(parts, body):
    eyes = next(o for o in parts if 'high-poly' in o.name)
    L = [v.co for v in eyes.data.vertices if v.co.x > 0]
    R = [v.co for v in eyes.data.vertices if v.co.x < 0]
    el = sum(L, Vector()) / len(L)
    er = sum(R, Vector()) / len(R)
    S = Surf(body)
    # boca: menor profundidade da superfície abaixo do nariz (lábios projetados)
    ez = (el.z + er.z) / 2
    best = None
    for k in range(40):
        z = ez - 0.07 - k * 0.003
        p, n = S.front(0, z)
        if best is None or p.y < best[1]:
            best = (z, p.y)
    mouth_z = best[0]
    # queixo: desce pelo perfil do rosto até onde a superfície "recua" para o pescoço
    chin_z = mouth_z - 0.05
    prev_y = None
    for k in range(60):
        z = mouth_z - 0.01 - k * 0.003
        p, n = S.front(0, z)
        if prev_y is not None and p.y - prev_y > 0.006:
            chin_z = z + 0.006
            break
        prev_y = p.y
        chin_z = z
    return S, el, er, ez, mouth_z, chin_z


def facial_hair(c, S, ez, mz, chin_z):
    parts = []
    if c.get('mustache'):
        m_m = mat(c['id'] + '_bigode', c['mustache'], 0.9)
        for k in range(11):
            t = k / 10 * 2 - 1
            pp, nn = S.front(t * 0.05, mz + 0.022 - 0.016 * t * t)
            w = 0.012 * (1 - 0.45 * abs(t)) + 0.004
            parts.append(sphere('bigode', 1.0, pp + nn * 0.002, m_m, scale=(0.011, w * 0.85, w * 0.55), rot=look_quat(nn), seg=10))
    if c.get('goatee'):
        m_g = mat(c['id'] + '_cavanhaque', c['goatee'], 0.9)
        for k in range(9):
            t = k / 8 * 2 - 1
            pp, nn = S.front(t * 0.024, chin_z + 0.028 - 0.006 * (1 - t * t))
            parts.append(sphere('cavanhaque', 1.0, pp + nn * 0.0015, m_g, scale=(0.007, 0.011, 0.0025), rot=look_quat(nn), seg=10))
        for k in range(4):
            pp, nn = S.front(0, mz - 0.025 - k * 0.012)
            parts.append(sphere('cavanhaque', 1.0, pp + nn * 0.002, m_g, scale=(0.007, 0.008, 0.003), rot=look_quat(nn), seg=8))
        for s in (1, -1):
            for k in range(4):
                t = k / 3
                pp, nn = S.front(s * (0.008 + t * 0.03), mz + 0.018 - 0.01 * t)
                parts.append(sphere('bigodinho', 1.0, pp + nn * 0.0015, m_g, scale=(0.01, 0.004, 0.0035), rot=look_quat(nn), seg=8))
    return parts


def limb_radius(body, z, x_center, groups=None):
    dom = dominant_groups(body) if groups else None
    pts = [v.co for v in body.data.vertices if abs(v.co.z - z) < 0.012 and abs(v.co.x - x_center) < 0.08
           and (dom is None or dom[v.index] in groups)]
    if not pts:
        return 0.04
    cx = sum(p.x for p in pts) / len(pts)
    cy = sum(p.y for p in pts) / len(pts)
    return max(math.hypot(p.x - cx, p.y - cy) for p in pts), cx, cy


def real_accessories(c, body):
    out = []
    m_watch = mat('relogio', '#1c1d20', 0.35)
    m_face = mat('relogio_tela', '#101820', 0.12, 0.3)
    dom = None

    def wrist(i):
        s = 1 if i == 0 else -1
        r, cx, cy = limb_radius(body, WRIST_Z + 0.03, s * ARM_X, {f'elbow{i}'})
        return s, r, cx, cy
    if c.get('watch') is not None:
        i = c['watch']
        s, r, cx, cy = wrist(i)
        out.append((ring('pulseira_relogio', r + 0.004, WRIST_Z + 0.02, WRIST_Z + 0.042, (cx, cy), m_watch, seg=20), f'elbow{i}'))
        out.append((sphere('tela', 0.018, (cx + s * (r + 0.004), cy, WRIST_Z + 0.031), m_face, scale=(0.45, 1.0, 0.85), seg=12), f'elbow{i}'))
    if c.get('bracelet') is not None:
        i = c['bracelet'] if c.get('watch') != c['bracelet'] else 1 - c['bracelet']
        s, r, cx, cy = wrist(i)
        for k, col in enumerate(('#6b4a2b', '#c9b48a', '#2f6b3a')):
            out.append((ring('pulseira', r + 0.003, WRIST_Z + 0.025 + k * 0.01, WRIST_Z + 0.031 + k * 0.01, (cx, cy),
                             mat('pulseira' + col, col, 0.7), seg=16), f'elbow{i}'))
    if c.get('wristband') is not None:
        i = c['wristband']
        s, r, cx, cy = wrist(i)
        out.append((ring('munhequeira', r + 0.006, WRIST_Z + 0.015, WRIST_Z + 0.07, (cx, cy), mat('munhequeira', '#f4f4f2', 0.95), seg=18), f'elbow{i}'))
    for key, col, names in (('bandage', '#efede6', 'atadura'), ('ankle_support', '#1a1a1c', 'tornozeleira')):
        if c.get(key) is None or c.get(key) is False:
            continue
        sides = [c[key]] if key == 'bandage' else [0, 1]
        for i in sides:
            s = 1 if i == 0 else -1
            r, cx, cy = limb_radius(body, ANKLE_Z + 0.06, s * LEG_X, {f'knee{i}', f'foot{i}'})
            m_b = mat(names, col, 0.9)
            out.append((ring(names, r + 0.006, ANKLE_Z + 0.0, ANKLE_Z + 0.14, (cx, cy), m_b, seg=18, r1=r + 0.004), f'knee{i}'))
    if c.get('necklace'):
        r, cx, cy = limb_radius(body, NECK_Z - 0.03, 0.0, {'neck', 'chest'})
        cols = ['#c0392b', '#f1c40f', '#27ae60', '#e67e22', '#2c3e50', '#ecf0f1']
        for k in range(32):
            a = k / 32 * 2 * math.pi
            p = (cx + math.sin(a) * (r + 0.012), cy - math.cos(a) * (r + 0.02), NECK_Z - 0.05 - 0.04 * max(0.0, -math.cos(a)))
            out.append((ico('micanga', 0.008, p, mat('micanga' + cols[k % 6], cols[k % 6], 0.4), sub=1), 'chest'))
    return out


_add_detail_estilizado = add_detail


def add_detail(m):
    """tecidos realistas: trama fina + vincos verticais longos (o tecido pende) e desbotado suave,
    no lugar dos vincos de ruído isotrópico (que davam aspecto encaroçado). Pele/cabelo: como antes."""
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    name = m.name
    if bsdf is None or not (name.endswith('_camisa') or name.endswith('_lycra') or name.endswith('_bermuda')):
        return _add_detail_estilizado(m)
    rough = bsdf.inputs['Roughness']
    v = _coords(nt)
    folds = _ridge(nt, _coords(nt, (3.2, 3.2, 0.55)), 2.6, 2)  # vincos verticais
    if name.endswith('_bermuda'):
        weave = _wave(nt, v, 110, 'DIAGONAL')  # sarja
        _tint_base(nt, bsdf, _remap(nt, weave, 0.92, 1.03))
        _tint_base(nt, bsdf, _remap(nt, folds, 0.9, 1.03))
        _tint_base(nt, bsdf, _remap(nt, _noise(nt, v, 9, 3), 0.95, 1.03))
        rough.default_value = 0.9
        _bumps(nt, bsdf, [(weave, 0.45, 0.0015), (folds, 0.4, 0.014)])
    else:
        lycra = name.endswith('_lycra')
        weave = _wave(nt, v, 130, 'Z') if lycra else _mul(nt, _wave(nt, v, 95, 'X'), _wave(nt, v, 95, 'Z'))
        _tint_base(nt, bsdf, _remap(nt, folds, 0.92, 1.03))
        _tint_base(nt, bsdf, _remap(nt, _noise(nt, v, 14, 3), 0.96, 1.03))
        rough.default_value = 0.6 if lycra else 0.82
        _bumps(nt, bsdf, [(weave, 0.4, 0.0012), (folds, 0.35, 0.012)])


def alpha_clip(m):
    """materiais com transparência (cabelo, sobrancelha, cílios, córnea) viram recorte alfa (MASK) no glTF:
    o exportador reconhece um nó 'Greater Than' entre a textura e o Alpha"""
    nt = m.node_tree
    bsdf = next((n for n in nt.nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled'), None)
    if bsdf is not None and bsdf.inputs['Alpha'].links:
        src = bsdf.inputs['Alpha'].links[0].from_socket
        if not (src.node.bl_idname == 'ShaderNodeMath' and src.node.operation == 'GREATER_THAN'):
            gt = nt.nodes.new('ShaderNodeMath')
            gt.operation = 'GREATER_THAN'
            gt.inputs[1].default_value = 0.35
            nt.links.new(src, gt.inputs[0])
            nt.links.new(gt.outputs[0], bsdf.inputs['Alpha'])
    try:
        m.surface_render_method = 'DITHERED'
    except Exception:
        pass
    try:
        m.blend_method = 'CLIP'
    except Exception:
        pass


def build_real_character(c):
    global COLL
    COLL = bpy.data.collections.new(c['nome'])
    scene.collection.children.link(COLL)
    base, rig, parts, fac = make_human(c)
    straighten(rig)
    parts = bake_pose(parts, rig)
    zs = [v.co.z for v in base.data.vertices]
    s = TARGET_H / (max(zs) - min(zs))
    scale_all(parts, s)
    for o in parts:
        for cl in list(o.users_collection):
            cl.objects.unlink(o)
        COLL.objects.link(o)
    body = base
    remap_weights(body)
    # pele com o tom da arte
    for m in body.data.materials:
        tint_material(m, fac=fac)
    # partes: cabelo / sobrancelha / cílios (alfa, ficam separados) e olhos
    hair = [o for o in parts if o is not body and any(k in o.name for k in ('short', 'afro', 'ponytail', 'eyebrow', 'eyelash', 'high-poly'))]
    eyes = [o for o in parts if 'teeth' in o.name]  # dentes vão para o atlas
    for o in parts:
        if any(k in o.name for k in ('short', 'afro', 'ponytail')) and c['id'] in HAIR_SCALE:
            k = HAIR_SCALE[c['id']]
            c0 = Vector((0, 0.02, HEAD_Z + 0.12))
            o.data.transform(Matrix.Translation(c0) @ Matrix.Diagonal((k, k, k, 1)) @ Matrix.Translation(-c0))
    for o in parts:
        if o is body:
            continue
        if any(k in o.name for k in ('short', 'afro', 'ponytail')):
            for m in o.data.materials:
                img = next((n.image for n in m.node_tree.nodes if n.bl_idname == 'ShaderNodeTexImage' and n.image), None)
                lum = 0.25
                if img:
                    mc = mean_texture_color(img)
                    lum = max(0.05, float(0.3 * mc[0] + 0.59 * mc[1] + 0.11 * mc[2]))
                tint_image_pixels(m, c['hair_color'], 1.0)
        if 'eyebrow' in o.name:
            for m in o.data.materials:
                tint_image_pixels(m, c['brow'], 1.0)
        if o in hair:
            for m in o.data.materials:
                alpha_clip(m)
                for n in m.node_tree.nodes:  # texturas menores para o jogo
                    if n.bl_idname == 'ShaderNodeTexImage' and n.image and max(n.image.size) > 1024:
                        n.image.scale(1024, 1024)
    S, el, er, ez, mz, chin_z = face_landmarks([o for o in parts if 'high-poly' in o.name], body)
    extra = facial_hair(c, S, ez, mz, chin_z)
    if c.get('headband'):
        hair_obj = next((o for o in parts if any(k in o.name for k in ('afro', 'short', 'ponytail'))), None)
        Sb = Surf(hair_obj) if hair_obj else S
        extra.append(fitted_band(Sb, ez + 0.05, ez + 0.1, 0.004, mat(c['id'] + '_faixa', c['headband'], 0.75), tilt=-0.15))
    clothes = build_real_clothes(c, body)
    for o in clothes:
        if 'Col' not in o.data.color_attributes:
            set_vcol(o)
        transfer_weights(o, body)
        if o.name.endswith('_bermuda'):
            restrict_weights(o, {'hips', 'spine', 'leg0', 'leg1', 'knee0', 'knee1'})
        elif o.name.endswith('_camisa'):
            restrict_weights(o, {'hips', 'spine', 'chest', 'neck'}, only_attr='tronco')
    acc = real_accessories(c, body)
    for o in extra + eyes:
        for vg in list(o.vertex_groups):
            o.vertex_groups.remove(vg)
        assign_bone(o, 'head')
    for o, b in acc:
        assign_bone(o, b)
    for o in [body] + eyes + extra + [a for a, _ in acc]:
        if 'Col' not in o.data.color_attributes:
            set_vcol(o)
    for o in hair:
        for vg in list(o.vertex_groups):
            o.vertex_groups.remove(vg)
        assign_bone(o, 'head')
    # marca as faces de pele (o corpo inteiro é pele; roupas/acessórios são malhas separadas)
    at = body.data.attributes.new('pele', 'INT', 'FACE')
    for k in range(len(body.data.polygons)):
        at.data[k].value = 1
    # tudo que vai pro atlas numa malha; cabelo/sobrancelha/cílios entram depois (texturas com alfa)
    mesh = join([body] + eyes + clothes + extra + [a for a, _ in acc], c['id'])
    texture_character(c, mesh)
    # material separado para a pele (mesmas texturas): o jogo aplica sombreado de pele nele
    atlas_m = mesh.data.materials[0]
    pele_m = atlas_m.copy()
    pele_m.name = c['id'] + '_pele'
    mesh.data.materials.append(pele_m)
    flags = mesh.data.attributes.get('pele')
    if flags:
        for k, poly in enumerate(mesh.data.polygons):
            if flags.data[k].value == 1:
                poly.material_index = 1
        mesh.data.attributes.remove(flags)
    atlas_uses_atlas_uv(mesh)
    # só o UV do atlas fica no corpo; o cabelo (juntado depois) traz o próprio UV
    for uvl in list(mesh.data.uv_layers):
        if uvl.name != 'atlas':
            mesh.data.uv_layers.remove(uvl)
    mesh.data.uv_layers['atlas'].name = 'UVMap'
    for m in mesh.data.materials:
        for n in m.node_tree.nodes:
            if n.bl_idname == 'ShaderNodeUVMap':
                n.uv_map = 'UVMap'
    for k in ('cor', 'normal', 'rugosidade'):
        im = bpy.data.images.get(f"{c['id']}_{k}")
        if im and k != 'cor':
            im.scale(1024, 1024)
    if hair:
        mesh = join([mesh] + hair, c['id'])
    arm = build_armature(c['id'])
    mesh.parent = arm
    mod = mesh.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    return arm, mesh


def _unwrap(mesh):
    """UV do atlas num mapa novo ('atlas'); o UV original continua sendo o de render (texturas do MPFB)"""
    me = mesh.data
    orig = me.uv_layers.active
    if orig is not None:
        orig.active_render = True
    atlas = me.uv_layers.new(name='atlas')
    me.uv_layers.active = atlas
    gi = mesh.vertex_groups['head'].index
    c0 = Vector((0, 0, HEAD_Z + 0.1))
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


def atlas_uses_atlas_uv(mesh):
    """o material do atlas lê pelo UV 'atlas' (o glTF exporta como TEXCOORD separado)"""
    for m in mesh.data.materials:
        if not (m.name.endswith('_atlas') or m.name.endswith('_pele')):
            continue
        nt = m.node_tree
        uv = nt.nodes.new('ShaderNodeUVMap')
        uv.uv_map = 'atlas'
        for n in nt.nodes:
            if n.bl_idname == 'ShaderNodeTexImage':
                nt.links.new(uv.outputs['UV'], n.inputs['Vector'])


def export_real(objs, path):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_skins=True,
                              export_yup=True, export_apply=False, export_animations=False,
                              export_vertex_color='NONE', export_tangents=True,
                              export_image_format='WEBP', export_image_quality=82)


# ---------------------------------------------------------------------------
built = []
for c in CHARS:
    if ONLY and c['id'] not in ONLY:
        continue
    arm, mesh = build_real_character(c)
    export_real([arm, mesh], os.path.join(OUT_MODELS, c['id'] + '.glb'))
    arm.location.x = 50 + 5 * len(built)  # fora do caminho do bake do próximo
    built.append((c, arm, mesh))
    print('OK realista', c['id'], len(mesh.data.vertices), 'vértices')

n_b = len(built)
for k, (c, arm, mesh) in enumerate(built):
    arm.location.x = (k - (n_b - 1) / 2) * 1.1
COLL = scene.collection
ball = sphere('bola_ref', 0.34, (99, 0, 0), mat('bola_tmp', '#ffffff'))

if RENDER or PORTRAITS:
    cam, sand = setup_render()
if RENDER:
    for c, arm, mesh in built:
        only(mesh)
        x = arm.location.x
        scene.render.resolution_x, scene.render.resolution_y = 700, 900
        cam.data.lens = 70
        cam.location = (x + 1.6, -4.6, 1.6)
        look_at(cam, (x, 0, 1.15))
        scene.render.filepath = os.path.join(OUT_RENDERS, c['id'] + '_real.png')
        bpy.ops.render.render(write_still=True)
        cam.data.lens = 100
        cam.location = (x + 0.45, -2.2, HEAD_Z + 0.12)
        look_at(cam, (x, 0, HEAD_Z + 0.08))
        scene.render.resolution_x = scene.render.resolution_y = 600
        scene.render.filepath = os.path.join(OUT_RENDERS, c['id'] + '_real_rosto.png')
        bpy.ops.render.render(write_still=True)
        print('OK render', c['id'])
if PORTRAITS:
    sand.hide_render = True
    scene.render.film_transparent = True
    scene.cycles.samples = 32
    scene.render.resolution_x = scene.render.resolution_y = 320
    for c, arm, mesh in built:
        only(mesh)
        x = arm.location.x
        cam.data.lens = 80
        cam.location = (x + 0.35, -2.6, HEAD_Z + 0.05)
        look_at(cam, (x, 0, HEAD_Z - 0.08))
        scene.render.filepath = os.path.join(OUT_PORTRAITS, c['id'] + '.png')
        bpy.ops.render.render(write_still=True)
        print('OK retrato', c['id'])
print('OK fim')
