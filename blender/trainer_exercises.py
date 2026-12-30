"""
Trainer_Rig — exercise library for the coach / Ghost (Blender 5.3.1)
=====================================================================

Builds ONE Action per exercise on the armature `Trainer_Rig` (use_fake_user = True), optional
NLA tracks, optional .glb export + an events JSON (rep start / peak / rep end per action).

THE MOTION IS THE APP'S OWN GHOST: the joint angles come from the app's expert profiles
(client/src/engine/exercise/exerciseProfiles.js → `ghost`), embedded below as APP_GHOSTS by
`node blender/sync_from_app.mjs`. Exercises the app animates in code (side steps, twist, arm
circles, knee lift, chest pass) and the NEW stretches are written here as DOF keyframes.

How to run
----------
  A. In Blender: Scripting tab → Open this file → Run Script (Object or Pose mode, both fine).
  B. Headless:   blender -b trainer_base_v1.blend --python trainer_exercises.py -- [flags]
                 flags:  --only squat,idle   --nla   --export out.glb   --variants   --preview   --fix-face   --fix-weights   --fix-body   --save   --bones   --dry
Nothing is saved to the .blend unless you save it (or pass --save).

Conventions (rig verified 12-27 from trainer_base_v1.blend: faces -Y, left = +X, up = +Z)
-----------------------------------------------------------------------------------------
Every motion is written in ANATOMICAL degrees (DOFS below). The script measures, from the rest
pose, which way the rig faces and turns each anatomical axis into each bone's local axis — so a
bone's roll never flips a motion. Positive values:
  pitch (about the body's left axis)  : + = top of the bone forward  (trunk lean, knee bend)
  roll  (about the body's back axis)  : + = top of the bone toward the LEFT
  yaw   (about the up axis)           : + = turn to the LEFT
App angles are joint INTERIOR angles (180 = straight); the converters below turn them into DOFs.
"""

import bpy
import json
import math
import os
import sys
from mathutils import Matrix, Quaternion, Vector

# =============================================================================================
# 1. CONFIG — change freely
# =============================================================================================
RIG_NAME = "Trainer_Rig"
ACTION_PREFIX = "EX_"            # action name = EX_<exercise key>
FPS = 30                         # the scene fps is set to this (the .blend was 24)
SAMPLE_EVERY = 2                 # frames between baked keys (2 @ 30 fps = smooth, small glb)
OVERWRITE = True                 # an existing EX_ action with the same name is replaced
ONLY = None                      # e.g. ["idle", "squat"] — None = everything
PUSH_TO_NLA = False              # one NLA track per action (for export mode NLA_TRACKS)
EXPORT_GLB = False               # export after building
GLB_PATH = "//trainer_exercises.glb"
IMAGE_QUALITY = 80             # WebP quality of the exported textures
EXPORT_MODE = "ACTIONS"          # "ACTIONS" (every action → a glTF animation) or "NLA_TRACKS"
EVENTS_JSON = True               # writes <glb>.events.json next to the glb (markers do NOT survive glTF)
BUILD_VARIANTS = False           # also bake the catalog variations (VARIANTS below)
PRINT_BONES = True               # print the bone list + the axis map on every run
FIX_FACE_PARENT = False          # one-time rig fix (see fix_face_parenting) — True once, then save the .blend
FIX_WEIGHTS = False              # one-time rig fix (see fix_skin_weights) — soles / hands / knee caps
PREVIEW_VARIANTS = False         # the 3D preview's clips: every unilateral exercise mirrored + partial range
FIX_BODY = False                 # joint caps onto the joints + natural proportions (on a COPY of the .blend)

# Sides (able-bodied defaults; mirrored variants come from VARIANTS)
ALT_FIRST_SUPPORT = "R"          # alternating cyclic drills: leg A (support) in the first half
STRIKE_SIDE = "R"                # kicks / passes: the striking leg (leg B)
LUNGE_FRONT = "L"                # lunge: the front leg
SINGLE_LEG_SUPPORT = "L"         # single-leg drills (support leg A)

# Contact pads (metres) — the mesh sticks out past the bone points; TUNE after a look
PAD = {"sole": 0.0, "toe": 0.0, "hand": 0.035, "elbow": 0.045, "back": 0.10}

# =============================================================================================
# 2. BONES — role → bone name. Verified against trainer_base_v1.blend (12-27). If you rename a
#    bone, change it HERE only. A missing bone is reported and its channels are skipped.
# =============================================================================================
BONES = {
    "root": "Root", "pelvis": "Pelvis", "torso": "Torso", "neck": "Neck", "head": "Head",
    "clav_L": "Shoulder_L", "upperarm_L": "UpperArm_L", "forearm_L": "Forearm_L",
    "clav_R": "Shoulder_R", "upperarm_R": "UpperArm_R", "forearm_R": "Forearm_R",
    "thigh_L": "Thigh_L", "shin_L": "Shin_L", "foot_L": "Foot_L",
    "thigh_R": "Thigh_R", "shin_R": "Shin_R", "foot_R": "Foot_R",
}
# Not animated (attachment points for aids): Socket_Crutch_L/R, Socket_Chair, Socket_Prosthesis_L/R
BONES_RAW = dict(BONES)          # the names as they are in the file (the fixes work on these)
# Where the coach FACES: measured from this face part (the nose) — the BODY decides, not the bones.
# Found 12-27: in trainer_base_v1.blend the body faces +Y while the foot bones point -Y, so the bones
# named *_L sit on the coach's RIGHT. calibrate() measures it and maps the roles to the right bones.
FACE_OBJECT = "Coach_Nose"

# =============================================================================================
# 3. DOFS — anatomical degree of freedom → (bone role, plane, sign). Flip a sign here if a
#    motion goes the wrong way on your rig. plane: pitch | roll | yaw (see the header).
# =============================================================================================
DOFS = {
    "trunk_lean":   ("pelvis", "pitch", +1),   # the whole upper body + hips lean forward
    "spine_flex":   ("torso", "pitch", +1),
    "spine_twist":  ("torso", "yaw", +1),      # + = chest turns left
    "side_bend":    ("torso", "roll", +1),     # + = lean to the left
    "neck_flex":    ("neck", "pitch", +1),
    "root_pitch":   ("root", "pitch", +1),     # + = falls forward (prone), - = backward (supine)
    "root_yaw":     ("root", "yaw", +1),
    "root_roll":    ("root", "roll", +1),     # + = falls to its LEFT side (side plank, dives)
}
for S, s in (("L", +1), ("R", -1)):            # s: + for the left side (abduction is to the left)
    DOFS.update({
        f"hip_flex_{S}":       (f"thigh_{S}", "pitch", -1),     # + = thigh forward
        f"hip_abd_{S}":        (f"thigh_{S}", "roll", -s),      # + = thigh out to the side
        f"knee_flex_{S}":      (f"shin_{S}", "pitch", +1),      # + = heel back
        f"ankle_dorsi_{S}":    (f"foot_{S}", "pitch", -1),      # + = toes up
        f"shoulder_flex_{S}":  (f"upperarm_{S}", "pitch", -1),  # + = arm forward / up
        f"shoulder_abd_{S}":   (f"upperarm_{S}", "roll", -s),   # + = arm out to the side
        f"elbow_flex_{S}":     (f"forearm_{S}", "pitch", -1),   # + = hand forward
        f"elbow_lat_{S}":      (f"forearm_{S}", "roll", -s),    # press: with the arm out, + = hand up
        f"clav_elev_{S}":      (f"clav_{S}", "roll", -s),       # + = shoulder up (shrug)
        f"upperarm_twist_{S}": (f"upperarm_{S}", "twist", -s),  # + = external rotation (about the bone's own length)
        f"forearm_twist_{S}":  (f"forearm_{S}", "twist", -s),   # + = supination (palm up / out)
        f"thigh_twist_{S}":    (f"thigh_{S}", "twist", -s),     # + = hip external rotation (toes out)
    })

# Safety: anatomical range per DOF (degrees). Values outside are CLAMPED and reported.
SAFE = {
    "trunk_lean": (-30, 95), "spine_flex": (-30, 60), "spine_twist": (-60, 60), "side_bend": (-40, 40),
    "neck_flex": (-40, 45), "root_pitch": (-120, 120), "root_yaw": (-400, 400),
    "hip_flex": (-35, 130), "hip_abd": (-20, 60), "knee_flex": (0, 155), "ankle_dorsi": (-50, 45),
    "shoulder_flex": (-60, 180), "shoulder_abd": (-30, 180), "elbow_flex": (0, 150), "elbow_lat": (0, 150),
    "root_roll": (-200, 200), "clav_elev": (-10, 30), "upperarm_twist": (-90, 90), "forearm_twist": (-90, 90), "thigh_twist": (-45, 45),
}

def safe_range(dof):
    return SAFE.get(dof) or SAFE.get(dof.rsplit("_", 1)[0]) or (-180, 180)

# =============================================================================================
# 4. APP_GHOSTS — GENERATED from the app (node blender/sync_from_app.mjs). Do not edit by hand.
# =============================================================================================
# >>> APP_GHOSTS BEGIN
# synced 2026-12-27 from client/src/engine/exercise/exerciseProfiles.js — 26 profiles
APP_GHOSTS = json.loads(r'''{"squat":{"view":"side","base":"stand","periodMs":3200,"rest":{"knee":175,"hip":172,"shoulder":20,"elbow":170},"peak":{"knee":85,"hip":80,"shoulder":80,"elbow":170}},"miniSquat":{"view":"side","base":"stand","periodMs":3200,"rest":{"knee":175,"hip":174,"shoulder":15,"elbow":170},"peak":{"knee":135,"hip":140,"shoulder":45,"elbow":170}},"lunge":{"view":"side","base":"lunge","periodMs":3400,"rest":{"knee":165,"hip":168,"shoulder":10,"elbow":170,"shank":3},"peak":{"knee":92,"hip":100,"shoulder":10,"elbow":170,"shank":8}},"wallSit":{"view":"side","base":"stand","periodMs":4000,"rest":{"knee":92,"hip":92,"shoulder":10,"elbow":170,"shank":2}},"hipHinge":{"view":"side","base":"stand","periodMs":3600,"armsHang":true,"rest":{"knee":172,"hip":172,"elbow":172,"shank":2},"peak":{"knee":155,"hip":92,"elbow":172,"shank":5}},"pushUp":{"view":"side","base":"prone","support":"hands","periodMs":2800,"rest":{"elbow":172},"peak":{"elbow":85}},"plank":{"view":"side","base":"prone","support":"forearm","periodMs":4000,"rest":{}},"gluteBridge":{"view":"side","base":"supine","periodMs":3000,"rest":{"hip":128},"peak":{"hip":172}},"shoulderPress":{"view":"front","base":"stand","periodMs":2800,"rest":{"shoulder":92,"elbow":90},"peak":{"shoulder":168,"elbow":168}},"lateralRaise":{"view":"front","base":"stand","periodMs":3000,"rest":{"shoulder":15,"elbow":165},"peak":{"shoulder":90,"elbow":165}},"frontRaise":{"view":"side","base":"stand","periodMs":3000,"rest":{"knee":175,"hip":175,"shoulder":12,"elbow":165},"peak":{"knee":175,"hip":175,"shoulder":90,"elbow":165}},"rehabFrontRaise":{"view":"side","base":"stand","periodMs":4000,"rest":{"knee":175,"hip":175,"shoulder":10,"elbow":168},"peak":{"knee":175,"hip":175,"shoulder":82,"elbow":168}},"bicepCurl":{"view":"side","base":"stand","periodMs":2600,"rest":{"knee":175,"hip":175,"shoulder":8,"elbow":165},"peak":{"knee":175,"hip":175,"shoulder":16,"elbow":45}},"rehabElbowFlex":{"view":"side","base":"stand","periodMs":3600,"rest":{"knee":175,"hip":175,"shoulder":8,"elbow":165},"peak":{"knee":175,"hip":175,"shoulder":12,"elbow":55}},"runInPlace":{"view":"side","base":"stride","alternate":true,"periodMs":700,"restT":0,"peakT":0.175,"keyframes":[{"t":0,"a":{"A.knee":168,"B.thigh":5,"B.knee":165,"trunk":5,"armA":5,"armB":5,"elbow":90}},{"t":0.25,"a":{"A.knee":150,"B.thigh":50,"B.knee":95,"trunk":5,"armA":25,"armB":-20,"elbow":90}},{"t":0.35,"a":{"A.knee":155,"B.thigh":65,"B.knee":80,"trunk":5,"armA":40,"armB":-30,"elbow":90}},{"t":0.7,"a":{"A.knee":166,"B.thigh":30,"B.knee":110,"trunk":5,"armA":20,"armB":-15,"elbow":90}},{"t":0.95,"a":{"A.knee":170,"B.thigh":5,"B.knee":165,"trunk":5,"armA":5,"armB":5,"elbow":90}}]},"footballKick":{"view":"side","base":"stride","periodMs":2000,"restT":0,"contactT":0.48,"foot":"laces","keyframes":[{"t":0,"a":{"A.knee":168,"B.thigh":0,"B.knee":168,"trunk":4,"armA":10,"armB":10,"elbow":160}},{"t":0.16,"a":{"A.knee":162,"B.thigh":-12,"B.knee":128,"trunk":5,"armA":30,"armB":-8,"elbow":152}},{"t":0.36,"a":{"A.knee":154,"B.thigh":-32,"B.knee":72,"trunk":3,"armA":62,"armB":-30,"elbow":145}},{"t":0.43,"a":{"A.knee":152,"B.thigh":10,"B.knee":84,"trunk":8,"armA":58,"armB":-26,"elbow":145}},{"t":0.48,"a":{"A.knee":152,"B.thigh":26,"B.knee":130,"trunk":9,"armA":52,"armB":-20,"elbow":148}},{"t":0.53,"a":{"A.knee":156,"B.thigh":46,"B.knee":166,"trunk":7,"armA":40,"armB":-6,"elbow":152}},{"t":0.64,"a":{"A.knee":162,"B.thigh":64,"B.knee":172,"trunk":5,"armA":26,"armB":6,"elbow":156}},{"t":0.84,"a":{"A.knee":166,"B.thigh":12,"B.knee":152,"trunk":4,"armA":12,"armB":8,"elbow":160}}]},"buttKicks":{"view":"side","base":"stride","alternate":true,"periodMs":700,"restT":0,"peakT":0.125,"keyframes":[{"t":0,"a":{"A.knee":168,"B.thigh":0,"B.knee":165,"armA":5,"armB":5,"elbow":90,"trunk":5}},{"t":0.25,"a":{"A.knee":152,"B.thigh":-8,"B.knee":45,"armA":30,"armB":-20,"elbow":90,"trunk":5}},{"t":0.6,"a":{"A.knee":162,"B.thigh":-2,"B.knee":90,"armA":15,"armB":-10,"elbow":90,"trunk":5}},{"t":0.95,"a":{"A.knee":170,"B.thigh":0,"B.knee":165,"armA":5,"armB":5,"elbow":90,"trunk":5}}]},"aSkip":{"view":"side","base":"stride","alternate":true,"periodMs":1000,"restT":0,"peakT":0.175,"keyframes":[{"t":0,"a":{"A.knee":168,"B.thigh":5,"B.knee":168,"trunk":4,"armA":5,"armB":5,"elbow":90,"rise":0}},{"t":0.2,"a":{"A.knee":145,"B.thigh":55,"B.knee":95,"trunk":4,"armA":30,"armB":-20,"elbow":90,"rise":0}},{"t":0.35,"a":{"A.knee":172,"B.thigh":85,"B.knee":85,"trunk":4,"armA":45,"armB":-30,"elbow":90,"rise":0.06}},{"t":0.6,"a":{"A.knee":166,"B.thigh":35,"B.knee":140,"trunk":4,"armA":20,"armB":-15,"elbow":90,"rise":0}},{"t":0.75,"a":{"A.knee":168,"B.thigh":15,"B.knee":162,"trunk":4,"armA":10,"armB":-5,"elbow":90,"rise":0}},{"t":0.95,"a":{"A.knee":170,"B.thigh":5,"B.knee":168,"trunk":4,"armA":5,"armB":5,"elbow":90,"rise":0}}]},"accelMarch":{"view":"side","base":"stride","alternate":true,"periodMs":900,"restT":0,"peakT":0.175,"keyframes":[{"t":0,"a":{"A.knee":172,"A.shank":40,"B.thigh":-35,"B.knee":160,"trunk":45,"armA":0,"armB":20,"elbow":90}},{"t":0.35,"a":{"A.knee":170,"A.shank":42,"B.thigh":50,"B.knee":75,"trunk":45,"armA":60,"armB":-10,"elbow":90}},{"t":0.7,"a":{"A.knee":172,"A.shank":40,"B.thigh":10,"B.knee":110,"trunk":45,"armA":30,"armB":5,"elbow":90}},{"t":0.95,"a":{"A.knee":172,"A.shank":40,"B.thigh":-35,"B.knee":160,"trunk":45,"armA":0,"armB":20,"elbow":90}}]},"kneeUpBalance":{"view":"side","base":"stride","periodMs":4000,"restT":0,"supportMustBear":true,"keyframes":[{"t":0,"a":{"A.knee":172,"B.thigh":80,"B.knee":90,"trunk":2,"armA":20,"armB":20,"elbow":160}}]},"jumpSquat":{"view":"side","base":"stand","periodMs":2000,"restT":0,"peakT":0.3,"keyframes":[{"t":0,"a":{"knee":172,"hip":170,"shoulder":15,"elbow":165,"rise":0}},{"t":0.3,"a":{"knee":95,"hip":90,"shoulder":-30,"elbow":165,"rise":0}},{"t":0.42,"a":{"knee":178,"hip":176,"shoulder":150,"elbow":165,"rise":0.25}},{"t":0.5,"a":{"knee":176,"hip":174,"shoulder":160,"elbow":165,"rise":0.38}},{"t":0.62,"a":{"knee":160,"hip":160,"shoulder":60,"elbow":165,"rise":0}},{"t":0.72,"a":{"knee":128,"hip":125,"shoulder":40,"elbow":165,"rise":0}}]},"shadowPass":{"view":"side","base":"stride","periodMs":1800,"restT":0,"contactT":0.48,"foot":"inside","keyframes":[{"t":0,"a":{"A.knee":168,"B.thigh":0,"B.knee":168,"trunk":4,"armA":10,"armB":10,"elbow":160}},{"t":0.18,"a":{"A.knee":162,"B.thigh":-8,"B.knee":142,"trunk":5,"armA":24,"armB":-8,"elbow":155}},{"t":0.34,"a":{"A.knee":158,"B.thigh":-22,"B.knee":112,"trunk":6,"armA":34,"armB":-14,"elbow":152}},{"t":0.43,"a":{"A.knee":156,"B.thigh":4,"B.knee":118,"trunk":7,"armA":32,"armB":-12,"elbow":152}},{"t":0.48,"a":{"A.knee":156,"B.thigh":14,"B.knee":152,"trunk":7,"armA":30,"armB":-10,"elbow":154}},{"t":0.56,"a":{"A.knee":158,"B.thigh":30,"B.knee":166,"trunk":6,"armA":24,"armB":-4,"elbow":156}},{"t":0.7,"a":{"A.knee":162,"B.thigh":22,"B.knee":164,"trunk":5,"armA":18,"armB":2,"elbow":158}},{"t":0.86,"a":{"A.knee":166,"B.thigh":6,"B.knee":162,"trunk":4,"armA":12,"armB":8,"elbow":160}}]},"singleLegSquat":{"view":"side","base":"stride","periodMs":3600,"restT":0,"peakT":0.5,"supportMustBear":true,"keyframes":[{"t":0,"a":{"A.knee":172,"A.shank":4,"B.thigh":30,"B.knee":160,"trunk":8,"armA":45,"armB":45,"elbow":150}},{"t":0.5,"a":{"A.knee":105,"A.shank":30,"B.thigh":45,"B.knee":165,"trunk":28,"armA":55,"armB":55,"elbow":150}}]},"singleLegLunge":{"view":"side","base":"stride","periodMs":3600,"restT":0,"peakT":0.5,"supportMustBear":true,"keyframes":[{"t":0,"a":{"A.knee":170,"A.shank":4,"B.thigh":-12,"B.knee":170,"trunk":5,"armA":40,"armB":40,"elbow":150}},{"t":0.5,"a":{"A.knee":98,"A.shank":18,"B.thigh":-35,"B.knee":128,"trunk":16,"armA":50,"armB":50,"elbow":150}}]},"gkStance":{"view":"side","base":"stand","periodMs":4000,"rest":{"knee":132,"hip":118,"shoulder":60,"elbow":120}},"highKnees":{"view":"side","base":"stride","alternate":true,"periodMs":700,"restT":0,"peakT":0.175,"keyframes":[{"t":0,"a":{"A.knee":168,"B.thigh":5,"B.knee":165,"trunk":5,"armA":5,"armB":5,"elbow":90}},{"t":0.25,"a":{"A.knee":150,"B.thigh":65,"B.knee":95,"trunk":5,"armA":25,"armB":-20,"elbow":90}},{"t":0.35,"a":{"A.knee":155,"B.thigh":85,"B.knee":80,"trunk":5,"armA":40,"armB":-30,"elbow":90}},{"t":0.7,"a":{"A.knee":166,"B.thigh":30,"B.knee":110,"trunk":5,"armA":20,"armB":-15,"elbow":90}},{"t":0.95,"a":{"A.knee":170,"B.thigh":5,"B.knee":165,"trunk":5,"armA":5,"armB":5,"elbow":90}}]}}''')
APP_KIND_SYNC = json.loads(r'''{"squat":"reps","miniSquat":"reps","lunge":"reps","wallSit":"hold","hipHinge":"reps","pushUp":"reps","plank":"hold","gluteBridge":"reps","shoulderPress":"reps","lateralRaise":"reps","frontRaise":"reps","rehabFrontRaise":"reps","bicepCurl":"reps","rehabElbowFlex":"reps","runInPlace":"cyclic","footballKick":"strike","buttKicks":"cyclic","aSkip":"cyclic","accelMarch":"cyclic","kneeUpBalance":"hold","jumpSquat":"reps","shadowPass":"strike","singleLegSquat":"reps","singleLegLunge":"reps","gkStance":"hold","highKnees":"cyclic"}''')
# >>> APP_GHOSTS END

# =============================================================================================
# 5. EXERCISES — the central dictionary. key = the app's pattern id (catalog/patterns.js) so the
#    app can find the clip. source: "app" = APP_GHOSTS[profile]; "dofs" = keyframes written here.
#    in_app=False marks a NEW movement that the app's catalog does not have yet.
# =============================================================================================
def wave(t):  # -1..1
    return math.sin(2 * math.pi * t)

def up(t):    # 0..1..0
    return (1 - math.cos(2 * math.pi * t)) / 2

def both(name, v):
    return {f"{name}_L": v, f"{name}_R": v}

def stance(knee=0, hip=0, ankle=0, lean=0):
    """Two-leg standing helper in DOFs (knees bent `knee`, feet flat)."""
    d = {"trunk_lean": lean}
    d.update(both("hip_flex", hip + lean)); d.update(both("knee_flex", knee)); d.update(both("ankle_dorsi", ankle))
    return d

def merge(*ds):
    out = {}
    for d in ds:
        out.update(d)
    return out

