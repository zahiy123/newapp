"""
A quick check — a kick on crutches with the stump, with the OUTSIDE of the foot (owner 2026-12-29, coach3d-flag only).
No clip of the library is touched: trainer_exercises.py is loaded as a library, ONE test exercise is solved on a copy of the v3
coach (calibrate → the v3 body's own measures, add_crutches, build_action), nothing exported, nothing saved.

  blender -b <v3 copy>.blend --python blender/kick_check.py -- --out <dir> [--samples 32] [--no-render]

Five key frames (picked from the data): plant (the first frame), lift (the most knee bend before contact), contact (contact_t),
return (t = 0.85), shoulder peak (the most upper-arm raise). Per key frame + over the clip:
  (1) the floor: the crutch tips + the standing sole (sink / lift, the tip slide while planted)
  (2) the stump: the visible shoe vertices near the stump end (= a remnant)
  (3) penetration: the ball vs. the foot / the crutches / the stump; the stump vs. the crutches / the floor
  (4) the weight: the pelvis over the support on the floor (the sole if it is down + the tips); the sleeves: cloth inside the body,
      the visible skin through the cloth, the arm raise
"""
import bpy, sys, os, math, json, runpy
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
arg = lambda k, d=None: argv[argv.index(k) + 1] if k in argv else d
OUT, SAMPLES, RENDER = arg("--out"), int(arg("--samples", "32")), "--no-render" not in argv
os.makedirs(OUT, exist_ok=True)
sc = bpy.context.scene; vl = bpy.context.view_layer

# ---- the test clip (the library's own solver; the exercise exists only in this run)
here = os.path.dirname(os.path.abspath(__file__))
T = runpy.run_path(os.path.join(here, "trainer_exercises.py"), run_name="kick_check")
g = T["build_action"].__globals__
rig = g["get_rig"]()
sc.render.fps = g["FPS"]
g["calibrate"](rig)
g["add_crutches"](rig)
KEY = "crutchKick_outside_TEST"
g["ex"](KEY, "בעיטה בקביים — חיצון כף הרגל (בדיקה)", "sport", g["FA"], ["standing", "crutches"],
        lambda t: g["strike_pose"](t, "outside", on_crutches=True), kind="strike", period=2.2, crutch=True, contact_t=0.5)
g["EXERCISES"][KEY] = g["APP_EX"][KEY]
act, meta = g["build_action"](rig, KEY, g["EXERCISES"][KEY])
rig.animation_data.action = act
if act.slots: rig.animation_data.action_slot = act.slots[0]
f0, f1 = (int(x) for x in act.frame_range)
print(f"test clip {act.name}: frames {f0}..{f1}; QA:", [q for q in g["REPORT"].get("qa", []) if KEY in str(q)] or "none")

# ---- the trainee: the stump = AMP_SIDE (L), the kicking foot R; the crutch grip; the stump side's shoe hidden (v3 fix 2)
STUMP = g["AMP_SIDE"]; KICK = "R" if STUMP == "L" else "L"
FING = ("index", "middle", "ring", "pinky", "thumb")
from bpy_extras import anim_utils
cb = anim_utils.action_get_channelbag_for_slot(act, act.slots[0])
for fc in list(cb.fcurves):
    if fc.data_path.startswith('pose.bones["'):
        bn = fc.data_path.split('"')[1]
        if bn.split("_")[0] in FING or (bn in (f"Shin_{STUMP}", f"Foot_{STUMP}") and fc.data_path.endswith("scale")): cb.fcurves.remove(fc)
SOLVED = {S: json.loads(rig[f"grip_{S}"]) for S in ("L", "R") if f"grip_{S}" in rig}   # add_crutches' wrap around the handle
for pb in rig.pose.bones:
    pr = pb.name.split("_")
    if pr[0] in FING and len(pr) >= 3:
        side = "L" if pb.name.endswith("_l") else "R"
        v_ = SOLVED[side].get(pb.name) if side in SOLVED and pb.name in SOLVED[side] else (({"01": 18, "02": 32, "03": 30} if pr[0] == "thumb" else {"01": 58, "02": 72, "03": 52}).get(pr[1], 0), 0)
        x_, z_ = (v_, 0) if isinstance(v_, (int, float)) else v_
        pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = (Matrix.Rotation(math.radians(-x_), 4, "X") @ Matrix.Rotation(math.radians(z_), 4, "Z")).to_quaternion()
