# Machinery and glassware for the journey, modelled from scratch.
# blender -b -P tools/blender/build_plant.py -- assets-src/plant.blend public/models/plant.glb
# Everything is written in three.js coordinates (x right, y up, z to camera); y = 0 is the working bed.
import bpy, bmesh, math, sys
from mathutils import Vector, Matrix
blend, glb = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
C = bpy.context.scene.collection
P = lambda x, y, z: Vector((x, -z, y))
MATS = {}
def mat(n):
    if n not in MATS:
        m = bpy.data.materials.new(n); m.use_nodes = True
        b = next(k for k in m.node_tree.nodes if k.type == 'BSDF_PRINCIPLED')
        c, me, r = {'steel': ((.62, .64, .66), 1, .32), 'polished': ((.8, .82, .84), 1, .12), 'paint': ((.02, .023, .025), .2, .42),
                    'dark': ((.09, .1, .105), 1, .45), 'rubber': ((.012, .012, .013), 0, .6), 'lamp': ((1, 1, 1), 0, 1), 'glass': ((1, 1, 1), 0, .02), 'mark': ((1, 1, 1), 0, .6)}[n]
        b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Metallic'].default_value = me; b.inputs['Roughness'].default_value = r
        MATS[n] = m
    return MATS[n]
def obj(bm, m, bevel=0, seg=2, smooth=35):
    me = bpy.data.meshes.new('p'); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('p', me); C.objects.link(o); me.materials.append(mat(m))
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = seg; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(40); b.harden_normals = False
        bpy.ops.object.modifier_apply(modifier='b')
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(smooth))
    o.select_set(False); return o
def box(s, c, m='paint', bevel=.012, seg=2):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = Vector((v.co.x * s[0], v.co.y * s[2], v.co.z * s[1])) + P(*c)
    return obj(bm, m, bevel, seg)
def lathe(prof, c=(0, 0, 0), m='steel', seg=96, axis='y', bevel=0):
    """prof: [(r, y)...] open polyline; closed on the axis where r = 0."""
    bm = bmesh.new(); rings = []
    for r, y in prof:
        if r < 1e-5: rings.append([bm.verts.new((0, 0, y))])
        else: rings.append([bm.verts.new((r * math.cos(a), r * math.sin(a), y)) for a in (i * 2 * math.pi / seg for i in range(seg))])
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            q = [a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)]]
            u = list(dict.fromkeys(q))
            if len(u) >= 3: bm.faces.new(u)
    R = {'y': Matrix(), 'x': Matrix.Rotation(math.radians(90), 4, 'Y'), 'z': Matrix.Rotation(math.radians(90), 4, 'X')}[axis]
    for v in bm.verts: v.co = (R @ v.co) + P(*c)
    return obj(bm, m, bevel, smooth=32)
def cyl(r, y0, y1, c=(0, 0, 0), m='steel', ch=.012, seg=64, axis='y'):
    return lathe([(0, y0), (r - ch, y0), (r, y0 + ch), (r, y1 - ch), (r - ch, y1), (0, y1)], c, m, seg, axis)
def screw(x, y, z, r=.022, m='dark'):
    # socket cap head with a hexagonal recess
    o = [lathe([(0, r * .35)] + [(r * .5, r * .35), (r * .5, r * .9), (r * .86, r * .9), (r, r * .76), (r, 0)], (x, y, z), m, 24)]
    return o
def hexnut(x, y, z, r, h, m='steel'):
    return lathe([(0, 0), (r * .94, 0), (r, h * .12), (r, h * .84), (r * .9, h), (0, h)], (x, y, z), m, 6)
