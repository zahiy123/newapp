"""
Pre-rendered exercise demos (owner 2026-12-29): a fixed demo camera, a clean studio background, Cycles on the GPU.
Runs on a COPY of coach_mpfb_v2_look.blend; the 302 clips are not changed (the copy is never saved).
The trainee setup the preview page does in three.js is rebuilt here with the same numbers:
  the stump (Shin ×0.45 along the bone, the foot gone), the crutch grip (the finger curl), the ball, the wheelchair.

  blender -b <copy>.blend --python blender/render_demo.py -- --demo squat|crutch_kick|wc_push --out <dir> [--still]
Frames are written as RGBA PNG (the floor is a shadow catcher); the background + the video are composed afterwards.
"""
import bpy, sys, math, os
from mathutils import Vector, Matrix
from bpy_extras import anim_utils

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
arg = lambda k, d=None: argv[argv.index(k) + 1] if k in argv else d
DEMO, OUT, STILL = arg("--demo", "squat"), arg("--out"), "--still" in argv
SAMPLES = int(arg("--samples", "96"))

DEMOS = {   # clip, trainee, camera azimuth (deg from the coach's front, + = his right side), elevation (deg), crutch grip
    "squat":       dict(clip="EX_squat",        stump=None, az=50,  el=8, grip=False, ball=False, chair=False),
    "crutch_kick": dict(clip="EX_amputeeKick",  stump="L",  az=40,  el=8, grip=True,  ball=True,  chair=False),
    "wc_push":     dict(clip="EX_wcPushSprint", stump=None, az=70,  el=10, grip=False, ball=False, chair=True),
}
D = DEMOS[DEMO]
sc = bpy.context.scene
rig = bpy.data.objects["Trainer_Rig"]
FWD = Vector((0, -1, 0)); RIGHT = Vector((-1, 0, 0))     # the coach faces -Y; his right is -X

# ---- the clip (a working copy of the action: only the fingers / the stump channels are taken out of the copy)
act = bpy.data.actions[D["clip"]].copy()
rig.animation_data.action = act
if act.slots: rig.animation_data.action_slot = act.slots[0]
cb = anim_utils.action_get_channelbag_for_slot(act, act.slots[0])
FING = ("index", "middle", "ring", "pinky", "thumb")
stump_bones = (f"Shin_{D['stump']}", f"Foot_{D['stump']}") if D["stump"] else ()
for fc in list(cb.fcurves):
    p = fc.data_path
    if not p.startswith('pose.bones["'): continue
    bn = p.split('"')[1]
    if bn.split("_")[0] in FING or (bn in stump_bones and p.endswith("scale")):
        cb.fcurves.remove(fc)
f0, f1 = (int(x) for x in act.frame_range)
sc.frame_start, sc.frame_end = f0, f1 - 1          # cyclic: the last frame = the first
sc.render.fps = 30

# the hand: the crutch grip or a relaxed rest (the page's FINGER_CURL / RELAX_CURL, about the bone's local X)
CURL = ({"01": 58, "02": 72, "03": 52}, {"01": 18, "02": 32, "03": 30}) if D["grip"] else ({"01": 16, "02": 22, "03": 16}, {"01": 8, "02": 12, "03": 10})
GRIP_SIGN = float(arg("--grip-sign", "-1"))   # Blender's bone X is the reverse of the glTF one the page curls about
for pb in rig.pose.bones:
    parts = pb.name.split("_")
    if parts[0] in FING and len(parts) >= 3:
        deg = (CURL[1] if parts[0] == "thumb" else CURL[0]).get(parts[1], 0) * GRIP_SIGN
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Matrix.Rotation(math.radians(deg), 4, "X").to_quaternion()
if D["stump"]:
    rig.pose.bones[f"Shin_{D['stump']}"].scale = (1, 0.45, 1)
    rig.pose.bones[f"Foot_{D['stump']}"].scale = (0.001, 0.001, 0.001)