EXERCISES = {
    # ---------------- Idle ----------------
    "idle": dict(he="עמידת מוצא", group="idle", in_app=True, source="dofs", kind="cyclic", period_s=4.0,
                 dof_fn=lambda t: merge(stance(knee=3, ankle=1.5), both("shoulder_abd", 6 + 1.0 * up(t)),
                                        both("elbow_flex", 10), {"spine_flex": 1.5 * up(t), "neck_flex": 2})),

    # ---------------- Upper body ----------------
    "shoulderPress":  dict(he="לחיצת כתפיים", group="upper", in_app=True, source="app", profile="shoulderPress", elbow_plane="lat"),
    "lateralRaise":   dict(he="הרחקת ידיים לצדדים", group="upper", in_app=True, source="app", profile="lateralRaise"),
    "frontRaise":     dict(he="הרמת ידיים קדימה", group="upper", in_app=True, source="app", profile="frontRaise"),
    "rehabFrontRaise": dict(he="הרמת יד קדמית מבוקרת", group="rehab", in_app=True, source="app", profile="rehabFrontRaise"),
    "rehabElbowFlex": dict(he="כיפוף מרפק אקטיבי", group="rehab", in_app=True, source="app", profile="rehabElbowFlex"),
    "bicepCurl":      dict(he="כפיפת מרפקים", group="upper", in_app=True, source="app", profile="bicepCurl"),
    "pushUp":         dict(he="שכיבת סמיכה", group="upper", in_app=True, source="app", profile="pushUp"),
    "armCircles":     dict(he="סיבובי ידיים", group="warmup", in_app=True, source="dofs", kind="cyclic", period_s=1.6,
                           dof_fn=lambda t: merge(stance(knee=3), both("shoulder_abd", 85 + 25 * math.cos(2 * math.pi * t)),
                                                  both("shoulder_flex", 25 * math.sin(2 * math.pi * t)),
                                                  both("elbow_flex", 30 * (1 + math.cos(2 * math.pi * t)) / 2))),
    "shadowChestPass": dict(he="מסירת חזה בצל", group="sport", in_app=True, source="dofs", kind="reps", period_s=1.6,
                            dof_fn=lambda t: merge(stance(knee=15 + 10 * up(t), lean=6), both("shoulder_flex", 30 + 50 * up(t)),
                                                   both("elbow_flex", 100 * (1 - up(t))), both("shoulder_abd", 15))),

    # ---------------- Lower body ----------------
    "squat":          dict(he="סקוואט", group="lower", in_app=True, source="app", profile="squat"),
    "miniSquat":      dict(he="מיני סקוואט", group="lower", in_app=True, source="app", profile="miniSquat"),
    "lunge":          dict(he="מכרע", group="lower", in_app=True, source="app", profile="lunge"),
    "wallSit":        dict(he="ישיבה על הקיר", group="lower", in_app=True, source="app", profile="wallSit"),
    "gluteBridge":    dict(he="גשר ישבן", group="lower", in_app=True, source="app", profile="gluteBridge"),
    "jumpSquat":      dict(he="סקוואט קפיצה", group="lower", in_app=True, source="app", profile="jumpSquat"),
    "singleLegSquat": dict(he="סקוואט על רגל אחת", group="lower", in_app=True, source="app", profile="singleLegSquat"),
    "singleLegLunge": dict(he="מכרע על רגל אחת", group="lower", in_app=True, source="app", profile="singleLegLunge"),
    "kneeUpBalance":  dict(he="שיווי משקל עם ברך למעלה", group="lower", in_app=True, source="app", profile="kneeUpBalance"),
    "kneeLiftMarch":  dict(he="הרמות ברכיים בהליכה", group="lower", in_app=True, source="dofs", kind="cyclic", period_s=2.4, alternate=True,
                           dof_fn=lambda t: merge(stance(knee=4), {"hip_flex_R": 80 * up(2 * t) if t < .5 else 0, "knee_flex_R": 90 * up(2 * t) if t < .5 else 4,
                                                                   "hip_flex_L": 80 * up(2 * t - 1) if t >= .5 else 0, "knee_flex_L": 90 * up(2 * t - 1) if t >= .5 else 4,
                                                                   "shoulder_flex_L": 25 * wave(t), "shoulder_flex_R": -25 * wave(t)}, both("elbow_flex", 80))),

    # ---------------- Core / back ----------------
    "plank":          dict(he="פלאנק", group="core", in_app=True, source="app", profile="plank"),
    "hipHinge":       dict(he="כפיפת ירך (הינג')", group="core", in_app=True, source="app", profile="hipHinge"),
    "trunkRotation":  dict(peak_t=0.25, he="סיבובי גו", group="warmup", in_app=True, source="dofs", kind="cyclic", period_s=3.0,
                           dof_fn=lambda t: merge(stance(knee=8), {"spine_twist": 35 * wave(t)}, both("shoulder_flex", 70), both("elbow_flex", 110))),

    # ---------------- Cardio / warm-up (the app's cyclic drills) ----------------
    "runInPlace":     dict(he="ריצה במקום", group="warmup", in_app=True, source="app", profile="runInPlace"),
    "highKnees":      dict(he="הרמות ברכיים גבוהות", group="warmup", in_app=True, source="app", profile="highKnees"),
    "buttKicks":      dict(he="עקבים לישבן", group="warmup", in_app=True, source="app", profile="buttKicks"),
    "aSkip":          dict(he="דילוג A", group="warmup", in_app=True, source="app", profile="aSkip"),
    "accelMarch":     dict(he="צעידת האצה", group="warmup", in_app=True, source="app", profile="accelMarch"),
    "lateralShuffle": dict(peak_t=0.25, he="דשדוש לצדדים", group="warmup", in_app=True, source="dofs", kind="cyclic", period_s=1.6,
                           dof_fn=lambda t: merge(stance(knee=30, hip=25, ankle=14, lean=12), {"root_x": 0.12 * wave(t),
                                                  "hip_abd_L": 8 + 6 * max(0, wave(t)), "hip_abd_R": 8 + 6 * max(0, -wave(t))},
                                                  both("shoulder_flex", 25), both("elbow_flex", 70))),

    # ---------------- Sport skill (in the app's catalog) ----------------
    "shadowKick":     dict(he="בעיטה בצל", group="sport", in_app=True, source="dofs", kind="strike", period_s=2.2, dof_fn=lambda t: strike_pose(t, "instep"), contact_t=0.5, support="L"),
    "shadowPass":     dict(he="מסירה בצל", group="sport", in_app=True, source="dofs", kind="strike", period_s=2.0, dof_fn=lambda t: strike_pose(t, "inside"), contact_t=0.5, support="L"),
    "gkStance":       dict(he="עמידת שוער", group="sport", in_app=True, source="app", profile="gkStance"),
    "shadowStroke":   dict(peak_t=0.25, he="פורהנד בצל", group="sport", in_app=True, source="dofs", kind="cyclic", period_s=1.8,
                           dof_fn=lambda t: merge(stance(knee=15, lean=8), {"spine_twist": -40 * wave(t), "shoulder_flex_R": 45 + 35 * wave(t),
                                                  "shoulder_abd_R": 45, "elbow_flex_R": 25, "shoulder_flex_L": 50, "elbow_flex_L": 90})),

    # ---------------- Stretches — NEW (not in the app's catalog yet) ----------------
    "hamstringReach": dict(he="מתיחת שריר ירך אחורי", group="stretch", in_app=False, source="dofs", kind="reps", period_s=5.0,
                           dof_fn=lambda t: merge(stance(lean=70 * up(t)), both("shoulder_flex", 70 * up(t)), {"neck_flex": 15 * up(t)})),
    "quadStretch":    dict(he="מתיחת ארבע ראשי בעמידה", group="stretch", in_app=False, source="dofs", kind="hold", period_s=4.0,
                           dof_fn=lambda t: merge(stance(knee=4), {"hip_flex_R": -10, "knee_flex_R": 150, "ankle_dorsi_R": -30,
                                                  "shoulder_flex_R": -35, "elbow_flex_R": 25, "shoulder_abd_L": 40})),
    "sideBend":       dict(peak_t=0.25, he="כפיפה לצד", group="stretch", in_app=False, source="dofs", kind="cyclic", period_s=5.0,
                           dof_fn=lambda t: merge(stance(), {"side_bend": 25 * wave(t),
                                                  "shoulder_abd_R": 20 + 140 * max(0, wave(t)), "shoulder_abd_L": 20 + 140 * max(0, -wave(t))})),
    "overheadReach":  dict(he="מתיחה למעלה על הבהונות", group="stretch", in_app=False, source="dofs", kind="reps", period_s=3.0,
                           dof_fn=lambda t: merge(stance(ankle=-25 * up(t)), both("shoulder_flex", 170 * up(t)), both("shoulder_abd", 10))),
}


# =============================================================================================
# 5b. EVERY EXERCISE IN THE APP (12-27 round 3) — one clip per analyzer cueKey in
#     client/src/utils/exerciseAnalysis.js (147 exercise names → 98 motions), the warm-up moves,
#     and the names that share a cueKey but move differently. key = the cueKey (or cueKey_variant).
#     sports: the app's sport keys (sportLogic.js SPORTS). needs: the catalog's body vocabulary.
#     The motions are written here in anatomical degrees (the app has no Ghost for these yet).
# =============================================================================================
def ramp(t, a, b):          # 0 before a, 1 after b, smooth between
    if t <= a: return 0.0
    if t >= b: return 1.0
    x = (t - a) / (b - a); return x * x * (3 - 2 * x)

def pulse(t, a, b):         # 0 → 1 → 0 inside [a, b]
    if t <= a or t >= b: return 0.0
    return math.sin(math.pi * (t - a) / (b - a))

def arms(flex=None, abd=None, elbow=None, lat=None, L=None, R=None):
    d = {}
    for S in ("L", "R"):
        o = (L if S == "L" else R) or {}
        for k, v in (("shoulder_flex", flex), ("shoulder_abd", abd), ("elbow_flex", elbow), ("elbow_lat", lat)):
            v = o.get(k, v)
            if v is not None: d[f"{k}_{S}"] = v
    return d

def squat_pose(u, lean=45):
    return stance(knee=95 * u, hip=52 * u, ankle=43 * u, lean=lean * u)

def side_of(t):             # alternating halves: R in the first half, L in the second
    return "R" if (t % 1) < 0.5 else "L"

def half(t):                # 0..1 inside each half
    return ((t % 0.5) * 2)

def seated(**k):
    d = {"_seated": True}; d.update(k); return d

def quad(**k):              # on hands and knees (level the hands with the knees)
    d = {"root_pitch": 80, "trunk_lean": 0, **both("hip_flex", 90), **both("knee_flex", 90), **both("shoulder_flex", 80),
         **both("elbow_flex", 0), **both("ankle_dorsi", -30), "_level": (("forearm_L", "tail"), ("shin_L", "head"), 50, 110)}
    d.update(k); return d

def supine(**k):            # lying on the back, knees bent, feet flat
    d = {"root_pitch": -88, **both("hip_flex", 50), **both("knee_flex", 100), **both("ankle_dorsi", 10), **both("shoulder_flex", 10), "_ground": "all"}
    d.update(k); return d

def prone_flat(**k):
    d = {"root_pitch": 88, **both("shoulder_flex", 0), "_ground": "all"}
    d.update(k); return d

def crutch(t_tip=(0.25, 0.0, 0.0), **k):   # standing on the working leg (R; the stump = AMP_SIDE L), crutches planted
    tips = {"L": t_tip, "R": t_tip} if not isinstance(t_tip, dict) else t_tip
    d = {"_support": "R", "_crutch": tips, "hip_flex_L": 20, "knee_flex_L": 25, "trunk_lean": 8,
         "hip_flex_R": 8, "knee_flex_R": 8, "ankle_dorsi_R": 3}
    d.update(k); return d

def stroke_pose(t, amp=1.0, high=0.0, seat=False, side="R"):
    w = wave(t) * amp
    d = {"spine_twist": -40 * w, f"shoulder_flex_{side}": 45 + 35 * w - 30 * high * w, f"shoulder_abd_{side}": 45 + 20 * high,
         f"elbow_flex_{side}": 25, "shoulder_flex_L" if side == "R" else "shoulder_flex_R": 50, "elbow_flex_L" if side == "R" else "elbow_flex_R": 90}
    return merge(seated(trunk_lean=8) if seat else stance(knee=18, lean=8), d)

def serve_pose(t, jump=0.0, seat=False):
    load = ramp(t, 0.0, 0.35) * (1 - ramp(t, 0.55, 0.7)); hit = pulse(t, 0.45, 0.85)
    d = {"shoulder_flex_L": 170 * ramp(t, 0.05, 0.35) * (1 - ramp(t, 0.6, 0.85)),
         "shoulder_abd_R": 90 * load + 20 * hit, "elbow_flex_R": 110 * load, "shoulder_flex_R": 30 * load + 145 * hit,
         "spine_flex": -15 * load + 25 * hit, "spine_twist": 30 * load - 25 * hit}
    base = seated(trunk_lean=-5 * load + 15 * hit) if seat else stance(knee=35 * load, hip=20 * load, ankle=15 * load, lean=-5 * load + 15 * hit)
    if jump and not seat: d["root_up"] = jump * pulse(t, 0.48, 0.75)
    return merge(base, d)

def chest_pass(t, down=0.0, seat=False):
    u = up(t)
    a = arms(flex=30 + 50 * u - 25 * down * u, elbow=100 * (1 - u), abd=15)
    return merge(seated(trunk_lean=8 * u) if seat else stance(knee=15 + 10 * u, lean=6 + 6 * u), a)

def shoot(t, jump=0.0, seat=False):
    load = ramp(t, 0.0, 0.35) * (1 - ramp(t, 0.45, 0.6)); rel = ramp(t, 0.4, 0.6) * (1 - ramp(t, 0.85, 1.0))
    a = {"shoulder_flex_R": 100 + 65 * rel, "elbow_flex_R": 100 * (1 - rel), "shoulder_flex_L": 95 + 40 * rel * 0.5, "elbow_flex_L": 70, "shoulder_abd_L": 20}
    base = seated(trunk_lean=5) if seat else stance(knee=45 * load, hip=30 * load, ankle=20 * load, lean=8 * load)
    if jump and not seat: a["root_up"] = jump * pulse(t, 0.4, 0.8)
    return merge(base, a)

WHEEL = dict(center_f=-0.02, center_h=0.30, radius=0.28, out=0.27)   # matches the preview / app chair model
def push_rim(t, speed=1.0, lean=25):     # wheelchair push: the hands ride the push rim — top-back → front-low, then back over it
    p = (t * speed) % 1
    if p < 0.6: phi, off = -40 + 100 * ramp(p, 0.0, 0.6), 0.0
    else: phi, off = 60 - 100 * ramp(p, 0.6, 1.0), 0.07 * pulse(p, 0.6, 1.0)
    rr = WHEEL["radius"] + off
    f = WHEEL["center_f"] + rr * math.sin(math.radians(phi)); h = WHEEL["center_h"] + rr * math.cos(math.radians(phi))
    tgt = (f, WHEEL["out"], h)
    lean_now = 0.45 * lean + 0.35 * lean * ramp(p, 0.0, 0.6) * (1 - ramp(p, 0.6, 1.0))
    return merge(seated(trunk_lean=lean_now), {"_crutch": {"L": tgt, "R": tgt}, "_reach_abs": True, "_reach_len": 0.0})

def gk_dive(t, side="L", arms_n=2, low=False):
    u = ramp(t, 0.15, 0.55) * (1 - ramp(t, 0.8, 1.0))
    sgn = 1 if side == "L" else -1
    d = merge(stance(knee=35 * (1 - u), hip=25 * (1 - u), ankle=15 * (1 - u), lean=15 * (1 - u)),
              {"root_roll": sgn * (85 if low else 70) * u, "root_x": sgn * 0.55 * u, "side_bend": sgn * 10 * u, "_ground": "all"})
    reach = 175 if not low else 120
    for S in ("L", "R"):
        if arms_n == 2 or S == side:
            d[f"shoulder_abd_{S}"] = 40 + (reach - 40) * u if S == side else 40 + (reach - 60) * u
            d[f"elbow_flex_{S}"] = 30 * (1 - u)
        else:
            d[f"shoulder_abd_{S}"] = 40 * (1 - u); d[f"elbow_flex_{S}"] = 80
    return d

APP_EX = {}
def ex(key, he, group, sports, needs, fn, kind="reps", period=2.0, source_app=None, **kw):
    if source_app:
        APP_EX[key] = dict(he=he, group=group, sports=sports, needs=needs, in_app=True, source="app", profile=source_app, **kw)
    else:
        APP_EX[key] = dict(he=he, group=group, sports=sports, needs=needs, in_app=True, source="dofs", kind=kind, period_s=period, dof_fn=fn, **kw)

FIT = ["fitness"]; RH = ["rehab"]; FB = ["football"]; BB = ["basketball"]; TN = ["tennis"]
FA = ["footballAmputee"]; GK = ["footballAmputeeGK", "football"]; WB = ["basketballWheelchair"]; WT = ["tennisWheelchair"]
STAND2 = ["standing", "bilateralStance"]; STAND = ["standing"]; DYN = ["standing", "twoLegs"]; FLOOR = ["floor"]; ARMS = ["arms"]; SEAT = ["seated"]

# ---------------- fitness — standing ----------------
ex("bicep_hammer", "כפיפות פטיש", "upper", FIT, ARMS, lambda t: merge(stance(), arms(flex=8, elbow=10 + 120 * up(t)), both("forearm_twist", 80)), period=2.6, cue_key="bicep")
ex("tricep", "הרחבת מרפק (טריצפס)", "upper", FIT, ARMS, lambda t: merge(stance(), arms(flex=170, abd=8, elbow=130 - 115 * up(t))), period=2.6)
ex("row", "משיכת משקולת בהטיה", "upper", FIT, ARMS + STAND2, lambda t: merge(stance(knee=20, hip=0, ankle=8, lean=45), arms(flex=45 - 65 * up(t), elbow=10 + 85 * up(t), abd=10)), period=2.6)
ex("row_upright", "משיכה זקופה", "upper", FIT, ARMS, lambda t: merge(stance(), arms(abd=10 + 75 * up(t), flex=10, elbow=10 + 110 * up(t))), period=2.6, cue_key="row")
ex("pullApart", "מתיחת גומייה", "upper", FIT, ["arms", "twoArms"], lambda t: merge(stance(), arms(flex=90 * (1 - up(t)), abd=90 * up(t), elbow=5)), period=2.4)
ex("squat_goblet", "סקוואט גובלט", "lower", FIT, STAND2, lambda t: merge(squat_pose(up(t), lean=35), arms(flex=35, elbow=140, abd=5)), period=3.2, cue_key="squat")
ex("squat_sumo", "סקוואט סומו", "lower", FIT, STAND2, lambda t: merge(squat_pose(up(t), lean=25), both("hip_abd", 25), both("thigh_twist", 30), arms(flex=25, elbow=120)), period=3.2, cue_key="squat")
ex("dip", "שקיעות על ספסל", "upper", FIT, ["arms", "twoArms"], lambda t: merge(seated(trunk_lean=5, **both("knee_flex", 55)), arms(flex=-40, elbow=10 + 80 * up(t)), {"root_up": -0.14 * up(t)}), period=2.6, prop="bench")
ex("stepUp", "סטפ-אפ (עלייה על מדרגה)", "lower", FIT, DYN,
   lambda t: merge(stance(), {"hip_flex_R": 70 * (1 - ramp(t, 0.15, 0.55)) + 70 * ramp(t, 0.8, 1.0), "knee_flex_R": 90 * (1 - ramp(t, 0.15, 0.55)) + 90 * ramp(t, 0.8, 1.0),
                              "hip_flex_L": 35 * pulse(t, 0.35, 0.8), "knee_flex_L": 60 * pulse(t, 0.35, 0.8), "_support": "R", "_floor": {"R": 0.30}}, arms(flex=15, elbow=60)),
   period=3.0, prop="box", cue_key="lunge")
ex("arnoldPress", "לחיצת ארנולד", "upper", FIT, ARMS, lambda t: merge(stance(), arms(abd=20 + 150 * up(t), lat=135 * (1 - up(t)) + 10), both("upperarm_twist", 70 * (1 - up(t)))), period=3.0, cue_key="shoulder")
ex("jump_jack", "ג'אמפינג ג'קס", "warmup", FIT, DYN, lambda t: merge(stance(knee=10), {"root_up": 0.08 * pulse(t, 0.2, 0.45) + 0.08 * pulse(t, 0.7, 0.95)}, both("hip_abd", 22 * up(t)), arms(abd=15 + 155 * up(t), elbow=5)), kind="cyclic", period=1.2, cue_key="jump")
ex("jump_skater", "קפיצות מחליק", "warmup", FIT, DYN, lambda t: merge(stance(knee=35, hip=30, ankle=15, lean=25), {"root_x": 0.35 * math.cos(2 * math.pi * t), "_support": "R" if math.cos(2 * math.pi * t) < 0 else "L",
   "hip_flex_L" if math.cos(2 * math.pi * t) < 0 else "hip_flex_R": -5, "hip_abd_L" if math.cos(2 * math.pi * t) < 0 else "hip_abd_R": -15, "knee_flex_L" if math.cos(2 * math.pi * t) < 0 else "knee_flex_R": 70}, arms(flex=40 * math.cos(2 * math.pi * t), elbow=40)), kind="cyclic", period=1.6, cue_key="jump")
ex("jump_tuck", "קפיצות טאק", "warmup", FIT, DYN, lambda t: merge(stance(knee=40 * (1 - pulse(t, 0.3, 0.8)) + 110 * pulse(t, 0.45, 0.7), hip=30 + 70 * pulse(t, 0.45, 0.7), ankle=15, lean=15), {"root_up": 0.45 * pulse(t, 0.3, 0.8)}, arms(flex=30, elbow=80)), period=1.4, cue_key="jump")
ex("jump_star", "קפיצות כוכב", "warmup", FIT, DYN, lambda t: merge(stance(knee=35 * (1 - pulse(t, 0.25, 0.8)), hip=25 * (1 - pulse(t, 0.25, 0.8)), ankle=12, lean=10), {"root_up": 0.35 * pulse(t, 0.3, 0.8)}, both("hip_abd", 35 * pulse(t, 0.35, 0.75)), arms(abd=20 + 140 * pulse(t, 0.3, 0.8), elbow=10)), period=1.4, cue_key="jump")
ex("bearCrawl", "זחילת דוב", "core", FIT, FLOOR + ["twoArms"], lambda t: quad(**{"knee_flex_L": 90 - 10 * pulse(t, 0, .5), "knee_flex_R": 90 - 10 * pulse(t, .5, 1), "shoulder_flex_R": 80 + 15 * pulse(t, 0, .5), "shoulder_flex_L": 80 + 15 * pulse(t, .5, 1),
   "_level": (("forearm_L", "tail"), ("foot_L", "toe"), 40, 100)}), kind="cyclic", period=1.4, cue_key="running")
ex("inchworm", "תולעת", "core", FIT, FLOOR + STAND2, lambda t: merge(stance(lean=95 * ramp(t, 0, 0.25) * (1 - ramp(t, 0.35, 0.55)) + 95 * ramp(t, 0.75, 0.9) * (1 - ramp(t, 0.92, 1.0))),
   {"root_pitch": 72 * ramp(t, 0.3, 0.55) * (1 - ramp(t, 0.68, 0.88)), "_ground": "all"}, both("shoulder_flex", 95 * ramp(t, 0, 0.25) * (1 - ramp(t, 0.92, 1.0)))), period=6.0, cue_key="running")
ex("calfRaise", "הרמות עקב", "lower", FIT, STAND2, lambda t: merge(stance(ankle=-28 * up(t)), arms(flex=5, abd=8, elbow=10)), period=2.0)
ex("deadlift", "דדליפט על רגל אחת", "lower", FIT, STAND, lambda t: merge({"trunk_lean": 75 * up(t), "hip_flex_L": 75 * up(t), "knee_flex_L": 15 * up(t), "ankle_dorsi_L": 8 * up(t), "hip_flex_R": 0, "knee_flex_R": 5,
   "_support": "L"}, both("shoulder_flex", 75 * up(t))), period=3.6, support="L")