def tube(pts, r, m='rubber', res=10):
    cu = bpy.data.curves.new('t', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 5; cu.resolution_u = res
    s = cu.splines.new('BEZIER'); s.bezier_points.add(len(pts) - 1)
    for b, p in zip(s.bezier_points, pts): b.co = P(*p); b.handle_left_type = b.handle_right_type = 'AUTO'
    o = bpy.data.objects.new('t', cu); C.objects.link(o); bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.convert(target='MESH'); o = bpy.context.object; o.data.materials.clear(); o.data.materials.append(mat(m)); bpy.ops.object.shade_smooth(); o.select_set(False); return o
def part(name, objs):
    flat = []
    for o in objs: flat += o if isinstance(o, list) else [o]
    bpy.ops.object.select_all(action='DESELECT')
    for o in flat: o.select_set(True)
    bpy.context.view_layer.objects.active = flat[0]; bpy.ops.object.join()
    o = bpy.context.object; o.name = o.data.name = name; o.select_set(False); return o
ring = lambda n, r, f, a0=0: [f(r * math.cos(a0 + i * 2 * math.pi / n), r * math.sin(a0 + i * 2 * math.pi / n)) for i in range(n)]

# ------------------------------------------------------------------ press
o = [box((2.9, .3, 2.0), (0, -.27, 0), 'paint', .03, 3), box((3.1, .06, 2.2), (0, -.41, 0), 'dark', .012)]
for x in (-.95, 0, .95): o += [box((.78, .16, .02), (x, -.27, 1.0), 'dark', .008)] + [screw(x + dx, -.27 + dy, 1.0) for dx in () for dy in ()]
for i, (x, w) in enumerate(((-1.03, .58), (-.44, .5), (.44, .5), (1.03, .58))): o.append(box((w, .075, 1.98), (x, -.056, 0), 'steel', .007))
o += [box((.4, .075, .36), (0, -.056, s * .81), 'steel', .007) for s in (-1, 1)]
o += [box((2.5, .03, 1.96), (0, -.1, 0), 'dark', .004)]
o.append(lathe([(.665, -.022), (.665, -.012), (.69, -.004), (.9, -.004), (.93, .006), (.955, .006), (.965, -.004), (.965, -.022)], m='polished', seg=160))
o.append(lathe([(0, -.014), (.664, -.014)], m='dark', seg=96))
o += ring(12, .81, lambda x, z: screw(x, -.006, z, .026), math.pi / 12)
for sx in (-1, 1):   # strap clamps holding the die shoe
    for sz in (-.5, .5): o += [box((.26, .05, .1), (sx * 1.02, .006, sz), 'dark', .01), hexnut(sx * 1.06, .03, sz, .042, .05), cyl(.02, .0, .12, (sx * 1.06, .02, sz), 'polished', .004, 20)]
for sx in (-1, 1):   # guide columns with their flanged sockets
    x, z = sx * 1.28, -.66
    o += [cyl(.098, -.05, 4.6, (x, 0, z), 'polished', .01, 72), lathe([(.1, .2), (.135, .2), (.15, .185), (.15, .05), (.215, .04), (.225, .03), (.225, -.02)], (x, 0, z), 'steel', 72)]
    o += ring(6, .187, lambda a, b: screw(x + a, .034, z + b, .018))
o += [tube([(-1.5, -.2, -.9), (-1.56, .5, -1.0), (-1.46, 1.6, -.95), (-1.5, 4, -.9)], .03), tube([(-1.62, -.2, -.9), (-1.68, .55, -1.02), (-1.58, 1.7, -.97), (-1.62, 4, -.9)], .024)]
part('press_frame', o)

o = [box((3.1, .34, 1.5), (0, .2, -.1), 'paint', .03, 3), box((1.7, .05, 1.2), (0, .012, 0), 'steel', .008)]
for sx in (-1, 1):
    x, z = sx * 1.28, -.66
    o += [lathe([(.101, -.12), (.15, -.12), (.165, -.105), (.165, .0), (.21, .004), (.21, .03)], (x, 0, z), 'steel', 72), box((.5, .3, .03), (sx * .95, .2, .655), 'dark', .008)]
    o += [screw(sx * (.95 + d), -.02, e, .024) for d in (-.2, .2) for e in (.5,)]
o += [lathe([(0, -.16), (.4, -.16), (.42, -.14), (.42, -.04), (.5, -.03), (.5, .0)], m='steel', seg=96)]
o += [box((.9, .012, .006), (0, .2, .655), 'lamp', 0)]
part('press_slide', o)

o = [lathe([(0, 0.006), (.6, .006), (.636, 0), (.645, .008), (.645, .2), (.64, .206), (.74, .206), (.75, .216), (.75, .3), (.74, .31), (.36, .31), (.34, .33), (.34, 1.2)], m='polished', seg=160)]
o += ring(10, .62, lambda x, z: screw(x, .308, z, .028)) + ring(4, .5, lambda x, z: [cyl(.045, .31, 1.2, (x, 0, z), 'steel', .004, 40)], math.pi / 4)
part('press_blank', o)

# feed rolls for the strip
o = [cyl(.062, -.92, .92, m='steel', ch=.01, axis='z', seg=72)] + [cyl(.07, a, a + .5, m='rubber', ch=.012, axis='z', seg=72) for a in (-.82, -.25, .32)] + [cyl(.03, -1.04, 1.04, m='polished', ch=.004, axis='z', seg=40)]
part('press_roll', o)

# draw punch tool (unit radius in x/z, scaled to the cup being drawn)
part('press_draw', [lathe([(0, .03), (.2, .03), (.22, .012), (.84, 0), (.94, .012), (.985, .04), (1, .08), (1, 2.6), (.97, 2.64), (.97, 3.2)], m='polished', seg=160)])
part('press_die', [lathe([(1.0, .05), (1.02, .02), (1.06, 0), (1.3, 0), (1.33, .02), (1.33, .13), (1.3, .15), (1.1, .15), (1.04, .13), (1.0, .05)], m='polished', seg=160)] + ring(10, 1.2, lambda x, z: screw(x, .149, z, .035)))
part('press_neck', [lathe([(.283, 0), (.36, -.0), (.43, 0), (.44, .012), (.44, .26), (.42, .28), (.42, .3), (.5, .31), (.5, .4), (.2, .41), (.2, 1.6)], m='polished', seg=128), lathe([(.283, 0), (.279, .03), (.279, .16), (.2, .18)], m='dark', seg=96)] + ring(8, .46, lambda x, z: screw(x, .4, z, .02)))

# ------------------------------------------------------------------ filling line
o = [box((.0735, .028, .6), (0, -.016, 0), 'dark', .006, 3), box((.05, .03, .2), (0, -.04, 0), 'rubber', .004)]
part('chain_slat', o)
o = []
for s in (-1, 1): o += [box((1, .11, .022), (.5, -.055, s * .335), 'steel', .004), box((1, .016, .05), (.5, -.002, s * .345), 'polished', .003), box((.05, .4, .05), (.5, -.3, s * .3), 'dark', .006), hexnut(.2, -.06, s * .346, .001, .001)]
o += [box((1, .05, .56), (.5, -.12, 0), 'dark', .004), box((.04, .04, .64), (.5, -.22, 0), 'dark', .004)]
# rear guide rail on its brackets
o += [cyl(.011, 0, 1, (0, .62, -.375), 'polished', .001, 20, 'x'), cyl(.011, 0, 1, (0, .24, -.375), 'polished', .001, 20, 'x'), box((.03, .78, .014), (.5, .3, -.4), 'steel', .003), cyl(.016, -.02, .03, (.5, .62, -.39), 'steel', .003, 20, 'z'), cyl(.016, -.02, .03, (.5, .24, -.39), 'steel', .003, 20, 'z')]
part('conveyor', o)

def valve():
    q = [lathe([(.03, 1.74), (.048, 1.735), (.058, 1.745), (.058, 1.86), (.1, 1.9), (.115, 1.92), (.115, 1.98), (.17, 2.0), (.185, 2.015), (.185, 2.09), (.17, 2.105), (.12, 2.115), (.12, 2.42), (.16, 2.44), (.16, 2.5), (.09, 2.51), (.09, 3.2)], m='polished', seg=96),
         lathe([(.03, 1.74), (.028, 1.9)], m='dark', seg=48)]
    q += ring(8, .15, lambda x, z: screw(x, 2.103, z, .016))
    q += [cyl(.052, .1, .42, (0, 2.27, 0), 'steel', .01, 40, 'z'), cyl(.07, .4, .58, (0, 2.27, 0), 'dark', .012, 40, 'z')]
    q += [tube([(.11, 2.3, .02), (.3, 2.34, .02), (.36, 2.6, -.05), (.34, 3.1, -.1)], .022), tube([(-.11, 2.3, .02), (-.28, 2.33, 0), (-.33, 2.55, -.08), (-.3, 3.1, -.1)], .016)]
    # centring bell carried on two rods
    q += [lathe([(.3, 1.63), (.312, 1.62), (.33, 1.63), (.33, 1.68), (.312, 1.69), (.3, 1.68), (.3, 1.63)], m='steel', seg=96)] + [cyl(.012, 1.68, 2.05, (s * .315, 0, 0), 'polished', .002, 16) for s in (-1, 1)] + [box((.7, .03, .06), (0, 2.05, 0), 'steel', .006)]
    return q
part('filler', valve())

o = [lathe([(0, .0), (.2, .0), (.235, -.012), (.25, .0), (.262, .05), (.262, .1), (.3, .12), (.3, .2), (.16, .22), (.16, .5)], m='polished', seg=128),
     lathe([(0, .5), (.5, .5), (.53, .52), (.53, .7), (.5, .72), (.26, .74), (.24, .78), (.24, 1.9)], m='steel', seg=128)]
o += ring(10, .44, lambda x, z: screw(x, .718, z, .024))
part('seamer', o)
o = []
for s in (-1, 1):
    o += [lathe([(0, -.05), (.075, -.05), (.09, -.04), (.09, -.012), (.08, 0), (.09, .012), (.09, .03), (.075, .04), (.03, .045), (.03, .3)], (s * .385, 0, 0), 'polished', 64), box((.1, .07, .14), (s * .385, .33, 0), 'dark', .014), cyl(.02, .36, .52, (s * .385, 0, 0), 'steel', .003, 24)]
part('seam_rolls', o)

# ------------------------------------------------------------------ glassware
def glass(name, outer, spout=0, marks=None, t=.011, seg=128):
    """outer: wall profile from the base centre to the rim. The wall gets real thickness and a rounded, fire-polished lip."""
    inner = [(max(0, r - t) if r > 0 else 0, y + (t * 1.5 if i < 3 else 0)) for i, (r, y) in enumerate(outer)]
    R, H = outer[-1]
    lip = [(R + t * .8, H + t * .6), (R + t * .7, H + t * 1.4), (R, H + t * 1.6), (R - t * .8, H + t * 1.1)]
    ob = lathe(outer + lip + inner[::-1], m='glass', seg=seg)
    if spout:
        for v in ob.data.vertices:
            x, y, z = v.co; a = math.atan2(y, x); d = abs((a - math.radians(200) + math.pi) % (2 * math.pi) - math.pi)
            k = math.exp(-(d / .2) ** 2) * max(0, (z - (H - R * .34)) / (R * .34)) ** 2
            v.co.x *= 1 + k * spout; v.co.y *= 1 + k * spout; v.co.z -= k * .01
    objs = [ob]
    if marks:
        y0, y1, n, r, arc = marks
        for i in range(n + 1):
            y = y0 + (y1 - y0) * i / n; w = arc * (1 if i % 5 == 0 else .5); bm = bmesh.new(); rr = r(y) + .0016; a0 = math.radians(-128)
            vs = [[bm.verts.new((rr * math.cos(a0 + w * k / 10), rr * math.sin(a0 + w * k / 10), y + h)) for k in range(11)] for h in (-.0016, .0016)]
            for k in range(10): bm.faces.new((vs[0][k], vs[0][k + 1], vs[1][k + 1], vs[1][k]))
            objs.append(obj(bm, 'mark'))
    return part(name, objs)
def arc(cx, cy, r, a0, a1, n=8): return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
beaker = lambda r, h: [(0, 0), (r * .5, 0), (r - .05, 0)] + arc(r - .05, .05, .05, -90, 0) + [(r, h * .5), (r, h - .03), (r + .006, h)]
glass('vessel_0', beaker(.42, 1.05), .16, (.2, .85, 10, lambda y: .42, .42))
glass('vessel_3', beaker(.23, .62), .2, (.12, .5, 10, lambda y: .23, .55))
def cylinder(name, r, h):
    g = glass(name + '_g', [(0, .05), (r * .5, .05), (r - .03, .05)] + arc(r - .03, .08, .03, -90, 0) + [(r, h * .5), (r, h - .03), (r + .006, h)], .2, (.2, h - .16, 20, lambda y: r, .9))
    foot = lathe([(0, 0), (r * 1.62, 0), (r * 1.66, .008), (r * 1.66, .022), (r * 1.5, .034), (r * .8, .046), (r * .5, .06), (0, .062)], m='glass', seg=6 if False else 96)
    return part(name, [g, foot])
cylinder('vessel_1', .2, 1.42); cylinder('vessel_4', .15, 1.1)
fl = [(0, 0), (.19, 0), (.32, 0)] + arc(.32, .055, .055, -90, 20) + [(.36, .12), (.3, .3), (.21, .55)] + arc(.31, .72, .18, 205, 180, 5) + [(.13, .86), (.13, .97), (.142, 1.0)]
glass('vessel_2', fl, 0, (.14, .44, 6, lambda y: .372 - (y - .08) * .345, .4))

bpy.ops.wm.save_as_mainfile(filepath=bpy.path.abspath(blend) if blend.startswith('//') else __import__('os').path.abspath(blend))
bpy.ops.export_scene.gltf(filepath=__import__('os').path.abspath(glb), export_format='GLB', export_yup=True, export_texcoords=False, export_apply=True)
print('PARTS', {o.name: len(o.data.polygons) for o in C.objects})
