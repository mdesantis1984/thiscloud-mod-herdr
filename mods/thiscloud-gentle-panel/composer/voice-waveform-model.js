export const VOICE_WAVEFORM_STYLE_STORAGE_KEY = "thiscloud.composer.voiceWaveformStyle.v1";
export const VOICE_WAVEFORM_STYLES = ["spectrum", "ribbon", "aurora"];
export const DEFAULT_VOICE_WAVEFORM_STYLE = "spectrum";

export const VOICE_WAVEFORM_STYLE_OPTIONS = [
  { id: "spectrum", label: "Spectrum Glow (C)", description: "Barras verticales luminosas por banda de frecuencia" },
  { id: "ribbon", label: "Neon Ribbon (A)", description: "Onda continua orgánica con brillo neón en 3 capas" },
  { id: "aurora", label: "Aurora Doble (B)", description: "Doble onda entrelazada estilo aurora sobre el borde" },
];

export const VOICE_BAND_COUNT = 8;

export function normalizeVoiceWaveformStyle(value) {
  if (typeof value !== "string") return DEFAULT_VOICE_WAVEFORM_STYLE;
  const clean = value.trim().toLowerCase();
  return VOICE_WAVEFORM_STYLES.includes(clean) ? clean : DEFAULT_VOICE_WAVEFORM_STYLE;
}

export function loadVoiceWaveformStyle(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(VOICE_WAVEFORM_STYLE_STORAGE_KEY);
    return normalizeVoiceWaveformStyle(raw);
  } catch {
    return DEFAULT_VOICE_WAVEFORM_STYLE;
  }
}

export function saveVoiceWaveformStyle(style, storage = globalThis.localStorage) {
  const normalized = normalizeVoiceWaveformStyle(style);
  try {
    storage?.setItem?.(VOICE_WAVEFORM_STYLE_STORAGE_KEY, normalized);
  } catch {
    // Ignore unavailable storage.
  }
  return normalized;
}

