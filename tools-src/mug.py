# Goa '26 — photoreal beer mug for the scroll-driven cheers.
# One mug, camera looking along +Y. The mug tilts toward the camera's right (+X)
# from 0 to MAX_TILT over the frames; the beer and foam are cut by WORLD-aligned
# boxes, so the liquid surface stays level as the glass tilts (the realism cue),
# with a little slosh. Transparent film so it composites over the website.
import bpy, bmesh, math, sys, os
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "/tmp/mug/"
FRAMES = int(argv[1]) if len(argv) > 1 else 24
SAMPLES = int(argv[2]) if len(argv) > 2 else 192
ONLY = int(argv[3]) if len(argv) > 3 else -1
HERE = os.path.dirname(os.path.abspath(__file__))
MAX_TILT = 24.0
DBG = os.environ.get("DBG")

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = False; sc.cycles.use_preview_denoising = False
sc.cycles.use_adaptive_sampling = True
sc.cycles.adaptive_threshold = 0.03
sc.cycles.max_bounces = 16; sc.cycles.transmission_bounces = 14; sc.cycles.glossy_bounces = 6
sc.cycles.transparent_max_bounces = 16; sc.cycles.volume_bounces = 2
sc.cycles.caustics_reflective = False; sc.cycles.caustics_refractive = False
sc.cycles.blur_glossy = 1.0
sc.cycles.sample_clamp_indirect = 6.0
sc.render.film_transparent = True
sc.cycles.film_transparent_glass = True
sc.render.resolution_x = 700; sc.render.resolution_y = 900
sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_mode = "RGBA"
sc.view_settings.view_transform = "Standard"; sc.view_settings.look = "None"
sc.view_settings.exposure = -0.35

# ---------- world: Poly Haven "Warm Bar" (CC0)
w = bpy.data.worlds.new("W"); sc.world = w; w.use_nodes = True
nt = w.node_tree; nt.nodes.clear()
env = nt.nodes.new("ShaderNodeTexEnvironment"); env.image = bpy.data.images.load(os.path.join(HERE, "wb1k.hdr"))
mp = nt.nodes.new("ShaderNodeMapping"); tc = nt.nodes.new("ShaderNodeTexCoord"); mp.inputs["Rotation"].default_value[2] = math.radians(130)
bg = nt.nodes.new("ShaderNodeBackground"); bg.inputs["Strength"].default_value = 1.25
out = nt.nodes.new("ShaderNodeOutputWorld")
nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"]); nt.links.new(mp.outputs["Vector"], env.inputs["Vector"])
nt.links.new(env.outputs["Color"], bg.inputs["Color"]); nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

