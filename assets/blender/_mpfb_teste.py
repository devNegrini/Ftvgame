import bpy, sys, math
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
import addon_utils
addon_utils.enable('bl_ext.user_default.mpfb', default_set=True)
from bl_ext.user_default.mpfb.services.humanservice import HumanService
info = HumanService._create_default_human_info_dict()
info['phenotype'].update(gender=1.0, age=0.42, muscle=0.75, weight=0.45, proportions=0.8, height=0.55)
info['phenotype']['race'] = {'african': 0.55, 'caucasian': 0.35, 'asian': 0.1}
info.update(eyes='high-poly.mhclo', eyebrows='eyebrow001.mhclo', eyelashes='eyelashes01.mhclo', teeth='teeth_base.mhclo',
            tongue='tongue01.mhclo', hair='short02.mhclo', skin_mhmat='young_african_male.mhmat', skin_material_type='MAKESKIN',
            rig='game_engine')
info['alternative_materials'] = {}
st = HumanService.get_default_deserialization_settings()
st['subdiv_levels'] = 0
base = HumanService.deserialize_from_dict(info, st)
objs = [o for o in bpy.data.objects]
print('OBJS', [(o.name, o.type, len(o.data.vertices) if o.type == 'MESH' else '') for o in objs])
zs = [ (base.matrix_world @ v.co).z for v in base.data.vertices]
print('HEIGHT', max(zs) - min(zs), min(zs))
rig = next((o for o in objs if o.type == 'ARMATURE'), None)
if rig:
    for b in rig.data.bones:
        h = rig.matrix_world @ b.head_local
        print('BONE', b.name, round(h.x, 3), round(h.y, 3), round(h.z, 3), b.parent.name if b.parent else '-')
for o in objs:
    if o.type == 'MESH':
        print('MAT', o.name, [m.name for m in o.data.materials], [n.bl_idname for m in o.data.materials[:1] for n in m.node_tree.nodes][:12])