ex("goodMorning", "גוד מורנינג", "core", FIT, STAND2, lambda t: merge(stance(knee=12 * up(t), lean=70 * up(t)), arms(abd=95, lat=140, flex=0)), period=3.4, cue_key="deadlift")
ex("pull", "מתח", "upper", FIT, ["arms", "twoArms"], lambda t: merge(arms(abd=150 - 90 * up(t), lat=115 * up(t)), both("knee_flex", 60), both("hip_flex", 15),
   {"root_up": 0.42 + 0.42 * up(t), "_ground": "none"}), period=3.0, prop="bar")
ex("shrug", "כיווץ כתפיים", "upper", FIT, ARMS, lambda t: merge(stance(), both("clav_elev", 16 * up(t)), arms(flex=5, abd=6, elbow=5)), period=2.0)
ex("punches", "אגרופים לאוויר", "warmup", FIT, ARMS, lambda t: merge(stance(knee=12, lean=5), {"spine_twist": 18 * wave(t)},
   arms(L=dict(shoulder_flex=20 + 70 * max(0, wave(t)), elbow_flex=100 * (1 - max(0, wave(t)))), R=dict(shoulder_flex=20 + 70 * max(0, -wave(t)), elbow_flex=100 * (1 - max(0, -wave(t)))))), kind="cyclic", period=1.0, warmup=True)
ex("singleArmCircle", "סיבוב יד אחת", "warmup", FIT, ARMS, lambda t: merge(stance(), {"shoulder_abd_R": 80 + 45 * math.cos(2 * math.pi * t), "shoulder_flex_R": 45 * math.sin(2 * math.pi * t), "elbow_flex_R": 15}, arms(L=dict(shoulder_abd=8, elbow_flex=10))), kind="cyclic", period=2.0, warmup=True)

# ---------------- fitness — floor ----------------
ex("birddog", "ציפור-כלב", "core", FIT + RH, FLOOR + ["twoArms"], lambda t: quad(**({"shoulder_flex_R": 80 + 95 * pulse(t, 0, .5), "hip_flex_L": 90 - 90 * pulse(t, 0, .5), "knee_flex_L": 90 - 90 * pulse(t, 0, .5),
   "shoulder_flex_L": 80 + 95 * pulse(t, .5, 1), "hip_flex_R": 90 - 90 * pulse(t, .5, 1), "knee_flex_R": 90 - 90 * pulse(t, .5, 1),
   "_level": (("forearm_L" if t < .5 else "forearm_R", "tail"), ("shin_R" if t < .5 else "shin_L", "head"), 50, 110)})), period=4.0)
ex("crunch", "כפיפות בטן", "core", FIT, FLOOR, lambda t: supine(spine_flex=35 * up(t), neck_flex=15 * up(t), **arms(abd=100, lat=130, flex=0)), period=2.4)
ex("crunch_bicycle", "כפיפות אופניים", "core", FIT, FLOOR, lambda t: supine(spine_flex=30, neck_flex=15, spine_twist=30 * wave(t), hip_flex_L=60 + 40 * wave(t), knee_flex_L=60 + 40 * wave(t), hip_flex_R=60 - 40 * wave(t), knee_flex_R=60 - 40 * wave(t), **arms(abd=100, lat=130)), kind="cyclic", period=2.0, cue_key="crunch")
ex("crunch_reverse", "כפיפות בטן הפוכות", "core", FIT, FLOOR, lambda t: supine(root_pitch=-88 - 22 * up(t), hip_flex_L=90 + 25 * up(t), hip_flex_R=90 + 25 * up(t), knee_flex_L=90, knee_flex_R=90, **both("shoulder_flex", 0)), period=2.4, cue_key="crunch")
ex("deadbug", "דד באג", "core", FIT + RH, FLOOR, lambda t: supine(hip_flex_L=90 - 70 * pulse(t, 0, .5), knee_flex_L=90 - 90 * pulse(t, 0, .5), hip_flex_R=90 - 70 * pulse(t, .5, 1), knee_flex_R=90 - 90 * pulse(t, .5, 1),
   shoulder_flex_R=90 + 85 * pulse(t, 0, .5), shoulder_flex_L=90 + 85 * pulse(t, .5, 1)), period=4.0)
ex("donkeyKick", "בעיטות חמור", "core", FIT, FLOOR, lambda t: quad(**{"hip_flex_R": 90 - 100 * up(t), "_level": (("forearm_L", "tail"), ("shin_L", "head"), 50, 110)}), period=2.0)
ex("flutter", "בעיטות פרפר", "core", FIT, FLOOR, lambda t: supine(hip_flex_L=20 + 12 * wave(t), hip_flex_R=20 - 12 * wave(t), knee_flex_L=0, knee_flex_R=0, ankle_dorsi_L=-20, ankle_dorsi_R=-20, neck_flex=15), kind="cyclic", period=0.8)
ex("hollowBody", "החזקת גוף חלול", "core", FIT, FLOOR, lambda t: supine(spine_flex=18, neck_flex=20, hip_flex_L=25, hip_flex_R=25, knee_flex_L=0, knee_flex_R=0, ankle_dorsi_L=-25, ankle_dorsi_R=-25, **both("shoulder_flex", 170)), kind="hold", period=4.0)
ex("legRaise", "הרמות רגליים", "core", FIT, FLOOR, lambda t: supine(hip_flex_L=5 + 85 * up(t), hip_flex_R=5 + 85 * up(t), knee_flex_L=0, knee_flex_R=0, ankle_dorsi_L=-15, ankle_dorsi_R=-15), period=2.8)
ex("mountain", "מטפס הרים", "core", FIT, FLOOR + ["twoArms"], lambda t: merge(both("shoulder_flex", 75), {"root_pitch": 70, "hip_flex_R": 70 * pulse(t, 0, .5), "knee_flex_R": 90 * pulse(t, 0, .5), "hip_flex_L": 70 * pulse(t, .5, 1), "knee_flex_L": 90 * pulse(t, .5, 1),
   "_level": (("forearm_L", "tail"), ("foot_L" if t >= 0.5 else "foot_R", "toe"), 40, 100)}), kind="cyclic", period=1.0)
ex("plankTap", "פלאנק עם נגיעת כתף", "core", FIT, FLOOR + ["twoArms"], lambda t: merge(both("shoulder_flex", 72), {"root_pitch": 72, "shoulder_flex_R": 72 - 40 * pulse(t, 0, .5), "elbow_flex_R": 130 * pulse(t, 0, .5), "shoulder_abd_R": -25 * pulse(t, 0, .5),
   "shoulder_flex_L": 72 - 40 * pulse(t, .5, 1), "elbow_flex_L": 130 * pulse(t, .5, 1), "shoulder_abd_L": -25 * pulse(t, .5, 1), **both("hip_abd", 8), "_level": (("forearm_L" if t >= .5 else "forearm_R", "tail"), ("foot_L", "toe"), 40, 100)}), kind="cyclic", period=2.4)
ex("russianTwist", "סיבוב רוסי", "core", FIT, FLOOR, lambda t: merge({"root_pitch": -50, **both("hip_flex", 50), **both("knee_flex", 90), "spine_twist": 40 * wave(t), "spine_flex": 10, "_ground": "all"}, arms(flex=60, elbow=80, abd=5)), kind="cyclic", period=2.0)
ex("sideplank", "פלאנק צידי", "core", FIT, FLOOR, lambda t: merge({"root_roll": 70, "shoulder_abd_L": 80, "elbow_flex_L": 90, "shoulder_abd_R": 150 * up(t) + 10, "_level": (("forearm_L", "head"), ("foot_L", "head"), 30, 100, "root_roll")}), kind="hold", period=4.0)
ex("superman", "סופרמן", "core", FIT, FLOOR, lambda t: prone_flat(spine_flex=-14 * up(t), neck_flex=-12 * up(t), **both("hip_flex", -12 * up(t)), **both("shoulder_flex", 165)), kind="hold", period=4.0)
ex("superman_banana", "סופרמן-בננה (גלגול)", "core", FIT, FLOOR, lambda t: merge({"root_pitch": 88, "root_roll": 180 * ramp(t, 0.2, 0.5) * (1 - ramp(t, 0.7, 1.0)), "spine_flex": -12 + 30 * ramp(t, 0.2, 0.5) * (1 - ramp(t, 0.7, 1.0)), "_ground": "all"}, both("shoulder_flex", 165), both("hip_flex", 10)), period=5.0, cue_key="superman")
ex("vups", "כפיפות V", "core", FIT, FLOOR, lambda t: supine(root_pitch=-88 + 40 * up(t), spine_flex=35 * up(t), hip_flex_L=10 + 70 * up(t), hip_flex_R=10 + 70 * up(t), knee_flex_L=0, knee_flex_R=0, **both("shoulder_flex", 170 - 70 * up(t))), period=2.6)

# ---------------- rehab ----------------
ex("rehabCatCow", "חתול-פרה", "rehab", RH, FLOOR, lambda t: quad(spine_flex=-18 + 40 * up(t), neck_flex=15 - 35 * up(t)), period=5.0)
ex("rehabElbowExt", "יישור מרפק מבוקר", "rehab", RH, ARMS, lambda t: merge(stance(), {"elbow_flex_R": 95 - 90 * up(t), "shoulder_flex_R": 10}, arms(L=dict(elbow_flex=10))), period=4.0)
ex("rehabExtRot", "סיבוב חיצוני של הכתף", "rehab", RH, ARMS, lambda t: merge(stance(), {"elbow_flex_R": 90, "upperarm_twist_R": 60 * up(t), "shoulder_abd_R": 8}, arms(L=dict(elbow_flex=10))), period=4.0)
ex("rehabKneeFlex", "כיפוף ברך בישיבה", "rehab", RH, [], lambda t: seated(knee_flex_R=90 - 70 * up(t) if False else 25 + 85 * up(t), **arms(flex=20, elbow=60)), period=4.0, prop="chair", seated=True)
ex("rehabPelvicTilt", "הטיית אגן", "rehab", RH, FLOOR, lambda t: supine(root_pitch=-88 - 6 * up(t), spine_flex=8 * up(t)), period=3.5)
ex("rehabPendulum", "מטוטלת לכתף", "rehab", RH, ARMS, lambda t: merge(stance(knee=15, lean=50), {"shoulder_flex_L": 70, "elbow_flex_L": 10, "shoulder_flex_R": 50 + 12 * math.sin(2 * math.pi * t), "shoulder_abd_R": 12 * math.cos(2 * math.pi * t)}), kind="cyclic", period=3.0, prop="table")
ex("rehabPronSup", "פרונציה וסופינציה", "rehab", RH, ARMS, lambda t: merge(stance(), {"elbow_flex_R": 90, "forearm_twist_R": 70 * wave(t), "shoulder_flex_R": 5}, arms(L=dict(elbow_flex=10))), kind="cyclic", period=3.0)
ex("rehabReach", "הושטת יד", "rehab", RH, ARMS, lambda t: merge(stance(lean=10 * up(t)), {"shoulder_flex_R": 10 + 140 * up(t), "elbow_flex_R": 10}, arms(L=dict(elbow_flex=10))), period=4.0)
ex("rehabSLR", "הרמת רגל ישרה", "rehab", RH, FLOOR, lambda t: supine(hip_flex_R=0 + 45 * up(t), knee_flex_R=0, ankle_dorsi_R=10), period=4.0)
ex("rehabSitToStand", "עמידה-ישיבה", "rehab", RH, STAND2, lambda t: merge(stance(knee=90 * (1 - up(t)), hip=85 * (1 - up(t)), ankle=5, lean=35 * (1 - up(t))), arms(flex=60 * (1 - up(t)), elbow=10)), period=4.0, prop="chair")
ex("rehabWallAngel", "יישור גב כנגד קיר", "rehab", RH, ARMS, lambda t: merge(stance(), arms(abd=70 + 90 * up(t), lat=90 - 70 * up(t))), period=4.0, prop="wall")
ex("rehabWeightShift", "העברת משקל", "rehab", RH, STAND2, lambda t: merge(stance(knee=8), both("hip_abd", 8), {"root_x": 0.08 * wave(t), "side_bend": -4 * wave(t)}, arms(abd=20, elbow=10)), kind="cyclic", period=4.0)

# ---------------- football ----------------
ex("firstTouch", "שליטה ראשונית", "sport", FB, STAND, lambda t: merge(stance(knee=18, lean=8), {"_support": "L", "hip_flex_R": 30 * pulse(t, 0.1, 0.7), "knee_flex_R": 35 * pulse(t, 0.1, 0.7), "thigh_twist_R": 40 * pulse(t, 0.1, 0.7), "ankle_dorsi_R": 15}, arms(abd=35, elbow=40)), period=1.8, support="L")
ex("juggle", "ג'אגלינג", "sport", FB, STAND, lambda t: merge(stance(knee=15, lean=6), {"_support": "L", "hip_flex_R": 38 * up(t), "knee_flex_R": 10 + 30 * up(t), "ankle_dorsi_R": -10}, arms(abd=30, elbow=30)), kind="cyclic", period=0.8, support="L")
ex("headers", "נגיחות ראש", "sport", FB, DYN, lambda t: merge(stance(knee=45 * (1 - pulse(t, 0.3, 0.75)), hip=30 * (1 - pulse(t, 0.3, 0.75)), ankle=15, lean=10), {"root_up": 0.22 * pulse(t, 0.32, 0.78),
   "spine_flex": -22 * ramp(t, 0.3, 0.5) * (1 - ramp(t, 0.5, 0.6)) + 18 * pulse(t, 0.52, 0.8), "neck_flex": 25 * pulse(t, 0.52, 0.8)}, arms(abd=60, flex=20, elbow=60)), period=1.8)
ex("chestControl", "שליטה בחזה", "sport", FB, STAND, lambda t: merge(stance(knee=20 + 10 * up(t)), {"spine_flex": -22 * up(t), "trunk_lean": -8 * up(t), "neck_flex": 15 * up(t)}, arms(abd=50, elbow=30)), period=2.0)
ex("dribbling", "דריבל", "sport", FB, DYN, lambda t: merge(stance(knee=30, hip=20, ankle=15, lean=15), {"hip_flex_R": 20 + 25 * pulse(t, 0, .5), "knee_flex_R": 30 + 20 * pulse(t, 0, .5), "hip_flex_L": 20 + 25 * pulse(t, .5, 1), "knee_flex_L": 30 + 20 * pulse(t, .5, 1),
   "_support": "L" if t < .5 else "R", "root_x": 0.06 * wave(t)}, arms(abd=30, flex=10, elbow=50)), kind="cyclic", period=0.9)
ex("shieldBall", "הגנה על הכדור", "sport", FB + BB, DYN, lambda t: merge(stance(knee=40, hip=30, ankle=18, lean=20), both("hip_abd", 15), {"root_x": 0.08 * wave(t), "side_bend": -6 * wave(t)}, arms(R=dict(shoulder_abd=60, elbow_flex=40), L=dict(shoulder_abd=20, elbow_flex=60))), kind="cyclic", period=2.0)
ex("coneDrill", "תרגיל זריזות (קונוסים)", "sport", FB + BB + TN, DYN, lambda t: merge(stance(knee=35, hip=28, ankle=18, lean=22), {"root_x": 0.3 * math.sin(2 * math.pi * t), "root_y": 0.2 * math.sin(4 * math.pi * t),
   "_support": "L" if math.cos(2 * math.pi * t) > 0 else "R"}, arms(flex=30 * wave(t), elbow=80)), kind="cyclic", period=1.6)
ex("quickTurns", "פניות מהירות", "sport", FB + BB, DYN, lambda t: merge(stance(knee=35, hip=28, ankle=16, lean=18), {"root_yaw": 180 * ramp(t, 0.12, 0.48) * (1 - ramp(t, 0.6, 0.96))}, arms(abd=30, elbow=60)), period=3.2)
ex("kick_instep", "בעיטת גב כף רגל", "sport", FB, STAND, lambda t: strike_pose(t, "instep"), kind="strike", period=2.2, cue_key="kick", contact_t=0.5, support="L")
ex("pass_outside", "מסירה חיצונית", "sport", FB, STAND, lambda t: strike_pose(t, "outside"), kind="strike", period=2.0, cue_key="pass", contact_t=0.5, support="L")
ex("kick_chip", "צ'יפ / בעיטת קשת", "sport", FB, STAND, lambda t: strike_pose(t, "chip"), kind="strike", period=2.2, cue_key="kick", contact_t=0.5, support="L", new=True)
ex("pass_low", "פס נמוך (בעיטה נמוכה)", "sport", FB, STAND, lambda t: strike_pose(t, "low"), kind="strike", period=2.0, cue_key="pass", contact_t=0.5, support="L", new=True)

# ---------------- goalkeeper ----------------
ex("gkDive", "צלילה לשער", "sport", GK, DYN, lambda t: gk_dive(t, "L", 2), period=2.6)
ex("gkDive_one", "עצירה ביד אחת", "sport", GK, DYN, lambda t: gk_dive(t, "L", 1), period=2.6, cue_key="gkDive")
ex("gkDive_low", "עצירה נמוכה", "sport", GK, DYN, lambda t: gk_dive(t, "R", 2, low=True), period=2.4, cue_key="gkDive")
ex("gkDistribution", "הפצה מהשער (זריקה)", "sport", GK, STAND, lambda t: merge(stance(knee=20, lean=5 + 15 * pulse(t, 0.45, 0.9)), {"hip_flex_L": 25 * ramp(t, 0.2, 0.5), "knee_flex_L": 15, "spine_twist": 30 * (1 - ramp(t, 0.3, 0.6)) - 20 * pulse(t, 0.5, 0.9),
   "shoulder_abd_R": 90 * (1 - ramp(t, 0.45, 0.7)), "shoulder_flex_R": -30 * (1 - ramp(t, 0.35, 0.5)) + 175 * pulse(t, 0.4, 0.85), "elbow_flex_R": 90 * (1 - ramp(t, 0.45, 0.65)), "shoulder_flex_L": 60, "elbow_flex_L": 30}), period=2.2)
ex("gkCatchHigh", "תפיסה גבוהה", "sport", GK, DYN, lambda t: merge(stance(knee=40 * (1 - pulse(t, 0.3, 0.75)), hip=25 * (1 - pulse(t, 0.3, 0.75)), ankle=15, lean=8), {"root_up": 0.3 * pulse(t, 0.3, 0.78), "hip_flex_R": 70 * pulse(t, 0.35, 0.75), "knee_flex_R": 80 * pulse(t, 0.35, 0.75)},
   arms(flex=60 + 115 * pulse(t, 0.25, 0.85), elbow=40 * (1 - pulse(t, 0.25, 0.85)) + 10, abd=10)), period=2.0, cue_key="gkDistribution")
ex("gkQuickRelease", "שחרור מהיר (גלגול)", "sport", GK, STAND, lambda t: merge(stance(knee=20 + 40 * pulse(t, 0.3, 0.8), hip=15 + 30 * pulse(t, 0.3, 0.8), ankle=15, lean=10 + 30 * pulse(t, 0.3, 0.8)), {"hip_flex_L": 30 * pulse(t, 0.3, 0.8), "knee_flex_L": 60 * pulse(t, 0.3, 0.8),
   "shoulder_flex_R": -40 * (1 - ramp(t, 0.35, 0.6)) + 60 * ramp(t, 0.45, 0.7) * (1 - ramp(t, 0.85, 1)), "elbow_flex_R": 10, "shoulder_flex_L": 30, "elbow_flex_L": 40}), period=2.0, cue_key="gkDistribution")
ex("gkReaction", "תגובה מהירה", "sport", GK, DYN, lambda t: merge(stance(knee=35, hip=25, ankle=15, lean=15), {"root_up": 0.05 * pulse(t, 0.0, 0.15) + 0.05 * pulse(t, 0.5, 0.65), "root_x": 0.12 * wave(t)},
   arms(L=dict(shoulder_abd=40 + 90 * pulse(t, 0.1, 0.45), elbow_flex=40), R=dict(shoulder_abd=40 + 90 * pulse(t, 0.6, 0.95), elbow_flex=40))), kind="cyclic", period=1.6)
ex("gkFootwork", "עבודת רגליים שוער", "sport", GK, DYN, lambda t: merge(stance(knee=35, hip=25, ankle=15, lean=15), {"root_x": 0.3 * wave(t), "_support": "L" if math.cos(2 * math.pi * t) > 0 else "R"}, both("hip_abd", 8 + 6 * up(2 * t)), arms(abd=40, flex=30, elbow=50)), kind="cyclic", period=1.6, cue_key="footwork")

# ---------------- basketball ----------------
ex("shooting", "זריקה לסל", "sport", BB, STAND2, lambda t: shoot(t), period=2.0)
ex("shooting_jump", "זריקת קפיצה", "sport", BB, DYN, lambda t: shoot(t, jump=0.22), period=2.0, cue_key="shooting")
ex("handDribble", "כדרור ביד", "sport", BB, STAND2, lambda t: merge(stance(knee=35, hip=25, ankle=16, lean=22), {"shoulder_flex_R": 30, "elbow_flex_R": 30 + 40 * up(t), "shoulder_abd_R": 15, "shoulder_flex_L": 40, "shoulder_abd_L": 35, "elbow_flex_L": 70}), kind="cyclic", period=0.5)
ex("dribble_behind", "דריבל מאחורי הגב", "sport", BB, STAND2, lambda t: merge(stance(knee=35, hip=25, ankle=16, lean=18), {"shoulder_flex_R": 30 - 75 * up(t), "shoulder_abd_R": 20 - 25 * up(t), "elbow_flex_R": 60, "spine_twist": 15 * up(t)}, arms(L=dict(shoulder_flex=30, elbow_flex=70))), period=1.4, cue_key="handDribble")
ex("layup", "עלייה לסל", "sport", BB, DYN, lambda t: merge(stance(knee=30 * (1 - pulse(t, 0.4, 0.9)), hip=20, ankle=12, lean=10), {"_support": "L", "root_up": 0.3 * pulse(t, 0.45, 0.9), "hip_flex_R": 90 * pulse(t, 0.4, 0.9), "knee_flex_R": 90 * pulse(t, 0.4, 0.9),
   "shoulder_flex_R": 40 + 135 * pulse(t, 0.35, 0.95), "elbow_flex_R": 60 * (1 - pulse(t, 0.35, 0.95)), "shoulder_flex_L": 40, "elbow_flex_L": 70}), period=2.0)
ex("crossover", "קרוסאובר", "sport", BB, DYN, lambda t: merge(stance(knee=38, hip=28, ankle=16, lean=22), {"root_x": 0.15 * wave(t), "shoulder_flex_R": 30 * max(0, wave(t)) + 20, "elbow_flex_R": 30 + 40 * max(0, wave(t)), "shoulder_flex_L": 30 * max(0, -wave(t)) + 20, "elbow_flex_L": 30 + 40 * max(0, -wave(t)),
   "shoulder_abd_R": 15 - 25 * max(0, -wave(t)), "shoulder_abd_L": 15 - 25 * max(0, wave(t))}), kind="cyclic", period=1.4)
ex("defensiveSlide", "החלקת הגנה", "sport", BB, DYN, lambda t: merge(stance(knee=50, hip=38, ankle=20, lean=20), both("hip_abd", 16), {"root_x": 0.35 * wave(t), "_support": "L" if math.cos(2 * math.pi * t) > 0 else "R"}, arms(abd=70, elbow=30)), kind="cyclic", period=1.6)
ex("bouncePass", "מסירת הקפצה", "sport", BB, STAND2, lambda t: chest_pass(t, down=1.0), period=1.6)
ex("overheadPass", "מסירה מעל הראש", "sport", BB, STAND2, lambda t: merge(stance(knee=12, lean=4 + 10 * pulse(t, 0.4, 0.9)), arms(flex=170 - 50 * pulse(t, 0.4, 0.9), elbow=100 * (1 - pulse(t, 0.4, 0.9)), abd=10)), period=1.8)
ex("spinMove", "ספין מוב", "sport", BB, DYN, lambda t: merge(stance(knee=38, hip=28, ankle=16, lean=20), {"root_yaw": 360 * ramp(t, 0.15, 0.75), "_support": "L"}, arms(R=dict(shoulder_flex=30, elbow_flex=60), L=dict(shoulder_abd=50, elbow_flex=50))), period=2.2)
ex("hookShot", "הוק שוט", "sport", BB, DYN, lambda t: merge(stance(knee=25, lean=5), {"_support": "L", "root_up": 0.2 * pulse(t, 0.4, 0.85), "hip_flex_R": 70 * pulse(t, 0.35, 0.85), "knee_flex_R": 80 * pulse(t, 0.35, 0.85), "side_bend": 15 * pulse(t, 0.3, 0.9),
   "shoulder_abd_R": 30 + 145 * pulse(t, 0.3, 0.9), "elbow_flex_R": 20, "shoulder_abd_L": 50, "elbow_flex_L": 70}), period=2.0)
