"""
Personagens do Futevôlei 3D no estilo das artes (assets/referencias/<id>.jpg), a partir de humanos
do MPFB2 (MakeHuman, CC0). O nome do arquivo ficou da primeira versão, que era realista.

O que vem de onde:
  - corpo, mãos, pés e pesos de animação: MPFB, com cabeça maior e corpo engrossado por personagem (STYLE);
  - cabeça: esculpida em cabeca.py (olhos, pálpebras, nariz, lábios, dentes e orelhas de verdade), nas
    proporções das artes, e costurada no pescoço do MPFB (troca_cabeca). A pintura do rosto usa as mesmas curvas;
  - cabelo, bigode, faixa, debrum das roupas, relógio, pulseiras, tornozeleiras: esculpidos aqui (Builder);
  - estampa da bermuda do Cauã: recorte da arte (SHORTS_ART).

Requer o add-on MPFB2 instalado no Blender e os pacotes de assets CC0
(makehuman_system_assets, skins01) na pasta de dados do MPFB.

Uso:
  flatpak run org.blender.Blender -b --python "$PWD/assets/blender/gerar_personagens_realistas.py" -- "$PWD" [--render] [--so=<id>]
  --rapido --render: só renderiza em assets/blender/renders (sem bake nem .glb), ~15 s por rodada

Reaproveita do gerador estilizado (gerar_personagens.py): utilidades, bake de texturas (atlas) e
exportação. O esqueleto do jogo (src/game/rig.ts) usa as proporções abaixo (medidas de um humano
MPFB escalado para 2,10 de altura).
"""
import os
import sys
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Quaternion

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import cabeca as cb  # noqa: E402
_src = open(os.path.join(HERE, 'gerar_personagens.py'), encoding='utf-8').read()
exec(_src.split('\nbuilt = []')[0], globals())  # utilidades do gerador estilizado
_tail = _src.split('\ndef setup_render():')[1].split('\nif PORTRAITS or RENDER:')[0]
exec('def setup_render():' + _tail, globals())  # render / câmera / only()

import addon_utils  # noqa: E402
addon_utils.enable('bl_ext.user_default.mpfb', default_set=False)  # só nesta execução
from bl_ext.user_default.mpfb.services.humanservice import HumanService  # noqa: E402
from bl_ext.user_default.mpfb.services.assetservice import AssetService  # noqa: E402
from bl_ext.user_default.mpfb.services.faceservice import FaceService  # noqa: E402
from bl_ext.user_default.mpfb.services.targetservice import TargetService  # noqa: E402

# ---------------------------------------------------------------------------
# Esqueleto do jogo com proporções reais (manter igual a src/game/rig.ts)
# ---------------------------------------------------------------------------
TARGET_H = 2.10
HIPS_Z = 1.083  # 6 cm abaixo do humano real (1.143): perna mais curta e tronco mais longo, como nas artes
SPINE_Z = HIPS_Z + 0.124
CHEST_Z = SPINE_Z + 0.191
NECK_Z = CHEST_Z + 0.416
HEAD_Z = NECK_Z + 0.118
HEAD_DROP = -0.1  # centro do crânio fica ~0,1 acima do pivô do osso da cabeça
LEG_X, HIPJ_Z = 0.133, HIPS_Z - 0.005
THIGH, SHIN = 0.482, 0.514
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
ART_FACE.clear()  # aqui o rosto é esculpido e pintado (cabeca.py), sem projetar a arte
AO_MIN = 0.68  # sombra de contato leve, de animação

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
    'bruninho': dict(pheno=dict(gender=1.0, age=0.33, muscle=0.74, weight=0.4, proportions=0.9, height=0.55),
                     race=dict(african=0.4, caucasian=0.45, asian=0.15),
                     skins=['young_african_male', 'young_caucasian_male', 'young_caucasian_male2', 'young_asian_male'],
                     targets={'head-oval': 0.4, 'chin-width-decr': 0.2, 'nose-scale-horiz-incr': 0.25,
                              'mouth-scale-horiz-incr': 0.4}),
    'zeca': dict(pheno=dict(gender=1.0, age=0.6, muscle=0.8, weight=0.56, proportions=0.9, height=0.5),
                 race=dict(caucasian=0.55, african=0.3, asian=0.15),
                 skins=['middleage_caucasian_male', 'middleage_african_male', 'middleage_asian_male', 'old_caucasian_male'],
                 targets={'head-square': 0.6, 'chin-width-incr': 0.5, 'chin-prominent-incr': 0.3,
                          'nose-scale-horiz-incr': 0.35, 'mouth-scale-horiz-incr': 0.8}),
    'caua': dict(pheno=dict(gender=1.0, age=0.3, muscle=0.66, weight=0.34, proportions=0.9, height=0.55),
                 race=dict(african=0.85, caucasian=0.15, asian=0.0),
                 skins=['young_african_male', 'middleage_african_male'],
                 targets={'head-oval': 0.5, 'chin-width-decr': 0.3, 'mouth-scale-horiz-incr': 0.5}),
    'taina': dict(pheno=dict(gender=0.0, age=0.34, muscle=0.7, weight=0.36, proportions=0.92, height=0.45, cupsize=0.45, firmness=0.8),
                  race=dict(caucasian=0.45, african=0.3, asian=0.25),
                  skins=['toigo_light_skin_female_bronze', 'young_caucasian_female', 'young_african_female', 'young_asian_female',
                         'callharvey3d_midtoned_female'],
                  targets={'head-oval': 0.6, 'chin-width-decr': 0.4, 'mouth-upperlip-volume-incr': 0.4,
                           'mouth-lowerlip-volume-incr': 0.4, 'nose-scale-horiz-decr': 0.3}),
    'pedrao': dict(pheno=dict(gender=1.0, age=0.45, muscle=0.5, weight=1.0, proportions=0.2, height=0.4),
                   race=dict(caucasian=0.5, african=0.3, asian=0.2),
                   skins=['young_caucasian_male', 'young_caucasian_male2', 'middleage_caucasian_male', 'young_african_male'],
                   targets={'head-round': 1.0, 'head-fat-incr': 1.0, 'l-cheek-volume-incr': 0.8, 'r-cheek-volume-incr': 0.8,
                            'nose-volume-incr': 1.0, 'nose-scale-horiz-incr': 0.8, 'nose-point-width-incr': 0.8,
                            'mouth-scale-horiz-incr': 0.6}),
}
# Estilo das artes (animação 3D): cabeça e olhos maiores que o real, mãos e pés um pouco maiores.
#   head: escala da cabeça · drop: quanto ela desce (pescoço curto) · eye: ampliação da região dos olhos
#   smile: quanto os cantos da boca sobem · hand/foot: escalas
#   bulk: engrossa tronco (x, y), braços e pernas em volta dos ossos (silhueta das artes)
#   brow: (altura, arco, inclinação, espessura) das sobrancelhas esculpidas, em raios do olho
STYLE = {
    'bruninho': dict(head=1.46, drop=0.05, core=(0.36, 0.66, 0.7), rosto=(0.5, 0.78, 0.84), eye=1.0, eyet=1.5, smile=0.3, hand=1.22, foot=1.1, braco=(1.05, 1.12, 1.16, 1.24),
                     bulk=dict(torso=(1.06, 1.04), arm=1.12, leg=1.1)),
    'zeca': dict(head=1.42, drop=0.05, eye=1.0, eyet=1.3, smile=0.3, hand=1.16, foot=1.1,
                 bulk=dict(torso=(1.06, 1.08), arm=1.1, leg=1.14)),
    'caua': dict(head=1.5, drop=0.05, core=(0.26, 0.6, 0.84), rosto=(0.3, 0.76, 0.98), queixo=-0.08, eye=1.0, eyet=2.0, smile=0.3, hand=1.14, foot=1.1,
                 bulk=dict(torso=(1.04, 1.02), arm=1.08, leg=1.08)),
    'taina': dict(head=1.44, drop=0.05, eye=1.0, eyet=2.0, smile=0.0, hand=1.08, foot=1.06, core=(0.1, 0.45, 0.85), queixo=0.3, piso=0.3,
                  bulk=dict(torso=(1.0, 1.0), arm=1.04, leg=1.08)),
    'pedrao': dict(head=1.58, drop=0.06, core=(0.36, 0.7, 0.7), rosto=(0.52, 0.86, 0.8), eye=1.0, eyet=1.5, smile=0.3, hand=1.36, foot=1.14, braco=(1.08, 1.2, 1.26, 1.42),
                   bulk=dict(torso=(1.3, 1.5), arm=1.42, leg=1.34), shirt_len=0.1, regata=True, folga=0.016, queixo=0.1, piso=0.1),
}
# expressão do rosto do MPFB (ARKit face units do pacote faceunits01): serve só para medir; a cabeça dele sai do modelo
EXPR = {k: dict(eyeBlinkLeft=1.0, eyeBlinkRight=1.0, mouthSmileLeft=v, mouthSmileRight=v, cheekSquintLeft=0.5 * v, cheekSquintRight=0.5 * v)
        for k, v in (('bruninho', 0.6), ('zeca', 0.7), ('caua', 0.7), ('taina', 0.4), ('pedrao', 0.8))}
# tom de pele medido na bochecha das artes (sRGB)
ART_SKIN = {'bruninho': '#c98a62', 'zeca': '#c98b66', 'caua': '#a2633f', 'taina': '#cf8f66', 'pedrao': '#d99a76'}
# cores e traços que mudaram em relação ao elenco do gerador estilizado (conferidos nas artes)
for _c in CHARS:
    _c.update({
        'bruninho': dict(hair_color='#fff6dc', hair_color2='#f0dfb4', trim='#24497f', shirt_color='#22a3c4', shorts='#2b2a29', brow='#33221a', lip='#a8604c'),
        'zeca': dict(hair_color='#4a423c', hair_color2='#aaa39c', brow='#35302d', mustache='#4c4743', lip='#9a5a48',
                     shirt_color='#f1f1ee', trim='#c9c9c6', shorts='#b8a177'),
        'caua': dict(hair_color='#3a2418', hair_color2='#5b3b26', brow='#22150d', goatee='#22150d', lip='#7a4130', shirt_color='#ee6c26',
                     shorts='#ecdcae', shorts_print=('#3f8f45', '#e08a2e', '#7fae52')),
        'taina': dict(hair_color='#2a1e1a', hair_color2='#46332b', brow='#241915', lips='#b5655a', trim='#86b52c', shirt_color='#96c832'),
        'pedrao': dict(hair_color='#1c1512', hair_color2='#3a2c25', brow='#1c1512', goatee='#1c1512', lip='#a05a48',
                       shirt_color='#b8302c', trim='#ece7dd', shorts='#243257'),
    }[_c['id']])
# barra da bermuda (acima do joelho, proporção real)
SHORTS_HEM = {'bruninho': KNEE_Z + 0.1, 'zeca': KNEE_Z + 0.1, 'caua': KNEE_Z + 0.12, 'taina': KNEE_Z + 0.3, 'pedrao': KNEE_Z + 0.1}
if '--previa' in argv:  # exporta com textura menor, para conferir no jogo em menos de um minuto
    TEX, AO_AMOSTRAS = 1024, 6
RAPIDO = '--rapido' in argv  # sem bake nem exportação: só renderiza (para ajustar formas)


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


# ---------------------------------------------------------------------------
# Estilização (animação 3D das artes): proporções, cabelo, sobrancelhas e bigode esculpidos
# ---------------------------------------------------------------------------
_sk_original = TargetService.target_string_to_shape_key


def _sk_extrapola(*a, **k):
    """alvos do MakeHuman acima de 1 (olhos de desenho animado): libera o limite da shape key"""
    sk = _sk_original(*a, **k)
    sk.slider_max = 3.0
    return sk


TargetService.target_string_to_shape_key = staticmethod(_sk_extrapola)


def group_weights(obj, name):
    out = [0.0] * len(obj.data.vertices)
    vg = obj.vertex_groups.get(name)
    if vg is not None:
        for v in obj.data.vertices:
            for g in v.groups:
                if g.group == vg.index:
                    out[v.index] = g.weight
    return out


def read_weights(o):
    names = {vg.index: vg.name for vg in o.vertex_groups}
    return [{names[g.group]: g.weight for g in v.groups if g.weight > 0} for v in o.data.vertices]


def write_weights(o, idx, w):
    """troca os pesos do vértice idx por w (normalizado)"""
    for g in [g.group for g in o.data.vertices[idx].groups]:
        o.vertex_groups[g].remove([idx])
    tot = sum(w.values())
    for n, x in w.items():
        if x > 1e-4 * tot:
            (o.vertex_groups.get(n) or o.vertex_groups.new(name=n)).add([idx], x / tot, 'REPLACE')


def smooth_weights(o, iters=14):
    """média dos pesos com os vizinhos: entre as pernas a bermuda pegava ora uma coxa, ora a outra, e rasgava"""
    ws = read_weights(o)
    nb = [[] for _ in ws]
    for e in o.data.edges:
        a, b = e.vertices
        nb[a].append(b)
        nb[b].append(a)
    for _ in range(iters):
        out = []
        for i, w in enumerate(ws):
            acc = {n: x * 0.5 for n, x in w.items()}
            for j in nb[i]:
                for n, x in ws[j].items():
                    acc[n] = acc.get(n, 0.0) + 0.5 * x / len(nb[i])
            out.append(acc)
        ws = out
    for i, w in enumerate(ws):
        write_weights(o, i, w)


def nearest_vert(o):
    kd = kdtree.KDTree(len(o.data.vertices))
    for v in o.data.vertices:
        kd.insert(v.co, v.index)
    kd.balance()
    return lambda co: kd.find(co)[1]


def loose_weights(p):
    """pesos da bermuda larga em função da posição: bermuda, barra da camisa e pele coberta usam a mesma
    conta e se movem juntas (copiar do vértice mais próximo desfiava a virilha no Shark)"""
    t = sstep(HIPS_Z + 0.03, HIPS_Z - 0.17, p.z)
    larg = 0.075 - 0.04 * sstep(HIPS_Z - 0.08, HIPS_Z - 0.2, p.z)
    a = sstep(-larg, larg, p.x)
    return {'hips': 1 - t + 1e-6, 'leg0': t * a, 'leg1': t * (1 - a)}


def fit_shirt_weights(c, clothes):
    """camisa e bermuda se mexem juntas: a barra da camisa copia os pesos da bermuda logo abaixo (senão a
    bermuda, puxada pela coxa, atravessava a barra no Shark e na queda) e o cós escondido sai do modelo.
    Nos ombros a camisa acompanha o braço como a pele; dali para baixo, só o tronco."""
    shirt = next(o for o in clothes if o.name.endswith('_camisa'))
    shorts = next(o for o in clothes if o.name.endswith('_bermuda'))
    trims = [o for o in clothes if o.name.endswith('_debrum')]
    tucked = c['shirt'] != 'crop'
    smooth_weights(shorts)
    if c['shorts_fit'] >= 0.8:
        # bermuda larga: do quadril para a coxa pela altura e de uma coxa para a outra de forma contínua
        # (pesos herdados da pele alternavam as coxas na virilha e o tecido rasgava com a perna alta)
        for v in shorts.data.vertices:
            write_weights(shorts, v.index, loose_weights(v.co))
    near, sw = nearest_vert(shorts), read_weights(shorts)
    for o in [shirt] + trims:
        att = o.data.attributes.get('tronco')
        if o is not shirt and c['shirt'] == 'long':
            continue  # gola e punhos: como a pele
        ws = read_weights(o)
        for v in o.data.vertices:
            if att is not None and att.data[v.index].value < 0.5 and c['shirt'] == 'long':
                continue  # manga
            z = v.co.z
            up = sstep(SHOULDER_Z - 0.1, SHOULDER_Z - 0.01, z)
            w = {}
            for n, x in ws[v.index].items():
                if n.startswith(('elbow', 'leg', 'knee', 'foot')):
                    continue
                if n.startswith('arm'):
                    w['chest'] = w.get('chest', 0) + x * (1 - up)
                    x *= up
                w[n] = w.get(n, 0) + x
            tot = sum(w.values())
            w = {n: x / tot for n, x in w.items()} if tot > 1e-5 else {'hips': 1.0}
            t = sstep(HIPS_Z + 0.14, HIPS_Z + 0.04, z) if tucked else 0.0
            if t > 0:
                b = loose_weights(v.co) if c['shorts_fit'] >= 0.8 else sw[near(v.co)]
                w = {n: w.get(n, 0) * (1 - t) + b.get(n, 0) * t for n in set(w) | set(b)}
            write_weights(o, v.index, w)
    if tucked:
        hem = min(v.co.z for v in shirt.data.vertices)
        bm = bmesh.new()
        bm.from_mesh(shorts.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(v.co.z > hem + 0.045 for v in f.verts)], context='FACES')
        bm.to_mesh(shorts.data)
        bm.free()


def costura_pesos(clothes):
    """regata modelada: pesos contínuos no pano, e viés, bainha e costuras com os pesos do ponto do pano embaixo deles"""
    shirt = next(o for o in clothes if o.name.endswith('_camisa'))
    smooth_weights(shirt, 10)
    near, ws = nearest_vert(shirt), read_weights(shirt)
    for o in clothes:
        if o.name.endswith('_debrum'):
            for v in o.data.vertices:
                write_weights(o, v.index, ws[near(v.co)])


def remove_hidden_skin(c, body, clothes):
    """tira do modelo a pele coberta pela roupa: em movimento ela segue o braço/a perna e furava o tecido.
    Fica uma margem de pele nas bordas (gola, cavas, punhos) e a coxa que aparece por dentro da bermuda."""
    trees = []
    for o in clothes:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        trees.append((BVHTree.FromBMesh(bm), 0.1 if o.name.endswith('_bermuda') else 0.05))
        bm.free()
    dom = dominant_groups(body)
    z_leg = SHORTS_HEM[c['id']] + 0.14
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.normal_update()
    hid, under = [], []
    for v in bm.verts:
        d = dom[v.index] or ''
        ok = not d.startswith(('leg', 'knee', 'foot')) or v.co.z > z_leg
        if d.startswith(('arm', 'elbow')):  # mão e braço encostados no corpo não estão "cobertos" pela regata
            ok = c['shirt'] == 'long' or v.co.z > SHOULDER_Z - 0.06
        hit = next((k for k, (t, far) in enumerate(trees) if t.ray_cast(v.co - v.normal * 0.004, v.normal, far)[0] is not None), None)
        # corpo largo (Pedrão): a coxa por dentro passa do tecido, então o raio não acha a bermuda por fora dela
        inside = bool(STYLE[c['id']].get('folga')) and SHORTS_HEM[c['id']] + 0.04 < v.co.z < HIPS_Z + 0.1 and not d.startswith(('arm', 'elbow'))
        hid.append(inside or (ok and hit is not None))
        # coxa sob a bermuda: mesmo a parte que fica no modelo (aparece por dentro da barra) dobra junto com ela
        under.append(hit is not None and clothes[hit].name.endswith('_bermuda') and not d.startswith(('arm', 'elbow')))
    shirt = next(o for o in clothes if o.name.endswith('_camisa'))
    near, sw = nearest_vert(shirt), read_weights(shirt)
    shorts = next(o for o in clothes if o.name.endswith('_bermuda'))
    near_s, sw_s = nearest_vert(shorts), read_weights(shorts)
    is_arm = lambda w: max(w, key=w.get, default='').startswith(('arm', 'elbow'))
    skw = read_weights(body)
    kids = []
    for v, h, u_ in zip(bm.verts, hid, under):  # a margem de pele que fica anda junto com a roupa
        if u_ or (STYLE[c['id']].get('folga') and SHORTS_HEM[c['id']] < v.co.z < HIPS_Z and (dom[v.index] or '').startswith(('leg', 'knee', 'hips'))):
            kids.append((v.index, loose_weights(v.co) if c['shorts_fit'] >= 0.8 else sw_s[near_s(v.co)]))
        elif h:
            j = near(v.co)
            if (shirt.data.vertices[j].co - v.co).length < 0.035 and (c['shirt'] != 'long' or is_arm(sw[j]) == is_arm(skw[v.index])):
                kids.append((v.index, sw[j]))
    # sovaco e ombro da regata: a pele fica (com o braço erguido a cava abre e mostrava o vazio), um pouco
    # mais funda e com os pesos da camisa
    if c['shirt'] != 'long':
        for v in bm.verts:
            if hid[v.index] and v.co.z > SHOULDER_Z - 0.2 and abs(v.co.x) > 0.13 and not under[v.index]:
                hid[v.index] = False
                v.co -= v.normal * 0.007
    for _ in range(2):  # margem nas bordas
        hid = [h and all(hid[e.other_vert(v).index] for e in v.link_edges) for h, v in zip(hid, bm.verts)]
    dead = [f for f in bm.faces if all(hid[v.index] for v in f.verts)]
    print('pele coberta', c['id'], len(dead), 'de', len(bm.faces), 'faces')
    for i, w in kids:
        write_weights(body, i, w)
    lay = bm.verts.layers.deform.active  # os pesos acabaram de mudar no objeto: relê antes de gravar a malha
    gi = {vg.name: vg.index for vg in body.vertex_groups}
    bm.verts.ensure_lookup_table()
    for i, w in kids:
        dv = bm.verts[i][lay]
        dv.clear()
        for n, x in w.items():
            dv[gi[n]] = x
    if STYLE[c['id']].get('folga'):  # coxa mais grossa que a perna da bermuda: afina só a parte coberta
        hem = SHORTS_HEM[c['id']]
        for v in bm.verts:
            if hem - 0.02 < v.co.z < HIPS_Z and (dom[v.index] or '').startswith(('leg', 'knee', 'hips')):
                k = 1 - 0.16 * sstep(hem - 0.02, hem + 0.05, v.co.z)
                x0 = LEG_X if v.co.x > 0 else -LEG_X
                v.co.x = x0 + (v.co.x - x0) * k
                v.co.y *= k
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bm.to_mesh(body.data)
    bm.free()


