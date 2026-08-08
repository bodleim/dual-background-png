"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  DEFAULTS, Settings, Stats, prepareDark, prepareLight, roundtripError,
  solveRgba, toLuminance,
} from "@/lib/dualpng";

/** Center-crop to the target aspect ratio, then draw at high quality.
 *  Filling white first flattens any source alpha onto white. */
function drawAligned(bmp: ImageBitmap, w: number, h: number): ImageData {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const scale = Math.max(w / bmp.width, h / bmp.height);
  const cw = w / scale;
  const ch = h / scale;
  ctx.drawImage(bmp, (bmp.width - cw) / 2, (bmp.height - ch) / 2, cw, ch, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

function paint(canvas: HTMLCanvasElement | null, px: Uint8ClampedArray, w: number, h: number) {
  if (!canvas) return;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);
  const img = ctx.createImageData(w, h);
  img.data.set(px);
  ctx.putImageData(img, 0, 0);
}

/** Decode the PNG we are about to hand the user and measure it for real. */
async function verifyEncoded(
  blob: Blob, a: Float32Array, b: Float32Array, w: number, h: number,
): Promise<Stats> {
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: "none" });
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0);
  return roundtripError(ctx.getImageData(0, 0, w, h).data, a, b);
}

/** Background levels worth naming. Each is a real place the file gets viewed,
 *  and the gap between them is the whole trick. */
const STOPS = [
  { g: 0, name: "이미지 뷰어" },
  { g: 0.12, name: "폰 다크모드" },
  { g: 1, name: "라이트모드 채팅" },
];

/** Seeds the stage before the user has combined anything, so the scrubber is
 *  usable from the first paint. Runs the real pipeline on two flat marks;
 *  photographs would read as mud at this size once tone ranges compress. */
function seedStage(canvas: HTMLCanvasElement | null) {
  const w = 480;
  const h = 340;
  const lum = (draw: (c: CanvasRenderingContext2D) => void) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    draw(ctx);
    return toLuminance(ctx.getImageData(0, 0, w, h).data);
  };

  const burst = lum((ctx) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, h * 0.19, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = h * 0.032;
    ctx.lineCap = "round";
    for (let i = 0; i < 12; i++) {
      const t = (i * Math.PI) / 6;
      ctx.beginPath();
      ctx.moveTo(w / 2 + Math.cos(t) * h * 0.27, h / 2 + Math.sin(t) * h * 0.27);
      ctx.lineTo(w / 2 + Math.cos(t) * h * 0.38, h / 2 + Math.sin(t) * h * 0.38);
      ctx.stroke();
    }
  });

  const peak = lum((ctx) => {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h * 0.16);
    ctx.lineTo(w * 0.88, h * 0.84);
    ctx.lineTo(w * 0.12, h * 0.84);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.63, h * 0.085, 0, Math.PI * 2);
    ctx.fill();
  });

  const a = prepareDark(burst, DEFAULTS.darkMax, DEFAULTS.a);
  const b = prepareLight(peak, DEFAULTS.lightMin, DEFAULTS.b);
  paint(canvas, solveRgba(a, b), w, h);
}

