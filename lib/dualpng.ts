/**
 * Dual-background PNG: solve the alpha-compositing inverse problem.
 *
 *   Displayed = alpha * fg + (1 - alpha) * bg
 *     bg=0 (black) -> A = alpha * fg
 *     bg=1 (white) -> B = alpha * fg + (1 - alpha)
 *   => alpha = 1 + A - B ,  fg = A / alpha
 *
 * Requires A <= B per pixel, guaranteed by the range remapping below.
 * Pure math on typed arrays — no DOM, so it runs in tests too.
 */

export const EPS = 1e-6;

export type Tone = {
  brightness: number;
  contrast: number;
  gamma: number;
  autoContrast: boolean;
};

export type Settings = {
  darkMax: number;
  lightMin: number;
  a: Tone;
  b: Tone;
};

export const DEFAULTS: Settings = {
  darkMax: 0.45,
  lightMin: 0.55,
  a: { brightness: 0, contrast: 1, gamma: 1, autoContrast: false },
  b: { brightness: 0, contrast: 1, gamma: 1, autoContrast: false },
};

/** RGBA bytes -> Rec.709 luminance in [0,1]. Ignores the source alpha channel
 *  (inputs are pre-flattened onto white before they get here). */
export function toLuminance(rgba: Uint8ClampedArray): Float32Array {
  const n = rgba.length / 4;
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    y[i] = (0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2]) / 255;
  }
  return y;
}

function percentile(y: Float32Array, p: number): number {
  const s = Float32Array.from(y).sort();
  return s[Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))))];
}

/** Brightness / contrast / gamma / optional percentile stretch. Always clipped. */
export function applyTone(src: Float32Array, t: Tone): Float32Array {
  const y = Float32Array.from(src);
  if (t.autoContrast) {
    const lo = percentile(y, 1);
    const hi = percentile(y, 99);
    if (hi - lo > 1e-4) {
      for (let i = 0; i < y.length; i++) {
        y[i] = Math.min(1, Math.max(0, (y[i] - lo) / (hi - lo)));
      }
    }
  }
  const invGamma = 1 / Math.max(t.gamma, EPS);
  for (let i = 0; i < y.length; i++) {
    let v = (y[i] - 0.5) * t.contrast + 0.5 + t.brightness;
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    if (t.gamma !== 1) v = Math.pow(v, invGamma);
    y[i] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
  return y;
}

export function remap(y: Float32Array, lo: number, hi: number): Float32Array {
  const out = new Float32Array(y.length);
  for (let i = 0; i < y.length; i++) out[i] = lo + y[i] * (hi - lo);
  return out;
}

/** Image seen on BLACK -> squeezed into [0, darkMax]. */
export function prepareDark(lum: Float32Array, darkMax: number, tone: Tone): Float32Array {
  return remap(applyTone(lum, tone), 0, darkMax);
}

/** Image seen on WHITE -> squeezed into [lightMin, 1]. */
export function prepareLight(lum: Float32Array, lightMin: number, tone: Tone): Float32Array {
  return remap(applyTone(lum, tone), lightMin, 1);
}

/** Target luminances (A on black, B on white) -> RGBA bytes. */
export function solveRgba(a: Float32Array, b: Float32Array): Uint8ClampedArray {
  if (a.length !== b.length) throw new Error(`length mismatch: ${a.length} vs ${b.length}`);
  const out = new Uint8ClampedArray(a.length * 4);
  for (let i = 0; i < a.length; i++) {
    const alpha = Math.min(1, Math.max(EPS, 1 + a[i] - b[i]));
    // Quantise alpha first, then solve fg against the *stored* alpha so the
    // round-trip survives the 8-bit write.
    const alphaU8 = Math.round(alpha * 255);
    const alphaQ = Math.max(alphaU8 / 255, EPS);
    const fg = Math.round(Math.min(1, Math.max(0, a[i] / alphaQ)) * 255);
    const j = i * 4;
    out[j] = out[j + 1] = out[j + 2] = fg;
    out[j + 3] = alphaU8;
  }
  return out;
}

/** Real alpha compositing of RGBA bytes over a flat background (0=black, 1=white). */
export function composite(rgba: Uint8ClampedArray, bg: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3] / 255;
    const v = Math.round((alpha * (rgba[i] / 255) + (1 - alpha) * bg) * 255);
    out[i] = out[i + 1] = out[i + 2] = v;
    out[i + 3] = 255;
  }
  return out;
}

export type Stats = {
  maeBlack: number;
  maeWhite: number;
  maxBlack: number;
  maxWhite: number;
  alphaMin: number;
  alphaMax: number;
};

/** MAE / max error of the composited result vs the prepared targets, in 0..1. */
export function roundtripError(
  rgba: Uint8ClampedArray,
  a: Float32Array,
  b: Float32Array,
): Stats {
  const black = composite(rgba, 0);
  const white = composite(rgba, 1);
  let sb = 0, sw = 0, mb = 0, mw = 0, aMin = 1, aMax = 0;
  for (let i = 0; i < a.length; i++) {
    const db = Math.abs(black[i * 4] / 255 - a[i]);
    const dw = Math.abs(white[i * 4] / 255 - b[i]);
    sb += db; sw += dw;
    if (db > mb) mb = db;
    if (dw > mw) mw = dw;
    const al = rgba[i * 4 + 3] / 255;
    if (al < aMin) aMin = al;
    if (al > aMax) aMax = al;
  }
  return {
    maeBlack: sb / a.length,
    maeWhite: sw / a.length,
    maxBlack: mb,
    maxWhite: mw,
    alphaMin: aMin,
    alphaMax: aMax,
  };
}
