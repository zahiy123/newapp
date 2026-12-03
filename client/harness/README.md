# The assistant-referee harness (end to end, no login)

The real `AmputeeRefereeScreen` built exactly like the app, a game video as the camera, Chromium driven by Playwright.
Found the four blocking problems fixed in #104 (a black video, the page frozen by int8 models on WebGPU, two
sessions created / run at once) and verified #105.

1. A game segment as a camera file (YUV4MPEG2, 640×360, 15 fps) — e.g. `C:/rfdetr_work/game1_12min.y4m`
   (made with OpenCV from the owner's game 1, minute 12).
2. `npx vite build --config vite.harness.config.js` then `npx vite preview --config vite.harness.config.js` (port 5288)
3. `node harness/run_referee.mjs --headed` — headed = a real GPU → WebGPU (headless has no GPU adapter):
   setup → 4 calibration taps → 2 shirt taps → the pre-game lock (printed every 5 s) → live (the ball / crutch lines
   every 3 s) + screenshots in C:/rfdetr_work. `node harness/gpu_check.mjs` = is there a WebGPU adapter.
