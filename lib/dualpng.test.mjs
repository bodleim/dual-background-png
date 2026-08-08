import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULTS, composite, prepareDark, prepareLight, remap, roundtripError,
  solveRgba, toLuminance,
} from "./dualpng.ts";

// uint8 quantisation floor is 1/255 ~= 0.0039; allow ~1.5 LSB.
const TOL = 1.5 / 255;

const f32 = (arr) => Float32Array.from(arr);
const fill = (n, v) => f32(new Array(n).fill(v));

function check(a, b) {
  const stats = roundtripError(solveRgba(a, b), a, b);
  assert.ok(stats.maxBlack <= TOL, `black ${stats.maxBlack}`);
  assert.ok(stats.maxWhite <= TOL, `white ${stats.maxWhite}`);
  return stats;
}

test("solid black / white extremes", () => {
  const z = fill(64, 0), o = fill(64, 1);
  const transparent = solveRgba(z, o);
  for (let i = 3; i < transparent.length; i += 4) assert.equal(transparent[i], 0);
  for (const [a, b] of [[z, z], [o, o]]) {
    const rgba = solveRgba(a, b);
    for (let i = 3; i < rgba.length; i += 4) assert.equal(rgba[i], 255);
  }
  check(z, o);
  check(z, z);
});

test("gradient", () => {
  const n = 256;
  const g = f32(Array.from({ length: n }, (_, i) => i / (n - 1)));
  const rev = f32(Array.from(g).reverse());
  check(remap(g, 0, 0.45), remap(rev, 0.55, 1));
});

test("random matrix", () => {
  const n = 20000;
  const a = new Float32Array(n), b = new Float32Array(n);
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < n; i++) { a[i] = rnd() * 0.45; b[i] = 0.55 + rnd() * 0.45; }
  const s = check(a, b);
  assert.ok(s.maeBlack < TOL && s.maeWhite < TOL);
});

test("prepared ranges guarantee A <= B", () => {
  const n = 4096;
  const rgbaA = new Uint8ClampedArray(n * 4), rgbaB = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n * 4; i++) { rgbaA[i] = (i * 37) % 256; rgbaB[i] = (i * 91) % 256; }
  const a = prepareDark(toLuminance(rgbaA), DEFAULTS.darkMax, DEFAULTS.a);
  const b = prepareLight(toLuminance(rgbaB), DEFAULTS.lightMin, DEFAULTS.b);
  for (let i = 0; i < n; i++) assert.ok(a[i] <= b[i], `pixel ${i}: ${a[i]} > ${b[i]}`);
  check(a, b);
});

test("previews show opposite patterns", () => {
  // A: left bright / right dark.  B: left dark / right bright.
  const n = 64;
  const lumA = f32(Array.from({ length: n }, (_, i) => (i < n / 2 ? 1 : 0)));
  const lumB = f32(Array.from({ length: n }, (_, i) => (i < n / 2 ? 0 : 1)));
  const a = prepareDark(lumA, DEFAULTS.darkMax, DEFAULTS.a);
  const b = prepareLight(lumB, DEFAULTS.lightMin, DEFAULTS.b);
  const rgba = solveRgba(a, b);
  const mean = (px, from, to) => {
    let s = 0;
    for (let i = from; i < to; i++) s += px[i * 4];
    return s / (to - from);
  };
  const black = composite(rgba, 0), white = composite(rgba, 1);
  assert.ok(mean(black, 0, 32) - mean(black, 32, 64) > 50, "black bg must show A");
  assert.ok(mean(white, 32, 64) - mean(white, 0, 32) > 50, "white bg must show B");
});

test("luminance uses Rec.709 weights", () => {
  const px = new Uint8ClampedArray([0, 255, 0, 255]);
  assert.ok(Math.abs(toLuminance(px)[0] - 0.7152) < 1e-4);
});

test("no NaN at degenerate settings (lightMin below darkMax)", () => {
  const a = remap(fill(16, 1), 0, 1);
  const b = remap(fill(16, 0), 0, 1);
  const rgba = solveRgba(a, b);
  for (const v of rgba) assert.ok(Number.isFinite(v));
  for (const v of composite(rgba, 0)) assert.ok(v >= 0 && v <= 255);
});