# the shoe: coach_mpfb_v2_look moved the shoe's shin weights to the foot (no remnant at the stump) — on a HEALTHY leg
# that leaves the shoe's collar rigid, poking out of the jeans when the ankle bends. The v1 weights come back on every
# leg but the stump (the same mesh: the shoes' decimate is a modifier, the vertices are the same).
V1 = os.path.join(os.path.expanduser("~"), "OneDrive", "Desktop", "מאמן", "coach_mpfb_v1.blend")
split = {S: next((o for o in bpy.data.objects if o.type == "MESH" and "shoes" in o.name and o.name.endswith("_" + S)), None) for S in ("L", "R")}
if all(split.values()):   # the v3 coach: one shoe per side — the stump's shoe hides whole, the healthy one keeps its own weights
    for S, o in split.items(): o.hide_render = (S == D["stump"])
shoes = None if all(split.values()) else next((o for o in bpy.data.objects if o.type == "MESH" and "shoes" in o.name and o.parent == rig), None)
if shoes and os.path.exists(V1):
    with bpy.data.libraries.load(V1, link=False) as (src, dst):
        dst.meshes = [n for n in src.meshes if "shoes" in n]
    m1 = next((m for m in dst.meshes if m and len(m.vertices) == len(shoes.data.vertices)), None)
    o1 = bpy.data.objects.new("v1_shoes", m1) if m1 else None
    if o1:
        names = {g.index: g.name for g in o1.vertex_groups} if o1.vertex_groups else {}
        # a mesh carries its vertex weights; the group names live on the object — v1's groups are the same list, in order
        names = {i: g.name for i, g in enumerate(shoes.vertex_groups)}
        keep = (lambda x: (x > 0) != (D["stump"] == "L")) if D["stump"] else (lambda x: True)   # +X is the coach's left
        n = 0
        for v, v1 in zip(shoes.data.vertices, m1.vertices):
            if not keep(v.co.x): continue
            for g in list(v.groups): shoes.vertex_groups[g.group].remove([v.index])
            for g in v1.groups:
                nm = names.get(g.group)
                if nm: shoes.vertex_groups[nm].add([v.index], g.weight, "REPLACE")
            n += 1
        print("shoe: v1 weights back on", n, "vertices (the stump side keeps the foot-only weights)")
    else: print("shoe: v1 mesh not found — left as is")
for s in ("L", "R"):
    o = bpy.data.objects.get(f"Coach_Crutch_{s}")
    if o: o.hide_render = not D["grip"]

# ---- the look for an offline render: smooth joints, skin with light scattering, matte cloth, a brown iris
def mats(o): return [m for m in o.data.materials if m and m.use_nodes]
def bsdf(m): return next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
def setin(b, name, v):
    if name in b.inputs: b.inputs[name].default_value = v
for o in bpy.data.objects:
    if o.type != "MESH" or o.parent != rig or o.hide_render: continue
    n = o.name
    if any(k in n for k in ("male_generic", "casualsuit")):
        m = o.modifiers.new("demo_smooth", "SUBSURF"); m.levels = 0; m.render_levels = 1
    for m in mats(o):
        b = bsdf(m)
        if not b: continue
        if "male_generic" in n:
            setin(b, "Roughness", 0.52); setin(b, "Specular IOR Level", 0.42)
            setin(b, "Subsurface Weight", 0.18); setin(b, "Subsurface Radius", (1.0, 0.35, 0.2)); setin(b, "Subsurface Scale", 0.012)
        elif "casualsuit" in n:
            setin(b, "Roughness", 0.85); setin(b, "Sheen Weight", 0.25); setin(b, "Sheen Roughness", 0.6)
        elif "low-poly" in n:
            setin(b, "Roughness", 0.15); setin(b, "Coat Weight", 1.0); setin(b, "Coat Roughness", 0.03)
            tex = next((l.from_node for l in m.node_tree.links if l.to_socket == b.inputs["Base Color"]), None)
            if tex:   # the texture's iris is red → brown-hazel (the whites have no saturation, they stay)
                hsv = m.node_tree.nodes.new("ShaderNodeHueSaturation")
                hsv.inputs["Hue"].default_value = 0.56; hsv.inputs["Saturation"].default_value = 0.55
                m.node_tree.links.new(tex.outputs["Color"], hsv.inputs["Color"]); m.node_tree.links.new(hsv.outputs["Color"], b.inputs["Base Color"])
        elif "short0" in n or "eyebrow" in n:
            setin(b, "Roughness", 0.55 if "short0" in n else 0.9); setin(b, "Sheen Weight", 0.4 if "short0" in n else 0)
        elif "shoes" in n:
            setin(b, "Roughness", 0.5)

