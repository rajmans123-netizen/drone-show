// Drone Show: a photo -> where the drones go. Google's MediaPipe runs on the phone (nothing is uploaded; only the models are downloaded):
// the face landmarker finds the face (478 points), the selfie segmenter cuts the person out of the background. Then, like a real drone
// portrait, a square grid of lights, each on or off:
//   - a stencil of the photo: lit where it's brighter than the area around it (an adaptive threshold), so skin, hair highlights and
//     glasses' lenses light up and the dark lines (rims, brows, the moustache, the mouth, hair strands) stay dark;
//   - each light takes the majority of its cell, lone lights go, pinholes fill, small stray clusters go;
//   - the eyes (dark, with a lit pupil), brows, nostrils, the lips' line and the edge of the face are cut in from the landmarks;
//   - only the head, the hair and the neck.
const VER = '0.10.14';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const FL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const SEG_URL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let M = null;
export async function loadModels() {
  if (M) return M;
  const { FilesetResolver, FaceLandmarker, ImageSegmenter } = await import(`${BASE}/vision_bundle.mjs`);
  const vision = await FilesetResolver.forVisionTasks(`${BASE}/wasm`);
  const [fl, seg] = await Promise.all([
    FaceLandmarker.createFromOptions(vision, { baseOptions: { modelAssetPath: FL_URL, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 1 }),
    ImageSegmenter.createFromOptions(vision, { baseOptions: { modelAssetPath: SEG_URL, delegate: 'CPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false }),
  ]);
  M = { fl, seg, FL: FaceLandmarker }; return M;
}

// a loop of landmark indices from a list of {start, end} connections
function loop(conns) {
  const next = new Map(conns.map(c => [c.start, c.end])), first = conns[0].start, out = [first];
  for (let k = next.get(first); k !== undefined && k !== first && out.length <= conns.length; k = next.get(k)) out.push(k);
  return out;
}
function inPoly(x, y, P) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; }
function blur(a, w, h, r) {   // two box blurs, separable
  let src = a, tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) { let s = 0, n = 0; for (let x = -r; x < w + r; x++) { if (x + r < w) { s += src[y * w + x + r]; n++; } if (x - r - 1 >= 0) { s -= src[y * w + x - r - 1]; n--; } if (x >= 0 && x < w) tmp[y * w + x] = s / n; } }
    for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let y = -r; y < h + r; y++) { if (y + r < h) { s += tmp[(y + r) * w + x]; n++; } if (y - r - 1 >= 0) { s -= tmp[(y - r - 1) * w + x]; n--; } if (y >= 0 && y < h) out[y * w + x] = s / n; } }
    src = out; out = pass === 0 ? new Float32Array(w * h) : out;
  }
  return src;
}
// canvas (the photo) -> {points: [{x, y, b}] (x across, y up, in portrait heights; y 0..1), spacing, aspect}
// Like a real drone portrait (and the reference): an even grid of lights, each on or off. On where the photo is lit (skin) or locally
// brighter than around it (hair strands, glasses, the outline); off in the dark lines: eyes, brows, nostrils, the mouth (carved from the
// landmarks so they read even in a flat photo) and the shadows.
export async function portrait(canvas, target = 2600) {
  const { fl, seg, FL } = await loadModels();
  const res = fl.detect(canvas);
  if (!res.faceLandmarks || !res.faceLandmarks.length) throw new Error('noface');
  const W0 = canvas.width, H0 = canvas.height, lm = res.faceLandmarks[0].map(p => [p.x * W0, p.y * H0]);
  let fx0 = 1e9, fy0 = 1e9, fx1 = -1e9, fy1 = -1e9; for (const [x, y] of lm) { fx0 = Math.min(fx0, x); fy0 = Math.min(fy0, y); fx1 = Math.max(fx1, x); fy1 = Math.max(fy1, y); }
  const fh = fy1 - fy0, ch = fh * 2.05, cw = ch * 0.8, cx = (fx0 + fx1) / 2, top = fy0 - fh * 0.62;   // head, hair and the top of the shoulders
  // the person mask
  const sr = seg.segment(canvas), mk = sr.confidenceMasks[sr.confidenceMasks.length - 1], md = mk.getAsFloat32Array().slice(), mw = mk.width, mh = mk.height;
  sr.confidenceMasks.forEach(m => m.close());
  let inside = 0, cnt = 0; for (let y = fy0 + fh * 0.3; y < fy1 - fh * 0.2; y += fh / 10) for (let x = fx0 + (fx1 - fx0) * 0.3; x < fx1 - (fx1 - fx0) * 0.3; x += (fx1 - fx0) / 10) { inside += md[((y * mh / H0) | 0) * mw + ((x * mw / W0) | 0)]; cnt++; }
  const flip = inside / Math.max(1, cnt) < 0.5;   // which way round the model's mask is
  // the work grid
  const ww = 200, wh = 250, k = ch / wh, ox = cx - cw / 2, src = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W0, H0).data;
  const L = new Float32Array(ww * wh), Mk = new Float32Array(ww * wh);
  for (let v = 0; v < wh; v++) for (let u = 0; u < ww; u++) {
    const i = v * ww + u, x0 = ox + u * k, y0 = top + v * k; let sum = 0, n = 0, ms = 0;
    for (let dy = 0.25; dy < 1; dy += 0.5) for (let dx = 0.25; dx < 1; dx += 0.5) {   // 4 samples per cell (the photo is usually bigger than the grid)
      const ix = x0 + dx * k, iy = y0 + dy * k; if (ix < 0 || iy < 0 || ix >= W0 || iy >= H0) continue;
      const p = ((iy | 0) * W0 + (ix | 0)) * 4; sum += (0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2]) / 255;
      const m = md[((iy * mh / H0) | 0) * mw + ((ix * mw / W0) | 0)]; ms += flip ? 1 - m : m; n++;
    }
    L[i] = n ? sum / n : 0; Mk[i] = n ? ms / 4 : 0;
  }
  const toW = ([x, y]) => [(x - ox) / k, (y - top) / k];
  const oval = loop(FL.FACE_LANDMARKS_FACE_OVAL).map(i => toW(lm[i]));
  let chin = 0, brow = 1e9; for (const [, y] of oval) { chin = Math.max(chin, y); brow = Math.min(brow, y); }
  const fhw = chin - brow;
  // the stencil: a spot is lit where the photo is brighter than the area around it (about a quarter of the face across), like an
  // adaptive threshold: skin, hair highlights and glasses' lenses light up, the dark lines (glasses rims, brows, eyes, the moustache,
  // the mouth, hair strands, the shadow under the face) stay dark. Only the person; nothing below the neck.
  const Lb = blur(L, ww, wh, 1), Ms = blur(Mk, ww, wh, 1), loc = blur(Lb, ww, wh, Math.max(2, Math.round(fhw / 9)));
  // just the head, the hair and the neck: an oval round the head (taller above, for hair) and the neck below the chin (no shoulders)
  let ox0 = 1e9, ox1 = -1e9; for (const [x] of oval) { ox0 = Math.min(ox0, x); ox1 = Math.max(ox1, x); }
  const fW = ox1 - ox0, hcx = (ox0 + ox1) / 2, hcy = (chin + brow) / 2 - 0.1 * fhw;
  const head = (u, v) => { const dy = (v - hcy) / (v < hcy ? 1.0 * fhw : 0.62 * fhw), dx = (u - hcx) / (0.88 * fW); return dx * dx + dy * dy < 1 || (Math.abs(u - hcx) < 0.24 * fW && v < chin + 0.12 * fhw && v > hcy); };
  const ON = new Uint8Array(ww * wh);
  for (let v = 0; v < wh; v++) for (let u = 0; u < ww; u++) { const i = v * ww + u; ON[i] = Ms[i] > 0.5 && head(u, v) && Lb[i] > loc[i] - 0.045 ? 1 : 0; }
  // the features drawn in, from the landmarks
  const poly = c => loop(c).map(i => toW(lm[i]));
  const eyes = [poly(FL.FACE_LANDMARKS_LEFT_EYE), poly(FL.FACE_LANDMARKS_RIGHT_EYE)];
  const lineOf = idx => idx.map(i => toW(lm[i]));
  const carve = [[lineOf([70, 63, 105, 66, 107]), 1], [lineOf([336, 296, 334, 293, 300]), 1], [lineOf([78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308]), 0.9]];   // brows, the lips' line
  // the grid, like a drone show: a square grid of lights, each on or off from the map smoothed over its cell (clean shapes, no speckle);
  // lone lights dropped and pinholes filled; then the features cut in cleanly from the landmarks: almond eyes (dark, with a lit pupil),
  // brows, nostrils, the line between the lips, and a thin gap round the face so it stands apart from the hair
  const pupils = [468, 473].map(i => lm[i] ? toW(lm[i]) : null).filter(Boolean);
  const nostrils = [toW(lm[98]), toW(lm[327])];
  const segDist = (u, v, Lp) => { let d = 1e9; for (let q = 1; q < Lp.length; q++) { const [ax, ay] = Lp[q - 1], [bx, by] = Lp[q], dx = bx - ax, dy = by - ay, t = clamp(((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1); d = Math.min(d, Math.hypot(u - ax - t * dx, v - ay - t * dy)); } return d; };
  const grow = (P, by) => { let mx = 0, my = 0; for (const [x, y] of P) { mx += x; my += y; } mx /= P.length; my /= P.length; return P.map(([x, y]) => { const d = Math.hypot(x - mx, y - my) || 1; return [x + (x - mx) / d * by, y + (y - my) / d * by]; }); };
  const ovalLoop = oval.concat([oval[0]]);
  const sample = s => {
    const cols = Math.floor(ww / s), rows = Math.floor(wh / s), offx = (ww - cols * s) / 2, offy = (wh - rows * s) / 2;
    const X = i => offx + s * (i + 0.5), Y = j => offy + s * (j + 0.5);
    let on = new Uint8Array(cols * rows);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {   // lit if most of the cell is lit
      let n = 0, t = 0; for (let yy = (offy + s * j) | 0; yy < Math.min(wh, offy + s * (j + 1)); yy++) for (let xx = (offx + s * i) | 0; xx < Math.min(ww, offx + s * (i + 1)); xx++) { n += ON[yy * ww + xx]; t++; }
      on[j * cols + i] = t && n / t > 0.5 ? 1 : 0;
    }
    const nb = (g, i, j) => { let n = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < cols && b < rows) n += g[b * cols + a]; } return n; };
    const clean = new Uint8Array(on); for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const n = nb(on, i, j), k2 = j * cols + i; if (on[k2] && n <= 1) clean[k2] = 0; else if (!on[k2] && n >= 7) clean[k2] = 1; }
    on = clean;
    { const seen = new Int32Array(cols * rows).fill(-1), st = [];   // stray clusters (fewer than 14 lights) go
      for (let k0 = 0; k0 < cols * rows; k0++) { if (!on[k0] || seen[k0] >= 0) continue; const comp = []; st.push(k0); seen[k0] = k0;
        while (st.length) { const q = st.pop(), qi = q % cols, qj = (q / cols) | 0; comp.push(q); for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = qi + di, b = qj + dj, r2 = b * cols + a; if ((di || dj) && a >= 0 && b >= 0 && a < cols && b < rows && on[r2] && seen[r2] < 0) { seen[r2] = k0; st.push(r2); } } }
        if (comp.length < 14) for (const q of comp) on[q] = 0; } }
    const eyeP = eyes.map(P => grow(P, s * 0.3)), out = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const x = X(i), y = Y(j), k2 = j * cols + i; if (!on[k2]) continue;
      if (eyeP.some(P => inPoly(x, y, P)) && !pupils.some(([px, py]) => Math.hypot(px - x, py - y) < s * 0.72)) continue;   // the eye, its pupil lit
      if (carve.some(([Lp, wk]) => segDist(x, y, Lp) < s * 0.5 * wk)) continue;                                           // brows, the lips' line
      if (nostrils.some(([px, py]) => Math.hypot(px - x, py - y) < s * 0.6)) continue;
      if (y > brow + fhw * 0.12 && segDist(x, y, ovalLoop) < s * 0.4) continue;                                             // the edge of the face
      out.push({ x, y, b: 1 });
    }
    for (const [px, py] of pupils) if (!out.some(p => Math.hypot(p.x - px, p.y - py) < s * 0.6)) out.push({ x: px, y: py, b: 1 });   // always a pupil
    return out;
  };
  let s = Math.sqrt(ww * wh * 0.3 / target), pts = [];
  for (let it = 0; it < 7; it++) { pts = sample(s); if (Math.abs(pts.length - target) < target * 0.03) break; s *= Math.sqrt(pts.length / target); }
  return { points: pts.map(p => ({ x: (p.x - ww / 2) / wh, y: 1 - p.y / wh, b: p.b })), spacing: s / wh, aspect: ww / wh, debug: { V: ON, L, Ms, ww, wh, lm: lm.map(toW), oval } };
}

