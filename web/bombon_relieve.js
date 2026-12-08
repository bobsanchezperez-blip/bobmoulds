/* Bobmoulds · motor del bombón paramétrico.
   Copia de la parte de geometría y vista 3D de Pastelería 2.0 (creador_fichas/BOMBON_RELIEVE.js),
   con medidas libres (ancho × largo) y radio de esquina. Si cambias el original, vuelve a copiarlo. */
/* Moldes · «Diseña tu bombón» (traído de la web de Bobmoulds, /bombon-personalizado).
   Todo se calcula en el navegador: imagen → escala de grises → relieve sobre la cara del bombón → cuerpo con desmoldeo
   → vista 3D → STL (malla cerrada, sin contrasalidas). Los diseños se guardan en fichas/bombones/ con su imagen
   y sus ajustes, para reabrirlos y seguir editándolos. */
import * as THREE from "./three.module.js";

const RES = 0.1;                                    // mm por píxel
const SHAPES = {
  rect: { w: 34, h: 22, label: "Rectangular 34 × 22 mm" },
  redondo: { w: 30, h: 30, label: "Redondo Ø 30 mm" },
  ovalado: { w: 34, h: 26, label: "Ovalado 34 × 26 mm" },
  barrita: { w: 50, h: 16, label: "Barrita 50 × 16 mm" },
  semiesfera: { w: 30, h: 30, label: "Semiesférico Ø 30 mm" },
  tableta: { w: 150, h: 80, label: "Tableta 150 × 80 mm" },
  silueta: { w: 32, h: 30, label: "Silueta del desplegable" },
  contorno: { w: 0, h: 0, label: "Contorno de la imagen" },
  imagen: { w: 0, h: 0, label: "Imagen completa" },
};
const CONTOUR_MARGIN = 1.2;
const STEP_MM = 0.9;                                // huella de cada piso en las paredes escalonadas
const BODY_MM = 6.0, DRAFT = Math.tan(8 * Math.PI / 180), MARGIN_MM = 1.6;

// ---------------------------------------------------------------- geometría base
export const shapeDims = (shape, scale = 1) => ({ w: +(SHAPES[shape].w * scale).toFixed(1), h: +(SHAPES[shape].h * scale).toFixed(1) });
/* Rectángulo redondeado de medidas libres (mm): la forma «imagen completa» toma la proporción de la imagen. */
function rectFP(wmm, hmm, rmm) {
  const W = Math.round(wmm / RES) + 6, H = Math.round(hmm / RES) + 6, m = new Uint8Array(W * H);
  const cx = W / 2, cy = H / 2, a = wmm / RES / 2, b = hmm / RES / 2, r = rmm / RES;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = Math.abs(x + 0.5 - cx), dy = Math.abs(y + 0.5 - cy), qx = Math.max(dx - (a - r), 0), qy = Math.max(dy - (b - r), 0);
    m[y * W + x] = dx <= a && dy <= b && qx * qx + qy * qy <= r * r ? 1 : 0;
  }
  return { W, H, m };
}
function footprint(shape, scale = 1) {
  const s = shapeDims(shape, scale), W = Math.round(s.w / RES) + 6, H = Math.round(s.h / RES) + 6, m = new Uint8Array(W * H);
  const cx = W / 2, cy = H / 2, a = s.w / RES / 2, b = s.h / RES / 2, r = 4.5 * scale / RES;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = Math.abs(x + 0.5 - cx), dy = Math.abs(y + 0.5 - cy);
    let ins;
    if (shape === "rect") { const qx = Math.max(dx - (a - r), 0), qy = Math.max(dy - (b - r), 0); ins = dx <= a && dy <= b && qx * qx + qy * qy <= r * r; }
    else if (shape === "barrita") { const qx = Math.max(dx - (a - b), 0); ins = qx * qx + dy * dy <= b * b; }   // cápsula: extremos semicirculares, como un palito de turrón
    else ins = (dx / a) ** 2 + (dy / b) ** 2 <= 1;
    m[y * W + x] = ins ? 1 : 0;
  }
  return { W, H, m };
}
/* Huella con medidas libres (mm) y radio de esquina para «rect»: la usa la web de Bobmoulds. */
function footprintWH(shape, wmm, hmm, rmm, sil) {
  if (shape === "silueta") return siluetaFP(sil, wmm, hmm);
  if (shape === "tableta") return rectFP(wmm, hmm, Math.min(4, Math.min(wmm, hmm) / 2));
  if (shape === "rect") return rectFP(wmm, hmm, Math.min(Math.max(0, rmm ?? 4.5), Math.min(wmm, hmm) / 2));
  if (shape === "redondo" || shape === "semiesfera") hmm = wmm;
  const W = Math.round(wmm / RES) + 6, H = Math.round(hmm / RES) + 6, m = new Uint8Array(W * H);
  const cx = W / 2, cy = H / 2, a = wmm / RES / 2, b = hmm / RES / 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = Math.abs(x + 0.5 - cx), dy = Math.abs(y + 0.5 - cy);
    let ins;
    if (shape === "barrita") { const r = Math.min(a, b), qx = Math.max(dx - (a - r), 0), qy = Math.max(dy - (b - r), 0); ins = qx * qx + qy * qy <= r * r; }
    else ins = (dx / a) ** 2 + (dy / b) ** 2 <= 1;
    m[y * W + x] = ins ? 1 : 0;
  }
  return { W, H, m };
}
// ---------------------------------------------------------------- siluetas de bombón (desplegable «Más formas»)
/* Formas clásicas de bombonería definidas por una prueba «¿está dentro?» en coordenadas normalizadas
   u, v ∈ [-1, 1] (v hacia abajo). Se dibujan al ancho × largo elegido; después se redondean las puntas
   (≈ 0,6 mm) para que el chocolate llene el molde y desmolde sin romperse. */
const TAU = Math.PI * 2;
const polar = (u, v) => [Math.hypot(u, v), Math.atan2(v, u)];
const SILUETAS = {
  corazon:   { nombre: "Corazón", w: 32, h: 30, f: (u, v) => { const x = u * 1.22, y = -v * 1.22 + 0.18; return (x * x + y * y - 1) ** 3 - x * x * y ** 3 <= 0; } },
  estrella:  { nombre: "Estrella", w: 32, h: 32, f: (u, v) => { const [r, a] = polar(u, v + 0.06); const t = ((a + Math.PI / 2) / TAU * 5 % 1 + 1) % 1, k = Math.abs(t - 0.5) * 2; return r <= 0.47 + 0.53 * k ** 1.6; } },
  flor:      { nombre: "Flor de cinco pétalos", w: 32, h: 32, f: (u, v) => u * u + v * v <= 0.5 ** 2 || [0, 1, 2, 3, 4].some(k => { const t = -Math.PI / 2 + k * TAU / 5; return (u - 0.56 * Math.cos(t)) ** 2 + (v - 0.56 * Math.sin(t)) ** 2 <= 0.44 ** 2; }) },
  concha:    { nombre: "Concha (vieira)", w: 34, h: 31, f: (u, v) => { const [r, a] = polar(u, v + 0.05); const fan = v < 0.62 && r <= 0.95 * (1 - 0.045 * (1 - Math.abs(Math.cos(4.5 * (a + Math.PI / 2))))); const ear = v >= 0.45 && v <= 1 && Math.abs(u) <= 0.42 - 0.18 * (v - 0.45); return fan || ear; } },
  hoja:      { nombre: "Hoja", w: 22, h: 38, f: (u, v) => { const t = (v + 1) / 2; return Math.abs(u) <= Math.sin(Math.PI * t) ** 0.85 * (0.72 + 0.28 * t) ; } },
  gota:      { nombre: "Gota", w: 25, h: 33, f: (u, v) => { const R = 0.62 / 0.62, cy = 0.38; const ix = u, iy = (v - cy) / 0.62; if (ix * ix + iy * iy <= 1) return true; const t = (v + 1) / (1 + cy); return v < cy && t > 0 && Math.abs(u) <= R * t ** 1.35; } },
  hexagono:  { nombre: "Hexágono", w: 32, h: 28, f: (u, v) => Math.abs(v) <= 1 && Math.abs(u) * 1 + Math.abs(v) * 0.5 <= 1 },
  rombo:     { nombre: "Rombo (gema)", w: 26, h: 34, f: (u, v) => Math.abs(u) + Math.abs(v) <= 1 },
  triangulo: { nombre: "Triángulo", w: 32, h: 29, f: (u, v) => v <= 1 && 2 * Math.abs(u) - v <= 1 },
  trebol:    { nombre: "Trébol de cuatro hojas", w: 32, h: 32, f: (u, v) => [[0.47, 0], [-0.47, 0], [0, 0.47], [0, -0.47]].some(([x, y]) => (u - x) ** 2 + (v - y) ** 2 <= 0.53 ** 2) || u * u + v * v <= 0.5 },
  luna:      { nombre: "Luna creciente", w: 32, h: 32, f: (u, v) => u * u + v * v <= 1 && (u - 0.42) ** 2 + (v + 0.12) ** 2 > 0.78 ** 2 },
  nube:      { nombre: "Nube", w: 36, h: 25, f: (u, v) => [[-0.55, 0.25, 0.45], [0, -0.1, 0.62], [0.55, 0.2, 0.47]].some(([x, y, r]) => (u - x) ** 2 + (v - y) ** 2 <= r * r) || (v >= 0.1 && v <= 0.72 && Math.abs(u) <= 0.82) },
  huevo:     { nombre: "Huevo", w: 26, h: 34, f: (u, v) => (u / (0.86 + 0.14 * v)) ** 2 + v * v <= 1 },
  escudo:    { nombre: "Escudo", w: 29, h: 33, f: (u, v) => Math.abs(u) <= 1 && v >= -1 && (v <= 0.05 || (u * u + ((v - 0.05) / 0.95) ** 2 * 1.0 <= 1 && Math.abs(u) <= 1.02 * (1 - (v - 0.05) / 0.95) ** 0.6)) },
  cojin:     { nombre: "Cojín (almohada)", w: 30, h: 30, f: (u, v) => u ** 4 + v ** 4 <= 1 },
};
export const siluetas = () => Object.entries(SILUETAS).map(([id, s]) => ({ id, nombre: s.nombre, w: s.w, h: s.h }));
function siluetaFP(key, wmm, hmm) {
  const S = SILUETAS[key] || SILUETAS.corazon, W = Math.round(wmm / RES) + 6, H = Math.round(hmm / RES) + 6;
  // 1.ª pasada en una rejilla fina normalizada: caja real de la figura; 2.ª: se escala y centra para que la figura
  // (no su caja teórica) mida justo el ancho × largo pedido
  let u0 = 1, u1 = -1, v0 = 1, v1 = -1; const N = 400;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const u = (i + 0.5) / N * 2.4 - 1.2, v = (j + 0.5) / N * 2.4 - 1.2;
    if (S.f(u, v)) { if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; } }
  if (u1 < u0) { u0 = v0 = -1; u1 = v1 = 1; }
  const m = new Uint8Array(W * H), cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, su = (u1 - u0) / (wmm / RES), sv = (v1 - v0) / (hmm / RES);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m[y * W + x] = S.f(cu + (x + 0.5 - W / 2) * su, cv + (y + 0.5 - H / 2) * sv) ? 1 : 0;
  const soft = blur(Float32Array.from(m), W, H, 0.6 / RES);          // puntas y esquinas redondeadas
  for (let i = 0; i < W * H; i++) m[i] = soft[i] > 0.5 ? 1 : 0;
  largest(m, W, H);
  return { W, H, m };
}
/* Icono de la silueta para el desplegable (canvas de 2D). */
export function dibujarSilueta(key, canvas, color = "#1f1813") {
  const S = SILUETAS[key]; if (!S) return; const n = canvas.width, x = canvas.getContext("2d"), im = x.createImageData(n, n);
  const sc = Math.max(S.w, S.h), a = S.w / sc, b = S.h / sc, c = [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];
  for (let py = 0; py < n; py++) for (let px = 0; px < n; px++) { const u = ((px + 0.5) / n * 2 - 1) / (a * 0.9), v = ((py + 0.5) / n * 2 - 1) / (b * 0.9);
    if (Math.abs(u) <= 1.05 && Math.abs(v) <= 1.05 && S.f(u, v)) { const i = 4 * (py * n + px); im.data[i] = c[0]; im.data[i + 1] = c[1]; im.data[i + 2] = c[2]; im.data[i + 3] = 255; } }
  x.clearRect(0, 0, n, n); x.putImageData(im, 0, 0);
}
function distance(fp, edgeFar = false) {             // distancia al borde (chaflán 3-4, en mm)
  const { W, H, m } = fp, d = new Float32Array(W * H), INF = 1e9;
  for (let i = 0; i < W * H; i++) d[i] = m[i] ? INF : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? (edgeFar ? INF : 0) : d[y * W + x];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!d[i]) continue;
    d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4); }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (!d[i]) continue;
    d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4); }
  for (let i = 0; i < W * H; i++) d[i] = d[i] / 3 * RES;
  return d;
}
function blur(src, W, H, sigma) {                     // gaussiano separable
  if (sigma <= 0.05) return src.slice();
  const r = Math.ceil(sigma * 3), k = [], out = new Float32Array(W * H), tmp = new Float32Array(W * H);
  let s = 0; for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); s += v; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0;
    for (let i = -r; i <= r; i++) a += src[y * W + Math.min(W - 1, Math.max(0, x + i))] * k[i + r]; tmp[y * W + x] = a; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 0;
    for (let i = -r; i <= r; i++) a += tmp[Math.min(H - 1, Math.max(0, y + i)) * W + x] * k[i + r]; out[y * W + x] = a; }
  return out;
}

