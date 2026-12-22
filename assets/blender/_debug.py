src = open('/home/alternativadesenvolvimento/projetos/futevolei-3d/assets/blender/gerar_personagens.py').read()
exec(src.split('built = []')[0])
c = CHARS[4]
coll = bpy.data.collections.new('dbg'); scene.collection.children.link(coll)
body, segs = build_body(c, coll)
paint_body(body, c, segs)
me = body.data; at = me.color_attributes['Col']
SK, SH, TR, BE = hexcol(c['skin']), hexcol(c['shirt_color']), hexcol(c['trim']), hexcol(c['shorts'])
def ch(col):
    best = min([('.', SK), ('#', SH), ('o', TR), ('=', BE)], key=lambda t: sum((t[1][i]-col[i])**2 for i in range(3)))
    return best[0]
front = [v for v in me.vertices if v.co.y < -0.02]
from mathutils import kdtree
kd = kdtree.KDTree(len(front))
for i, v in enumerate(front): kd.insert(Vector((v.co.x, 0, v.co.z)), i)
kd.balance()
for zi in range(30):
    z = 1.75 - zi * 0.03
    row = ''
    for xi in range(50):
        x = -0.36 + xi * 0.0147
        co, i, d = kd.find(Vector((x, 0, z)))
        v = front[i]
        row += ch(at.data[v.index].color) if d < 0.02 else ' '
    lbls = ''
    print(f'{z:.2f} {row}')
# labels row at z=1.55
row = ''
for xi in range(50):
    x = -0.36 + xi * 0.0147
    co, i, d = kd.find(Vector((x, 0, 1.55)))
    l = nearest_label(front[i].co, segs)
    row += (l[0] if l else '?')
print('lbl  ', row)