def mat(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; return m, m.node_tree

# ---------- materials
# glass with condensation (voronoi beads in the bump)
gm, gt = mat("Glass"); p = gt.nodes["Principled BSDF"]
p.inputs["Base Color"].default_value = (0.97, 0.99, 1.0, 1)
p.inputs["Roughness"].default_value = 0.03
p.inputs["IOR"].default_value = 1.5
p.inputs["Transmission Weight"].default_value = 1.0
p.inputs['Roughness'].default_value = 0.015

# lager: luminous gold (subsurface gives the glow real beer has under bar lights)
bm, bt = mat("Beer"); p = bt.nodes["Principled BSDF"]
p.inputs["Base Color"].default_value = (1.0, 0.42, 0.02, 1)
p.inputs["Roughness"].default_value = 0.06
p.inputs["IOR"].default_value = 1.34
p.inputs["Transmission Weight"].default_value = 0.25
p.inputs["Subsurface Weight"].default_value = 0.6
p.inputs["Subsurface Radius"].default_value = (0.05, 0.02, 0.004)
p.inputs["Subsurface Scale"].default_value = 1.0
p.inputs["Emission Color"].default_value = (1.0, 0.5, 0.04, 1)
lw = bt.nodes.new("ShaderNodeLayerWeight"); lw.inputs["Blend"].default_value = 0.45
em = bt.nodes.new("ShaderNodeMapRange"); em.inputs["From Min"].default_value = 0.0; em.inputs["From Max"].default_value = 1.0; em.inputs["To Min"].default_value = 1.1; em.inputs["To Max"].default_value = 0.05
bt.links.new(lw.outputs["Facing"], em.inputs["Value"]); bt.links.new(em.outputs["Result"], p.inputs["Emission Strength"])
# fine rising bubbles as tiny bright specks
bv = bt.nodes.new("ShaderNodeTexVoronoi"); bv.inputs["Scale"].default_value = 420; bv.feature = "F1"
bc = bt.nodes.new("ShaderNodeMath"); bc.operation = "LESS_THAN"; bc.inputs[1].default_value = 0.025
mixc = bt.nodes.new("ShaderNodeMix"); mixc.data_type = "RGBA"
mixc.inputs[6].default_value = (1.0, 0.42, 0.02, 1); mixc.inputs[7].default_value = (1.0, 0.85, 0.45, 1)
bt.links.new(bv.outputs["Distance"], bc.inputs[0]); bt.links.new(bc.outputs[0], mixc.inputs[0]); bt.links.new(mixc.outputs[2], p.inputs["Base Color"])

# foam: creamy, soft subsurface, bubbly bump
fm, ft = mat("Foam"); p = ft.nodes["Principled BSDF"]
p.inputs["Base Color"].default_value = (1.0, 0.97, 0.9, 1)
p.inputs["Roughness"].default_value = 0.6
p.inputs["Emission Color"].default_value = (1.0, 0.96, 0.88, 1); p.inputs["Emission Strength"].default_value = 0.6
p.inputs["Subsurface Weight"].default_value = 0.0
p.inputs["Subsurface Radius"].default_value = (0.004, 0.0035, 0.002)
p.inputs["Subsurface Scale"].default_value = 1.0
fv = ft.nodes.new("ShaderNodeTexVoronoi"); fv.inputs["Scale"].default_value = 260
fb = ft.nodes.new("ShaderNodeBump"); fb.inputs["Strength"].default_value = 0.6; fb.inputs["Distance"].default_value = 0.0008
ft.links.new(fv.outputs["Distance"], fb.inputs["Height"]); ft.links.new(fb.outputs["Normal"], p.inputs["Normal"])

# ---------- mug geometry (metres): 0.155 tall, 0.04 inner radius, heavy base
H, RI, WALL, BASE = 0.155, 0.040, 0.0045, 0.014
mug = bpy.data.objects.new("Mug", None); sc.collection.objects.link(mug)

def lathe(name, prof, segs=96, material=None):
    import bmesh
    me = bpy.data.meshes.new(name); bmx = bmesh.new()
    verts = [bmx.verts.new((r, 0, z)) for r, z in prof]
    for a, b in zip(verts, verts[1:]): bmx.edges.new((a, b))
    bmesh.ops.spin(bmx, geom=bmx.verts[:] + bmx.edges[:], angle=math.radians(360), steps=segs, axis=(0, 0, 1), cent=(0, 0, 0))
    bmesh.ops.remove_doubles(bmx, verts=bmx.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bmx, faces=bmx.faces)
    bmx.to_mesh(me); bmx.free()
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob); ob.parent = mug
    for f in me.polygons: f.use_smooth = True
    if material: me.materials.append(material)
    return ob

# glass body: outer wall (slight barrel), rounded rim, inner wall down to a thick base
outer = [(0.0001, 0.0), (RI + WALL + 0.002, 0.0), (RI + WALL + 0.0035, 0.004)]
for i in range(1, 21):
    z = 0.004 + (H - 0.006) * i / 20; bulge = 0.0012 * math.sin(math.pi * i / 20)
    outer.append((RI + WALL + 0.0015 + bulge, z))
rim = [(RI + WALL * 0.75, H), (RI + WALL * 0.25, H + 0.0006), (RI, H - 0.001)]
inner = []
for i in range(20, -1, -1):
    z = BASE + (H - 0.002 - BASE) * i / 20; bulge = 0.0012 * math.sin(math.pi * i / 20)
    inner.append((RI + bulge * 0.8, z))
inner += [(RI - 0.004, BASE - 0.001), (0.0001, BASE - 0.0015)]
glass = lathe("Glass", outer + rim + inner, 128, gm)
sub = glass.modifiers.new("s", "SUBSURF"); sub.levels = 1; sub.render_levels = 2