// ---------------------------------------------------------------- ruido (formas complejas y generativas)
/* Ruido de valor con semilla, fBm y deformación de dominio: da las curvas de nivel «topográficas»
   y los bordes de roca. Con la misma semilla sale siempre la misma forma (se guarda con el diseño). */
function hash2(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, s, oct = 5) { let f = 0, amp = 0.5, n = 0; for (let k = 0; k < oct; k++) { f += amp * vnoise(x, y, s + k * 17); n += amp; x *= 2.03; y *= 2.03; amp *= 0.5; } return f / n; }
function warped(x, y, s) { const qx = fbm(x, y, s, 4), qy = fbm(x + 5.2, y + 1.3, s, 4); return fbm(x + 3.5 * qx, y + 3.5 * qy, s + 99, 4); }
function largest(m, W, H) {                         // se queda la mayor zona conectada
  const lab = new Int32Array(W * H); let bestL = 0, bestN = 0, L = 0;
  for (let i0 = 0; i0 < W * H; i0++) { if (!m[i0] || lab[i0]) continue; L++; let n = 0; const st = [i0]; lab[i0] = L;
    while (st.length) { const i = st.pop(); n++; const x = i % W;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < W * H && m[j] && !lab[j]) { lab[j] = L; st.push(j); } }
    if (n > bestN) { bestN = n; bestL = L; } }
  for (let i = 0; i < W * H; i++) m[i] = lab[i] === bestL ? 1 : 0;
}
const smoothstep = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
/* Terrazas: cuantiza t∈[0,1] en n niveles con un escalón suave (ancho w de cada nivel), como curvas de nivel. */
const terrace = (t, n, w = 0.3) => { if (n < 1) return t; const k = t * n, f = Math.floor(k); return Math.min(1, (f + smoothstep((k - f - (1 - w)) / w)) / n); };

// ---------------------------------------------------------------- imagen → alturas
/* Forma «contorno»: la silueta de la figura (fondo detectado por el color del borde o por la transparencia),
   sin huecos interiores, con un margen de chocolate alrededor y cantos suavizados para que no queden zonas finas. */
