# Renders tree sprites (RGBA PNG) for the ATMOS MV live channel's 3D island views with Blender (bpy), Cycles.
# Coconut palms and broad-leaved island trees, seen from about 50 degrees up, the angle of the tilted map.
# Run: python3 scripts/blender/trees.py <out_dir>/   (pip install bpy), then scripts/blender/finish.py
import bpy, bmesh, math, random, sys, os, json
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
out = sys.argv[-1] if sys.argv[-1].endswith('/') else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out/')
os.makedirs(out, exist_ok=True)
VARIANTS = [('palm1', 5, 'palm'), ('palm2', 17, 'palm'), ('palm3', 29, 'palm'), ('palm4', 43, 'palm'), ('tree1', 61, 'tree'), ('tree2', 73, 'tree')]
only = os.environ.get('ONLY'); RES = int(os.environ.get('RES', '320')); SAMPLES = int(os.environ.get('SAMPLES', '48'))
EL = math.radians(float(os.environ.get('ELEV', '50')))

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = SAMPLES; s.cycles.use_denoising = True
    s.render.film_transparent = True; s.render.resolution_x = RES; s.render.resolution_y = RES
    s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'
    s.view_settings.view_transform = 'Standard'; s.view_settings.exposure = 0.2
    w = bpy.data.worlds.new('sky'); s.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.45, 0.6, 0.85, 1); bg.inputs[1].default_value = 0.45
    return s

def mat(name, rgb, rough=0.8, trans=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*rgb, 1); p.inputs['Roughness'].default_value = rough
    if trans: p.inputs['Transmission Weight'].default_value = trans
    return m

def link(ob): bpy.context.collection.objects.link(ob); return ob

def palm(seed):
    random.seed(seed)
    H = random.uniform(6.0, 8.0); lean = random.uniform(1.0, 2.2); la = random.uniform(0, 2 * math.pi)
    # trunk: a gently curved, tapering bezier tube
    cu = bpy.data.curves.new('trunk', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.2; cu.bevel_resolution = 3; cu.use_fill_caps = True
    sp = cu.splines.new('BEZIER'); sp.bezier_points.add(2)
    pts = [Vector((0, 0, 0)), Vector((math.cos(la) * lean * .25, math.sin(la) * lean * .25, H * .5)), Vector((math.cos(la) * lean, math.sin(la) * lean, H))]
    for bp, p, r in zip(sp.bezier_points, pts, (1.25, 0.9, 0.7)):
        bp.co = p; bp.handle_left_type = bp.handle_right_type = 'AUTO'; bp.radius = r
    tr = link(bpy.data.objects.new('trunk', cu)); tr.data.materials.append(mat('bark', (0.2, 0.17, 0.14), 0.95))
    top = pts[-1]
    # fronds: arching, drooping spines with leaflets both sides
    bm = bmesh.new(); N = random.randint(13, 17)
    for i in range(N):
        a = i / N * 2 * math.pi + random.uniform(-.2, .2); up = random.uniform(.2, .75); L = random.uniform(3.0, 3.8)
        d = Vector((math.cos(a), math.sin(a), 0)); side = Vector((-math.sin(a), math.cos(a), 0)); prev = None
        for j in range(13):
            t = j / 12; p = top + d * L * t + Vector((0, 0, L * (up * t - (0.55 + up * .5) * t * t)))
            if j:
                ll = 0.62 * math.sin(math.pi * min(1, t * 1.15)) * (1 - .35 * t) + .08
                for sg in (-1, 1):   # a leaflet: a narrow blade from the spine, angled forward and down
                    tip = p + side * sg * ll + d * ll * .35 + Vector((0, 0, -ll * .85))
                    v1 = bm.verts.new(prev); v2 = bm.verts.new(p); v3 = bm.verts.new(tip)
                    bm.faces.new((v1, v2, v3))
            prev = p.copy()
    me = bpy.data.meshes.new('fronds'); bm.to_mesh(me); bm.free()
    fr = link(bpy.data.objects.new('fronds', me)); fr.data.materials.append(mat('leaf', (0.045, 0.13, 0.025), 0.55, 0.08))
    sol = fr.modifiers.new('s', 'SOLIDIFY'); sol.thickness = 0.02
    nm = mat('nut', (0.32, 0.36, 0.1), 0.5)
    for k in range(random.randint(3, 6)):   # coconuts under the crown
        a = random.uniform(0, 2 * math.pi)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.16, location=top + Vector((math.cos(a) * .25, math.sin(a) * .25, -.35)), segments=12, ring_count=8)
        bpy.context.active_object.data.materials.append(nm)
    return H + 1.2

def tree(seed):
    random.seed(seed)
    H = random.uniform(3.2, 4.2)
    bpy.ops.mesh.primitive_cylinder_add(radius=0.22, depth=H, location=(0, 0, H / 2), vertices=10)
    bpy.context.active_object.data.materials.append(mat('bark', (0.3, 0.24, 0.18), 0.95))
    tex = bpy.data.textures.new('leafy', 'CLOUDS'); tex.noise_scale = 0.45
    cols = [(0.035, 0.11, 0.025), (0.05, 0.14, 0.03), (0.03, 0.09, 0.02)]
    for k in range(random.randint(6, 9)):   # the crown: lumpy clumps of leaves
        a = random.uniform(0, 2 * math.pi); r = random.uniform(0, 1.3)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=5, radius=random.uniform(1.0, 1.5), location=(math.cos(a) * r, math.sin(a) * r, H + random.uniform(-.2, 1.1)))
        ob = bpy.context.active_object; dm = ob.modifiers.new('d', 'DISPLACE'); dm.texture = tex; dm.strength = 0.4; bpy.ops.object.shade_smooth()
        ob.data.materials.append(mat('crown%d' % k, random.choice(cols), 0.8))
    return H + 2.8

def rig(top):
    s = bpy.context.scene
    cam = link(bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))); s.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = top * 1.25
    zc = top * .5; dist = 30
    cam.location = (0, -dist * math.cos(EL), zc + dist * math.sin(EL)); cam.rotation_euler = (math.radians(90) - EL, 0, 0)
    sun = link(bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))); sun.data.energy = 5.0; sun.data.angle = math.radians(3)
    sun.rotation_euler = (math.radians(35), math.radians(-30), math.radians(25)); sun.data.color = (1.0, 0.96, 0.88)
    return cam

if __name__ == '__main__':
  anchors = {}
  for name, seed, kind in VARIANTS:
      if only and name not in only.split(','): continue
      s = reset(); top = palm(seed) if kind == 'palm' else tree(seed); cam = rig(top)
      bpy.context.view_layer.update()
      b = world_to_camera_view(s, cam, Vector((0, 0, 0)))   # where the foot of the trunk lands in the picture
      anchors[name] = [round(b.x, 4), round(1 - b.y, 4)]
      s.render.filepath = out + name + '.png'; bpy.ops.render.render(write_still=True); print('RENDERED', name, flush=True)
  json.dump(anchors, open(out + 'anchors.json', 'w'))
  print('ANCHORS', anchors)