def fit_proportions(body):
    """leva o corpo do MPFB (medidas reais) às alturas do esqueleto do jogo: encurta a perna e alonga o
    tronco abaixo do peito. Braços, peito, pescoço e cabeça ficam como estão."""
    import bisect
    src = [0.0, 0.082, 0.628, 1.143, 1.398]
    dst = [0.0, ANKLE_Z, KNEE_Z, HIPS_Z, CHEST_Z]
    names = {vg.index: vg.name for vg in body.vertex_groups}
    for v in body.data.vertices:
        z = v.co.z
        if not 0.0 < z < src[-1]:
            continue
        i = bisect.bisect_right(src, z) - 1
        zn = dst[i] + (z - src[i]) * (dst[i + 1] - dst[i]) / (src[i + 1] - src[i])
        arm = sum(g.weight for g in v.groups if names[g.group].startswith(('arm', 'elbow')))
        v.co.z = zn + (z - zn) * min(1.0, arm)


def stylize(parts, body, c):
    """cabeça maior (todas as partes, a partir da base do pescoço), mãos e pés um pouco maiores"""
    st = STYLE[c['id']]
    k = st['head']
    z0, z1 = NECK_Z - 0.075, NECK_Z + 0.02
    ring_ = [v.co for v in body.data.vertices if abs(v.co.z - z0) < 0.015 and abs(v.co.x) < 0.12]
    piv = Vector((0, sum(p.y for p in ring_) / len(ring_), z0))
    for o in parts:
        for v in o.data.vertices:
            w = sstep(z0, z1, v.co.z)
            if w > 0:
                v.co = piv + (v.co - piv) * (1 + (k - 1) * w)
                v.co.z -= st['drop'] * w
    eye_lens(parts, st['eye'])
    dom = dominant_groups(body)
    vs = body.data.vertices
    bk = st.get('bulk')
    if bk:  # engrossa em volta do eixo de cada osso, misturado pelos pesos (transições suaves)
        names = {vg.index: vg.name for vg in body.vertex_groups}
        tan9 = math.tan(math.radians(9))
        for v in vs:
            p = v.co
            dx = dy = 0.0
            for g in v.groups:
                n = names[g.group]
                if n in ('hips', 'spine', 'chest'):
                    kx, ky = bk['torso']
                    bx, by = 0.0, 0.02
                elif n.startswith(('arm', 'elbow')):
                    kx = ky = bk['arm']
                    sgn = 1 if n.endswith('0') else -1
                    bx, by = sgn * (ARM_X + max(0.0, SHOULDER_Z - p.z) * tan9), 0.0
                    dx += g.weight * sgn * (bk['torso'][0] - 1) * ARM_X * 0.9  # o braço acompanha o tronco mais largo
                elif n.startswith(('leg', 'knee')):
                    kx = ky = bk['leg']
                    bx, by = (LEG_X if n.endswith('0') else -LEG_X), 0.0
                else:
                    continue
                dx += g.weight * (p.x - bx) * (kx - 1)
                dy += g.weight * (p.y - by) * (ky - 1)
            p.x += dx
            p.y += dy
    br = st.get('braco')
    if br:  # grossura do braço por altura (ombro, bíceps, antebraço, punho), medida na arte
        names = {vg.index: vg.name for vg in body.vertex_groups}
        zk = [WRIST_Z - 0.06, WRIST_Z + 0.03, ELBOW_Z - 0.09, SHOULDER_Z - 0.17, SHOULDER_Z + 0.02]
        kk = [1.0, br[3], br[2], br[1], br[0]]
        for i, sg in ((0, 1), (1, -1)):
            own = {f'arm{i}', f'elbow{i}'}
            sl = {}
            for v in vs:
                if dom[v.index] in own:
                    sl.setdefault(int(v.co.z / 0.02), []).append(v.co.copy())
            cen = {q: ((min(p.x for p in P) + max(p.x for p in P)) / 2, (min(p.y for p in P) + max(p.y for p in P)) / 2,
                       (max(p.x for p in P) - min(p.x for p in P)) / 2) for q, P in sl.items() if len(P) > 5}
            for v in vs:
                w = min(1.0, sum(g.weight for g in v.groups if names[g.group] in own))
                q = v.co.z / 0.02 - 0.5
                a, b = cen.get(int(math.floor(q))), cen.get(int(math.floor(q)) + 1)
                if w < 0.01 or v.co.z < zk[0] or not (a or b):
                    continue
                a, b, t = a or b, b or a, q - math.floor(q)
                cx, cy_, r = (a[k] * (1 - t) + b[k] * t for k in range(3))
                k = _suave(zk, kk, min(max(v.co.z, zk[0]), zk[-1])) - 1
                v.co.x += w * ((v.co.x - cx) * k + sg * r * k * 0.7)  # engrossa mais para fora: não entra no tronco
                v.co.y += w * (v.co.y - cy_) * k
    for i, s in ((0, 1), (1, -1)):
        hand = [v for v in vs if dom[v.index] == f'elbow{i}' and v.co.z < WRIST_Z + 0.04]
        wr = [v.co for v in hand if abs(v.co.z - WRIST_Z) < 0.015]
        if wr:
            pv = sum(wr, Vector()) / len(wr)
            for v in hand:
                w = sstep(WRIST_Z + 0.03, WRIST_Z - 0.03, v.co.z)
                v.co = pv + (v.co - pv) * (1 + (st['hand'] - 1) * w)
        foot = [v for v in vs if dom[v.index] in (f'foot{i}', f'knee{i}') and v.co.z < ANKLE_Z + 0.08]
        an = [v.co for v in foot if abs(v.co.z - ANKLE_Z) < 0.02]
        if an:
            pv = sum(an, Vector()) / len(an)
            pv.z = 0.0
            for v in foot:
                w = sstep(ANKLE_Z + 0.07, ANKLE_Z - 0.01, v.co.z)
                v.co = pv + (v.co - pv) * (1 + (st['foot'] - 1) * w)


def eye_lens(parts, k):
    """olhos de animação: amplia a região de cada olho (globo, pálpebras, cílios) em torno do centro
    do globo, com transição suave para o resto do rosto, e recua um pouco para o olho não saltar"""
    eyes = next(o for o in parts if 'high-poly' in o.name)
    cs = []
    for s in (1, -1):
        L = [v.co for v in eyes.data.vertices if v.co.x * s > 0]
        lo = Vector((min(p.x for p in L), min(p.y for p in L), min(p.z for p in L)))
        hi = Vector((max(p.x for p in L), max(p.y for p in L), max(p.z for p in L)))
        cs.append(((lo + hi) / 2, (hi.z - lo.z) / 2))
    z0, z1 = cs[0][0].z - 4 * cs[0][1], cs[0][0].z + 4 * cs[0][1]
    for o in parts:
        if 'teeth' in o.name:
            continue
        for v in o.data.vertices:
            if not (z0 < v.co.z < z1):
                continue
            p = v.co.copy()
            disp = Vector()
            for e, re in cs:
                w = sstep(2.7 * re, 1.3 * re, (p - e).length)
                if w > 0:
                    disp += (p - e) * ((k - 1) * w) + Vector((0, 0.3 * (k - 1) * re * w, 0))
            v.co = p + disp