export function contourFootprint(img, sizeMM) {
  const inner = Math.max(8, sizeMM - 2 * CONTOUR_MARGIN) / RES, sc = inner / Math.max(img.width, img.height);
  const iw = Math.max(1, Math.round(img.width * sc)), ih = Math.max(1, Math.round(img.height * sc)), pad = Math.ceil((CONTOUR_MARGIN + 0.8) / RES);
  const W = iw + 2 * pad, H = ih + 2 * pad;
  // fondo: los colores que aparecen en el borde de la imagen (vale para fondos lisos, degradados suaves y
  // el «cuadriculado» gris y blanco de las imágenes que imitan transparencia)
  const t = document.createElement("canvas"); t.width = iw; t.height = ih; const tx = t.getContext("2d");
  tx.drawImage(img, 0, 0, iw, ih); const src = tx.getImageData(0, 0, iw, ih).data;
  const bins = new Map(); let k = 0;
  const ring = (x, y) => (y >= 2 && y < 6) || (y >= ih - 6 && y < ih - 2) || (x >= 2 && x < 6) || (x >= iw - 6 && x < iw - 2);
  for (let y = 2; y < ih - 2; y++) for (let x = 2; x < iw - 2; x++) if (ring(x, y)) {
    const o = 4 * (y * iw + x); if (src[o + 3] < 128) continue; k++;
    const key = (src[o] >> 4) * 256 + (src[o + 1] >> 4) * 16 + (src[o + 2] >> 4), e = bins.get(key) || [0, 0, 0, 0];
    e[0] += src[o]; e[1] += src[o + 1]; e[2] += src[o + 2]; e[3]++; bins.set(key, e);
  }
  const pal = [...bins.values()].filter(e => e[3] >= Math.max(3, k * 0.03)).sort((a, b) => b[3] - a[3]).slice(0, 8).map(e => [e[0] / e[3], e[1] / e[3], e[2] / e[3]]);
  if (!pal.length) pal.push([255, 255, 255]);
  const bg = pal[0];
  const isBg = o => src[o + 3] < 128 || pal.some(c => Math.hypot(src[o] - c[0], src[o + 1] - c[1], src[o + 2] - c[2]) < 48);
  const obj = new Uint8Array(W * H);
  for (let y = 3; y < ih - 3; y++) for (let x = 3; x < iw - 3; x++) {   // el filo de la imagen (antialias) nunca es figura
    const o = 4 * (y * iw + x); obj[(y + pad) * W + x + pad] = isBg(o) ? 0 : 1;
  }
  // rellenar huecos interiores: lo que no se alcanza desde el borde es figura
  const out = new Uint8Array(W * H), stack = [];
  for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
  while (stack.length) { const i = stack.pop(); if (out[i] || obj[i]) continue; out[i] = 1;
    const x = i % W, y = (i - x) / W; if (x > 0) stack.push(i - 1); if (x < W - 1) stack.push(i + 1); if (y > 0) stack.push(i - W); if (y < H - 1) stack.push(i + W); }
  let area = 0; for (let i = 0; i < W * H; i++) if (!out[i]) area++;
  const fill = area / (iw * ih);
  const m = new Uint8Array(W * H);
  if (fill < 0.03 || fill > 0.97) {                  // sin figura clara: rectángulo redondeado de la imagen entera
    for (let y = pad; y < H - pad; y++) for (let x = pad; x < W - pad; x++) m[y * W + x] = 1;
  } else {
    const dOut = distance({ W, H, m: out }, true);  // distancia de cada punto exterior a la figura (el filo del lienzo no cuenta)
    for (let i = 0; i < W * H; i++) m[i] = !out[i] || dOut[i] <= CONTOUR_MARGIN ? 1 : 0;
  }
  const soft = blur(Float32Array.from(m), W, H, 0.4 / RES);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x;
    m[i] = x > 0 && y > 0 && x < W - 1 && y < H - 1 && soft[i] > 0.5 ? 1 : 0; }
  // una sola pieza: se queda la mayor zona conectada (las motas sueltas se descartan)
  const lab = new Int32Array(W * H); let bestL = 0, bestN = 0, L = 0;
  for (let i0 = 0; i0 < W * H; i0++) { if (!m[i0] || lab[i0]) continue; L++; let n = 0; const st = [i0]; lab[i0] = L;
    while (st.length) { const i = st.pop(); n++; const x = i % W;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < W * H && m[j] && !lab[j]) { lab[j] = L; st.push(j); } }
    if (n > bestN) { bestN = n; bestL = L; } }
  for (let i = 0; i < W * H; i++) m[i] = lab[i] === bestL ? 1 : 0;
  return { W, H, m, place: { x: pad, y: pad, w: iw, h: ih }, bg, plain: fill < 0.03 || fill > 0.97 };
}
function bbox(m, W, H) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (m[y * W + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? { w: 0, h: 0 } : { w: (x1 - x0 + 1) * RES, h: (y1 - y0 + 1) * RES };
}
/* Imagen girada (0, 90, 180 o 270°) y, si se pide, en espejo: así se coloca el motivo sin editarlo fuera. */
function orient(img, rot = 0, mirror = false) {
  rot = ((rot % 4) + 4) % 4; if (!rot && !mirror) return img;
  const c = document.createElement("canvas"), sw = rot % 2 ? img.height : img.width, sh = rot % 2 ? img.width : img.height;
  c.width = sw; c.height = sh; const x = c.getContext("2d");
  x.translate(sw / 2, sh / 2); x.rotate(rot * Math.PI / 2); if (mirror) x.scale(-1, 1);
  x.drawImage(img, -img.width / 2, -img.height / 2); return c;
}
/* Opciones de geometría (todas con valores por defecto, así el panel de administración y los envíos antiguos siguen igual):
   scale  escala de las formas fijas · body  altura del cuerpo (mm) · draft  ángulo de desmoldeo (°)
   dome   abombado de la cara superior (mm) · mode  "alto" (relieve) o "grabado" (hundido)
   rot/mirror  orientación de la imagen · offx/offy  desplazamiento del motivo en % de la cara */
/* Semiesférico exacto: media esfera de radio R (alto = R) calculada en cada punto, sin suavizados que la deformen.
   El motivo se «envuelve» sobre la esfera (coordenadas medidas sobre la superficie desde el polo) y el relieve se
   levanta en la dirección de la normal. Además del mapa de alturas (volumen, alto, PNG) devuelve una malla 3D
   real (hm.mesh) para la vista y el STL: así los lados quedan igual de nítidos que la parte de arriba.
   o.cubrir: "" solo el logo · "envolver" la imagen cubre todo el bombón · "repetir" mosaico · "panal" malla de celdas */
function buildSemi(img0, o) {
  const cubrir = o.cubrir || "", panal = cubrir === "panal";
  const gen = !panal && o.src && o.src !== "imagen", useImg = !panal && !gen, img = useImg ? orient(img0, o.rot, o.mirror) : null, seed = (o.seed | 0) || 1;
  const R = Math.max(5, Math.min(100, o.w || o.size || 30)) / 2, Q = Math.PI / 2 * R, HALF = Math.PI / 2;
  const REL = Math.max(0, +o.relief || 0), engrave = o.mode === "grabado", cell = Math.min(20, Math.max(2, +o.malla || 6));
  const fadeAt = th => 1 - smoothstep((th - 1.47) / (HALF - 1.47));      // el relieve llega hasta ~84° y se apaga justo en la base
  let relFn;
  if (panal) {
    // malla de celdas uniforme sobre la esfera: puntos de Fibonacci y bordes de Voronoi (sin distorsión en ninguna zona)
    const Np = Math.max(12, Math.round(4 * Math.PI * R * R / (0.866 * cell * cell))), P = [];
    const ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < Np; i++) { const z = 1 - 2 * (i + 0.5) / Np; if (z < -0.35) continue; const rr = Math.sqrt(1 - z * z), a = i * ga + seed;
      P.push(rr * Math.cos(a), rr * Math.sin(a), z); }
    const w = Math.min(1.6, Math.max(0.5, 0.14 * cell)), soft = 0.35;
    relFn = (th, ph) => {
      const st = Math.sin(th), x = st * Math.cos(ph), y = st * Math.sin(ph), z = Math.cos(th); let d1 = -2, d2 = -2;
      for (let k = 0; k < P.length; k += 3) { const d = x * P[k] + y * P[k + 1] + z * P[k + 2]; if (d > d1) { d2 = d1; d1 = d; } else if (d > d2) d2 = d; }
      const gap = R * (Math.acos(Math.max(-1, Math.min(1, d2))) - Math.acos(Math.max(-1, Math.min(1, d1)))) / 2;   // distancia al borde de la celda
      const t = 1 - smoothstep((gap - w / 2) / soft + 0.5);
      return (engrave ? -t : t) * REL * fadeAt(th);
    };
  } else {
    // relieve en el plano «desenrollado» (u, v en mm sobre la superficie; el polo en el centro)
    const N = 2 * Math.ceil(Q / RES) + 9, C = (N - 1) / 2;
    let lum = new Float32Array(N * N);
    if (gen) { const f = 1 / (9 / RES); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) lum[y * N + x] = warped(x * f, y * f, seed); }
    else {
      const c = document.createElement("canvas"); c.width = c.height = N; const x = c.getContext("2d");
      x.fillStyle = o.invert ? "#000" : "#fff"; x.fillRect(0, 0, N, N);
      const ar = img.width / img.height;
      if (cubrir === "repetir") {                     // mosaico: la imagen repetida en piezas de «cell» mm por todo el bombón
        let tw = cell, th = cell / ar; if (th > cell) { th = cell; tw = cell * ar; }
        const n = Math.ceil(2 * Q / cell / 2) + 1;
        for (let r = -n; r <= n; r++) for (let k = -n; k <= n; k++)
          x.drawImage(img, C + 0.5 + (k * cell - tw / 2) / RES, C + 0.5 + (r * cell - th / 2) / RES, tw / RES, th / RES);
      } else {
        let iw, ih;
        if (cubrir === "envolver") { iw = ar >= 1 ? 2 * Q * ar : 2 * Q; ih = ar >= 1 ? 2 * Q : 2 * Q / ar; }   // el lado corto cubre todo el casquete
        else { const side = Math.min(2 * Q, 1.2 * R * Math.max(0.2, o.zoom || 1)); iw = side; ih = side / ar; if (ih > side) { ih = side; iw = side * ar; } }
        x.drawImage(img, C + 0.5 - iw / RES / 2, C + 0.5 - ih / RES / 2, iw / RES, ih / RES);
      }
      const px = x.getImageData(0, 0, N, N).data;
      for (let i = 0; i < N * N; i++) { const v = (0.299 * px[4 * i] + 0.587 * px[4 * i + 1] + 0.114 * px[4 * i + 2]) / 255; lum[i] = o.invert ? v : 1 - v; }
    }
    if (gen && o.invert) for (let i = 0; i < N * N; i++) lum[i] = 1 - lum[i];
    lum = blur(lum, N, N, o.smooth || 0);
    let lo = 1, hi = 0; for (let i = 0; i < N * N; i++) { lo = Math.min(lo, lum[i]); hi = Math.max(hi, lum[i]); }
    const g = Math.max(0.2, o.contrast || 1), levels = Math.round(Math.min(20, Math.max(0, o.terraces || 0)));
    let rel = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) { let t = hi > lo ? (lum[i] - lo) / (hi - lo) : 0; t = terrace(Math.pow(t, 1 / g), levels); rel[i] = (engrave ? -t : t) * REL; }
    rel = blur(rel, N, N, 1.0);                                         // cantos del relieve suaves (0,1 mm), solo del relieve
    const relAt = (u, v) => { const fx = C + u / RES, fy = C + v / RES; if (fx < 0 || fy < 0 || fx >= N - 1 || fy >= N - 1) return 0;
      const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, j = iy * N + ix;
      return (rel[j] * (1 - tx) + rel[j + 1] * tx) * (1 - ty) + (rel[j + N] * (1 - tx) + rel[j + N + 1] * tx) * ty; };
    relFn = (th, ph) => relAt(R * th * Math.cos(ph), R * th * Math.sin(ph)) * fadeAt(th);
  }
  // mapa de alturas (volumen, alto y PNG): punto a distancia (R + relieve) del centro, en la dirección de su normal
  const W = Math.round(2 * R / RES) + 6, H = W, cx = W / 2, h = new Float32Array(W * H), mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, dx = (x + 0.5 - cx) * RES, dy = (y + 0.5 - cx) * RES, r = Math.hypot(dx, dy);
    if (r > R) { h[i] = -1; continue; } mask[i] = 1;
    const ph = Math.atan2(dy, dx); let z = Math.sqrt(Math.max(0, R * R - r * r));
    for (let k = 0; k < 3; k++) { const e = relFn(Math.atan2(r, z), ph); z = Math.sqrt(Math.max(0, (R + e) * (R + e) - r * r)); }
    h[i] = Math.max(0.05, z); }
  // malla 3D real: anillos de latitud desde el polo hasta la base, más la tapa plana de abajo
  const mesh = (step = 0.15) => {
    step = Math.max(step, R / 100);
    const nT = Math.max(8, Math.ceil(Q / step)), nP = Math.max(24, Math.ceil(2 * Math.PI * R / step));
    const pos = new Float32Array(3 * (2 + nT * nP)), idx = [];
    const put = (k, X, Y, Z) => { pos[3 * k] = X; pos[3 * k + 1] = Y; pos[3 * k + 2] = Z; };
    put(0, 0, 0, R + relFn(0, 0));
    for (let t = 1; t <= nT; t++) { const th = t / nT * HALF, st = Math.sin(th), ct = t === nT ? 0 : Math.cos(th);
      for (let j = 0; j < nP; j++) { const ph = j / nP * 2 * Math.PI, rho = R + relFn(th, ph);
        put(1 + (t - 1) * nP + j, rho * st * Math.cos(ph), rho * st * Math.sin(ph), rho * ct); } }
    const bottom = 1 + nT * nP; put(bottom, 0, 0, 0);
    const v = (t, j) => 1 + (t - 1) * nP + ((j % nP) + nP) % nP;
    for (let j = 0; j < nP; j++) idx.push(0, v(1, j), v(1, j + 1));
    for (let t = 1; t < nT; t++) for (let j = 0; j < nP; j++) { const a = v(t, j), b = v(t, j + 1), c = v(t + 1, j), d = v(t + 1, j + 1); idx.push(a, c, d, a, d, b); }
    for (let j = 0; j < nP; j++) idx.push(bottom, v(nT, j + 1), v(nT, j));
    return { pos, idx: Uint32Array.from(idx) };
  };
  return { W, H, h, mask, wmm: 2 * R, hmm: 2 * R, plain: false, mesh };
}
export function buildHeights(img0, o) {
  if (o.shape === "semiesfera") return buildSemi(img0, o);
  // semiesférico: media esfera (alto = radio) con el motivo en el casquete central; sin borde redondeado ni cúpula aparte
  const SEMI = o.shape === "semiesfera";
  if (SEMI) o = { ...o, edgeRadius: 0, dome: 0, steps: 0, body: Math.min(50, (o.w || o.size || 30) / 2) };
  // tableta: base plana, marco en relieve alrededor y la imagen llenando el panel interior (como una tableta de chocolate)
  const TAB = o.shape === "tableta";
  if (TAB) o = { ...o, edgeRadius: 0, dome: 0, steps: 0, contain: false, pattern: false };
  const gen = o.src && o.src !== "imagen", img = gen ? null : orient(img0, o.rot, o.mirror), seed = (o.seed | 0) || 1;
  const DR = Math.tan(Math.min(20, Math.max(3, o.draft || 8)) * Math.PI / 180), BODY = Math.min(50, Math.max(3, o.body || BODY_MM));
  // borde superior redondeado: arco de radio R tangente a la pared con desmoldeo y a la cara de arriba
  const RT = Math.min(Math.max(0, +o.edgeRadius || 0), Math.max(0, BODY - 0.5)), SQ = Math.sqrt(1 + DR * DR);
  const CZ = BODY - RT, CX = RT * SQ + DR * CZ, DT = CX - RT / SQ;   // centro del arco (en distancia al canto) y punto de tangencia
  const EDGE_D = RT > 0 ? CX : BODY * DR;                             // distancia al canto donde empieza la cara plana
  // marco de la tableta: alto FH sobre el panel, ancho FW; paredes con desmoldeo por fuera y por dentro
  const FW = TAB ? Math.min(6, Math.max(2.5, Math.min(o.w || 150, o.h || 80) * 0.04)) : 0, FH = TAB ? Math.max(1.2, +o.relief || 1.5) : 0;
  const F0 = (BODY + FH) * DR, INNER = F0 + FW + FH * DR;               // INNER: distancia al canto donde empieza el panel
  let fp;
  let full = null;                                  // «imagen completa»: zona de la cara donde cabe la imagen entera
  if (gen && o.shape === "contorno") fp = footprint("redondo", (o.size || 34) / 30);   // sin imagen no hay contorno: redondo del tamaño elegido
  else if (o.shape === "imagen") {
    const L = o.size || 34, inset = Math.max(MARGIN_MM, EDGE_D) + 0.6 + Math.min(4, Math.max(0, o.rock || 0));
    const ar = gen ? 1 : img.width / img.height, innerL = Math.max(4, L - 2 * inset);
    let iw = ar >= 1 ? innerL : innerL * ar, ih = ar >= 1 ? innerL / ar : innerL;
    const w = Math.max(10, iw + 2 * inset), h = Math.max(10, ih + 2 * inset);   // un lado nunca baja de 10 mm
    fp = rectFP(w, h, Math.min(3, Math.min(w, h) * 0.15));
    full = { x: 3 + (w - iw) / 2 / RES, y: 3 + (h - ih) / 2 / RES, w: iw / RES, h: ih / RES };
  }
  else if (o.shape === "contorno") {                   // 2 pasadas: la FIGURA (no la imagen) mide el tamaño elegido
    const want = o.size || 34; fp = contourFootprint(img, want);
    const bb = bbox(fp.m, fp.W, fp.H), got = Math.max(bb.w, bb.h);
    if (got > 0 && !fp.plain) fp = contourFootprint(img, Math.min(want * 4, want * want / got));
  } else if (o.w && o.h) fp = footprintWH(o.shape, o.w, o.h, o.radius, o.silueta);
  else fp = footprint(o.shape, o.scale || 1);
  // borde de roca: la silueta se «muerde» con ruido (cantos irregulares, como piedra partida)
  const rock = Math.min(4, Math.max(0, o.rock || 0));
  if (rock > 0) {
    const d0 = distance(fp), f = 1 / (2.2 / RES);
    for (let y = 0; y < fp.H; y++) for (let x = 0; x < fp.W; x++) { const i = y * fp.W + x;
      if (fp.m[i] && d0[i] < rock * fbm(x * f, y * f, seed + 7, 4) * 1.6) fp.m[i] = 0; }
    // cantos limpios: suavizar, una sola pieza y sin agujeros (la malla del STL debe quedar cerrada)
    const soft = blur(Float32Array.from(fp.m), fp.W, fp.H, 0.3 / RES);
    for (let i = 0; i < fp.W * fp.H; i++) fp.m[i] = soft[i] > 0.5 ? 1 : 0;
    largest(fp.m, fp.W, fp.H);
    const out = new Uint8Array(fp.W * fp.H), st = [];
    for (let x = 0; x < fp.W; x++) st.push(x, (fp.H - 1) * fp.W + x);
    for (let y = 0; y < fp.H; y++) st.push(y * fp.W, y * fp.W + fp.W - 1);
    while (st.length) { const i = st.pop(); if (out[i] || fp.m[i]) continue; out[i] = 1; const x = i % fp.W;
      if (x > 0) st.push(i - 1); if (x < fp.W - 1) st.push(i + 1); if (i >= fp.W) st.push(i - fp.W); if (i < fp.W * (fp.H - 1)) st.push(i + fp.W); }
    for (let i = 0; i < fp.W * fp.H; i++) fp.m[i] = out[i] ? 0 : 1;
  }
  const { W, H, m } = fp, d = distance(fp);
  let lum = new Float32Array(W * H);
  if (gen) {                                        // relieve generativo, sin imagen
    const f = 1 / (9 / RES); let dm = 0; for (let i = 0; i < W * H; i++) if (m[i] && d[i] > dm) dm = d[i];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, n = warped(x * f, y * f, seed);
      if (o.src === "geoda") { const u = dm > 0 ? Math.min(1, d[i] / dm) : 0; lum[i] = Math.min(1, Math.max(0, 1.05 - 0.95 * smoothstep((u - 0.15) / 0.85) + 0.35 * (n - 0.5))); }
      else lum[i] = n; }                            // «estratos»: curvas de nivel arremolinadas
  } else if (SEMI) {
    // semiesférico: el logo se «envuelve» sobre la esfera (la distancia se mide sobre la superficie desde el polo),
    // así puede crecer y bajar por los lados sin estirarse
    const R = (W - 6) / 2 * RES, Q = Math.PI / 2 * R, N = Math.ceil(2 * Q / RES) + 2;
    const uc = document.createElement("canvas"); uc.width = uc.height = N; const ux = uc.getContext("2d");
    ux.fillStyle = o.invert ? "#000" : "#fff"; ux.fillRect(0, 0, N, N);
    const side = Math.min(2 * Q, 1.2 * R * Math.max(0.2, o.zoom || 1)), ar = img.width / img.height;
    let iw = side, ih = side / ar; if (ih > side) { ih = side; iw = side * ar; }
    ux.drawImage(img, (N - iw / RES) / 2, (N - ih / RES) / 2, iw / RES, ih / RES);
    const up = ux.getImageData(0, 0, N, N).data;
    for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
      const i = y * W + xx, dx = (xx + 0.5 - W / 2) * RES, dy = (y + 0.5 - H / 2) * RES, r = Math.hypot(dx, dy);
      const k = r > 1e-6 ? R * Math.asin(Math.min(1, r / R)) / r : 1;
      const ix = Math.min(N - 1, Math.max(0, Math.round(N / 2 + dx * k / RES))), iy = Math.min(N - 1, Math.max(0, Math.round(N / 2 + dy * k / RES)));
      const q = 4 * (iy * N + ix); let v = (0.299 * up[q] + 0.587 * up[q + 1] + 0.114 * up[q + 2]) / 255;
      if (!o.invert) v = 1 - v; lum[i] = v;
    }
  } else {
  // imagen ajustada (cover) dentro de la cara superior
  const c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d");
  if (fp.place) {                                 // contorno: la imagen entera, en su sitio respecto a la silueta
    x.fillStyle = `rgb(${fp.bg.map(Math.round).join(",")})`; x.fillRect(0, 0, W, H);
    const z = Math.min(1, Math.max(0.2, o.zoom || 1)), pw = fp.place.w * z, ph = fp.place.h * z;   // en la silueta, el logo se puede achicar dentro de su forma
    x.drawImage(img, fp.place.x + (fp.place.w - pw) / 2, fp.place.y + (fp.place.h - ph) / 2, pw, ph);
  } else if (full) {                              // imagen completa: entera, sin recortes, dentro de la cara plana
    x.fillStyle = o.invert ? "#000" : "#fff"; x.fillRect(0, 0, W, H);
    x.drawImage(img, full.x, full.y, full.w, full.h);
  } else if (o.pattern) {                         // mosaico: el logo repetido en trama sobre toda la cara (empresas)
    x.fillStyle = o.invert ? "#000" : "#fff"; x.fillRect(0, 0, W, H);
    const tileMM = Math.min(24, Math.max(4, o.patSize || 10)), gapMM = Math.min(10, Math.max(0, o.patGap ?? 2));
    const tile = tileMM / RES, step = (tileMM + gapMM) / RES, type = o.patType || "grid";
    const iar = img.width / img.height; let tw = tile, th = tile / iar; if (th > tile) { th = tile; tw = tile * iar; }
    const ox = (o.offx || 0) / 100 * W, oy = (o.offy || 0) / 100 * H, cx0 = W / 2 + ox, cy0 = H / 2 + oy;
    const n = Math.ceil(Math.max(W, H) / step) + 2;
    for (let r = -n; r <= n; r++) for (let c = -n; c <= n; c++) {
      let px = cx0 + c * step, py = cy0 + r * step;
      if (type === "brick" && ((((r % 2) + 2) % 2))) px += step / 2;         // filas pares desplazadas media columna
      if (type === "diagonal") px += r * step * 0.5;                        // cada fila corrida, trama diagonal
      if (px + tw / 2 < 0 || px - tw / 2 > W || py + th / 2 < 0 || py - th / 2 > H) continue;
      x.drawImage(img, px - tw / 2, py - th / 2, tw, th);
    }
  } else if (TAB) {                               // tableta: la imagen llena el panel interior (recorte centrado), sin invadir el marco
    x.fillStyle = o.invert ? "#000" : "#fff"; x.fillRect(0, 0, W, H);
    const ins = (INNER + 0.6) / RES, rx = 3 + ins, ry = 3 + ins, rw = Math.max(4, W - 6 - 2 * ins), rh = Math.max(4, H - 6 - 2 * ins);
    const sc = Math.max(rw / img.width, rh / img.height) * Math.min(1, o.zoom || 1), iw = img.width * sc, ih = img.height * sc;
    x.save(); x.beginPath(); x.rect(rx, ry, rw, rh); x.clip();
    x.drawImage(img, rx + (rw - iw) / 2, ry + (rh - ih) / 2, iw, ih); x.restore();
  } else if (o.contain) {                         // logo completo: sin recortar, centrado dentro de la forma fija (empresas)
    x.fillStyle = o.invert ? "#000" : "#fff"; x.fillRect(0, 0, W, H);
    const inset = Math.max(MARGIN_MM, EDGE_D) + 0.6;
    let innerW = Math.max(4, W * RES - 2 * inset), innerH = Math.max(4, H * RES - 2 * inset);
    if (SEMI) innerW = innerH = Math.max(4, (W - 6) * RES / 2 * 1.2);   // cuadrado dentro del casquete donde la esfera aún es poco inclinada
    const ar = img.width / img.height; let iw = innerW, ih = innerW / ar;
    if (ih > innerH) { ih = innerH; iw = innerH * ar; }
    const z = Math.min(1, o.zoom || 1); iw *= z; ih *= z;          // el zoom solo puede achicar: nunca recorta el logo
    const ox = (o.offx || 0) / 100 * W, oy = (o.offy || 0) / 100 * H;
    x.drawImage(img, (W - iw / RES) / 2 + ox, (H - ih / RES) / 2 + oy, iw / RES, ih / RES);
  } else {
    x.fillStyle = o.invert ? "#000" : "#fff"; x.fillRect(0, 0, W, H);
    const sc = Math.max(W / img.width, H / img.height) * (o.zoom || 1), ox = (o.offx || 0) / 100 * W, oy = (o.offy || 0) / 100 * H;
    x.drawImage(img, (W - img.width * sc) / 2 + ox, (H - img.height * sc) / 2 + oy, img.width * sc, img.height * sc);
  }
  const px = x.getImageData(0, 0, W, H).data;
  for (let i = 0; i < W * H; i++) { let v = (0.299 * px[4 * i] + 0.587 * px[4 * i + 1] + 0.114 * px[4 * i + 2]) / 255;
    if (!o.invert) v = 1 - v;                        // lo oscuro de la imagen queda en relieve
    lum[i] = v; }
  }
  if (gen && o.invert) for (let i = 0; i < W * H; i++) lum[i] = 1 - lum[i];
  // engrosar trazos: las líneas finas de un logo (menos de ~0,3 mm) no se marcan en el chocolate; se ensanchan
  const thick = Math.min(0.6, Math.max(0, o.thick || 0)), rad = Math.round(thick / 2 / RES);
  if (!gen && rad > 0) {
    const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let mx = 0; for (let k = -rad; k <= rad; k++) { const v = lum[y * W + Math.min(W - 1, Math.max(0, x + k))]; if (v > mx) mx = v; } tmp[y * W + x] = mx; }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let mx = 0; for (let k = -rad; k <= rad; k++) { const v = tmp[Math.min(H - 1, Math.max(0, y + k)) * W + x]; if (v > mx) mx = v; } out[y * W + x] = mx; }
    lum = out;
  }
  lum = blur(lum, W, H, o.smooth);
  let lo = 1, hi = 0; for (let i = 0; i < W * H; i++) if (m[i]) { lo = Math.min(lo, lum[i]); hi = Math.max(hi, lum[i]); }
  const g = Math.max(0.2, o.contrast || 1), engrave = o.mode === "grabado", dome = Math.min(4, Math.max(0, o.dome || 0));
  let dmax = 0; for (let i = 0; i < W * H; i++) if (m[i] && d[i] > dmax) dmax = d[i];
  const edge = TAB ? INNER + 0.4 : Math.max(fp.place ? 0.9 : MARGIN_MM, EDGE_D);            // el motivo empieza donde termina la pared (o el redondeo)
  const levels = Math.round(Math.min(20, Math.max(0, o.terraces || 0))), steps = Math.round(Math.min(8, Math.max(0, o.steps || 0)));
  const tex = Math.min(1, Math.max(0, o.texture || 0)), tf = 1 / (0.8 / RES);
  const hgt = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (!m[i]) { hgt[i] = -1; continue; }
    let body = Math.min(d[i] / DR, BODY);
    if (TAB) body = Math.min(d[i] / DR, BODY + FH, Math.max(BODY, BODY + FH - (d[i] - F0 - FW) / DR));   // marco
    let semiFade = 1;
    if (SEMI) {                                     // perfil de media esfera; al pie, la pared con desmoldeo (sin contrasalidas)
      const xs = i % W, ys = (i - xs) / W, R = (W - 6) / 2, rr = Math.hypot(xs + 0.5 - W / 2, ys + 0.5 - H / 2) / R;
      body = Math.min(d[i] / DR, BODY * Math.sqrt(Math.max(0, 1 - rr * rr)));
      const cz = Math.sqrt(Math.max(0, 1 - rr * rr));            // coseno de la inclinación de la esfera en ese punto
      semiFade = Math.min(1, Math.max(0, (cz - 0.1) / 0.2)) / Math.max(0.45, cz);   // en los lados se compensa para que se note igual; solo se apaga al pie
    }
    if (RT > 0 && d[i] > DT) body = d[i] >= CX ? BODY : CZ + Math.sqrt(Math.max(0, RT * RT - (CX - d[i]) * (CX - d[i])));
    // paredes escalonadas (zigurat): cada piso entra hacia dentro, así nunca hay contrasalidas
    if (steps > 0) { const sh = BODY / steps, span = STEP_MM + sh * DR, k = Math.floor(d[i] / span), r = d[i] - k * span;
      body = Math.min(BODY, k * sh + Math.min(sh, r / DR)); }
    const u = dmax > 0 ? Math.min(1, d[i] / dmax) : 0, cap = dome * (1 - (1 - u) * (1 - u));   // cúpula suave, 0 en el canto
    let t = hi > lo ? (lum[i] - lo) / (hi - lo) : 0;
    t = terrace(Math.pow(t, 1 / g), levels);
    const v = t, plateau = Math.min(1, Math.max(0, (d[i] - edge) / 0.6)) * semiFade;
    const x = i % W, y = (i - x) / W, rough = tex ? tex * 0.45 * (fbm(x * tf, y * tf, seed + 31, 2) - 0.5) * plateau : 0;
    hgt[i] = Math.max(0.05, body + cap + (engrave ? (1 - v) : v) * o.relief * plateau + rough);
  }
  const sm = blur(hgt.map(v => Math.max(v, 0)), W, H, levels || tex ? 1.8 : 1.0);   // cantos suaves (0,1–0,2 mm)
  for (let i = 0; i < W * H; i++) hgt[i] = m[i] ? Math.max(0.05, sm[i]) : -1;
  const bb = bbox(m, W, H);
  return { W, H, h: hgt, mask: m, wmm: bb.w, hmm: bb.h, plain: !!fp.plain };
}
// ---------------------------------------------------------------- bombón paramétrico «Caracola áurea»
/* Cúpula alargada (media elipse) con falda de desmoldeo y una caracola en sobrerrelieve envuelta sobre ella:
   cada vuelta mide 1/φ de la anterior. El relieve se aplica a lo largo de la normal de la cúpula y se mide sobre
   la superficie desde el polo. Para que se desmolde, se toma la envolvente vista desde arriba (sin contrasalidas)
   y se limita su pendiente a 90° − desmoldeo del relieve. El resultado es un mapa de alturas como el de las imágenes,
   así que la vista 3D, las cavidades, el molde, el STL y el guardado son los mismos.
   o = {radio, alto, largo, relieve, giro, draft, draftRel} en mm y grados. */