# ---- props: the ball (the kick) and the wheelchair (the page's geometry, three (x, y, z) → Blender (x, -z, y))
def mat(name, rgb, rough=0.6, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = bsdf(m)
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    return m
def link(o, m): o.data.materials.clear(); o.data.materials.append(m); return o
def pose_world(bone, f):
    sc.frame_set(f); return rig.matrix_world @ rig.pose.bones[bone].head

if D["ball"]:
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.11, segments=48, ring_count=24)
    ball = link(bpy.context.object, mat("demo_ball", (0.92, 0.92, 0.9), 0.45)); ball.name = "DemoBall"
    bpy.ops.object.shade_smooth()
    hit = f0 + round(0.5 * (f1 - f0))                          # contact_t = 0.5
    toe = pose_world("ball_r", hit) if "ball_r" in rig.pose.bones else pose_world("Foot_R", hit)
    p0 = Vector((toe.x, toe.y, 0.11)) + FWD * 0.17 - RIGHT * 0.06   # in front of the toe, inside the crutch tip
    for f in range(f0, f1 + 1):
        t = max(0.0, (f - hit) / 30.0)
        p = p0 + FWD * (7.0 * t) + Vector((0, 0, 2.2 * t - 4.9 * t * t)) if f > hit else p0
        if p.z < 0.11: p.z = 0.11
        ball.location = p; ball.keyframe_insert("location", frame=f)

if D["chair"]:
    dark, metal = mat("demo_chair", (0.09, 0.11, 0.15), 0.55, 0.2), mat("demo_metal", (0.75, 0.77, 0.8), 0.3, 1.0)
    root = bpy.data.objects.new("DemoChair", None); sc.collection.objects.link(root)
    def box(size, loc, m):
        bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object; o.scale = size; o.location = loc
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); o.parent = root; return link(o, m)
    def torus(R, r, loc, m):
        bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=64, minor_segments=12)
        o = bpy.context.object; o.rotation_euler = (0, math.pi / 2, 0); o.location = loc; bpy.ops.object.shade_smooth(); o.parent = root; return link(o, m)
    box((0.46, 0.44, 0.05), (0, -0.05, 0.47), dark); bk = box((0.44, 0.025, 0.36), (0, 0.19, 0.7), dark); bk.rotation_euler = (math.radians(-8), 0, 0); box((0.34, 0.14, 0.03), (0, -0.4, 0.06), dark)
    for x in (-0.29, 0.29):
        torus(0.28, 0.025, (x, 0.02, 0.3), metal); torus(0.06, 0.018, (x * 0.8, -0.36, 0.07), dark)
        bpy.ops.mesh.primitive_cylinder_add(radius=0.012, depth=0.5, location=(x, 0.02, 0.3)); sp = bpy.context.object
        sp.rotation_euler = (math.pi / 2, 0, 0); sp.parent = root; link(sp, metal)
    rest_root = rig.data.bones["Root"].matrix_local
    for f in range(f0, f1 + 1):
        sc.frame_set(f); pb = rig.pose.bones["Root"]; w = rig.matrix_world @ pb.matrix
        yaw = (pb.matrix @ rest_root.inverted()).to_euler().z
        root.location = (w.translation.x, w.translation.y, 0); root.rotation_euler = (0, 0, yaw)
        root.keyframe_insert("location", frame=f); root.keyframe_insert("rotation_euler", frame=f)

# ---- the demo camera: fixed, framed on the whole motion (every bone + the crutches + the chair over the clip)
pts = []
for f in range(f0, f1, max(1, (f1 - f0) // 16)):
    sc.frame_set(f); bpy.context.view_layer.update()
    pts += [rig.matrix_world @ pb.head for pb in rig.pose.bones] + [rig.matrix_world @ pb.tail for pb in rig.pose.bones if pb.name.startswith("Head")]
    for o in bpy.data.objects:
        if (o.name.startswith("Coach_Crutch") or o.parent and o.parent.name == "DemoChair") and not o.hide_render:
            pts += [o.matrix_world @ Vector(c) for c in o.bound_box]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), 0.0)); hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts) + 0.12))