function Slot({ role, hint, file, onFile }: {
  role: string; hint: string; file: File | null; onFile: (f: File) => void;
}) {
  const [url, setUrl] = useState("");
  const [over, setOver] = useState(false);

  useEffect(() => {
    if (!file) return setUrl("");
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  return (
    <label
      className={`slot${over ? " over" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f?.type.startsWith("image/")) onFile(f);
      }}
    >
      {url
        ? <img className="slot-thumb" src={url} alt="" />
        : <span className="slot-empty" aria-hidden="true">+</span>}
      <span>
        <span className="slot-role">{role}</span>
        <span className="slot-hint">{hint}</span>
        {file && <span className="slot-name">{file.name}</span>}
      </span>
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
      />
    </label>
  );
}

export default function Page() {
  const [fileA, setFileA] = useState<File | null>(null);
  const [fileB, setFileB] = useState<File | null>(null);
  const [s, setS] = useState<Settings>(DEFAULTS);
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  const [href, setHref] = useState("");
  const [ready, setReady] = useState(false);
  const [g, setG] = useState(0);

  const stageRef = useRef<HTMLCanvasElement>(null);
  const outRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => { if (!ready) seedStage(stageRef.current); }, [ready]);

  const combine = useCallback(async () => {
    if (!fileA || !fileB) return;
    setBusy(true);
    setError("");
    try {
      const [bmpA, bmpB] = await Promise.all(
        [fileA, fileB].map((f) => createImageBitmap(f, { imageOrientation: "from-image" })),
      );
      const w = bmpA.width;
      const h = bmpA.height;

      const a = prepareDark(toLuminance(drawAligned(bmpA, w, h).data), s.darkMax, s.a);
      const b = prepareLight(toLuminance(drawAligned(bmpB, w, h).data), s.lightMin, s.b);
      bmpA.close();
      bmpB.close();

      const rgba = solveRgba(a, b);
      paint(stageRef.current, rgba, w, h);
      paint(outRef.current, rgba, w, h);

      const blob = await new Promise<Blob | null>((res) =>
        stageRef.current!.toBlob(res, "image/png"),
      );
      if (!blob) throw new Error("PNG를 만들지 못했습니다. 더 작은 이미지로 시도해 보세요.");
      setHref((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(blob);
      });
      setStats(await verifyEncoded(blob, a, b, w, h));
      setReady(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStats(null);
    } finally {
      setBusy(false);
    }
  }, [fileA, fileB, s]);

  const knob = (
    label: string, value: number, min: number, max: number, step: number,
    set: (v: number) => void,
  ) => (
    <label className="knob" key={label}>
      <span className="knob-top">{label} <b>{value.toFixed(2)}</b></span>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => set(+e.target.value)} />
    </label>
  );

  const shade = Math.round(g * 255);

  return (
    <div className="app">
      <div className="top">
        <div>
          <h1>배경 따라 바뀌는 PNG</h1>
          <p>투명 PNG 한 장에 사진 두 장. 브라우저 안에서만 처리됩니다.</p>
        </div>
        <span className="formula">alpha = 1 + A - B</span>
      </div>

      <div className="panes">
        <div>
          <p className="pane-label">사진</p>
          <div className="slots">
            <Slot role="A" hint="어두운 배경에서 보일 사진" file={fileA} onFile={setFileA} />
            <Slot role="B" hint="밝은 배경에서 보일 사진" file={fileB} onFile={setFileB} />
          </div>

          <div className="row">
            <button className="btn" onClick={combine} disabled={!fileA || !fileB || busy}>
              {busy ? "합성 중" : ready ? "다시 합성" : "합성"}
            </button>
            {error
              ? <span className="alert">{error}</span>
              : !ready && <span className="hint">두 장을 고르면 눌러 주세요.</span>}
          </div>

          <details className="adv">
            <summary>세부 조정</summary>
            <div className="knobs">
              {knob("어두운 쪽 상한", s.darkMax, 0, 0.9, 0.01, (v) => setS({ ...s, darkMax: v }))}
              {knob("밝은 쪽 하한", s.lightMin, 0.1, 1, 0.01, (v) => setS({ ...s, lightMin: v }))}
              {knob("A 대비", s.a.contrast, 0.2, 3, 0.05, (v) => setS({ ...s, a: { ...s.a, contrast: v } }))}
              {knob("B 대비", s.b.contrast, 0.2, 3, 0.05, (v) => setS({ ...s, b: { ...s.b, contrast: v } }))}
              {knob("A 밝기", s.a.brightness, -0.5, 0.5, 0.01, (v) => setS({ ...s, a: { ...s.a, brightness: v } }))}
              {knob("B 밝기", s.b.brightness, -0.5, 0.5, 0.01, (v) => setS({ ...s, b: { ...s.b, brightness: v } }))}
              <label className="check">
                <input type="checkbox" checked={s.a.autoContrast}
                  onChange={(e) => setS({
                    ...s,
                    a: { ...s.a, autoContrast: e.target.checked },
                    b: { ...s.b, autoContrast: e.target.checked },
                  })} />
                자동 대비 (1~99 백분위)
              </label>
            </div>
            <div className="row">
              <button className="btn btn-quiet" onClick={() => setS(DEFAULTS)}>기본값으로</button>
            </div>
          </details>
        </div>

        <div>
          <p className="pane-label">{ready ? "결과" : "예시 (사진을 넣으면 바뀝니다)"}</p>

          <div className="stage" style={{ background: `rgb(${shade},${shade},${shade})` }}>
            <canvas ref={stageRef} aria-label="배경 위에 합성된 결과" />
          </div>

          <div className="scrub">
            <input type="range" min={0} max={1} step={0.01} value={g}
              aria-label="배경 밝기"
              onChange={(e) => setG(+e.target.value)} />
            <div className="stops">
              {STOPS.map((st) => (
                <button key={st.g} type="button"
                  className={`stop${Math.abs(st.g - g) < 0.02 ? " on" : ""}`}
                  onClick={() => setG(st.g)}>
                  <b>{st.g.toFixed(2)}</b>{st.name}
                </button>
              ))}
            </div>
          </div>

          <div className="mix">
            <span>배경 밝기 <b>{g.toFixed(2)}</b></span>
            <span>보이는 것 &nbsp;A <b>{Math.round((1 - g) * 100)}%</b> · B <b>{Math.round(g * 100)}%</b></span>
          </div>

          {ready && (
            <div className="out">
              <canvas ref={outRef} aria-label="투명 PNG 원본" />
              <div>
                <a className="btn" href={href} download="dual-background.png">PNG 내려받기</a>
                {stats && (
                  <div className="measure">
                    내려받을 PNG를 다시 읽어 측정한 오차<br />
                    검은 배경 <b>MAE {stats.maeBlack.toFixed(5)}, 최대 {stats.maxBlack.toFixed(5)}</b><br />
                    흰 배경 <b>MAE {stats.maeWhite.toFixed(5)}, 최대 {stats.maxWhite.toFixed(5)}</b><br />
                    alpha <b>{stats.alphaMin.toFixed(3)} to {stats.alphaMax.toFixed(3)}</b>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