const PHI = (1 + Math.sqrt(5)) / 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, +v || 0));
export function buildCaracola(o) {
  const R0 = clamp(o.radio ?? 20, 8, 35), REL = clamp(o.relieve ?? 2, 0.3, 4), H = Math.max(REL + 4, clamp(o.alto ?? 30, 6, 50));
  const L = clamp(o.largo ?? 30, 6, 80), gir = (o.giro || 0) * Math.PI / 180;
  const K = 1 / Math.tan(clamp(o.draft ?? 10, 3, 20) * Math.PI / 180), C = H - REL;
  // media elipse de semieje a hasta que la pared llega a la pendiente de desmoldeo; luego falda recta. Se busca a para que la base mida R0.
  const prof = a => { const q = K * a / C, t = q / Math.sqrt(1 + q * q), r1 = a * t, z1 = C * Math.sqrt(1 - t * t); return { a, r1, z1, RB: r1 + z1 / K }; };
  let lo = R0 * 0.3, hi = R0; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (prof(m).RB > R0) hi = m; else lo = m; }
  const { a, r1, z1, RB } = prof((lo + hi) / 2);
  const zr = r => r <= r1 ? C * Math.sqrt(Math.max(0, 1 - (r / a) ** 2)) : Math.max(0, z1 - (r - r1) * K);
  const dzr = r => r < r1 ? -C * r / (a * a * Math.sqrt(Math.max(1e-12, 1 - (r / a) ** 2))) : -K;
  // longitud de arco desde el polo (tabla)
  const dS = 0.005, nS = Math.ceil(RB / dS) + 2, arcT = new Float64Array(nS);
  for (let i = 1; i < nS; i++) { const r = (i - 0.5) * dS; arcT[i] = arcT[i - 1] + dS * Math.sqrt(1 + dzr(Math.min(r, RB)) ** 2); }
  const arc = r => { const f = r / dS, i = Math.min(nS - 2, Math.floor(f)); return arcT[i] + (arcT[i + 1] - arcT[i]) * (f - i); };
  // la caracola en planta (vista lateral), raster de 0,05 mm
  const px = 0.05, W2 = Math.ceil(L * 1.15 / px), H2 = Math.ceil(L * 0.85 / px), k = L / 30;
  const sh = []; let rx = 7.6 * k, ry = 7.4 * k, cx = 3.2 * k, cy = 0.9 * k;
  sh.push([cx, cy, rx, ry, 1]);
  for (let n = 1; n <= 6; n++) { const nrx = rx / PHI, nry = ry / PHI; cx -= rx * 0.8 + nrx * 0.35; cy -= 0.15 * k / n; rx = nrx; ry = nry; sh.push([cx, cy, rx * 1.05, ry, Math.max(0.42, PHI ** (-0.55 * n))]); }
  sh.push([7.9 * k, -3.3 * k, 5.6 * k, 4.4 * k, 0.92]);                    // lóbulo de la abertura
  let rel = new Float32Array(W2 * H2); const ins = new Uint8Array(W2 * H2);
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
    const u = (x - W2 / 2) * px, v = (y - H2 / 2) * px; let h1 = 0, h2 = 0;
    for (const [sx, sy, ra, rb, hh] of sh) { const d2 = ((u - sx) / ra) ** 2 + ((v - sy) / rb) ** 2; if (d2 >= 1) continue;
      const h = hh * Math.pow(1 - d2, 0.4); if (h > h1) { h2 = h1; h1 = h; } else if (h > h2) h2 = h; }
    const i = y * W2 + x; ins[i] = h1 > 0 ? 1 : 0;
    rel[i] = h1 - (h2 > 0.05 ? 0.22 * Math.exp(-(((h1 - h2) / 0.06) ** 2)) : 0);   // suturas donde se tocan dos vueltas
  }
  // bordes con pendiente limitada (distancia al borde, chaflán 3-4)
  const dd = new Float32Array(W2 * H2), INF = 1e9;
  for (let i = 0; i < W2 * H2; i++) dd[i] = ins[i] ? INF : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= W2 || y >= H2) ? 0 : dd[y * W2 + x];
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { const i = y * W2 + x; if (dd[i]) dd[i] = Math.min(dd[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4); }
  for (let y = H2 - 1; y >= 0; y--) for (let x = W2 - 1; x >= 0; x--) { const i = y * W2 + x; if (dd[i]) dd[i] = Math.min(dd[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4); }
  for (let i = 0; i < W2 * H2; i++) rel[i] = Math.max(0, Math.min(rel[i] * REL, dd[i] / 3 * px * 1.2));
  rel = blur(rel, W2, H2, 1.6);
  let rmax = 0; for (let i = 0; i < W2 * H2; i++) if (rel[i] > rmax) rmax = rel[i];
  if (rmax > 0) for (let i = 0; i < W2 * H2; i++) rel[i] *= REL / rmax;
  const cg = Math.cos(gir), sg = Math.sin(gir);
  const relAt = (x0, y0) => { const x = x0 * cg + y0 * sg, y = -x0 * sg + y0 * cg, fx = x / px + W2 / 2, fy = y / px + H2 / 2;
    if (fx < 0 || fy < 0 || fx >= W2 - 1 || fy >= H2 - 1) return 0; const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, j = iy * W2 + ix;
    return (rel[j] * (1 - tx) + rel[j + 1] * tx) * (1 - ty) + (rel[j + W2] * (1 - tx) + rel[j + W2 + 1] * tx) * ty; };
  // rejilla final (0,1 mm): cúpula + lo que sube el relieve, medido en la posición exacta de cada punto desplazado
  const G = 2 * Math.ceil((RB + 0.4) / RES) + 1, half = (G - 1) / 2 * RES, base = new Float32Array(G * G), dl = new Float32Array(G * G);
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) base[y * G + x] = zr(Math.hypot(x * RES - half, y * RES - half));
  const sMax = Math.hypot(L * 0.575, L * 0.425) + 0.5, step = 0.03;
  for (let r = 0; r < Math.min(RB, r1); r += step) {
    const s = arc(r); if (s > sMax) break;
    const na = Math.max(24, Math.ceil(2 * Math.PI * r / step)), d = dzr(r), nn = Math.sqrt(1 + d * d), nrad = -d / nn, nz = 1 / nn, z = zr(r);
    for (let j = 0; j < na; j++) { const p = 2 * Math.PI * j / na, c = Math.cos(p), sn = Math.sin(p), h = relAt(s * c, s * sn); if (h <= 1e-4) continue;
      const X = (r + h * nrad) * c, Y = (r + h * nrad) * sn, D = z + h * nz - zr(Math.hypot(X, Y));
      const ix = Math.round((X + half) / RES), iy = Math.round((Y + half) / RES); if (ix < 0 || iy < 0 || ix >= G || iy >= G) continue;
      const q = iy * G + ix; if (D > dl[q]) dl[q] = D; }
  }
  // pendiente máxima 90° − desmoldeo del relieve: dilatación con un cono (propagación en dos pasadas)
  const F = new Float32Array(G * G); for (let i = 0; i < G * G; i++) F[i] = base[i] + dl[i];
  // +1,5°: la rejilla y el cono octogonal restan algo de ángulo; así el STL queda en el valor pedido o por encima
  const kk = Math.tan((90 - clamp(o.draftRel ?? 5, 2, 15) - 1.5) * Math.PI / 180) * RES, kd = kk * Math.SQRT2;
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const i = y * G + x; let v = F[i];
      if (x > 0) v = Math.max(v, F[i - 1] - kk); if (y > 0) { v = Math.max(v, F[i - G] - kk); if (x > 0) v = Math.max(v, F[i - G - 1] - kd); if (x < G - 1) v = Math.max(v, F[i - G + 1] - kd); } F[i] = v; }
    for (let y = G - 1; y >= 0; y--) for (let x = G - 1; x >= 0; x--) { const i = y * G + x; let v = F[i];
      if (x < G - 1) v = Math.max(v, F[i + 1] - kk); if (y < G - 1) { v = Math.max(v, F[i + G] - kk); if (x < G - 1) v = Math.max(v, F[i + G + 1] - kd); if (x > 0) v = Math.max(v, F[i + G - 1] - kd); } F[i] = v; }
  }
  const h = new Float32Array(G * G), mask = new Uint8Array(G * G);
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const i = y * G + x, r = Math.hypot(x * RES - half, y * RES - half);
    if (r >= RB) { h[i] = -1; continue; } mask[i] = 1; const d = F[i] - base[i]; h[i] = Math.max(0.05, base[i] + (r < r1 - 0.5 && d > 1e-4 ? d : 0)); }
  return { W: G, H: G, h, mask, wmm: 2 * RB, hmm: 2 * RB, plain: false };
}
export function stats(hm) {
  if (hm.vol != null) return { ml: hm.vol / 1000, alto: hm.zmax };   // modelo STL: volumen real de la malla
  let vol = 0, max = 0; for (let i = 0; i < hm.W * hm.H; i++) if (hm.mask[i]) { vol += hm.h[i] * RES * RES; max = Math.max(max, hm.h[i]); }
  return { ml: vol / 1000, alto: max };
}

