"""
Torcida realista por impostores: humanos do MPFB2 (CC0) renderizados de frente em 3 poses
(sentado, de pé, comemorando) com fundo transparente. Os quadros viram um atlas usado
no jogo como "cartões" virados para a câmera (técnica de torcida de estádio).

Uso:
  flatpak run org.blender.Blender -b --python "$PWD/assets/blender/gerar_torcida.py" -- "$PWD"
Saída: assets/blender/torcida/<n>_<pose>.png  (o atlas é montado depois: public/torcida/atlas.png)
"""
import os
import sys
import math
import random
import bpy
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.getcwd()
OUT = os.path.join(ROOT, 'assets', 'blender', 'torcida')
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
import addon_utils  # noqa: E402
addon_utils.enable('bl_ext.user_default.mpfb', default_set=False)  # só nesta execução
from bl_ext.user_default.mpfb.services.humanservice import HumanService  # noqa: E402

scene = bpy.context.scene
rnd = random.Random(2026)

MALE_CLOTHES = ['male_casualsuit01', 'male_casualsuit02', 'male_casualsuit03', 'male_casualsuit04', 'male_casualsuit05', 'male_casualsuit06']
FEMALE_CLOTHES = ['female_casualsuit01', 'female_casualsuit02', 'female_sportsuit01']
SHOES = ['shoes01', 'shoes02', 'shoes03', 'shoes04', 'shoes05', 'shoes06']
SKINS = {
    'african': ('young_african_{g}', 'middleage_african_{g}'),
    'caucasian': ('young_caucasian_{g}', 'middleage_caucasian_{g}'),
    'asian': ('young_asian_{g}', 'middleage_asian_{g}'),
}
HAIR_M = ['short01', 'short02', 'short03', 'short04', 'afro01']
HAIR_F = ['ponytail01', 'bob01', 'bob02', 'long01', 'braid01', 'afro01']
N = 12


def person(k):
    female = k % 3 == 1
    race = rnd.choice(['african', 'caucasian', 'asian', 'caucasian', 'african'])
    age = rnd.uniform(0.3, 0.7)
    g = 'female' if female else 'male'
    skin = SKINS[race][0 if age < 0.5 else 1].format(g=g)
    mix = {'african': 0.1, 'caucasian': 0.1, 'asian': 0.1}
    mix[race] = 0.8
    info = HumanService._create_default_human_info_dict()
    info['phenotype'].update(gender=0.0 if female else 1.0, age=age, muscle=rnd.uniform(0.35, 0.65),
                             weight=rnd.uniform(0.3, 0.85), height=rnd.uniform(0.35, 0.65), proportions=rnd.uniform(0.4, 0.8))
    info['phenotype']['race'] = mix
    info.update(eyes='low-poly.mhclo', eyebrows='eyebrow00%d.mhclo' % rnd.randint(1, 9), eyelashes='eyelashes01.mhclo',
                hair=rnd.choice(HAIR_F if female else HAIR_M) + '.mhclo', skin_mhmat=skin + '.mhmat',
                skin_material_type='MAKESKIN', rig='game_engine')
    info['clothes'] = [rnd.choice(FEMALE_CLOTHES if female else MALE_CLOTHES) + '.mhclo', rnd.choice(SHOES) + '.mhclo']
    info['alternative_materials'] = {}
    st = HumanService.get_default_deserialization_settings()
    st['subdiv_levels'] = 0
    base = HumanService.deserialize_from_dict(info, st)
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE' and o.name.startswith(base.name))
    return base, rig


def aim(rig, name, target):
    pb = rig.pose.bones[name]
    bpy.context.view_layer.update()
    d = (pb.tail - pb.head).normalized()
    q = d.rotation_difference(target.normalized())
    h = pb.head.copy()
    pb.matrix = Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h) @ pb.matrix
    bpy.context.view_layer.update()


def pose(rig, kind):
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE')
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
    for side, sx in (('l', 1), ('r', -1)):
        if kind == 'torcendo':
            aim(rig, f'upperarm_{side}', Vector((sx * 0.45, -0.1, 1)))
            aim(rig, f'lowerarm_{side}', Vector((sx * 0.25, -0.15, 1)))
        else:
            aim(rig, f'upperarm_{side}', Vector((sx * 0.14, -0.05 if kind == 'sentado' else 0, -1)))
            aim(rig, f'lowerarm_{side}', Vector((sx * 0.1, -0.9 if kind == 'sentado' else -0.15, -0.5 if kind == 'sentado' else -1)))
        if kind == 'sentado':
            aim(rig, f'thigh_{side}', Vector((sx * 0.12, -1, -0.05)))
            aim(rig, f'calf_{side}', Vector((0, 0.05, -1)))
    bpy.ops.object.mode_set(mode='OBJECT')


def setup():
    world = bpy.data.worlds.new('w')
    scene.world = world
    bg = world.node_tree.nodes.get('Background')
    bg.inputs['Color'].default_value = (0.55, 0.55, 0.58, 1)
    bg.inputs['Strength'].default_value = 0.8
    for name, rot, energy in (('key', (math.radians(55), 0, math.radians(20)), 3.2), ('fill', (math.radians(70), 0, math.radians(-40)), 1.2)):
        ld = bpy.data.lights.new(name, 'SUN')
        ld.energy = energy
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.rotation_euler = rot
    cd = bpy.data.cameras.new('cam')
    cd.type = 'ORTHO'
    cd.ortho_scale = 2.1
    cam = bpy.data.objects.new('cam', cd)
    scene.collection.objects.link(cam)
    cam.location = (0, -6, 0.95)
    cam.rotation_euler = (math.radians(90), 0, 0)
    scene.camera = cam
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 20
    scene.cycles.use_denoising = True
    scene.cycles.device = 'CPU'
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = 160, 320
    scene.view_settings.view_transform = 'Standard'


setup()
for k in range(N):
    base, rig = person(k)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and (o is base or o.parent in (base, rig))]
    for kind in ('sentado', 'em_pe', 'torcendo'):
        pose(rig, kind)
        scene.render.filepath = os.path.join(OUT, f'{k:02d}_{kind}.png')
        bpy.ops.render.render(write_still=True)
    print('OK torcedor', k)
    for o in meshes + [rig]:
        bpy.data.objects.remove(o)
print('OK fim')
