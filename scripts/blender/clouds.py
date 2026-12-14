# Renders cloud sprites (RGBA WebP) for the ATMOS MV live channel with Blender (bpy), Cycles volumes.
import bpy, math, random, sys, os
out = sys.argv[-1] if sys.argv[-1].endswith('/') else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out/')
VARIANTS = [  # name, seed, kind
  ('cu1', 11, 'cu'), ('cu2', 23, 'cu'), ('cu3', 37, 'cu'), ('cu4', 51, 'cu'),
  ('cb1', 71, 'cb'), ('cb2', 89, 'cb'), ('cb3', 97, 'cb'),
  # round 4: loose fair-weather cloud for sunny stops: a few small, flat, broken puffs that fray into wisps
  ('fw1', 113, 'fw'), ('fw2', 127, 'fw'), ('fw3', 139, 'fw'), ('fw4', 151, 'fw')]
only = os.environ.get('ONLY')
RES = int(os.environ.get('RES', '512')); SAMPLES = int(os.environ.get('SAMPLES', '96'))

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = SAMPLES
    s.cycles.use_denoising = True
    s.cycles.volume_bounces = 6; s.cycles.max_bounces = 6; s.cycles.transparent_max_bounces = 8
    s.render.film_transparent = True
    s.render.resolution_x = RES; s.render.resolution_y = RES
    s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'
    s.view_settings.view_transform = 'Standard'; s.view_settings.exposure = float(os.environ.get('EXPO', '0.0'))
    s.render.threads_mode = 'AUTO'
    w = bpy.data.worlds.new('sky'); s.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.42, 0.58, 0.85, 1); bg.inputs[1].default_value = 0.9
    return s