// ---------------------------------------------------------------- PNG de alturas (16 bits en R+G, máscara en B)
export function encodePNG(hm, hmax) {
  const c = document.createElement("canvas"); c.width = hm.W; c.height = hm.H; const x = c.getContext("2d");
  const im = x.createImageData(hm.W, hm.H);
  for (let i = 0; i < hm.W * hm.H; i++) {
    const v = hm.mask[i] ? Math.round(Math.max(0, hm.h[i]) / hmax * 65535) : 0;
    im.data[4 * i] = v >> 8; im.data[4 * i + 1] = v & 255; im.data[4 * i + 2] = hm.mask[i] ? 255 : 0; im.data[4 * i + 3] = 255;
  }
  x.putImageData(im, 0, 0); return c.toDataURL("image/png");
}
export async function decodePNG(url, hmax) {
  const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const x = c.getContext("2d");
  x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, img.width, img.height).data, n = img.width * img.height;
  const h = new Float32Array(n), mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) { mask[i] = d[4 * i + 2] > 127 ? 1 : 0; h[i] = mask[i] ? ((d[4 * i] << 8) + d[4 * i + 1]) / 65535 * hmax : -1; }
  return { W: img.width, H: img.height, h, mask };
}

// ---------------------------------------------------------------- STL binario (malla cerrada, sin contrasalidas)
function downsample(hm, step) {                   // para moldes con muchas cavidades (MoldBoxer remalla de todos modos)
  if (step <= 1) return hm;
  const W = Math.floor((hm.W - 1) / step) + 1, H = Math.floor((hm.H - 1) / step) + 1, h = new Float32Array(W * H), mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * step) * hm.W + x * step; h[y * W + x] = hm.h[i]; mask[y * W + x] = hm.mask[i]; }
  return { W, H, h, mask };
}
/* Postura de la pieza (velas): lay.pose = {depie}. «De pie» gira la pieza 90° sobre el eje X: la cara con la imagen
   mira al frente y el lado de arriba de la imagen queda arriba (es por donde entra la mecha y empieza a quemarse).
   Es una rotación pura (no un espejo), así que el orden de los triángulos no cambia. */
