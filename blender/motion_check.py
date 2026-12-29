"""
The motion check for the v3 coach (owner 2026-12-29): the clips (from coach_mpfb_v2_look.blend, copied — not changed) played on
coach_mpfb_v3_photo.blend (a copy, never saved), measured per frame:
  joints   — hip / knee / ankle flexion (from the bones), the shoulder elevation (the upper arm vs. down)
  feet     — the sole's lowest point vs. the floor (sink / lift), the heel's slide on the floor
  clothes  — shirt / shorts / sleeve vertices INSIDE the full body (the hidden base mesh, all masks off), per region
  crutches — the tip vs. the floor, the hand vs. the handle socket, shaft vertices inside the body, the weight (the pelvis
             over the triangle of the foot + the two tips)
  blender -b <v3 copy>.blend --python blender/motion_check.py -- --clips EX_squat,EX_idle__crutchL --src <v2_look.blend> --out <dir> [--render]
"""
import bpy, sys, os, math, json
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
from bpy_extras import anim_utils

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
arg = lambda k, d=None: argv[argv.index(k) + 1] if k in argv else d
CLIPS, SRC, OUT, RENDER = arg("--clips").split(","), arg("--src"), arg("--out"), "--render" in argv
os.makedirs(OUT, exist_ok=True)
sc = bpy.context.scene; vl = bpy.context.view_layer
rig = bpy.data.objects["Trainer_Rig"]
with bpy.data.libraries.load(SRC, link=False) as (src, dst):
    dst.actions = [a for a in src.actions if a in CLIPS]
FING = ("index", "middle", "ring", "pinky", "thumb")
base = next(o for o in bpy.data.objects if o.type == "MESH" and o.name == "Coach.body")
for m in base.modifiers:
    if m.type == "MASK": m.show_viewport = False; m.show_render = False
suit = next(o for o in bpy.data.objects if "casualsuit04" in o.name)
shoes_all = [o for o in bpy.data.objects if o.type == "MESH" and "shoes02" in o.name]
shoe_of = {S: next((o for o in shoes_all if o.name.endswith("_" + S)), None) for S in ("L", "R")}   # v3 fix 2: one shoe per side
body = next(o for o in bpy.data.objects if o.type == "MESH" and "male_generic" in o.name)
if not bpy.data.objects.get("Coach_Crutch_L"):   # v3 is built without the crutches: the same crutch objects from the source, on the same sockets
    with bpy.data.libraries.load(SRC, link=False) as (src, dst):
        dst.objects = [n for n in src.objects if n.startswith("Coach_Crutch_")]
    for o in dst.objects:
        mb, mpi, pb_ = o.matrix_basis.copy(), o.matrix_parent_inverse.copy(), o.parent_bone
        sc.collection.objects.link(o); o.parent = rig; o.parent_type = "BONE"; o.parent_bone = pb_
        o.matrix_parent_inverse = mpi; o.matrix_basis = mb
crutch = {s: bpy.data.objects.get(f"Coach_Crutch_{s}") for s in ("L", "R")}
sg = {vg.index: vg.name for vg in suit.vertex_groups}
def region(v):
    gs = [g for g in v.groups if sg.get(g.group, "") in rig.data.bones]
    if not gs: return "?"
    n = sg[max(gs, key=lambda g: g.weight).group]
    return "sleeve" if n.startswith("UpperArm") else "shoulder" if n.startswith("Shoulder") else "torso" if n in ("spine_01", "Torso", "spine_03", "Neck") else "pelvis" if n == "Pelvis" else "thigh" if n.startswith("Thigh") else n
suit_region = [region(v) for v in suit.data.vertices]
suit_mat = {}
for p in suit.data.polygons:
    for i in p.vertices: suit_mat[i] = "shorts" if p.material_index == 1 else "shirt"

