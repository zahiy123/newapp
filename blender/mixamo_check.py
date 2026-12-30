"""
4 test clips on a Mixamo coach (owner 2026-12-30), OUTSIDE the app: the skeleton, the hands, the scale, the aids.
The library's own solver (calibrate → build_action) on a prepared copy (blender/mixamo_coach.py); nothing exported, nothing saved.

  blender -b <prepared>.blend --python blender/mixamo_check.py -- --out <dir> [--samples 48]

  squat · amputeeKick (crutches, the stump L) · wheelchairShooting (the chair, a ball) · shadowStroke (a tennis racket)
Per test: 4 key frames + a hand close-up, rendered; the metrics: the floor, the crutch tips / the fist on the handle, the seat,
the racket in the fist, the finger curl axis found on this rig, the body's facing / sides as calibrate measured them.
"""
import bpy, sys, os, math, json, runpy
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
from bpy_extras import anim_utils

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
arg = lambda k, d=None: argv[argv.index(k) + 1] if k in argv else d
OUT, SAMPLES = arg("--out"), int(arg("--samples", "48"))
os.makedirs(OUT, exist_ok=True)
sc = bpy.context.scene; vl = bpy.context.view_layer
T = runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "trainer_exercises.py"), run_name="mixamo_check")
g = T["build_action"].__globals__
rig = g["get_rig"](); sc.render.fps = g["FPS"]
g["calibrate"](rig)
FR = g["FRAME"]; print("calibrate: forward", tuple(round(c, 2) for c in FR["forward"]), "up", tuple(round(c, 2) for c in FR["yaw"]), "| sides swapped:", FR.get("swap"), "| from", FR.get("facing"))
body = g["_body_mesh"](rig); print("the skin:", body.name)
for m in body.modifiers:
    if m.type == "MASK": m.show_viewport = False
W = lambda n: rig.matrix_world @ rig.pose.bones[n].head
WT = lambda n: rig.matrix_world @ rig.pose.bones[n].tail
FING = ("index", "middle", "ring", "pinky", "thumb")
def reset():   # the fingers (no keys: posed by hand, in quaternions) + every scale; the clip's bones keep their own rotation mode (XYZ keys)
    for pb in rig.pose.bones:
        pb.scale = (1, 1, 1)
        if pb.name.split("_")[0] in FING: pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = (1, 0, 0, 0)
    vl.update()

# ---- the finger curl axis of THIS rig: the one that brings the middle fingertip closest to the wrist (a fist), per side
found = {}
for S in ("L", "R"):
    s = S.lower(); best = None
    for ax in ("X", "Z"):
        for sg in (1, -1):
            reset()
            for pb in rig.pose.bones: pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
            for f in ("index", "middle", "ring", "pinky"):
                for i in (1, 2, 3):
                    pb = rig.pose.bones[f"{f}_0{i}_{s}"]; pb.rotation_quaternion = Matrix.Rotation(math.radians(sg * 75), 4, ax).to_quaternion()
            vl.update(); d = (WT(f"middle_03_{s}") - W(f"Hand_{S}")).length
            if best is None or d < best[0]: best = (d, ax, sg)
    found[S] = best[1:]; print(f"finger curl axis {S}: {best[1]}, sign {best[2]:+d} (the tip {best[0] * 100:.1f} cm from the wrist)")
reset()
if found["L"] != found["R"]: print("  ⚠ the two hands curl about different axes / signs — the grip uses each side's own")
g["GRIP_AXIS"] = dict(found)          # each hand its own curl axis / sign
g["GRIP_LIMIT"] = {"01": 85, "02": 100, "03": 80}   # this hand mesh holds a deeper bend than the MakeHuman proxy (checked in the close-ups)
# the palm's normal, in each hand bone's own space (rest): where the middle fingertip goes when the finger curls, ⊥ the finger and the knuckles
reset()
PALM_LOCAL = {}
for S_ in ("L", "R"):
    s_ = S_.lower(); pb_h = rig.pose.bones[f"Hand_{S_}"]
    tip0 = WT(f"middle_03_{s_}").copy(); ac_ = (W(f"index_01_{s_}") - W(f"pinky_01_{s_}")).normalized(); al_ = (W(f"middle_01_{s_}") - W(f"Hand_{S_}")).normalized()
    for i in (1, 2, 3):
        b_ = rig.pose.bones[f"middle_0{i}_{s_}"]; b_.rotation_mode = "QUATERNION"; b_.rotation_quaternion = Matrix.Rotation(math.radians(found[S_][1] * 45), 4, found[S_][0]).to_quaternion()
    vl.update(); dv = WT(f"middle_03_{s_}") - tip0; dv = dv - ac_ * dv.dot(ac_); dv = (dv - al_ * dv.dot(al_)).normalized()
    PALM_LOCAL[S_] = (rig.matrix_world @ pb_h.matrix).to_3x3().inverted() @ dv
    reset()
