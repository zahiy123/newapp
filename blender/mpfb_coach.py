"""
The realistic coach — built with MPFB 2 (MakeHuman for Blender) from the MakeHuman SYSTEM assets only (CC0).
Owner's decision 2026-12-28: MPFB 2 / MakeHuman, core assets only, no third-party packs. A NEW scene — the
original trainer_base_v1.blend is never opened.

  blender -b --python blender/mpfb_coach.py -- --pack <makehuman_system_assets_cc0.zip> --out <coach_mpfb.blend>

Then the clips (the same script as before — it is rig-agnostic: roles → bones, the axes measured from the body):
  blender -b <coach_mpfb.blend> --python blender/trainer_exercises.py -- --preview --export coach_preview/coach.glb

What it makes (mobile): the male_generic proxy body (not the 13k-vertex base mesh), low-poly eyes, eyebrows,
short02 hair, male_casualsuit02 (a T-shirt + trousers — the core pack has no male sport suit / shorts),
shoes05 (sneakers), the game_engine skeleton; GAMEENGINE materials (glTF-exportable), no subdivision; textures
≤2048 for the skin, ≤1024 for the rest. The main bones are renamed to the coach's names (Root, Pelvis, Torso,
Neck, Head, Shoulder_*, UpperArm_*, Forearm_*, Hand_*, Thigh_*, Shin_*, Foot_*) and the aid sockets are added
(Socket_Crutch_*, Socket_Prosthesis_*, Socket_Chair) so the clips, crutches, wheelchair, ball and stump carry over.
"""
import bpy, os, sys, importlib, math
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default
PACK = arg("--pack")
OUT = arg("--out")

M = "bl_ext.user_default.mpfb"
HS = importlib.import_module(M + ".services.humanservice").HumanService
LS = importlib.import_module(M + ".services.locationservice").LocationService

# ---- 1. the MakeHuman system assets (CC0) into MPFB's library, once
data = LS.get_user_data()
if not os.path.isdir(os.path.join(data, "clothes", "male_casualsuit02")):
    if not PACK: raise SystemExit("the system assets are not installed — pass --pack <makehuman_system_assets_cc0.zip>")
    print("asset pack:", bpy.ops.mpfb.load_pack(filepath=PACK))

# ---- 2. the human
bpy.ops.wm.read_factory_settings(use_empty=True)
human = {
    "phenotype": {"gender": 1.0, "age": 0.5, "muscle": 0.62, "weight": 0.48, "proportions": 0.7, "height": 0.55,
                  "cupsize": 0.5, "firmness": 0.5, "race": {"asian": 0.2, "african": 0.2, "caucasian": 0.6}},
    "rig": "game_engine",
    "proxy": "male_generic/male_generic.proxy",
    "skin_mhmat": "young_caucasian_male/young_caucasian_male.mhmat",
    "skin_material_type": "GAMEENGINE",
    "eyes": "low-poly/low-poly.mhclo", "eyes_material_type": "GAMEENGINE",
    "eyebrows": "eyebrow001/eyebrow001.mhclo",
    "eyelashes": "",
    "hair": "short02/short02.mhclo",
    "teeth": "", "tongue": "",
    "clothes": ["male_casualsuit02/male_casualsuit02.mhclo", "shoes05/shoes05.mhclo"],
    "clothes_material_type": "GAMEENGINE",
    "targets": [], "expressions": "", "name": "Coach",
}
settings = HS.get_default_deserialization_settings()
settings.update({"subdiv_levels": 0, "mask_helpers": True, "detailed_helpers": False, "extra_vertex_groups": True, "feet_on_ground": True,
                 "override_skin_model": "PRESET", "override_rig": "PRESET", "material_instances": "NEVER"})
basemesh = HS.deserialize_from_dict(human, settings)
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")

rig.name = "Trainer_Rig"; rig.data.name = "Trainer_Rig"

# ---- 3. mobile: no subdivision, the base mesh out (the proxy is the body), textures capped
for o in bpy.data.objects:
    if o.type != "MESH": continue
    for m in list(o.modifiers):
        if m.type == "SUBSURF": o.modifiers.remove(m)
