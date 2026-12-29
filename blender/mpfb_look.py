"""
The coach's LOOK only (owner 2026-12-28, stage 1): the mesh + weights + textures of coach_mpfb_v1.blend, the 302 clips UNCHANGED
(the fingers / hands carry no keys, so their rest change does not touch a single clip). Re-exports the glb (WebP + glb_slim).

  blender -b coach_mpfb_v1.blend --python blender/mpfb_look.py -- --export coach_preview/coach.glb [--save]

  1. the hands: the fingers shorter (×0.86 from the knuckles) and the palm a little (×0.94 from the wrist), mesh AND bones together,
     blended by the skin weights so the wrist stays seamless
  2. the stump: the shoe's skin weights moved from the shin to the foot (the stump hides the whole shoe, no remnant at its end)
  3. the textures: WebP quality 86 (was 80) — the face / the fabric read cleaner, still inside the mobile budget
"""
import bpy, sys, os, runpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[argv.index("--export") + 1] if "--export" in argv else None
SAVE = "--save" in argv
SAVE_AS = argv[argv.index("--save-as") + 1] if "--save-as" in argv else None
rig = bpy.data.objects["Trainer_Rig"]
body = next(o for o in bpy.data.objects if o.type == "MESH" and "male_generic" in o.name)
FINGER_K, PALM_K = 0.80, 0.93
FINGERS = [b.name for b in rig.data.bones if b.name.split("_")[0] in ("index", "middle", "ring", "pinky", "thumb")]

# ---- 1. the hands (rest pose; every clip keeps its keys)
for o in bpy.data.objects: o.select_set(False)
bpy.context.view_layer.objects.active = rig; rig.hide_set(False)
for a in (rig.animation_data.action,) if rig.animation_data else (): pass
if rig.animation_data: rig.animation_data.action = None
for pb in rig.pose.bones: pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
wrists = {S: rig.data.bones[f"Hand_{S}"].head_local.copy() for S in ("L", "R")}
knuckle = {}
for S, s in (("L", "l"), ("R", "r")):
    ks = [rig.data.bones[f"{f}_01_{s}"].head_local for f in ("index", "middle", "ring", "pinky") if f"{f}_01_{s}" in rig.data.bones]
    knuckle[S] = sum(ks, Vector()) / len(ks)
side_of = lambda name: "L" if name.endswith("_l") or name.endswith("_L") else "R"
def shrink(p, S, k_f, k_p):   # palm from the wrist, then the fingers from the knuckle line
    w, kn = wrists[S], knuckle[S]
    p = w + (p - w) * k_p; kn2 = w + (kn - w) * k_p
    return kn2 + (p - kn2) * k_f, kn2
bpy.ops.object.mode_set(mode="EDIT")
eb = rig.data.edit_bones
for S, s in (("L", "l"), ("R", "r")):
    for b in eb:
        if b.name in FINGERS and b.name.endswith("_" + s):
            b.head, _ = shrink(b.head.copy(), S, FINGER_K, PALM_K); b.tail, _ = shrink(b.tail.copy(), S, FINGER_K, PALM_K)
bpy.ops.object.mode_set(mode="OBJECT")
gi = {vg.index: vg.name for vg in body.vertex_groups}
inv = body.matrix_world.inverted()
moved = 0
for v in body.data.vertices:
    wf = {"L": 0.0, "R": 0.0}; wh = {"L": 0.0, "R": 0.0}
    for g in v.groups:
        n = gi.get(g.group, "")
        if n in FINGERS: wf[side_of(n)] += g.weight
        elif n in ("Hand_L", "Hand_R"): wh[n[-1]] += g.weight
    for S in ("L", "R"):
        if wf[S] + wh[S] < 1e-3: continue
        p = body.matrix_world @ v.co
        full, _ = shrink(p.copy(), S, FINGER_K, PALM_K)
        palm_only = wrists[S] + (p - wrists[S]) * PALM_K
        t = min(1.0, wf[S] + wh[S]); kf = wf[S] / max(1e-6, wf[S] + wh[S])
        target = palm_only.lerp(full, kf)
        v.co = inv @ p.lerp(target, t); moved += 1
body.data.update()
print(f"hands: {moved} vertices, the fingers ×{FINGER_K} + the palm ×{PALM_K} (mesh + {len(FINGERS)} bones)")

# ---- 2. the shoe: the shin weights → the foot (the stump scales the foot to nothing → no shoe remnant)
shoes = next((o for o in bpy.data.objects if o.type == "MESH" and "shoes" in o.name), None)
if shoes and "--hands-only" not in argv:   # 12-29: on a healthy leg this leaves the shoe collar rigid — the v3 coach skips it
    n = 0
    for S in ("L", "R"):
        gs, gf = shoes.vertex_groups.get(f"Shin_{S}"), shoes.vertex_groups.get(f"Foot_{S}") or shoes.vertex_groups.new(name=f"Foot_{S}")
        if not gs: continue
        for v in shoes.data.vertices:
            w = next((g.weight for g in v.groups if g.group == gs.index), 0.0)
            if w > 0:
                cur = next((g.weight for g in v.groups if g.group == gf.index), 0.0)
                gf.add([v.index], min(1.0, cur + w), "REPLACE"); gs.remove([v.index]); n += 1
    print(f"shoe: {n} vertices moved from the shin to the foot")

# ---- 3. export with the coach pipeline (the same selection, WebP, glb_slim) — the events JSON stays (the clips are unchanged)
if OUT:
    T = runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "trainer_exercises.py"), run_name="look")
    g = T["export_glb"].__globals__
    g["EVENTS_JSON"] = False
    g["IMAGE_QUALITY"] = 82          # the face / the fabric read cleaner, still inside the mobile budget
    g["export_glb"](rig, OUT, {})
if SAVE_AS:
    bpy.ops.wm.save_as_mainfile(filepath=SAVE_AS); print("saved", SAVE_AS)
elif SAVE:
    bpy.ops.wm.save_mainfile()
    print("saved", bpy.data.filepath)