def set_axis(S): pass

# ---- the aids: crutches (fitted to the fist), the racket (fitted the same way), the chair, a ball
set_axis("L"); fitL = g["_fit_hand"](rig, "L", g["GRIP_CURL"]); set_axis("R")
g["add_crutches"](rig)        # its own per-side grip uses GRIP_AXIS — run per side below if the sides differ
grips = {S: json.loads(rig[f"grip_{S}"]) for S in ("L", "R") if f"grip_{S}" in rig}
crutch = {S: bpy.data.objects.get(f"Coach_Crutch_{S}") for S in ("L", "R")}
def mat(name, rgb, rough=0.5, metal=0.0, alpha=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal; b.inputs["Alpha"].default_value = alpha
    return m
def tube(p0, p1, r, segs=10): return g["_tube"](p0, p1, r, segs)
# the racket: the handle through the right fist (the library's grip fit), the head beyond the index side, the face along the palm
set_axis("R"); fitR = g["_fit_hand"](rig, "R", g["GRIP_CURL"])
racket = None
if fitR:
    pb_ = rig.pose.bones; ac0 = fitR["across"].normalized()
    along = (pb_["middle_01_r"].head - pb_["Hand_R"].head); along = (along - ac0 * along.dot(ac0)).normalized()
    ac = (ac0 + along).normalized()                       # the racket's axis: 45° from the knuckle line toward the fingers (a shake-hands grip)
    curlR, hc, hr, gapsR, insR = g["solve_grip"](rig, "R", fitR["fist"], ac)
    grips["R_racket"] = curlR
    along = (ac0 - along); along = (along - ac * along.dot(ac)).normalized()   # in the palm's plane, ⊥ the racket: the face spans (ac, along)
    h0, h1 = hc - ac * 0.06, hc + ac * 0.13; head_c = h1 + ac * 0.17
    vs, fs, mi = [], [], []
    def add(part, m):
        n0 = len(vs); vs.extend(part[0]); fs.extend([tuple(i + n0 for i in f) for f in part[1]]); mi.extend([m] * len(part[1]))
    add(tube(h0, h1, max(hr, 0.013), 12), 1)
    ring = [head_c + ac * 0.165 * math.cos(2 * math.pi * k / 40) + along * 0.125 * math.sin(2 * math.pi * k / 40) for k in range(40)]
    for k in range(40): add(tube(ring[k], ring[(k + 1) % 40], 0.007, 8), 0)
    add(tube(h1, ring[20], 0.008, 8), 0)
    for k in range(-5, 6):   # the strings
        add(tube(head_c + along * 0.02 * k - ac * 0.16 * math.sqrt(max(0, 1 - (0.02 * k / 0.125) ** 2)), head_c + along * 0.02 * k + ac * 0.16 * math.sqrt(max(0, 1 - (0.02 * k / 0.125) ** 2)), 0.0012, 5), 2)
        add(tube(head_c + ac * 0.026 * k - along * 0.12 * math.sqrt(max(0, 1 - (0.026 * k / 0.165) ** 2)), head_c + ac * 0.026 * k + along * 0.12 * math.sqrt(max(0, 1 - (0.026 * k / 0.165) ** 2)), 0.0012, 5), 2)
    me = bpy.data.meshes.new("Coach_Racket"); me.from_pydata([tuple(v) for v in vs], [], fs)
    for m in (mat("racket_frame", (0.05, 0.25, 0.7), 0.35, 0.3), mat("racket_grip", (0.06, 0.06, 0.07), 0.8), mat("racket_strings", (0.92, 0.92, 0.85), 0.5)): me.materials.append(m)
    for p, m in zip(me.polygons, mi): p.material_index = m; p.use_smooth = True
    racket = bpy.data.objects.new("Coach_Racket", me); sc.collection.objects.link(racket)
    reset(); racket.parent = rig; racket.parent_type = "BONE"; racket.parent_bone = "Hand_R"; vl.update(); racket.matrix_world = Matrix.Identity(4)
    racket["handle"] = [*h0, *h1, max(hr, 0.013)]
    print(f"racket: the handle r {max(hr, 0.013) * 100:.1f} cm in the right fist | skin → handle (mm) {gapsR} | skin inside {insR}")
# the chair (the preview's geometry, three (x, y, z) → Blender (x, -z, y) for a coach facing -Y; turned to this rig's forward)
chair = bpy.data.objects.new("Coach_Chair", None); sc.collection.objects.link(chair)
dark, metal = mat("chair", (0.09, 0.11, 0.15), 0.55, 0.2), mat("chair_metal", (0.75, 0.77, 0.8), 0.3, 1.0)
def cbox(size, loc, m):
    bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object; o.scale = size; o.location = loc
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); o.parent = chair; o.data.materials.append(m); return o
def ctorus(R, r, loc, m):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=64, minor_segments=12)
    o = bpy.context.object; o.rotation_euler = (0, math.pi / 2, 0); o.location = loc; bpy.ops.object.shade_smooth(); o.parent = chair; o.data.materials.append(m); return o