basemesh.hide_set(True); basemesh.hide_render = True
# the budget (15–25k triangles): the hair and the shoes at half (the body / face keep their detail)
for o in bpy.data.objects:
    if o.type == "MESH" and any(k in o.name for k in ("short02", "shoes05")):
        d = o.modifiers.new("mobile_decimate", "DECIMATE"); d.ratio = 0.5
        o.modifiers.move(o.modifiers.find("mobile_decimate"), 0)   # first: before the armature
for img in bpy.data.images:
    if img.size[0] == 0: continue
    cap = 2048 if "skin" in img.name.lower() or "young_caucasian" in img.name.lower() else 1024
    if max(img.size) > cap:
        k = cap / max(img.size); img.scale(int(img.size[0] * k), int(img.size[1] * k))

# ---- 4. the coach's bone names + the aid sockets
RENAME = {"root": "Root", "pelvis": "Pelvis", "spine_02": "Torso", "neck_01": "Neck", "head": "Head"}
for s, S in (("l", "L"), ("r", "R")):
    RENAME.update({f"clavicle_{s}": f"Shoulder_{S}", f"upperarm_{s}": f"UpperArm_{S}", f"lowerarm_{s}": f"Forearm_{S}", f"hand_{s}": f"Hand_{S}",
                   f"thigh_{s}": f"Thigh_{S}", f"calf_{s}": f"Shin_{S}", f"foot_{s}": f"Foot_{S}"})
names = {b.name for b in rig.data.bones}
print("rig bones:", len(names), sorted(names)[:80])
bpy.context.view_layer.objects.active = rig
rig.hide_set(False); rig.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
eb = rig.data.edit_bones
if "root" not in names and "Root" not in names:   # a root at the floor under the pelvis (the clips move it)
    r = eb.new("Root"); r.head = (0, 0, 0); r.tail = (0, 0, 0.15)
    pel = eb.get("pelvis");
    if pel: pel.parent = r
for old, new in RENAME.items():
    b = eb.get(old)
    if b: b.name = new
def socket(name, parent, head, direction, length):
    p = eb.get(parent)
    if not p: return
    s = eb.new(name); s.head = head; s.tail = Vector(head) + Vector(direction).normalized() * length; s.parent = p; s.use_deform = False
for S in ("L", "R"):
    fa = eb.get(f"Forearm_{S}")
    if fa: socket(f"Socket_Crutch_{S}", f"Forearm_{S}", fa.tail.copy(), fa.tail - fa.head, 0.14)
    sh = eb.get(f"Shin_{S}")
    if sh: socket(f"Socket_Prosthesis_{S}", f"Shin_{S}", sh.head.copy(), sh.tail - sh.head, 0.12)
pel = eb.get("Pelvis")
if pel: socket("Socket_Chair", "Pelvis", pel.head.copy(), Vector((0, 1, 0)), 0.15)
bpy.ops.object.mode_set(mode="OBJECT")
# the vertex groups follow the bone names (Blender renames them for the rig's children; this makes sure)
for o in bpy.data.objects:
    if o.type == "MESH":
        for vg in o.vertex_groups:
            if vg.name in RENAME: vg.name = RENAME[vg.name]

# ---- 4a. the skeleton onto the body: with feet_on_ground MPFB lifts the body AFTER fitting the rig, so the bones stay
#      ~0.73 m under it (refit does not move them). Measure it: per bone, the skin it moves (the full base mesh) vs. the bone
#      itself; the median offset moves the whole skeleton (the skin binding is unchanged — rest pose = the same shape)
import statistics
gi_b = {vg.index: vg.name for vg in basemesh.vertex_groups}
acc = {}
for v in basemesh.data.vertices:
    for g in v.groups:
        if g.weight > 0.6:
            n = gi_b.get(g.group)
            if n in ('Thigh_L', 'Thigh_R', 'Shin_L', 'Shin_R', 'UpperArm_L', 'UpperArm_R', 'Forearm_L', 'Forearm_R', 'Head', 'Pelvis'):
                acc.setdefault(n, []).append(basemesh.matrix_world @ v.co)
offs = []
for n, pts in acc.items():
    b = rig.data.bones[n]; c = sum(pts, Vector()) / len(pts); mid = rig.matrix_world @ ((b.head_local + b.tail_local) / 2)
    offs.append((c - mid).z)
