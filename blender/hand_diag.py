"""
The hand's rig / weights diagnosis on the v3 coach (owner 2026-12-29): no crutch, no clip, nothing saved.
  blender -b <v3 copy>.blend --python blender/hand_diag.py -- --side R --out <dir>
Per finger bone: its skin (the vertices it moves most), the bone's distance from that skin's centre line, where the joint sits vs.
the skin; the weights (vertices whose strongest finger bone is far from them, vertices split between fingers); the vertex count;
one joint bent 60° alone — how far the skin moves vs. a rigid rotation about the bone's own joint (stretch / tear) — and renders.
"""
import bpy, sys, os, math, json
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
arg = lambda k, d=None: argv[argv.index(k) + 1] if k in argv else d
S, OUT = arg("--side", "R"), arg("--out"); s = S.lower()
os.makedirs(OUT, exist_ok=True)
rig = bpy.data.objects["Trainer_Rig"]
if rig.animation_data: rig.animation_data.action = None
for pb in rig.pose.bones:
    pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
body = next(o for o in bpy.data.objects if o.type == "MESH" and "male_generic" in o.name)
for m in body.modifiers:
    if m.type == "MASK": m.show_viewport = False
names = {vg.index: vg.name for vg in body.vertex_groups}; bones = set(rig.data.bones.keys())
FN = ("index", "middle", "ring", "pinky", "thumb")
FB = [f"{f}_0{i}_{s}" for f in FN for i in (1, 2, 3)]
def ws(v): return sorted(((names.get(g.group, ""), g.weight) for g in v.groups if names.get(g.group, "") in bones and g.weight > 0.001), key=lambda x: -x[1])
dom = {v.index: (ws(v)[0][0] if ws(v) else "") for v in body.data.vertices}
co = {v.index: v.co.copy() for v in body.data.vertices}
B = rig.data.bones
def seg_dist(p, a, b):
    ab = b - a; k = max(0, min(1, (p - a).dot(ab) / ab.length_squared)); return (p - (a + ab * k)).length, (p - a).dot(ab) / ab.length_squared
rep = {"side": S, "bones": {}, "fingers": {}}
print(f"=== the {S} hand: bones vs. skin (rest)")
for n in FB:
    if n not in B: continue
    b = B[n]; h, t = b.head_local, b.tail_local
    ids = [i for i, d in dom.items() if d == n]
    if not ids: print(f"  {n:<12} NO skin vertex is moved most by it"); rep["bones"][n] = {"verts": 0}; continue
    c = sum((co[i] for i in ids), Vector()) / len(ids)
    dc, kc = seg_dist(c, h, t)
    ks = sorted(seg_dist(co[i], h, t)[1] for i in ids)
    far = sum(1 for i in ids if seg_dist(co[i], h, t)[0] > 0.02)
    rep["bones"][n] = dict(verts=len(ids), bone_len_mm=round(b.length * 1000), centre_off_mm=round(dc * 1000, 1), centre_k=round(kc, 2),
                           skin_k_span=(round(ks[0], 2), round(ks[-1], 2)), far_2cm=far)
    print(f"  {n:<12} {len(ids):>3} verts | bone {b.length * 1000:>4.0f} mm | the skin's centre {dc * 1000:>5.1f} mm off the bone, at {kc:>5.2f} of it | "
          f"the skin spans {ks[0]:>5.2f}..{ks[-1]:>5.2f} of the bone | {far} verts > 2 cm from it")
print(f"=== the weights")
for f in FN:
    ids = [i for i in co if dom[i].startswith(f + "_") and dom[i].endswith("_" + s)]
    mixed = sum(1 for i in ids if len([w for w in ws(body.data.vertices[i]) if w[0].split("_")[0] in FN and w[0].split("_")[0] != f and w[1] > 0.15]) > 0)
    tohand = sum(1 for i in ids if any(w[0] == f"Hand_{S}" and w[1] > 0.3 for w in ws(body.data.vertices[i])))
    spread = sum(len(ws(body.data.vertices[i])) for i in ids) / max(1, len(ids))
    polys = sum(1 for p in body.data.polygons if all(dom[v].startswith(f + "_") and dom[v].endswith("_" + s) for v in p.vertices))
    rep["fingers"][f] = dict(verts=len(ids), polys=polys, other_finger_15pc=mixed, hand_30pc=tohand, bones_per_vertex=round(spread, 1))
    print(f"  {f:<7} {len(ids):>3} verts, {polys:>3} faces | {mixed:>2} share >15% with another finger | {tohand:>2} > 30% on the hand | {spread:.1f} bones / vertex")
# one joint alone: the middle finger's 02 bent 60° — the skin vs. a rigid turn of the same vertices about the bone's own head
def evald():
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); ev = body.evaluated_get(dg); me = ev.to_mesh()
    P = {i: me.vertices[i].co.copy() for i in co}; ev.to_mesh_clear(); return P
