"""
The coach's LOOK, rendered like the owner's reference photo (2026-12-29): a gray studio, a portrait camera, Cycles on the GPU.
Runs on coach_mpfb_v3_photo.blend (never saved). No clip is used: the poses are set directly on the bones.

  blender -b coach_mpfb_v3_photo.blend --python blender/render_look.py -- --out <dir> --shot photo|front|34|side|back|face|hand|turn [--samples N]
"""
import bpy, sys, math, os
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
arg = lambda k, d=None: argv[argv.index(k) + 1] if k in argv else d
OUT, SHOT, SAMPLES = arg("--out"), arg("--shot", "photo"), int(arg("--samples", "96"))
sc = bpy.context.scene; vl = bpy.context.view_layer
rig = bpy.data.objects["Trainer_Rig"]
if rig.animation_data: rig.animation_data.action = None
for pb in rig.pose.bones:
    pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
vl.update()
for o in bpy.data.objects:
    if o.name.startswith("Coach_Crutch"): o.hide_render = True
FWD, UP = Vector((0, -1, 0)), Vector((0, 0, 1))
SIDE = {"L": Vector((1, 0, 0)), "R": Vector((-1, 0, 0))}      # the coach faces -Y: his left is +X

def aim(name, d):
    """Turn a bone (armature space = world, the rig is at the origin) so it points along d, the smallest rotation."""
    pb = rig.pose.bones[name]; vl.update(); M = pb.matrix.copy()
    cur = (M.to_3x3() @ Vector((0, 1, 0))).normalized()
    R = cur.rotation_difference(d.normalized()).to_matrix().to_4x4()
    pb.matrix = Matrix.Translation(M.translation) @ R @ Matrix.Translation(-M.translation) @ M; vl.update()
def twist(name, axis, ang):
    pb = rig.pose.bones[name]; vl.update(); M = pb.matrix.copy()
    R = Matrix.Rotation(ang, 4, axis.normalized())
    pb.matrix = Matrix.Translation(M.translation) @ R @ Matrix.Translation(-M.translation) @ M; vl.update()
def palm_normal(S):
    """The palm's normal: the cross of the hand's direction and the knuckle line (index → pinky), toward the palm side."""
    vl.update(); P = lambda n: rig.pose.bones[n].head.copy()
    s = S.lower(); w = P(f"Hand_{S}"); k = (P(f"index_01_{s}") + P(f"pinky_01_{s}")) / 2
    across = P(f"index_01_{s}") - P(f"pinky_01_{s}"); along = k - w
    n = along.cross(across).normalized()
    return n if S == "R" else -n

if SHOT in ("photo", "face", "hand"):   # the reference photo: the arms raised and open, the palms to the front, the fingers spread
    for S in ("L", "R"):   # the collarbone lifts with a raised arm (scapulohumeral rhythm): the sleeve top folds less
        # the open display pose: the arms out and down (~40° from the body — a raised arm folds this shirt's sleeve)
        aim(f"UpperArm_{S}", SIDE[S] * 0.72 - UP + FWD * 0.06)
        aim(f"Forearm_{S}", SIDE[S] * 0.8 - UP + FWD * 0.12)
        aim(f"Hand_{S}", SIDE[S] * 0.85 - UP + FWD * 0.1)
        arm = rig.pose.bones[f"Forearm_{S}"].matrix.to_3x3() @ Vector((0, 1, 0))
        n = palm_normal(S); want = FWD - arm * FWD.dot(arm); n2 = n - arm * n.dot(arm)
        ang = n2.angle(want); sgn = 1 if arm.dot(n2.cross(want)) > 0 else -1
        # (no palm twist: a 90° forearm roll wrings this mesh's upper arm — the palms face the thighs, the natural way)
        s = S.lower()
        for f, spread in (("index", -9), ("middle", -2), ("ring", 5), ("pinky", 12), ("thumb", -22)):
            b = f"{f}_01_{s}"
            if b in rig.pose.bones:
                pb = rig.pose.bones[b]; nrm = palm_normal(S)
                twist(b, nrm, math.radians(spread) * (1 if S == "L" else -1))