print("grip:", "solved wrap" if SOLVED else "the fixed curl")
rig.pose.bones[f"Shin_{STUMP}"].scale = (1, 0.45, 1); rig.pose.bones[f"Foot_{STUMP}"].scale = (0.001,) * 3
shoes = {S: next((o for o in bpy.data.objects if o.type == "MESH" and "shoes" in o.name and o.name.endswith("_" + S)), None) for S in ("L", "R")}
for S, o in shoes.items():
    if o: o.hide_viewport = o.hide_render = (S == STUMP)
crutch = {S: bpy.data.objects.get(f"Coach_Crutch_{S}") for S in ("L", "R")}
if "--probe-fingers" in argv:
    sc.frame_set(f0); vl.update()
    for n in ("index", "middle", "ring", "pinky", "thumb"):
        b1, b2, b3 = (rig.pose.bones[f"{n}_0{i}_r"] for i in (1, 2, 3))
        a12 = math.degrees((b1.tail - b1.head).angle(b2.tail - b2.head)); a23 = math.degrees((b2.tail - b2.head).angle(b3.tail - b3.head))
        palm = (rig.pose.bones["Hand_R"].tail - rig.pose.bones["Hand_R"].head)
        print(f"FINGER {n}: 01→02 {a12:.0f}°, 02→03 {a23:.0f}°, 01 vs the hand {math.degrees(palm.angle(b1.tail - b1.head)):.0f}°, rot {tuple(round(x, 2) for x in b2.rotation_quaternion)}")
    raise SystemExit
base = next(o for o in bpy.data.objects if o.type == "MESH" and o.name == "Coach.body")
for m in base.modifiers:
    if m.type == "MASK": m.show_viewport = False
base.hide_render = True
body = next(o for o in bpy.data.objects if o.type == "MESH" and "male_generic" in o.name)
for m in body.modifiers:   # measured with the mesh's own vertex indices (the feet mask removes vertices → shifts them); the render keeps it
    if m.type == "MASK": m.show_viewport = False
suit = next(o for o in bpy.data.objects if o.type == "MESH" and "casualsuit" in o.name)
sg = {vg.index: vg.name for vg in suit.vertex_groups}; bgn = {vg.index: vg.name for vg in body.vertex_groups}
BONES = {b.name for b in rig.data.bones}
def dom(v, names):
    gs = [x for x in v.groups if names.get(x.group, "") in BONES]
    return names[max(gs, key=lambda x: x.weight).group] if gs else ""
sleeve_ids = [v.index for v in suit.data.vertices if dom(v, sg).startswith(("UpperArm", "Shoulder"))]
stump_ids = [v.index for v in body.data.vertices if dom(v, bgn) in (f"Shin_{STUMP}", f"Foot_{STUMP}")]
hand_ids = {v.index for v in body.data.vertices if dom(v, bgn).startswith(("Hand_",) + FING)}
grip_ids = {S: [v.index for v in body.data.vertices if dom(v, bgn).split("_")[0] in FING and dom(v, bgn).endswith("_" + S.lower())] for S in ("L", "R")}
grip_of = {v.index: dom(v, bgn).split("_")[0] for v in body.data.vertices if dom(v, bgn).split("_")[0] in FING}
fist_ids = {S: [v.index for v in body.data.vertices if dom(v, bgn) in [f"{f}_0{i}_{S.lower()}" for f in ("index", "middle", "ring", "pinky") for i in (1, 2)]] for S in ("L", "R")}

W = lambda n: rig.matrix_world @ rig.pose.bones[n].head
WT = lambda n: rig.matrix_world @ rig.pose.bones[n].tail
def ev_pts(o):
    dg = bpy.context.evaluated_depsgraph_get(); e = o.evaluated_get(dg); me = e.to_mesh()
    pts = [o.matrix_world @ v.co for v in me.vertices]; nrm = [(o.matrix_world.to_3x3() @ v.normal).normalized() for v in me.vertices]
    e.to_mesh_clear(); return pts, nrm