cbox((0.46, 0.44, 0.05), (0, -0.05, 0.47), dark); bk = cbox((0.44, 0.025, 0.36), (0, 0.19, 0.7), dark); bk.rotation_euler = (math.radians(-8), 0, 0)
FR_top = FR.get("footrest_top", 0.075)   # the footrest under THIS body's soles (calibrate: the seat − the shin − the ankle)
cbox((0.34, 0.16, 0.03), (0, -0.4, FR_top - 0.015), dark)
bpy.ops.mesh.primitive_cylinder_add(radius=0.012, depth=max(0.02, FR_top), location=(0, -0.33, FR_top / 2)); _st = bpy.context.object; _st.parent = chair; _st.data.materials.append(dark)
for x in (-0.29, 0.29): ctorus(0.28, 0.025, (x, 0.02, 0.3), metal); ctorus(0.06, 0.018, (x * 0.8, -0.36, 0.07), dark)
chair_yaw0 = math.atan2(FR["forward"].x, -FR["forward"].y)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.11, segments=40, ring_count=20); ball = bpy.context.object; ball.name = "Coach_Ball"
ball.data.materials.append(mat("ball", (0.92, 0.5, 0.15), 0.6)); bpy.ops.object.shade_smooth()

# ---- the tests
TESTS = [
    dict(key="squat", he="סקוואט", keys=(0.0, 0.25, 0.5, 0.75), cam=55, grip=None, crutch=False, chair=False, racket=False, ball=None, stump=None),
    dict(key="amputeeKick", he="בעיטה בקביים", keys=(0.05, 0.38, 0.5, 0.8), cam=40, grip="crutch", crutch=True, chair=False, racket=False, ball="kick", stump="L"),
    dict(key="wheelchairShooting", he="זריקה מכיסא גלגלים", keys=(0.15, 0.35, 0.55, 0.8), cam=60, grip=None, crutch=False, chair=True, racket=False, ball="shot", stump=None),
    dict(key="shadowStroke", he="פורהנד בצל", keys=(0.0, 0.15, 0.25, 0.5), cam=30, grip="racket", crutch=False, chair=False, racket=True, ball=None, stump=None),
]
RELAX = ({"01": 16, "02": 22, "03": 16}, {"01": 8, "02": 12, "03": 10})
def fingers(test):
    for pb in rig.pose.bones:
        p = pb.name.split("_")
        if p[0] in FING and len(p) >= 3:
            S = "L" if pb.name.endswith("_l") else "R"
            src = grips.get("R_racket") if (test["grip"] == "racket" and S == "R") else (grips.get(S) if test["grip"] == "crutch" else None)
            v = src.get(pb.name) if src else None
            x, z = (v if v else ((RELAX[1] if p[0] == "thumb" else RELAX[0]).get(p[1], 0), 0))
            pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = g["_curl_q"](x, z, S)
