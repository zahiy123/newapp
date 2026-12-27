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
from mathutils import Quaternion, Vector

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
    })

# Safety: anatomical range per DOF (degrees). Values outside are CLAMPED and reported.
SAFE = {
    "trunk_lean": (-30, 95), "spine_flex": (-30, 60), "spine_twist": (-60, 60), "side_bend": (-40, 40),
    "neck_flex": (-40, 45), "root_pitch": (-120, 120), "root_yaw": (-180, 180),
    "hip_flex": (-35, 130), "hip_abd": (-20, 60), "knee_flex": (0, 155), "ankle_dorsi": (-50, 45),
    "shoulder_flex": (-60, 180), "shoulder_abd": (-15, 180), "elbow_flex": (0, 150), "elbow_lat": (0, 150),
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
    "shadowKick":     dict(he="בעיטה בצל", group="sport", in_app=True, source="app", profile="footballKick"),
    "shadowPass":     dict(he="מסירה בצל", group="sport", in_app=True, source="app", profile="shadowPass"),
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

def calibrate(rig):
    """Measure the body's axes from the rest pose (no assumptions about the export axes)."""
    B = rig.data.bones
    BONES.clear(); BONES.update(BONES_RAW)
    def head(role): return B[BONES[role]].head_local.copy() if BONES.get(role) in B else None
    upv = Vector((0, 0, 1))
    if head("pelvis") and head("head"):
        upv = (head("head") - head("pelvis")).normalized()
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
    floor = min((B[BONES[r]].tail_local.z, B[BONES[r]].head_local.z) for r in ("foot_L", "foot_R") if BONES.get(r) in B)
    FRAME["floor"] = min(floor)
    FRAME["unit"] = (B[BONES["thigh_L"]].length / 0.9) if BONES.get("thigh_L") in B else 0.456   # app body unit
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
        if dof.startswith("_") or dof in ("root_x", "root_z", "root_y"):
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
        q = Quaternion()
        for plane in ("pitch", "roll", "yaw"):                 # flex first, then abduction, then twist
            for p, deg in rot.get(role, []):
                if p == plane:
                    q = Quaternion(R @ FRAME[plane], math.radians(deg)) @ q
        e = q.to_euler("XYZ", prev_eulers[role]) if role in prev_eulers else q.to_euler("XYZ")
        pb.rotation_euler = e
        prev_eulers[role] = e.copy()
    root = pbone(rig, "root")
    if root is not None:
        off = Vector((0, 0, 0))
        off += FRAME["pitch"] * d.get("root_x", 0)
        off += FRAME["yaw"] * d.get("root_z", 0) * FRAME["unit"]
        root.location = rig.data.bones[root.name].matrix_local.to_3x3().transposed() @ off

def _p(rig, role, end="tail"):
    pb = pbone(rig, role)
    return getattr(pb, end).copy() if pb else None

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
    lift = d.pop("root_z", 0) * FRAME["unit"]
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
        f = lambda: (_p(rig, *hand).z - (PAD["elbow"] if forearm else PAD["hand"])) - (_p(rig, "foot_L", "tail").z - PAD["toe"])
        _bisect(rig, d, prev, ex_key, set_pitch, f, 40, 100)
        _ground(rig, [(hand[0], hand[1], PAD["elbow"] if forearm else PAD["hand"]), ("foot_L", "tail", PAD["toe"])])
        return
    if d.pop("_supine", False):
        def set_pitch(dd, p):
            dd["root_pitch"] = p
        f = lambda: (_p(rig, "upperarm_L", "head").z - PAD["back"]) - _p(rig, "foot_L", "head").z
        _bisect(rig, d, prev, ex_key, set_pitch, f, -40, -120)
        _ground(rig, [("upperarm_L", "head", PAD["back"]), ("foot_L", "head", PAD["sole"]), ("foot_L", "tail", PAD["toe"])])
        return
    ik = d.pop("_ik_back", None)
    support = d.pop("_support", None)
    apply_dofs(rig, d, prev, ex_key)
    if ik:                                            # lunge: plant the back foot behind, on the toes
        F = ik["front"]; Bk = "R" if F == "L" else "L"
        bpy.context.view_layer.update()
        hip = _p(rig, f"thigh_{Bk}", "head"); ankleF = _p(rig, f"foot_{F}", "head")
        L1 = rig.data.bones[BONES[f"thigh_{Bk}"]].length; L2 = rig.data.bones[BONES[f"shin_{Bk}"]].length
        back = FRAME["roll"]; upv = FRAME["yaw"]
        target = ankleF + back * (1.35 * FRAME["unit"]) + upv * (0.08 * FRAME["unit"])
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
        feet = [(f"foot_{F}", "head", PAD["sole"]), (f"foot_{F}", "tail", PAD["toe"])]
    elif support:
        feet = [(f"foot_{support}", "head", PAD["sole"]), (f"foot_{support}", "tail", PAD["toe"])]
    else:
        feet = [(f"foot_{s}", e, PAD["sole"] if e == "head" else PAD["toe"]) for s in ("L", "R") for e in ("head", "tail")]
    _ground(rig, feet, lift)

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
        if k == "_support": out[k] = _other(v)
        elif k == "_ik_back": out[k] = {**v, "front": _other(v["front"])}
        elif k.endswith("_L"): out[k[:-2] + "_R"] = v
        elif k.endswith("_R"): out[k[:-2] + "_L"] = v
        elif k in ("spine_twist", "side_bend", "root_yaw", "root_x"): out[k] = -v
        else: out[k] = v
    return out

def pose_at(ex_key, ex, t, var):
    if ex["source"] == "app":
        g = APP_GHOSTS[ex["profile"]]
        a = ghost_angles_at(g, t, var.get("range", 1.0))
        d = dofs_from_app(ex, g, a, t)
    else:
        d = ex["dof_fn"](t)
        if var.get("range", 1.0) != 1.0:
            rest = ex["dof_fn"](0.0)
            d = {k: rest.get(k, 0) + (v - rest.get(k, 0)) * var["range"] for k, v in d.items()}
    return mirror_dofs(d) if var.get("mirror") else d

def exercise_meta(ex):
    if ex["source"] == "app":
        g = APP_GHOSTS[ex["profile"]]
        kind = {"reps": "reps", "hold": "hold", "cyclic": "cyclic", "strike": "strike"}.get(ex.get("kind") or APP_KIND.get(ex["profile"]), "reps")
        return kind, g["periodMs"] / 1000.0, g
    return ex.get("kind", "reps"), ex["period_s"], None

APP_KIND = globals().get("APP_KIND_SYNC", {})  # profile → kind (reps / hold / cyclic / strike), from the sync

UNILATERAL = {"lunge", "singleLegSquat", "singleLegLunge", "kneeUpBalance", "shadowKick", "shadowPass", "quadStretch", "shadowStroke"}

def _clip_support(ex, g, kind, var):
    """The leg that carries the body in this clip (None = both / alternating)."""
    side = None
    if g and g.get("base") == "lunge":
        side = LUNGE_FRONT
    elif g and g.get("base") == "stride" and not g.get("alternate"):
        side = _other(STRIKE_SIDE) if kind == "strike" else SINGLE_LEG_SUPPORT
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
        if k in UNILATERAL:
            out.append((k, "mirror", dict(mirror=True)))
        if kind == "reps":
            out.append((k, "partial", dict(range=0.5)))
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
    samples, prev = [], {}
    fr = list(range(0, frames + 1, SAMPLE_EVERY))
    if fr[-1] != frames:
        fr.append(frames)
    for f in fr:
        reset_pose(rig)
        t = (f / frames) if kind != "hold" else 0.0
        d = pose_at(ex_key, ex, t, var)
        solve_pose(rig, ex_key, ex, d, prev)
        samples.append((f, {r: (tuple(pb.rotation_euler), tuple(pb.location)) for r in BONES if (pb := pbone(rig, r))}))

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
                 "support": _clip_support(ex, g, kind, var)}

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
                export_optimize_animation_size=False, export_reset_pose_bones=True, export_def_bones=False,
                export_extras=True, export_skins=True, export_yup=True, use_selection=False,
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
    if EVENTS_JSON:
        with open(os.path.splitext(path)[0] + ".events.json", "w", encoding="utf-8") as fh:
            gl = lambda v: [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]
            json.dump({"rig": RIG_NAME, "fps": FPS,
                       "sides": {s: BONES[f"thigh_{s}"].rsplit("_", 1)[1] for s in ("L", "R")},   # coach's side → bone / mesh suffix
                       "axes": {"left": gl(FRAME["pitch"]), "forward": gl(FRAME["forward"]), "up": gl(FRAME["yaw"])},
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
    REPORT["missing"].clear(); REPORT["clamped"].clear(); REPORT["warnings"].clear()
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
        fix_joint_caps(rig); fix_proportions(rig)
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
    if save:
        bpy.ops.wm.save_mainfile()
        print("  saved", bpy.data.filepath)

if __name__ == "__main__":
    main()