def setup(clip):
    act = bpy.data.actions[clip].copy(); (rig.animation_data or rig.animation_data_create()).action = act
    if act.slots: rig.animation_data.action_slot = act.slots[0]
    cb = anim_utils.action_get_channelbag_for_slot(act, act.slots[0])
    on_crutch = "crutch" in clip.lower()
    stump = clip.split("__crutch")[1][0] if "__crutch" in clip else None
    for fc in list(cb.fcurves):
        p = fc.data_path
        if not p.startswith('pose.bones["'): continue
        bn = p.split('"')[1]
        if bn.split("_")[0] in FING or (stump and bn in (f"Shin_{stump}", f"Foot_{stump}") and p.endswith("scale")): cb.fcurves.remove(fc)
    curl = ({"01": 58, "02": 72, "03": 52}, {"01": 18, "02": 32, "03": 30}) if on_crutch else ({"01": 16, "02": 22, "03": 16}, {"01": 8, "02": 12, "03": 10})
    for pb in rig.pose.bones:
        pr = pb.name.split("_")
        pb.scale = (1, 1, 1)
        if pr[0] in FING and len(pr) >= 3:
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = Matrix.Rotation(math.radians(-(curl[1] if pr[0] == "thumb" else curl[0]).get(pr[1], 0)), 4, "X").to_quaternion()
    if stump:
        rig.pose.bones[f"Shin_{stump}"].scale = (1, 0.45, 1); rig.pose.bones[f"Foot_{stump}"].scale = (0.001,) * 3
    for s, o in crutch.items():
        if o: o.hide_render = not on_crutch; o.hide_viewport = not on_crutch
    for S, o in shoe_of.items():
        if o: o.hide_render = o.hide_viewport = (S == stump)
    f0, f1 = (int(x) for x in act.frame_range)
    return act, f0, f1, on_crutch, stump

W = lambda n: rig.matrix_world @ rig.pose.bones[n].head
WT = lambda n: rig.matrix_world @ rig.pose.bones[n].tail
def ang(a, b): return math.degrees(a.angle(b)) if a.length > 1e-6 and b.length > 1e-6 else 0.0
def evaluated(o):
    dg = bpy.context.evaluated_depsgraph_get(); ev = o.evaluated_get(dg); me = ev.to_mesh()
    pts = [o.matrix_world @ v.co for v in me.vertices]; ev.to_mesh_clear(); return pts

def poke_count():
    """VISIBLE poke-through: a skin vertex in front of the cloth (a ray from it, into the body, meets the cloth within 3 cm)."""
    dg = bpy.context.evaluated_depsgraph_get(); cloth = BVHTree.FromObject(suit, dg)
    ev = body.evaluated_get(dg); me = ev.to_mesh(); n = 0
    bg0 = {vg.index: vg.name for vg in body.vertex_groups}
    HANDS = ("Hand_", "index", "middle", "ring", "pinky", "thumb")
    for v in me.vertices:
        ov = body.data.vertices[v.index] if v.index < len(body.data.vertices) else None   # the hands are not skin under cloth (a hand on the thigh / a crutch handle beside the shorts)
        if ov and any(bg0.get(g.group, "").startswith(HANDS) and g.weight > 0.3 for g in ov.groups): continue
        p = body.matrix_world @ v.co; nr = (body.matrix_world.to_3x3() @ v.normal).normalized()
        if cloth.ray_cast(p - nr * 0.0005, -nr, 0.03)[0] is not None:
            n += 1
            if "--why" in argv:
                bg_ = {vg.index: vg.name for vg in body.vertex_groups}; ov = body.data.vertices[v.index] if v.index < len(body.data.vertices) else None
                gs = [g for g in (ov.groups if ov else []) if bg_.get(g.group, '') in rig.data.bones]
                k = bg_[max(gs, key=lambda g: g.weight).group] if gs else '?'; WHY[k] = WHY.get(k, 0) + 1
    ev.to_mesh_clear(); return n
WHY = {}