const posar = pose => pose && pose.depie ? (x, y, z) => [x, -z, y] : (x, y, z) => [x, y, z];
function triSTL(dv, o, a, b, c) {                 // escribe un triángulo (normal calculada de los vértices ya colocados)
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
  for (const v of [nx / l, ny / l, nz / l, ...a, ...b, ...c]) { dv.setFloat32(o, v, true); o += 4; }
  dv.setUint16(o, 0, true); return o + 2;
}
/* lay = {cols, rows, px, py}: copias de la cavidad separadas px/py mm (de centro a centro). Cada cavidad es un sólido cerrado. */
export function toSTL(hm0, lay = { cols: 1, rows: 1, px: 0, py: 0 }) {
  if (hm0.mesh) return meshSTL(hm0, lay);
  const n0 = lay.cols * lay.rows, step = lay.step || (n0 > 4 ? 2 : 1), R = RES * step, hm = downsample(hm0, step);
  const { W, H, h, mask } = hm, inside = new Uint8Array(W * H), V = new Uint8Array(W * H), ring = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) inside[i] = mask[i] && h[i] > 0 ? 1 : 0;
  // puntos de contacto solo en diagonal (darían una malla no cerrada): se rellenan
  const hh = Float32Array.from(h);
  for (let it = 0, fixed = 1; it < 30 && fixed; it++) { fixed = 0; for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
    const a = y * W + x, b = a + 1, c = a + W, d = c + 1;
    if (inside[a] && inside[d] && !inside[b] && !inside[c]) { inside[b] = inside[c] = 1; hh[b] = hh[c] = (hh[a] + hh[d]) / 2; fixed++; }
    else if (inside[b] && inside[c] && !inside[a] && !inside[d]) { inside[a] = inside[d] = 1; hh[a] = hh[d] = (hh[b] + hh[c]) / 2; fixed++; }
  } }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (inside[i]) { V[i] = 1; continue; }
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < W && yy < H && inside[yy * W + xx]) { V[i] = 1; ring[i] = 1; } } }
  const top = new Int32Array(W * H).fill(-1), bot = new Int32Array(W * H).fill(-1), P = [];
  for (let i = 0; i < W * H; i++) if (V[i]) { top[i] = P.length / 3; P.push((i % W) * R, (H - 1 - Math.floor(i / W)) * R, inside[i] ? Math.max(0.05, hh[i]) : 0); }
  for (let i = 0; i < W * H; i++) if (V[i]) { if (inside[i]) { bot[i] = P.length / 3; P.push((i % W) * R, (H - 1 - Math.floor(i / W)) * R, 0); } else bot[i] = top[i]; }
  const tris = [], isRing = i => ring[i];
  const add = (a, b, c, ia, ib, ic) => { if (isRing(ia) && isRing(ib) && isRing(ic)) return; tris.push(a, b, c); };
  for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
    const a = y * W + x, b = a + 1, c = a + W, d = c + 1;
    if (!(V[a] && V[b] && V[c] && V[d])) continue;
    add(top[a], top[c], top[b], a, c, b); add(top[b], top[c], top[d], b, c, d);
    add(bot[a], bot[b], bot[c], a, b, c); add(bot[b], bot[d], bot[c], b, d, c);
  }
  const n1 = tris.length / 3, n = n1 * n0, buf = new ArrayBuffer(84 + 50 * n), dv = new DataView(buf);
  const head = "Bobmoulds - bombon personalizado (mm)"; for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
  dv.setUint32(80, n, true);
  let o = 84; const pz = posar(lay.pose);
  for (let ry = 0; ry < lay.rows; ry++) for (let cx = 0; cx < lay.cols; cx++) {
    const ox = cx * lay.px, oy = (lay.rows - 1 - ry) * lay.py;
    for (let t = 0; t < n1; t++) {
      const A = tris[3 * t] * 3, B = tris[3 * t + 1] * 3, C = tris[3 * t + 2] * 3;
      o = triSTL(dv, o, pz(P[A] + ox, P[A + 1] + oy, P[A + 2]), pz(P[B] + ox, P[B + 1] + oy, P[B + 2]), pz(P[C] + ox, P[C + 1] + oy, P[C + 2]));
    }
  }
  return new Blob([buf], { type: "model/stl" });
}