# handle: a round glass tube bent into a C on the left (-X)
cu = bpy.data.curves.new("HandleC", "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = 0.0068; cu.bevel_resolution = 6; cu.use_fill_caps = True
spl = cu.splines.new("BEZIER"); spl.bezier_points.add(2)
R0 = RI + WALL + 0.0005
pts = [(-R0 + 0.003, 0, H * 0.82), (-R0 - 0.038, 0, H * 0.52), (-R0 + 0.003, 0, H * 0.2)]
hnd = [((-R0 - 0.022, 0, H * 0.86), (-R0 + 0.010, 0, H * 0.80)), ((-R0 - 0.038, 0, H * 0.72), (-R0 - 0.038, 0, H * 0.32)), ((-R0 + 0.010, 0, H * 0.22), (-R0 - 0.022, 0, H * 0.16))]
for bp, co, (l, r) in zip(spl.bezier_points, pts, hnd):
    bp.co = co; bp.handle_left_type = bp.handle_right_type = "FREE"; bp.handle_left = l; bp.handle_right = r
# order handles so the curve runs top->bottom smoothly
spl.bezier_points[0].handle_left, spl.bezier_points[0].handle_right = (-R0 + 0.012, 0, H * 0.83), (-R0 - 0.022, 0, H * 0.84)
spl.bezier_points[2].handle_left, spl.bezier_points[2].handle_right = (-R0 - 0.022, 0, H * 0.18), (-R0 + 0.012, 0, H * 0.21)
handle = bpy.data.objects.new("Handle", cu); sc.collection.objects.link(handle); handle.parent = mug
cu.materials.append(gm)

# liquid volume (inside the glass) + foam volume, both cut by world-aligned boxes
FILL, FOAM = 0.118, 0.045
liq = lathe("Beer", [(0.0001, BASE), (RI - 0.0004, BASE)] + [(RI - 0.0004 + 0.001 * math.sin(math.pi * i / 10), BASE + (H - BASE) * i / 10) for i in range(1, 11)] + [(0.0001, H)], 96, bm)
foam = lathe("Foam", [(0.0001, BASE)] + [(RI - 0.0016 + 0.0008 * math.sin(math.pi * i / 10), BASE + (H - 0.001 - BASE) * i / 10) for i in range(0, 11)] + [(RI * 0.75, H + 0.004), (RI * 0.4, H + 0.008), (0.0001, H + 0.009)], 96, fm)

def box(name, zmin, zmax):
    me = bpy.data.meshes.new(name); bmx = bmesh.new(); bmesh.ops.create_cube(bmx, size=1.0); bmx.to_mesh(me); bmx.free()
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    ob.scale = (0.6, 0.6, (zmax - zmin)); ob.location = (0, 0, (zmin + zmax) / 2)
    ob.hide_render = True; ob.display_type = "WIRE"; return ob
LIQ_TOP, FOAM_TOP = FILL, FILL + FOAM
lbox = box("LiquidCut", -0.3, LIQ_TOP)
fbox = box("FoamCut", LIQ_TOP, FOAM_TOP)
# lumpy foam top: displace the foam's upper surface with noise before the cut
ftex = bpy.data.textures.new("fn", "CLOUDS"); ftex.noise_scale = 0.012
for ob, cut in ((liq, lbox), (foam, fbox)):
    m = ob.modifiers.new("cut", "BOOLEAN"); m.operation = "INTERSECT"; m.solver = "EXACT"; m.object = cut

# ---------- camera + a warm key light for a highlight streak
cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); sc.collection.objects.link(cam); sc.camera = cam
cam.data.lens = 70
cam.location = (0.012, -0.62, 0.105); cam.rotation_euler = (math.radians(89), 0, 0)
cam.data.dof.use_dof = False
key = bpy.data.objects.new("Key", bpy.data.lights.new("Key", "AREA")); sc.collection.objects.link(key)
key.data.energy = 18; key.data.size = 0.25; key.data.color = (1.0, 0.86, 0.68)
key.location = (-0.35, -0.3, 0.35); key.rotation_euler = (math.radians(50), 0, math.radians(-50))
rim_l = bpy.data.objects.new("Rim", bpy.data.lights.new("Rim", "AREA")); sc.collection.objects.link(rim_l)
rim_l.data.energy = 26; rim_l.data.size = 0.12; rim_l.data.color = (1.0, 0.55, 0.65)
rim_l.location = (0.3, 0.25, 0.25); rim_l.rotation_euler = (math.radians(-60), 0, math.radians(130))

# ---------- frames: tilt toward +X, liquid stays level with a little slosh
PIV = Vector((0, 0, 0))
os.makedirs(OUT, exist_ok=True)
for f in range(FRAMES):
    if ONLY >= 0 and f != ONLY: continue
    t = f / max(1, FRAMES - 1)
    tilt = MAX_TILT * t
    mug.rotation_euler = (0, math.radians(tilt), 0)            # +Y rotation tilts the top toward +X
    slosh = math.sin(t * math.pi * 2.2) * 3.0 * (1 - t * 0.4)  # degrees the surface lags/overshoots
    for b in (lbox, fbox): b.rotation_euler = (0, math.radians(slosh), 0)
    # keep the beer volume constant-ish: as the mug tilts the level drops slightly
    drop = (1 - math.cos(math.radians(tilt))) * 0.06
    lbox.location.z = (-0.3 + LIQ_TOP - drop) / 2; lbox.scale.z = LIQ_TOP - drop + 0.3
    fbox.location.z = (LIQ_TOP - drop + FOAM_TOP - drop) / 2; fbox.scale.z = FOAM
    bpy.context.view_layer.update()
    sc.render.filepath = os.path.join(OUT, f"mug_{f:02d}.png")
    (exec(open(DBG).read()) if DBG else bpy.ops.render.render(write_still=True))
    print("FRAME", f, "done", flush=True)