def smooth_region(body, center, radius, iters):
    """alisa o relevo numa região (lábios, fenda das pálpebras): o desenho ali vem da arte pintada"""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    vs = [v for v in bm.verts if (v.co - center).length < radius]
    for _ in range(iters):
        bmesh.ops.smooth_vert(bm, verts=vs, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(body.data)
    bm.free()


class Builder:
    """malha montada aos poucos (tubos, bolhas, grades) com cor por vértice"""

    _mechas = 0

    def __init__(self):
        self.bm = bmesh.new()
        self.cols = []
        self.uv = self.bm.loops.layers.uv.new('mecha')  # UV 0..1 dentro da própria mecha
        self.mid = self.bm.faces.layers.int.new('mecha_id')  # 0 = sem mecha (grade do couro etc.)

    def _face(self, verts, uvs, mid):
        f = self.bm.faces.new(verts)
        f[self.mid] = mid
        for lp, q in zip(f.loops, uvs):
            lp[self.uv].uv = q

    def vert(self, co, col):
        self.cols.append(col)
        return self.bm.verts.new(co)

    def tube(self, pts, hw, hd=None, normals=None, seg=8, col=(1, 1, 1, 1), col1=None, closed=False, twist=0.0):
        """tubo de seção elíptica ao longo de pts. hw/hd: meia largura / meia profundidade (número,
        lista ou função de t). normals: direção da profundidade em cada ponto (ex.: normal da pele)."""
        n = len(pts)
        if n < 2:
            return
        val = lambda q, i, t: q(t) if callable(q) else (q[i] if isinstance(q, (list, tuple)) else q)
        rings = []
        prev = None
        for i, p in enumerate(pts):
            if closed:
                T = (pts[(i + 1) % n] - pts[i - 1]).normalized()
            else:
                T = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
            N = Vector(normals[i]) if normals else (prev if prev is not None else T.orthogonal())
            N = N - T * N.dot(T)
            N = N.normalized() if N.length > 1e-6 else T.orthogonal().normalized()
            prev = N
            Bn = T.cross(N)
            t = i / (n - 1) if not closed else i / n
            a_ = val(hw, i, t)
            b_ = val(hd, i, t) if hd is not None else a_
            cc = mixc(col, col1, t) if col1 is not None else col
            ring_ = []
            for k in range(seg):
                ang = 2 * math.pi * k / seg + twist * t
                ring_.append(self.vert(p + Bn * (math.cos(ang) * a_) + N * (math.sin(ang) * b_), cc))
            rings.append(ring_)
        last = n if closed else n - 1
        Builder._mechas += 1
        mid = Builder._mechas
        for i in range(last):
            r0, r1 = rings[i], rings[(i + 1) % n]
            v0, v1 = i / last, (i + 1) / last
            for k in range(seg):
                self._face((r0[k], r0[(k + 1) % seg], r1[(k + 1) % seg], r1[k]),
                           ((k / seg, v0), ((k + 1) / seg, v0), ((k + 1) / seg, v1), (k / seg, v1)), mid)
        if not closed:
            for ring_, p, cc, v in ((rings[0], pts[0], col, 0.0), (rings[-1], pts[-1], col1 or col, 1.0)):
                cv = self.vert(p, cc)
                for k in range(seg):
                    self._face((cv, ring_[k], ring_[(k + 1) % seg]), (((k + 0.5) / seg, v), (k / seg, v), ((k + 1) / seg, v)), mid)

    def blob(self, co, size, rot=None, col=(1, 1, 1, 1), seg=8, power=1.0):
        """elipsoide (power < 1: cantos de caixa arredondada)"""
        M = Matrix.Translation(Vector(co)) @ (rot.to_matrix().to_4x4() if rot is not None else Matrix.Identity(4))
        r = bmesh.ops.create_uvsphere(self.bm, u_segments=seg, v_segments=max(4, seg // 2 + 1), radius=1.0, calc_uvs=True)
        Builder._mechas += 1
        for f in {f for v in r['verts'] for f in v.link_faces}:
            f[self.mid] = Builder._mechas
        for v in r['verts']:
            q = v.co
            if power != 1.0:
                q = Vector([math.copysign(abs(x) ** power, x) for x in q])
            v.co = M @ Vector((q.x * size[0], q.y * size[1], q.z * size[2]))
            self.cols.append(col)

    def obj(self, name, material):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces[:])
        self.bm.normal_update()
        cols = self.cols
        o = obj_from_bm(name, self.bm, material)
        set_vcol(o, lambda v: cols[v.index])
        return o


def catmull(ctrl, n):
    """curva suave passando pelos pontos de controle (n amostras)"""
    P = [ctrl[0]] + list(ctrl) + [ctrl[-1]]
    out = []
    segs = len(ctrl) - 1
    for i in range(n):
        u = i / (n - 1) * segs
        k = min(int(u), segs - 1)
        t = u - k
        p0, p1, p2, p3 = P[k], P[k + 1], P[k + 2], P[k + 3]
        out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    return out


def ray_in(S, c, d, far=0.75):
    """primeiro ponto da superfície vindo de fora em direção a c (direção d a partir de c)"""
    hit = S.bvh.ray_cast(c + d * far, -d, far)
    return hit[0]


class Head:
    """medidas da cabeça depois da estilização"""

    def __init__(self, body, marks, el, er):
        vs = body.data.vertices
        self.ez = (el.z + er.z) / 2
        self.u = (el.x - er.x) / 2
        up = [v.co for v in vs if v.co.z > self.ez]
        self.top = max(p.z for p in up)
        self.h = self.top - self.ez
        hi = [p for p in up if p.z > self.ez + 0.35 * self.h]
        self.front = min(p.y for p in hi)
        self.back = max(p.y for p in up)
        self.side = max(abs(p.x) for p in hi)
        self.c = Vector((0, (self.front + self.back) / 2, self.ez + 0.3 * self.h))
        ears = [vs[i].co for i, w in enumerate(marks['ears']) if w > 0.5 and vs[i].co.x > 0]
        self.ear_top = max(p.z for p in ears)
        self.ear_bot = min(p.z for p in ears)
        az = [self.az(p) for p in ears]
        self.ear_a0, self.ear_a1 = min(az), max(az)

    def az(self, p):
        return math.atan2(abs(p.x), -(p.y - self.c.y))  # 0 = frente, pi = nuca

    def dir(self, phi, lat):
        s = math.sin(lat)
        return Vector((math.sin(phi) * s, -math.cos(phi) * s, math.cos(lat)))

    def topness(self, p):
        return sstep(self.ez + 0.5 * self.h, self.ez + 0.88 * self.h, p.z)


def hairline(H, front=0.62, temple=0.52, burn=-0.1, nape=-0.45, adv=0):
    """altura da linha do cabelo por azimute (0 = testa, pi = nuca); frações de h (olhos → topo)"""
    e0, e1 = math.degrees(H.ear_a0), math.degrees(H.ear_a1)
    zf, zt, zb, zn = (H.ez + f * H.h for f in (front, temple, burn, nape))
    ze = H.ear_top + 0.006
    kn = [(0, zf), (28, zf), (min(52, e0 - 27 - adv), zt), (e0 - 15 - adv, zt - 0.35 * (zt - zb)), (e0 - 6 - adv, zb), (e0 - 1 - 0.3 * adv, zb + 0.15 * (ze - zb)), (e0 + 2, ze), (e1 + 2, ze),
          (e1 + 18, zn + 0.3 * (ze - zn)), (150, zn), (181, zn)]

    def z(a):
        a = abs(math.degrees(a))
        for (a0, z0), (a1, z1) in zip(kn, kn[1:]):
            if a <= a1:
                return z0 + (z1 - z0) * sstep(a0, a1, a)
        return zn
    return z


def hair_grid(B, H, S, zline, thick, color, rows=20, cols=96, close=True):
    """casca de cabelo: grade polar em volta do crânio, do topo até a linha do cabelo, afastada da
    pele por thick(phi, f, p) (f: 0 no topo … 1 na borda). Devolve o alcance (latitude) por coluna."""
    bm = B.bm
    lat_max = []
    for j in range(cols):
        phi = -math.pi + 2 * math.pi * j / cols
        zl = zline(phi)
        lo, hi = 0.05, 2.6
        for _ in range(16):
            mid = (lo + hi) / 2
            p = ray_in(S, H.c, H.dir(phi, mid))
            if p is None or p.z < zl:
                hi = mid
            else:
                lo = mid
        lat_max.append(lo)
    for _ in range(2):  # borda sem dentes
        lat_max = [0.25 * lat_max[j - 1] + 0.5 * lat_max[j] + 0.25 * lat_max[(j + 1) % cols] for j in range(cols)]
    up = Vector((0, 0, 1))
    p0 = ray_in(S, H.c, up)
    top = B.vert(p0 + up * thick(0.0, 0.0, p0), color(0.0, 0.0, p0))
    grid = []
    for j in range(cols):
        phi = -math.pi + 2 * math.pi * j / cols
        col_ = []
        for i in range(1, rows + 1):
            f = i / rows
            d = H.dir(phi, lat_max[j] * f)
            p = ray_in(S, H.c, d) or (H.c + d * H.side)
            lt = lat_max[j] * f
            while p.z < zline(phi) - 0.025 and lt > 0.3:  # o raio passou da nuca e bateu no ombro
                lt *= 0.97
                d = H.dir(phi, lt)
                p = ray_in(S, H.c, d) or (H.c + d * H.side)
            col_.append(B.vert(p + d * thick(phi, f, p), color(phi, f, p)))
        if close:
            col_.append(B.vert(p + d * 0.0015, color(phi, 1.0, p)))
        grid.append(col_)
    n = len(grid[0])
    for j in range(cols):
        a, b = grid[j], grid[(j + 1) % cols]
        bm.faces.new((top, a[0], b[0]))
        for i in range(n - 1):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    return lat_max


def hair_point(H, S, lat_max, phi, f):
    cols = len(lat_max)
    j = int(round((phi + math.pi) / (2 * math.pi) * cols)) % cols
    d = H.dir(phi, lat_max[j] * f)
    p = ray_in(S, H.c, d)
    return p, d


def build_hair(c, body, S, H):
    """cabelo esculpido de cada personagem (malha opaca com cor por vértice)"""
    import random as _r
    rnd = _r.Random(len(c['id']) * 7 + 3)
    K = STYLE[c['id']]['head']
    kind = c['hair']
    c1, c2 = hexcol(c['hair_color']), hexcol(c['hair_color2'])
    m_hair = vcol_material(c['id'] + '_cabelo', 0.55)
    B = Builder()
    out = []
    frontness = lambda phi: sstep(1.5, 0.5, abs(phi))
    lerp = lambda a, b, t: a + (b - a) * t

    def comb(lm, thick, flow, shade):
        """fábrica de mechas que acompanham o crânio: andam no sentido do penteado, flow(p, variação), e
        voltam à superfície a cada passo; param na linha do cabelo"""
        def strand(phi, f, L, r0, tip, cc):
            p, d = hair_point(H, S, lm, phi, f)
            if p is None:
                return
            jit = Vector((rnd.uniform(-0.25, 0.25), rnd.uniform(-0.25, 0.25), 0))
            pts, nrm = [], []
            n = 7
            q = p + d * thick(phi, f, p)
            for i in range(n):
                t = i / (n - 1)
                pts.append(q + d * (r0 * 0.25 + tip * t ** 2.5))
                nrm.append(d.copy())
                w = flow(p, jit)
                w = (w - d * w.dot(d)).normalized()
                q2 = p + w * (L / (n - 1))
                d = (q2 - H.c).normalized()
                p = ray_in(S, H.c, d) or q2
                ph = math.atan2(d.x, -d.y)
                j = int(round((ph + math.pi) / (2 * math.pi) * len(lm))) % len(lm)
                fq = math.acos(max(-1, min(1, d.z))) / lm[j]
                if fq > (1.05 if abs(ph) < 0.9 else 0.99):  # não passa da linha do cabelo
                    break
                q = p + d * thick(ph, min(0.9, fq), p)
            if len(pts) < 3:
                return
            w0 = lambda t: r0 * (0.2 + 0.8 * sstep(0, 0.35, t)) * (1 - 0.93 * t ** 1.8)
            B.tube(pts, w0, lambda t: 0.55 * w0(t), normals=nrm, seg=5, col=mixc(cc, shade, 0.45), col1=mixc(cc, (1, 1, 1, 1), 0.15))
        return strand

    if kind == 'grisalho':  # Zeca: penteado para trás e de lado, entradas, laterais curtas e grisalhas
        zl = hairline(H, front=H.front_f, temple=H.front_f + 0.02, burn=-0.16, nape=-0.55, adv=2)
        dark = mixc(c1, (0, 0, 0, 1), 0.35)
        up = lambda p: sstep(H.ez + 0.38 * H.h, H.ez + 0.85 * H.h, p.z)

        def thick(phi, f, p):
            edge = sstep(1.0, 0.72, f)
            return (0.004 + 0.02 * up(p) * max(0.15, 1 - (p.x / H.side) ** 2) * (1 - 0.35 * sstep(-0.2, 0.9, (p.y - H.c.y) / H.side))) * (0.08 + 0.92 * edge) * K

        def tone(p, phi):  # escuro no alto, grisalho nas têmporas
            return mixc(c2, c1, 0.08 + 0.92 * max(up(p), sstep(1.0, 0.5, abs(phi))))
        lm = hair_grid(B, H, S, zl, thick, lambda phi, f, p: mixc(tone(p, phi), dark, 0.35), rows=20, cols=96)

        def flow(p, jit):
            v = up(p)
            return (Vector((0.45, 1.0, 0)) + jit * 0.5) * v + (Vector((0, 1.0, -0.75)) + jit * 0.4) * (1 - v)
        strand = comb(lm, thick, flow, dark)
        for k in range(520):
            phi, f = rnd.uniform(-math.pi, math.pi), rnd.uniform(0.02, 0.97) ** 0.7
            if k >= 360:  # raiz da franja: cobre a borda da testa
                phi, f = rnd.uniform(-1.05, 1.05), rnd.uniform(0.9, 1.0)
            p, _d = hair_point(H, S, lm, phi, f)
            if p is None:
                continue
            cc = mixc(tone(p, phi), c2, rnd.uniform(0.0, 0.7) ** 3)  # fios brancos espalhados
            fino = 0.55 if k >= 360 or up(p) < 0.4 else 0.85
            strand(phi, f, K * rnd.uniform(0.05, 0.085), K * rnd.uniform(0.0045, 0.0075) * fino, K * rnd.uniform(0.0, 0.002), cc)

    elif kind == 'platinado':  # Bruninho: curto, franja penteada de lado com pontas soltas, laterais batidas
        zl = hairline(H, front=H.front_f, temple=H.front_f - 0.1, burn=-0.08, nape=-0.5, adv=2)
        side_col = mixc(c1, c2, 0.5)
        shade = mixc(c2, hexcol('#c9ad74'), 0.4)
        vol = lambda p: sstep(H.ez + 0.56 * H.h, H.ez + 0.9 * H.h, p.z)

        def thick(phi, f, p):  # alto e cheio na frente (topete), quase raspado nos lados
            edge = sstep(1.0, 0.8, f)
            return (0.003 + (0.02 + 0.012 * frontness(phi)) * vol(p)) * (0.12 + 0.88 * edge) * K

        lm = hair_grid(B, H, S, zl, thick, lambda phi, f, p: mixc(side_col, shade, 0.4 * vol(p) * sstep(1.0, 0.75, f)), rows=20, cols=96)

        def flow(p, jit):
            v = vol(p)
            back = 0.55 * sstep(H.c.y - 0.2 * H.side, H.c.y + 0.6 * H.side, p.y)
            top = Vector((1.0, 0.12 + back, 0.25)) + jit * 1.3  # penteado para o lado esquerdo dele
            return top * v + (Vector((0, 0.45, -1)) + jit * 0.5) * (1 - v)
        strand = comb(lm, thick, flow, shade)
        for k in range(420):  # laterais: fios curtos e finos
            phi, f = rnd.uniform(0.55, math.pi) * rnd.choice((1, -1)), rnd.uniform(0.4, 0.98)
            p, _d = hair_point(H, S, lm, phi, f)
            if p is not None and vol(p) < 0.55:
                strand(phi, f, K * rnd.uniform(0.03, 0.045), K * rnd.uniform(0.0028, 0.004), 0.0, mixc(c1, c2, rnd.uniform(0.2, 0.8)))
        for k in range(210):  # mechas grossas do alto, viradas para o lado
            phi, f = rnd.uniform(-math.pi, math.pi), rnd.uniform(0.0, 0.8) ** 0.6
            p, _d = hair_point(H, S, lm, phi, f)
            if p is not None and vol(p) > 0.35:
                strand(phi, f, K * rnd.uniform(0.07, 0.11), K * rnd.uniform(0.009, 0.014), K * rnd.uniform(0.002, 0.014), mixc(c1, c2, rnd.uniform(0, 0.5)))
        for k in range(84):  # franja: nasce na linha do cabelo e sobe para o lado, com as pontas soltas
            phi = -1.05 + 1.95 * (k + rnd.random()) / 84
            strand(phi, rnd.uniform(0.84, 1.0), K * rnd.uniform(0.07, 0.11), K * rnd.uniform(0.008, 0.013), K * rnd.uniform(0.002, 0.016), mixc(c1, c2, rnd.uniform(0, 0.35)))
        m_hair = vcol_material(c['id'] + '_cabelo_curto', 0.55)

    elif kind == 'cacheado':  # Pedrão: curto dos lados, volume ondulado em cima
        zl = hairline(H, front=H.front_f, temple=H.front_f - 0.06, burn=-0.2, nape=-0.5, adv=2)

        def thick(phi, f, p):
            t = H.topness(p)
            edge = sstep(1.0, 0.8, f)
            return (0.003 + 0.025 * t) * (0.1 + 0.9 * edge) * K

        lm = hair_grid(B, H, S, zl, thick, lambda phi, f, p: mixc(c1, c2, 0.2), rows=18, cols=96)
        for _ in range(330):  # cachos curtos deitados: meia-lua grossa afinando na ponta
            phi, f = rnd.uniform(-math.pi, math.pi), rnd.uniform(0.0, 1.0) ** 0.65
            p, d = hair_point(H, S, lm, phi, f)
            if p is None or H.topness(p) < 0.2:
                continue
            t1 = d.orthogonal().normalized()
            t1 = Quaternion(d, rnd.uniform(0, 6.28)) @ t1
            t2 = d.cross(t1)
            sz_ = (0.5 + 0.5 * sstep(0.2, 0.7, H.topness(p))) * (0.6 + 0.4 * sstep(1.0, 0.8, f))
            R, r = K * rnd.uniform(0.014, 0.021) * sz_, K * rnd.uniform(0.0065, 0.009) * sz_
            q = p + d * (thick(phi, f, p) - r * 0.3)
            a0, turn = rnd.uniform(0, 6.28), rnd.uniform(3.6, 5.6) * rnd.choice((1, -1))
            pts = [q + (t1 * math.cos(a0 + turn * i / 11) + t2 * math.sin(a0 + turn * i / 11)) * (R * (1 - 0.55 * i / 11)) + d * (K * 0.008 * math.sin(math.pi * i / 11)) for i in range(12)]
            cc = mixc(c1, c2, rnd.uniform(0, 0.9))
            B.tube(pts, lambda t, r=r: r * (0.55 + 0.45 * math.sin(math.pi * min(1, t * 1.5 + 0.15))) * (1 - 0.6 * t * t), seg=6, col=mixc(cc, (0, 0, 0, 1), 0.35), col1=cc)
        strand = comb(lm, thick, lambda p, jit: Vector((0, 0.45, -1)) + jit * 1.6, mixc(c1, (0, 0, 0, 1), 0.4))
        for _ in range(480):  # laterais curtas: fios em vez de um capacete liso
            phi, f = rnd.uniform(0.7, math.pi) * rnd.choice((1, -1)), rnd.uniform(0.35, 0.97)
            p, _d = hair_point(H, S, lm, phi, f)
            if p is not None and H.topness(p) < 0.4:
                strand(phi, f, K * rnd.uniform(0.03, 0.055), K * rnd.uniform(0.0026, 0.0038), 0.0, mixc(c1, c2, rnd.uniform(0, 0.35)))

    elif kind == 'afro':  # Cauã: black power de cachos, faixa na testa
        hw_ = HEAD_ART[c['id']]['hw']
        zb0 = H.z_hair - 0.02 * hw_
        zb1 = zb0 + 0.5 * hw_
        slope = lambda a: -0.62 * hw_ * sstep(0.35, 1.45, abs(a)) + 0.1 * hw_ * sstep(1.9, 3.0, abs(a))  # desce até a orelha
        zn = H.ez - 0.62 * hw_

        def zl(a):
            a = abs(a)
            return zb1 + slope(a) - 0.05 * hw_ + (zn - zb1 - slope(a)) * sstep(math.radians(88), math.radians(118), a)

        def thick(phi, f, p):
            a = abs(phi)
            body_ = 0.05 + 0.012 * sstep(1.2, 2.0, a)
            return body_ * lerp(lerp(0.75, 0.35, frontness(phi)), 1.0, sstep(1.0, 0.7, f)) * K

        core = mixc(c1, (0, 0, 0, 1), 0.35)
        lm = hair_grid(B, H, S, zl, thick, lambda phi, f, p: core, rows=14, cols=64)
        g = math.pi * (3 - math.sqrt(5))
        N = 500
        for k in range(N):
            z = 1 - 2 * (k + 0.5) / N
            lat = math.acos(z)
            phi = ((g * k + math.pi) % (2 * math.pi)) - math.pi
            j = int(round((phi + math.pi) / (2 * math.pi) * len(lm))) % len(lm)
            if lat > lm[j] * 1.02:
                continue
            f = lat / lm[j]
            d = H.dir(phi, lat)
            p = ray_in(S, H.c, d)
            if p is None or (p - H.c).length > 1.9 * hw_:  # o raio bateu no ombro: seria um cacho solto no ar
                continue
            # cresce para fora e cai com o peso: em cima abre, dos lados pende
            grav = 0.6 + 0.9 * sstep(0.4, 1.5, lat)
            jit = Vector((rnd.uniform(-0.4, 0.4), rnd.uniform(-0.4, 0.4), rnd.uniform(-0.2, 0.3)))
            fr = frontness(phi) * sstep(0.75, 1.0, f)
            L = K * rnd.uniform(0.070, 0.104) * (1 - 0.35 * fr)
            R, r = K * rnd.uniform(0.0078, 0.0100), K * rnd.uniform(0.0088, 0.0108)
            turns = rnd.uniform(2.4, 3.3) * rnd.choice((1, -1)) * (1 - 0.35 * fr)
            ph = rnd.uniform(0, 6.28)
            q, ax = p + d * (thick(phi, f, p) - 0.016 * K), (d + jit * 0.6).normalized()
            n_ = 17
            pts = []
            for i in range(n_):
                t = i / (n_ - 1)
                w_ = (ax + Vector((0, 0, -grav * 1.5 * t))).normalized()
                q = q + w_ * (L / (n_ - 1))
                e1 = w_.cross(Vector((0.31, 0.62, 0.72))).normalized()
                e2 = w_.cross(e1)
                ang = ph + t * turns * 2 * math.pi
                pts.append(q + (e1 * math.cos(ang) + e2 * math.sin(ang)) * (R * (0.35 + 0.65 * math.sin(math.pi * min(1.0, 0.12 + t * 0.95)))))
            cc = mixc(c1, c2, rnd.uniform(0.0, 0.8))
            w0 = lambda t, r=r: r * (0.75 + 0.25 * sstep(0, 0.2, t)) * (1 - 0.62 * sstep(0.5, 1.0, t) ** 1.5)
            B.tube(pts, w0, lambda t, w0=w0: 0.62 * w0(t), seg=6, col=mixc(core, cc, 0.45), col1=cc, twist=turns * 2 * math.pi)
        # faixa de tecido: alta na testa, descendo até as orelhas
        Bb = Builder()
        seg = 72
        rowsb = []
        for ff, off in ((0.0, 0.003), (0.12, 0.009), (0.5, 0.0115), (0.88, 0.009), (1.0, 0.003)):
            row = []
            for k in range(seg):
                a = 2 * math.pi * k / seg
                aa = a if a <= math.pi else a - 2 * math.pi
                d = Vector((math.sin(a), -math.cos(a), 0))
                z2 = zb0 + (zb1 - zb0) * ff + slope(aa)
                o = Vector((0, H.c.y, z2))
                p = ray_in(S, o, d) or (o + d * H.side)
                p = o + d * min((p - o).length, 1.09 * hw_ / max(abs(d.x), 0.55))  # por cima da orelha, sem abraçá-la
                wr = 0.0012 * math.sin(a * 23 + ff * 9) * math.sin(math.pi * ff)
                row.append(Bb.vert(p + d * (off + wr) * K, (1, 1, 1, 1)))
            rowsb.append(row)
        for i in range(len(rowsb) - 1):
            for k in range(seg):
                Bb.bm.faces.new((rowsb[i][k], rowsb[i][(k + 1) % seg], rowsb[i + 1][(k + 1) % seg], rowsb[i + 1][k]))
        band = Bb.obj('faixa', mat(c['id'] + '_faixa', c['headband'], 0.8))
        out.append(band)

    elif kind == 'rabo':  # Tainá: cabelo puxado para trás e rabo de cavalo alto
        zl = hairline(H, front=H.front_f, temple=H.front_f - 0.12, burn=0.2, nape=-0.38, adv=-6)
        d0 = H.dir(math.pi, 0.5)
        p0 = ray_in(S, H.c, d0) + d0 * 0.012 * K
        e1 = d0.orthogonal().normalized()
        e2 = d0.cross(e1)

        def groove(p):  # sulcos convergindo para o elástico
            q = p - p0
            return math.sin(46 * math.atan2(q.dot(e1), q.dot(e2)) + 1.5 * math.sin(q.length * 30 / K))

        def thick(phi, f, p):
            edge = sstep(1.0, 0.86, f)
            return (0.011 * (0.25 + 0.75 * edge) + 0.0011 * groove(p) * edge) * K

        lm = hair_grid(B, H, S, zl, thick, lambda phi, f, p: mixc(c1, c2, 0.3 + 0.3 * groove(p)), rows=26, cols=230)
        ctrl = [Vector(q) * K for q in ((0, 0, 0), (-0.01, 0.045, 0.035), (-0.05, 0.095, 0.04), (-0.105, 0.115, 0.0),
                                        (-0.15, 0.105, -0.08), (-0.175, 0.08, -0.17), (-0.2, 0.06, -0.26), (-0.25, 0.045, -0.33))]
        cl = catmull([p0 + q for q in ctrl], 30)
        shade = mixc(c1, (0, 0, 0, 1), 0.4)
        strand = comb(lm, thick, lambda p, jit: (p0 - p).normalized() + jit * 0.08, shade)
        for _ in range(150):  # fios puxados para o rabo, rentes
            phi, f = rnd.uniform(-math.pi, math.pi), rnd.uniform(0.1, 0.9) ** 0.6
            p, _d = hair_point(H, S, lm, phi, f)
            if p is not None and (p0 - p).length > 0.06 * K:
                strand(phi, f, min(K * rnd.uniform(0.1, 0.16), 0.85 * (p0 - p).length), K * rnd.uniform(0.003, 0.0048), 0.0, mixc(c1, c2, rnd.uniform(0, 0.55)))
        T0 = (cl[1] - cl[0]).normalized()
        Nn = T0.orthogonal().normalized()
        frames = []
        nf_ = len(cl)
        for i, p in enumerate(cl):
            T = (cl[min(i + 1, nf_ - 1)] - cl[max(i - 1, 0)]).normalized()
            Nn = (Nn - T * Nn.dot(T)).normalized()
            frames.append((T, Nn, T.cross(Nn)))
        # miolo cheio + mechas largas em volta, soltando e ondulando para a ponta
        strands = [(0.0, 0.0, 0.034, 0.86)] + [(2 * math.pi * i / 13 + rnd.uniform(-0.2, 0.2), rnd.uniform(0.02, 0.03), rnd.uniform(0.015, 0.021), rnd.uniform(0.72, 1.0)) for i in range(13)]
        for th0, rho, r0, ln in strands:
            pts, nrm = [], []
            nseg = max(8, int(nf_ * ln))
            ph = rnd.uniform(0, 6.28)
            for i in range(nseg):
                t = i / (nf_ - 1)
                T, N_, B_ = frames[i]
                spread = rho * K * (0.35 + 1.25 * math.sin(math.pi * min(1.0, 0.1 + t * 0.75))) + 0.016 * K * t * math.sin(ph + t * 8)
                a = th0 + 0.9 * t
                o_ = N_ * math.cos(a) + B_ * math.sin(a)
                pts.append(cl[i] + o_ * spread)
                nrm.append(o_)
            cc = mixc(c1, c2, rnd.uniform(0.0, 0.75))
            w0 = lambda t, r0=r0: K * r0 * (0.5 + 0.75 * math.sin(math.pi * min(1.0, 0.08 + t * 0.95)) ** 0.7) * (1 - 0.92 * t ** 3) + 0.0015
            B.tube(pts, w0, lambda t, w0=w0: 0.6 * w0(t), normals=nrm, seg=7, col=cc, col1=mixc(cc, c2, 0.4))
        ring_pts = [cl[1] + (frames[1][1] * math.cos(a) + frames[1][2] * math.sin(a)) * (0.03 * K) for a in (2 * math.pi * i / 16 for i in range(16))]
        Bt = Builder()
        Bt.tube(ring_pts, 0.008 * K, seg=6, closed=True)
        out.append(Bt.obj('elastico', mat('elastico', '#b3a652', 0.8)))
    out.insert(0, B.obj(c['id'] + '_cabelo', m_hair))
    return out


# Medidas das artes, para comparar com --medidas. Pixels medidos em assets/referencias/<id>.jpg: olho direito do
# personagem (à esquerda na imagem), olho esquerdo, boca, bordas do rosto na linha dos olhos, queixo e
# linha do cabelo (no Cauã, a borda de baixo da faixa).
ART_SPEC = {
    'bruninho': dict(eyes=((820, 354), (912, 362)), mouth=(862, 445), face=(760, 965), chin=510, hair=264),
    'zeca': dict(eyes=((850, 356), (944, 358)), mouth=(900, 455), face=(785, 990), chin=535, hair=252),
    'caua': dict(eyes=((800, 469), (900, 462)), mouth=(858, 555), face=(755, 960), chin=640, hair=390),
    'taina': dict(eyes=((811, 401), (910, 403)), mouth=(860, 485), face=(765, 955), chin=550, hair=312),
    'pedrao': dict(eyes=((846, 443), (938, 454)), mouth=(890, 535), face=(770, 1000), chin=640, hair=338),
}


# Forma da cabeça medida nas artes. hw: meia largura do rosto na linha dos olhos (m); os outros em unidades de hw,
# a partir dos olhos: olho (meia distância entre eles), boca, queixo (para baixo), topo do crânio (sem cabelo);
# mand: meia largura na boca, no meio do caminho e no queixo · pesc: meia largura do pescoço
HEAD_ART = {
    'bruninho': dict(hw=0.131, nariz=0.52, olho=0.45, boca=0.86, queixo=1.5, topo=1.4, mand=(0.84, 0.66, 0.36), pesc=0.66),
    'zeca': dict(hw=0.127, nariz=0.57, olho=0.46, boca=0.96, queixo=1.72, topo=1.4, mand=(0.92, 0.8, 0.5), pesc=0.8),
    'caua': dict(hw=0.131, nariz=0.54, olho=0.485, boca=0.87, queixo=1.64, topo=1.4, mand=(0.82, 0.64, 0.36), pesc=0.6),
    'taina': dict(hw=0.124, nariz=0.62, olho=0.51, boca=0.87, queixo=1.54, topo=1.62, mand=(0.8, 0.58, 0.28), pesc=0.55),
    'pedrao': dict(hw=0.152, nariz=0.52, olho=0.41, boca=0.76, queixo=1.62, topo=1.38, mand=(1.03, 0.95, 0.62), pesc=0.92),
}


def _suave(xs, ys, x):
    """interpolação monótona suave por trechos (Hermite), reta fora das pontas"""
    n = len(xs)
    d = [(ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) for i in range(n - 1)]
    m = [d[0]] + [0 if d[i - 1] * d[i] <= 0 else 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]) for i in range(1, n - 1)] + [d[-1]]
    if x <= xs[0]:
        return ys[0] + (x - xs[0]) * m[0]
    if x >= xs[-1]:
        return ys[-1] + (x - xs[-1]) * m[-1]
    i = max(k for k in range(n - 1) if xs[k] <= x)
    h = xs[i + 1] - xs[i]
    t = (x - xs[i]) / h
    return ((2 * t ** 3 - 3 * t * t + 1) * ys[i] + (t ** 3 - 2 * t * t + t) * h * m[i]
            + (3 * t * t - 2 * t ** 3) * ys[i + 1] + (t ** 3 - t * t) * h * m[i + 1])