ex("postMoves", "תנועות פוסט", "sport", BB, DYN, lambda t: merge(stance(knee=40, hip=30, ankle=16, lean=20), both("hip_abd", 15), {"root_yaw": -70 * ramp(t, 0.3, 0.55) * (1 - ramp(t, 0.8, 1.0)), "_support": "R"}, arms(flex=50, elbow=120, abd=20)), period=2.6)

# ---------------- tennis ----------------
ex("stroke_drop", "דרופ שוט", "sport", TN, STAND, lambda t: stroke_pose(t, amp=0.45), kind="cyclic", period=1.8, cue_key="stroke")
ex("stroke_slice", "סלייס", "sport", TN, STAND, lambda t: stroke_pose(t, amp=0.9, high=1.0), kind="cyclic", period=1.8, cue_key="stroke")
ex("serve", "הגשה", "sport", TN, STAND2, lambda t: serve_pose(t, jump=0.06), period=2.4)
ex("volley", "ווליי", "sport", TN, STAND, lambda t: merge(stance(knee=28, hip=18, ankle=12, lean=12), {"shoulder_flex_R": 55 + 18 * up(t), "shoulder_abd_R": 30, "elbow_flex_R": 35 - 15 * up(t), "spine_twist": -10 * up(t), "shoulder_flex_L": 45, "elbow_flex_L": 70}), period=1.2)
ex("smash", "סמאש", "sport", TN, DYN, lambda t: serve_pose(t, jump=0.25), period=2.2)
ex("splitStep", "ספליט סטפ", "sport", TN + BB, DYN, lambda t: merge(stance(knee=15 + 20 * pulse(t, 0.5, 1.0), hip=10 + 15 * pulse(t, 0.5, 1.0), ankle=10, lean=10), {"root_up": 0.08 * pulse(t, 0.25, 0.5)}, both("hip_abd", 6 + 8 * ramp(t, 0.4, 0.6)), arms(flex=40, elbow=70)), period=1.2)
ex("footwork", "עבודת רגליים", "sport", TN + FB, DYN, lambda t: merge(stance(knee=25, hip=18, ankle=12, lean=12), {"_support": "L" if t % 0.5 < 0.25 else "R", "ankle_dorsi_L": -15 * pulse(t % 0.5, 0, 0.25) + 12, "ankle_dorsi_R": -15 * pulse((t + 0.25) % 0.5, 0, 0.25) + 12}, arms(flex=35, elbow=80)), kind="cyclic", period=0.6)
ex("footwork_ready", "עמדת קבלה", "sport", TN, STAND2, lambda t: merge(stance(knee=30, hip=22, ankle=14, lean=18), both("hip_abd", 14), arms(flex=45, elbow=90)), kind="hold", period=3.0, cue_key="footwork")
ex("footwork_net", "גישה לרשת", "sport", TN, DYN, lambda t: merge(stance(knee=20 + 15 * pulse(t, 0.7, 1.0), lean=15), {"root_y": 0.6 * ramp(t, 0.0, 0.7) * (1 - ramp(t, 0.85, 1.0)), "hip_flex_R": 45 * pulse(t, 0.0, 0.35), "knee_flex_R": 60 * pulse(t, 0.0, 0.35),
   "hip_flex_L": 45 * pulse(t, 0.35, 0.7), "knee_flex_L": 60 * pulse(t, 0.35, 0.7), "_support": "L" if t < 0.35 else "R"}, arms(flex=40, elbow=80)), period=2.4, cue_key="footwork")

# ---------------- wheelchair (seated) ----------------
ex("wcPushSprint", "ספרינט בכיסא", "sport", WB + WT, SEAT, lambda t: push_rim(t), kind="cyclic", period=0.9, seated=True)
ex("wcPickRoll", "פיק אנד רול בכיסא", "sport", WB, SEAT, lambda t: merge(push_rim(t * 2 % 1), {"root_yaw": 60 * ramp(t, 0.3, 0.6) * (1 - ramp(t, 0.8, 1.0))}), period=2.4, seated=True, cue_key="wcPushSprint")
ex("wcFast", "דחיפה מהירה בכיסא", "sport", WB + WT, SEAT, lambda t: push_rim(t, lean=32), kind="cyclic", period=0.6, seated=True, cue_key="wcPushSprint")
ex("wcSplitStep", "ספליט סטפ בכיסא", "sport", WT, SEAT, lambda t: merge(push_rim(0.25 + 0.25 * wave(t)), {"root_y": 0.08 * wave(t)}), kind="cyclic", period=1.0, seated=True, cue_key="wcPushSprint")
ex("wcRecovery", "התאוששות דחיפה בכיסא", "sport", WB + WT, SEAT, lambda t: push_rim(t, lean=20), kind="cyclic", period=1.4, seated=True, cue_key="wcPushSprint")
ex("wheelchairShooting", "זריקה מכיסא גלגלים", "sport", WB, SEAT, lambda t: shoot(t, seat=True), period=2.0, seated=True)
ex("wcLayup", "לייאפ מכיסא", "sport", WB, SEAT, lambda t: merge(seated(trunk_lean=10 - 15 * pulse(t, 0.4, 0.9)), {"shoulder_flex_R": 40 + 135 * pulse(t, 0.35, 0.95), "elbow_flex_R": 60 * (1 - pulse(t, 0.35, 0.95)), "shoulder_flex_L": -20, "elbow_flex_L": 60}), period=2.0, seated=True, cue_key="wheelchairShooting")
ex("wcRebound", "חסימת ריבאונד מכיסא", "sport", WB, SEAT, lambda t: merge(seated(trunk_lean=-5 * up(t)), arms(flex=90 + 80 * up(t), elbow=40 * (1 - up(t)), abd=15)), period=1.8, seated=True, cue_key="wheelchairShooting")
ex("wheelchairDribble", "כדרור מכיסא גלגלים", "sport", WB, SEAT, lambda t: merge(seated(trunk_lean=10), {"side_bend": -10, "shoulder_abd_R": 25, "shoulder_flex_R": 10, "elbow_flex_R": 30 + 40 * up(t), "shoulder_flex_L": 30, "elbow_flex_L": 70}), kind="cyclic", period=0.55, seated=True)
ex("wcDefense", "הגנה מכיסא", "sport", WB, SEAT, lambda t: merge(seated(trunk_lean=8), {"root_x": 0.12 * wave(t)}, arms(abd=80, elbow=30)), kind="cyclic", period=1.8, seated=True, cue_key="wheelchairDribble")
ex("wheelchairPass", "מסירת חזה מכיסא", "sport", WB, SEAT, lambda t: chest_pass(t, seat=True), period=1.6, seated=True)
ex("wcBouncePass", "מסירת הקפצה מכיסא", "sport", WB, SEAT, lambda t: chest_pass(t, down=1.0, seat=True), period=1.6, seated=True)
ex("wcHookShot", "הוק שוט מכיסא", "sport", WB, SEAT, lambda t: merge(seated(trunk_lean=5), {"side_bend": 15 * pulse(t, 0.3, 0.9), "shoulder_abd_R": 30 + 145 * pulse(t, 0.3, 0.9), "elbow_flex_R": 20, "shoulder_abd_L": 40, "elbow_flex_L": 70}), period=2.0, seated=True, cue_key="hookShot")
ex("wheelchairStroke", "פורהנד מכיסא גלגלים", "sport", WT, SEAT, lambda t: stroke_pose(t, seat=True), kind="cyclic", period=1.8, seated=True)
ex("wcVolley", "ווליי מכיסא", "sport", WT, SEAT, lambda t: merge(seated(trunk_lean=10), {"shoulder_flex_R": 55 + 18 * up(t), "shoulder_abd_R": 30, "elbow_flex_R": 35 - 15 * up(t), "spine_twist": -10 * up(t), "shoulder_flex_L": 40, "elbow_flex_L": 70}), period=1.2, seated=True, cue_key="wheelchairStroke")
ex("wcReturn", "קבלה מכיסא", "sport", WT, SEAT, lambda t: stroke_pose(t, amp=0.7, seat=True), kind="cyclic", period=1.6, seated=True, cue_key="wheelchairStroke")
ex("wcDropShot", "דרופ שוט מכיסא", "sport", WT, SEAT, lambda t: stroke_pose(t, amp=0.4, seat=True), kind="cyclic", period=1.8, seated=True, cue_key="wheelchairStroke")
ex("wheelchairServe", "הגשה מכיסא גלגלים", "sport", WT, SEAT, lambda t: serve_pose(t, seat=True), period=2.4, seated=True)
ex("wcSmash", "סמאש מכיסא", "sport", WT, SEAT, lambda t: merge(serve_pose(t, seat=True), {"spine_flex": 30 * pulse(t, 0.45, 0.85)}), period=2.2, seated=True)

# ---------------- amputee football — on crutches (stump = AMP_SIDE L; mirrored clips for R) ----------------

# ---------------- strikes: one clear motion profile per kick / pass type (12-28: the trainee must SEE which part of the foot
#                  strikes and how the body is set) — contact at t = 0.5 (the ball meets the foot there, see coach_preview BALL)
STRIKE = {   # backswing / contact / follow hip flex, backswing / contact / follow knee, ankle, thigh twist, hip abduction at contact, trunk, plant knee
    "instep":  dict(bh=-35, ch=15, fh=80, bk=110, ck=25, fk=10, ank=-40, tw=0,   abd=0,   trunk=14, plant=30),   # laces, pointed toes, over the ball
    "inside":  dict(bh=-18, ch=10, fh=45, bk=70,  ck=15, fk=10, ank=8,   tw=45,  abd=6,   trunk=4,  plant=22),   # the inside of the foot, locked ankle
    "outside": dict(bh=-20, ch=12, fh=40, bk=80,  ck=20, fk=15, ank=-28, tw=-28, abd=-12, trunk=8,  plant=24),   # the outside, foot turned in, across
    "chip":    dict(bh=-22, ch=20, fh=85, bk=85,  ck=15, fk=5,  ank=15,  tw=10,  abd=0,   trunk=-8, plant=26),   # under the ball, leaning back, high finish
    "low":     dict(bh=-28, ch=8,  fh=35, bk=100, ck=30, fk=25, ank=-35, tw=0,   abd=0,   trunk=20, plant=32),   # the knee over the ball, a short finish
}
CRUTCH_KICK_TIP = 0.20     # the crutch tips, forward of the pelvis, in a crutch kick / pass (was 0.35)
CRUTCH_KICK_SWING = 0.16   # how far the pelvis swings forward between the crutches into the contact
def strike_pose(t, style, on_crutches=False, amount=1.0):
    S = STRIKE[style]
    back = ramp(t, 0.18, 0.42) * (1 - ramp(t, 0.42, 0.5))
    hit = pulse(t, 0.42, 0.58)
    fol = ramp(t, 0.5, 0.68) * (1 - ramp(t, 0.78, 0.98))
    hipR = (S["bh"] * back + S["ch"] * hit + S["fh"] * fol) * amount
    kneeR = (S["bk"] * back + S["ck"] * hit * (1 - back) + S["fk"] * fol) * amount + 8
    setup = ramp(t, 0.25, 0.42) * (1 - ramp(t, 0.82, 0.98))
    d = {"ankle_dorsi_R": S["ank"] * setup, "thigh_twist_R": S["tw"] * setup, "hip_abd_R": S["abd"] * hit,
         "spine_twist": (-12 * back + 10 * fol) * amount,
         "neck_flex": 24 * ramp(t, 0.2, 0.42) * (1 - ramp(t, 0.6, 0.85))}    # eyes on the ball through the contact, then up to the target
    trunk = S["trunk"] * ramp(t, 0.25, 0.5) * (1 - ramp(t, 0.85, 1.0))
    if on_crutches:      # the body swings through between the planted crutches, the working leg strikes
        # 12-29 (the kick check): the tips were 35 cm ahead and the body frozen ("hold") — the pelvis hung 33 cm behind the tip line.
        # Now the tips are planted closer and the pelvis swings forward toward the tip line into the contact, then back
        # (the tips stay put: _crutch_anchor), with a little more forward lean during the swing
        swing = ramp(t, 0.12, 0.45) * (1 - ramp(t, 0.72, 0.98))
        d.update(crutch(t_tip=(CRUTCH_KICK_TIP, 0.05, 0.0), _support=None, _ground="none", _crutch_anchor=True,
                        root_y=CRUTCH_KICK_SWING * swing * amount, trunk_lean=12 + 5 * swing + trunk * 0.5 - 8 * fol))
        d["hip_flex_R"] = d["trunk_lean"] + hipR
    else:
        sk = S["plant"] * ramp(t, 0.15, 0.45) * (1 - ramp(t, 0.75, 0.95)) + 8
        d.update({"_support": "L", "trunk_lean": trunk, "hip_flex_L": trunk + sk * 0.5, "knee_flex_L": sk, "ankle_dorsi_L": sk * 0.5,
                  "hip_flex_R": trunk + hipR,
                  "shoulder_abd_L": 15 + 45 * setup, "shoulder_flex_L": 20, "elbow_flex_L": 40,
                  "shoulder_flex_R": 15 * back - 20 * fol + 10, "shoulder_abd_R": 20, "elbow_flex_R": 50})
    d["knee_flex_R"] = kneeR
    return d

def stepped_turn(u, total, steps):
    """A turn in planted steps: the body turns while the crutches stay planted, then the crutches step to the new heading."""
    u = max(0.0, min(1.0, u)); k = min(steps - 1, int(u * steps)); f = u * steps - k; a = total / steps
    return a * (k + ramp(f, 0.0, 0.7)), a * (k + ramp(f, 0.7, 1.0)), 0.07 * pulse(f, 0.7, 1.0)

def crutch_turn(t, total, steps):
    if t < 0.5: body, tips, lift = stepped_turn(t * 2, total, steps)
    else:
        b, tp, lift = stepped_turn((t - 0.5) * 2, total, steps); body, tips = total - b, total - tp
    tp = (0.25, 0.08, lift)
    return crutch(t_tip={"L": tp, "R": tp}, root_yaw=body, _crutch_yaw=tips)

def kick_crutch(t, amount=1.0):
    sw = -30 * ramp(t, 0.1, 0.35) * (1 - ramp(t, 0.35, 0.5)) + 75 * amount * pulse(t, 0.38, 0.85)
    return crutch(t_tip=(0.35, 0.05, 0.0), hip_flex_R=sw, knee_flex_R=90 * ramp(t, 0.1, 0.35) * (1 - ramp(t, 0.4, 0.55)) + 8, ankle_dorsi_R=-25,
                  _support=None, _ground="hold", trunk_lean=15 - 15 * pulse(t, 0.35, 0.85))
ex("amputeeKick", "בעיטה בקביים", "sport", FA, ["standing", "crutches"], lambda t: strike_pose(t, "instep", on_crutches=True), kind="strike", period=2.2, crutch=True, contact_t=0.5)
ex("amputeeKick_dribble", "בעיטת דריבל בקביים", "sport", FA, ["standing", "crutches"], lambda t: strike_pose(t, "low", on_crutches=True, amount=0.55), kind="strike", period=1.6, crutch=True, cue_key="amputeeKick", contact_t=0.5)
def crutch_gait(t, fast=1.0):
    # crutches swing forward (0–0.45) while the body stands on the foot, then the body swings through between them
    p = t % 1
    tip_f = 0.45 - 0.55 * ramp(p, 0.45, 1.0) + 0.55 * ramp(p, 0.0, 0.45) - 0.1
    lift = 0.08 * pulse(p, 0.05, 0.42)
    on_foot = p < 0.45
    return crutch(t_tip=(tip_f, 0.02, lift), trunk_lean=18 * fast, hip_flex_R=-15 + 40 * ramp(p, 0.5, 0.95), knee_flex_R=10 + 35 * pulse(p, 0.45, 0.95),
                  hip_flex_L=25, knee_flex_L=35, _support="R", _ground=None if on_foot else "hold", root_up=0.04 * pulse(p, 0.5, 0.95))
ex("amputeeSprint", "ריצה בקביים", "sport", FA, ["standing", "crutches"], lambda t: crutch_gait(t), kind="cyclic", period=0.9, crutch=True)
ex("crutchPass", "מסירה בקביים", "sport", FA, ["standing", "crutches"], lambda t: strike_pose(t, "inside", on_crutches=True), kind="strike", period=1.8, crutch=True, contact_t=0.5)
ex("crutchBalance", "איזון בקביים", "sport", FA, ["standing", "crutches"], lambda t: crutch(t_tip=(0.25, 0.05, 0.0)), kind="hold", period=4.0, crutch=True)
ex("crutchPivot", "פיבוט בקביים", "sport", FA, ["standing", "crutches"], lambda t: crutch_turn(t, 90, 2), period=3.6, crutch=True)
ex("crutchTurn", "פנייה מהירה בקביים", "sport", FA, ["standing", "crutches"], lambda t: crutch_turn(t, 180, 4), period=4.4, crutch=True, cue_key="crutchPivot")
ex("crutchDribble", "דריבלינג בקביים", "sport", FA, ["standing", "crutches"], lambda t: crutch(t_tip=(0.3 - 0.15 * ramp(t % 0.5 * 2, 0.0, 1.0), 0.05, 0.05 * pulse(t % 0.5 * 2, 0.6, 1.0)),
   hip_flex_R=8 + 25 * pulse(t % 0.5 * 2, 0.1, 0.6), knee_flex_R=8 + 20 * pulse(t % 0.5 * 2, 0.1, 0.6), _ground="hold"), kind="cyclic", period=1.4, crutch=True)
ex("crutchAgility", "זריזות בקביים", "sport", FA, ["standing", "crutches"], lambda t: crutch(t_tip={"L": (0.25, 0.15, 0.0), "R": (0.25, 0.15, 0.0)}, root_x=0.18 * wave(t), side_bend=-8 * wave(t), _crutch_anchor=True), kind="cyclic", period=1.8, crutch=True)
ex("crutchShield", "הגנה על כדור בקביים", "sport", FA, ["standing", "crutches"], lambda t: crutch(t_tip={"L": (0.15, 0.3, 0.0), "R": (0.25, 0.1, 0.0)}, root_yaw=35, trunk_lean=18, root_x=0.05 * wave(t)), kind="cyclic", period=2.0, crutch=True)
ex("crutchHeader", "נגיחה בקביים", "sport", FA, ["standing", "crutches"], lambda t: crutch(t_tip=(0.3, 0.05, 0.0), spine_flex=-20 * ramp(t, 0.2, 0.45) * (1 - ramp(t, 0.45, 0.55)) + 18 * pulse(t, 0.5, 0.85), neck_flex=25 * pulse(t, 0.5, 0.85), root_up=0.04 * pulse(t, 0.45, 0.8), _ground="hold"), period=1.8, crutch=True)
ex("crutchChestControl", "שליטה בחזה בקביים", "sport", FA, ["standing", "crutches"], lambda t: crutch(t_tip=(0.3, 0.05, 0.0), spine_flex=-20 * up(t), trunk_lean=10 - 14 * up(t), neck_flex=15 * up(t)), period=2.0, crutch=True)
ex("crutchBlock", "חסימה בקביים", "sport", FA, ["standing", "crutches"], lambda t: crutch(t_tip={"L": (0.15, 0.25 + 0.15 * up(t), 0.0), "R": (0.15, 0.25 + 0.15 * up(t), 0.0)}, trunk_lean=15, root_x=0.04 * wave(t)), period=2.0, crutch=True, cue_key="gkPositioning")

# ---------------- below-knee residual-limb rehab — NEW (missing in the app; the owner's request 12-27) ----------------
STUMP_RH = ["rehab", "footballAmputee"]
ex("stumpQuadSet", "חיזוק ארבע-ראשי לגדם (כיווץ סטטי)", "rehab", STUMP_RH, FLOOR, lambda t: supine(hip_flex_L=0, knee_flex_L=14 * (1 - ramp(t, 0.1, 0.3)) + 14 * ramp(t, 0.8, 1.0), **{"hip_flex_R": 50, "knee_flex_R": 100}),
   kind="reps", period=5.0, new=True, support="L")
ex("stumpKneeExt", "יישור ברך הגדם בישיבה", "rehab", STUMP_RH, [], lambda t: seated(knee_flex_L=90 - 85 * up(t), **arms(flex=15, elbow=60)), period=4.0, prop="chair", seated=True, new=True, support="L")
ex("heelSlide", "החלקות עקב (כיפוף ברך בשכיבה)", "rehab", STUMP_RH, FLOOR, lambda t: supine(hip_flex_L=5 + 60 * up(t), knee_flex_L=5 + 100 * up(t), hip_flex_R=50, knee_flex_R=100), period=4.0, new=True, support="L")
ex("clamshell", "צדפה (Clamshell)", "rehab", STUMP_RH, FLOOR, lambda t: merge({"root_roll": 88, "root_pitch": 0, **both("hip_flex", 45), **both("knee_flex", 90), "thigh_twist_R": 40 * up(t), "hip_abd_R": 25 * up(t),
   "shoulder_flex_L": 165, "shoulder_abd_L": 10, "elbow_flex_L": 40, "shoulder_flex_R": 30, "elbow_flex_R": 60, "_ground": "all"}), period=3.0, new=True, support="R")
ex("ankleMobility", "ניידות קרסול (רגל שלמה)", "rehab", STUMP_RH, [], lambda t: seated(knee_flex_R=30, ankle_dorsi_R=-30 + 50 * up(t), **arms(flex=15, elbow=60)), kind="cyclic", period=2.4, prop="chair", seated=True, new=True, support="R")
ex("stepDown", "ירידה ממדרגה (Step-down)", "rehab", STUMP_RH, STAND, lambda t: merge({"_support": "R", "_floor": {"R": 0.20}, "trunk_lean": 10 * up(t), "hip_flex_R": 10 + 45 * up(t), "knee_flex_R": 55 * up(t), "ankle_dorsi_R": 25 * up(t),
   "hip_flex_L": 15 * up(t) + 5, "knee_flex_L": 5}, arms(flex=20, abd=15, elbow=30)), period=3.4, prop="step", new=True, support="R")
ex("proneHipExt", "פשיטת ירך בשכיבה על הבטן (נגד קיצור הירך)", "rehab", STUMP_RH, FLOOR, lambda t: prone_flat(hip_flex_L=-22 * up(t), **both("shoulder_flex", 150), **both("elbow_flex", 100)), period=3.4, new=True, support="L")
ex("sideLyingAbd", "הרחקת ירך בשכיבה על הצד", "rehab", STUMP_RH, FLOOR, lambda t: merge({"root_roll": 88, "hip_abd_R": 35 * up(t), "knee_flex_L": 30, "shoulder_flex_L": 165, "shoulder_abd_L": 10, "elbow_flex_L": 40, "shoulder_flex_R": 10, "_ground": "all"}), period=3.0, new=True, support="R")

EXERCISES.update(APP_EX)

# Catalog variations (catalog.js): tempo ×1.6 / ×0.85, partial range = halfway to the peak, mirrored side.
VARIANTS = [
    ("squat", "controlled", dict(tempo=1.6)), ("squat", "partial", dict(range=0.5)),
    ("lunge", "mirror", dict(mirror=True)), ("shadowKick", "mirror", dict(mirror=True)),
    ("frontRaise", "partial", dict(range=0.5)), ("jumpSquat", "explosive", dict(tempo=0.85)),
]