def cloud(seed, kind):
    random.seed(seed)
    mb = bpy.data.metaballs.new('mb'); mb.resolution = 0.08; mb.render_resolution = 0.06; mb.threshold = 0.6
    ob = bpy.data.objects.new('mbo', mb); bpy.context.collection.objects.link(ob)
    if kind == 'cu':   # fair-weather cumulus: wide flat base, cauliflower top
        n = 70
        for i in range(n):
            a = random.uniform(0, 2*math.pi); r = random.uniform(0, 1.7)**0.9
            x, y = math.cos(a)*r, math.sin(a)*r*0.7
            top = max(0.0, 1.0 - (r/1.9)**2)
            z = 0.35 + random.uniform(0.6, 1.0)*1.25*top
            e = mb.elements.new(); e.co = (x, y, z); e.radius = random.uniform(0.38, 0.7)*(0.75+0.45*top)
        for i in range(6):   # the flat base
            e = mb.elements.new(); e.type = 'ELLIPSOID'; e.co = (random.uniform(-1, 1), random.uniform(-.5, .5), 0.3); e.radius = 1.0
            e.size_x, e.size_y, e.size_z = 1.2, 0.9, 0.18
    elif kind == 'fw':   # fair weather: three to five small flat puffs strung out side by side, not one ball
        k = random.randint(3, 5)
        for c in range(k):
            cx = -1.8 + 3.6 * (c + random.uniform(.15, .85)) / k; cy = random.uniform(-.35, .35); sc = random.uniform(.55, 1.0)
            for i in range(14):
                a = random.uniform(0, 2*math.pi); r = random.uniform(0, 0.75)*sc
                top = max(0.0, 1.0 - (r/(0.8*sc))**2)
                e = mb.elements.new(); e.co = (cx + math.cos(a)*r*1.3, cy + math.sin(a)*r*0.7, 0.3 + random.uniform(.2, .6)*top*sc)
                e.radius = random.uniform(0.22, 0.42)*sc*(0.8+0.4*top)
            e = mb.elements.new(); e.type = 'ELLIPSOID'; e.co = (cx, cy, 0.28); e.radius = 0.7*sc; e.size_x, e.size_y, e.size_z = 1.3, 0.8, 0.16
    else:              # cumulonimbus: tall tower, spreading anvil
        for i in range(90):
            h = random.uniform(0, 1); r = random.uniform(0, 1.0 + 0.35*h)
            a = random.uniform(0, 2*math.pi)
            e = mb.elements.new(); e.co = (math.cos(a)*r, math.sin(a)*r*0.8, 0.35 + h*2.9); e.radius = random.uniform(0.55, 0.75)
        for i in range(40):
            a = random.uniform(0, 2*math.pi); r = random.uniform(0.0, 2.0)
            e = mb.elements.new(); e.co = (math.cos(a)*r*1.1, math.sin(a)*r*0.55, 3.15 + random.uniform(0, .35) - 0.12*r); e.radius = random.uniform(0.6, 0.8)
        for i in range(8):
            e = mb.elements.new(); e.type = 'ELLIPSOID'; e.co = (random.uniform(-1.4, 1.4), random.uniform(-.6, .6), 0.3); e.radius = 1.1
            e.size_x, e.size_y, e.size_z = 1.3, 1.0, 0.2
    bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    bpy.ops.object.convert(target='MESH'); mesh = bpy.context.active_object
    # mesh -> volume, then a cloud-texture displacement for soft billowy edges
    bpy.ops.object.volume_add(location=(0, 0, 0)); vol = bpy.context.active_object
    m = vol.modifiers.new('m2v', 'MESH_TO_VOLUME'); m.object = mesh; m.resolution_mode = 'VOXEL_SIZE'; m.voxel_size = 0.035; m.interior_band_width = 0.12; m.density = 1.0
    tex = bpy.data.textures.new('cl', 'CLOUDS'); tex.noise_scale = 0.22; tex.noise_depth = 4; tex.noise_basis = 'BLENDER_ORIGINAL'
    d = vol.modifiers.new('disp', 'VOLUME_DISPLACE'); d.texture = tex; d.strength = 0.3; d.texture_mid_level = (0.5, 0.5, 0.5)
    if kind == 'fw': d.strength = 0.42
    t2 = bpy.data.textures.new('cl2', 'CLOUDS'); t2.noise_scale = 0.07; t2.noise_depth = 2
    d2 = vol.modifiers.new('disp2', 'VOLUME_DISPLACE'); d2.texture = t2; d2.strength = 0.07; d2.texture_mid_level = (0.5, 0.5, 0.5)
    mesh.hide_render = True; mesh.hide_viewport = True
    mat = bpy.data.materials.new('cloud'); mat.use_nodes = True; nt = mat.node_tree
    for nd in list(nt.nodes): nt.nodes.remove(nd)
    pv = nt.nodes.new('ShaderNodeVolumePrincipled'); outn = nt.nodes.new('ShaderNodeOutputMaterial')
    # Soft, feathered edges (round 3): a thinner volume, broken up by 3D noise that eats the outer layer of the
    # shape, so the edge frays into wisps instead of ending on a hard 'plastic' surface.
    pv.inputs['Density'].default_value = 1.0
    pv.inputs['Anisotropy'].default_value = 0.45
    pv.inputs['Color'].default_value = (1, 1, 1, 1) if kind != 'cb' else (0.86, 0.88, 0.92, 1)
    att = nt.nodes.new('ShaderNodeAttribute'); att.attribute_name = 'density'; att.attribute_type = 'GEOMETRY'
    tc = nt.nodes.new('ShaderNodeTexCoord')
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 2.2; nz.inputs['Detail'].default_value = 12.0; nz.inputs['Roughness'].default_value = 0.62
    nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
    ramp = nt.nodes.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position = 0.34; ramp.color_ramp.elements[1].position = 0.62
    if kind == 'fw':   # eaten away much more by the noise, so the puffs are loose and see-through at the edges
        nz.inputs['Scale'].default_value = 3.4; nz.inputs['Roughness'].default_value = 0.7
        ramp.color_ramp.elements[0].position = 0.44; ramp.color_ramp.elements[1].position = 0.74
    nt.links.new(nz.outputs['Fac'], ramp.inputs['Fac'])
    m1 = nt.nodes.new('ShaderNodeMath'); m1.operation = 'MULTIPLY'
    nt.links.new(att.outputs['Fac'], m1.inputs[0]); nt.links.new(ramp.outputs['Color'], m1.inputs[1])
    m2 = nt.nodes.new('ShaderNodeMath'); m2.operation = 'MULTIPLY'; m2.inputs[1].default_value = float(os.environ.get('DEN', '28')) if kind == 'cu' else float(os.environ.get('DENF', '22')) if kind == 'fw' else float(os.environ.get('DENB', '45'))
    nt.links.new(m1.outputs[0], m2.inputs[0]); nt.links.new(m2.outputs[0], pv.inputs['Density'])
    nt.links.new(pv.outputs['Volume'], outn.inputs['Volume'])
    vol.data.materials.append(mat)
    return vol, (3.4 if kind == 'cb' else 0.9 if kind == 'fw' else 1.4)

def rig(cz, kind):
    s = bpy.context.scene
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); s.collection.objects.link(cam); s.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 5.0 if kind in ('cu', 'fw') else 7.4
    el = math.radians(28); dist = 20
    cam.location = (0, -dist*math.cos(el), cz + dist*math.sin(el)); cam.rotation_euler = (math.radians(90) - el, 0, 0)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); s.collection.objects.link(sun)
    sun.data.energy = 7.0 if kind == 'cb' else 9.0
    if kind == 'cb': s.world.node_tree.nodes['Background'].inputs[1].default_value = 0.3; sun.data.angle = math.radians(2)
    sun.rotation_euler = (math.radians(18 if kind == 'cb' else 30), math.radians(-28), math.radians(20)); sun.data.color = (1.0, 0.97, 0.9)

for name, seed, kind in VARIANTS:
    if only and name not in only.split(','): continue
    s = reset(); vol, cz = cloud(seed, kind); rig(cz, kind)
    s.render.filepath = out + name + '.png'
    bpy.ops.render.render(write_still=True)
    print('RENDERED', name, flush=True)