dzb = statistics.median(offs) if offs else 0.0
print('skeleton → body: per-bone offsets', [round(o, 3) for o in offs], '→ median', round(dzb, 3))
if abs(dzb) > 0.02:
    bpy.ops.object.mode_set(mode='EDIT')
    for b in rig.data.edit_bones:
        b.head.z += dzb; b.tail.z += dzb
    bpy.ops.object.mode_set(mode='OBJECT')

# ---- 4b. the feet on the floor: MPFB puts the skeleton's origin at the hips (the feet ~0.75 m under it) → lift the bones
#      and the meshes together (the skin binding stays), the Root back on the floor under the pelvis
import bmesh
from mathutils import Matrix
shoes = [o for o in bpy.data.objects if o.type == 'MESH' and 'shoes' in o.name]
low = min((o.matrix_world @ v.co).z for o in (shoes or [o for o in bpy.data.objects if o.type == 'MESH']) for v in o.data.vertices)
dz = -low
bpy.ops.object.mode_set(mode='EDIT')
for b in rig.data.edit_bones:
    b.head.z += dz; b.tail.z += dz
r = rig.data.edit_bones.get('Root')
if r:
    r.head = (0, 0, 0); r.tail = (0, 0, 0.15)
bpy.ops.object.mode_set(mode='OBJECT')
for o in bpy.data.objects:
    if o.type == 'MESH': o.data.transform(Matrix.Translation((0, 0, dz))); o.data.update()
print(f'lifted {dz:.3f} m: the soles on the floor')

# ---- 4c. no skin through the clothes: the proxy body is not masked by the clothes' delete groups (only the base mesh is) →
#      delete the body faces the T-shirt / trousers / shoes cover (by the bone that moves them), keep the face, neck, forearms, hands
body = next(o for o in bpy.data.objects if o.type == 'MESH' and 'male_generic' in o.name)
COVERED = ('Pelvis', 'spine_01', 'Torso', 'spine_03', 'Shoulder_L', 'Shoulder_R', 'Thigh_L', 'Thigh_R', 'Shin_L', 'Shin_R', 'Foot_L', 'Foot_R', 'ball_l', 'ball_r')
gi = {vg.index: vg.name for vg in body.vertex_groups}
neck_z = rig.data.bones['Neck'].head_local.z
ua = {S: (rig.data.bones['UpperArm_' + S].head_local, rig.data.bones['UpperArm_' + S].tail_local) for S in ('L', 'R')}
kill = set()
for v in body.data.vertices:
    if not v.groups: continue
    g = max(v.groups, key=lambda x: x.weight); n = gi.get(g.group, '')
    if n in COVERED:
        if n in ('spine_03', 'Shoulder_L', 'Shoulder_R') and v.co.z > neck_z - 0.07: continue   # the collar edge stays closed
        kill.add(v.index); continue
    if n.startswith('UpperArm_'):   # the sleeve covers the upper ~45% of the upper arm
        h, t = ua[n[-1]]; d = t - h; k = (v.co - h).dot(d) / d.length_squared
        if k < 0.45: kill.add(v.index)
bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
bmesh.ops.delete(bm, geom=[bm.verts[i] for i in kill], context='VERTS'); bm.to_mesh(body.data); bm.free(); body.data.update()
print(f'body under the clothes removed: {len(kill)} vertices')

# ---- 5. the report: triangles per mesh (visible ones = what is exported)
tot = 0
for o in rig.children_recursive:
    if o.type != "MESH" or o.hide_get() or o.hide_render: continue
    dg = bpy.context.evaluated_depsgraph_get(); ev = o.evaluated_get(dg); me = ev.to_mesh()
    me.calc_loop_triangles(); n = len(me.loop_triangles); ev.to_mesh_clear(); tot += n
    print(f"  mesh {o.name:<34} {n:>6} triangles")
print("TRIANGLES total", tot)
print("TEXTURES", [(i.name, tuple(i.size)) for i in bpy.data.images if i.size[0]])
if OUT:
    bpy.ops.wm.save_as_mainfile(filepath=OUT)
    print("saved", OUT)