# =============================================================================================
# 6. The app's Ghost interpolation (a port of profileGhost.js → ghostAnglesAt)
# =============================================================================================
def _keyframe_angles(kfs, u):
    n = len(kfs)
    if n == 1:
        return dict(kfs[0]["a"])
    i = n - 1
    for k in range(n):
        if kfs[k]["t"] <= u:
            i = k
    ta = kfs[i]["t"] - 1 if kfs[i]["t"] > u else kfs[i]["t"]
    tb = kfs[0]["t"] + 1 if i == n - 1 else kfs[i + 1]["t"]
    h = tb - ta
    s = min(1, max(0, (u - ta) / h)) if h > 0 else 0

    def at(k):
        m = k % n
        return kfs[m]["t"] + math.floor(k / n), kfs[m]["a"]
    (t0r, a0), (t1r, a1), (t2r, a2), (t3r, a3) = at(i - 1), at(i), at(i + 1), at(i + 2)
    t1, t2 = ta, tb
    t0, t3 = t0r - (t1r - ta), t3r - (t2r - tb)
    out = {}
    for key, v1 in a1.items():
        v0 = a0.get(key, v1); v2 = a2.get(key, v1); v3 = a3.get(key, v2)
        d0 = (v1 - v0) / max(1e-6, t1 - t0); d1 = (v2 - v1) / max(1e-6, t2 - t1); d2 = (v3 - v2) / max(1e-6, t3 - t2)
        tan = lambda a, b: 0 if a * b <= 0 else (2 * a * b) / (a + b)
        m1, m2 = tan(d0, d1), tan(d1, d2)
        s2, s3 = s * s, s * s * s
        out[key] = (2 * s3 - 3 * s2 + 1) * v1 + (s3 - 2 * s2 + s) * h * m1 + (-2 * s3 + 3 * s2) * v2 + (s3 - s2) * h * m2
    return out

def ghost_angles_at(g, t, range_scale=1.0):
    if g.get("keyframes"):
        u = ((t % 0.5) + 0.5) % 0.5 * 2 if g.get("alternate") else t % 1
        return _keyframe_angles(g["keyframes"], u)
    rest, peak = g.get("rest", {}), g.get("peak")
    if not peak:
        return dict(rest)
    s = g.get("toPeakShare", 0.5)
    tc = t % 1
    u = (1 - math.cos(math.pi * tc / s)) / 2 if tc < s else (1 + math.cos(math.pi * (tc - s) / (1 - s))) / 2
    u *= range_scale
    return {k: rest.get(k, peak.get(k)) + (peak.get(k, rest.get(k)) - rest.get(k, peak.get(k))) * u
            for k in set(rest) | set(peak)}

# =============================================================================================
# 7. App angles → DOFs (one converter per Ghost base; mirrors profileGhost.js skeletons)
# =============================================================================================
def _arms(d, flex, elbow, sides=("L", "R")):
    for S in sides:
        d[f"shoulder_flex_{S}"] = flex; d[f"elbow_flex_{S}"] = 180 - elbow

def dofs_from_app(ex, g, a, t):
    base, d = g.get("base", "stand"), {}
    if base in ("stand",):
        K, H, E = a.get("knee", 175), a.get("hip", 175), a.get("elbow", 170)
        shank = a.get("shank", 0.45 * (180 - K))
        tau = shank + K - H
        d.update({"trunk_lean": tau}); d.update(both("hip_flex", 180 - H)); d.update(both("knee_flex", 180 - K))
        d.update(both("ankle_dorsi", shank))
        if g.get("view") == "front":                       # front view: shoulder = abduction
            d.update(both("shoulder_abd", a.get("shoulder", 10)))
            d.update(both("elbow_lat" if ex.get("elbow_plane") == "lat" else "elbow_flex", 180 - E))
        else:
            _arms(d, tau if g.get("armsHang") else a.get("shoulder", 10), E)
        if a.get("rise"):
            d["root_z"] = a["rise"]                       # body units, converted later
        return d
    if base == "lunge":
        K, H, E = a.get("knee", 165), a.get("hip", 170), a.get("elbow", 170)
        shank = a.get("shank", 5); tau = shank + K - H
        F = ex.get("_front", LUNGE_FRONT)
        d.update({"trunk_lean": tau, f"hip_flex_{F}": 180 - H, f"knee_flex_{F}": 180 - K, f"ankle_dorsi_{F}": shank})
        _arms(d, a.get("shoulder", 10), E)
        d["_ik_back"] = {"front": F, "tau": tau}         # the back leg is solved on the rig (planted foot)
        return d
    if base == "stride":
        A = ex.get("_A", "R")
        B = "L" if A == "R" else "R"
        if g.get("alternate") and (t % 1) >= 0.5:
            A, B = B, A
        KA = a.get("A.knee", 170); shank = a.get("A.shank", 0.45 * (180 - KA)); tau = a.get("trunk", 4)
        thighA = shank - (180 - KA)
        d.update({"trunk_lean": tau, f"hip_flex_{A}": tau - thighA, f"knee_flex_{A}": 180 - KA, f"ankle_dorsi_{A}": shank,
                  f"hip_flex_{B}": tau + a.get("B.thigh", 0), f"knee_flex_{B}": 180 - a.get("B.knee", 170),
                  f"ankle_dorsi_{B}": -30 if g.get("foot") == "laces" else 0})
        E = a.get("elbow", 170)
        d[f"shoulder_flex_{A}"] = a.get("armA", 10) - tau; d[f"shoulder_flex_{B}"] = a.get("armB", 10) - tau
        d.update(both("elbow_flex", 180 - E))
        if a.get("rise"):
            d["root_z"] = a["rise"]
        d["_support"] = A
        return d
    if base == "prone":
        d["_prone"] = {"support": g.get("support", "hands"), "elbow": a.get("elbow", 172)}
        return d
    if base == "supine":
        H = a.get("hip", 130)
        d.update(both("hip_flex", 180 - H)); d.update(both("knee_flex", 90 + (172 - H) * 0.6))
        d["_supine"] = True
        return d
    raise ValueError("unknown ghost base " + base)

# =============================================================================================
# 8. Rig helpers: get, report bones, calibrate, reset
# =============================================================================================
REPORT = {"missing": set(), "clamped": {}, "warnings": []}

def get_rig():
    rig = bpy.data.objects.get(RIG_NAME)
    if rig is None or rig.type != "ARMATURE":
        raise RuntimeError(f"Armature '{RIG_NAME}' not found — set RIG_NAME at the top")
    return rig

def print_bones(rig):
    """Print every bone (name, parent, length) — copy names into BONES if the rig changes."""
    print(f"\n=== {rig.name}: {len(rig.data.bones)} bones ===")
    for b in rig.data.bones:
        print(f"  {b.name:<22} parent={b.parent.name if b.parent else '-':<14} len={b.length:.3f}")
    used = set(BONES.values())
    extra = [b.name for b in rig.data.bones if b.name not in used]
    print("  not mapped in BONES:", ", ".join(extra) or "none")

def pbone(rig, role):
    name = BONES.get(role)
    pb = rig.pose.bones.get(name) if name else None
    if pb is None:
        if role not in REPORT["missing"]:
            print(f"  ⚠ Missing bone: role '{role}' → '{name}' — its channels are skipped")
        REPORT["missing"].add(role)
    return pb

FRAME = {}   # the body's anatomical axes in armature space: left / back / up
NEUTRAL = {}  # role → the local pre-rotation that brings an A / T rest pose to the hanging neutral
NEUTRAL_W = {}  # role → that rotation in armature space (the children's anatomical axes are expressed in the NEUTRAL frame)

def _carried_by(rig, name):
    """The armature-space neutral rotation of the nearest corrected ancestor (an A-pose upper arm carries the forearm)."""
    inv = {v: k for k, v in BONES.items()}
    b = rig.data.bones[name].parent
    while b is not None:
        role = inv.get(b.name)
        if role in NEUTRAL_W: return NEUTRAL_W[role]
        b = b.parent
    return None

def calibrate(rig):
    global CRUTCH_LEN, SEAT_H
    """Measure the body's axes from the rest pose (no assumptions about the export axes)."""
    B = rig.data.bones
    BONES.clear(); BONES.update(BONES_RAW)
    def head(role): return B[BONES[role]].head_local.copy() if BONES.get(role) in B else None
    upv = Vector((0, 0, 1))
    if head("pelvis") and head("head"):
        upv = (head("head") - head("pelvis")).normalized()
        j = max(range(3), key=lambda k: abs(upv[k]))          # a slightly leaning rest pose → the rig's vertical
        if abs(upv[j]) > 0.97:
            sg = 1.0 if upv[j] > 0 else -1.0; upv = Vector((0.0, 0.0, 0.0)); upv[j] = sg
    # forward = where the FACE looks (from the middle of the head bone to the nose, horizontal)
    fwd, src = None, ""
    nose = bpy.data.objects.get(FACE_OBJECT) if FACE_OBJECT else None
    if nose is not None and BONES.get("head") in B:
        c = sum((nose.matrix_world @ Vector(v) for v in nose.bound_box), Vector()) / 8
        hb = B[BONES["head"]]; d = c - (hb.head_local + hb.tail_local) / 2
        d -= upv * d.dot(upv)
        if d.length > 1e-4: fwd, src = d.normalized(), "the face (" + FACE_OBJECT + ")"
    if fwd is None and BONES.get("foot_L") in B:
        fb = B[BONES["foot_L"]]; d = fb.tail_local - fb.head_local; d -= upv * d.dot(upv); fwd, src = d.normalized(), "the toes (foot bone)"
    i = max(range(3), key=lambda k: abs(fwd[k]))           # a face a few degrees off-centre → snap to the rig's axis
    if abs(fwd[i]) > 0.97:
        sgn = 1.0 if fwd[i] > 0 else -1.0
        fwd = Vector((0.0, 0.0, 0.0)); fwd[i] = sgn
    back = -fwd
    left = back.cross(upv).normalized()                   # right-handed (left, back, up)
    # the anatomical LEFT side = the bones whose heads are on the left of the face → map the roles
    hl, hr = head("thigh_L"), head("thigh_R")
    swap = bool(hl and hr and (hl - hr).dot(left) < 0)
    if swap:
        for role in list(BONES):
            if role.endswith("_L"):
                o = role[:-2] + "_R"; BONES[role], BONES[o] = BONES_RAW[o], BONES_RAW[role]
        print("  ⚠ the bones named *_L are on the coach's RIGHT (the body faces the other way) — the coach's left = the *_R bones")
    if BONES.get("foot_L") in B:
        fb = B[BONES["foot_L"]]
        if (fb.tail_local - fb.head_local).dot(fwd) < 0:
            print("  note: the foot bones point to the heel — harmless, every motion is computed on the body's axes")
    FRAME.update(pitch=left, roll=back, yaw=upv, forward=fwd, swap=swap, facing=src)
    # every DOF assumes the arms HANG at rest; an A / T rest pose (MPFB: ~45°) → a neutral pre-rotation per upper arm
    NEUTRAL.clear(); NEUTRAL_W.clear()
    for S in ("L", "R"):
        b = B.get(BONES.get(f"upperarm_{S}", ""))
        if not b: continue
        d = (b.tail_local - b.head_local).normalized()
        side = left if S == "L" else -left
        t = (-upv * math.cos(math.radians(5)) + side * math.sin(math.radians(5))).normalized()
        ang = math.degrees(d.angle(t))
        if ang > 10:
            qa = d.rotation_difference(t); Rq = b.matrix_local.to_3x3().to_quaternion()
            NEUTRAL[f"upperarm_{S}"] = Rq.inverted() @ qa @ Rq
            NEUTRAL_W[f"upperarm_{S}"] = qa            # the same, in armature space — the bones below it are carried by it
            print(f"  neutral: {b.name} rests {ang:.0f}° away from hanging → pre-rotated")
    floor = min((B[BONES[r]].tail_local.z, B[BONES[r]].head_local.z) for r in ("foot_L", "foot_R") if BONES.get(r) in B)
    FRAME["floor"] = min(floor)
    # 12-30: the floor and the contact pads measured on the MESH (every rig has its own sole below its foot joints): the floor = the
    # lowest point of the body / shoes at rest, the ankle's pad = its height above the sole (the toe point _toe() sits on the sole);
    # the seat: the hip joints above the seat by the thigh's own thickness, the footrest under the soles (the shin + the ankle)
    meshes = [o for o in rig.children if o.type == "MESH" and not o.name.startswith("Coach_")]
    if meshes:
        keep_pp = rig.data.pose_position; rig.data.pose_position = "REST"   # the rest shape itself (a file can carry a leftover pose)
        bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); low = None; thigh_r = []
        thb = B.get(BONES.get("thigh_L", ""))
        for o in meshes:
            ev = o.evaluated_get(dg); me = ev.to_mesh()
            z = min(((o.matrix_world @ v.co).z for v in me.vertices), default=None)
            if z is not None: low = z if low is None else min(low, z)
            if thb and len(me.vertices) == len(o.data.vertices):
                nm = {vg.index: vg.name for vg in o.vertex_groups}; h_, t_ = thb.head_local, thb.tail_local; d_ = t_ - h_
                for v in o.data.vertices:
                    gs = [g_ for g_ in v.groups if nm.get(g_.group, "") in B]
                    if gs and nm[max(gs, key=lambda g_: g_.weight).group] == thb.name:
                        q = o.matrix_world @ me.vertices[v.index].co; k = (q - h_).dot(d_) / d_.length_squared
                        if 0.15 < k < 0.45: thigh_r.append(((q - h_) - d_ * k).length)
            ev.to_mesh_clear()
        rig.data.pose_position = keep_pp; bpy.context.view_layer.update()
        FOOT_VERTS.clear()
        for S in ("L", "R"):
            fb = B.get(BONES.get(f"foot_{S}", ""))
            if not fb: continue
            kin = {fb.name} | {c.name for c in fb.children_recursive}
            for o in meshes:
                nm = {vg.index: vg.name for vg in o.vertex_groups}
                ids = []
                for v in o.data.vertices:
                    gs = [g_ for g_ in v.groups if nm.get(g_.group, "") in B]
                    if gs and nm[max(gs, key=lambda g_: g_.weight).group] in kin: ids.append(v.index)
                if ids: FOOT_VERTS.setdefault(S, []).append((o.name, ids))
            # only the outer layer touches the floor: the mesh(es) whose foot vertices are lowest at rest (the shoe, not the skin inside it)
            if FOOT_VERTS.get(S):
                mins = {name: min((bpy.data.objects[name].matrix_world @ bpy.data.objects[name].data.vertices[i].co).z for i in ids) for name, ids in FOOT_VERTS[S]}
                m0 = min(mins.values()); FOOT_VERTS[S] = [(n, i) for n, i in FOOT_VERTS[S] if mins[n] <= m0 + 0.005]
        print("  the soles: " + ", ".join(f"{S_} {[n for n, _ in v]}" for S_, v in FOOT_VERTS.items()))
        if low is not None and abs(low - FRAME["floor"]) < 0.15:
            ank = min(B[BONES[r]].head_local.z for r in ("foot_L", "foot_R") if BONES.get(r) in B)
            FRAME["floor"] = low; PAD["sole"] = round(ank - low, 4); PAD["toe"] = 0.0
            print(f"  floor: the mesh's lowest point {low * 100:.1f} cm; the ankle {PAD['sole'] * 100:.1f} cm above the sole (the ground pads)")
        sh = B.get(BONES.get("shin_L", ""))
        if thigh_r and sh:
            thigh_r.sort(); tr = thigh_r[len(thigh_r) // 2]
            SEAT_H = round(SEAT_TOP + tr, 3)
            FRAME["footrest_top"] = round(SEAT_H - sh.length - PAD["sole"], 3)
            print(f"  seat: the hips {SEAT_H * 100:.1f} cm (the seat {SEAT_TOP * 100:.1f} + the thigh {tr * 100:.1f}); the footrest's top {FRAME['footrest_top'] * 100:.1f} cm (the shin {sh.length * 100:.1f} + the ankle)")
    FRAME["unit"] = (B[BONES["thigh_L"]].length / 0.9) if BONES.get("thigh_L") in B else 0.456   # app body unit
    ua, fa = B.get(BONES.get("upperarm_L", "")), B.get(BONES.get("forearm_L", ""))
    if ua and fa:
        CRUTCH_LEN = round(ua.head_local.dot(upv) - ua.length - fa.length - FRAME["floor"] + 0.11, 3)   # + the reach: tips planted forward / out, the elbow a little bent
        th_l, th_r = B.get(BONES.get("thigh_L", "")), B.get(BONES.get("thigh_R", ""))
        if CRUTCH_ELBOW and th_l and th_r:   # 12-29: the length that leaves the elbow CRUTCH_ELBOW° bent with the tips at the stance spot
            hipc = (th_l.head_local + th_r.head_local) / 2
            T = hipc + fwd * 0.22 + left * CRUTCH_SPREAD; T = T - upv * (T.dot(upv) - FRAME["floor"])
            sh = hipc + Quaternion(left, math.radians(CRUTCH_STANCE_LEAN)) @ (ua.head_local - hipc)   # the shoulder, the trunk leaning forward
            D_ = (T - sh).length; L1 = ua.length; c = math.cos(math.radians(CRUTCH_ELBOW))
            L2 = -L1 * c + math.sqrt(max(0.0, L1 * L1 * c * c - L1 * L1 + D_ * D_))
            CRUTCH_LEN = round(L2 - fa.length, 3)
            # this rig's forearm rests BENT (MPFB: ~43°) — "elbow_flex 0" is not straight: let the elbow open to a geometric 15°
            # (only a pose that asks for less than the rest bend uses it — the crutch / rim IK)
            rest_bend = math.degrees((ua.tail_local - ua.head_local).angle(fa.tail_local - fa.head_local))
            if rest_bend > 15:
                SAFE["elbow_flex"] = (-(rest_bend - 15), SAFE["elbow_flex"][1])
                print(f"  elbow: this rig's forearm rests {rest_bend:.0f}° bent → the elbow may open to 15° (elbow_flex ≥ {-(rest_bend - 15):.0f})")
        print(f"  crutch length for this body: {CRUTCH_LEN} m (the wrist to the tip; the elbow ~{CRUTCH_ELBOW}° bent in the stance)")
    if PRINT_BONES:
        print("\n=== axis map (anatomical axis → each bone's local axis) ===")
        print(f"  facing from {src}: forward={tuple(round(v, 3) for v in fwd)}  left={tuple(round(v, 3) for v in left)}  up={tuple(round(v, 3) for v in upv)}")
        print("  sides: coach's left leg = " + BONES["thigh_L"] + ", right leg = " + BONES["thigh_R"])
        for role, name in BONES.items():
            if name not in B:
                continue
            R = B[name].matrix_local.to_3x3()
            row = []
            for plane in ("pitch", "roll", "yaw"):
                v = R.transposed() @ FRAME[plane]
                i = max(range(3), key=lambda k: abs(v[k]))
                row.append(f"{plane}={'+' if v[i] > 0 else '-'}{'XYZ'[i]}({abs(v[i]):.2f})")
            print(f"  {name:<14} " + "  ".join(row))

def fix_face_parenting(rig, head_mesh="Coach_Head_Mesh"):
    """The face parts (eyes, brows, hair, nose, lips, ears) are parented to the head OBJECT, but the head
    mesh moves by DEFORM (armature modifier) — the object itself never moves, so the face stays behind
    when the coach bends. Re-parent them to the Head bone, keeping where they are."""
    hm = bpy.data.objects.get(head_mesh)
    pb = pbone(rig, "head")
    if hm is None or pb is None:
        print("  face fix: nothing to do"); return 0
    reset_pose(rig); bpy.context.view_layer.update()
    n = 0
    for o in list(hm.children):
        mw = o.matrix_world.copy()
        o.parent = rig; o.parent_type = "BONE"; o.parent_bone = pb.name
        bpy.context.view_layer.update()
        o.matrix_world = mw
        n += 1
    print(f"  face fix: {n} parts now follow the bone '{pb.name}'")
    return n

def reset_pose(rig):
    """Safe reset: every pose bone back to rest, Euler XYZ (the mode that keyed reliably)."""
    for pb in rig.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)

# =============================================================================================
# 9. Apply a DOF pose to the rig (anatomical → local quaternion → Euler XYZ)
# =============================================================================================
def apply_dofs(rig, d, prev_eulers, ex_key):
    rot = {}   # role → list of (plane, degrees)
    for dof, val in d.items():
        if dof.startswith("_") or dof in ("root_x", "root_z", "root_y", "root_up"):
            continue
        spec = DOFS.get(dof)
        if spec is None:
            REPORT["warnings"].append(f"{ex_key}: unknown DOF '{dof}'"); continue
        lo, hi = safe_range(dof)
        if val < lo or val > hi:
            c = REPORT["clamped"].setdefault(ex_key, {}).setdefault(dof, [val, val, lo, hi])
            c[0], c[1] = min(c[0], val), max(c[1], val)
            val = max(lo, min(hi, val))
        role, plane, sign = spec
        rot.setdefault(role, []).append((plane, sign * val))
    for role in BONES:
        pb = pbone(rig, role)
        if pb is None:
            continue
        R = rig.data.bones[pb.name].matrix_local.to_3x3().transposed()
        carry = _carried_by(rig, pb.name)          # under a corrected bone: the axes as in the neutral pose
        q = Quaternion()
        for plane in ("twist", "neutral", "pitch", "roll", "yaw"):   # own-axis twist, the rest → neutral, then flex, abduction, turn
            if plane == "neutral":
                if role in NEUTRAL: q = NEUTRAL[role] @ q
                continue
            for p, deg in rot.get(role, []):
                if p == plane:
                    axis = Vector((0, 1, 0)) if plane == "twist" else R @ ((carry.inverted() @ FRAME[plane]) if carry else FRAME[plane])
                    q = Quaternion(axis, math.radians(deg)) @ q
        e = q.to_euler("XYZ", prev_eulers[role]) if role in prev_eulers else q.to_euler("XYZ")
        pb.rotation_euler = e
        prev_eulers[role] = e.copy()
    root = pbone(rig, "root")
    if root is not None:
        off = Vector((0, 0, 0))
        off += FRAME["pitch"] * d.get("root_x", 0)
        off += FRAME["yaw"] * d.get("root_z", 0) * FRAME["unit"]
        off += FRAME["forward"] * d.get("root_y", 0)
        root.location = rig.data.bones[root.name].matrix_local.to_3x3().transposed() @ off

TOE_LOCAL = {}
def _toe(rig, pb):
    if pb.name not in TOE_LOCAL:
        b = rig.data.bones[pb.name]
        toe = b.head_local + FRAME["forward"] * 0.13
        toe = toe - FRAME["yaw"] * (toe.dot(FRAME["yaw"]) - FRAME["floor"])
        TOE_LOCAL[pb.name] = b.matrix_local.inverted() @ toe
    return pb.matrix @ TOE_LOCAL[pb.name]

def _p(rig, role, end="tail"):
    pb = pbone(rig, role)
    if pb is None: return None
    if end == "toe": return _toe(rig, pb)
    return getattr(pb, end).copy()