/* STL de una malla 3D real (semiesférico). Misma colocación que el mapa de alturas: centro en (W/2, H/2)·RES, eje Y invertido. */
function meshSTL(hm, lay) {
  const n0 = lay.cols * lay.rows, st = lay.step || (n0 > 4 ? 2 : 1), M = hm.mesh(0.1 * st), P = M.pos, I = M.idx, n1 = I.length / 3, n = n1 * n0;
  const cx = hm.W / 2 * RES, cy = hm.H / 2 * RES, buf = new ArrayBuffer(84 + 50 * n), dv = new DataView(buf);
  const head = "Bobmoulds - bombon semiesferico (mm)"; for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
  dv.setUint32(80, n, true); let o = 84;
  const X = k => P[3 * k] + cx, Y = k => cy - P[3 * k + 1], Z = k => P[3 * k + 2], pz = posar(lay.pose);
  for (let ry = 0; ry < lay.rows; ry++) for (let cxi = 0; cxi < lay.cols; cxi++) {
    const ox = cxi * lay.px, oy = (lay.rows - 1 - ry) * lay.py;
    for (let t = 0; t < n1; t++) {
      const A = I[3 * t], B = I[3 * t + 2], C = I[3 * t + 1];     // el eje Y invertido es un espejo: se invierte el orden
      o = triSTL(dv, o, pz(X(A) + ox, Y(A) + oy, Z(A)), pz(X(B) + ox, Y(B) + oy, Z(B)), pz(X(C) + ox, Y(C) + oy, Z(C)));
    }
  }
  return new Blob([buf], { type: "model/stl" });
}

// ---------------------------------------------------------------- vista 3D
/* Acabados de la vista previa. Los «manteca de cacao» simulan bombones pintados con manteca de cacao de colores:
   solo cambian la vista, no la geometría ni el molde. */
