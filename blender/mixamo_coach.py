"""
A Mixamo character (owner 2026-12-30: Desktop\\מאמן\\מאמן ומאמנת\\man.blend / woman.blend) → the coach's rig conventions, on a COPY.
The owner's files are never written. Outside the app (coach3d-flag, tests only).

  blender -b <copy of man.blend> --python blender/mixamo_coach.py -- --out <prepared.blend>

  1. the units: the FBX armature is rotated 90° and scaled 0.01 (cm) → everything applied to metres, Z up, the soles on the floor
  2. the bones renamed to the coach's names (Pelvis, Torso, Neck, Head, Shoulder_*, UpperArm_*, Forearm_*, Hand_*, the fingers
     index_01_l…, Thigh_*, Shin_*, Foot_*, ball_*) — the vertex groups follow; a Root at the floor under the pelvis; the aid sockets
  3. Mixamo's own action out (its location keys are in cm), the shoes split per side (the stump's shoe hides whole)
"""
import bpy, sys, re
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[argv.index("--out") + 1] if "--out" in argv else None
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.parent == arm]
pre = re.match(r"(mixamorig\d*:)", arm.data.bones[0].name).group(1)
print("mixamo prefix:", pre, "| meshes:", [o.name for o in meshes])

# ---- 1. metres, Z up: the meshes unparented (world kept) and applied, the armature applied, the meshes parented back
if arm.animation_data: arm.animation_data.action = None
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
for pb in arm.pose.bones:   # no leftover pose from Mixamo's clip (its last frame stays on the bones)
    pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.scale = (1, 1, 1)
for o in bpy.data.objects: o.select_set(False)
for o in meshes:
    mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
bpy.context.view_layer.objects.active = arm
for o in meshes + [arm]: o.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in meshes:
    o.parent = arm; o.matrix_parent_inverse = Matrix.Identity(4)
    for m in o.modifiers:
        if m.type == "ARMATURE": m.object = arm
for o in bpy.data.objects: o.select_set(False)

# ---- 2. the coach's bone names
SIDES = {"Left": "L", "Right": "R"}
REN = {"Hips": "Pelvis", "Spine": "spine_01", "Spine1": "Torso", "Spine2": "spine_03", "Neck": "Neck", "Head": "Head"}
for side, S in SIDES.items():
    s = S.lower()
    REN.update({f"{side}Shoulder": f"Shoulder_{S}", f"{side}Arm": f"UpperArm_{S}", f"{side}ForeArm": f"Forearm_{S}", f"{side}Hand": f"Hand_{S}",
                f"{side}UpLeg": f"Thigh_{S}", f"{side}Leg": f"Shin_{S}", f"{side}Foot": f"Foot_{S}", f"{side}ToeBase": f"ball_{s}"})
    for mx, f in (("Index", "index"), ("Middle", "middle"), ("Ring", "ring"), ("Pinky", "pinky"), ("Thumb", "thumb")):
        for i in (1, 2, 3): REN[f"{side}Hand{mx}{i}"] = f"{f}_0{i}_{s}"
names = {}
for b in arm.data.bones:
    base = b.name[len(pre):] if b.name.startswith(pre) else b.name
    names[b.name] = REN.get(base, base)                       # the rest (the end bones) keep their Mixamo name, without the prefix
for b in arm.data.bones: b.name = names[b.name]
for o in meshes:
    for vg in o.vertex_groups:
        if vg.name in names: vg.name = names[vg.name]
arm.name = "Trainer_Rig"; arm.data.name = "Trainer_Rig"

# ---- the Root at the floor under the pelvis, the sockets (as the MPFB coach)
bpy.context.view_layer.objects.active = arm; arm.select_set(True)
bpy.ops.object.mode_set(mode="EDIT"); eb = arm.data.edit_bones
pel = eb["Pelvis"]
r = eb.new("Root"); r.head = (pel.head.x, pel.head.y, 0.0); r.tail = (pel.head.x, pel.head.y, 0.15); pel.parent = r
def socket(name, parent, head, direction, length):
    p = eb.get(parent)
    if not p: return
    k = eb.new(name); k.head = head; k.tail = Vector(head) + Vector(direction).normalized() * length; k.parent = p; k.use_deform = False
for S in ("L", "R"):
    fa = eb[f"Forearm_{S}"]; socket(f"Socket_Crutch_{S}", f"Forearm_{S}", fa.tail.copy(), fa.tail - fa.head, 0.14)
    sh = eb[f"Shin_{S}"]; socket(f"Socket_Prosthesis_{S}", f"Shin_{S}", sh.head.copy(), sh.tail - sh.head, 0.12)
socket("Socket_Chair", "Pelvis", eb["Pelvis"].head.copy(), Vector((0, 1, 0)), 0.15)
bpy.ops.object.mode_set(mode="OBJECT")

# ---- 3. the shoes: one per side (the coach's left = +X when the body faces -Y; measured from the feet bones, not assumed)
shoe = next((o for o in meshes if "sneaker" in o.name.lower() or "shoe" in o.name.lower()), None)
if shoe:
    xl = arm.data.bones["Foot_L"].head_local.x
    bpy.ops.object.select_all(action="DESELECT"); bpy.context.view_layer.objects.active = shoe; shoe.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="DESELECT"); bpy.ops.object.mode_set(mode="OBJECT")
    for v in shoe.data.vertices: v.select = (v.co.x > 0) != (xl > 0)
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.separate(type="SELECTED"); bpy.ops.object.mode_set(mode="OBJECT")
    other = next(o for o in bpy.data.objects if o.type == "MESH" and o.name.startswith(shoe.name) and o != shoe)
    base_name = shoe.name; shoe.name, other.name = base_name + "_L", base_name + "_R"
    print("shoes split:", shoe.name, other.name)
# the soles on the floor
low = min((o.matrix_world @ v.co).z for o in bpy.data.objects if o.type == "MESH" and o.parent == arm for v in o.data.vertices)
print(f"lowest point {low * 100:.1f} cm (the soles on the floor)")
B = arm.data.bones
print("height (head top)", round(max(b.tail_local.z for b in B), 3), "m | upper arm", round(B["UpperArm_L"].length, 3), "forearm", round(B["Forearm_L"].length, 3),
      "| thigh", round(B["Thigh_L"].length, 3), "shin", round(B["Shin_L"].length, 3), "| the arms at rest", tuple(round(x, 2) for x in (B["UpperArm_L"].tail_local - B["UpperArm_L"].head_local).normalized()))
if OUT:
    bpy.ops.wm.save_as_mainfile(filepath=OUT); print("saved", OUT)