def no_sink(rig, keep_floor=True):
    """The final safety pass: no body point under the floor (the whole body lifts to it)."""
    bpy.context.view_layer.update()
    zs = []
    feet_kin = set()
    if FOOT_VERTS:   # the real soles decide for the feet: the foot / toe bones' points sit at the sole and dip under it as the foot rolls
        for s_ in ("L", "R"):
            fb = rig.data.bones.get(BONES.get(f"foot_{s_}", ""))
            if fb: feet_kin |= {fb.name} | {c.name for c in fb.children_recursive}
    for pb in rig.pose.bones:
        if pb.name == BONES.get("root") or pb.name.startswith("Socket_") or pb.name in feet_kin: continue
        if not pb.bone.use_deform and pb.bone.children: continue
        if not pb.bone.use_deform and not pb.bone.children: continue   # a rig's end markers (Mixamo *_End) move no skin: they never lift the body
        zs += [pb.head.z, pb.tail.z]
    mesh_low = _feet_low(rig, ("L", "R")) if FOOT_VERTS else None
    if mesh_low is not None: zs.append(mesh_low)          # 12-30: the real soles (a rig's own) instead of the synthetic toe point
    else:
        for s in ("L", "R"):
            pb = pbone(rig, f"foot_{s}")
            if pb: zs.append(_toe(rig, pb).z)
    if not zs: return
    dz = FRAME["floor"] - 0.005 - min(zs)
    if dz > 0:
        root = pbone(rig, "root"); R = rig.data.bones[root.name].matrix_local.to_3x3().transposed()
        root.location = Vector(root.location) + R @ (FRAME["yaw"] * dz)

FOOT_VERTS = {}   # side → [(mesh name, vertex indices)] — the feet's own skin / shoes (calibrate)
def _feet_low(rig, sides):
    """The lowest point of these feet's real mesh (the soles / the shoes), or None."""
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); low = None
    for S in sides:
        for name, ids in FOOT_VERTS.get(S, []):
            o = bpy.data.objects.get(name)
            if not o or o.hide_viewport: continue
            ev = o.evaluated_get(dg); me = ev.to_mesh()
            if len(me.vertices) == len(o.data.vertices):
                mw = o.matrix_world; z = min((mw @ me.vertices[i].co).z for i in ids); low = z if low is None else min(low, z)
            ev.to_mesh_clear()
    return low

def _ground_mesh(rig, sides, lift=0.0):
    """The last word on the floor: the lowest point of these feet's real mesh (the sole, not a bone) onto the floor (+ lift)."""
    if not FOOT_VERTS or not sides: return
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); low = None
    for S in sides:
        for name, ids in FOOT_VERTS.get(S, []):
            o = bpy.data.objects.get(name)
            if not o or o.hide_viewport: continue
            ev = o.evaluated_get(dg); me = ev.to_mesh()
            if len(me.vertices) == len(o.data.vertices):
                mw = o.matrix_world
                z = min((mw @ me.vertices[i].co).z for i in ids); low = z if low is None else min(low, z)
            ev.to_mesh_clear()
    if low is None: return
    root = pbone(rig, "root"); R = rig.data.bones[root.name].matrix_local.to_3x3().transposed()
    root.location = Vector(root.location) + R @ (FRAME["yaw"] * (FRAME["floor"] - low + lift))

def _ground(rig, points, lift=0.0):
    """Move the root up/down so the lowest contact point sits on the floor (+ flight `lift`)."""
    bpy.context.view_layer.update()
    zs = [p.z - pad for p, pad in ((_p(rig, r, e), pad) for r, e, pad in points) if p is not None]
    if not zs:
        return
    root = pbone(rig, "root")
    if root is None:
        return
    dz = FRAME["floor"] - min(zs) + lift
    R = rig.data.bones[root.name].matrix_local.to_3x3().transposed()
    root.location = Vector(root.location) + R @ (FRAME["yaw"] * dz)

def _bisect(rig, d, prev, ex_key, set_pitch, f, lo, hi):
    for _ in range(28):
        mid = (lo + hi) / 2
        set_pitch(d, mid); apply_dofs(rig, d, prev, ex_key); bpy.context.view_layer.update()
        if f() > 0:          # still too high at mid → keep going toward hi
            lo = mid
        else:
            hi = mid
    set_pitch(d, (lo + hi) / 2); apply_dofs(rig, d, prev, ex_key)

def solve_pose(rig, ex_key, ex, d, prev):
    """Apply the DOFs, then the contact solvers: planted back foot (lunge), body pitch (floor work),
    ground contact (every frame) — the feet never sink or float."""
    lift = d.pop("root_z", 0) * FRAME["unit"] + d.get("root_up", 0)
    if solve_extra(rig, ex_key, d, prev, lift):
        return
    if "_prone" in d:
        pr = d.pop("_prone"); E = pr["elbow"]
        Lu = rig.data.bones[BONES["upperarm_L"]].length; Lf = rig.data.bones[BONES["forearm_L"]].length
        dsw = math.sqrt(Lu * Lu + Lf * Lf - 2 * Lu * Lf * math.cos(math.radians(E)))
        beta = math.degrees(math.acos(max(-1, min(1, (Lu * Lu + dsw * dsw - Lf * Lf) / (2 * Lu * dsw)))))
        forearm = pr["support"] == "forearm"
        def set_pitch(dd, p):
            dd["root_pitch"] = p
            dd.update(both("shoulder_flex", p if forearm else p - beta))
            dd.update(both("elbow_flex", 90 if forearm else 180 - E))
            dd.update(both("ankle_dorsi", 0))
        hand = ("forearm_L", "head" if forearm else "tail")
        f = lambda: (_p(rig, *hand).z - (PAD["elbow"] if forearm else PAD["hand"])) - (_p(rig, "foot_L", "toe").z - PAD["toe"])
        _bisect(rig, d, prev, ex_key, set_pitch, f, 40, 100)
        _ground(rig, [(hand[0], hand[1], PAD["elbow"] if forearm else PAD["hand"]), ("foot_L", "toe", PAD["toe"])])
        no_sink(rig); return
    if d.pop("_supine", False):
        def set_pitch(dd, p):
            dd["root_pitch"] = p
        f = lambda: (_p(rig, "upperarm_L", "head").z - PAD["back"]) - _p(rig, "foot_L", "head").z
        _bisect(rig, d, prev, ex_key, set_pitch, f, -40, -120)
        _ground(rig, [("upperarm_L", "head", PAD["back"]), ("foot_L", "head", PAD["sole"]), ("foot_L", "tail", PAD["toe"])])
        no_sink(rig); return
    ik = d.pop("_ik_back", None)
    support = d.pop("_support", None)
    apply_dofs(rig, d, prev, ex_key)
    if ik:                                            # lunge: plant the back foot behind, on the toes
        F = ik["front"]; Bk = "R" if F == "L" else "L"
        bpy.context.view_layer.update()
        hip = _p(rig, f"thigh_{Bk}", "head"); ankleF = _p(rig, f"foot_{F}", "head")
        L1 = rig.data.bones[BONES[f"thigh_{Bk}"]].length; L2 = rig.data.bones[BONES[f"shin_{Bk}"]].length
        back = FRAME["roll"]; upv = FRAME["yaw"]
        target = ankleF + back * (1.2 * FRAME["unit"]) + upv * (0.08 * FRAME["unit"])
        v = target - hip
        dy, dz = v.dot(back), v.dot(upv)
        dist = min(L1 + L2 - 1e-4, math.hypot(dy, dz))
        phi = math.degrees(math.atan2(dy, -dz))                     # + = behind the hip
        K = math.degrees(math.acos(max(-1, min(1, (L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2)))))
        alpha = math.degrees(math.acos(max(-1, min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)))))
        thigh_abs = -(phi - alpha)                                  # forward-positive absolute thigh angle
        d[f"hip_flex_{Bk}"] = ik["tau"] + thigh_abs
        d[f"knee_flex_{Bk}"] = 180 - K
        shin_abs = -thigh_abs + (180 - K)
        d[f"ankle_dorsi_{Bk}"] = shin_abs - 45                       # on the toes
        apply_dofs(rig, d, prev, ex_key)
        feet = [(f"foot_{F}", "head", PAD["sole"]), (f"foot_{F}", "toe", PAD["toe"])]
    elif support:
        feet = [(f"foot_{support}", "head", PAD["sole"]), (f"foot_{support}", "toe", PAD["toe"])]
    else:
        feet = [(f"foot_{s}", e, PAD["sole"] if e == "head" else PAD["toe"]) for s in ("L", "R") for e in ("head", "toe")]
    _ground(rig, feet, lift)
    _ground_mesh(rig, sorted({f[0].split('_')[1] for f in feet}), lift)   # 12-30: the sole itself on the floor (rig-specific soles)
    if lift <= 0:
        no_sink(rig)


# ---------------------------------------------------------------------------------------------
# 9b. Extra solvers (12-27 round 3): seated, crutches as a rigid part of the forearm (arm IK so the
#     tips land where the motion says), quadruped / side-lying levelling, per-foot floor heights.
# ---------------------------------------------------------------------------------------------
DEBUG_IK = False
SEAT_H = 0.50            # hip-joint height when seated (wheelchair / chair) — calibrate() measures it per body (the seat + the thigh)
SEAT_TOP = 0.495         # the chair's seat surface (the preview / check chair: a 5 cm seat centred at 0.47)
CRUTCH_LEN = 0.78        # hand (wrist) → crutch tip, along the forearm line (forearm crutches)
CRUTCH_SPREAD = 0.30     # crutch tips: sideways from the hip centre (+ the motion's "out")
CRUTCH_STANCE_LEAN = 12  # the trunk's forward lean in the crutch stance / kick (the shoulder comes forward + down)
CRUTCH_ELBOW = 20        # the elbow bend (degrees) the crutch length is chosen for (a real grip: the arm holds, it does not hang straight)
AMP_SIDE = "L"           # crutch drills are authored for this stump side (the owner: left); mirrors = the other

def _hip_mid(rig):
    a, b = _p(rig, "thigh_L", "head"), _p(rig, "thigh_R", "head")
    return (a + b) / 2

def _root_loc(rig):
    r = pbone(rig, "root")
    return Vector(r.location) if r else Vector()

def _set_root_loc(rig, v):
    r = pbone(rig, "root")
    if r: r.location = v

def seat_root(rig):
    """Lower / raise the root so the hip joints sit at SEAT_H (feet free)."""
    bpy.context.view_layer.update()
    dz = SEAT_H - _hip_mid(rig).dot(FRAME["yaw"])
    root = pbone(rig, "root")
    R = rig.data.bones[root.name].matrix_local.to_3x3().transposed()
    root.location = Vector(root.location) + R @ (FRAME["yaw"] * dz)

def crutch_ik(rig, d, prev, ex_key, tips, frame_opt=None):
    frame_opt = frame_opt or {}
    """tips: {side: (forward m, out m, lift m)} → shoulder flex / abd + elbow so the crutch tip lands there."""
    bpy.context.view_layer.update()
    keep = _root_loc(rig)
    upv = FRAME["yaw"]
    yaw = frame_opt.get("yaw", d.get("root_yaw", 0))          # the tips turn with the body (or a planted, stepped turn)
    Qy = Quaternion(upv, math.radians(yaw))
    fwd, left = Qy @ FRAME["forward"], Qy @ FRAME["pitch"]
    hip = _hip_mid(rig)
    if frame_opt.get("anchor"):                                # planted: under the body's REST position (the body hops, the tips stay)
        hip = hip - FRAME["pitch"] * d.get("root_x", 0) - FRAME["forward"] * d.get("root_y", 0)
    tau = d.get("trunk_lean", 0) + d.get("spine_flex", 0)
    for side, (f, out, lift) in tips.items():
        sv = left if side == "L" else -left
        S = _p(rig, f"upperarm_{side}", "head")
        if frame_opt.get("abs"):    # (forward, sideways from the centre, height above the floor) — e.g. a point on a push rim
            base = hip - upv * (hip.dot(upv) - FRAME["floor"])
            T = base + fwd * f + sv * out + upv * lift
        else:
            T = hip + fwd * f + sv * (CRUTCH_SPREAD + out)
            T = T - upv * (T.dot(upv) - (FRAME["floor"] + lift))
        v = T - S
        vl, vf, vz = v.dot(sv), v.dot(fwd), v.dot(upv)
        abd = math.degrees(math.atan2(vl, -vz)) if vz < 0 else 30
        down = math.hypot(vz, vl)
        L1 = rig.data.bones[BONES[f"upperarm_{side}"]].length
        L2 = rig.data.bones[BONES[f"forearm_{side}"]].length + frame_opt.get("len", CRUTCH_LEN)
        dist = min(L1 + L2 - 1e-4, math.hypot(vf, down))
        phi = math.degrees(math.atan2(vf, down))
        K = math.degrees(math.acos(max(-1, min(1, (L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2)))))
        al = math.degrees(math.acos(max(-1, min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)))))
        d[f"shoulder_flex_{side}"] = (phi - al) + tau
        d[f"shoulder_abd_{side}"] = max(-10, min(45, abd))
        d[f"elbow_flex_{side}"] = 180 - K
        d[f"_target_{side}"] = T
        last = prev.get(f"_arm_{side}")
        if last:                                               # continuity: start where the last sample ended
            d[f"shoulder_flex_{side}"], d[f"shoulder_abd_{side}"], d[f"elbow_flex_{side}"] = last
    apply_dofs(rig, d, prev, ex_key)
    _set_root_loc(rig, keep)
    # refine on the REAL tip (the forearm line from the wrist): Gauss–Newton on (flex, abduction, elbow), 4 steps
    def tip(side):
        bpy.context.view_layer.update()
        f = pbone(rig, f"forearm_{side}"); return f.tail + (f.tail - f.head).normalized() * frame_opt.get("len", CRUTCH_LEN)
    for side in tips:
        T = d.pop(f"_target_{side}"); keys = [f"shoulder_flex_{side}", f"shoulder_abd_{side}", f"elbow_flex_{side}"]
        for it in range(10):
            p0 = tip(side); err = T - p0
            if DEBUG_IK: print('   ik', side, it, round(err.length, 3), [round(d[k], 1) for k in keys])
            if err.length < 0.01: break
            J = []
            for k in keys:
                d[k] += 2.0; apply_dofs(rig, d, prev, ex_key); _set_root_loc(rig, keep)
                J.append((tip(side) - p0) / 2.0); d[k] -= 2.0
            apply_dofs(rig, d, prev, ex_key); _set_root_loc(rig, keep)
            # least squares: (JᵀJ + λI) Δ = Jᵀ err
            import mathutils
            A = mathutils.Matrix([[J[i].dot(J[j]) + (1e-5 if i == j else 0) for j in range(3)] for i in range(3)])
            g = mathutils.Vector([J[i].dot(err) for i in range(3)])
            try: delta = A.inverted() @ g
            except ValueError: break
            for i, k in enumerate(keys):
                lo, hi = safe_range(k); d[k] = max(lo, min(hi, d[k] + max(-25, min(25, delta[i]))))
            apply_dofs(rig, d, prev, ex_key); _set_root_loc(rig, keep)
    # no flips between samples: each arm angle moves at most 22° from the last sample, then it is remembered
    for side in tips:
        keys = (f"shoulder_flex_{side}", f"shoulder_abd_{side}", f"elbow_flex_{side}")
        last = prev.get(f"_arm_{side}")
        if last:
            for k, l in zip(keys, last): d[k] = max(l - 22, min(l + 22, d[k]))
        prev[f"_arm_{side}"] = tuple(d[k] for k in keys)
    apply_dofs(rig, d, prev, ex_key); _set_root_loc(rig, keep)

def _level(rig, d, prev, ex_key, a, b, lo, hi, plane="root_pitch"):
    """Turn the whole body (root pitch or roll) until points a and b are at the same height (quadruped, side plank)."""
    def setp(dd, p): dd[plane] = p
    f = lambda: _p(rig, *a).dot(FRAME["yaw"]) - _p(rig, *b).dot(FRAME["yaw"])
    _bisect(rig, d, prev, ex_key, setp, f, lo, hi)

def solve_extra(rig, ex_key, d, prev, lift):
    """The round-3 bases. Returns True when it handled the pose (else the classic solver runs)."""
    if not any(k in d for k in ("_seated", "_ground", "_level", "_crutch", "_floor")):
        return False
    seated = d.pop("_seated", False); ground = d.pop("_ground", None); lvl = d.pop("_level", None)
    cr = d.pop("_crutch", None); floors = d.pop("_floor", {}); support = d.pop("_support", None)
    cr_opt = {k: v for k, v in (("yaw", d.pop("_crutch_yaw", None)), ("anchor", d.pop("_crutch_anchor", None)), ("abs", d.pop("_reach_abs", None)), ("len", d.pop("_reach_len", None))) if v is not None}
    d.pop("_ik_back", None)
    if seated:
        for S in ("L", "R"):
            d.setdefault(f"hip_flex_{S}", 90 + d.get("trunk_lean", 0)); d.setdefault(f"knee_flex_{S}", 90)
    if lvl:
        _level(rig, d, prev, ex_key, *lvl)
    else:
        apply_dofs(rig, d, prev, ex_key)
    if seated:
        seat_root(rig)
        if lift:
            _set_root_loc(rig, _root_loc(rig) + rig.data.bones[pbone(rig, "root").name].matrix_local.to_3x3().transposed() @ (FRAME["yaw"] * lift))
    elif ground == "none":
        pass
    elif ground == "hold":
        if "_root_keep" in prev: _set_root_loc(rig, prev["_root_keep"].copy())
    elif ground == "all":
        pts = [(r, e, 0.04) for r in BONES if r not in ("root",) for e in ("head", "tail")]
        _ground(rig, pts, lift)
    else:
        sides = [support] if support else ["L", "R"]
        pts = []
        for s in sides:
            h = floors.get(s, 0.0)
            pts += [(f"foot_{s}", "head", PAD["sole"] + h), (f"foot_{s}", "toe", PAD["toe"] + h)]
        if lvl:
            pts = [(lvl[0][0], lvl[0][1], 0.03), (lvl[1][0], lvl[1][1], 0.03)]
        _ground(rig, pts, lift)
        if not lvl: _ground_mesh(rig, sides, lift)   # 12-30: the sole itself on the floor (rig-specific soles)
    if ground != "none" and (not seated or lift < 0):
        no_sink(rig)
    prev["_root_keep"] = _root_loc(rig)
    if cr:
        crutch_ik(rig, d, prev, ex_key, cr, cr_opt)
    return True

# =============================================================================================
# 10. Actions (Blender 4.4+/5.x slotted actions; falls back to legacy fcurves)
# =============================================================================================
def action_fcurves(act, rig):
    if hasattr(act, "layers") and len(act.layers):
        from bpy_extras import anim_utils
        slot = rig.animation_data.action_slot if rig.animation_data else None
        cb = anim_utils.action_get_channelbag_for_slot(act, slot) if slot else None
        return list(cb.fcurves) if cb else []
    return list(getattr(act, "fcurves", []))

def _other(side):
    return "R" if side == "L" else "L"

def mirror_dofs(d):
    out = {}
    for k, v in d.items():
        if k == "_support": out[k] = _other(v) if v else v
        elif k == "_ik_back": out[k] = {**v, "front": _other(v["front"])}
        elif k in ("_crutch", "_floor") and isinstance(v, dict): out[k] = {_other(s): (val if k == "_floor" else (val[0], val[1], val[2])) for s, val in v.items()}
        elif k == "_level": out[k] = tuple((p[0][:-1] + _other(p[0][-1]), p[1]) if isinstance(p, tuple) and p[0][-2:] in ("_L", "_R") else p for p in v)
        elif k.endswith("_L"): out[k[:-2] + "_R"] = v
        elif k.endswith("_R"): out[k[:-2] + "_L"] = v
        elif k in ("spine_twist", "side_bend", "root_yaw", "root_x", "_crutch_yaw"): out[k] = -v
        else: out[k] = v
    return out

TWO_FOOT_GROUND = {"dribbling", "coneDrill", "defensiveSlide", "gkFootwork", "footwork", "footwork_net", "crossover", "shieldBall", "jump_skater"}
CRUTCH_TIPS = {"deadlift": (0.55, 0.08, 0.0), "singleLegLunge": (0.35, 0.06, 0.0)}

def pose_at(ex_key, ex, t, var):
    if ex["source"] == "app":
        g = APP_GHOSTS[ex["profile"]]
        a = ghost_angles_at(g, t, var.get("range", 1.0))
        d = dofs_from_app(ex, g, a, t)
    else:
        d = ex["dof_fn"](t)
        if var.get("range", 1.0) != 1.0:
            rest = ex["dof_fn"](0.0)
            d = {k: (rest.get(k, 0) + (v - rest.get(k, 0)) * var["range"]) if isinstance(v, (int, float)) and not isinstance(v, bool) else v for k, v in d.items()}
    if ex_key in TWO_FOOT_GROUND: d.pop("_support", None)
    for k, v in (ex.get("add") or {}).items():
        d[k] = d.get(k, 0) + v
    if var.get("mirror"):
        d = mirror_dofs(d)
    if var.get("seated"):
        d = {k: v for k, v in d.items() if not k.startswith(("hip_flex", "knee_flex", "ankle_dorsi", "hip_abd", "thigh_twist", "root_x", "root_y", "root_up", "root_z", "_"))}
        d["trunk_lean"] = min(d.get("trunk_lean", 0), 15); d["_seated"] = True
    if var.get("crutch"):
        amp = var["crutch"]; snd = _other(amp)
        d = {k: v for k, v in d.items() if not k.startswith(("shoulder_", "elbow_", "_support", "_ik_back", "upperarm_", "forearm_")) and not k.endswith("_" + amp)}
        tp = CRUTCH_TIPS.get(ex_key, (0.25, 0.05, 0.0))     # leaning drills plant the crutches further forward
        d.update({f"hip_flex_{amp}": 20, f"knee_flex_{amp}": 25, "_support": snd, "_crutch": {"L": tp, "R": tp}})
        d["trunk_lean"] = d.get("trunk_lean", 0) + 6
    if ex.get("crutch") and ex.get("_stump") and ex["_stump"] != AMP_SIDE and not var.get("mirror"):
        pass
    return d

def exercise_meta(ex):
    if ex["source"] == "app":
        g = APP_GHOSTS[ex["profile"]]
        kind = {"reps": "reps", "hold": "hold", "cyclic": "cyclic", "strike": "strike"}.get(ex.get("kind") or APP_KIND.get(ex["profile"]), "reps")
        return kind, g["periodMs"] / 1000.0, g
    return ex.get("kind", "reps"), ex["period_s"], None

APP_KIND = globals().get("APP_KIND_SYNC", {})  # profile → kind (reps / hold / cyclic / strike), from the sync

UNILATERAL = {"lunge", "singleLegSquat", "singleLegLunge", "kneeUpBalance", "shadowKick", "shadowPass", "quadStretch", "shadowStroke",
              "kick_instep", "pass_outside", "kick_chip", "pass_low", "firstTouch", "juggle", "deadlift", "stepUp", "layup", "hookShot", "gkDive", "gkDive_one",
              "rehabElbowExt", "rehabExtRot", "rehabPronSup", "rehabReach", "rehabPendulum", "rehabSLR", "rehabKneeFlex", "singleArmCircle",
              "stumpQuadSet", "stumpKneeExt", "heelSlide", "clamshell", "ankleMobility", "stepDown", "proneHipExt", "sideLyingAbd",
              "volley", "serve", "smash", "stroke_drop", "stroke_slice", "shooting", "shooting_jump", "wheelchairStroke", "wheelchairServe"}
CATALOG_KEYS = {"squat", "miniSquat", "lunge", "wallSit", "hipHinge", "gluteBridge", "pushUp", "plank", "shoulderPress", "lateralRaise", "frontRaise",
                "bicepCurl", "jumpSquat", "singleLegSquat", "singleLegLunge"}
SEATED_OK = {"rehabFrontRaise", "rehabElbowFlex", "idle", "shoulderPress", "lateralRaise", "frontRaise", "bicepCurl", "armCircles", "trunkRotation", "shadowChestPass", "shadowStroke",
             "bicep_hammer", "tricep", "row_upright", "pullApart", "arnoldPress", "shrug", "punches", "singleArmCircle", "rehabElbowExt",
             "rehabExtRot", "rehabPronSup", "rehabReach", "sideBend", "overheadReach", "rehabWallAngel"}
