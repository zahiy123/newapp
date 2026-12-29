"""Composes the RGBA demo frames (blender/render_demo.py) onto the clean studio backdrop and encodes a looping H.264 mp4.
  python coach_demo/encode.py <frames dir> <out.mp4>"""
import sys, os, glob, subprocess
from PIL import Image
import imageio_ffmpeg

src, out = sys.argv[1], sys.argv[2]
frames = sorted(glob.glob(os.path.join(src, "f_*.png")))
w, h = Image.open(frames[0]).size
bg = Image.new("RGB", (w, h)); px = bg.load()
for y in range(h):
    t = y / h
    for x in range(w): px[x, y] = (int(238 - 14 * t), int(240 - 13 * t), int(243 - 11 * t))
tmp = os.path.join(src, "c"); os.makedirs(tmp, exist_ok=True)
for i, f in enumerate(frames):
    im = Image.open(f).convert("RGBA"); o = bg.copy(); o.paste(im, (0, 0), im); o.save(os.path.join(tmp, f"{i:04d}.png"))
subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-framerate", "30", "-i", os.path.join(tmp, "%04d.png"),
                "-c:v", "libx264", "-preset", "slow", "-crf", "21", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], check=True)
print(out, len(frames), "frames", round(os.path.getsize(out) / 1024), "KB")