else:                 # a relaxed stance: the arms down by the sides, a soft elbow, a relaxed hand
    for S in ("L", "R"):
        aim(f"UpperArm_{S}", SIDE[S] * 0.2 - UP + FWD * 0.02)
        aim(f"Forearm_{S}", SIDE[S] * 0.12 - UP + FWD * 0.16)
        s = S.lower()
        for pb in rig.pose.bones:
            p = pb.name.split("_")
            if p[0] in ("index", "middle", "ring", "pinky", "thumb") and pb.name.endswith("_" + s):
                deg = ({"01": 8, "02": 12, "03": 10} if p[0] == "thumb" else {"01": 16, "02": 22, "03": 16}).get(p[1], 0)
                pb.rotation_quaternion = Matrix.Rotation(math.radians(-deg), 4, "X").to_quaternion()
vl.update()
if "--probe" in argv:   # where the sleeves are after the pose (the evaluated mesh)
    dg = bpy.context.evaluated_depsgraph_get()
    for o in bpy.data.objects:
        if o.type == "MESH" and ("casualsuit" in o.name or "male_generic" in o.name):
            g = {vg.index: vg.name for vg in o.vertex_groups}; ev = o.evaluated_get(dg); me = ev.to_mesh()
            sl = [me.vertices[v.index].co.copy() for v in o.data.vertices if v.groups and any(g.get(x.group) == "UpperArm_L" and x.weight > 0.5 for x in v.groups)]
            print("PROBE", o.name, len(sl), "x max", round(max((c.x for c in sl), default=0), 3), "z max", round(max((c.z for c in sl), default=0), 3), "z mean", round(sum(c.z for c in sl) / max(1, len(sl)), 3))
            arm = [w for w in o.modifiers if w.type == "ARMATURE"]; print("PROBE mods", o.name, [(m.type, m.name, getattr(m, "use_vertex_groups", None), getattr(m, "object", None) and m.object.name) for m in o.modifiers])
            ev.to_mesh_clear()
    print("PROBE elbow", rig.pose.bones["Forearm_L"].head, "shoulder", rig.pose.bones["UpperArm_L"].head); raise SystemExit

# ---- the look for an offline render (the same as the demo renders)
def bsdf(m): return next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
def setin(b, k, v):
    if k in b.inputs: b.inputs[k].default_value = v
for o in bpy.data.objects:
    if o.type != "MESH" or o.parent != rig or o.hide_render: continue
    n = o.name
    if any(k in n for k in ("male_generic", "casualsuit")):
        m = o.modifiers.new("look_smooth", "SUBSURF"); m.levels = 0; m.render_levels = 1
    for m in o.data.materials:
        b = m and m.use_nodes and bsdf(m)
        if not b: continue
        if "male_generic" in n:
            setin(b, "Roughness", 0.5); setin(b, "Specular IOR Level", 0.42)
            setin(b, "Subsurface Weight", 0.2); setin(b, "Subsurface Radius", (1.0, 0.35, 0.2)); setin(b, "Subsurface Scale", 0.012)
            tex = next((l.from_node for l in m.node_tree.links if l.to_socket == b.inputs["Base Color"]), None)
            if tex:   # a sun-kissed tone (the photo), not the texture's pale one
                mul = m.node_tree.nodes.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"; mul.inputs[0].default_value = 1.0
                mul.inputs[7].default_value = (0.8, 0.6, 0.47, 1)
                m.node_tree.links.new(tex.outputs["Color"], mul.inputs[6]); m.node_tree.links.new(mul.outputs[2], b.inputs["Base Color"])
        elif "casualsuit" in n:
            setin(b, "Roughness", 0.62 if "shorts" not in m.name else 0.8); setin(b, "Sheen Weight", 0.0)
            setin(b, "Specular IOR Level", 0.35 if "shorts" not in m.name else 0.2)   # a sport shirt has a slight sheen
        elif "low-poly" in n:
            setin(b, "Roughness", 0.15); setin(b, "Coat Weight", 1.0); setin(b, "Coat Roughness", 0.03)
            tex = next((l.from_node for l in m.node_tree.links if l.to_socket == b.inputs["Base Color"]), None)
            if tex:
                hsv = m.node_tree.nodes.new("ShaderNodeHueSaturation"); hsv.inputs["Hue"].default_value = 0.56; hsv.inputs["Saturation"].default_value = 0.55
                m.node_tree.links.new(tex.outputs["Color"], hsv.inputs["Color"]); m.node_tree.links.new(hsv.outputs["Color"], b.inputs["Base Color"])
        elif "short0" in n: setin(b, "Roughness", 0.45); setin(b, "Sheen Weight", 0.0); setin(b, "Specular IOR Level", 0.35)
        elif "eyebrow" in n or "eyelash" in n: setin(b, "Roughness", 0.9)
        elif "shoes" in n: setin(b, "Roughness", 0.75); setin(b, "Metallic", 0.0)