def bvh(o):   # in WORLD space (FromObject gives the object's local space — wrong for the bone-parented crutches)
    dg = bpy.context.evaluated_depsgraph_get(); e = o.evaluated_get(dg); me = e.to_mesh()
    t = BVHTree.FromPolygons([o.matrix_world @ v.co for v in me.vertices], [tuple(p.vertices) for p in me.polygons]); e.to_mesh_clear(); return t
def inside(b, p, tol=0.003):
    loc, n, _, _ = b.find_nearest(p)
    return loc is not None and (p - loc).dot(n) < -tol

# ---- the ball: resting by the OUTSIDE of the kicking foot at contact (the foot turns in; the outer edge meets it), then away
RIGHT = Vector((-1, 0, 0)); FWD = Vector((0, -1, 0)); OUTW = RIGHT if KICK == "R" else -RIGHT
hit = f0 + round(0.5 * (f1 - f0))
sc.frame_set(hit); vl.update()
sp, _ = ev_pts(shoes[KICK]); edge = max(sp, key=lambda p: p.dot(OUTW))
R_BALL = 0.11
p0 = Vector((edge.x, edge.y, R_BALL)) + OUTW * (R_BALL + 0.005)
bpy.ops.mesh.primitive_uv_sphere_add(radius=R_BALL, segments=48, ring_count=24); ball = bpy.context.object; ball.name = "TestBall"
bm_ = bpy.data.materials.new("ball"); bm_.use_nodes = True
next(n for n in bm_.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (0.92, 0.92, 0.9, 1)
ball.data.materials.append(bm_); bpy.ops.object.shade_smooth()
# the launch: along the foot's own motion at contact (its outer edge, hit−1 → hit+1), 1.5× its speed (≥ 6 m/s) — the follow-through never catches the ball
def edge_at(f):
    sc.frame_set(f); vl.update(); return max(ev_pts(shoes[KICK])[0], key=lambda p: p.dot(OUTW))
vel = (edge_at(hit + 1) - edge_at(hit - 1)) * (g["FPS"] / 2.0); vel.z = max(vel.z, 0.0)
speed = max(6.0, vel.length * 1.5); kick_dir = vel.normalized() if vel.length > 1e-3 else FWD
print(f"ball launch: the foot at {vel.length:.1f} m/s → the ball {speed:.1f} m/s, direction {tuple(round(c, 2) for c in kick_dir)}")
for f in range(f0, f1 + 1):
    t = max(0.0, (f - hit) / g["FPS"])
    p = p0 + kick_dir * (speed * t) + Vector((0, 0, -4.9 * t * t)) if f > hit else p0.copy()
    p.z = max(p.z, R_BALL); ball.location = p; ball.keyframe_insert("location", frame=f)

# ---- every frame measured
rows = []
tip0 = {}
for f in range(f0, f1):
    sc.frame_set(f); vl.update()
    r = {"f": f, "t": round((f - f0) / (f1 - f0), 3)}
    bb = bvh(base); ballc = ball.location.copy()
    # (1) the floor
    tips = {}
    for S, o in crutch.items():
        pts, _ = ev_pts(o); low = min(pts, key=lambda p: p.z); tips[S] = low
        r[f"tip_{S}_cm"] = round(low.z * 100, 1)
        if low.z < 0.02:
            tip0.setdefault(S, Vector((low.x, low.y))); r[f"tip_{S}_slide_cm"] = round((Vector((low.x, low.y)) - tip0[S]).length * 100, 1)
        else: tip0.pop(S, None); r[f"tip_{S}_slide_cm"] = 0.0
    sp, _ = ev_pts(shoes[KICK]); sole = min(p.z for p in sp); r["sole_cm"] = round(sole * 100, 1)
    # (2) the stump: visible shoe vertices near the stump end
    end = WT(f"Shin_{STUMP}")
    vis_shoe = [p for S, o in shoes.items() if o and not o.hide_viewport for p in ev_pts(o)[0]]
    r["stump_shoe_remnant"] = sum(1 for p in vis_shoe if (p - end).length < 0.09)
    # (3) penetration
    bp, _ = ev_pts(body)
    r["ball_in_foot"] = sum(1 for p in sp if (p - ballc).length < R_BALL - 0.004)
    r["ball_in_crutch"] = sum(1 for o in crutch.values() for p in ev_pts(o)[0] if (p - ballc).length < R_BALL - 0.002)
    r["ball_in_stump"] = sum(1 for i in stump_ids if i < len(bp) and (bp[i] - ballc).length < R_BALL - 0.004)
    cb_ = {S: bvh(o) for S, o in crutch.items()}
    r["stump_in_crutch"] = sum(1 for i in stump_ids if i < len(bp) for S in ("L", "R") if inside(cb_[S], bp[i], 0.002))
    r["stump_below_floor_cm"] = round(min((bp[i].z for i in stump_ids if i < len(bp)), default=1) * 100, 1)
    # (4) the weight: the pelvis over the support on the floor
    sup = [Vector((p.x, p.y)) for S, p in tips.items() if p.z < 0.02]
    if sole < 0.02: foot = min(sp, key=lambda p: p.z); sup.append(Vector((foot.x, foot.y)))
    pel = Vector((W("Pelvis").x, W("Pelvis").y))
    def dist_seg(p, a, b):
        ab = b - a; k = max(0, min(1, (p - a).dot(ab) / max(ab.length_squared, 1e-9))); return (p - (a + ab * k)).length
    if len(sup) >= 3:
        s = [(sup[(i + 1) % 3] - sup[i]).x * (pel - sup[i]).y - (sup[(i + 1) % 3] - sup[i]).y * (pel - sup[i]).x for i in range(3)]
        r["pelvis_in_support"] = all(x >= 0 for x in s) or all(x <= 0 for x in s)
        r["support_off_cm"] = 0.0 if r["pelvis_in_support"] else round(min(dist_seg(pel, sup[i], sup[(i + 1) % 3]) for i in range(3)) * 100, 1)
    elif len(sup) == 2:   # swinging between the two tips: the pelvis's distance from the tip line
        r["pelvis_in_support"] = None; r["support_off_cm"] = round(dist_seg(pel, sup[0], sup[1]) * 100, 1)
    else: r["pelvis_in_support"] = False; r["support_off_cm"] = None
    r["support"] = len(sup)
    # the sleeves
    sup_pts, _ = ev_pts(suit)
    r["sleeve_in_body"] = sum(1 for i in sleeve_ids if inside(bb, sup_pts[i], 0.004))
    cl = bvh(suit); _, bn = ev_pts(body)
    r["skin_through_cloth"] = sum(1 for i, p in enumerate(bp) if i not in hand_ids and cl.ray_cast(p - bn[i] * 0.0005, -bn[i], 0.03)[0] is not None)
    for S in ("L", "R"):
        r[f"arm_raise_{S}"] = round(math.degrees(Vector((0, 0, -1)).angle(WT(f"UpperArm_{S}") - W(f"UpperArm_{S}"))))
    for S in ("L", "R"):   # the elbow bend; the handle in the fist (the fist's centre → the nearest crutch surface)
        r[f"elbow_{S}"] = round(math.degrees((WT(f"UpperArm_{S}") - W(f"UpperArm_{S}")).angle(WT(f"Forearm_{S}") - W(f"Forearm_{S}"))))
        fc = sum((bp[i] for i in fist_ids[S] if i < len(bp)), Vector()) / max(1, len(fist_ids[S]))
        loc = cb_[S].find_nearest(fc)[0]; r[f"fist_to_handle_{S}_cm"] = round((loc - fc).length * 100, 1) if loc is not None else None
        o = crutch[S]
        if o and "handle_p0" in o:
            a0, a1 = o.matrix_world @ Vector(o["handle_p0"]), o.matrix_world @ Vector(o["handle_p1"]); axd = (a1 - a0).normalized()
            def rr(q):
                d_ = q - a0; k_ = d_.dot(axd); return ((d_ - axd * k_).length, k_)
            inside_n, gaps = 0, {}
            for i in grip_ids[S]:
                if i >= len(bp): continue
                dd, kk = rr(bp[i])
                if -0.005 < kk < (a1 - a0).length + 0.005:
                    if dd < o["handle_r"] - 0.001: inside_n += 1
                    f_ = grip_of[i]; gaps[f_] = min(gaps.get(f_, 1), dd - o["handle_r"])
            r[f"grip_in_handle_{S}"] = inside_n; r[f"grip_gap_{S}_mm"] = {k: round(v * 1000) for k, v in gaps.items()}
    r["knee_kick"] = round(math.degrees((WT(f"Thigh_{KICK}") - W(f"Thigh_{KICK}")).angle(WT(f"Shin_{KICK}") - W(f"Shin_{KICK}"))))
    rows.append(r)

pre = [r for r in rows if r["f"] < hit]
KEYS = {"1_plant": rows[0]["f"], "2_lift": max(pre, key=lambda r: r["knee_kick"])["f"] if pre else rows[0]["f"], "3_contact": hit,
        "4_return": f0 + round(0.85 * (f1 - f0)), }
_taken = list(KEYS.values())   # the shoulder peak: the most arm raise, at least 4 frames from the other key frames
KEYS["5_shoulder_peak"] = max((r for r in rows if all(abs(r["f"] - x) >= 4 for x in _taken)), key=lambda r: max(r["arm_raise_L"], r["arm_raise_R"]))["f"]
by_f = {r["f"]: r for r in rows}
print("\n=== kick on crutches, OUTSIDE of the foot (stump %s, kicking %s), %d frames" % (STUMP, KICK, len(rows)))
for k, f in KEYS.items():
    r = by_f.get(f) or min(rows, key=lambda x: abs(x["f"] - f))
    print(f"  {k:<16} f{r['f']:>3}  tips L {r['tip_L_cm']:>5} R {r['tip_R_cm']:>5} cm | sole {r['sole_cm']:>5} cm | stump shoe {r['stump_shoe_remnant']} | "
          f"ball∩foot {r['ball_in_foot']} ∩crutch {r['ball_in_crutch']} ∩stump {r['ball_in_stump']} | stump∩crutch {r['stump_in_crutch']} | "
          f"grip in handle {r.get('grip_in_handle_L')}/{r.get('grip_in_handle_R')} gaps R {r.get('grip_gap_R_mm')} mm | support {r['support']} pelvis off {r['support_off_cm']} cm | elbow {r['elbow_L']}/{r['elbow_R']}° fist→handle {r['fist_to_handle_L_cm']}/{r['fist_to_handle_R_cm']} cm | sleeve in body {r['sleeve_in_body']} skin through {r['skin_through_cloth']} | arm {r['arm_raise_L']}/{r['arm_raise_R']}° knee {r['knee_kick']}°")
mx = lambda k: max((r[k] for r in rows if r.get(k) is not None), default=0)
mn = lambda k: min((r[k] for r in rows if r.get(k) is not None), default=0)
print("  whole clip: tips %s..%s / %s..%s cm, tip slide max %s / %s cm, sole %s..%s cm | stump shoe max %s | ball∩foot max %s ∩crutch max %s ∩stump max %s | "
      "stump∩crutch max %s, stump lowest %s cm | pelvis off support max %s cm | sleeve in body max %s, skin through max %s"
      % (mn("tip_L_cm"), mx("tip_L_cm"), mn("tip_R_cm"), mx("tip_R_cm"), mx("tip_L_slide_cm"), mx("tip_R_slide_cm"), mn("sole_cm"), mx("sole_cm"),
         mx("stump_shoe_remnant"), mx("ball_in_foot"), mx("ball_in_crutch"), mx("ball_in_stump"), mx("stump_in_crutch"), mn("stump_below_floor_cm"),
         mx("support_off_cm"), mx("sleeve_in_body"), mx("skin_through_cloth")))
json.dump({"keys": KEYS, "rows": rows}, open(os.path.join(OUT, "kick_check.json"), "w"), indent=1)

# ---- the five key frames, rendered (quick Cycles), the camera fixed 3/4 from the kicking side
if RENDER:
    sc.render.engine = "CYCLES"; pr = bpy.context.preferences.addons["cycles"].preferences
    try:
        pr.compute_device_type = "OPTIX"; pr.refresh_devices()
        for d in pr.devices: d.use = d.type == "OPTIX"
    except Exception: pass
    sc.cycles.device = "GPU"; sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 640, 800
    w_ = sc.world or bpy.data.worlds.new("W"); sc.world = w_; w_.use_nodes = True
    bg = next(n for n in w_.node_tree.nodes if n.type == "BACKGROUND"); bg.inputs["Color"].default_value = (0.72, 0.74, 0.76, 1); bg.inputs["Strength"].default_value = 0.8
    for nm, e, loc in (("K", 700, (2.5, -3.5, 3.5)), ("F", 300, (-3, -2.5, 2)), ("B", 350, (0, 3.5, 3))):
        l = bpy.data.lights.new(nm, "AREA"); l.energy = e; l.size = 2.5; o = bpy.data.objects.new(nm, l); sc.collection.objects.link(o)
        o.location = loc; o.rotation_euler = (Vector((0, 0, 1)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.ops.mesh.primitive_plane_add(size=30)
    cd = bpy.data.cameras.new("C"); cd.lens = 45; cam = bpy.data.objects.new("C", cd); sc.collection.objects.link(cam); sc.camera = cam
    sc.frame_set(f0); vl.update(); tgt = Vector((W("Pelvis").x, W("Pelvis").y - 0.1, 0.85))
    v = (FWD * 0.75 + OUTW * 0.66 + Vector((0, 0, 0.18))).normalized()
    cam.location = tgt + v * 3.9; cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
    for k, f in KEYS.items():
        sc.frame_set(f); sc.render.filepath = os.path.join(OUT, f"{k}_f{f:03d}.png"); bpy.ops.render.render(write_still=True)
    if "--smooth" in argv:      # the render's own smoothing (as the demo renders): the hand / the body's mesh subdivided once
        for o_ in (body, suit):
            m_ = o_.modifiers.new("render_smooth", "SUBSURF"); m_.levels = 0; m_.render_levels = 1
    if "--pose-shots" in argv:   # one stance pose (the plant frame): the front, the side, the hand close up
        sc.frame_set(f0); vl.update()
        P0 = W("Pelvis"); tg = Vector((P0.x, P0.y, 0.9))
        bp0, _ = ev_pts(body); HANDC = sum((bp0[i] for i in fist_ids[KICK] if i < len(bp0)), Vector()) / max(1, len(fist_ids[KICK]))
        for nm, v_, dist, tgt_, lens in (("front", FWD + Vector((0, 0, 0.1)), 3.4, tg, 45), ("side", OUTW + Vector((0, 0, 0.1)), 3.4, tg, 45),
                                          ("hand", (FWD * 0.5 + OUTW).normalized() + Vector((0, 0, 0.15)), 0.5, HANDC, 50),
                                          ("hand_in", (FWD * 0.6 - OUTW).normalized() + Vector((0, 0, 0.25)), 0.5, HANDC, 50)):
            cam.data.lens = lens; cam.location = tgt_ + v_.normalized() * dist
            cam.rotation_euler = (tgt_ - cam.location).to_track_quat("-Z", "Y").to_euler()
            sc.render.filepath = os.path.join(OUT, f"pose_{nm}.png"); bpy.ops.render.render(write_still=True)
    if "--video" in argv:   # the whole clip, every frame (a loop): frames → <out>/video/f_####.png
        sc.render.resolution_percentage = 75; sc.cycles.samples = max(16, SAMPLES // 2)
        sc.frame_start, sc.frame_end = f0, f1 - 1
        sc.render.filepath = os.path.join(OUT, "video", "f_"); bpy.ops.render.render(animation=True)
print("KICK CHECK DONE")