ctr = (lo + hi) / 2
az, el = math.radians(D["az"]), math.radians(D["el"])
view = (FWD * math.cos(az) + RIGHT * math.sin(az)) * math.cos(el) + Vector((0, 0, math.sin(el)))
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 720, 900, 100
cam_d = bpy.data.cameras.new("DemoCam"); cam_d.lens = 50; cam_d.sensor_fit = "VERTICAL"; cam_d.sensor_height = 24
cam = bpy.data.objects.new("DemoCam", cam_d); sc.collection.objects.link(cam); sc.camera = cam
vfov = 2 * math.atan(12 / 50); hfov = 2 * math.atan(math.tan(vfov / 2) * 720 / 900)
h = hi.z - lo.z; w = max((hi - lo).x, (hi - lo).y) * 0.9
dist = max((h * 1.18 / 2) / math.tan(vfov / 2), (w * 1.25 / 2) / math.tan(hfov / 2)) + 0.4
cam.location = ctr + view * dist
cam.rotation_euler = (ctr - cam.location).to_track_quat("-Z", "Y").to_euler()

# ---- the studio: a key (warm, front-side), a fill (cool, the other side), a rim (behind), a shadow-catcher floor
def area(name, energy, size, color, vec, dist=4.0):
    l = bpy.data.lights.new(name, "AREA"); l.energy = energy; l.size = size; l.color = color
    o = bpy.data.objects.new(name, l); sc.collection.objects.link(o)
    o.location = ctr + vec.normalized() * dist; o.rotation_euler = (ctr - o.location).to_track_quat("-Z", "Y").to_euler()
side = (FWD.cross(Vector((0, 0, 1)))).normalized()
camdir = (view - Vector((0, 0, view.z))).normalized(); camside = camdir.cross(Vector((0, 0, 1)))
area("Key", 820, 2.2, (1.0, 0.95, 0.88), camdir + camside * 0.9 + Vector((0, 0, 0.9)))
area("Fill", 150, 3.0, (0.88, 0.93, 1.0), camdir - camside * 1.1 + Vector((0, 0, 0.35)))
area("Rim", 520, 1.6, (1.0, 1.0, 1.0), -camdir + camside * 0.3 + Vector((0, 0, 1.0)))
for o in bpy.data.objects:
    if o.type == "LIGHT" and o.name not in ("Key", "Fill", "Rim"): o.hide_render = True
bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0)); floor = bpy.context.object; floor.is_shadow_catcher = True
w_ = sc.world or bpy.data.worlds.new("W"); sc.world = w_; w_.use_nodes = True
bg = next(n for n in w_.node_tree.nodes if n.type == "BACKGROUND"); bg.inputs["Color"].default_value = (0.8, 0.82, 0.86, 1); bg.inputs["Strength"].default_value = 0.18

# ---- Cycles on the GPU
sc.render.engine = "CYCLES"
pr = bpy.context.preferences.addons["cycles"].preferences
for dev_type in ("OPTIX", "CUDA"):
    try:
        pr.compute_device_type = dev_type; pr.refresh_devices()
        for d in pr.devices: d.use = d.type == dev_type
        break
    except Exception: pass
sc.cycles.device = "GPU"; sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True
sc.render.film_transparent = True
vts = [i.identifier for i in type(sc.view_settings).bl_rna.properties["view_transform"].enum_items]
sc.view_settings.view_transform = "Khronos PBR Neutral" if "Khronos PBR Neutral" in vts else "AgX"
sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_mode = "RGBA"
os.makedirs(OUT, exist_ok=True)
if STILL:
    sc.frame_set(f0 + (f1 - f0) // 2 if not D["ball"] else f0 + round(0.5 * (f1 - f0)))
    sc.render.filepath = os.path.join(OUT, f"{DEMO}_still.png"); bpy.ops.render.render(write_still=True)
else:
    sc.render.filepath = os.path.join(OUT, DEMO, "f_"); bpy.ops.render.render(animation=True)
print("DEMO DONE", DEMO, f0, f1, "dist", round(dist, 2))