def fit_head(c, parts, body, marks, el, er, mz, chin_z):
    """leva a cabeça às proporções da arte (HEAD_ART): alturas de queixo, boca e topo, distância entre os
    olhos, afinamento da mandíbula e largura do pescoço. Os olhos ficam na altura em que estavam."""
    A = HEAD_ART[c['id']]
    H = Head(body, marks, el, er)
    dom = dominant_groups(body)
    vs = body.data.vertices
    hw, ez, cy = A['hw'], H.ez, H.c.y
    face = [v.co for v in vs if marks['ears'][v.index] < 0.3 and v.co.y < cy and dom[v.index] == 'head']
    gn = {vg.index for vg in body.vertex_groups if vg.name in ('neck', 'chest')}
    wneck = [sum(g.weight for g in v.groups if g.group in gn) for v in vs]

    def width(z):
        return max([abs(p.x) for p in face if abs(p.z - z) < 0.012] or [0.0])
    hw0 = width(ez)
    neck = [v.co for v in vs if dom[v.index] == 'neck' and abs(v.co.z - (chin_z - 0.01)) < 0.02]
    nw0 = max([abs(p.x) for p in neck] or [hw0 * 0.8])
    ny = sum(p.y for p in neck) / len(neck) if neck else cy
    base = NECK_Z - 0.12
    S0 = Surf(body)
    cand = [chin_z * 0 + mz + (ez - mz) * k / 40 for k in range(8, 34)]
    nz = min(cand, key=lambda z: (S0.front(0, z)[0] or Vector((0, 9, 0))).y)  # ponta do nariz
    print('nariz', c['id'], round((ez - nz) / (ez - mz), 2), '->', A['nariz'])
    zs = [base, chin_z, mz, nz, ez, H.top]
    zt = [base, ez - A['queixo'] * hw, ez - A['boca'] * hw, ez - A['nariz'] * A['boca'] * hw, ez, ez + A['topo'] * hw]
    # escala da largura do rosto por altura (de baixo para cima, já nas alturas antigas)
    lv = [chin_z, (chin_z + mz) / 2, mz, ez]
    want = [A['mand'][2] * hw, A['mand'][1] * hw, A['mand'][0] * hw, hw]
    ks = [w / max(width(z), 0.02) for w, z in zip(want, lv)]
    k0, u0, u1 = hw / hw0, H.u * hw / hw0, A['olho'] * hw
    for o in parts:
        for v in o.data.vertices:
            p = v.co
            if p.z <= base:
                continue
            z = p.z
            up = sstep(base, chin_z, z)                       # 0 nos ombros, 1 do queixo para cima
            front = sstep(cy + 0.25 * hw0, cy - 0.35 * hw0, p.y)  # rosto (frente) contra nuca
            kf = _suave(lv, ks, max(chin_z, min(z, ez))) if z < ez else k0
            kb = k0 + (A['pesc'] * hw / nw0 - k0) * sstep(ez - 0.1 * hw0, chin_z + 0.15 * hw0, z)  # atrás: crânio → pescoço
            nk = max(sstep(0.25, 0.85, wneck[v.index]) if o is body else 0.0, sstep(chin_z + 0.012, chin_z - 0.03, z))
            kx = kb + (kf - kb) * front * (1 - nk)
            kx = 1 + (kx - 1) * up
            ky = 1 + (k0 + (kb - k0) * nk - 1) * up
            c_y = ny + (cy - ny) * sstep(chin_z, ez, z)
            x = p.x * kx
            if front > 0 and z > mz:                       # olhos na distância da arte
                ax = abs(x)
                nx = ax * u1 / u0 if ax < u0 else u1 + (ax - u0) * (hw - u1) / max(hw - u0, 1e-4) if ax < hw else ax
                x = math.copysign(ax + (nx - ax) * front * sstep(mz, mz + 0.4 * (ez - mz), z) * sstep(ez + 1.0 * hw0, ez + 0.5 * hw0, z), x)
            p.x = x
            p.y = c_y + (p.y - c_y) * ky
            p.z = _suave(zs, zt, z)
    body.data.update()
    ch = Surf(body).front(0, ez - A['queixo'] * hw - 0.004)[0]
    if ch is not None:  # papada e linha da mandíbula sem vincos
        smooth_region(body, ch + Vector((0, 0.045, -0.012)), 0.085, 9)


# tom de pele (média das bochechas da arte, sRGB) e altura da linha do cabelo em unidades olhos→queixo
PELE = {'bruninho': '#d38c64', 'zeca': '#d8926c', 'caua': '#ad6846', 'taina': '#dc8f64', 'pedrao': '#d9936b'}
LINHA_CABELO = {'bruninho': 0.60, 'zeca': 0.57, 'caua': 0.43, 'taina': 0.60, 'pedrao': 0.56}
LABIO = {'bruninho': '#b9685a', 'zeca': '#ad6656', 'caua': '#93534a', 'taina': '#bb5f58', 'pedrao': '#bd6a5c'}
BARBA = {'zeca': dict(cor='#4a4440', sombra=0.30), 'pedrao': dict(cor='#241a15', cavanhaque=1, sombra=0.10),
         'caua': dict(cor='#22150d', cavanhaque=1)}