function clamp01(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Converts a raw linear FFT band RMS value (`pcmBands` in `PI Voice To Text`, where
 * normal human speech lives around `0.002..0.06` per band) into a vivid perceptual
 * `0..1` display energy using logarithmic dB mapping (`-52 dB .. -14 dB`) with optional
 * adaptive gain headroom so quiet mics still produce rich, expressive waveforms while
 * true silence stays calm near zero.
 */
export function perceptualBandEnergy(rawValue, agcPeak = 0.045) {
  const v = clamp01(rawValue);
  if (v < 0.0012) return 0;
  // Adaptive normalization against recent speaking peak (floored so room noise never explodes)
  const refPeak = Math.max(0.022, Math.min(0.45, Number.isFinite(agcPeak) ? agcPeak : 0.045));
  const scaled = Math.min(1, v / refPeak);
  // Logarithmic perceptual curve (dB-like): maps quiet speech harmonics up cleanly
  const db = 20 * Math.log10(Math.max(1e-4, v));
  const dbNorm = clamp01((db - -54) / (-14 - -54));
  const agcNorm = Math.pow(scaled, 0.58);
  return clamp01(Math.max(dbNorm * 0.92, agcNorm * 0.96));
}

/**
 * Normalizes any incoming FFT band array or scalar level into a clean 8-band `0..1` vector.
 */
export function normalizeAudioBands(bands, fallbackLevel = 0) {
  if (Array.isArray(bands) && bands.length > 0) {
    const out = [];
    for (let i = 0; i < VOICE_BAND_COUNT; i += 1) {
      const srcIdx = Math.min(bands.length - 1, Math.floor((i * bands.length) / VOICE_BAND_COUNT));
      out.push(clamp01(bands[srcIdx]));
    }
    return out;
  }
  const lvl = clamp01(fallbackLevel);
  if (lvl <= 0) return new Array(VOICE_BAND_COUNT).fill(0);
  const weights = [0.65, 0.85, 1.0, 0.96, 0.88, 0.78, 0.64, 0.5];
  return weights.map((w) => clamp01(lvl * w));
}

/**
 * Applies perceptual speech boost + fast-attack / silky-release smoothing per band and
 * updates the adaptive AGC peak envelope.
 */
export function smoothAudioBands(
  prevBands,
  nextRawBands,
  { attack = 0.72, release = 0.24, agcPeak = 0.045, alreadyPerceptual = false } = {},
) {
  const prev = normalizeAudioBands(prevBands, 0);
  const rawNext = normalizeAudioBands(nextRawBands, 0);
  const next = alreadyPerceptual
    ? rawNext
    : rawNext.map((v) => perceptualBandEnergy(v, agcPeak));
  return next.map((target, idx) => {
    const cur = prev[idx] ?? 0;
    const alpha = target >= cur ? attack : release;
    const val = cur + (target - cur) * alpha;
    return val < 0.008 ? 0 : clamp01(val);
  });
}

/**
 * Tracks a slow-decaying running speaking peak for adaptive mic gain (AGC).
 */
export function updateVoiceAgcPeak(prevPeak, rawBands) {
  const base = Number.isFinite(prevPeak) && prevPeak > 0 ? prevPeak : 0.045;
  const arr = normalizeAudioBands(rawBands, 0);
  const frameMax = Math.max(...arr);
  const decayed = Math.max(0.025, base * 0.985);
  return frameMax > decayed ? frameMax * 0.85 + decayed * 0.15 : decayed;
}

/**
 * Expands 8 real FFT frequency bands (`0..8000 Hz`) into `barCount` densely packed,
 * organically animated bar energies (`0..1`) for the Spectrum Glow (C) visualizer.
 * Uses a natural center-weighted mirror-harmonic spread so the full composer width dances
 * cleanly when speaking (bass in full rich peaks, treble in agile outer sparkles).
 */
export function expandSpectrumBars(bands, barCount = 56, phase = 0, { recording = true } = {}) {
  const count = Math.max(12, Math.floor(barCount));
  const src = normalizeAudioBands(bands, 0);
  const maxBand = Math.max(...src);
  const out = [];

  for (let i = 0; i < count; i += 1) {
    const u = count > 1 ? i / (count - 1) : 0.5;
    // Soft bell taper at outer 8% edges so the strip melts smoothly into the composer edges
    const edgeTaper = 0.22 + 0.78 * Math.pow(Math.sin(u * Math.PI), 0.42);
    // Map bass (bands 0-2) toward left-center, mids (2-5) across center, treble (5-7) right + subtle harmonic bounce
    const pos = u * (src.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(src.length - 1, lo + 1);
    const frac = pos - lo;
    const directBand = src[lo] * (1 - frac) + src[hi] * frac;
    // Mirror band adds balanced visual liveliness so high-voice or low-voice both light up the whole bar
    const mirrorPos = (1 - Math.abs(u * 2 - 1)) * (src.length - 1);
    const mLo = Math.floor(mirrorPos);
    const mHi = Math.min(src.length - 1, mLo + 1);
    const mirrorBand = src[mLo] * (1 - (mirrorPos - mLo)) + src[mHi] * (mirrorPos - mLo);
    const combined = Math.max(directBand, mirrorBand * 0.78, maxBand * 0.34);

    // Subtle harmonic ripple modulated by actual voice energy (stays calm when silent!)
    const voiceRipple = 0.78 + 0.28 * Math.sin(phase * 2.4 + i * 0.62) + 0.14 * Math.cos(phase * 3.7 - i * 1.15);
    const speechHeight = clamp01(combined * voiceRipple) * edgeTaper;

    // Gentle minimal breathing floor while mic is live & waiting between words
    const quietFloor = recording
      ? (0.09 + 0.05 * Math.sin(phase * 1.3 + u * Math.PI * 6)) * edgeTaper
      : (0.05 + 0.03 * Math.sin(phase * 2.1 + u * Math.PI * 4)) * edgeTaper;

    out.push(clamp01(Math.max(quietFloor, speechHeight)));
  }
  return out;
}

/**
 * Computes smooth organic wave sample coordinates `(x, y)` for Neon Ribbon (A) and
 * Aurora Doble (B) modulated by the 8 real FFT frequency bands across the exact strip width.
 */
export function buildWaveSamplePoints(
  bands,
  {
    width = 620,
    height = 34,
    points = 44,
    phase = 0,
    phaseShift = 0,
    bandBias = "balanced",
    recording = true,
  } = {},
) {
  const src = normalizeAudioBands(bands, 0);
  const bass = (src[0] + src[1]) / 2;
  const mids = (src[2] + src[3] + src[4]) / 3;
  const treble = (src[5] + src[6] + src[7]) / 3;
  const totalEnergy = Math.max(bass, mids, treble);

  const count = Math.max(12, Math.floor(points));
  const midY = height * 0.54;
  const maxAmp = height * 0.44;
  const coords = [];

  for (let i = 0; i < count; i += 1) {
    const u = i / (count - 1);
    const x = u * width;
    const env = Math.pow(Math.sin(u * Math.PI), 0.75);
    const pos = u * (src.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(src.length - 1, lo + 1);
    const localBand = src[lo] * (1 - (pos - lo)) + src[hi] * (pos - lo);

    let wave;
    if (bandBias === "treble") {
      const amp = Math.max(recording ? 0.14 : 0.07, treble * 0.78 + localBand * 0.52 + totalEnergy * 0.25);
      wave = (
        Math.sin(u * Math.PI * 6.5 - phase * 2.0 + phaseShift) * 0.58
        + Math.sin(u * Math.PI * 11.5 + phase * 2.6 + phaseShift) * 0.42
      ) * amp;
    } else if (bandBias === "bass") {
      const amp = Math.max(recording ? 0.16 : 0.08, bass * 0.65 + mids * 0.58 + totalEnergy * 0.3);
      wave = (
        Math.sin(u * Math.PI * 3.5 + phase * 1.4 + phaseShift) * 0.64
        + Math.sin(u * Math.PI * 6.2 - phase * 1.8 + phaseShift) * 0.36
      ) * amp;
    } else {
      const amp = Math.max(recording ? 0.14 : 0.07, Math.max(totalEnergy * 0.72, localBand));
      const lowCarrier = Math.sin(u * Math.PI * 4.2 + phase * 1.5 + phaseShift);
      const midCarrier = Math.sin(u * Math.PI * 8.4 - phase * 2.2 + phaseShift * 1.3);
      const hiCarrier = Math.sin(u * Math.PI * 13.5 + phase * 3.0 + phaseShift);
      wave = (lowCarrier * (0.45 + 0.3 * (1 - u)) + midCarrier * 0.35 + hiCarrier * (0.14 + 0.26 * u)) * amp;
    }

    const y = Math.max(2.5, Math.min(height - 2.5, midY - wave * maxAmp * env));
    coords.push({ x, y });
  }
  return coords;
}
