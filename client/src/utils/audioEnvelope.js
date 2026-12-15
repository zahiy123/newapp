// The soundtrack of a video FILE → its loudness envelope (100 values a second), for the two-phone sync (engine/game/
// audioSync.js). The browser decodes the file's audio at 8 kHz mono (an OfflineAudioContext resamples while decoding);
// nothing leaves the device. A very large file (over ~1.8 GB) cannot be read whole — the analysis then asks for the
// lag by hand.
import { envelope, onsets } from '../engine/game/audioSync';

export const MAX_AUDIO_FILE = 1.8 * 1024 * 1024 * 1024;

export async function videoOnsets(file, hz = 100) {
  if (!file) throw new Error('לא נבחר קובץ');
  if (file.size > MAX_AUDIO_FILE) throw new Error('הקובץ גדול מדי לקריאת הקול בדפדפן — הזן את ההפרש בין הסרטונים ידנית');
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Ctx) throw new Error('הדפדפן לא תומך בפענוח קול');
  const buf = await file.arrayBuffer();
  const ctx = new Ctx(1, 8000, 8000);
  let audio;
  try { audio = await ctx.decodeAudioData(buf); } catch { throw new Error('לא הצלחתי לקרוא את הקול מהסרטון (אין פס קול / פורמט לא נתמך)'); }
  // mono: the mean of the channels
  const n = audio.length; const ch = audio.numberOfChannels;
  const mono = new Float32Array(n);
  for (let c = 0; c < ch; c++) { const d = audio.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / ch; }
  return { onsets: onsets(envelope(mono, audio.sampleRate, hz)), durationS: audio.duration };
}