CRUTCH_OK = {"idle", "singleLegSquat", "singleLegLunge", "kneeUpBalance", "deadlift", "calfRaise", "stepDown", "firstTouch", "juggle"}

def _clip_support(ex, g, kind, var):
    """The leg that carries the body in this clip (None = both / alternating)."""
    side = None
    if g and g.get("base") == "lunge":
        side = LUNGE_FRONT
    elif g and g.get("base") == "stride" and not g.get("alternate"):
        side = _other(STRIKE_SIDE) if kind == "strike" else SINGLE_LEG_SUPPORT
    elif ex.get("crutch"):
        side = _other(AMP_SIDE)
    elif (var or {}).get("crutch"):
        return _other(var["crutch"])
    elif ex.get("support"):
        side = ex["support"]
    if side and (var or {}).get("mirror"):
        side = _other(side)
    return side

def preview_variants():
    """Every unilateral exercise mirrored + every rep exercise at a partial range (rehab)."""
    out = []
    for k, ex in EXERCISES.items():
        kind = exercise_meta(ex)[0] if not (ex["source"] == "app" and ex["profile"] not in APP_GHOSTS) else None
        if k in UNILATERAL or ex.get("crutch"):
            out.append((k, "mirror", dict(mirror=True)))
        if kind == "reps" and (k in CATALOG_KEYS or ex.get("group") == "rehab"):
            out.append((k, "partial", dict(range=0.5)))
        if k in SEATED_OK:
            out.append((k, "seated", dict(seated=True)))
        if k in CRUTCH_OK:
            sup = _clip_support(ex, APP_GHOSTS.get(ex.get("profile")) if ex["source"] == "app" else None, kind, {})
            for amp in ("L", "R"):
                out.append((k, "crutch" + amp, dict(crutch=amp, mirror=bool(sup and sup == amp))))
    return out

def fix_skin_weights(rig):
    """One-time rig fix (on a copy): soles → Foot 100%, hands → Forearm 100%, knee caps split at the knee."""
    n = 0
    for S in ("L", "R"):
        for obj, bone in ((f"Coach_Shoe_Sole_{S}", BONES_RAW[f"foot_{S}"]), (f"Coach_Hand_{S}", BONES_RAW[f"forearm_{S}"])):
            o = bpy.data.objects.get(obj)
            if not o: continue
            idx = [v.index for v in o.data.vertices]
            for g in o.vertex_groups: g.remove(idx)
            (o.vertex_groups.get(bone) or o.vertex_groups.new(name=bone)).add(idx, 1.0, "REPLACE"); n += 1
        o = None   # the knee caps: fix_joint_caps (moved onto the joint first)
        if o:
            kz = rig.data.bones[BONES[f"shin_{S}"]].head_local.z
            th = o.vertex_groups.get(BONES[f"thigh_{S}"]) or o.vertex_groups.new(name=BONES[f"thigh_{S}"])
            sh = o.vertex_groups.get(BONES[f"shin_{S}"]) or o.vertex_groups.new(name=BONES[f"shin_{S}"])
            idx = [v.index for v in o.data.vertices]
            for g in o.vertex_groups: g.remove(idx)
            for v in o.data.vertices:
                z = (o.matrix_world @ v.co).z
                w = max(0.0, min(1.0, (kz + 0.035 - z) / 0.07))       # below the joint → the shin
                th.add([v.index], 1 - w, "REPLACE"); sh.add([v.index], w, "REPLACE")
            n += 1
    print(f"  skin fix: {n} meshes re-weighted")

def _verts_world(o):
    return [o.matrix_world @ v.co for v in o.data.vertices]

def _set_verts_world(o, pts):
    inv = o.matrix_world.inverted()
    for v, p in zip(o.data.vertices, pts):
        v.co = inv @ p
    o.data.update()

def fix_joint_caps(rig):
    """The orange joint caps (material Coach_Joint) sit off the joints in the file (knee cap 15 cm below the
    knee, elbow cap 33 cm below the elbow — next to the hand). Move each onto its joint, make it a little
    smaller, and weight it across the joint so it bends with it."""
    n = 0
    for S in ("L", "R"):
        for obj, upper, lower, push in ((f"Coach_Knee_{S}", f"thigh_{S}", f"shin_{S}", +0.035), (f"Coach_Elbow_{S}", f"upperarm_{S}", f"forearm_{S}", -0.02)):
            o = bpy.data.objects.get(obj)
            if not o: continue
            ub, lb = rig.data.bones[BONES_RAW[upper]], rig.data.bones[BONES_RAW[lower]]
            joint = lb.head_local + FRAME["forward"] * push        # the knee cap in front, the elbow cap behind
            pts = _verts_world(o); c = sum(pts, Vector()) / len(pts)
            pts = [joint + (p - c) * 0.8 for p in pts]
            _set_verts_world(o, pts)
            d = (lb.tail_local - lb.head_local).normalized()
            gu = o.vertex_groups.get(ub.name) or o.vertex_groups.new(name=ub.name)
            gl = o.vertex_groups.get(lb.name) or o.vertex_groups.new(name=lb.name)
            idx = [v.index for v in o.data.vertices]
            for g in o.vertex_groups: g.remove(idx)
            for v, p in zip(o.data.vertices, pts):
                w = max(0.0, min(1.0, (p - lb.head_local).dot(d) / 0.06 + 0.5))
                gu.add([v.index], 1 - w, "REPLACE"); gl.add([v.index], w, "REPLACE")
            n += 1
    print(f"  joint caps: {n} moved onto the joints")

# limb meshes: thinner around the bone's own line (the length stays → the joints stay connected)
PROPORTION_LIMBS = {"Coach_Thigh": ("thigh", 0.86), "Coach_Shin": ("shin", 0.9), "Coach_Sock": ("shin", 0.9),
                    "Coach_UpperArm": ("upperarm", 0.74), "Coach_Forearm": ("forearm", 0.85)}
# the trunk: (width along left-right, depth front-back) about the body's vertical line — the torso was deeper than wide
PROPORTION_TRUNK = {"Coach_Torso": (1.12, 0.55), "Coach_Pelvis": (1.18, 0.58), "Coach_Shirt_Collar": (1.08, 0.62)}

def _tube(p0, p1, r, segs=10):
    import mathutils
    ax = (p1 - p0).normalized(); a = ax.orthogonal().normalized(); b = ax.cross(a)
    vs, fs_ = [], []
    for p in (p0, p1):
        for i in range(segs):
            th = 2 * math.pi * i / segs; vs.append(p + (a * math.cos(th) + b * math.sin(th)) * r)
    for i in range(segs):
        j = (i + 1) % segs; fs_.append((i, j, segs + j, segs + i))
    fs_.append(tuple(range(segs))[::-1]); fs_.append(tuple(range(segs, 2 * segs)))
    return vs, fs_

GRIP_AXIS = ("X", -1)       # the finger curl: about the bone's local axis, the sign (MPFB: X, −1; a Mixamo rig is measured by its check)
def _curl_q(deg, side_deg=0.0, S=None):
    ax, sg = GRIP_AXIS[S] if isinstance(GRIP_AXIS, dict) else GRIP_AXIS; other = "Z" if ax == "X" else "X"   # per side when the hands are mirrored
    return (Matrix.Rotation(math.radians(sg * deg), 4, ax) @ Matrix.Rotation(math.radians(side_deg), 4, other)).to_quaternion()
def _body_mesh(rig):
    """The skin: the MPFB proxy, else the rig's child mesh with the most vertex groups (a Mixamo *_Body)."""
    ms = [o for o in rig.children if o.type == "MESH"]
    return next((o for o in ms if "male_generic" in o.name), None) or (max(ms, key=lambda o: len(o.vertex_groups)) if ms else None)
def _fit_hand(rig, S, curl):
    """The fist and the forearm, measured on the SKIN in the grip pose (the skin can sit a few cm off its bones): the fist's
    centre, the handle's axis (across the knuckles, pinky → index), the palm side; the forearm's section ~7 cm below the elbow."""
    body = _body_mesh(rig)
    s = S.lower(); fingers = [f"{f}_0{i}_{s}" for f in ("index", "middle", "ring", "pinky") for i in (1, 2)]
    if not body or any(n not in rig.pose.bones for n in fingers + [f"thumb_01_{s}"]): return None
    reset_pose(rig)
    masks0 = [m for m in body.modifiers if m.type == "MASK" and m.show_viewport]
    for m in masks0: m.show_viewport = False
    bpy.context.view_layer.update()
    dg0 = bpy.context.evaluated_depsgraph_get(); ev0 = body.evaluated_get(dg0); me0 = ev0.to_mesh()
    nm0 = {vg.index: vg.name for vg in body.vertex_groups}; bones0 = set(rig.data.bones.keys())
    def dom0(v):
        gs = [g for g in v.groups if nm0.get(g.group, "") in bones0]
        return nm0[max(gs, key=lambda g: g.weight).group] if gs else ""
    inv0 = rig.matrix_world.inverted()
    prox0 = [inv0 @ (body.matrix_world @ me0.vertices[v.index].co) for v in body.data.vertices if dom0(v) in [f"{f}_01_{s}" for f in ("index", "middle", "ring", "pinky")]]
    hand0 = [inv0 @ (body.matrix_world @ me0.vertices[v.index].co) for v in body.data.vertices if dom0(v) == f"Hand_{S}"]
    wrist_skin = sum(hand0, Vector()) / max(1, len(hand0))
    ev0.to_mesh_clear()
    for m in masks0: m.show_viewport = True
    for pb in rig.pose.bones:
        pr = pb.name.split("_")
        if pr[0] in ("index", "middle", "ring", "pinky", "thumb") and pb.name.endswith("_" + s) and len(pr) >= 3:
            deg = (curl[1] if pr[0] == "thumb" else curl[0]).get(pr[1], 0)
            pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = _curl_q(deg, 0.0, S)
    masks = [m for m in body.modifiers if m.type == "MASK" and m.show_viewport]
    for m in masks: m.show_viewport = False                      # the evaluated vertices keep the mesh's own indices
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get(); ev = body.evaluated_get(dg); me = ev.to_mesh()
    names = {vg.index: vg.name for vg in body.vertex_groups}; bones = set(rig.data.bones.keys())
    def dom(v):
        gs = [g for g in v.groups if names.get(g.group, "") in bones]
        return names[max(gs, key=lambda g: g.weight).group] if gs else ""
    P = {v.index: rig.matrix_world.inverted() @ (body.matrix_world @ me.vertices[v.index].co) for v in body.data.vertices if v.index < len(me.vertices)}
    fist = [P[v.index] for v in body.data.vertices if v.index in P and dom(v) in fingers]
    prox = [P[v.index] for v in body.data.vertices if v.index in P and dom(v) in [f"{f}_01_{s}" for f in ("index", "middle", "ring", "pinky")]]
    fa = rig.data.bones[BONES_RAW[f"forearm_{S}"]]; d = (fa.tail_local - fa.head_local); k_cuff = min(0.45, 0.07 / d.length)
    # the forearm's skin ring at the cuff, on the SKIN (the arm skin can sit cm off its bone): the forearm's own vertices,
    # their elbow end along the forearm's direction, the ring 7 cm from it
    dn_ = d.normalized()
    fore = [P[v.index] for v in body.data.vertices if v.index in P and dom(v) == fa.name]
    span = (max(p.dot(d.normalized()) for p in fore) - min(p.dot(d.normalized()) for p in fore)) if fore else 0.0
    if span < 0.6 * d.length:   # the skin does not cover the forearm (Mixamo: only the hand + the wrist; the arm is the sleeve) → the clothes too
        for o in rig.children:
            if o.type != "MESH" or o == body or o.name.startswith("Coach_"): continue
            nm = {vg.index: vg.name for vg in o.vertex_groups}
            if fa.name not in nm.values(): continue
            dg2 = bpy.context.evaluated_depsgraph_get(); e2 = o.evaluated_get(dg2); m2 = e2.to_mesh()
            if len(m2.vertices) == len(o.data.vertices):
                for v in o.data.vertices:
                    gs = [g_ for g_ in v.groups if nm.get(g_.group, "") in bones]
                    if gs and nm[max(gs, key=lambda g_: g_.weight).group] == fa.name: fore.append(rig.matrix_world.inverted() @ (o.matrix_world @ m2.vertices[v.index].co))
            e2.to_mesh_clear()
    if fore:
        k0 = min(p.dot(dn_) for p in fore); kc = k0 + 0.07
        arm = [p for p in fore if abs(p.dot(dn_) - kc) < 0.012]
    else: arm = []
    pb = rig.pose.bones
    across = (pb[f"index_01_{s}"].head - pb[f"pinky_01_{s}"].head).normalized()
    def circ(a, b, c):   # the centre of the circle through three points (the curled finger's knuckle, middle joint, tip)
        ab, ac = b - a, c - a; n = ab.cross(ac)
        if n.length < 1e-9: return (a + c) / 2
        return a + (n.cross(ab) * ac.length_squared + ac.cross(n) * ab.length_squared) / (2 * n.length_squared)
    holes = [circ(pb[f"{f}_01_{s}"].head, pb[f"{f}_02_{s}"].head, pb[f"{f}_03_{s}"].tail) for f in ("index", "middle", "ring", "pinky")]
    hole_bone = sum(holes, Vector()) / 4
    fist_bone = sum(((pb[n].head + pb[n].tail) / 2 for n in fingers), Vector()) / len(fingers)
    tipc = (pb[f"middle_02_{s}"].tail - pb[f"middle_01_{s}"].head)     # the curled middle finger points to the palm side
    ev.to_mesh_clear(); reset_pose(rig)
    for m in masks: m.show_viewport = True
    bpy.context.view_layer.update()
    if len(fist) < 20 or len(arm) < 8:
        print(f"  crutch {S}: the fist / forearm not found on the skin ({len(fist)} / {len(arm)} vertices) — the straight crutch"); return None
    along = (pb[f"middle_01_{s}"].head - pb[f"Hand_{S}"].head).normalized() if f"Hand_{S}" in pb else d.normalized()
    along = (along - across * along.dot(across)).normalized()
    palm = tipc - across * tipc.dot(across); palm = (palm - along * palm.dot(along)).normalized()   # out of the palm (⊥ the finger, ⊥ the knuckles)
    # the handle: across the palm at the fingers' base — the proximal phalanges' skin (the fingers STRAIGHT), 1 cm toward the wrist,
    # out on the palm side by the handle's radius + half a finger
    # the knuckle row on the skin: the most proximal fifth of the proximal phalanges (the MCP joints); the handle lies across the
    # palm there, under it on the palm side (half the palm's thickness + the handle's radius) — the fingers then wrap from the knuckles
    c = hole_bone + (sum(fist, Vector()) / len(fist) - fist_bone)   # the first guess: the fist's hole (solve_grip refines it)
    ac = sum(arm, Vector()) / len(arm); dn = d.normalized()
    rad = max(((p - ac) - dn * (p - ac).dot(dn)).length for p in arm)
    palm = (tipc - across * tipc.dot(across)).normalized()
    return dict(fist=c, across=across, palm=palm, cuff=ac, cuff_r=rad + 0.006, dir=dn, hole_bone=hole_bone, skin_off=c - hole_bone)

def _arc(center, axis, r, tube, open_dir, span=250, segs=24, ring=8):
    """A C-shaped cuff: a torus arc around `axis`, open toward `open_dir`."""
    axis = axis.normalized(); u = (open_dir - axis * open_dir.dot(axis)).normalized(); w = axis.cross(u)
    vs, fs_ = [], []
    a0 = math.radians(180 - span / 2)
    for i in range(segs + 1):
        th = a0 + math.radians(span) * i / segs
        cp = center + (u * math.cos(th) + w * math.sin(th)) * r; rn = (cp - center).normalized()
        for j in range(ring):
            ph = 2 * math.pi * j / ring; vs.append(cp + (rn * math.cos(ph) + axis * math.sin(ph)) * tube)
    for i in range(segs):
        for j in range(ring):
            a, b = i * ring + j, i * ring + (j + 1) % ring
            fs_.append((a, b, b + ring, a + ring))
    return vs, fs_

GRIP_CURL = ({"01": 58, "02": 72, "03": 52}, {"01": 18, "02": 32, "03": 30})   # the preview's crutch grip (finger, thumb)
HANDLE_R = 0.016           # the handle's radius
FINGER_HALF = 0.0085       # half a finger's thickness (the skin around the finger bone)
GRIP_LIMIT = {"01": 80, "02": 85, "03": 65}   # the finger joints' bend this hand mesh holds without crumpling (MakeHuman proxy)
def solve_grip(rig, S, p0, ax):
    """The grip, on the SKIN, for the natural fist (GRIP_CURL): the handle's centre (in the plane across it, ±2.5 cm around p0) and
    radius (1.3–1.7 cm) that put no finger skin inside it and every finger on it; then a finger that still does not touch bends a
    little more (02 / 03, up to GRIP_LIMIT). Returns (the curl {bone: (x°, z°)}, the centre, the radius, the gaps mm, the skin inside)."""
    body = _body_mesh(rig)
    s = S.lower(); ax = ax.normalized(); u = ax.orthogonal().normalized(); w = ax.cross(u)
    masks = [m for m in body.modifiers if m.type == "MASK" and m.show_viewport]
    for m in masks: m.show_viewport = False
    names = {vg.index: vg.name for vg in body.vertex_groups}; bones = set(rig.data.bones.keys())
    def dom(v):
        gs = [g for g in v.groups if names.get(g.group, "") in bones]
        return names[max(gs, key=lambda g: g.weight).group] if gs else ""
    FN = ("index", "middle", "ring", "pinky", "thumb")
    ids = {f: [v.index for v in body.data.vertices if dom(v) in (f"{f}_01_{s}", f"{f}_02_{s}", f"{f}_03_{s}")] for f in FN}
    palm_ids = [v.index for v in body.data.vertices if dom(v) == f"Hand_{S}"]
    curl = {}
    for f in FN:
        for seg in ("01", "02", "03"):
            curl[f"{f}_{seg}_{s}"] = [(GRIP_CURL[1] if f == "thumb" else GRIP_CURL[0])[seg], 0]
    inv = rig.matrix_world.inverted()
    def pose_and_pts():
        reset_pose(rig)
        for n, (x, z) in curl.items():
            pb = rig.pose.bones.get(n)
            if pb: pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = _curl_q(x, z, S)
        bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); ev = body.evaluated_get(dg); me = ev.to_mesh()
        P = {f: [inv @ (body.matrix_world @ me.vertices[i].co) for i in ids[f]] for f in FN}; P["palm"] = [inv @ (body.matrix_world @ me.vertices[i].co) for i in palm_ids]
        ev.to_mesh_clear(); return P
    def measure(P, c, r):
        inside, gaps = 0, {}
        for f, pts in P.items():
            for q in pts:
                d = q - c; k = d.dot(ax)
                if abs(k) > 0.06: continue
                rr = (d - ax * k).length
                if rr < r - 0.001: inside += 1
                if f != "palm": gaps[f] = min(gaps.get(f, 1.0), rr - r)
        return inside, gaps
    def best_handle(P):
        best = None
        for a in [i * 0.0025 for i in range(-10, 11)]:
            for b in [i * 0.0025 for i in range(-10, 11)]:
                c = p0 + u * a + w * b
                for r in (0.013, 0.015, 0.017):
                    ins, gp = measure(P, c, r)
                    miss = sum(max(0.0, gp.get(f, 1.0) - 0.002) for f in ("index", "middle", "ring", "pinky"))
                    sc_ = ins * 2.0 + miss * 1000 + max(0.0, gp.get("thumb", 1.0) - 0.004) * 150 - r * 50
                    if best is None or sc_ < best[0]: best = (sc_, c, r, ins, gp)
        return best
    P = pose_and_pts(); sc_, c, r, ins, gp = best_handle(P)
    for it in range(6):   # the fingers that still miss bend a little more (within what the mesh holds), the handle re-fitted
        moved = False
        for f in ("index", "middle", "ring", "pinky", "thumb"):
            if gp.get(f, 1.0) > 0.003:
                for seg in ("02", "03"):
                    n = f"{f}_{seg}_{s}"; lim = GRIP_LIMIT[seg] if f != "thumb" else 70
                    if curl[n][0] < lim: curl[n][0] = min(lim, curl[n][0] + 6); moved = True
        if not moved: break
        P = pose_and_pts(); sc_, c, r, ins, gp = best_handle(P)
    # the thumb closes over the handle from the other side: its base searched (bend × turn toward the palm), the handle fixed
    tb = f"thumb_01_{s}"
    if gp.get("thumb", 1.0) > 0.003 and tb in curl:
        keep = list(curl[tb]); bestt = (gp["thumb"], keep, ins)
        for x in (18, 30, 42, 54):
            for z in (-45, -30, -15, 15, 30, 45):
                curl[tb] = [x, z]; Pt = pose_and_pts(); ins_t, gp_t = measure(Pt, c, r)
                if ins_t <= ins and gp_t.get("thumb", 1.0) < bestt[0] and gp_t.get("thumb", 1.0) > -0.001: bestt = (gp_t["thumb"], [x, z], ins_t)
        curl[tb] = bestt[1]; P = pose_and_pts(); ins, gp = measure(P, c, r)
    reset_pose(rig)
    for m in masks: m.show_viewport = True
    bpy.context.view_layer.update()
    return {n: tuple(v) for n, v in curl.items()}, c, r, {f: round(v * 1000, 1) for f, v in gp.items()}, ins

def add_crutches(rig):
    """Forearm crutches as part of the coach, bone-parented to Socket_Crutch_* (the preview shows them only for a trainee on crutches).
    12-29: fitted to the body — the handle runs through the fist (measured on the skin in the grip pose), the shaft at the handle's
    back end, the upper shaft bends to a C-cuff hugging the forearm ~7 cm below the elbow; the tip stays exactly where the crutch IK
    puts it (the wrist + the forearm line × CRUTCH_LEN), so it stays planted. Falls back to the straight crutch for other rigs."""
    mat = bpy.data.materials.get("Coach_Crutch") or bpy.data.materials.new("Coach_Crutch")
    mat.diffuse_color = (0.72, 0.75, 0.80, 1)
    if mat.use_nodes and mat.node_tree.nodes.get("Principled BSDF"):
        bs = mat.node_tree.nodes["Principled BSDF"]; bs.inputs["Base Color"].default_value = (0.72, 0.75, 0.80, 1); bs.inputs["Metallic"].default_value = 0.8; bs.inputs["Roughness"].default_value = 0.35
    grip_m = bpy.data.materials.get("Coach_Crutch_Grip") or bpy.data.materials.new("Coach_Crutch_Grip")
    grip_m.diffuse_color = (0.08, 0.08, 0.09, 1)
    if grip_m.use_nodes and grip_m.node_tree.nodes.get("Principled BSDF"):
        gb = grip_m.node_tree.nodes["Principled BSDF"]; gb.inputs["Base Color"].default_value = (0.06, 0.06, 0.07, 1); gb.inputs["Roughness"].default_value = 0.7
    for S in ("L", "R"):
        sock = rig.data.bones.get("Socket_Crutch_" + S)
        if not sock: continue
        name = "Coach_Crutch_" + S
        if bpy.data.objects.get(name): bpy.data.objects.remove(bpy.data.objects[name])
        fa = rig.data.bones[BONES_RAW[f"forearm_{S}"]]
        d = (fa.tail_local - fa.head_local).normalized()
        hand = sock.head_local
        tip = hand + d * CRUTCH_LEN                                   # the crutch IK's tip — unchanged
        fit = _fit_hand(rig, S, GRIP_CURL)
        parts = []                                                    # (verts, faces, material index)
        if fit:
            ac = fit["across"]
            g_, hc, hr, gaps_, ins_ = solve_grip(rig, S, fit["fist"], ac)   # the handle fitted INTO the natural fist (on the skin)
            rig[f"grip_{S}"] = json.dumps(g_)
            print(f"  grip {S}: the handle r {hr * 100:.1f} cm | skin → handle (mm) {gaps_} | skin inside the handle {ins_} | curl",
                  {k.split('_')[0][:2] + k.split('_')[1]: v[0] for k, v in g_.items()})
            h0, h1 = hc - ac * 0.065, hc + ac * 0.05                   # the handle: out of the fist at the back (pinky) and the front (index)
            joint = h0 - ac * 0.012
            cuff_back = fit["cuff"] - ac * fit["cuff_r"]                 # the cuff's spine: behind the forearm (the pinky / back side)
            parts += [(*_tube(joint, tip, 0.0125), 0), (*_tube(joint, cuff_back, 0.0115), 0),
                      (*_tube(h0, h1, hr, 16), 1), (*_arc(fit["cuff"], fit["dir"], fit["cuff_r"], 0.0065, ac), 0),
                      (*_sphere(tip - (tip - joint).normalized() * 0.019, 0.019, 10, 6), 1)]   # the rubber cap ends AT the tip (the IK's floor point)
            print(f"  crutch {S}: the handle through the fist, the cuff r {fit['cuff_r'] * 100:.1f} cm at 7 cm below the elbow")
        else:
            vs, fs_ = _tube(hand - d * 0.16, hand + d * CRUTCH_LEN, 0.013); parts.append((vs, fs_, 0))
            parts.append((*_tube(hand, hand + FRAME["forward"] * 0.11, 0.014), 1)); parts.append((*_tube(hand - d * 0.18, hand - d * 0.13, 0.042, 14), 0))
        vs, fs_, mi = [], [], []
        for pv, pf, m in parts:
            n0 = len(vs); vs += pv; fs_ += [tuple(i + n0 for i in f_) for f_ in pf]; mi += [m] * len(pf)
        me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in vs], [], fs_); me.materials.append(mat); me.materials.append(grip_m)
        for p_, m in zip(me.polygons, mi): p_.material_index = m; p_.use_smooth = True
        o = bpy.data.objects.new(name, me); rig.users_collection[0].objects.link(o)
        if fit: o["handle_p0"], o["handle_p1"], o["handle_r"] = list(h0), list(h1), hr   # the handle's axis (the checks)
        reset_pose(rig); bpy.context.view_layer.update()
        o.parent = rig; o.parent_type = "BONE"; o.parent_bone = sock.name
        bpy.context.view_layer.update(); o.matrix_world = o.matrix_world.copy().__class__.Identity(4)
    print("  crutches: added (rigid on the forearms)")

