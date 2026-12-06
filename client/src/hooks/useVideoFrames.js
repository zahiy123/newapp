import { useState, useRef, useCallback } from 'react';

const FRAME_INTERVAL = 2; // seconds between frames
const BATCH_SIZE = 10;
const CANVAS_WIDTH = 640;
const JPEG_QUALITY = 0.7;
const SEEK_TIMEOUT_MS = 3000;   // a seek that never completes is skipped — the analysis never stalls on one frame

// The frames of an uploaded game video, batch by batch. ONE video element per file (owner 2026-12-06: the old code
// opened the whole file again for every batch of 10 — 231 batches of a full game piled up in memory and the
// progress stalled); a seek that hangs is skipped after 3 s.
export function useVideoFrames() {
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [totalFrames, setTotalFrames] = useState(0);
  const [extracting, setExtracting] = useState(false);
  const abortRef = useRef(false);
  const vidRef = useRef(null);          // { file, video, url, canvas, ctx }

  const abort = useCallback(() => {
    abortRef.current = true;
  }, []);

  const release = useCallback(() => {
    const v = vidRef.current;
    if (v) { v.video.removeAttribute('src'); v.video.load(); URL.revokeObjectURL(v.url); vidRef.current = null; }
  }, []);

  // the file's video element, loaded once
  const ensureVideo = useCallback((file) => new Promise((resolve, reject) => {
    if (vidRef.current?.file === file && vidRef.current.video.readyState >= 1) { resolve(vidRef.current); return; }
    release();
    const video = document.createElement('video');
    video.preload = 'auto'; video.muted = true; video.playsInline = true;
    const url = URL.createObjectURL(file);
    video.onloadedmetadata = () => {
      const canvas = document.createElement('canvas');
      const scale = CANVAS_WIDTH / video.videoWidth;
      canvas.width = CANVAS_WIDTH; canvas.height = Math.round(video.videoHeight * scale);
      vidRef.current = { file, video, url, canvas, ctx: canvas.getContext('2d') };
      setDuration(video.duration);
      setTotalFrames(Math.floor(video.duration / FRAME_INTERVAL));
      resolve(vidRef.current);
    };
    video.onerror = () => reject(new Error('Failed to load video. Format may not be supported.'));
    video.src = url;
  }), [release]);

  const seek = (video, t) => new Promise((resolve) => {
    let done = false;
    const finish = (ok) => { if (!done) { done = true; video.onseeked = null; resolve(ok); } };
    video.onseeked = () => finish(true);
    setTimeout(() => finish(false), SEEK_TIMEOUT_MS);
    video.currentTime = t;
  });

  const extractBatch = useCallback(async (file, batchIndex) => {
    const v = await ensureVideo(file);
    const total = Math.floor(v.video.duration / FRAME_INTERVAL);
    const startFrame = batchIndex * BATCH_SIZE;
    const endFrame = Math.min(startFrame + BATCH_SIZE, total);
    if (startFrame >= total) return { frames: [], done: true };
    const frames = [];
    for (let f = startFrame; f < endFrame; f++) {
      if (abortRef.current) return { frames, done: true, aborted: true };
      const timestamp = f * FRAME_INTERVAL;
      if (!(await seek(v.video, timestamp))) continue;            // a stuck seek → the next frame
      v.ctx.drawImage(v.video, 0, 0, v.canvas.width, v.canvas.height);
      frames.push({ data: v.canvas.toDataURL('image/jpeg', JPEG_QUALITY).split(',')[1], timestamp });
      setProgress(Math.min(100, ((f + 1) / Math.max(1, total)) * 100));
    }
    return { frames, done: endFrame >= total };
  }, [ensureVideo]);

  const getTotalBatches = useCallback(async (file) => {
    const v = await ensureVideo(file);
    const total = Math.floor(v.video.duration / FRAME_INTERVAL);
    return { totalBatches: Math.ceil(total / BATCH_SIZE), duration: v.video.duration, totalFrames: total };
  }, [ensureVideo]);

  const reset = useCallback(() => {
    setProgress(0);
    setDuration(0);
    setTotalFrames(0);
    setExtracting(false);
    abortRef.current = false;
  }, []);

  return {
    extractBatch,
    getTotalBatches,
    release,
    progress,
    duration,
    totalFrames,
    extracting,
    setExtracting,
    abort,
    reset,
  };
}