// the name in drones: dots on a grid over the letters (thin letters = lines of dots), centred on 0; spacing in portrait heights
export function namePoints(name, spacing, maxW = 1.05) {
  name = (name || '').trim().toUpperCase().slice(0, 16); if (!name) return [];
  const fpx = 200, c = document.createElement('canvas'), g = c.getContext('2d'), font = `600 ${fpx}px "Avenir Next", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
  g.font = font; const gap = fpx * 0.16, ws = [...name].map(ch => g.measureText(ch).width), tw = ws.reduce((a, b) => a + b, 0) + gap * (name.length - 1);
  c.width = Math.ceil(tw + 40); c.height = Math.ceil(fpx * 1.3); g.font = font; g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  let x = 20; [...name].forEach((ch, i) => { g.fillText(ch, x, fpx); x += ws[i] + gap; });
  const cap = fpx * 0.72; let capN = 0.13; if (tw / cap * capN > maxW) capN = Math.max(0.05, maxW * cap / tw);
  const k = capN / cap, step = Math.max(2, spacing * 0.95 / k), d = g.getImageData(0, 0, c.width, c.height).data, out = [];
  for (let y = step / 2; y < c.height; y += step) for (let xx = step / 2; xx < c.width; xx += step) if (d[((y | 0) * c.width + (xx | 0)) * 4 + 3] > 140) out.push({ x: (xx - 20 - tw / 2) * k, y: (fpx - cap / 2 - y) * k, b: 1 });
  return out;
}

// no photo: a heart, an even grid of lights (a little brighter at the edge)
export function heartPoints(target = 1500) {
  const P = []; for (let k = 0; k < 400; k++) { const t = k / 400 * Math.PI * 2; P.push([16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]); }
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const sc = 0.8 / (y1 - y0), H = P.map(([x, y]) => [x * sc, 0.1 + (y - y0) * sc]);
  let s = 0.03, pts = [];
  for (let it = 0; it < 7; it++) {
    pts = [];
    for (let y = 0.1 + s / 2; y < 0.92; y += s) for (let x = -0.5 + s / 2; x < 0.5; x += s) {
      if (!inPoly(x, y, H)) continue; let dmin = 1e9; for (const p of H) dmin = Math.min(dmin, Math.hypot(p[0] - x, p[1] - y));
      pts.push({ x, y, b: dmin < s * 1.6 ? 1 : 0.72 });
    }
    if (Math.abs(pts.length - target) < target * 0.04) break; s *= Math.sqrt(pts.length / target);
  }
  return { points: pts, spacing: s, aspect: 1 };
}