def _sphere(c, r, segs=16, rings=10):
    vs, fs_ = [], []
    for i in range(rings + 1):
        th = math.pi * i / rings
        for j in range(segs):
            ph = 2 * math.pi * j / segs
            vs.append(c + Vector((math.sin(th) * math.cos(ph), math.sin(th) * math.sin(ph), math.cos(th))) * r)
    for i in range(rings):
        for j in range(segs):
            a, b = i * segs + j, i * segs + (j + 1) % segs
            fs_.append((a, b, b + segs, a + segs))
    return vs, fs_

def fix_look(rig):
    """A more human coach (on a COPY): smooth shading everywhere, smoother subdivision, the joint caps in the colour of
    what is around them (skin), round shoulder (sleeve) and hip (shorts) joints that close the gaps, slightly clearer face."""
    meshes = [o for o in rig.children_recursive if o.type == "MESH" and o.name.startswith("Coach_") and not o.name.startswith("Coach_Crutch")]
    for o in meshes:
        for p in o.data.polygons: p.use_smooth = True
        for m in o.modifiers:
            if m.type == "SUBSURF": m.levels = 2; m.render_levels = 2
    skin = bpy.data.materials.get("Coach_Skin")
    for S in ("L", "R"):
        for n in (f"Coach_Knee_{S}", f"Coach_Elbow_{S}"):
            o = bpy.data.objects.get(n)
            if o and skin: o.data.materials.clear(); o.data.materials.append(skin)
    # round joints at the shoulders (the sleeve) and the hips (the shorts) — bone-parented, centred on the joint, so they turn in place
    for S in ("L", "R"):
        for name, role, mat_name, r in ((f"Coach_Deltoid_{S}", f"upperarm_{S}", "Coach_Shirt", 0.056), (f"Coach_HipBall_{S}", f"thigh_{S}", "Coach_Pants", 0.085)):
            b = rig.data.bones[BONES_RAW[role]]
            if bpy.data.objects.get(name): bpy.data.objects.remove(bpy.data.objects[name])
            vs, fs_ = _sphere(b.head_local, r)
            me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in vs], [], fs_)
            for p in me.polygons: p.use_smooth = True
            m = bpy.data.materials.get(mat_name)
            if m: me.materials.append(m)
            o = bpy.data.objects.new(name, me); rig.users_collection[0].objects.link(o)
            reset_pose(rig); bpy.context.view_layer.update()
            o.parent = rig; o.parent_type = "BONE"; o.parent_bone = b.name
            bpy.context.view_layer.update(); o.matrix_world = o.matrix_world.copy().__class__.Identity(4)
    # the face: eyes, brows and lips a little larger (each about its own centre) → easier to read at phone size
    for n, k in (("Coach_Sclera_L", 1.15), ("Coach_Sclera_R", 1.15), ("Coach_Iris_L", 1.2), ("Coach_Iris_R", 1.2), ("Coach_EyeShine_L", 1.2), ("Coach_EyeShine_R", 1.2),
                 ("Coach_Brow_L", 1.15), ("Coach_Brow_R", 1.15), ("Coach_Lip_Upper", 1.1), ("Coach_Lip_Lower", 1.1)):
        o = bpy.data.objects.get(n)
        if not o: continue
        pts = _verts_world(o); c = sum(pts, Vector()) / len(pts)
        _set_verts_world(o, [c + (p - c) * k for p in pts])
    print(f"  look: {len(meshes)} meshes smooth, subdivision 2, joints in skin, shoulder + hip joints added, face features ×1.1–1.2")

def fix_proportions(rig):
    n = 0
    for base, (role, k) in PROPORTION_LIMBS.items():
        for S in ("L", "R"):
            o = bpy.data.objects.get(f"{base}_{S}")
            if not o: continue
            b = rig.data.bones[BONES_RAW[f"{role}_{S}"]]
            h, d = b.head_local, (b.tail_local - b.head_local).normalized()
            pts = [(h + d * (p - h).dot(d)) + (p - (h + d * (p - h).dot(d))) * k for p in _verts_world(o)]
            _set_verts_world(o, pts); n += 1
    L, Bk = FRAME["pitch"], FRAME["roll"]
    for name, (kw, kd) in PROPORTION_TRUNK.items():
        o = bpy.data.objects.get(name)
        if not o: continue
        pts = _verts_world(o)
        c = sum(pts, Vector()) / len(pts)
        out = []
        for p in pts:
            q = p - c
            out.append(c + q - L * q.dot(L) * (1 - kw) - Bk * q.dot(Bk) * (1 - kd))
        _set_verts_world(o, out); n += 1
    print(f"  proportions: {n} meshes balanced (trunk depth ×0.55–0.6, limbs ×0.74–0.9)")

def build_action(rig, ex_key, ex, var=None, name=None):
    var = var or {}
    name = name or ACTION_PREFIX + ex_key
    kind, period, g = exercise_meta(ex)
    period *= var.get("tempo", 1.0)
    frames = max(2, round(period * FPS))
    ex = dict(ex)
    if g and g.get("base") == "stride":
        ex["_A"] = ("L" if STRIKE_SIDE == "R" else "R") if kind == "strike" else (ALT_FIRST_SUPPORT if g.get("alternate") else SINGLE_LEG_SUPPORT)

    ad = rig.animation_data_create()
    keep_action, keep_nla = ad.action, ad.use_nla
    ad.action = None; ad.use_nla = False                 # nothing may override the pose while solving

    # 1) solve every sample pose first (needs depsgraph updates — no action assigned yet)
    samples, prev, qa_tips = [], {}, []
    step = 1 if frames < 40 else SAMPLE_EVERY      # fast cycles (running, butt kicks, skips, jumps): a key every frame — no jerky blends
    fr = list(range(0, frames + 1, step))
    if fr[-1] != frames:
        fr.append(frames)
    for f in fr:
        reset_pose(rig)
        t = (f / frames) if kind != "hold" else 0.0
        d = pose_at(ex_key, ex, t, var)
        solve_pose(rig, ex_key, ex, d, prev)
        samples.append((f, {r: (tuple(pb.rotation_euler), tuple(pb.location)) for r in BONES if (pb := pbone(rig, r))}))
        tips_now = {}
        if ex.get("crutch") or (var or {}).get("crutch"):
            bpy.context.view_layer.update()
            for sd in ("L", "R"):
                fa = pbone(rig, f"forearm_{sd}")
                if fa: tips_now[sd] = (fa.tail + (fa.tail - fa.head).normalized() * CRUTCH_LEN).copy()
        qa_tips.append(tips_now)

    # smoothing: two passes of a [1/4, 1/2, 1/4] filter over the samples (quaternions, hemisphere-aligned; the root position),
    # wrapped for loops, clamped at the ends of a strike — the pelvis / shoulders / knees / head never jump between frames
    from mathutils import Euler as _E, Quaternion as _Q
    loop = kind != "strike"
    nS = len(samples)
    if nS > 4:
        roles = list(samples[0][1].keys())
        for _ in range(2):
            qs = {r: [_E(samples[i][1][r][0], "XYZ").to_quaternion() for i in range(nS)] for r in roles}
            ls = {r: [Vector(samples[i][1][r][1]) for i in range(nS)] for r in roles}
            out = []
            for i in range(nS):
                if loop: a_, c_ = (i - 1) % (nS - 1) if i == 0 else i - 1, (i + 1) % (nS - 1) if i == nS - 1 else i + 1
                else: a_, c_ = max(0, i - 1), min(nS - 1, i + 1)
                pose = {}
                for r in roles:
                    q0, q1, q2 = qs[r][a_].copy(), qs[r][i], qs[r][c_].copy()
                    if q0.dot(q1) < 0: q0.negate()
                    if q2.dot(q1) < 0: q2.negate()
                    q = _Q((0.25 * q0.w + 0.5 * q1.w + 0.25 * q2.w, 0.25 * q0.x + 0.5 * q1.x + 0.25 * q2.x,
                            0.25 * q0.y + 0.5 * q1.y + 0.25 * q2.y, 0.25 * q0.z + 0.5 * q1.z + 0.25 * q2.z)).normalized()
                    e = q.to_euler("XYZ", _E(samples[i][1][r][0], "XYZ"))
                    lo = ls[r][a_] * 0.25 + ls[r][i] * 0.5 + ls[r][c_] * 0.25
                    pose[r] = (tuple(e), tuple(lo))
                out.append((samples[i][0], pose))
            if loop: out[-1] = (out[-1][0], out[0][1])            # a seamless loop
            samples = out
    # QA: the largest joint turn between two samples (a spin / flip), the largest crutch-tip jump
    from mathutils import Euler
    worst, wbone = 0.0, ""
    for (f0, p0), (f1, p1) in zip(samples, samples[1:]):
        for role in p0:
            q0 = Euler(p0[role][0], "XYZ").to_quaternion(); q1 = Euler(p1[role][0], "XYZ").to_quaternion()
            ang = math.degrees(q0.rotation_difference(q1).angle)
            if ang > worst: worst, wbone = ang, role
    tipj = 0.0
    for a_, b_ in zip(qa_tips, qa_tips[1:]):
        for sd in a_:
            if sd in b_: tipj = max(tipj, (a_[sd] - b_[sd]).length)
    rz = [Vector(p[1]["root"][1]).length for p in samples] if "root" in samples[0][1] else [0]
    rootj = max((abs(a_ - b_) for a_, b_ in zip(rz, rz[1:])), default=0)
    qa = {"max_turn_deg": round(worst, 1), "bone": wbone, "tip_jump_m": round(tipj, 3), "root_jump_m": round(rootj, 3)}
    if worst > 40 or tipj > 0.2 or rootj > 0.05:
        REPORT.setdefault("qa", []).append(f"{name}: {qa}")
    # 2) write the action
    old = bpy.data.actions.get(name)
    if old is not None:
        if not OVERWRITE:
            print(f"  skip {name} (exists, OVERWRITE=False)"); ad.action, ad.use_nla = keep_action, keep_nla; return old
        bpy.data.actions.remove(old)
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    ad.action = act
    for f, pose in samples:
        for role, (e, loc) in pose.items():
            pb = rig.pose.bones[BONES[role]]
            pb.rotation_euler = e
            pb.keyframe_insert(data_path="rotation_euler", frame=f + 1, group=pb.name)
            if role == "root":
                pb.location = loc
                pb.keyframe_insert(data_path="location", frame=f + 1, group=pb.name)
    act.use_frame_range = True
    act.frame_start, act.frame_end = 1, frames + 1
    act.use_cyclic = kind != "strike"
    # 3) events (markers in Blender + the JSON for the app)
    events = [("rep_start", 1)]
    if kind == "hold":
        events = [("hold_start", 1), ("hold_end", frames + 1)]
    elif g and g.get("contactT") is not None:
        events.append(("contact", 1 + round(g["contactT"] * frames)))
    elif ex.get("contact_t") is not None:
        events.append(("contact", 1 + round(ex["contact_t"] * frames)))
    elif (g or ex).get("alternate"):
        events += [("stride_A", 1), ("stride_B", 1 + frames // 2)]
    else:
        peak_t = ex.get("peak_t") or (g.get("peakT") if g else None) or (g.get("toPeakShare", 0.5) if g else 0.5)
        events.append(("peak", 1 + round(peak_t * frames)))
    if kind != "hold":
        events.append(("rep_end", frames + 1))
    for n, fr_ in events:
        act.pose_markers.new(n).frame = fr_
    act["he"] = ex.get("he", ""); act["kind"] = kind; act["in_app"] = bool(ex.get("in_app")); act["group"] = ex.get("group", "")
    act["period_s"] = round(period, 3); act["loop"] = kind != "strike"
    fc = action_fcurves(act, rig)
    for c in fc:
        for kp in c.keyframe_points:
            kp.interpolation = "BEZIER"
    # 4) leave the rig clean
    ad.action, ad.use_nla = keep_action, keep_nla
    reset_pose(rig)
    print(f"  ✓ {name:<24} {kind:<6} {frames + 1:>4} f  {len(samples):>3} keys  {len(fc):>3} fcurves  {ex.get('he', '')}")
    return act, {"key": ex_key, "he": ex.get("he"), "kind": kind, "group": ex.get("group"), "in_app": bool(ex.get("in_app")),
                 "fps": FPS, "frames": frames + 1, "period_s": round(period, 3), "loop": kind != "strike",
                 "events": [{"name": n, "frame": f_} for n, f_ in events], "variant": var or None,
                 "support": _clip_support(ex, g, kind, var),
                 "qa": qa,
                 "crutch": bool(ex.get("crutch") or (var or {}).get("crutch")), "seated": bool(ex.get("seated") or (var or {}).get("seated")),
                 "stump": ((var or {}).get("crutch") or ((_other(AMP_SIDE) if (var or {}).get("mirror") else AMP_SIDE) if ex.get("crutch") else None)),
                 "prop": ex.get("prop"), "new": bool(ex.get("new")), "sports": ex.get("sports"), "needs": ex.get("needs"), "cue_key": ex.get("cue_key"), "warmup": bool(ex.get("warmup"))}

# =============================================================================================
# 11. NLA + export
# =============================================================================================
def push_to_nla(rig, actions):
    """One muted NLA track per action (NLA_TRACKS export reads each track as a clip)."""
    ad = rig.animation_data_create()
    for tr in list(ad.nla_tracks):
        if tr.name.startswith(ACTION_PREFIX):
            ad.nla_tracks.remove(tr)
    for act in actions:
        tr = ad.nla_tracks.new(); tr.name = act.name
        st = tr.strips.new(act.name, int(act.frame_range[0]), act)
        if hasattr(st, "action_slot") and len(getattr(act, "slots", [])):
            st.action_slot = act.slots[0]
        tr.mute = True
    ad.action = None
    print(f"  NLA: {len(actions)} tracks")

def export_glb(rig, path, meta):
    path = bpy.path.abspath(path)
    props = {p.identifier for p in bpy.ops.export_scene.gltf.get_rna_type().properties}
    want = dict(filepath=path, export_format="GLB", export_animations=True, export_animation_mode=EXPORT_MODE,
                export_force_sampling=True, export_frame_step=1, export_anim_slide_to_zero=True,
                export_optimize_animation_size=True, export_reset_pose_bones=True, export_def_bones=False,
                export_extras=True, export_skins=True, export_yup=True, use_selection=False, export_apply=True,
                export_image_format="WEBP", export_image_quality=IMAGE_QUALITY,   # PNG textures were 90% of the file; WebP keeps the alpha (hair / brows)
                export_anim_single_armature=True, export_bake_animation=False)
    args = {k: v for k, v in want.items() if k in props}
    dropped = sorted(set(want) - set(args))
    if dropped:
        print("  (exporter options not in this Blender, skipped):", ", ".join(dropped))
    ad = rig.animation_data_create(); ad.action = None
    reset_pose(rig)
    # only the coach: the rig + everything parented under it (props / helpers in the scene stay out)
    # the coach = the rig + its VISIBLE children. The rig itself is hidden in trainer_base_v1.blend, and a hidden
    # object cannot be selected (it would silently drop out → a glb with 0 animations) → unhide the RIG only, for
    # the export. Hidden children (the old placeholder body: Elbow_L, Foot_L, …, render off) stay out.
    keep = {rig} | {o for o in rig.children_recursive if not o.hide_get() and not o.hide_render}
    hidden = [rig] if rig.hide_get() else []
    for o in hidden:
        o.hide_set(False)
    try:
        for o in bpy.context.view_layer.objects:
            o.select_set(o in keep)
        bpy.context.view_layer.objects.active = rig
        if "use_selection" in props:
            args["use_selection"] = True
        bpy.ops.export_scene.gltf(**args)
    finally:
        for o in hidden:
            o.hide_set(True)
    print(f"  GLB → {path}")
    try:   # the constant-at-rest channels out (the exporter writes TRS for every node of every clip): same poses, ~1/3 the size
        import importlib.util as _u
        _sp = _u.spec_from_file_location("glb_slim", os.path.join(os.path.dirname(os.path.abspath(__file__)), "glb_slim.py"))
        _gs = _u.module_from_spec(_sp); _sp.loader.exec_module(_gs)
        _j, _b = _gs.read_glb(path); _j, _b, _k, _d = _gs.slim(_j, _b); _gs.write_glb(path, _j, _b)
        print(f"  slimmed: {_d} constant channels out, {_k} kept, {os.path.getsize(path) / 1e6:.2f} MB")
    except Exception as e:
        print("  (glb_slim skipped:", e, ")")
    if EVENTS_JSON:
        with open(os.path.splitext(path)[0] + ".events.json", "w", encoding="utf-8") as fh:
            gl = lambda v: [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]
            json.dump({"rig": RIG_NAME, "fps": FPS,
                       "sides": {s: BONES[f"thigh_{s}"].rsplit("_", 1)[1] for s in ("L", "R")},   # coach's side → bone / mesh suffix
                       "axes": {"left": gl(FRAME["pitch"]), "forward": gl(FRAME["forward"]), "up": gl(FRAME["yaw"])},
                       "crutch_len": CRUTCH_LEN,
                       "actions": meta}, fh, ensure_ascii=False, indent=1)
        print(f"  events → {os.path.splitext(path)[0]}.events.json")

# =============================================================================================
# 12. Main
# =============================================================================================
def _cli():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    global ONLY, PUSH_TO_NLA, EXPORT_GLB, GLB_PATH, PRINT_BONES, BUILD_VARIANTS, FIX_FACE_PARENT, FIX_WEIGHTS, PREVIEW_VARIANTS, FIX_BODY
    save = dry = False
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--only": ONLY = argv[i + 1].split(","); i += 1
        elif a == "--nla": PUSH_TO_NLA = True
        elif a == "--export": EXPORT_GLB = True; GLB_PATH = argv[i + 1]; i += 1
        elif a == "--variants": BUILD_VARIANTS = True
        elif a == "--bones": PRINT_BONES = True
        elif a == "--fix-face": FIX_FACE_PARENT = True
        elif a == "--fix-weights": FIX_WEIGHTS = True
        elif a == "--preview": PREVIEW_VARIANTS = True
        elif a == "--fix-body": FIX_BODY = True
        elif a == "--save": save = True
        elif a == "--dry": dry = True
        i += 1
    return save, dry

def main():
    save, dry = _cli()
    REPORT["missing"].clear(); REPORT["clamped"].clear(); REPORT["warnings"].clear(); REPORT["qa"] = []
    rig = get_rig()
    if not APP_GHOSTS:
        raise RuntimeError("APP_GHOSTS is empty — run: node blender/sync_from_app.mjs")
    bpy.context.scene.render.fps = FPS
    if PRINT_BONES:
        print_bones(rig)
    calibrate(rig)
    if FIX_FACE_PARENT:
        fix_face_parenting(rig)
    if FIX_WEIGHTS:
        fix_skin_weights(rig)
    if FIX_BODY:
        fix_joint_caps(rig); fix_proportions(rig); fix_look(rig)
    if PREVIEW_VARIANTS:
        add_crutches(rig)
    for k, ex in EXERCISES.items():                       # the dictionary itself is checked first
        if ex["source"] == "app" and ex["profile"] not in APP_GHOSTS:
            REPORT["warnings"].append(f"{k}: profile '{ex['profile']}' is not in APP_GHOSTS (sync from the app)")
    if dry:
        print("dry run — nothing built"); return
    print(f"\n=== building ({'all' if ONLY is None else ', '.join(ONLY)}) ===")
    actions, meta = [], {}
    jobs = [(k, ex, None, None) for k, ex in EXERCISES.items() if (ONLY is None or k in ONLY)
            and not (ex["source"] == "app" and ex["profile"] not in APP_GHOSTS)]
    if BUILD_VARIANTS:
        jobs += [(k, EXERCISES[k], v, f"{ACTION_PREFIX}{k}__{tag}") for k, tag, v in VARIANTS if k in EXERCISES and (ONLY is None or k in ONLY)]
    if PREVIEW_VARIANTS:
        have = {n for *_, n in jobs}
        jobs += [(k, EXERCISES[k], v, f"{ACTION_PREFIX}{k}__{tag}") for k, tag, v in preview_variants()
                 if (ONLY is None or k in ONLY) and f"{ACTION_PREFIX}{k}__{tag}" not in have]
    for k, ex, var, name in jobs:
        try:
            act, m = build_action(rig, k, ex, var, name)
            actions.append(act); meta[act.name] = m
        except Exception as e:                            # one bad exercise never stops the rest
            REPORT["warnings"].append(f"{k}: FAILED — {e!r}")
            reset_pose(rig)
    if PUSH_TO_NLA or (EXPORT_GLB and EXPORT_MODE == "NLA_TRACKS"):
        push_to_nla(rig, actions)
    if EXPORT_GLB:
        export_glb(rig, GLB_PATH, meta)
    print("\n=== report ===")
    print(f"  actions: {len(actions)}  (fake user on all)")
    print("  missing bones:", ", ".join(sorted(REPORT["missing"])) or "none")
    for k, c in REPORT["clamped"].items():
        print(f"  clamped (safety range) {k}: " + ", ".join(f"{d} {v[0]:.0f}..{v[1]:.0f} → [{v[2]},{v[3]}]" for d, v in sorted(c.items())))
    for w in REPORT["warnings"]:
        print("  ⚠", w)
    for q in REPORT.get("qa", []):
        print("  QA", q)
    print("  QA flagged:", len(REPORT.get("qa", [])))
    if save:
        bpy.ops.wm.save_mainfile()
        print("  saved", bpy.data.filepath)

if __name__ == "__main__":
    main()
