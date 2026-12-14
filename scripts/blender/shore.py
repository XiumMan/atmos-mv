# Renders the swell scene's 3D cut-away of an island shore for the ATMOS MV live channel with Blender (bpy), Cycles.
# A block of reef and island, cut open at the front so the outer reef slope, the reef crest, the lagoon and the beach
# show in section, with palms and a few houses on the island. The sea itself is NOT rendered: the channel draws the
# water and the swells over this picture every frame, from the live swell height and period, so the waves match the
# forecast. Two pictures come out, from the same camera:
#   shore.png        the whole block
#   shore_front.png  only what stands in front of the water (the island above the sea line), drawn over the waves
# and shore.json, how the scene's metres map onto the picture (orthographic, so three axis vectors and an origin).
# Run: python3 scripts/blender/shore.py <out_dir>/   then scripts/blender/finish.py <out_dir>/
import bpy, bmesh, math, random, sys, os, json
from mathutils import Vector, Euler
from bpy_extras.object_utils import world_to_camera_view
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from trees import palm, tree, mat   # the same Blender palms as the island views
out = sys.argv[-1] if sys.argv[-1].endswith('/') else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out/')
os.makedirs(out, exist_ok=True)
RX, RY = int(os.environ.get('RX', '1600')), int(os.environ.get('RY', '900')); SAMPLES = int(os.environ.get('SAMPLES', '64'))
# the reef profile across the block, open ocean (left) to island (right): (x m, height m above mean sea level)
PROF = [(-40, -14), (-26, -13), (-17, -10), (-10, -5.5), (-5.5, -2.0), (-2.6, -0.5), (-1.2, -0.3), (1.5, -0.6), (6, -1.1), (11, -1.5),
        (15, -1.2), (18, -0.6), (20.5, -0.05), (22.5, 0.55), (25, 1.1), (28, 1.35), (40, 1.45)]
X0, X1, DEPTH, BOT = PROF[0][0], PROF[-1][0], 24.0, -17.0
SHORE = 20.6   # where the beach meets mean sea level

def zat(x):
    for (a, za), (b, zb) in zip(PROF, PROF[1:]):
        if a <= x <= b: return za + (zb - za) * (x - a) / (b - a)
    return PROF[-1][1]

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = SAMPLES; s.cycles.use_denoising = True
    s.render.film_transparent = True; s.render.resolution_x = RX; s.render.resolution_y = RY
    s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'
    s.view_settings.view_transform = 'Standard'; s.view_settings.exposure = float(os.environ.get('EXPO', '-0.35'))
    w = bpy.data.worlds.new('sky'); s.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.5, 0.66, 0.9, 1); bg.inputs[1].default_value = 0.55
    return s