report = {}
for clip in CLIPS:
    act, f0, f1, on_crutch, stump = setup(clip)
    step = 2 if f1 - f0 < 100 else 4
    rows = []; heel0 = {}
    for f in range(f0, f1, step):
        sc.frame_set(f); vl.update()
        dg = bpy.context.evaluated_depsgraph_get(); bvh = BVHTree.FromObject(base, dg)   # (base sits at the origin: local = world)
        r = {"f": f}
        torso_up = (WT("Torso") - W("Pelvis")).normalized()
        for S in ("L", "R"):
            if S == stump: continue
            th, sh, ft = WT(f"Thigh_{S}") - W(f"Thigh_{S}"), WT(f"Shin_{S}") - W(f"Shin_{S}"), WT(f"Foot_{S}") - W(f"Foot_{S}")
            r[f"hip_{S}"] = round(ang(-torso_up, th)); r[f"knee_{S}"] = round(ang(th, sh)); r[f"ankle_{S}"] = round(90 - ang(-sh, ft))
        for S in ("L", "R"):
            r[f"arm_elev_{S}"] = round(ang(Vector((0, 0, -1)), WT(f"UpperArm_{S}") - W(f"UpperArm_{S}")))
        # the feet: the sole (the shoe's lowest vertices per side) vs. the floor, the heel slide
        sp = [p for o in shoes_all if not o.hide_viewport for p in evaluated(o)]
        for S in ("L", "R"):
            if S == stump: continue
            side = [p for p in sp if (p.x > 0) == (S == "L")]
            r[f"sole_{S}"] = round(min(p.z for p in side) * 100, 1)                     # cm above the floor (− = sinks)
            heel = W(f"Foot_{S}"); h2 = Vector((heel.x, heel.y))
            heel0.setdefault(S, h2); r[f"slide_{S}"] = round((h2 - heel0[S]).length * 100, 1)
        # the clothes inside the body, by region
        inside = {}
        for i, p in enumerate(evaluated(suit)):
            loc, nrm, _, dist = bvh.find_nearest(p)
            if loc is not None and (p - loc).dot(nrm) < -0.004:
                k = suit_mat.get(i, "?") + ":" + suit_region[i]; inside[k] = inside.get(k, 0) + 1
        r["inside"] = inside
        r["poke"] = poke_count()
        if on_crutch:
            tips = {}
            for S, o in crutch.items():
                pts = evaluated(o); low = min(pts, key=lambda p: p.z); tips[S] = low
                r[f"tip_{S}"] = round(low.z * 100, 1)
                sock = W(f"Socket_Crutch_{S}"); hand = (W(f"Hand_{S}") + W(f"middle_01_{S.lower()}")) / 2
                r[f"hand_gap_{S}"] = round((hand - sock).length * 100, 1)
                n_in = 0
                for p in pts[::3]:
                    loc, nrm, _, dist = bvh.find_nearest(p)
                    if loc is not None and (p - loc).dot(nrm) < -0.004: n_in += 1
                r[f"shaft_in_{S}"] = n_in
            foot = [W(f"Foot_{S}") for S in ("L", "R") if S != stump][0]
            tri = [Vector((p.x, p.y)) for p in (foot, tips["L"], tips["R"])]
            pel = Vector((W("Pelvis").x, W("Pelvis").y))
            def side_(a, b, c): return (b - a).cross(c - a) if hasattr(b - a, "cross") else (b - a).x * (c - a).y - (b - a).y * (c - a).x
            s = [ (tri[(i + 1) % 3] - tri[i]).x * (pel - tri[i]).y - (tri[(i + 1) % 3] - tri[i]).y * (pel - tri[i]).x for i in range(3)]
            r["pelvis_in_support"] = all(x >= 0 for x in s) or all(x <= 0 for x in s)
            cen = (tri[0] + tri[1] + tri[2]) / 3; r["pelvis_off_cm"] = round((pel - cen).length * 100, 1)
            r["foot_to_tips_cm"] = round(((tri[1] + tri[2]) / 2 - tri[0]).length * 100, 1)
        rows.append(r)
    report[clip] = rows
    # the summary
    def mx(k): return max((x.get(k, 0) for x in rows), default=0)
    def mn(k): return min((x.get(k, 0) for x in rows), default=0)
    print(f"=== {clip} ({len(rows)} frames sampled, stump {stump})")
    for S in ("L", "R"):
        if S == stump: continue
        print(f"  {S}: hip {mn('hip_'+S)}..{mx('hip_'+S)}°  knee {mn('knee_'+S)}..{mx('knee_'+S)}°  ankle {mn('ankle_'+S)}..{mx('ankle_'+S)}°  "
              f"sole {mn('sole_'+S)}..{mx('sole_'+S)} cm  heel slide max {mx('slide_'+S)} cm")
    print(f"  arm elevation L {mn('arm_elev_L')}..{mx('arm_elev_L')}°  R {mn('arm_elev_R')}..{mx('arm_elev_R')}°")
    agg = {}
    for x in rows:
        for k, v in x["inside"].items(): agg[k] = max(agg.get(k, 0), v)
    print("  clothes inside the body (max vertices / frame):", dict(sorted(agg.items(), key=lambda kv: -kv[1])))
    worst = max(rows, key=lambda x: sum(x["inside"].values())); print("  worst frame", worst["f"], worst["inside"])
    print(f"  VISIBLE skin through the cloth: max {max(x['poke'] for x in rows)} vertices / frame, mean {sum(x['poke'] for x in rows) / len(rows):.1f}")
    if "--why" in argv: print("  WHY (the skin's bone, summed over frames)", dict(sorted(WHY.items(), key=lambda kv: -kv[1])[:8])); WHY.clear()
    if on_crutch:
        print(f"  tips L {mn('tip_L')}..{mx('tip_L')} cm  R {mn('tip_R')}..{mx('tip_R')} cm | hand→handle L max {mx('hand_gap_L')} R max {mx('hand_gap_R')} cm"
              f" | shaft inside body L max {mx('shaft_in_L')} R max {mx('shaft_in_R')} | pelvis in support {sum(x['pelvis_in_support'] for x in rows)}/{len(rows)}"
              f", off centre max {mx('pelvis_off_cm')} cm, foot→tips {mn('foot_to_tips_cm')}..{mx('foot_to_tips_cm')} cm")