shoes = {S: next((o for o in bpy.data.objects if o.type == "MESH" and "neaker" in o.name and o.name.endswith("_" + S)), None) for S in ("L", "R")}
def ev_pts(o):
    dg = bpy.context.evaluated_depsgraph_get(); e = o.evaluated_get(dg); me = e.to_mesh(); pts = [o.matrix_world @ v.co for v in me.vertices]; e.to_mesh_clear(); return pts

# the studio
sc.render.engine = "CYCLES"; pr = bpy.context.preferences.addons["cycles"].preferences
try:
    pr.compute_device_type = "OPTIX"; pr.refresh_devices()
    for d in pr.devices: d.use = d.type == "OPTIX"
except Exception: pass
sc.cycles.device = "GPU"; sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True
w_ = sc.world or bpy.data.worlds.new("W"); sc.world = w_; w_.use_nodes = True
bgn = next(n for n in w_.node_tree.nodes if n.type == "BACKGROUND"); bgn.inputs["Color"].default_value = (0.72, 0.74, 0.77, 1); bgn.inputs["Strength"].default_value = 0.8
for o in bpy.data.objects:
    if o.type == "LIGHT": o.hide_render = True
for nm, e, loc in (("K", 800, (2.5, -3.5, 3.5)), ("F", 320, (-3, -2.5, 2)), ("B", 380, (0, 3.5, 3))):
    l = bpy.data.lights.new(nm, "AREA"); l.energy = e; l.size = 2.5; o = bpy.data.objects.new(nm, l); sc.collection.objects.link(o)
    o.location = loc; o.rotation_euler = (Vector((0, 0, 1)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
bpy.ops.mesh.primitive_plane_add(size=30); floor = bpy.context.object
cd = bpy.data.cameras.new("C"); cam = bpy.data.objects.new("C", cd); sc.collection.objects.link(cam); sc.camera = cam
FWD = FR["forward"].copy(); LEFT = FR["pitch"].copy(); UP = Vector((0, 0, 1))

report = {"axis": {k: list(v) for k, v in found.items()}, "tests": {}}
for test in TESTS:
    ex = g["EXERCISES"][test["key"]]
    act, meta = g["build_action"](rig, test["key"], ex)
    rig.animation_data.action = act
    if act.slots: rig.animation_data.action_slot = act.slots[0]
    cb = anim_utils.action_get_channelbag_for_slot(act, act.slots[0])
    st = test["stump"]
    for fc in list(cb.fcurves):
        if fc.data_path.startswith('pose.bones["'):
            bn = fc.data_path.split('"')[1]
            if bn.split("_")[0] in FING or (st and bn in (f"Shin_{st}", f"Foot_{st}") and fc.data_path.endswith("scale")): cb.fcurves.remove(fc)
    reset(); fingers(test)
    if st: rig.pose.bones[f"Shin_{st}"].scale = (1, 0.45, 1); rig.pose.bones[f"Foot_{st}"].scale = (0.001,) * 3
    for S, o in shoes.items():
        if o: o.hide_render = o.hide_viewport = (S == st)
    for o in crutch.values():
        if o: o.hide_render = o.hide_viewport = not test["crutch"]
    if racket: racket.hide_render = racket.hide_viewport = not test["racket"]
    for o in [chair] + list(chair.children): o.hide_render = o.hide_viewport = not test["chair"]
    ball.hide_render = ball.hide_viewport = test["ball"] is None
    f0, f1 = (int(x) for x in act.frame_range)
    # the chair follows the root (its floor position + its turn); the ball: on the kicking toe / between the hands until the release
    if chair.animation_data: chair.animation_data_clear()
    if ball.animation_data: ball.animation_data_clear()
    rest_root = rig.data.bones["Root"].matrix_local
    for f in range(f0, f1 + 1):
        sc.frame_set(f); vl.update()
        if test["chair"]:
            pb = rig.pose.bones["Root"]; wm = rig.matrix_world @ pb.matrix
            chair.location = (wm.translation.x, wm.translation.y, 0); chair.rotation_euler = (0, 0, chair_yaw0 + (pb.matrix @ rest_root.inverted()).to_euler().z)
            chair.keyframe_insert("location", frame=f); chair.keyframe_insert("rotation_euler", frame=f)
    if test["ball"] == "kick":
        hit = f0 + round(0.5 * (f1 - f0)); sc.frame_set(hit); vl.update()
        toe = WT("ball_r") if "ball_r" in rig.pose.bones else WT("Foot_R"); p0 = Vector((toe.x, toe.y, 0.11)) + FWD * 0.13
        sc.frame_set(hit - 1); a = WT("Foot_R").copy(); sc.frame_set(hit + 1); b = WT("Foot_R").copy(); v = (b - a) * (g["FPS"] / 2); v.z = max(0.0, v.z)
        sp = max(6.0, v.length * 1.5); dv = v.normalized() if v.length > 1e-3 else FWD
        for f in range(f0, f1 + 1):
            t = max(0.0, (f - hit) / g["FPS"]); p = p0 + dv * sp * t + Vector((0, 0, -4.9 * t * t)) if f > hit else p0.copy(); p.z = max(p.z, 0.11)
            ball.location = p; ball.keyframe_insert("location", frame=f)
    if test["ball"] == "shot":   # on the right palm (the shooting hand) until the release, then along the hand's own motion
        rel = f0 + round(0.55 * (f1 - f0))
        def on_palm():
            vl.update(); pb_h = rig.pose.bones["Hand_R"]; n_ = ((rig.matrix_world @ pb_h.matrix).to_3x3() @ PALM_LOCAL["R"]).normalized()
            c_ = (W("Hand_R") + W("middle_01_r")) / 2
            return c_ + n_ * (0.11 + 0.016)
        track = {}
        for f in range(f0, min(f1, rel + 1) + 1): sc.frame_set(f); track[f] = on_palm()
        v_ = (track[rel] - track[rel - 2]) * (g["FPS"] / 2); sp_ = max(6.0, v_.length * 1.3); dv_ = v_.normalized() if v_.length > 1e-3 else (FWD * 0.55 + UP * 0.83).normalized()
        for f in range(f0, f1 + 1):
            if f <= rel: p = track[f]
            else: t = (f - rel) / g["FPS"]; p = track[rel] + dv_ * sp_ * t + Vector((0, 0, -4.9 * t * t))
            ball.location = p; ball.keyframe_insert("location", frame=f)
        sc.frame_set(rel - 3); vl.update()
        bp_ = ball.location.copy(); pts_h = [W(n) for n in ("Hand_R", "middle_01_r", "index_01_r", "pinky_01_r")]
        print(f"  the ball on the palm: its surface → the palm (bones) {min((q - bp_).length for q in pts_h) * 100 - 11:.1f} cm")
    # the metrics over the clip
    m = {"frames": f1 - f0}
    soles = []; tips = []; fist_gap = []; seat = []; rk = []
    for f in range(f0, f1, 2):
        sc.frame_set(f); vl.update()
        for S, o in shoes.items():
            if o and not o.hide_viewport: soles.append(min(p.z for p in ev_pts(o)))
        if test["crutch"]:
            for o in crutch.values(): tips.append(min(p.z for p in ev_pts(o)))
        if test["chair"]: seat.append(W("Pelvis").z)
    m["sole_cm"] = (round(min(soles) * 100, 1), round(max(soles) * 100, 1)) if soles else None
    if test["chair"] and soles:   # the footrest where THIS pose's soles land (the estimate from the shin + the ankle kept for the report)
        fr_fit = sum(soles) / len(soles); fr_est = FR_top
        for c_ in chair.children:
            if c_.type == "MESH" and abs(c_.dimensions.z - 0.03) < 0.005 and abs(c_.dimensions.y - 0.16) < 0.005: c_.location.z = fr_fit - 0.015
        print(f"  the footrest: the estimate (seat − shin − ankle) {fr_est * 100:.1f} cm, the soles land at {fr_fit * 100:.1f} cm → set there (the gap {abs(fr_est - fr_fit) * 100:.1f} cm)")
        m["footrest_est_cm"], m["footrest_fit_cm"] = round(fr_est * 100, 1), round(fr_fit * 100, 1)
    if test["key"] in ("wheelchairShooting", "shadowStroke"):   # is it the floor, or the measurement?
        fm = f0 + (f1 - f0) // 2; sc.frame_set(fm); vl.update()
        for S_, o in shoes.items():
            pts_ = ev_pts(o); low_ = min(pts_, key=lambda q: q.z); heel_ = W(f"Foot_{S_}"); toe_ = W(f"ball_{S_.lower()}") if f"ball_{S_.lower()}" in rig.pose.bones else WT(f"Foot_{S_}")
            below = sum(1 for q in pts_ if q.z < -0.003) / len(pts_)
            print(f"  feet {test['key']} {S_}: the shoe's lowest point {low_.z * 100:.1f} cm, {below * 100:.0f}% of the shoe under the floor | the ankle (bone) {heel_.z * 100:.1f} cm, the toe joint {toe_.z * 100:.1f} cm")
        if test["chair"]:
            print(f"  the footrest's top: {FR_top * 100:.1f} cm (the soles should stand on it)")
        tg = (W("Foot_L") + W("Foot_R")) / 2; tg.z = 0.04
        cam.location = tg + (-LEFT * 1.0 + FWD * 0.15 + UP * 0.05).normalized() * 0.9; cam.rotation_euler = (tg - cam.location).to_track_quat("-Z", "Y").to_euler()
        sc.render.resolution_x, sc.render.resolution_y = 600, 400; cd.lens = 50
        sc.render.filepath = os.path.join(OUT, f"{test['key']}_feet.png"); bpy.ops.render.render(write_still=True)
    if tips: m["crutch_tip_cm"] = (round(min(tips) * 100, 1), round(max(tips) * 100, 1))
    if seat: m["pelvis_height_cm"] = (round(min(seat) * 100, 1), round(max(seat) * 100, 1))
    report["tests"][test["key"]] = m
    print(f"=== {test['key']} ({test['he']}): {m}")
    # the renders: 4 key frames (a fixed camera, 3/4 from the right) + the hand close up at the third
    pts = []
    for f in range(f0, f1, max(1, (f1 - f0) // 10)):
        sc.frame_set(f); vl.update(); pts += [W(pb.name) for pb in rig.pose.bones if not pb.name.startswith("Socket")]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), 0)); hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    ctr = (lo + hi) / 2; ctr.z = 0.85 if not test["chair"] else 0.7
    az = math.radians(test["cam"]); view = (FWD * math.cos(az) - LEFT * math.sin(az)).normalized() + UP * 0.14
    sc.render.resolution_x, sc.render.resolution_y = 600, 750; cd.lens = 45
    cam.location = ctr + view.normalized() * 4.2; cam.rotation_euler = (ctr - cam.location).to_track_quat("-Z", "Y").to_euler()
    for i, t in enumerate(test["keys"]):
        sc.frame_set(f0 + round(t * (f1 - f0))); sc.render.filepath = os.path.join(OUT, f"{test['key']}_{i + 1}.png"); bpy.ops.render.render(write_still=True)
    hs = "R"; sc.frame_set(f0 + round(test["keys"][2] * (f1 - f0))); vl.update()
    hcn = (W(f"Hand_{hs}") + W(f"middle_02_{hs.lower()}")) / 2
    sc.render.resolution_x = sc.render.resolution_y = 600; cd.lens = 55
    vv = (FWD * 0.6 - LEFT * 0.8 + UP * 0.3).normalized()
    cam.location = hcn + vv * 0.42; cam.rotation_euler = (hcn - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = os.path.join(OUT, f"{test['key']}_hand.png"); bpy.ops.render.render(write_still=True)
    if st:   # the stump close up (the side view at the stand frame)
        sc.frame_set(f0); vl.update(); tg = WT(f"Shin_{st}") + UP * 0.08
        cam.location = tg + (-LEFT if st == "L" else LEFT) * -0.0 + (FWD * 0.5 + (LEFT if st == "L" else -LEFT) * 0.85 + UP * 0.1).normalized() * 0.7
        cam.rotation_euler = (tg - cam.location).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = os.path.join(OUT, f"{test['key']}_stump.png"); bpy.ops.render.render(write_still=True)
json.dump(report, open(os.path.join(OUT, "mixamo_check.json"), "w"), indent=1)
print("MIXAMO CHECK DONE")