def ground_mat():
    # the top of the block: sand and coral under water, sand then green on the island; the front cut face: layers of
    # reef limestone and sand, darker with depth
    m = bpy.data.materials.new('ground'); m.use_nodes = True; nt = m.node_tree; p = nt.nodes['Principled BSDF']
    geo = nt.nodes.new('ShaderNodeNewGeometry'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(geo.outputs['Position'], sep.inputs[0])
    nrm = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(geo.outputs['Normal'], nrm.inputs[0])
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 0.45; nz.inputs['Detail'].default_value = 8
    nt.links.new(geo.outputs['Position'], nz.inputs['Vector'])
    # height ramp for the top
    zt = nt.nodes.new('ShaderNodeMath'); zt.operation = 'ADD'; nt.links.new(sep.outputs['Z'], zt.inputs[0])
    nzm = nt.nodes.new('ShaderNodeMath'); nzm.operation = 'MULTIPLY_ADD'; nzm.inputs[1].default_value = 0.9; nzm.inputs[2].default_value = -0.45
    nt.links.new(nz.outputs['Fac'], nzm.inputs[0]); nt.links.new(nzm.outputs[0], zt.inputs[1])
    top = nt.nodes.new('ShaderNodeMapRange'); top.inputs['From Min'].default_value = -14; top.inputs['From Max'].default_value = 1.6
    nt.links.new(zt.outputs[0], top.inputs['Value'])
    rt = nt.nodes.new('ShaderNodeValToRGB'); E = rt.color_ramp.elements
    E[0].position = 0.0; E[0].color = (0.10, 0.20, 0.22, 1)                         # deep reef slope
    E[1].position = 0.55; E[1].color = (0.45, 0.42, 0.33, 1)                       # coral on the upper slope
    for pos, c in ((0.78, (0.62, 0.50, 0.38, 1)), (0.86, (0.80, 0.74, 0.58, 1)), (0.905, (0.88, 0.82, 0.66, 1)), (0.93, (0.92, 0.86, 0.70, 1)), (0.955, (0.30, 0.42, 0.16, 1)), (1.0, (0.16, 0.30, 0.09, 1))):
        e = rt.color_ramp.elements.new(pos); e.color = c
    nt.links.new(top.outputs['Result'], rt.inputs['Fac'])
    # layers on the cut face
    wv = nt.nodes.new('ShaderNodeTexWave'); wv.bands_direction = 'Z'; wv.inputs['Scale'].default_value = 0.2; wv.inputs['Distortion'].default_value = 4; wv.inputs['Detail'].default_value = 3
    nt.links.new(geo.outputs['Position'], wv.inputs['Vector'])
    rf = nt.nodes.new('ShaderNodeValToRGB'); F = rf.color_ramp.elements
    F[0].position = 0.0; F[0].color = (0.36, 0.29, 0.21, 1); F[1].position = 1.0; F[1].color = (0.80, 0.70, 0.52, 1)
    e = rf.color_ramp.elements.new(0.55); e.color = (0.58, 0.50, 0.38, 1)
    nt.links.new(wv.outputs['Fac'], rf.inputs['Fac'])
    dk = nt.nodes.new('ShaderNodeMapRange'); dk.inputs['From Min'].default_value = -17; dk.inputs['From Max'].default_value = 1.5; dk.inputs['To Min'].default_value = 0.45; dk.inputs['To Max'].default_value = 1.0
    nt.links.new(sep.outputs['Z'], dk.inputs['Value'])
    fc = nt.nodes.new('ShaderNodeMix'); fc.data_type = 'RGBA'; fc.blend_type = 'MULTIPLY'; fc.inputs['Factor'].default_value = 1.0
    nt.links.new(rf.outputs['Color'], fc.inputs[6]); nt.links.new(dk.outputs['Result'], fc.inputs[7])
    # front face (normal pointing to -y) gets the layers, the rest the top colours
    isf = nt.nodes.new('ShaderNodeMath'); isf.operation = 'LESS_THAN'; isf.inputs[1].default_value = -0.7; nt.links.new(nrm.outputs['Y'], isf.inputs[0])
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'
    nt.links.new(isf.outputs[0], mx.inputs['Factor']); nt.links.new(rt.outputs['Color'], mx.inputs[6]); nt.links.new(fc.outputs[2], mx.inputs[7])
    nt.links.new(mx.outputs[2], p.inputs['Base Color']); p.inputs['Roughness'].default_value = 0.92
    bmp = nt.nodes.new('ShaderNodeBump'); bmp.inputs['Strength'].default_value = 0.35; nt.links.new(nz.outputs['Fac'], bmp.inputs['Height']); nt.links.new(bmp.outputs['Normal'], p.inputs['Normal'])
    return m

def block():
    bm = bmesh.new(); xs = []
    x = X0
    while x < X1 + 1e-6: xs.append(x); x += 0.5
    ny = 24
    top = [[bm.verts.new((x, DEPTH * j / ny, zat(x) + (0.18 * math.sin(x * .9 + j * 1.3) * (1 if zat(x) < -0.6 else 0)))) for x in xs] for j in range(ny + 1)]
    for j in range(ny):
        for i in range(len(xs) - 1): bm.faces.new((top[j][i], top[j][i + 1], top[j + 1][i + 1], top[j + 1][i]))
    # the front cut face (y = 0), the left and right ends, the bottom
    fb = [bm.verts.new((x, 0, BOT)) for x in xs]
    for i in range(len(xs) - 1): bm.faces.new((fb[i], fb[i + 1], top[0][i + 1], top[0][i]))
    bb = [bm.verts.new((x, DEPTH, BOT)) for x in xs]
    for i in range(len(xs) - 1): bm.faces.new((bb[i + 1], bb[i], top[ny][i], top[ny][i + 1]))
    lb = [bm.verts.new((X0, DEPTH * j / ny, BOT)) for j in range(ny + 1)]; rb = [bm.verts.new((X1, DEPTH * j / ny, BOT)) for j in range(ny + 1)]
    lb[0] = fb[0]; lb[-1] = bb[0]; rb[0] = fb[-1]; rb[-1] = bb[-1]
    for j in range(ny):
        bm.faces.new((lb[j + 1], lb[j], top[j][0], top[j + 1][0])); bm.faces.new((rb[j], rb[j + 1], top[j + 1][-1], top[j][-1]))
    bm.faces.new((fb[-1], fb[0], bb[0], bb[-1]))
    bm.normal_update(); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('reef'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('reef', me); bpy.context.collection.objects.link(ob); me.materials.append(ground_mat())
    for f in me.polygons: f.use_smooth = False
    return ob

def house(x, y, rot, w, d, h, col):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, zat(x) + h / 2)); b = bpy.context.active_object; b.scale = (w, d, h); b.rotation_euler = (0, 0, rot)
    b.data.materials.append(mat('wall', col, 0.85))
    bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=max(w, d) * .78, depth=h * .55, location=(x, y, zat(x) + h + h * .27), rotation=(0, 0, rot + math.pi / 4))
    r = bpy.context.active_object; r.scale = (w / max(w, d), d / max(w, d), 1); r.data.materials.append(mat('roof', (0.55, 0.18, 0.12), 0.7))