json.dump(report, open(os.path.join(OUT, "motion_check.json"), "w"), indent=1)

# ---- key frames, rendered (quick Cycles): the squat in / bottom / up; the crutch stand front + side
if RENDER:
    sc.render.engine = "CYCLES"; pr = bpy.context.preferences.addons["cycles"].preferences
    try:
        pr.compute_device_type = "OPTIX"; pr.refresh_devices()
        for d in pr.devices: d.use = d.type == "OPTIX"
    except Exception: pass
    sc.cycles.device = "GPU"; sc.cycles.samples = 32; sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 600, 800; sc.render.film_transparent = False
    w_ = sc.world or bpy.data.worlds.new("W"); sc.world = w_; w_.use_nodes = True
    bg = next(n for n in w_.node_tree.nodes if n.type == "BACKGROUND"); bg.inputs["Color"].default_value = (0.7, 0.72, 0.74, 1); bg.inputs["Strength"].default_value = 0.9
    for nm, e, loc in (("K", 700, (2.5, -3.5, 3.5)), ("F", 300, (-3, -2.5, 2)), ("B", 300, (0, 3.5, 3))):
        l = bpy.data.lights.new(nm, "AREA"); l.energy = e; l.size = 2.5; o = bpy.data.objects.new(nm, l); sc.collection.objects.link(o)
        o.location = loc; o.rotation_euler = (Vector((0, 0, 1)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.ops.mesh.primitive_plane_add(size=30)
    cd = bpy.data.cameras.new("C"); cd.lens = 50; cam = bpy.data.objects.new("C", cd); sc.collection.objects.link(cam); sc.camera = cam
    shots = {"EX_squat": [(1, "front"), (25, "side"), (49, "side"), (49, "front"), (73, "side")], "EX_idle__crutchL": [(1, "front"), (1, "side"), (61, "34")]}
    for clip in CLIPS:
        act, f0, f1, on_crutch, stump = setup(clip)
        for f, v in shots.get(clip, []):
            sc.frame_set(f); vl.update()
            tgt = Vector((W("Pelvis").x, W("Pelvis").y, 0.95))
            d = {"front": Vector((0, -1, 0.12)), "side": Vector((-1, 0, 0.12)), "34": Vector((-0.7, -0.7, 0.15))}[v].normalized()
            cam.location = tgt + d * 3.6; cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
            sc.render.filepath = os.path.join(OUT, f"{clip}_{f:03d}_{v}.png"); bpy.ops.render.render(write_still=True)
# ---- the raised arm (the sleeve fold): the clip off, both upper arms raised sideways to 0 / 60 / 90 / 120° from down
if "--raise" in argv:
    rig.animation_data.action = None
    modes = {pb.name: pb.rotation_mode for pb in rig.pose.bones}
    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = (1, 0, 0, 0); pb.scale = (1, 1, 1); pb.location = (0, 0, 0)
    for o in crutch.values():
        if o: o.hide_viewport = o.hide_render = True
    for o in shoes_all: o.hide_viewport = o.hide_render = False
    rest_pose = {pb.name: pb.matrix.copy() for pb in rig.pose.bones}
    report["raise"] = {}
    for e in (0, 60, 90, 120):
        for pb in rig.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0)
        vl.update()
        for S, sx in (("L", 1), ("R", -1)):
            pb = rig.pose.bones[f"UpperArm_{S}"]; M = pb.matrix.copy(); cur = (M.to_3x3() @ Vector((0, 1, 0))).normalized()
            want = Vector((sx * math.sin(math.radians(e)), 0, -math.cos(math.radians(e))))
            R = cur.rotation_difference(want).to_matrix().to_4x4()
            pb.matrix = Matrix.Translation(M.translation) @ R @ Matrix.Translation(-M.translation) @ M; vl.update()
        dg = bpy.context.evaluated_depsgraph_get(); bvh = BVHTree.FromObject(base, dg)   # (base sits at the origin: local = world)
        inside = {}
        for i, p in enumerate(evaluated(suit)):
            loc, nrm, _, dist = bvh.find_nearest(p)
            if loc is not None and (p - loc).dot(nrm) < -0.004:
                k = suit_mat.get(i, "?") + ":" + suit_region[i]; inside[k] = inside.get(k, 0) + 1
        sl = [i for i, rg in enumerate(suit_region) if rg in ("sleeve", "shoulder") and suit_mat.get(i) == "shirt"]
        pts = evaluated(suit); sh_axis = {S: (W(f"UpperArm_{S}"), WT(f"UpperArm_{S}")) for S in ("L", "R")}
        def gap(p):   # the sleeve's distance from its own arm's axis (a fold pulls it in, under the skin)
            S = "L" if p.x > 0 else "R"; h, t = sh_axis[S]; d = t - h; k = max(0, min(1, (p - h).dot(d) / d.length_squared)); return (p - (h + d * k)).length
        thin = sum(1 for i in sl if gap(pts[i]) < 0.035)
        report["raise"][e] = {"inside": inside, "poke": poke_count(), "sleeve_collapsed": thin}
        print(f"  RAISE {e:>3}°: sleeve / shoulder vertices collapsed onto the arm axis {thin}, visible skin through the cloth {report['raise'][e]['poke']}, cloth inside the body", dict(sorted(inside.items(), key=lambda kv: -kv[1])))
        if RENDER and e in (90, 120):
            sc.render.engine = "CYCLES"; sc.cycles.samples = 24; sc.cycles.device = "GPU"; sc.render.resolution_x, sc.render.resolution_y = 600, 600
            sc.render.film_transparent = False
            if not sc.camera:
                cd = bpy.data.cameras.new("C"); cd.lens = 50; cam = bpy.data.objects.new("C", cd); sc.collection.objects.link(cam); sc.camera = cam
            cam = sc.camera; tgt = Vector((0, 0, 1.35)); cam.location = tgt + Vector((0, -2.2, 0.15)); cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
            sc.render.filepath = os.path.join(OUT, f"raise_{e}.png"); bpy.ops.render.render(write_still=True)
    json.dump(report, open(os.path.join(OUT, "motion_check.json"), "w"), indent=1)
print("MOTION CHECK DONE")