print("=== one joint bent alone (60°): the skin vs. a rigid turn about the joint")
for n in (f"middle_02_{s}", f"middle_01_{s}", f"index_02_{s}"):
    pb = rig.pose.bones[n]
    P0 = evald(); pb.rotation_quaternion = Matrix.Rotation(math.radians(-60), 4, "X").to_quaternion(); P1 = evald()
    M = (rig.matrix_world @ pb.matrix) @ (rig.matrix_world @ B[n].matrix_local).inverted()     # the bone's rest → pose
    kids = [c.name for c in B[n].children_recursive] + [n]
    ids = [i for i in co if dom[i] in kids]
    err = sorted(((M @ P0[i]) - P1[i]).length for i in ids)
    lag = sum(1 for e in err if e > 0.005)
    rep.setdefault("bend60", {})[n] = dict(verts=len(ids), lag_over_5mm=lag, lag_max_mm=round(err[-1] * 1000, 1), lag_median_mm=round(err[len(err) // 2] * 1000, 1))
    print(f"  {n:<12} {len(ids):>3} verts it should carry | {lag:>3} lag > 5 mm behind a rigid turn (max {err[-1] * 1000:.1f}, median {err[len(err) // 2] * 1000:.1f} mm)")
    pb.rotation_quaternion = (1, 0, 0, 0)
json.dump(rep, open(os.path.join(OUT, "hand_diag.json"), "w"), indent=1)

# ---- renders: the rest hand, and the grip curl (GRIP_CURL), close up from the back and the palm, the bones drawn as thin red sticks
sc = bpy.context.scene; sc.render.engine = "CYCLES"; sc.cycles.samples = 32; sc.cycles.use_denoising = True
pr = bpy.context.preferences.addons["cycles"].preferences
try:
    pr.compute_device_type = "OPTIX"; pr.refresh_devices()
    for d in pr.devices: d.use = d.type == "OPTIX"
except Exception: pass
sc.cycles.device = "GPU"; sc.render.resolution_x = sc.render.resolution_y = 600
w_ = sc.world or bpy.data.worlds.new("W"); sc.world = w_; w_.use_nodes = True
bg = next(n for n in w_.node_tree.nodes if n.type == "BACKGROUND"); bg.inputs["Color"].default_value = (0.75, 0.77, 0.8, 1); bg.inputs["Strength"].default_value = 1.0
for o in bpy.data.objects:
    if o.type == "MESH" and o != body and o.parent == rig: o.hide_render = "casualsuit" not in o.name
red = bpy.data.materials.new("bone"); red.use_nodes = True
bs = next(n for n in red.node_tree.nodes if n.type == "BSDF_PRINCIPLED"); bs.inputs["Base Color"].default_value = (0.9, 0.05, 0.05, 1); bs.inputs["Emission Color"].default_value = (1, 0, 0, 1); bs.inputs["Emission Strength"].default_value = 2.0
body.active_material  # keep
mat_body = [m for m in body.data.materials]
def sticks():
    for o in [o for o in bpy.data.objects if o.name.startswith("diag_bone")]: bpy.data.objects.remove(o)
    bpy.context.view_layer.update()
    for n in FB + [f"Hand_{S}"]:
        if n not in rig.pose.bones: continue
        pb = rig.pose.bones[n]; a, b = rig.matrix_world @ pb.head, rig.matrix_world @ pb.tail
        bpy.ops.mesh.primitive_cylinder_add(radius=0.0012, depth=(b - a).length, location=(a + b) / 2)
        o = bpy.context.object; o.name = "diag_bone_" + n; o.rotation_euler = (b - a).to_track_quat("Z", "Y").to_euler(); o.data.materials.append(red)
        o.visible_shadow = False
def shot(name, view):
    bpy.context.view_layer.update()
    hc = sum((rig.matrix_world @ rig.pose.bones[n].head for n in (f"Hand_{S}", f"middle_02_{s}")), Vector()) / 2
    cd = bpy.data.cameras.get("dcam") or bpy.data.cameras.new("dcam"); cd.lens = 60
    cam = bpy.data.objects.get("dcam") or bpy.data.objects.new("dcam", cd)
    if cam.name not in sc.collection.objects: sc.collection.objects.link(cam)
    sc.camera = cam; cam.location = hc + view.normalized() * 0.32; cam.rotation_euler = (hc - cam.location).to_track_quat("-Z", "Y").to_euler()
    for nm, e, loc in (("dk", 120, view * 1.0 + Vector((0, 0, 0.6))),):
        l = bpy.data.lights.get(nm) or bpy.data.lights.new(nm, "AREA"); l.energy = e; l.size = 1.0
        lo = bpy.data.objects.get(nm) or bpy.data.objects.new(nm, l)
        if lo.name not in sc.collection.objects: sc.collection.objects.link(lo)
        lo.location = hc + loc; lo.rotation_euler = (hc - lo.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = os.path.join(OUT, name + ".png"); bpy.ops.render.render(write_still=True)
across = (rig.pose.bones[f"index_01_{s}"].head - rig.pose.bones[f"pinky_01_{s}"].head).normalized()
along = (rig.pose.bones[f"middle_01_{s}"].head - rig.pose.bones[f"Hand_{S}"].head).normalized()
nrm = along.cross(across).normalized()
for v in ("back", "palm"):
    for pose in ("rest", "grip"):
        for pb in rig.pose.bones:
            p_ = pb.name.split("_")
            if p_[0] in FN and pb.name.endswith("_" + s) and len(p_) >= 3:
                deg = ({"01": 18, "02": 32, "03": 30} if p_[0] == "thumb" else {"01": 58, "02": 72, "03": 52}).get(p_[1], 0) if pose == "grip" else 0
                pb.rotation_quaternion = Matrix.Rotation(math.radians(-deg), 4, "X").to_quaternion()
        sticks()
        shot(f"hand_{pose}_{v}", (nrm if v == "back" else -nrm) * 1.0 + across * 0.35)
print("HAND DIAG DONE")
