"""
v3 — the coach's LOOK after the owner's reference photo (2026-12-29, Desktop\\מאמן\\image.png): an athletic man, a fitted navy
T-shirt (no logo), black shorts above the knee, dark gray running shoes, short brown hair. MPFB only, on the computer.
A copy of mpfb_coach.py with the look changed; the skeleton / bone names / sockets are the same, so the clips carry over.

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
    "phenotype": {"gender": 1.0, "age": 0.45, "muscle": 1.0, "weight": 0.5, "proportions": 1.0, "height": 0.6,
                  "cupsize": 0.5, "firmness": 0.5, "race": {"asian": 0.05, "african": 0.05, "caucasian": 0.9}},   # athletic, lean
    "rig": "game_engine",
    "proxy": "male_generic/male_generic.proxy",
    "skin_mhmat": "young_caucasian_male/young_caucasian_male.mhmat",
    "skin_material_type": "GAMEENGINE",
    "eyes": "low-poly/low-poly.mhclo", "eyes_material_type": "GAMEENGINE",
    "eyebrows": "eyebrow001/eyebrow001.mhclo",
    "eyelashes": "eyelashes01/eyelashes01.mhclo",
    "hair": "short02/short02.mhclo",
    "teeth": "", "tongue": "",
    "clothes": ["male_casualsuit04/male_casualsuit04.mhclo", "shoes02/shoes02.mhclo"],   # a T-shirt + jeans → shorts below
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
    if o.type == "MESH" and any(k in o.name for k in ("short02", "shoes02")):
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
for m in list(body.modifiers):
    if m.type == 'MASK' and 'casualsuit04' in m.name: body.modifiers.remove(m)
COVERED = ('Pelvis', 'spine_01', 'Torso', 'spine_03', 'Shoulder_L', 'Shoulder_R', 'Foot_L', 'Foot_R', 'ball_l', 'ball_r')
th = {S: (rig.data.bones['Thigh_' + S].head_local, rig.data.bones['Thigh_' + S].tail_local) for S in ('L', 'R')}
SHORTS_K = 0.74   # the shorts end ~a quarter of the thigh above the knee (the photo)
BONE_NAMES = {b.name for b in rig.data.bones}
def dominant(v, names):   # the strongest BONE (MPFB adds Delete.* / helper groups with weight 1 — not bones)
    gs = [g for g in v.groups if names.get(g.group, '') in BONE_NAMES]
    return names.get(max(gs, key=lambda x: x.weight).group, '') if gs else ''
gi = {vg.index: vg.name for vg in body.vertex_groups}
neck_z = rig.data.bones['Neck'].head_local.z
ua = {S: (rig.data.bones['UpperArm_' + S].head_local, rig.data.bones['UpperArm_' + S].tail_local) for S in ('L', 'R')}
kill = set()
for v in body.data.vertices:
    n = dominant(v, gi)
    if not n: continue
    if n in COVERED:
        if n in ('spine_03', 'Shoulder_L', 'Shoulder_R') and v.co.z > neck_z - 0.07: continue   # the collar edge stays closed
        kill.add(v.index); continue
    if n.startswith('Thigh_'):      # under the shorts (a small overlap past the hem: no gap)
        h, t = th[n[-1]]; d = t - h; k = (v.co - h).dot(d) / d.length_squared
        if k < SHORTS_K - 0.06: kill.add(v.index)
        continue
    if n.startswith('UpperArm_'):   # the sleeve covers the upper ~45% of the upper arm
        h, t = ua[n[-1]]; d = t - h; k = (v.co - h).dot(d) / d.length_squared
        pass   # the arm skin stays under the short sleeve (the shirt sits 1.7 cm off the body: no poke-through, no gap at the hem)
bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
bmesh.ops.delete(bm, geom=[bm.verts[i] for i in kill], context='VERTS'); bm.to_mesh(body.data); bm.free(); body.data.update()
print(f'body under the clothes removed: {len(kill)} vertices')

# ---- 4d. the outfit after the photo: the jeans cut into shorts above the knee, the T-shirt navy, the shorts black, the shoes dark gray
import numpy as np
suit = next(o for o in bpy.data.objects if o.type == 'MESH' and 'casualsuit04' in o.name)
sg = {vg.index: vg.name for vg in suit.vertex_groups}
bm = bmesh.new(); bm.from_mesh(suit.data); bm.verts.ensure_lookup_table()
dom = {}
for v in suit.data.vertices:
    dom[v.index] = dominant(v, sg)
# the pieces (mesh islands): a piece moved mostly by the legs is the trousers
seen, islands = set(), []
for v in bm.verts:
    if v.index in seen: continue
    stack, isl = [v], []
    seen.add(v.index)
    while stack:
        x = stack.pop(); isl.append(x.index)
        for e in x.link_edges:
            y = e.other_vert(x)
            if y.index not in seen: seen.add(y.index); stack.append(y)
    islands.append(isl)
legs = lambda n: n.startswith(('Thigh_', 'Shin_', 'Foot_', 'thigh_twist', 'calf_twist'))
trousers = set()
for isl in islands:
    if sum(legs(dom[i]) for i in isl) > 0.5 * len(isl): trousers.update(isl)
print(f'outfit: {len(islands)} pieces, trousers {len(trousers)} vertices')
for f in bm.faces: f.material_index = 1 if all(v.index in trousers for v in f.verts) else 0
cut = []
for S in ('L', 'R'):   # a straight hem: each trouser leg bisected across its thigh, the part below cleared
    h, t = th[S]; d = t - h; co = h + d * SHORTS_K
    bm.verts.ensure_lookup_table()
    side = [v for v in bm.verts if v.index in trousers and (v.co.x > 0) == (S == 'L')]
    vs = set(side); fs = [f for f in bm.faces if all(v in vs for v in f.verts)]; es = list({e for f in fs for e in f.edges})
    r = bmesh.ops.bisect_plane(bm, geom=side + es + fs, plane_co=co, plane_no=-d.normalized(), clear_inner=True)
    cut.append(S)
bm.to_mesh(suit.data); bm.free(); suit.data.update()
print(f'jeans → shorts: {len(cut)} vertices cut below the hem')
masks = [m for m in basemesh.modifiers if m.type == 'MASK']   # all of them: MPFB hides the base body itself too
for m in masks: m.show_viewport = False                      # the whole body as the source
for vg in list(suit.vertex_groups):
    if vg.name in BONE_NAMES: suit.vertex_groups.remove(vg)
bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = suit; suit.select_set(True)
dt = suit.modifiers.new('weights_from_body', 'DATA_TRANSFER'); dt.object = basemesh; dt.use_object_transform = True
dt.use_vert_data = True; dt.data_types_verts = {'VGROUP_WEIGHTS'}; dt.vert_mapping = 'POLYINTERP_NEAREST'
dt.layers_vgroup_select_src = 'ALL'; dt.layers_vgroup_select_dst = 'NAME'
bpy.ops.object.modifier_move_to_index(modifier=dt.name, index=0)
bpy.ops.object.datalayout_transfer(modifier=dt.name)
bpy.ops.object.modifier_apply(modifier=dt.name)
for vg in list(suit.vertex_groups):
    if vg.name not in BONE_NAMES and not vg.name.startswith('Delete'): suit.vertex_groups.remove(vg)
for vg in list(suit.vertex_groups):
    if vg.name.startswith('Delete'): suit.vertex_groups.remove(vg)
bpy.ops.object.mode_set(mode='WEIGHT_PAINT'); bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False); bpy.ops.object.mode_set(mode='OBJECT')
# a fitted sport shirt (the photo): the T-shirt pulled 75% of the way onto the body (the shorts stay loose)
fit = suit.vertex_groups.new(name='shirt_fit')
shirt_vs = {i for p in suit.data.polygons if p.material_index == 0 for i in p.vertices}   # the shirt = material 0 (the indices changed with the cut)
fit.add(sorted(shirt_vs), 0.6, 'REPLACE')
sw = suit.modifiers.new('fit', 'SHRINKWRAP'); sw.target = basemesh; sw.wrap_method = 'NEAREST_SURFACEPOINT'; sw.wrap_mode = 'OUTSIDE_SURFACE'
sw.offset = 0.017; sw.vertex_group = 'shirt_fit'
bpy.ops.object.modifier_move_to_index(modifier=sw.name, index=0); bpy.ops.object.modifier_apply(modifier=sw.name)
suit.vertex_groups.remove(suit.vertex_groups['shirt_fit'])
for m in masks: m.show_viewport = True
print(f'outfit weights from the body: {len(suit.vertex_groups)} bone groups; the shirt fitted')

# ---- 4e (motion check fix 3). the sleeve top: the vertices ABOVE the upper-arm axis near the shoulder fold into the torso when the
#      arm rises (linear skinning around the shoulder joint) → part of their upper-arm weight goes to the collarbone
FIX3 = 0
UP3 = Vector((0, 0, 1))
shirt_ids = {i for p in suit.data.polygons if p.material_index == 0 for i in p.vertices}
for S in ('L', 'R'):
    ga, gs3 = suit.vertex_groups.get('UpperArm_' + S), suit.vertex_groups.get('Shoulder_' + S)
    if not ga or not gs3: continue
    h, t = rig.data.bones['UpperArm_' + S].head_local, rig.data.bones['UpperArm_' + S].tail_local; d = t - h
    for v in suit.data.vertices:
        if v.index not in shirt_ids: continue
        w = next((g.weight for g in v.groups if g.group == ga.index), 0.0)
        if w <= 0: continue
        k = (v.co - h).dot(d) / d.length_squared
        above = (v.co - (h + d * k)).dot(UP3)
        if above <= 0 or k > 0.6: continue
        f = min(1.0, above / 0.06) * (1 - max(0.0, k) / 0.6) * 0.5
        mv = w * f; ws = next((g.weight for g in v.groups if g.group == gs3.index), 0.0)
        ga.add([v.index], w - mv, 'REPLACE'); gs3.add([v.index], ws + mv, 'REPLACE'); FIX3 += 1
print(f'fix 3: the sleeve top — {FIX3} vertices share their upper-arm weight with the collarbone')

# ---- 4f (motion check fix 1). the skin truly under the cloth goes: a ray along the skin's normal meets the shirt / the shorts
#      within 6 cm; the skin within 3 cm of that piece's hem stays (the openings: the collar, the sleeves, the shorts' legs)
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
bm = bmesh.new(); bm.from_mesh(suit.data); bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
vs = [v.co.copy() for v in bm.verts]
pieces = {mi: BVHTree.FromPolygons(vs, [[v.index for v in f.verts] for f in bm.faces if f.material_index == mi]) for mi in (0, 1)}
hem = {0: [], 1: []}
for e in bm.edges:
    if len(e.link_faces) == 1: hem[e.link_faces[0].material_index] += [e.verts[0].co.copy(), e.verts[1].co.copy()]
bm.free()
kd = {}
for mi in (0, 1):
    kd[mi] = KDTree(max(1, len(hem[mi])))
    for i, c in enumerate(hem[mi]): kd[mi].insert(c, i)
    kd[mi].balance()
gi1 = {vg.index: vg.name for vg in body.vertex_groups}
kill1 = []
for v in body.data.vertices:
    n = dominant(v, gi1)
    if n in ('Head', 'Neck') or n.startswith(('Hand_', 'index', 'middle', 'ring', 'pinky', 'thumb', 'Forearm_')): continue
    cov = [mi for mi in (0, 1) if pieces[mi].ray_cast(v.co + v.normal * 0.001, v.normal, 0.06)[0] is not None]
    if not cov: continue
    margin = 0.06 if n.startswith('UpperArm_') else 0.03   # one looks into the sleeve: more arm stays at its opening
    if any((kd[mi].find(v.co)[2] or 1.0) > margin for mi in cov): kill1.append(v.index)
bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
bmesh.ops.delete(bm, geom=[bm.verts[i] for i in kill1], context='VERTS'); bm.to_mesh(body.data); bm.free(); body.data.update()
print(f'fix 1: {len(kill1)} more skin vertices removed under the cloth (3 cm kept at every hem)')
# the shorts get their own material (same texture recolored black), the shirt navy
def recolor(img, target=None, gray=None, lo=0.55, hi=1.35):
    px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
    lum = px[:, :3] @ np.array([0.3, 0.59, 0.11], dtype=np.float32)
    on = px[:, 3] > 0.05; med = float(np.median(lum[on])) if on.any() else 0.5
    if gray is not None: px[:, :3] = (lum * gray)[:, None]
    else: px[:, :3] = np.clip(lum / max(med, 1e-3), lo, hi)[:, None] * np.array(target, dtype=np.float32)
    img.pixels[:] = px.ravel(); img.update()
def base_tex(m):
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    return next(l.from_node for l in m.node_tree.links if l.to_socket == b.inputs['Base Color'])
shirt_m = suit.data.materials[0]; shorts_m = shirt_m.copy(); shorts_m.name = 'Coach.shorts'
t_shirt = base_tex(shirt_m); t_shorts = base_tex(shorts_m)
t_shorts.image = t_shirt.image.copy(); t_shorts.image.name = 'coach_shorts_diffuse'; t_shirt.image.name = 'coach_shirt_diffuse'
recolor(t_shirt.image, (0.075, 0.15, 0.27))            # navy (the photo's shirt), the texture's own shading kept
recolor(t_shorts.image, (0.05, 0.05, 0.055), lo=0.7, hi=1.6)   # black shorts
suit.data.materials.append(shorts_m)
for img in bpy.data.images:   # dark gray running shoes; the light parts (the sole, the socks) go white
    if 'shoes02' in img.name.lower() and 'normal' not in img.name.lower() and 'ao' not in img.name.lower():
        px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4); lum = px[:, :3] @ np.array([0.3, 0.59, 0.11], dtype=np.float32)
        light = np.clip((lum - 0.45) / 0.15, 0, 1)[:, None]
        px[:, :3] = (lum * 0.42)[:, None] * (1 - light) + np.clip(lum * 1.15, 0, 0.95)[:, None] * light
        img.pixels[:] = px.ravel(); img.update()
for img in bpy.data.images:   # the hair: dark brown (the photo)
    if 'short02' in img.name.lower() and 'normal' not in img.name.lower(): recolor(img, (0.13, 0.085, 0.05), lo=0.45, hi=1.8); img.pack()
for img in (t_shirt.image, t_shorts.image): img.pack()
for img in bpy.data.images:
    if 'shoes02' in img.name.lower(): img.pack()

# ---- 4g (motion check fix 2). one shoe per side: the app / the renders hide the stump side's shoe whole (no remnant at the stump,
#      and the healthy leg keeps the shoe's own weights — no rigid collar)
sh = next(o for o in bpy.data.objects if o.type == 'MESH' and 'shoes02' in o.name)
bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = sh; sh.select_set(True)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
for v in sh.data.vertices: v.select = v.co.x < 0          # −X = the coach's right
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
right = next(o for o in bpy.data.objects if o.type == 'MESH' and 'shoes02' in o.name and o != sh)
sh.name, right.name = 'Coach.shoes02_L', 'Coach.shoes02_R'
print('fix 2: shoes split →', sh.name, len(sh.data.vertices), '/', right.name, len(right.data.vertices), 'vertices')

# ---- (motion check fix 4). every texture inside the .blend (the file opens right from anywhere)
bpy.ops.file.pack_all()
print('fix 4: packed', sum(1 for i in bpy.data.images if i.packed_file), 'of', sum(1 for i in bpy.data.images if i.size[0]), 'images')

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