export const FINISHES = {
  negro: { color: 0x3a1d10 }, leche: { color: 0x6e3c1f }, blanco: { color: 0xe6d6b4 },
  lava: { ramp: [0x2a0c2e, 0x6d2a6b, 0xb3305a, 0xe8502a, 0xf59a3b, 0xffe2a8] },
  oceano: { ramp: [0x081a2e, 0x0f4a6e, 0x1f8a9c, 0x6cc7c2, 0xe8f4ea] },
  oro: { ramp: [0x2b1606, 0x6b3d12, 0xb07a2a, 0xe0b25a, 0xfff1c4] },
  // jabón y vela: colores suaves y acabado mate o satinado, para que no parezca chocolate
  jabon_lavanda: { color: 0xb8a2dc, rough: 0.6, clear: 0.08 }, jabon_menta: { color: 0x9ad6bf, rough: 0.6, clear: 0.08 },
  jabon_rosa: { color: 0xf2b5c4, rough: 0.6, clear: 0.08 }, jabon_miel: { color: 0xf0c27a, rough: 0.35, clear: 0.35 },
  vela: { color: 0xf4ecda, rough: 0.5, clear: 0.12, sheen: 0.6 },
};
export function viewer(el) {
  const W = el.clientWidth || 640, H = Math.round(W * 0.66);
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(W, H); r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  r.shadowMap.enabled = true; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.25; r.outputColorSpace = THREE.SRGBColorSpace;
  el.innerHTML = ""; el.appendChild(r.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0xf6ece3);
  scene.add(new THREE.HemisphereLight(0xfff0dd, 0x20140c, 0.9));
  const k = new THREE.DirectionalLight(0xfff0dd, 3.2); k.position.set(-40, 50, 35); k.castShadow = true; k.shadow.mapSize.set(1024, 1024);
  Object.assign(k.shadow.camera, { left: -130, right: 130, top: 130, bottom: -130 }); scene.add(k);
  const rim = new THREE.DirectionalLight(0xffc690, 1.8); rim.position.set(40, 20, -40); scene.add(rim);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.MeshStandardMaterial({ color: 0xeadccf, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const cam = new THREE.PerspectiveCamera(30, W / H, 1, 1000);
  let az = 0.55, el_ = 0.75, dist = 70, minD = 35, maxD = 140, group = null, tgt = 3;
  const place = () => { cam.position.set(dist * Math.cos(el_) * Math.sin(az), dist * Math.sin(el_), dist * Math.cos(el_) * Math.cos(az)); cam.lookAt(0, tgt, 0); r.render(scene, cam); };
  let drag = null;
  r.domElement.addEventListener("pointerdown", e => { drag = [e.clientX, e.clientY]; r.domElement.setPointerCapture(e.pointerId); });
  r.domElement.addEventListener("pointermove", e => { if (!drag) return; az -= (e.clientX - drag[0]) * 0.01; el_ = Math.min(1.45, Math.max(0.15, el_ + (e.clientY - drag[1]) * 0.01)); drag = [e.clientX, e.clientY]; place(); });
  r.domElement.addEventListener("pointerup", () => { drag = null; });
  r.domElement.addEventListener("wheel", e => { e.preventDefault(); dist = Math.min(maxD, Math.max(minD, dist + e.deltaY * 0.05)); place(); }, { passive: false });
  // teclado: flechas para girar, + y − para acercar (el arrastre no es la única forma de mover la vista)
  r.domElement.tabIndex = 0; r.domElement.setAttribute("role", "img");
  r.domElement.setAttribute("aria-label", "Vista 3D. Flechas: girar. Teclas + y −: acercar y alejar.");
  r.domElement.addEventListener("keydown", e => {
    const k = e.key; let ok = true;
    if (k === "ArrowLeft") az += 0.15; else if (k === "ArrowRight") az -= 0.15;
    else if (k === "ArrowUp") el_ = Math.min(1.45, el_ + 0.1); else if (k === "ArrowDown") el_ = Math.max(0.15, el_ - 0.1);
    else if (k === "+" || k === "=") dist = Math.max(minD, dist - 5); else if (k === "-" || k === "_") dist = Math.min(maxD, dist + 5);
    else ok = false;
    if (ok) { e.preventDefault(); place(); }
  });
  return {
    show(hm, lay = { cols: 1, rows: 1, px: 0, py: 0 }, finish = "negro", pose = null) {
      if (group) { scene.remove(group); group.children[0].geometry.dispose(); }
      const depie = !!(pose && pose.depie);
      const { W: w, H: h } = hm, g = new THREE.BufferGeometry();
      let zs = null;                                // alturas de cada vértice (para los acabados en degradado)
      if (hm.mesh) {                                // semiesférico: malla 3D real (x, alto, y); el cambio de ejes es un espejo, se invierte el orden
        const M = hm.mesh(0.15), P = M.pos, nv = P.length / 3, pos = new Float32Array(P.length), I = M.idx, idx = new Uint32Array(I.length);
        zs = new Float32Array(nv);
        for (let k = 0; k < nv; k++) { pos[3 * k] = P[3 * k]; pos[3 * k + 1] = P[3 * k + 2]; pos[3 * k + 2] = P[3 * k + 1]; zs[k] = P[3 * k + 2]; }
        for (let t = 0; t < I.length; t += 3) { idx[t] = I[t]; idx[t + 1] = I[t + 2]; idx[t + 2] = I[t + 1]; }
        g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
      } else {
        const pos = [], idx = [];
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) pos.push((x - w / 2) * RES, Math.max(0, hm.h[y * w + x]), (y - h / 2) * RES);
        for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { const a = y * w + x, b = a + 1, c = a + w, d = c + 1;
          if (hm.mask[a] || hm.mask[b] || hm.mask[c] || hm.mask[d]) idx.push(a, c, b, b, c, d); }
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
        zs = Float32Array.from(hm.h, v => Math.max(0, v));
      }
      g.computeVertexNormals();
      const FIN = FINISHES[finish] || FINISHES.negro, mat = new THREE.MeshPhysicalMaterial({ color: FIN.ramp ? 0xffffff : FIN.color, roughness: FIN.rough ?? 0.3, clearcoat: FIN.clear ?? 0.5, clearcoatRoughness: 0.25, sheen: FIN.sheen || 0, sheenColor: 0xffffff, vertexColors: !!FIN.ramp });
      if (FIN.ramp) {                               // degradado por altura: lo hondo oscuro, lo alto claro
        let top = 0; for (let i = 0; i < zs.length; i++) if (zs[i] > top) top = zs[i];
        const cols = new Float32Array(zs.length * 3), cc = FIN.ramp.map(c => new THREE.Color(c).convertSRGBToLinear()), tmp = new THREE.Color();
        for (let i = 0; i < zs.length; i++) { const t = Math.min(0.999, Math.max(0, zs[i] / (top || 1))) * (cc.length - 1), k = Math.floor(t);
          tmp.copy(cc[k]).lerp(cc[k + 1], t - k); cols[3 * i] = tmp.r; cols[3 * i + 1] = tmp.g; cols[3 * i + 2] = tmp.b; }
        g.setAttribute("color", new THREE.BufferAttribute(cols, 3));
      }
      group = new THREE.Group();
      let tall = 0; if (hm.zmax != null) tall = hm.zmax; else for (let i = 0; i < w * h; i++) if (hm.mask[i] && hm.h[i] > tall) tall = hm.h[i];
      const altoPieza = depie ? h * RES : tall, fondo = depie ? tall : h * RES, py = depie ? tall + 8 : lay.py;
      // mecha (velas): línea oscura vertical; de pie atraviesa la vela por el centro de su grosor, tumbada por el centro de la cara
      const mecha = pose && pose.mecha ? new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.9 }) : null;
      const mz = depie ? Math.min(tall, pose.body || tall) / 2 - fondo / 2 : 0;
      for (let ry = 0; ry < lay.rows; ry++) for (let cx = 0; cx < lay.cols; cx++) {
        const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true;
        const X = (cx - (lay.cols - 1) / 2) * lay.px, Z = (ry - (lay.rows - 1) / 2) * py;
        if (depie) { m.rotation.x = Math.PI / 2; m.position.set(X, h * RES / 2, Z - fondo / 2); }   // la cara de la imagen mira a la cámara
        else m.position.set(X, 0, Z);
        group.add(m);
        if (mecha) { const L = altoPieza + 6, c = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, L, 10), mecha);
          c.position.set(X, L / 2, Z + mz); group.add(c); }
      }
      scene.add(group);
      tall = altoPieza;
      tgt = Math.max(3, tall * 0.45);                // los bombones altos (caracola) se encuadran enteros
      const span = Math.max(w * RES + (lay.cols - 1) * lay.px, fondo + (lay.rows - 1) * py, tall * 1.7);
      minD = Math.max(35, span * 1.2); maxD = Math.max(140, span * 4); dist = Math.max(70, span * 2.1); place();
    },
    snapshot() { r.render(scene, cam); return r.domElement.toDataURL("image/jpeg", 0.82); },
    clear() { if (group) { scene.remove(group); group.children[0].geometry.dispose(); group = null; } dist = 70; tgt = 3; place(); },
  };
}



// ---------------------------------------------------------------- modelo propio en STL
/* El cliente sube su pieza en STL (binario o ASCII) y se hace el contramolde directamente.
   parseSTL devuelve los triángulos tal cual (x, y, z en las unidades del archivo, normalmente mm).
   buildFromSTL la gira (o.orient), la escala para que su lado mayor mida o.w mm, la apoya en z = 0 y
   devuelve un objeto como el de las demás formas, con malla 3D real (hm.mesh), así que la vista,
   el STL de envío y el resto del flujo son los mismos. */
export function parseSTL(buf) {
  const dv = new DataView(buf), n = buf.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  if (n > 0 && 84 + 50 * n === buf.byteLength) {                        // binario
    const t = new Float32Array(n * 9);
    for (let i = 0, o = 84; i < n; i++, o += 50) for (let k = 0; k < 9; k++) t[9 * i + k] = dv.getFloat32(o + 12 + 4 * k, true);
    return { tris: t, n };
  }
  const txt = new TextDecoder().decode(new Uint8Array(buf)), v = [];      // ASCII
  const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g; let m;
  while ((m = re.exec(txt))) v.push(+m[1], +m[2], +m[3]);
  if (!v.length || v.length % 9) throw new Error("STL no válido");
  return { tris: Float32Array.from(v), n: v.length / 9 };
}
const GIROS = {
  tal: (x, y, z) => [x, y, z], x90: (x, y, z) => [x, -z, y], "x-90": (x, y, z) => [x, z, -y],
  y90: (x, y, z) => [z, y, -x], "y-90": (x, y, z) => [-z, y, x], x180: (x, y, z) => [x, -y, -z],
};
export function medidasSTL(model, orient = "tal") {             // tamaño del modelo tal como viene (para fijar el valor inicial)
  const g = GIROS[orient] || GIROS.tal, t = model.tris, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < t.length; i += 3) { const p = g(t[i], t[i + 1], t[i + 2]); for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; } }
  return [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
}
export function buildFromSTL(model, o) {
  const g = GIROS[o.orient] || GIROS.tal, t = model.tris, n = t.length / 3, P = new Float32Array(t.length);
  for (let i = 0; i < n; i++) { const p = g(t[3 * i], t[3 * i + 1], t[3 * i + 2]); P[3 * i] = p[0]; P[3 * i + 1] = p[1]; P[3 * i + 2] = p[2]; }
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const v = P[3 * i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  const mayor = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1, sc = (o.w || mayor) / mayor;
  const dx = (hi[0] - lo[0]) * sc, dy = (hi[1] - lo[1]) * sc, dz = (hi[2] - lo[2]) * sc;
  const W = Math.max(2, Math.round(dx / RES)), H = Math.max(2, Math.round(dy / RES)), cx = W / 2 * RES, cy = H / 2 * RES;
  // coordenadas de malla del motor: x centrada, y invertida (como la imagen), z desde 0
  const pos = new Float32Array(t.length);
  for (let i = 0; i < n; i++) {
    pos[3 * i] = (P[3 * i] - lo[0]) * sc - cx;
    pos[3 * i + 1] = cy - (P[3 * i + 1] - lo[1]) * sc;
    pos[3 * i + 2] = (P[3 * i + 2] - lo[2]) * sc;
  }
  let vol = 0;                                                      // volumen con signo de la malla (mm³)
  for (let i = 0; i < n; i += 3) {
    const a = 3 * i, b = a + 3, c = a + 6, ax = P[a] * sc, ay = P[a + 1] * sc, az = P[a + 2] * sc, bx = P[b] * sc, by = P[b + 1] * sc, bz = P[b + 2] * sc, qx = P[c] * sc, qy = P[c + 1] * sc, qz = P[c + 2] * sc;
    vol += (ax * (by * qz - bz * qy) - ay * (bx * qz - bz * qx) + az * (bx * qy - by * qx)) / 6;
  }
  const idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i;
  return { W, H, h: new Float32Array(1), mask: new Uint8Array(1), wmm: dx, hmm: dy, plain: false,
           vol: Math.abs(vol), zmax: dz, tris: n / 3, mesh: () => ({ pos, idx }) };
}