# ---- the camera: a portrait lens, the body framed like the photo (or a close-up)
P = lambda n: rig.pose.bones[n].head.copy()
pts = [rig.matrix_world @ pb.head for pb in rig.pose.bones] + [rig.matrix_world @ pb.tail for pb in rig.pose.bones]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), 0)); hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts) + 0.1))
cam_d = bpy.data.cameras.new("LookCam"); cam = bpy.data.objects.new("LookCam", cam_d); sc.collection.objects.link(cam); sc.camera = cam
cam_d.sensor_fit = "VERTICAL"; cam_d.sensor_height = 24
AZ = {"photo": 0, "front": 0, "34": 40, "side": 90, "back": 180, "face": 18, "hand": 0, "turn": 0}[SHOT]
def view(az, el=4): a, e = math.radians(az), math.radians(el); return (FWD * math.cos(a) + SIDE["R"] * math.sin(a)) * math.cos(e) + UP * math.sin(e)
if SHOT in ("face", "hand"):
    sc.render.resolution_x = sc.render.resolution_y = 900; cam_d.lens = 85
    if SHOT == "face": tgt = P("Head") + UP * 0.11 + FWD * 0.02; d = 0.85; v = view(AZ, 4)
    else:   # the hand's own mesh (the skin can sit a few cm off its bone)
        body = next(o for o in bpy.data.objects if o.type == "MESH" and "male_generic" in o.name); gb = {vg.index: vg.name for vg in body.vertex_groups}
        dg = bpy.context.evaluated_depsgraph_get(); ev = body.evaluated_get(dg); me = ev.to_mesh()
        ids = [v.index for v in body.data.vertices if any(gb.get(x.group, "").endswith("_r") and gb.get(x.group, "").split("_")[0] in ("index", "middle", "ring", "pinky", "thumb") and x.weight > 0.5 for x in v.groups)]
        tgt = sum((me.vertices[i].co for i in ids), Vector()) / max(1, len(ids)); ev.to_mesh_clear()
        d = 0.42; v = (FWD + SIDE["R"] * 0.6).normalized()
    cam.location = tgt + v * d
else:
    sc.render.resolution_x, sc.render.resolution_y = (900, 1260) if SHOT == "photo" else (720, 1260)
    cam_d.lens = 70; ctr = (lo + hi) / 2
    vfov = 2 * math.atan(12 / 70); hfov = 2 * math.atan(math.tan(vfov / 2) * sc.render.resolution_x / sc.render.resolution_y)
    w = (hi - lo).x if SHOT == "photo" else max((hi - lo).x, (hi - lo).y)
    dist = max(((hi.z - lo.z) * 1.22 / 2) / math.tan(vfov / 2), (w * 1.12 / 2) / math.tan(hfov / 2))
    tgt = ctr; v = view(AZ); cam.location = tgt + v * dist
cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
if SHOT == "turn":   # the camera circles the coach: 360° in 4 s
    pivot = bpy.data.objects.new("Pivot", None); sc.collection.objects.link(pivot); pivot.location = (tgt.x, tgt.y, 0)
    cam.parent = pivot; cam.location = cam.location - pivot.location
    sc.frame_start, sc.frame_end = 1, 120
    for f, a in ((1, 0.0), (121, 2 * math.pi)):
        pivot.rotation_euler = (0, 0, a); pivot.keyframe_insert("rotation_euler", frame=f)
    for fc in (pivot.animation_data.action.fcurves if hasattr(pivot.animation_data.action, "fcurves") else []):
        for k in fc.keyframe_points: k.interpolation = "LINEAR"
    try:
        from bpy_extras import anim_utils
        act = pivot.animation_data.action; cb = anim_utils.action_get_channelbag_for_slot(act, act.slots[0])
        for fc in cb.fcurves:
            for k in fc.keyframe_points: k.interpolation = "LINEAR"
    except Exception as e: print("interp", e)

# ---- the studio, like the photo: a big soft key from the front, a fill, a rim; a gray seamless backdrop
c = Vector((0, 0, 1.0))
def area(name, energy, size, color, vec, dist=4.2):
    l = bpy.data.lights.new(name, "AREA"); l.energy = energy; l.size = size; l.color = color
    o = bpy.data.objects.new(name, l); sc.collection.objects.link(o)
    o.location = c + vec.normalized() * dist; o.rotation_euler = (c - o.location).to_track_quat("-Z", "Y").to_euler()
    if SHOT == "turn": o.parent = None
area("Key", 560, 3.0, (1.0, 0.97, 0.93), FWD + SIDE["R"] * 0.55 + UP * 0.7)
area("Fill", 230, 3.5, (0.95, 0.97, 1.0), FWD + SIDE["L"] * 0.8 + UP * 0.25)
area("RimL", 220, 1.5, (1, 1, 1), -FWD + SIDE["L"] * 0.6 + UP * 0.8)
area("RimR", 220, 1.5, (1, 1, 1), -FWD + SIDE["R"] * 0.6 + UP * 0.8)
for o in bpy.data.objects:
    if o.type == "LIGHT" and o.name not in ("Key", "Fill", "RimL", "RimR"): o.hide_render = True
bpy.ops.mesh.primitive_plane_add(size=40); bpy.context.object.is_shadow_catcher = True
w_ = sc.world or bpy.data.worlds.new("W"); sc.world = w_; w_.use_nodes = True
bg = next(n for n in w_.node_tree.nodes if n.type == "BACKGROUND"); bg.inputs["Color"].default_value = (0.62, 0.64, 0.66, 1); bg.inputs["Strength"].default_value = 0.35

sc.render.engine = "CYCLES"
pr = bpy.context.preferences.addons["cycles"].preferences
for t in ("OPTIX", "CUDA"):
    try:
        pr.compute_device_type = t; pr.refresh_devices()
        for d in pr.devices: d.use = d.type == t
        break
    except Exception: pass
sc.cycles.device = "GPU"; sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True
sc.render.film_transparent = True; sc.render.resolution_percentage = 100; sc.render.fps = 30
vts = [i.identifier for i in type(sc.view_settings).bl_rna.properties["view_transform"].enum_items]
sc.view_settings.view_transform = "Khronos PBR Neutral" if "Khronos PBR Neutral" in vts else "AgX"
sc.view_settings.exposure = -0.35
sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_mode = "RGBA"
os.makedirs(OUT, exist_ok=True)
if SHOT == "turn":
    sc.render.filepath = os.path.join(OUT, "turn", "f_"); bpy.ops.render.render(animation=True)
else:
    sc.render.filepath = os.path.join(OUT, f"look_{SHOT}.png"); bpy.ops.render.render(write_still=True)
print("LOOK DONE", SHOT)