def malha(nome, V, F, material, C=None, pecas=None):
    """objeto a partir de vértices/faces; C: cor sRGB por vértice; pecas: tubos que viram células do atlas"""
    import numpy as np
    me = bpy.data.meshes.new(nome)
    me.from_pydata([tuple(map(float, v)) for v in V], [], [tuple(int(i) for i in f) for f in F])
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    me.materials.append(material)
    o = bpy.data.objects.new(nome, me)
    COLL.objects.link(o)
    if C is not None:
        cor_ = [hexcol('#%02x%02x%02x' % tuple(int(round(255 * min(1, max(0, float(x))))) for x in c)) for c in C]
        set_vcol(o, lambda v: cor_[v.index])
    if pecas:
        uvl = me.uv_layers.new(name='mecha')
        mid = me.attributes.new('mecha_id', 'INT', 'FACE')
        ini = {}
        for o0, n, seg in pecas:
            if seg:
                Builder._mechas += 1
                for i in range(o0, o0 + n):
                    ini[i] = (o0, n // seg - 1, seg, Builder._mechas)
        for poly in me.polygons:
            vs = [ini.get(me.loops[l].vertex_index) for l in poly.loop_indices]
            if vs[0] is None:
                continue
            o0, m, seg, k = vs[0]
            mid.data[poly.index].value = k
            idx = [me.loops[l].vertex_index - o0 for l in poly.loop_indices]
            cols = [i % seg for i in idx]
            volta = max(cols) - min(cols) > 1 and len(cols) == 4
            for l, i, cc in zip(poly.loop_indices, idx, cols):
                uvl.uv[l].vector = ((cc + (seg if volta and cc == 0 else 0)) / seg, (i // seg) / m)
    return o


def tinta_do_rosto(c, cab, hw, cy, ez, size=1024):
    """a pintura do rosto como imagem projetada de frente (mesmo formato que project_art_face espera)"""
    import numpy as np
    x0, x1, z0, z1 = -1.1, 1.1, -cab.p['queixo'] - 0.5, 1.0
    X, Z = np.meshgrid(np.linspace(x0, x1, size), np.linspace(z0, z1, size))
    C = cb.pintar(cab, X, Z, PELE[c['id']], LABIO[c['id']], BARBA.get(c['id']))
    img = bpy.data.images.new(c['id'] + '_rosto_pintado', size, size, alpha=True)
    img.pixels.foreach_set(np.concatenate([C, np.ones(C.shape[:2] + (1,))], axis=2).astype(np.float32).ravel())
    img.update()
    img.pack()
    skin = tuple(float(v) for v in cb.cor(PELE[c['id']]))
    q = cab.p['queixo']
    return dict(img=img, x0=x0 * hw, x1=x1 * hw, z0=ez + z0 * hw, z1=ez + z1 * hw, z_hair=ez + LINHA_CABELO[c['id']] * q * hw,
                skin=skin, chin=ez - q * hw, hw=1.15 * hw, y_max=cy - 0.42 * hw)


def olhos_material(c, cab):
    """textura própria dos olhos (fora do atlas): íris nítida e brilho pintado; o jogo põe a córnea úmida"""
    import numpy as np
    n, L = 384, cab.p['R'] * 1.02
    dx, dz = np.meshgrid(np.linspace(-L, L, n), np.linspace(-L, L, n))
    C = cb.brilho_do_olho(cab, dx, dz, cb.cor_do_olho(cab, dx, dz, '#2c170d', '#75431f'))
    # faixa de baixo (1/3 da altura): dentes à esquerda, língua à direita
    U, V = np.meshgrid(np.linspace(0, 1, int(n * 0.86)), np.linspace(0, 1, n // 2))
    faixa = np.broadcast_to(np.array([0.76, 0.36, 0.34]), (n // 2, n, 3)).copy()
    faixa[:, :U.shape[1]] = cb.pintar_dentes(cab, U, V)
    C = np.concatenate([faixa, C], axis=0)
    img = bpy.data.images.new(c['id'] + '_olho', n, n + n // 2, alpha=False)
    img.pixels.foreach_set(np.concatenate([C, np.ones(C.shape[:2] + (1,))], axis=2).astype(np.float32).ravel())
    img.update()
    img.pack()
    m = bpy.data.materials.new(c['id'] + '_olhos')
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = 0.2
    it = nt.nodes.new('ShaderNodeTexImage')
    it.image = img
    nt.links.new(it.outputs['Color'], b.inputs['Base Color'])
    return m, L


def troca_cabeca(c, body, marks, ez, cy_front):
    """tira a cabeça do MPFB e põe a esculpida (cabeca.py), costurada no pescoço. Devolve um dicionário com
    a cabeça, as medidas e as peças soltas (olhos, dentes, sobrancelhas, cílios, pálpebras móveis)."""
    import numpy as np
    cid = c['id']
    hw = HEAD_ART[cid]['hw']
    cab = cb.Cabeca(cid)
    q = cab.p['queixo']
    cy = cy_front + 0.99 * hw + 0.22 * hw  # um pouco para trás: a cabeça assenta sobre o pescoço
    chin_z = ez - q * hw
    # pescoço do corpo na altura do corte
    me = body.data
    velho = Surf(body)
    fr_y = lambda z: velho.bvh.ray_cast(Vector((0, -1, z)), Vector((0, 1, 0)))[0].y
    zg = max((chin_z - (0.1 + 0.02 * k) * hw for k in range(46)), key=fr_y)  # garganta: o ponto mais recuado sob o queixo antigo
    nearw, ws = nearest_vert(body), read_weights(body)
    # contorno do pescoço do corpo na garganta: o esculpido copia, um pouco mais grosso, e entra nos ombros
    y0 = fr_y(zg)
    y1 = velho.bvh.ray_cast(Vector((0, 1, zg)), Vector((0, -1, 0)))[0].y
    org = Vector((0, 0.5 * (y0 + y1), zg))
    az = np.linspace(0, np.pi, 25)  # 0 = frente, pi = nuca
    rr = [(velho.bvh.ray_cast(org, Vector((math.sin(a), -math.cos(a), 0)))[0] - org).length for a in az]
    nx = min(rr[12], cab.p['pesc'] * hw)  # de lado o raio pode cair no trapézio
    rr = np.minimum(rr, nx * (1 + 0.04 * np.sin(az)) + np.abs(np.cos(az)) * max(0.0, 0.5 * (y1 - y0) - nx))
    rr = np.convolve(np.pad(rr, 2, mode='reflect'), [0.1, 0.2, 0.4, 0.2, 0.1], 'valid')
    gola = c['shirt'] == 'long'  # a gola cobre a junção: pescoço por dentro dela
    cab.colo = dict(az=az, r=rr / hw * (0.82 if gola else 1.045), y=(org.y - cy) / hw, z=(zg - ez) / hw)
    V, Q = cab.esculpir(0.025, (zg - ez) / hw - 0.40)
    N = cb.normais(cab, V)
    x_, y_, z_ = V.T
    # some com o que ninguém vê: o fundo da órbita atrás do globo
    dentro_o = (np.maximum(cab.olho2d(x_, z_), 0) < 0.01) & (y_ > cab.ye - 0.25 * cab.p['R']) & (y_ < cab.ye + 0.05) & (np.abs(z_) < cab.p['R'])
    boca = (cab.p['ho'] > 0) & (cab.boca2d(x_, z_) < 0.012) & (y_ > -cab.frente(x_, z_) + 0.03) & (y_ < -0.2)
    W = V * hw + np.array([0, cy, ez])
    print('pescoço', cid, 'garganta', round(zg, 3), 'frente', round(y0, 3), 'nuca', round(y1, 3), 'cabeça', round(cy, 3), 'raio', round(nx, 3))
    m_pele = bpy.data.materials.new(cid + '_skin_rosto')
    m_pele.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.5
    m_pele.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = hexcol(PELE[cid])
    o = malha('cabeca_' + cid, W, Q, m_pele)
    m_boca = bpy.data.materials.new('boca_dentro')
    m_boca.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = hexcol('#4a1614')
    o.data.materials.append(m_boca)
    # normais exatas do campo: a malha pode ser reduzida sem o rosto ficar facetado sob a luz de cima
    att = o.data.attributes.new('cab_n', 'FLOAT_VECTOR', 'POINT')
    att.data.foreach_set('vector', N.astype(np.float32).ravel())
    mb = o.data.attributes.new('na_boca', 'INT', 'FACE')
    bm = bmesh.new()
    bm.from_mesh(o.data)
    lay = bm.faces.layers.int['na_boca']
    bm.verts.ensure_lookup_table()
    dead = []
    for f in bm.faces:
        ids = [v.index for v in f.verts]
        if all(dentro_o[i] for i in ids):
            dead.append(f)
        elif all(boca[i] for i in ids):
            f[lay] = 1
            f.material_index = 1
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    ilhas = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=ilhas, context='VERTS')
    bm.to_mesh(o.data)
    bm.free()
    n0 = len(o.data.vertices)
    # reduz: forte atrás (o cabelo cobre), leve nos olhos, nariz e boca
    vg = o.vertex_groups.new(name='reduz')
    for v in o.data.vertices:
        x, y, z = v.co.x / hw, (v.co.y - cy) / hw, (v.co.z - ez) / hw
        frente = sstep(-0.25, -0.6, y) * sstep(0.5, 0.25, z) * sstep(-q - 0.1, -q + 0.1, z)
        orelha = sstep(0.92, 1.0, abs(x)) * sstep(-0.75, -0.6, z) * sstep(0.4, 0.3, z)
        vg.add([v.index], 1 - 0.80 * max(frente, 0.6 * orelha), 'REPLACE')
    md = o.modifiers.new('reduz', 'DECIMATE')
    md.ratio = min(1.0, 7600 / max(1, len(o.data.polygons)))
    md.vertex_group, md.vertex_group_factor = 'reduz', 1.0
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.convert(target='MESH')
    o.vertex_groups.clear()
    me = o.data
    # normais exatas de novo (a redução move os vértices)
    P = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', P)
    P = P.reshape(-1, 3)
    U = (P - np.array([0, cy, ez])) / hw
    nn = cb.normais(cab, U.astype(float))
    geo = np.empty_like(P)
    me.vertices.foreach_get('normal', geo.ravel()) if False else None
    geo = np.array([v.normal[:] for v in me.vertices])
    k = np.clip((P[:, 2] - (zg - 0.4 * hw)) / (0.1 * hw), 0, 1)[:, None]  # no pescoço costurado vale a geometria
    ruim = ((nn * geo).sum(1) < 0.5)[:, None]
    nn = np.where(ruim, geo, geo * (1 - k) + nn * k)
    nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-6)
    me.attributes['cab_n'].data.foreach_set('vector', nn.astype(np.float32).ravel())
    ores = (np.abs(U[:, 0]) > 0.99) & (U[:, 2] < 0.35) & (U[:, 2] > -0.6) & (np.abs(U[:, 1] - 0.2) < 0.4)
    # pesos: pescoço igual ao do corpo; do queixo para cima, só cabeça
    pw = []
    for i, v in enumerate(me.vertices):
        x, y, z = U[i]
        w0 = ws[nearw(v.co)]
        t = max(sstep(-q - 0.02, -q + 0.35, z), sstep(-0.25, -0.5, y) * sstep(-q - 0.16, -q - 0.04, z))
        d = {n: a * (1 - t) for n, a in w0.items() if n in ('head', 'neck', 'chest')}
        d['head'] = d.get('head', 0) + t + 1e-6
        pw.append(d)
    for i, d in enumerate(pw):
        write_weights(o, i, d)
    # corpo sem a cabeça antiga; as marcas (orelhas, lábios, unhas) viram atributos e atravessam a junção
    for n, vals in marks.items():
        a = body.data.attributes.new('m_' + n, 'FLOAT', 'POINT')
        a.data.foreach_set('value', np.array([0.0 if n in ('ears', 'lips') else v for v in vals], np.float32))
        a = o.data.attributes.new('m_' + n, 'FLOAT', 'POINT')
        a.data.foreach_set('value', (ores.astype(np.float32) if n == 'ears' else np.zeros(len(me.vertices), np.float32)))
    dom = dominant_groups(body)
    bm = bmesh.new()
    bm.from_mesh(body.data)
    P = (np.array([v.co[:] for v in bm.verts]) - np.array([0, cy, ez])) / hw
    fdist = np.where(P[:, 2] * hw + ez > zg - 0.02, cab.campo(P[:, 0], P[:, 1], P[:, 2], False), 9.0)

    def some(v):  # some o que ficou dentro do pescoço novo e o que era cabeça; o trapézio, por fora, continua
        if v.co.z < zg + 0.008:
            return False
        d = dom[v.index] or ''
        if v.co.y < org.y and abs(v.co.x) < 0.75 * nx:
            return True
        return fdist[v.index] < 0.02 or d == 'head' or (d == 'neck' and v.co.y < org.y) or v.co.z > chin_z + 0.03
    # na frente sai também a face que só encosta: sobrava uma lasca do queixo antigo na garganta
    def papo(f):
        q_ = f.calc_center_median()
        return q_.z > zg - 0.006 and abs(q_.x) < 1.1 * nx and q_.y < y0 + 0.012
    fora = [f for f in bm.faces if all(some(v) for v in f.verts) or papo(f)]
    bmesh.ops.delete(bm, geom=fora, context='FACES')
    bm.to_mesh(body.data)
    bm.free()
    # base do pescoço: abre em curva até encostar no ombro, com a normal virando a do corpo (sem quina na junção)
    resto = BVHTree.FromPolygons([v.co[:] for v in body.data.vertices], [q_.vertices[:] for q_ in body.data.polygons])
    raio = 0.034
    for i, v in enumerate(me.vertices if not gola else []):
        if v.co.z > zg + 0.09 or v.co.z < zg - 0.05:
            continue
        pt, nb, _, dist_ = resto.find_nearest(v.co)
        if pt is None:
            continue
        d = math.copysign(dist_, (v.co - pt).dot(nb))
        if d > raio:
            continue
        k_ = min(1.0, 1 - d / raio)
        r_ = Vector((v.co.x, v.co.y - org.y, 0)).normalized()
        n_ = Vector(nn[i]).lerp(nb, sstep(0.0, 1.0, k_)).normalized()
        me.attributes['cab_n'].data[i].vector = n_
        v.co += r_ * (0.45 * raio * k_ ** 2)
    print('cabeça', cid, n0, '->', len(me.vertices), 'vértices,', len(me.polygons), 'faces | queixo', round(chin_z, 3), 'olhos', round(ez, 3))
    # peças soltas
    par = lambda V_: V_ * hw + np.array([0, cy, ez])
    globals()['SEM_AO'] = (zg - 0.045, zg + 0.04, 0.0 if gola else 1.7 * nx, org.y)  # junção do pescoço: sem risco de oclusão
    pecas = []
    b1 = cb.cor(c['brow']) * 1.25 + 0.02
    V_, F_, C_, T_ = cb.sobrancelhas(cab, b1, np.clip(b1 * 1.9 + 0.03, 0, 1))
    pecas.append(malha('sobrancelhas', par(V_), F_, vcol_material(cid + '_sobrancelha', 0.7), C_, T_))
    V_, F_, C_, T_ = cb.cilios(cab, b1 * 0.55, bool(cab.p.get('cilios')))
    pecas.append(malha('cilios', par(V_), F_, vcol_material(cid + '_cilios', 0.6), C_, T_))
    if BARBA.get(cid, {}).get('cavanhaque'):
        m1 = cb.cor(BARBA[cid]['cor'])
        V_, F_, C_, T_ = cb.fios_do_queixo(cab, m1, np.clip(m1 * 1.9 + 0.03, 0, 1))
        pecas.append(malha('cavanhaque', par(V_), F_, vcol_material(cid + '_cavanhaque', 0.7), C_, T_))
    if c.get('mustache'):
        m1 = cb.cor(c['mustache'])
        V_, F_, C_, T_ = cb.bigode(cab, m1, cb.cor('#a39c95'))
        pecas.append(malha('bigode', par(V_), F_, vcol_material(cid + '_bigode', 0.7), C_, T_))
    # olhos: material próprio, com UV frontal
    m_olho, L = olhos_material(c, cab)
    olhos = []
    for s in (1, -1):
        V_, F_, D_ = cb.globo(cab, s)
        e = malha(f'olho{s}', par(V_), cb.para_fora(V_, F_, [s * cab.p['olho'], cab.ye, 0]), m_olho)
        uvl = e.data.uv_layers.new(name='UVMap')
        for l in e.data.loops:
            q_ = 0.5 + D_[l.vertex_index] / (2 * L)
            uvl.uv[l.index].vector = (q_[0], (q_[1] + 0.5) / 1.5)
        olhos.append(e)
    d_ = cb.dentes(cab)
    if d_:
        e = malha('dentes', par(d_[0]), d_[1], m_olho)
        uvl = e.data.uv_layers.new(name='UVMap')
        for l in e.data.loops:
            a_, b_ = d_[2][l.vertex_index]
            uvl.uv[l.index].vector = (0.004 + 0.85 * a_, (0.01 + 0.97 * b_) / 3)
        olhos.append(e)
        if d_[3]:
            e = malha('lingua', par(d_[3][0]), d_[3][1], m_olho)
            uvl = e.data.uv_layers.new(name='UVMap')
            for l in e.data.loops:
                uvl.uv[l.index].vector = (0.94, 0.16)
            olhos.append(e)
    # pálpebras móveis (ossos palp0/palp1, só no visual)
    palp = []
    fund = cb.cor(PELE[cid]) * [0.93, 0.86, 0.82]
    for i, s in ((0, 1), (1, -1)):
        V_, F_ = cb.palpebra_movel(cab, s)
        palp.append((malha(f'palp{i}', par(V_), cb.para_fora(V_, F_, [s * cab.p['olho'], cab.ye, 0]), vcol_material(cid + '_palpebra', 0.5), np.repeat(fund[None], len(V_), 0)), f'palp{i}'))
    e = cab.p['olho'] * hw
    ossos = [(f'palp{i}', (s * e, cy + cab.ye * hw, ez), (s * e + 0.03, cy + cab.ye * hw, ez), 'head') for i, s in ((0, 1), (1, -1))]
    print('piscar', cid, round(cb.giro_piscar(cab), 3))
    return dict(obj=o, cab=cab, hw=hw, cy=cy, chin_z=chin_z, mz=ez - cab.p['boca'] * hw, el=Vector((e, 0, ez)), er=Vector((-e, 0, ez)),
                pecas=pecas, olhos=olhos, palp=palp, ossos=ossos)


def assenta_colar(o, nova):
    """empurra as contas do colar para fora do pescoço novo (elas foram postas no antigo)"""
    bvh, y = Surf(nova['obj']).bvh, SEM_AO[3]
    bm = bmesh.new()
    bm.from_mesh(o.data)
    falta = set(bm.verts)
    while falta:
        pilha, conta = [falta.pop()], []
        while pilha:
            v = pilha.pop()
            conta.append(v)
            for e in v.link_edges:
                w = e.other_vert(v)
                if w in falta:
                    falta.discard(w)
                    pilha.append(w)
        cen = sum((v.co for v in conta), Vector()) / len(conta)
        d = Vector((cen.x, cen.y - y, 0))
        hit = bvh.ray_cast(Vector((0, y, cen.z)), d.normalized(), 0.3)[0]
        if hit is None:
            continue
        falta_r = (hit - Vector((0, y, cen.z))).length + 0.006 - d.length
        if falta_r > 0:
            for v in conta:
                v.co += d.normalized() * falta_r
    bm.to_mesh(o.data)
    bm.free()


def normais_do_rosto(mesh):
    """aplica as normais guardadas em 'cab_n' (campo de distância) nos vértices da cabeça"""
    import numpy as np
    me = mesh.data
    a = me.attributes.get('cab_n')
    if a is None:
        return
    n = np.empty(len(me.vertices) * 3, np.float32)
    a.data.foreach_get('vector', n)
    n = n.reshape(-1, 3)
    li = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get('vertex_index', li)
    cn = np.array([q.vector[:] for q in me.corner_normals], np.float32)
    tem = np.linalg.norm(n, axis=1)[li] > 0.5
    cn[tem] = n[li][tem]
    me.normals_split_custom_set(cn.tolist())
    me.attributes.remove(me.attributes['cab_n'])


def measure_head(c, body, marks, H, mz, chin_z):
    vs = [v.co for v in body.data.vertices if marks['ears'][v.index] < 0.3]
    w = lambda z, back=False: max([abs(p.x) for p in vs if abs(p.z - z) < 0.012 and (back or p.y < H.c.y)] or [0])
    sp = ART_SPEC[c['id']]
    (rx, ry), (lx, ly) = sp['eyes']
    cy, hwa = (ry + ly) / 2, (sp['face'][1] - sp['face'][0]) / 2
    hw = w(H.ez)
    r = lambda v: round(v / hw, 2)
    dm = dominant_groups(body)
    for nome, z in (('bíceps', SHOULDER_Z - 0.17), ('antebraço', ELBOW_Z - 0.09), ('punho', WRIST_Z + 0.04)):
        q = [v.co for v in body.data.vertices if dm[v.index] in ('arm0', 'elbow0') and abs(v.co.z - z) < 0.012]
        print('medida braço', c['id'], nome, round(100 * (max(p.x for p in q) - min(p.x for p in q)), 1), 'cm')
    print('medida', c['id'], 'hw', round(hw, 3), 'olhos', r(H.u), 'arte', round((lx - rx) / 2 / hwa, 2), '| boca', r(H.ez - mz), 'arte', round((sp['mouth'][1] - cy) / hwa, 2),
          '| queixo', r(H.ez - chin_z), 'arte', round((sp['chin'] - cy) / hwa, 2), '| topo', r(H.h), 'cabelo arte', round((cy - sp['hair']) / hwa, 2),
          '| larg boca', r(w(mz)), 'meio', r(w((mz + chin_z) / 2)), 'queixo', r(w(chin_z)), '| pescoço', r(w(chin_z - 0.05, True)), 'NECK', round(NECK_Z, 3), 'queixo z', round(chin_z, 3), 'topo z', round(H.top, 3), 'olho z', round(H.ez, 3))


def project_art_face(m, art):
    """Base Color = mistura(pele, rosto da arte) — só de frente, do queixo até a linha do cabelo"""
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Object'], sep.inputs['Vector'])

    def lin(sock, lo, hi):
        mr = _n(nt, 'ShaderNodeMapRange')
        mr.clamp = False
        mr.inputs['From Min'].default_value, mr.inputs['From Max'].default_value = lo, hi
        nt.links.new(sock, mr.inputs['Value'])
        return mr.outputs['Result']
    comb = nt.nodes.new('ShaderNodeCombineXYZ')
    nt.links.new(lin(sep.outputs['X'], art['x0'], art['x1']), comb.inputs['X'])
    nt.links.new(lin(sep.outputs['Z'], art['z0'], art['z1']), comb.inputs['Y'])
    it = nt.nodes.new('ShaderNodeTexImage')
    it.image = art['img']
    it.extension = 'CLIP'
    it.interpolation = 'Cubic'
    nt.links.new(comb.outputs['Vector'], it.inputs['Vector'])
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    dot = _n(nt, 'ShaderNodeVectorMath')
    dot.operation = 'DOT_PRODUCT'
    nt.links.new(geo.outputs['Normal'], dot.inputs[0])
    dot.inputs[1].default_value = (0, -1, 0)
    facing = _remap(nt, dot.outputs['Value'], 0.0, 1.0, 0.12, 0.62)
    below = _remap(nt, sep.outputs['Z'], 0.0, 1.0, art['chin'] - 0.035, art['chin'] + 0.01)  # some no pescoço
    above = _remap(nt, sep.outputs['Z'], 1.0, 0.0, art['z_hair'] + 0.03, art['z_hair'] + 0.06)  # daí para cima o cabelo é 3D
    axn = _n(nt, 'ShaderNodeMath')
    axn.operation = 'ABSOLUTE'
    nt.links.new(sep.outputs['X'], axn.inputs[0])
    inside = _remap(nt, axn.outputs[0], 1.0, 0.0, art['hw'] * 0.84, art['hw'] * 0.99)  # sem o cabelo/fundo ao lado do rosto
    f = _mul(nt, _mul(nt, _mul(nt, _mul(nt, facing, below), above), inside), it.outputs['Alpha'])
    if 'y_max' in art:  # não pinta o pescoço, que fica atrás do queixo
        f = _mul(nt, f, _remap(nt, sep.outputs['Y'], 1.0, 0.0, art['y_max'] - 0.02, art['y_max']))
    sock = bsdf.inputs['Base Color']
    mx = nt.nodes.new('ShaderNodeMix')
    mx.data_type = 'RGBA'
    nt.links.new(f, mx.inputs[0])
    if sock.links:
        nt.links.new(sock.links[0].from_socket, mx.inputs[6])
    else:
        mx.inputs[6].default_value = sock.default_value[:]
    nt.links.new(it.outputs['Color'], mx.inputs[7])
    nt.links.new(mx.outputs[2], sock)


def paint_skin(c, body, marks, H, mz, chin_z, tone, hair):
    """camada pintada sobre a pele ('tinta': cor + alfa por vértice): lábios, rubor, unhas e barba curta"""
    me = body.data
    me.update()
    at = me.color_attributes.new(name='tinta', type='FLOAT_COLOR', domain='POINT')
    skin = (*[x ** 2.2 for x in tone], 1.0)
    blush = (min(1.0, skin[0] * 1.12), skin[1] * 0.6, skin[2] * 0.55, 1.0)
    nail = mixc(skin, (1, 0.85, 0.8, 1), 0.45)
    u = H.u
    K = STYLE[c['id']]['head']
    # lado do rosto (a pintura da arte é só de frente): costeleta, sombra de barba, contorno e raiz do cabelo
    hairc = hexcol(c['hair_color'] if c['id'] != 'bruninho' else c['hair_color2'])
    if c['id'] == 'zeca':
        hairc = mixc(hairc, hexcol(c['hair_color2']), 0.4)
    contour = (skin[0] * 0.66, skin[1] * 0.5, skin[2] * 0.46, 1.0)
    shadow = mixc(skin, hexcol('#4a4440'), 0.6)
    stubble = {'zeca': 0.34, 'pedrao': 0.3, 'caua': 0.18}.get(c['id'], 0.0)
    burn = {'taina': 0.0, 'bruninho': 0.35}.get(c['id'], 0.5)
    kdh = kdtree.KDTree(len(hair.data.vertices))
    for hv in hair.data.vertices:
        kdh.insert(hv.co, hv.index)
    kdh.balance()
    bell = lambda x, w: math.exp(-(x / w) ** 2)
    S = Surf(body)

    def box(x, lo, hi, soft):
        return sstep(lo - soft, lo + soft, x) * sstep(hi + soft, hi - soft, x)
    cores = []
    for v in me.vertices:
        p, n = v.co, v.normal
        rgb, a = [0.0, 0.0, 0.0], 0.0

        def over(col, al):
            nonlocal a
            if al <= 0.001:
                return
            na = al + a * (1 - al)
            for k in range(3):
                rgb[k] = (col[k] * al + rgb[k] * a * (1 - al)) / na
            a = na
        if p.z > NECK_Z - 0.1:
            over(blush, 0.22 * marks['ears'][v.index])  # o resto do rosto já vem pintado (cabeca.pintar)
            az = H.az(p)
            ear = marks['ears'][v.index]
            side = sstep(0.45, 0.8, az) * (1 - ear)
            over(contour, 0.16 * side * bell(az - 0.95, 0.32) * bell(p.z - (mz + 0.55 * u), 0.5 * u))  # abaixo da maçã do rosto
            over(contour, 0.22 * sstep(-0.25, -0.75, n.z) * sstep(chin_z + 0.9 * u, chin_z, p.z))  # sob o maxilar
            if stubble and az < H.ear_a0 + 0.1:
                m = sstep(mz + 0.55 * u, mz - 0.25 * u, p.z - 0.55 * u * sstep(0.7, H.ear_a0, az)) * sstep(chin_z - 0.5 * u, chin_z, p.z)
                over(shadow, stubble * m * side)
            if burn:
                m = box(az, H.ear_a0 - 0.22, H.ear_a0 - 0.02, 0.11) * box(p.z, 0.6 * H.ear_top + 0.4 * H.ear_bot, H.ear_top + 0.06, 0.022 * K)
                over(hairc, burn * m * (1 - ear))
            d = kdh.find(p)[2]
            over(hairc, 0.5 * sstep(0.03 * K, 0.004, d) * (1 - ear) * sstep(0.5, 0.75, az))  # raiz: a borda não acaba de repente
        else:
            over(nail, 0.6 * max(marks['fingernails'][v.index], marks['toenails'][v.index]))
            for i, s in ((0, 1), (1, -1)):
                over(blush, 0.16 * max(0.0, 1 - (p - Vector((s * LEG_X, -0.09, KNEE_Z))).length / 0.12))
        cores += (rgb[0], rgb[1], rgb[2], a)
    at.data.foreach_set('color', cores)


def stylized_skin_material(c, body, art):
    """pele de animação: tom da arte com só um resto do detalhe da textura do MakeHuman, mais a camada pintada"""
    import numpy as np
    face = art
    art = np.array(face['skin'], dtype=np.float32)
    src = None
    for m in body.data.materials:
        for n in m.node_tree.nodes:
            if n.bl_idname == 'ShaderNodeTexImage' and n.image and src is None:
                src = n.image
    m = bpy.data.materials.new(c['id'] + '_skin')
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = 0.5
    base = None
    if src is not None:
        w, h = src.size
        px = np.empty(w * h * 4, dtype=np.float32)
        src.pixels.foreach_get(px)
        px = px.reshape(-1, 4)
        mean = px[px[:, 3] > 0.5][::53, :3].mean(axis=0)
        ratio = np.clip(px[:, :3] / np.maximum(mean, 1e-3), 0.3, 1.6)
        px[:, :3] = np.clip(art[None, :] * (1 + 0.14 * (ratio - 1)), 0, 1)
        px[:, 3] = 1.0
        img = bpy.data.images.new(c['id'] + '_pele_base', w, h, alpha=False)
        img.pixels.foreach_set(px.ravel())
        img.update()
        if max(w, h) > 2048:
            img.scale(2048, 2048)
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = img
        base = tex.outputs['Color']
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'tinta'
    mx = nt.nodes.new('ShaderNodeMix')
    mx.data_type = 'RGBA'
    nt.links.new(vc.outputs['Alpha'], mx.inputs[0])
    if base is not None:
        nt.links.new(base, mx.inputs[6])
    else:
        mx.inputs[6].default_value = (*[x ** 2.2 for x in face['skin']], 1.0)
    nt.links.new(vc.outputs['Color'], mx.inputs[7])
    nt.links.new(mx.outputs[2], bsdf.inputs['Base Color'])
    project_art_face(m, face)
    body.data.materials.clear()
    body.data.materials.append(m)
    for p in body.data.polygons:
        p.material_index = 0
    return m


SHORTS_ART = {'caua': (700, 1225, 1040, 1455)}  # retângulo da estampa da bermuda na arte (x0, y0, x1, y1)


def shorts_art_print(c, shorts, material):
    """estampa da bermuda tirada da arte: projeção em caixa (frente/costas e laterais) na bermuda 3D"""
    import numpy as np
    x0, y0, x1, y1 = SHORTS_ART[c['id']]
    src = bpy.data.images.load(os.path.join(REF_DIR, c['id'] + '.jpg'))
    W, Hh = src.size
    px = np.empty(W * Hh * 4, dtype=np.float32)
    src.pixels.foreach_get(px)
    bpy.data.images.remove(src)
    crop = px.reshape(Hh, W, 4)[Hh - y1:Hh - y0, x0:x1]
    img = bpy.data.images.new(c['id'] + '_estampa', x1 - x0, y1 - y0, alpha=False)
    img.pixels.foreach_set(np.ascontiguousarray(crop).ravel())
    img.pack()
    xs = [v.co.x for v in shorts.data.vertices]
    zs = [v.co.z for v in shorts.data.vertices]
    sx, sz = 1 / (max(xs) - min(xs)), 1 / (max(zs) - min(zs))
    nt = material.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (sx, sx, sz)
    mp.inputs['Location'].default_value = (0.5, 0.5, -min(zs) * sz)
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    it = nt.nodes.new('ShaderNodeTexImage')
    it.image = img
    it.projection = 'BOX'
    it.projection_blend = 0.25
    it.extension = 'MIRROR'
    nt.links.new(mp.outputs['Vector'], it.inputs['Vector'])
    nt.links.new(it.outputs['Color'], bsdf.inputs['Base Color'])


def border_trim(obj, pred, radius, color, name, smooth=3):
    """debrum em relevo: um cordão ao longo das bordas da roupa que passam em pred(centro do laço)"""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    edges = [e for e in bm.edges if e.is_boundary]
    nxt = {}
    for e in edges:
        a, b = e.verts
        nxt.setdefault(a.index, []).append(b.index)
        nxt.setdefault(b.index, []).append(a.index)
    co = {v.index: v.co.copy() for v in bm.verts if v.index in nxt}
    bm.free()
    seen = set()
    B = Builder()
    made = False
    for start in list(nxt):
        if start in seen:
            continue
        loop, prev, cur = [start], None, start
        seen.add(start)
        while True:
            cand = [x for x in nxt[cur] if x != prev and x not in seen]
            if not cand:
                break
            prev, cur = cur, cand[0]
            seen.add(cur)
            loop.append(cur)
        if len(loop) < 8:
            continue
        pts = [co[i] for i in loop]
        cen = sum(pts, Vector()) / len(pts)
        if not pred(cen, pts):
            continue
        for _ in range(smooth):
            pts = [0.25 * pts[i - 1] + 0.5 * pts[i] + 0.25 * pts[(i + 1) % len(pts)] for i in range(len(pts))]
        B.tube(pts, radius, seg=6, closed=True, col=hexcol(color))
        made = True
    if not made:
        B.bm.free()
        return None
    return B.obj(name, vcol_material(obj.data.materials[0].name, 0.78))


def make_human(c):
    cfg = REAL[c['id']]
    info = HumanService._create_default_human_info_dict()
    info['phenotype'].update(cfg['pheno'])
    info['phenotype']['race'] = cfg['race']
    skin, fac = pick_skin(c, cfg)
    tg = dict(cfg.get('targets', {}))
    tg['l-eye-scale-incr'] = tg['r-eye-scale-incr'] = STYLE[c['id']].get('eyet', 1.0)
    info['targets'] = [{'target': k, 'value': v} for k, v in tg.items()]
    # cabelo e sobrancelhas são esculpidos aqui (build_hair / cabeca.py), não os cartões do MPFB
    info.update(eyes='high-poly.mhclo', eyebrows='', eyelashes='', hair='', teeth='',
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


def shell_torso(src, keep, thick, name, material, hem_z, torso_groups, top_z=None, collar=None, fino=None):
    """casca de camisa com barra reta (corte num plano) e o atributo 'tronco' (1 = vértice do
    tronco/quadril, 0 = manga), usado pelo caimento para não mexer nos braços"""
    dom = dominant_groups(src)
    bm = bmesh.new()
    bm.from_mesh(src.data)
    if fino is not None:  # malha mais fina onde passam decote e cavas: o recorte sai liso
        near = nearest_vert(src)
        es = {e for f in bm.faces if fino(f.calc_center_median()) for e in f.edges}
        bmesh.ops.subdivide_edges(bm, edges=list(es), cuts=2, use_grid_fill=True)
        bm.verts.index_update()
        dom = [dom[near(v.co)] for v in bm.verts]
    lay = bm.verts.layers.float.new('tronco')
    for v in bm.verts:
        v[lay] = 1.0 if dom[v.index] in torso_groups else 0.0
    bm.normal_update()
    dead = [f for f in bm.faces if not all(keep(v.co, dom[v.index]) for v in f.verts)]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=14)  # furinhos do recorte
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * thick
    # barra reta: corta no plano z = hem_z e descarta o que sobrou embaixo
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, hem_z), plane_no=(0, 0, 1))
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z < hem_z], context='FACES')
    if top_z is not None:  # cós reto
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, top_z), plane_no=(0, 0, 1))
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z > top_z], context='FACES')
    if collar is not None:  # gola careca: plano inclinado (mais alto na nuca) em volta do pescoço
        co, no = Vector(collar[0]), Vector(collar[1]).normalized()
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.calc_center_median() - co).dot(no) > 0], context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    for _ in range(8):  # cavas e gola sem serrilhado (barra e cós retos ficam como estão)
        border = [v for v in bm.verts if v.is_boundary and v.co.z > hem_z + 0.03 and (top_z is None or v.co.z < top_z - 0.03)]
        bmesh.ops.smooth_vert(bm, verts=border, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    if fino is not None:  # fecha furos soltos (as bordas de verdade são decote, cavas e barra: laços longos)
        resto, n_f = {e for e in bm.edges if e.is_boundary}, 0
        while resto:
            laco, pilha = set(), [resto.pop()]
            while pilha:
                e = pilha.pop()
                laco.add(e)
                for v in e.verts:
                    for x in v.link_edges:
                        if x in resto:
                            resto.discard(x)
                            pilha.append(x)
            per = sum(e.calc_length() for e in laco)
            cen_ = sum((e.verts[0].co for e in laco), Vector()) / len(laco)
            if per < 0.3 or (per < 0.6 and abs(cen_.x) > 0.15 and cen_.z < SHOULDER_Z - 0.115):  # inclui o furo embaixo da cava
                r = bmesh.ops.holes_fill(bm, edges=list(laco), sides=0)
                bmesh.ops.triangulate(bm, faces=r['faces'])
                n_f += 1
        print('furos fechados', name, n_f)
    if fino is not None:  # alisa só ao longo da borda (média com os dois vizinhos dela)
        border = [v for v in bm.verts if v.is_boundary and v.co.z > hem_z + 0.03]
        nb = {v: [e.other_vert(v) for e in v.link_edges if e.is_boundary] for v in border}
        for _ in range(45):
            new = {v: 0.5 * v.co + 0.25 * (n[0].co + n[1].co) for v, n in nb.items() if len(n) == 2}
            for v, p in new.items():
                v.co = p
        ring_ = {w for v in border for e in v.link_edges for w in [e.other_vert(v)] if not w.is_boundary}
        for _ in range(4):
            bmesh.ops.smooth_vert(bm, verts=list(ring_), factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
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


def round_hem(shirt, z1, soft=0.12):
    """barra da camisa redonda: o contorno de cada altura vira uma curva suave em volta do corpo (a casca
    copiava a dobra da virilha e fazia bicos na barra)"""
    vs = [v for v in shirt.data.vertices if v.co.z < z1 + soft]
    cy = (min(v.co.y for v in vs) + max(v.co.y for v in vs)) / 2
    na, dz = 60, 0.025
    pol = lambda v: ((math.atan2(v.co.y - cy, v.co.x) / (2 * math.pi)) % 1.0 * na, math.hypot(v.co.x, v.co.y - cy))
    tab = {}
    for v in vs:
        a, r = pol(v)
        k = (int(v.co.z / dz), int(a) % na)
        tab[k] = max(tab.get(k, 0.0), r)
    rows = {}
    for q in {k[0] for k in tab}:
        row = [tab.get((q, a)) for a in range(na)]
        if sum(x is not None for x in row) < na * 0.2:
            continue
        cheio = [a for a in range(na) if row[a] is not None]
        vaos = [(b - a) % na or na for a, b in zip(cheio, cheio[1:] + cheio[:1])]
        if max(vaos) > na / 6:
            continue
        for a, n in zip(cheio, vaos):  # completa os vãos em volta
            for m in range(1, n):
                row[(a + m) % na] = row[a] + (row[(a + n) % na] - row[a]) * m / n
        for _ in range(8):
            row = [0.25 * row[a - 1] + 0.5 * row[a] + 0.25 * row[(a + 1) % na] for a in range(na)]
        rows[q] = row
    tem = sorted(rows)
    if not tem:
        return
    for q in range(int(min(v.co.z for v in vs) / dz) - 2, tem[-1] + 3):  # alturas sem vértices: entre as vizinhas que têm
        if q not in rows:
            lo, hi = max([k for k in tem if k < q], default=tem[0]), min([k for k in tem if k > q], default=tem[-1])
            t = (q - lo) / (hi - lo) if hi > lo else 0.0
            rows[q] = [x * (1 - t) + y * t for x, y in zip(rows[lo], rows[hi])]
    # desfaz a prega (vértices dobrados uns sobre os outros) antes de devolver o contorno
    bm = bmesh.new()
    bm.from_mesh(shirt.data)
    zona = [v for v in bm.verts if v.co.z < z1 + 0.5 * soft]
    borda = [v for v in zona if v.is_boundary and v.co.z < min(w.co.z for w in zona) + 0.01]
    miolo = [v for v in zona if not v.is_boundary]
    viz = {v: [e.other_vert(v) for e in v.link_edges if e.is_boundary] for v in borda}
    for _ in range(40):
        bmesh.ops.smooth_vert(bm, verts=miolo, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        novo = {v: 0.4 * v.co + 0.3 * (n[0].co + n[1].co) for v, n in viz.items() if len(n) == 2}
        for v, p in novo.items():
            v.co.x, v.co.y = p.x, p.y
    bm.to_mesh(shirt.data)
    bm.free()
    vs = [v for v in shirt.data.vertices if v.co.z < z1 + soft]
    for v in vs:
        a, r = pol(v)
        zf = v.co.z / dz - 0.5
        q0 = int(math.floor(zf))
        A, B = rows.get(q0) or rows.get(q0 + 1), rows.get(q0 + 1) or rows.get(q0)
        if A is None or r < 1e-4:
            continue
        a -= 0.5
        a0, fa, fz = int(math.floor(a)), a - math.floor(a), zf - q0
        at = lambda R: R[a0 % na] * (1 - fa) + R[(a0 + 1) % na] * fa
        t = at(A) * (1 - fz) + at(B) * fz + 0.003
        k = 1 + (t / r - 1) * sstep(z1 + soft, z1, v.co.z)
        v.co.x *= k
        v.co.y = cy + (v.co.y - cy) * k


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


def flat_front(body, x1, z0, z1, sigma, weight, d=0.006, lados=False):
    """tira o relevo miúdo da frente do corpo: a superfície vira um mapa de profundidade desfocado por
    distância real (alisar por vizinhos não desfaz os nós densos da malha), misturado por weight(x, z)"""
    import numpy as np
    S = Surf(body)
    m = 3 * sigma
    xs, zs = np.arange(-x1 - m, x1 + m, d), np.arange(z0 - m, z1 + m, d)
    Y = np.full((len(zs), len(xs)), np.nan)
    for i, z in enumerate(zs):
        for k, x in enumerate(xs):
            h = S.bvh.ray_cast(Vector((x, -1.0, z)), Vector((0, 1, 0)), 1.1)[0]
            if h is not None:
                Y[i, k] = h.y
    ok = ~np.isnan(Y)
    A, W = np.where(ok, Y, 0.0), ok.astype(float)
    r = int(3 * sigma / d)
    ker = np.exp(-0.5 * (np.arange(-r, r + 1) * d / sigma) ** 2)
    for ax in (0, 1):
        A = np.apply_along_axis(lambda q: np.convolve(q, ker, 'same'), ax, A)
        W = np.apply_along_axis(lambda q: np.convolve(q, ker, 'same'), ax, W)
    F = A / np.maximum(W, 1e-6)
    new = {}
    nrm = [v.normal.copy() for v in body.data.vertices]
    for v in body.data.vertices:
        x, y, z = v.co
        w = weight(x, z) if z0 - m < z < z1 + m and abs(x) < x1 + m else 0.0
        if w <= 0:
            continue
        i, k = (z - zs[0]) / d, (x - xs[0]) / d
        i0, k0 = int(i), int(k)
        if not (0 <= i0 < len(zs) - 1 and 0 <= k0 < len(xs) - 1) or not ok[i0, k0] or y > Y[i0, k0] + 0.03:
            continue  # só a superfície da frente
        fi, fk = i - i0, k - k0
        t = (F[i0, k0] * (1 - fi) + F[i0 + 1, k0] * fi) * (1 - fk) + (F[i0, k0 + 1] * (1 - fi) + F[i0 + 1, k0 + 1] * fi) * fk
        if lados:  # no rosto, vai sumindo onde a superfície vira para o lado (mandíbula)
            w *= sstep(0.2, 0.6, -nrm[v.index].y) * sstep(0.03, 0.01, abs(y - Y[i0, k0]))
        new[v.index] = y + (t - y) * w
    for q, y in new.items():
        body.data.vertices[q].co.y = y
    body.data.update()


def _box(x, lo, hi, s_):
    return sstep(lo - s_, lo + s_, x) * sstep(hi + s_, hi - s_, x)


def flat_chest(body, xmax, z0, z1):
    flat_front(body, xmax, z0, z1, 0.035, lambda x, z: _box(x, -xmax, xmax, 0.03) * _box(z, z0, z1, 0.03))


def regata(c, body, bottom, zs, material):
    """regata modelada à parte (não recortada da malha do corpo): grade regular em volta do tronco, com caimento sobre a
    barriga, decote e cavas cortados em curvas exatas, viés largo, bainha e costuras. Devolve [camisa, viés, costuras]"""
    import numpy as np
    dom = dominant_groups(body)
    vs = body.data.vertices
    faces = [q.vertices[:] for q in body.data.polygons
             if not any((dom[i] or '').startswith(('arm', 'elbow')) and vs[i].co.z < SHOULDER_Z - 0.10 for i in q.vertices)
             and not any((dom[i] or '') == 'head' or vs[i].co.z > zs + 0.045 for i in q.vertices)]  # sem cabeça: a alça subia pelo pescoço
    bvh = BVHTree.FromPolygons([v.co[:] for v in vs], faces)
    zA = CHEST_Z + 0.05
    tr = [v.co for v in vs if dom[v.index] in ('chest', 'spine') and abs(v.co.z - zA) < 0.03]
    cy = (min(q.y for q in tr) + max(q.y for q in tr)) / 2
    na, dz = 120, 0.0125
    nb = int(round((zA - bottom) / dz))
    lats = np.radians(np.linspace(90, 14, 36))[1:]
    linhas = [(bottom + (zA - bottom) * i / nb, math.pi / 2) for i in range(nb + 1)] + [(zA, l) for l in lats]
    ang = [2 * math.pi * k / na for k in range(na)]  # 0 = esquerda dele, 3pi/2 = frente
    dire = lambda k, lat: Vector((math.cos(ang[k]) * math.sin(lat), math.sin(ang[k]) * math.sin(lat), math.cos(lat)))
    R = np.full((len(linhas), na), np.nan)
    for i, (z, lat) in enumerate(linhas):
        o = Vector((0, cy, z))
        for k in range(na):
            d = dire(k, lat)
            h = bvh.ray_cast(o + d * 0.75, -d, 0.75)[0]
            if h is not None:
                R[i, k] = (h - o).length
    for i in range(len(R)):  # vãos (onde ficava o braço): entre os vizinhos da mesma linha
        ok = np.nonzero(~np.isnan(R[i]))[0]
        R[i] = np.interp(np.arange(na), np.concatenate([ok - na, ok, ok + na]), np.tile(R[i][ok], 3)) if len(ok) else R[i - 1]

    def suave(M, n):
        for _ in range(n):
            M = 0.25 * np.roll(M, 1, 1) + 0.5 * M + 0.25 * np.roll(M, -1, 1)
            E = np.vstack([M[:1], M, M[-1:]])
            M = 0.25 * E[:-2] + 0.5 * E[1:-1] + 0.25 * E[2:]
        return M
    pele = R.copy()
    M = suave(R, 9)
    # caimento: do ponto mais saliente do peito/barriga para baixo o pano não volta a colar na pele
    for i in range(nb - 1, -1, -1):
        M[i] = np.maximum(M[i], M[i + 1] - 0.0022)
    M = suave(M, 5)
    M = np.maximum(M, pele + 0.004) + 0.012
    # por fora da bermuda (mesmas medidas com que ela é feita): contorno liso de barril, sem marcar o corpo
    def meia(z0, grupos):
        q = [v.co for v in vs if abs(v.co.z - z0) < 0.02 and dom[v.index] in grupos]
        return max(abs(t.x) for t in q), max(abs(t.y - sum(u.y for u in q) / len(q)) for t in q), sum(u.y for u in q) / len(q)
    T_ = ('hips', 'spine', 'chest', 'neck')
    folga = STYLE[c['id']].get('folga', 0.0)
    (wx, wy, wc), (hx, hy, hc) = meia(HIPS_Z + 0.08, T_), meia(HIPS_Z - 0.06, T_ + ('leg0', 'leg1', 'knee0', 'knee1'))
    for i in range(nb + 1):
        z = linhas[i][0]
        if z > HIPS_Z + 0.17:
            break
        t = sstep(HIPS_Z + 0.10, HIPS_Z - 0.06, z)
        ax, ay = (wx * 1.06 + 0.02) * (1 - t) + (hx * 1.04 + 0.022) * t + folga, (wy * 1.08 + 0.022) * (1 - t) + (hy * 1.08 + 0.026) * t + folga
        c0 = wc * (1 - t) + hc * t - cy
        for k in range(na):
            co, se = math.cos(ang[k]), math.sin(ang[k])
            M[i, k] = max(M[i, k], (abs(co / ax) ** 2.3 + abs(se / ay) ** 2.3) ** (-1 / 2.3) + c0 * se)
    for i in range(1, nb + 1):  # sobe afinando devagar: sem degrau na cintura
        M[i] = np.maximum(M[i], M[i - 1] - 0.0028)
    L_ = suave(M[:nb + 1], 10)
    pt = np.array([sstep(zA - 0.02, zA - 0.20, z) for z, _ in linhas[:nb + 1]])[:, None]
    M[:nb + 1] = M[:nb + 1] * (1 - pt) + (L_ + 0.003) * pt
    M = suave(M, 2)
    Z = np.array([z for z, _ in linhas])
    A = np.array(ang)
    lado = np.abs(np.cos(A))
    for i in range(nb + 1):
        t = sstep(zA - 0.05, bottom, Z[i])
        # pregas suaves: verticais perto da barra e diagonais na cintura, dos lados
        M[i] += t * (0.0045 * np.sin(5 * A + 0.8 + 4 * Z[i]) + 0.0025 * np.sin(11 * A - 1.3 + 7 * Z[i]))
        M[i] += 0.003 * lado ** 2 * math.exp(-((Z[i] - bottom - 0.16) / 0.09) ** 2) * np.sin(70 * Z[i] + 3.0 * np.sin(A))
        M[i] += 0.004 * math.exp(-((Z[i] - bottom) / 0.02) ** 2)  # peso da bainha
    # corte: decote em U e cavas ovais (medidos na arte); g > 0 = fora do pano
    xc, rx, zt, zb = 0.372, 0.172, zs + 0.075, CHEST_Z + 0.085
    dec, prof, costa = 0.150, 0.150, 0.060

    def g(q):
        ax = abs(q.x)
        cava = 1 - math.sqrt(((xc - min(ax, xc)) / rx) ** 2.0 + ((q.z - (zt + zb) / 2) / ((zt - zb) / 2)) ** 2)
        fundo = zs - (prof if q.y < cy else costa)
        # U: elipse funda na frente, rasa atrás, aberta para cima
        dec_ = 1 - math.sqrt((ax / dec) ** 2.4 + (max(0.0, zs + 0.05 - q.z) / (zs + 0.05 - fundo)) ** 2.4)
        return max(cava * rx, dec_ * dec) if q.z > zb - 0.02 else -1.0
    P = [[Vector((0, cy, z)) + dire(k, lat) * float(M[i, k]) for k in range(na)] for i, (z, lat) in enumerate(linhas)]
    G = np.array([[g(q) for q in lin] for lin in P])
    # vértices de fora vizinhos do pano vêm para cima da curva: borda lisa, sem dentes
    novo = {}
    for i in range(len(P)):
        for k in range(na):
            if G[i, k] <= 0:
                continue
            best = None
            for di, dk in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                a, b = i + di, (k + dk) % na
                if 0 <= a < len(P) and G[a, b] <= 0:
                    lo, hi = P[a][b], P[i][k]
                    for _ in range(12):
                        m = (lo + hi) / 2
                        lo, hi = (m, hi) if g(m) <= 0 else (lo, m)
                    d = (lo - P[i][k]).length
                    if best is None or d < best[0]:
                        best = (d, lo)
            if best:
                novo[i, k] = best[1]
    bm = bmesh.new()
    lay = bm.verts.layers.float.new('tronco')
    V = {}
    for i in range(len(P)):
        for k in range(na):
            if G[i, k] <= 0 or (i, k) in novo:
                v = bm.verts.new(novo.get((i, k), P[i][k]))
                v[lay] = 1.0
                V[i, k] = v
    for i in range(len(P) - 1):
        for k in range(na):
            q = [(i, k), (i, (k + 1) % na), (i + 1, (k + 1) % na), (i + 1, k)]
            if all(x in V for x in q) and any(G[x] <= 0 for x in q):
                bm.faces.new([V[x] for x in q])
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    barra = {v for v in bm.verts if v.is_boundary and v.co.z < bottom + 0.004}
    borda = [v for v in bm.verts if v.is_boundary and v not in barra]
    for _ in range(12):
        nv = {}
        for v in borda:
            n = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
            if len(n) == 2:
                nv[v] = 0.5 * v.co + 0.25 * (n[0].co + n[1].co)
        for v, q in nv.items():
            v.co = q
    perto = {w for v in borda for e in v.link_edges for w in [e.other_vert(v)] if not w.is_boundary}
    for _ in range(3):
        bmesh.ops.smooth_vert(bm, verts=list(perto), factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.normal_update()
    # viés: fita larga e chata, assentada no pano (normal da borda)
    B, Bc = Builder(), Builder()
    cor_v, cor_c = hexcol(c['trim']), mixc(hexcol(c['shirt_color']), (0, 0, 0, 1), 0.35)
    resta, laços = set(borda), []
    while resta:
        v = resta.pop()
        laco = [v]
        while True:
            n = [e.other_vert(laco[-1]) for e in laco[-1].link_edges if e.is_boundary]
            n = [w for w in n if w in resta]
            if not n:
                break
            resta.discard(n[0])
            laco.append(n[0])
        laços.append(laco)
    for laco in laços:
        if len(laco) < 12:
            continue
        nn = [v.normal.copy() for v in laco]
        for _ in range(6):
            nn = [(nn[i - 1] + nn[i] * 2 + nn[(i + 1) % len(nn)]).normalized() for i in range(len(nn))]
        dentro = []
        for v in laco:  # direção da borda para dentro do pano
            w = [e.other_vert(v).co for e in v.link_edges if not e.is_boundary]
            dentro.append(((sum(w, Vector()) / len(w)) - v.co).normalized() if w else Vector())
        for _ in range(6):
            dentro = [(dentro[i - 1] + dentro[i] * 2 + dentro[(i + 1) % len(dentro)]) / 4 for i in range(len(dentro))]
        pts = [v.co + d * 0.007 + n * 0.0015 for v, d, n in zip(laco, dentro, nn)]
        B.tube(pts, 0.0125, 0.0058, normals=nn, seg=10, closed=True, col=cor_v)
    # bainha: rolinho da própria cor na barra e pesponto logo acima; costuras laterais
    base = [P[0][k] for k in range(na)]
    fora = [Vector((q.x, q.y - cy, 0)).normalized() for q in base]
    Bb = Builder()
    Bb.tube(base, 0.0048, seg=8, closed=True, col=hexcol(c['shirt_color']))
    linha = lambda z, k: P[0][k] + (P[2][k] - P[0][k]) * ((z - bottom) / (P[2][k].z - P[0][k].z)) + fora[k] * 0.0009
    Bc.tube([linha(bottom + 0.021, k) for k in range(na)], 0.0013, seg=5, closed=True, col=cor_c)
    for k in (0, na // 2):  # laterais, da cava à barra
        col_ = [P[i][k] + fora[k] * 0.0008 for i in range(nb + 1) if P[i][k].z < zb - 0.02]
        Bc.tube(col_, 0.0013, seg=5, col=cor_c)
    camisa = obj_from_bm(c['id'] + '_camisa', bm, material)
    set_vcol(camisa, lambda v, col=hexcol(c['shirt_color']): col)
    print('regata', c['id'], len(camisa.data.vertices), 'vértices,', len(laços), 'bordas', [len(l) for l in laços])
    return camisa, [B.obj(c['id'] + '_debrum', vcol_material(c['id'] + '_vies', 0.8)),
                    Bb.obj(c['id'] + '_bainha_debrum', material), Bc.obj(c['id'] + '_costura_debrum', vcol_material(c['id'] + '_costura', 0.85))]


def build_real_clothes(c, body):
    out = []
    kind = c['shirt']
    m_shirt = vcol_material(c['id'] + ('_lycra' if kind == 'long' else '_camisa'), 0.78)
    m_shorts = vcol_material(c['id'] + '_bermuda', 0.85)
    TORSO = {'hips', 'spine', 'chest', 'neck'}
    ARMS = {'arm0', 'arm1', 'elbow0', 'elbow1'}
    LEGS = {'leg0', 'leg1', 'knee0', 'knee1'}
    # topo do ombro na posição da alça e centro do pescoço (medidos: variam com a musculatura)
    vsb = body.data.vertices
    txs = STYLE[c['id']]['bulk']['torso'][0]
    zs = max(v.co.z for v in vsb if 0.11 * txs < abs(v.co.x) < 0.15 * txs and v.co.z < NECK_Z - 0.04)
    nk = [v.co.y for v in vsb if abs(v.co.z - (zs + 0.03)) < 0.015 and abs(v.co.x) < 0.05]
    ncy = (min(nk) + max(nk)) / 2 if nk else 0.0  # meio do pescoço (a média pendia para a frente, onde há mais vértices)
    if kind in ('tank', 'crop'):
        flat_chest(body, 0.17 * txs, CHEST_Z - 0.05 if kind == 'crop' else HIPS_Z + 0.02, CHEST_Z + 0.21)  # fica coberto pelo tecido
        bottom = CHEST_Z - 0.05 if kind == 'crop' else HIPS_Z - 0.03 - STYLE[c['id']].get('shirt_len', 0.0)
        tx_ = STYLE[c['id']]['bulk']['torso'][0]
        arm_x = (0.186 if kind == 'crop' else 0.206) * tx_
        # decote (meia largura, fundo na frente, fundo nas costas) medido nas artes
        dec, fr_, bk_ = (0.098, 0.135, 0.1) if kind == 'crop' else (0.122 * tx_, 0.125, 0.05)

        def ombros(p):
            return p.z > CHEST_Z + 0.06 and abs(p.x) < arm_x + 0.06 and p.z < zs + 0.06

        def keep(p, d):
            # regata: quadril dominado pela coxa também entra (senão a barra fica serrilhada nas laterais)
            ax = abs(p.x)
            if d not in TORSO and not (kind == 'tank' and d in LEGS and p.z > bottom - 0.14) and not (d in ARMS and (ax < arm_x and p.z > SHOULDER_Z - 0.12 or ax < 0.97 * arm_x and p.z > SHOULDER_Z - 0.24)):
                return False
            if p.z < bottom - 0.13:
                return False
            u4 = (ax / dec) ** 4.5
            neck = zs - (fr_ if p.y < ncy else bk_) * (1 - u4) + 0.02 * u4  # U: reto embaixo, sobe rápido até a alça
            if p.z > neck or (ax < dec * 0.95 and p.z > zs - 0.045):  # nada na frente nem em volta do pescoço
                return False
            if p.z > CHEST_Z + 0.135 and ax > arm_x + max(0.0, CHEST_Z + 0.2 - p.z) * 2.5:
                return False
            return True
        trim = None
        if STYLE[c['id']].get('regata'):
            shirt, extras = regata(c, body, bottom, zs, m_shirt)
        elif kind == 'tank':
            shirt = shell_torso(body, keep, 0.012, c['id'] + '_camisa', m_shirt, bottom, TORSO | LEGS, fino=ombros)
            drape_shirt(shirt, CHEST_Z + 0.12, bottom, amount=0.85, folds=0.006, n=5, seed=len(c['id']))
        else:  # top cropped justo: sem caimento, só a barra reta
            shirt = shell_torso(body, keep, 0.006, c['id'] + '_camisa', m_shirt, bottom, TORSO, fino=ombros)
        set_vcol(shirt, lambda v, col=hexcol(c['shirt_color']): col)
        out.append(shirt)
        if STYLE[c['id']].get('regata'):
            out += extras
        else:
            trim = border_trim(shirt, lambda cen, pts: cen.z > bottom + 0.12, 0.0085 if kind == 'tank' else 0.0055, c['trim'],
                           c['id'] + '_debrum')
    else:  # manga longa de lycra, justa no corpo (sem caimento), gola careca
        def keep(p, d):
            if d in TORSO or d in LEGS:
                return p.z > HIPS_Z - 0.09
            if d in ARMS:
                return p.z > WRIST_Z + 0.07
            return False
        shirt = shell_torso(body, keep, 0.007, c['id'] + '_camisa', m_shirt, HIPS_Z - 0.03, TORSO | LEGS,
                            collar=((0, 0, zs + 0.036), (0, -0.42, 1)))
        trim_colors(shirt, c['shirt_color'], c['trim'], lambda p: p.z > CHEST_Z or p.z < ELBOW_Z, 0.012)
        out.append(shirt)
        trim = border_trim(shirt, lambda cen, pts: cen.z > CHEST_Z or abs(cen.x) > 0.2, 0.0055, c['trim'], c['id'] + '_debrum')
    if trim is not None:
        out.append(trim)
    if kind == 'long':
        Ss, Bs = Surf(shirt), Builder()
        for s_ in (1, -1):
            for back in (False, True):  # raglan: da gola até a axila
                pts = []
                for i in range(18):
                    t = i / 17
                    x, z = s_ * (0.085 + 0.125 * t ** 1.15), zs + 0.02 - 0.25 * t
                    o = Vector((x, (0.6 if back else -0.6), z))
                    h = Ss.bvh.ray_cast(o, Vector((0, -1 if back else 1, 0)), 1.2)
                    if h[0] is not None:
                        pts.append(h[0] + h[1] * 0.0012)
                if len(pts) > 3:
                    Bs.tube(pts, 0.0024, seg=5, col=hexcol('#b4b4b2'))
            pts = []
            for i in range(18):  # recorte lateral, da axila à barra
                t = i / 17
                h = Ss.bvh.ray_cast(Vector((s_ * (0.205 - 0.055 * math.sin(math.pi * min(1, t * 0.9))), -0.6, CHEST_Z + 0.09 - t * (CHEST_Z + 0.09 - HIPS_Z + 0.01))), Vector((0, 1, 0)), 1.2)
                if h[0] is not None:
                    pts.append(h[0] + h[1] * 0.0012)
            if len(pts) > 3:
                Bs.tube(pts, 0.0024, seg=5, col=hexcol('#b4b4b2'))
        out.append(Bs.obj(c['id'] + '_debrum', vcol_material(c['id'] + '_costura', 0.8)))

    hem = SHORTS_HEM[c['id']]
    top = HIPS_Z + 0.13
    folga = STYLE[c['id']].get('folga', 0.0)  # corpo largo: bermuda e barra da camisa mais afastadas da pele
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
        R_ = [(a + folga, b + folga) for a, b in R_]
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
        drape_tube(bm, HIPS_Z - 0.1, hem, folds=0.006, n=4, seed=len(c['id']) * 0.7)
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
    if c['id'] in SHORTS_ART:
        shorts_art_print(c, shorts, m_shorts)
    out.append(shorts)
    if kind in ('tank', 'long'):
        if not STYLE[c['id']].get('regata'):
            shirt_over(out[0], shorts, gap=0.009 + folga, z_max=top + 0.02)
        if kind == 'tank' and not STYLE[c['id']].get('regata'):
            round_hem(out[0], HIPS_Z + 0.08)
    if c.get('drawstring'):
        m_d = mat('cordao', '#f3f1ea', 0.8)
        for s_ in (1, -1):
            p, _n = Surf(shorts).front(s_ * 0.02, top - 0.04)
            out.append(ring('cordao', 0.005, top - 0.13, top - 0.02, (s_ * 0.02, p.y - 0.004), m_d, seg=8))
    return out


def face_landmarks(parts, body, K=1.0):
    eyes = next(o for o in parts if 'high-poly' in o.name)
    L = [v.co for v in eyes.data.vertices if v.co.x > 0]
    R = [v.co for v in eyes.data.vertices if v.co.x < 0]
    el = sum(L, Vector()) / len(L)
    er = sum(R, Vector()) / len(R)
    re = (max(p.z for p in L) - min(p.z for p in L)) / 2  # raio do globo ocular
    S = Surf(body)
    # boca: menor profundidade da superfície abaixo do nariz (lábios projetados)
    ez = (el.z + er.z) / 2
    best = None
    for k in range(40):
        z = ez - (0.07 + k * 0.003) * K
        p, n = S.front(0, z)
        if best is None or p.y < best[1]:
            best = (z, p.y)
    mouth_z = best[0]
    # queixo: desce pelo perfil do rosto até onde a superfície "recua" para o pescoço
    chin_z = mouth_z - 0.05 * K
    prev_y = None
    for k in range(60):
        z = mouth_z - (0.01 + k * 0.003) * K
        p, n = S.front(0, z)
        if prev_y is not None and p.y - prev_y > 0.006 * K:
            chin_z = z + 0.006 * K
            break
        prev_y = p.y
        chin_z = z
    return S, el, er, re, ez, mouth_z, chin_z


def fitted_loop(S, center, n=24, off=0.004, far=0.2):
    """pontos em volta de um membro (corte horizontal em center.z), um pouco afastados da pele"""
    pts, dirs = [], []
    for k in range(n):
        a = 2 * math.pi * k / n
        d = Vector((math.cos(a), math.sin(a), 0))
        p = S.bvh.ray_cast(center, d, far)[0]  # de dentro do membro para fora
        if p is None:
            continue
        pts.append(p + d * off)
        dirs.append(d)
    return pts, dirs


def limb_center(body, dom, groups, z, tol=0.012):
    pts = []
    while not pts and tol < 0.2:  # malha mais esparsa em alguns corpos: alarga a faixa até achar
        pts = [v.co for v in body.data.vertices if dom[v.index] in groups and abs(v.co.z - z) < tol]
        tol *= 2
    c = sum(pts, Vector()) / len(pts)
    return Vector((c.x, c.y, z))


def real_accessories(c, body):
    """acessórios ajustados ao corpo (pulseiras e relógio seguem o contorno do pulso)"""
    out = []
    S = Surf(body)
    dom = dominant_groups(body)
    BLACK = hexcol('#1b1c1f')

    def band(i, z, half_h, half_t, col, name, off=0.003):
        cen = limb_center(body, dom, {f'elbow{i}'}, z)
        pts, dirs = fitted_loop(S, cen, 24, off + half_t)
        B = Builder()
        B.tube(pts, half_h, half_t, normals=dirs, seg=8, closed=True, col=col)
        return B, cen
    if c.get('watch') is not None:
        i = c['watch']
        s = 1 if i == 0 else -1
        z = WRIST_Z + 0.05
        B, cen = band(i, z, 0.013, 0.003, BLACK, 'relogio')
        p = S.bvh.ray_cast(cen, Vector((s, 0, 0)), 0.2)[0]
        B.blob(p + Vector((s * 0.008, 0, 0)), (0.0075, 0.021, 0.024), col=BLACK, seg=12, power=0.45)
        B.blob(p + Vector((s * 0.0125, 0, 0)), (0.004, 0.017, 0.02), col=hexcol('#2c3138'), seg=12, power=0.45)
        out.append((B.obj('relogio', vcol_material('relogio', 0.3)), f'elbow{i}'))
    if c.get('bracelet') is not None:
        i = c['bracelet']
        z0 = WRIST_Z + (0.02 if c.get('watch') == i else 0.04)
        for k, col in enumerate(('#3a2a1e', '#c9b48a') if c.get('watch') == i else ('#b5493a', '#3f8f45', '#3a2a1e')):
            B, _ = band(i, z0 + k * 0.011, 0.0042, 0.0032, hexcol(col), 'pulseira')
            out.append((B.obj('pulseira', vcol_material('pulseira', 0.7)), f'elbow{i}'))
    if c.get('wristband') is not None:
        i = c['wristband']
        B, _ = band(i, WRIST_Z + 0.055, 0.03, 0.006, hexcol('#f4f4f1'), 'munhequeira', off=0.002)
        out.append((B.obj('munhequeira', vcol_material('munhequeira', 0.95)), f'elbow{i}'))
    if c.get('necklace'):
        cols = ['#c0392b', '#f1c40f', '#2f9e52', '#e67e22', '#33475b', '#ecf0f1', '#2f9e52', '#c0392b']
        # na base do pescoço, caindo um pouco na frente (medido de dentro para fora: de fora batia no ombro)
        zc = max(v.co.z for v in body.data.vertices if 0.11 < abs(v.co.x) < 0.15 and v.co.z < NECK_Z - 0.04) + 0.022
        cy = limb_center(body, dom, {'neck'}, zc + 0.02, 0.02).y
        B = Builder()
        n = 44
        for k in range(n):
            a = 2 * math.pi * k / n
            d = Vector((math.sin(a), -math.cos(a), 0))
            z = zc - 0.055 * max(0.0, math.cos(a)) ** 1.3 + 0.02 * max(0.0, -math.cos(a))
            p = S.bvh.ray_cast(Vector((0, cy, z)), d, 0.3)[0]
            if p is None:
                continue
            B.blob(p + d * 0.007, (0.0085, 0.0085, 0.0085), col=hexcol(cols[k % len(cols)]), seg=6)
        out.append((B.obj('colar', vcol_material('colar', 0.4)), 'chest'))
    return out


def ankle_wraps(c, body):
    """tornozeleiras (Zeca) e atadura (Bruninho): casca justa no tornozelo e no peito do pé, com o
    calcanhar e os dedos de fora; acompanha a pele (pesos transferidos do corpo)"""
    out = []
    for key, name, col, top in (('ankle_support', 'tornozeleira', '#1d1d20', 0.15), ('bandage', 'atadura', '#efede6', 0.19)):
        val = c.get(key)
        if val is None or val is False:
            continue
        sides = [0, 1] if val is True else [val]
        dom = dominant_groups(body)
        for i in sides:
            cen = limb_center(body, dom, {f'knee{i}', f'foot{i}'}, ANKLE_Z + 0.05)
            grp = {f'knee{i}', f'foot{i}'}

            def keep(p, d, cen=cen, grp=grp, top=top):
                if d not in grp or p.z > ANKLE_Z + top:
                    return False
                y = p.y - cen.y
                if y < -0.115:  # dedos
                    return False
                if y > 0.03 and p.z < 0.062:  # calcanhar
                    return False
                return True
            o = shell_dom(body, keep, 0.0065, f"{c['id']}_{name}{i}", vcol_material(name, 0.9))
            base = hexcol(col)
            if key == 'bandage':
                set_vcol(o, lambda v, base=base, cen=cen: mixc(base, (0.55, 0.53, 0.5, 1), 0.35 * sstep(0.75, 0.95, math.sin(
                    (v.co.z * 1.0 + 0.35 * math.atan2(v.co.y - cen.y, v.co.x - cen.x) / math.pi * 0.05) * 170))))
            else:
                set_vcol(o, lambda v, base=base: base)
            out.append(o)
    return out


_add_detail_estilizado = add_detail


def add_detail(m):
    """acabamento dos materiais antes do bake. Tecidos: trama fina + poucos vincos verticais longos
    (limpo, como nas artes). Cabelo esculpido: fios finos. Demais: como no gerador estilizado."""
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    name = m.name
    if bsdf is None:
        return
    rough = bsdf.inputs['Roughness']
    if '_cabelo' in name:
        if name.endswith('_liso'):  # fios penteados para trás: faixas ao longo de Y (em cima) e de Y/Z (laterais)
            top = _wave(nt, _coords(nt), 75, 'X', 7.0)
            side = _wave(nt, _coords(nt), 75, 'Z', 7.0)
            geo = nt.nodes.new('ShaderNodeNewGeometry')
            sx = nt.nodes.new('ShaderNodeSeparateXYZ')
            nt.links.new(geo.outputs['Normal'], sx.inputs['Vector'])
            ab = _n(nt, 'ShaderNodeMath')
            ab.operation = 'ABSOLUTE'
            nt.links.new(sx.outputs['X'], ab.inputs[0])
            w = _remap(nt, ab.outputs[0], 0.0, 1.0, 0.45, 0.8)
            mxs = nt.nodes.new('ShaderNodeMix')
            nt.links.new(w, mxs.inputs[0])
            nt.links.new(top, mxs.inputs[2])
            nt.links.new(side, mxs.inputs[3])
            strands = mxs.outputs[0]
            _tint_base(nt, bsdf, _remap(nt, strands, 0.7, 1.3))
            rough.default_value = 0.45
            _bumps(nt, bsdf, [(strands, 0.4, 0.002)])
        else:
            strands = _noise(nt, _coords(nt, (170, 170, 170)), 1, 2)
            _tint_base(nt, bsdf, _remap(nt, strands, 0.8, 1.12))
            rough.default_value = 0.5
            _bumps(nt, bsdf, [(strands, 0.6, 0.0025)])
        return
    if not (name.endswith('_camisa') or name.endswith('_lycra') or name.endswith('_bermuda')):
        return _add_detail_estilizado(m)
    v = _coords(nt)
    folds = _ridge(nt, _coords(nt, (3.2, 3.2, 0.55)), 2.6, 2)  # vincos verticais
    if name.endswith('_bermuda'):
        weave = _wave(nt, v, 110, 'DIAGONAL')  # sarja
        _tint_base(nt, bsdf, _remap(nt, weave, 0.95, 1.02))
        _tint_base(nt, bsdf, _remap(nt, folds, 0.93, 1.02))
        rough.default_value = 0.9
        _bumps(nt, bsdf, [(weave, 0.35, 0.0012), (folds, 0.35, 0.012)])
    else:
        lycra = name.endswith('_lycra')
        weave = _wave(nt, v, 130, 'Z') if lycra else _mul(nt, _wave(nt, v, 95, 'X'), _wave(nt, v, 95, 'Z'))
        _tint_base(nt, bsdf, _remap(nt, folds, 0.97, 1.01))
        rough.default_value = 0.6 if lycra else 0.82
        _bumps(nt, bsdf, [(weave, 0.3, 0.001), (folds, 0.14, 0.008)])


def alpha_clip(m):
    """materiais com transparência (cílios, córnea) viram recorte alfa (MASK) no glTF:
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
    K = STYLE[c['id']]['head']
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
    marks = {k: group_weights(body, k) for k in ('lips', 'ears', 'fingernails', 'toenails')}
    remap_weights(body)
    fit_proportions(body)
    stylize(parts, body, c)
    # partes com recorte alfa (ficam fora do atlas): cílios e olhos; os dentes vão para o atlas
    alpha, teeth = [], []
    for o in alpha:
        for m in o.data.materials:
            alpha_clip(m)
            for n in m.node_tree.nodes:  # texturas menores para o jogo
                if n.bl_idname == 'ShaderNodeTexImage' and n.image and max(n.image.size) > 1024:
                    n.image.scale(1024, 1024)
    S, el, er, re, ez, mz, chin_z = face_landmarks(parts, body, K)
    fit_head(c, parts, body, marks, el, er, mz, chin_z)
    S, el, er, re, ez, mz, chin_z = face_landmarks(parts, body, K)
    # cabeça esculpida no lugar da do MPFB
    testa = Head(body, marks, el, er).front
    for o in [o for o in parts if o is not body]:
        parts.remove(o)
        bpy.data.objects.remove(o)
    # roupa e acessórios saem do corpo inteiro, antes da troca
    clothes = build_real_clothes(c, body) + ankle_wraps(c, body)
    for o in clothes:
        if 'Col' not in o.data.color_attributes:
            set_vcol(o)
        transfer_weights(o, body)
        if o.name.endswith('_bermuda'):
            restrict_weights(o, {'hips', 'spine', 'leg0', 'leg1', 'knee0', 'knee1'})
    acc = real_accessories(c, body)
    nova = troca_cabeca(c, body, marks, ez, testa)
    for o, _b in acc:
        if o.name.startswith('colar'):
            assenta_colar(o, nova)
    el, er, mz, chin_z = nova['el'], nova['er'], nova['mz'], nova['chin_z']
    u_ = (el.x - er.x) / 2
    global FACE_BOX, FACE_Y, BONES
    FACE_Y = nova['cy'] - 0.35 * nova['hw']
    FACE_BOX = (nova['hw'], chin_z, ez)
    BONES = [b for b in BONES if not b[0].startswith('palp')] + nova['ossos']
    art = tinta_do_rosto(c, nova['cab'], nova['hw'], nova['cy'], ez)
    stylized_skin_material(c, body, art)
    project_art_face(nova['obj'].data.materials[0], art)
    body = join([body, nova['obj']], body.name)
    marks = {}
    for k in ('lips', 'ears', 'fingernails', 'toenails'):
        at = body.data.attributes['m_' + k]
        marks[k] = [q.value for q in at.data]
    for k in marks:
        body.data.attributes.remove(body.data.attributes['m_' + k])
    S = Surf(body)
    H = Head(body, marks, el, er)
    if '--medidas' in argv:
        measure_head(c, body, marks, H, mz, chin_z)
    H.z_hair = art['z_hair']
    H.skin = art['skin']
    H.front_f = (art['z_hair'] + 0.018 * K - H.ez) / H.h
    extra = build_hair(c, body, S, H)
    paint_skin(c, body, marks, H, mz, chin_z, art['skin'], extra[0])
    extra += nova['pecas']
    alpha = nova['olhos']
    fit_shirt_weights(c, clothes)
    if STYLE[c['id']].get('regata'):
        costura_pesos(clothes)
    acc += nova['palp']
    for o in extra + teeth:
        for vg in list(o.vertex_groups):
            o.vertex_groups.remove(vg)
        assign_bone(o, 'head')
    for o, b in acc:
        assign_bone(o, b)
    for o in [body] + teeth + extra + [a for a, _ in acc]:
        if 'Col' not in o.data.color_attributes:
            set_vcol(o)
    for o in alpha:
        for vg in list(o.vertex_groups):
            o.vertex_groups.remove(vg)
        assign_bone(o, 'head')
    remove_hidden_skin(c, body, [o for o in clothes if o.name.endswith(('_camisa', '_bermuda'))])
    # marca as faces de pele (o corpo inteiro é pele; roupas/acessórios são malhas separadas)
    at = body.data.attributes.new('pele', 'INT', 'FACE')
    for k in range(len(body.data.polygons)):
        at.data[k].value = 1
    # tudo que vai pro atlas numa malha; cílios e olhos entram depois (texturas com alfa)
    mesh = join([body] + teeth + clothes + extra + [a for a, _ in acc], c['id'])
    normais_do_rosto(mesh)
    if RAPIDO:
        for m in mesh.data.materials:
            add_detail(m)
        mesh = join([mesh] + alpha, c['id'])
        arm = build_armature(c['id'])
        mesh.parent = arm
        mesh.modifiers.new('Armature', 'ARMATURE').object = arm
        return arm, mesh
    global AO_LOIRO
    AO_LOIRO = c['hair'] == 'platinado'
    global AO_TECIDO
    AO_TECIDO = ([] if c['shirt'] == 'long' else [c['shirt_color']]) + ([c['shorts']] if c['id'] in ('zeca', 'pedrao') else [])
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
    # só o UV do atlas fica no corpo; cílios e olhos (juntados depois) trazem o próprio UV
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
    if alpha:
        mesh = join([mesh] + alpha, c['id'])
    arm = build_armature(c['id'])
    mesh.parent = arm
    mod = mesh.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    return arm, mesh


def _unwrap(mesh):
    """UV do atlas num mapa novo ('atlas'); o UV original continua sendo o de render (texturas do MPFB).
    Mechas/contas/debruns (Builder) vão para uma faixa embaixo, uma célula por peça: soltas no projeto
    automático viravam milhares de ilhas e a margem entre elas comia o atlas. O resto é projetado por
    partes (braço, perna, tronco, cabeça): juntas, a axila dobrava o braço por cima do tronco no UV."""
    import numpy as np
    me = mesh.data
    orig = me.uv_layers.active
    if orig is not None:
        orig.active_render = True
    atlas = me.uv_layers.new(name='atlas')
    me.uv_layers.active = atlas
    nf, nl = len(me.polygons), len(me.loops)
    start, total = np.empty(nf, np.int32), np.empty(nf, np.int32)
    me.polygons.foreach_get('loop_start', start)
    me.polygons.foreach_get('loop_total', total)
    lface = np.repeat(np.arange(nf), total)
    mid = np.zeros(nf, np.int32)
    at = me.attributes.get('mecha_id')
    if at is not None:
        at.data.foreach_get('value', mid)
    # parte de cada face: osso dominante do primeiro vértice
    names = {vg.index: vg.name for vg in mesh.vertex_groups}
    kind = {'head': 1, 'neck': 1, 'arm0': 2, 'elbow0': 2, 'arm1': 3, 'elbow1': 3, 'leg0': 4, 'knee0': 4, 'foot0': 4,
            'leg1': 5, 'knee1': 5, 'foot1': 5}
    vpart = np.zeros(len(me.vertices), np.int32)
    for v in me.vertices:
        g = max(v.groups, key=lambda g: g.weight, default=None)
        vpart[v.index] = kind.get(names[g.group], 0) if g else 0
    lvert = np.empty(nl, np.int32)
    me.loops.foreach_get('vertex_index', lvert)
    fpart = vpart[lvert[start]]
    fpart[mid > 0] = -1
    # frente do rosto: projeção plana numa ilha única e densa (picotada, a miniatura da textura borrava os olhos)
    cen, nor = np.empty(nf * 3, np.float32), np.empty(nf * 3, np.float32)
    me.polygons.foreach_get('center', cen)
    me.polygons.foreach_get('normal', nor)
    cen, nor = cen.reshape(-1, 3), nor.reshape(-1, 3)
    pl = np.zeros(nf, np.int32)
    if me.attributes.get('pele') is not None:
        me.attributes['pele'].data.foreach_get('value', pl)
    hw_, qz_, ez_ = FACE_BOX
    bo = np.zeros(nf, np.int32)
    if me.attributes.get('na_boca') is not None:
        me.attributes['na_boca'].data.foreach_get('value', bo)
    # entram também pálpebras, lábios e asas do nariz, mesmo inclinados: soltos em ilhas pequenas, de longe viravam
    # manchas escuras. Onde a projeção dobra não há problema, porque a pintura também é projetada de frente
    rosto = (fpart == 1) & (pl == 1) & (bo == 0) & (cen[:, 1] < FACE_Y) & (np.abs(cen[:, 0]) < 0.93 * hw_) & (cen[:, 2] > qz_ + 0.004) & (cen[:, 2] < ez_ + 1.3 * hw_)
    rosto &= nor[:, 1] < np.where((np.abs(cen[:, 0]) < 0.8 * hw_) & (cen[:, 2] < ez_ + 0.4 * hw_), 0.35, -0.25)
    fpart[rosto] = 6
    area = np.empty(nf, np.float32)
    me.polygons.foreach_get('area', area)

    bpy.ops.object.select_all(action='DESELECT')
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = mesh
    ts = bpy.context.tool_settings
    ts.mesh_select_mode = (False, False, True)

    def select(mask):
        me.vertices.foreach_set('select', np.zeros(len(me.vertices), bool))
        me.edges.foreach_set('select', np.zeros(len(me.edges), bool))
        me.polygons.foreach_set('select', mask)

    def get_uv():
        uv = np.empty(nl * 2, np.float32)
        me.uv_layers['atlas'].uv.foreach_get('vector', uv)
        return uv.reshape(-1, 2)

    def uv_area(uv, faces):
        nxt = np.arange(nl) + 1
        nxt[start + total - 1] = start
        cr = uv[:, 0] * uv[nxt, 1] - uv[nxt, 0] * uv[:, 1]
        return np.abs(np.bincount(lface, cr, nf))[faces].sum() / 2
    out = np.zeros((nl, 2), np.float32)
    if rosto.any():
        vco = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get('co', vco)
        ls = rosto[lface]
        out[ls] = vco.reshape(-1, 3)[lvert[ls]][:, [0, 2]] * 3.4 + np.array([60.0, 0.0])
    parts = [k for k in range(6) if (fpart == k).any()]
    for k in parts:
        sel = fpart == k
        select(sel)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(50), island_margin=0.0, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode='OBJECT')
        uv = get_uv()
        # mesma densidade em todas as partes; a cabeça ganha 1,8x
        q = math.sqrt(area[sel].sum() / max(uv_area(uv, sel), 1e-9)) * (1.8 if k == 1 else 1.0)
        ls = sel[lface]
        out[ls] = uv[ls] * q + np.array([k * 10.0, 0.0])
    me.uv_layers['atlas'].uv.foreach_set('vector', out.ravel())
    select(fpart >= 0)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=0.0015)
    bpy.ops.object.mode_set(mode='OBJECT')
    uv = get_uv()
    body = fpart[lface] >= 0
    # faixa das mechas: até 22% do atlas, conforme a quantidade
    ids = np.unique(mid[mid > 0])
    strip = min(0.22, 0.02 + 0.0006 * len(ids)) if len(ids) else 0.0
    lo, hi = uv[body].min(0), uv[body].max(0)
    n0 = (uv[body] - lo) / (hi - lo).max()
    uv[body] = n0 * np.array([0.996, (1 - strip) * 0.996]) + np.array([0.002, strip + 0.002])
    if len(ids):
        W, Hs = TEX, strip * TEX
        cw = max(8.0, math.sqrt(W * Hs / len(ids) / 3.0))  # células ~1:3 (volta x comprimento)
        cols = int(W // cw)
        rows = math.ceil(len(ids) / cols)
        cw, ch = W / cols, Hs / rows
        idx = np.searchsorted(ids, mid[lface])
        src = np.empty(nl * 2, np.float32)
        me.uv_layers['mecha'].uv.foreach_get('vector', src)
        src = np.clip(src.reshape(-1, 2), 0, 1)
        m = mid[lface] > 0
        gut = 1.5
        uv[m, 0] = ((idx[m] % cols) * cw + gut + src[m, 0] * (cw - 2 * gut)) / W
        uv[m, 1] = ((idx[m] // cols) * ch + gut + src[m, 1] * (ch - 2 * gut)) / W
        print('atlas', mesh.name, len(ids), 'mechas, célula', round(cw, 1), 'x', round(ch, 1), 'px')
    me.uv_layers['atlas'].uv.foreach_set('vector', uv.astype(np.float32).ravel())
    print('atlas', mesh.name, 'aproveitamento', round(100 * float(uv_area(uv, np.ones(nf, bool))), 1), '%')
    if at is not None:
        me.attributes.remove(me.attributes['mecha_id'])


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
    if not RAPIDO:
        export_real([arm, mesh], os.path.join(OUT_MODELS, c['id'] + '.glb'))
    arm.location.x = 50 + 5 * len(built)  # fora do caminho do bake do próximo
    built.append((c, arm, mesh))
    print('OK personagem', c['id'], len(mesh.data.vertices), 'vértices')

n_b = len(built)
for k, (c, arm, mesh) in enumerate(built):
    arm.location.x = (k - (n_b - 1) / 2) * 1.3
COLL = scene.collection
ball = sphere('bola_ref', 0.34, (99, 0, 0), mat('bola_tmp', '#ffffff'))
HEAD_MID = NECK_Z + 0.2  # meio da cabeça estilizada

if RENDER or PORTRAITS:
    cam, sand = setup_render()
    # cores como na arte (o AgX lavava a pele e as roupas): sol quente de frente e à esquerda
    scene.view_settings.view_transform = 'Standard'
    scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.55
    bpy.data.lights['sol'].energy = 2.6
    bpy.data.lights['sol'].color = (1.0, 0.93, 0.84)
    bpy.data.lights['preenchimento'].energy = 60
    if RAPIDO:
        scene.cycles.samples = 8
        scene.render.threads_mode, scene.render.threads = 'FIXED', 4
    scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = hexcol('#8fc4f5')
if RENDER:
    for c, arm, mesh in built:
        only(mesh)
        x = arm.location.x
        scene.render.resolution_x, scene.render.resolution_y = 700, 900
        scene.render.resolution_percentage = 70 if RAPIDO else 100
        cam.data.lens = 85
        cam.location = (x + 0.7, -6.4, 1.5)
        look_at(cam, (x, 0, 1.16))
        scene.render.filepath = os.path.join(OUT_RENDERS, c['id'] + '_real.png')
        if not os.environ.get('SO_ROSTO'):
            bpy.ops.render.render(write_still=True)
        cam.data.lens = 100
        cam.location = (x + 0.3, -2.6, HEAD_MID + 0.05)
        look_at(cam, (x, 0, HEAD_MID))
        scene.render.resolution_x = scene.render.resolution_y = 600
        scene.render.filepath = os.path.join(OUT_RENDERS, c['id'] + '_real_rosto.png')
        bpy.ops.render.render(write_still=True)
        if '--perfil' in argv:  # closes para conferir o lado do rosto
            for nome, ang in (('34', 45), ('perfil', 88)):
                q = math.radians(ang)
                cam.location = (x + math.sin(q) * 2.6, -math.cos(q) * 2.6, HEAD_MID + 0.05)
                look_at(cam, (x, 0, HEAD_MID))
                scene.render.filepath = os.path.join(OUT_RENDERS, f"{c['id']}_{nome}.png")
                bpy.ops.render.render(write_still=True)
        print('OK render', c['id'])
if PORTRAITS and not RAPIDO:
    sand.hide_render = True
    scene.render.film_transparent = True
    scene.cycles.samples = 32
    scene.render.resolution_x = scene.render.resolution_y = 320
    for c, arm, mesh in built:
        only(mesh)
        x = arm.location.x
        cam.data.lens = 80
        cam.location = (x + 0.35, -2.9, HEAD_MID + 0.02)
        look_at(cam, (x, 0, HEAD_MID - 0.07))
        scene.render.filepath = os.path.join(OUT_PORTRAITS, c['id'] + '.png')
        bpy.ops.render.render(write_still=True)
        print('OK retrato', c['id'])
print('OK fim')