def corals():   # coral heads on the reef crest and in the lagoon, seen through the water
    cols = [(0.62, 0.32, 0.36), (0.72, 0.55, 0.28), (0.40, 0.52, 0.42), (0.55, 0.42, 0.60), (0.78, 0.70, 0.52)]
    tex = bpy.data.textures.new('coral', 'CLOUDS'); tex.noise_scale = 0.25
    ms = [mat('coral%d' % i, c, 0.9) for i, c in enumerate(cols)]
    for k in range(70):
        x = random.uniform(-7, 14) if k < 55 else random.uniform(-14, -7); y = random.uniform(0.6, DEPTH - 0.6); r = random.uniform(0.25, 0.75) * (0.7 if x < -7 else 1)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=r, location=(x, y, min(zat(x) + r * 0.1, -0.2 - r * 0.6))); ob = bpy.context.active_object
        ob.scale = (1, 1, random.uniform(.45, .7)); dm = ob.modifiers.new('d', 'DISPLACE'); dm.texture = tex; dm.strength = r * .5
        ob.data.materials.append(random.choice(ms))

def place(fn, seed, x, y, s=1.0):
    before = set(bpy.data.objects); fn(seed); new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.parent is None: o.location = Vector(o.location) * s + Vector((x, y, zat(x) - 0.1)); o.scale = (s, s, s)

def rig(s):
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); s.collection.objects.link(cam); s.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = float(os.environ.get('OSCALE', '88'))
    el, az = math.radians(float(os.environ.get('EL', '22'))), math.radians(float(os.environ.get('AZ', '-8')))
    cam.rotation_euler = Euler((math.radians(90) - el, 0, az), 'XYZ')
    fwd = cam.rotation_euler.to_matrix() @ Vector((0, 0, -1)); tgt = Vector((float(os.environ.get('TX', '0')), DEPTH * .45, float(os.environ.get('TZ', '-3'))))
    cam.location = tgt - fwd * 120
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); s.collection.objects.link(sun)
    sun.data.energy = 4.2; sun.data.angle = math.radians(2.5); sun.data.color = (1.0, 0.96, 0.88)
    sun.rotation_euler = (math.radians(42), math.radians(-34), math.radians(-30))
    return cam

def scene():
    s = reset(); block(); random.seed(7); corals()
    for k, (x, y, sc) in enumerate([(24.5, 3.5, .9), (27, 9, 1.0), (25.5, 15, .95), (29.5, 5.5, 1.05), (31, 19, .9), (34, 11, 1.0), (23.3, 20.5, .85), (36.5, 4, .95), (33, 1.8, .9)]):
        place(palm, 5 + k * 12, x, y, sc)
    place(tree, 61, 37.5, 17, 1.0); place(tree, 73, 30, 13.5, .9)
    house(33.5, 7.5, .1, 3.2, 2.4, 2.4, (0.93, 0.91, 0.86)); house(37.5, 12.5, -.08, 2.8, 3.4, 2.6, (0.86, 0.9, 0.93)); house(35, 21, .05, 3.4, 2.4, 2.4, (0.94, 0.88, 0.8))
    return s, rig(s)

s, cam = scene(); bpy.context.view_layer.update()
P = lambda v: (lambda q: [round(q.x, 5), round(1 - q.y, 5)])(world_to_camera_view(s, cam, Vector(v)))
o, ex, ey, ez = P((0, 0, 0)), P((1, 0, 0)), P((0, 1, 0)), P((0, 0, 1))
json.dump({'w': RX, 'h': RY, 'o': o, 'ex': [ex[0] - o[0], ex[1] - o[1]], 'ey': [ey[0] - o[0], ey[1] - o[1]], 'ez': [ez[0] - o[0], ez[1] - o[1]],
           'x0': X0, 'x1': X1, 'depth': DEPTH, 'bot': BOT, 'shore': SHORE, 'crest': -1.8, 'prof': PROF}, open(out + 'shore.json', 'w'))
if os.environ.get('PASS', 'both') in ('both', 'base'):
    s.render.filepath = out + 'shore.png'; bpy.ops.render.render(write_still=True); print('RENDERED shore', flush=True)
if os.environ.get('PASS', 'both') in ('both', 'front'):
    # the sea as a holdout: everything behind or under the water line goes transparent, leaving what stands in front
    bpy.ops.mesh.primitive_cube_add(size=1); h = bpy.context.active_object
    h.scale = (SHORE + 0.2 - X0 + 2, DEPTH + 0.04, 0.05 - BOT + 1); h.location = ((X0 - 2 + SHORE + 0.2) / 2, DEPTH / 2 - 0.02, (0.05 + BOT - 1) / 2)
    hm = bpy.data.materials.new('hold'); hm.use_nodes = True; nt = hm.node_tree
    for nd in list(nt.nodes): nt.nodes.remove(nd)
    ho = nt.nodes.new('ShaderNodeHoldout'); oo = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(ho.outputs[0], oo.inputs['Surface']); h.data.materials.append(hm)
    s.render.filepath = out + 'shore_front.png'; bpy.ops.render.render(write_still=True); print('RENDERED front', flush=True)
