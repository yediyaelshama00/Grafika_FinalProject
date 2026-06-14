/* ================================================================
   GRAFIKA KOMPUTER 2D — app.js
   ----------------------------------------------------------------
   Algoritma yang diimplementasikan:
   1. Titik          — setPixel langsung
   2. Garis          — DDA atau Bresenham (pilihan user)
   3. Lingkaran      — Midpoint Circle (8-fold symmetry)
   4. Elips          — Midpoint Ellipse Region 1 & 2
   5. Persegi        — Bresenham × 4 sisi
   6. Segitiga       — Bresenham × 3 sisi
   7. Fill objek     — Scan-Line Fill (Persegi/Segitiga) & Scan analitik (Lingkaran/Elips)
   ================================================================ */
"use strict";

// ── CANVAS SETUP ─────────────────────────────────────────────────────
const canvas  = document.getElementById("mainCanvas");
const overlay = document.getElementById("overlayCanvas");
const ctx     = canvas.getContext("2d");
const octx    = overlay.getContext("2d");

// Ukuran canvas mengikuti kontainer
function resizeCanvas() {
  const wrap = document.getElementById("canvas-wrap");
  const w = wrap.clientWidth  || 1100;
  const h = wrap.clientHeight || 680;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width  = w;  canvas.height  = h;
    overlay.width = w;  overlay.height = h;
    render();
  }
}

// W dan H selalu mengacu ke ukuran canvas saat ini
Object.defineProperty(window, "W", { get: () => canvas.width });
Object.defineProperty(window, "H", { get: () => canvas.height });

window.addEventListener("resize", resizeCanvas);
// Jalankan setelah layout selesai
setTimeout(resizeCanvas, 0);

// ── STATE WARNA ──────────────────────────────────────────────────────
let strokeColor = "#1a1a1a";  // warna garis/outline
let fillColor   = "#e84040";  // warna isi area

// ── STATE TOOL ───────────────────────────────────────────────────────
let activeTool  = "select";
let curThick    = 1;       // ketebalan garis (pixelSize)
let curLineType = "solid"; // tipe garis
let curAlgo     = "dda";   // algoritma garis (dda / bresenham)

// ── STATE INTERAKSI ──────────────────────────────────────────────────
let isDrawing  = false;  // sedang drag buat objek
let startPt    = null;   // titik awal drag
let triPts     = [];     // titik-titik segitiga yang sedang diklik
let isDragging = false;  // sedang drag pindah objek (tool select)
let dragOfsX   = 0, dragOfsY = 0;
let intersectFirst = -1; // indeks objek pertama yang dipilih tool irisan

// ── DATA OBJEK ───────────────────────────────────────────────────────
let shapes      = [];
let selectedIdx = -1;

function newT() { return { tx: 0, ty: 0, rot: 0, scale: 1 }; }

const TYPE_LABEL = {
  point: "Titik", line: "Garis", circle: "Lingkaran",
  ellipse: "Elips", rect: "Persegi", triangle: "Segitiga",
  intersect: "Irisan",
};
const ALGO_LABEL = {
  point: "setPixel", line: "DDA / Bresenham",
  circle: "Midpoint Circle", ellipse: "Midpoint Ellipse (R1+R2)",
  rect: "Bresenham ×4 sisi", triangle: "Bresenham ×3 sisi",
  fill: "Scan-Line Fill (Persegi/Segitiga) / Scan Analitik (Lingkaran/Elips)",
  intersect: "Sutherland-Hodgman (Polygon×Polygon) / Scan-Line Ganda (Kurva)",
};

// Buat objek baru dengan properti default
function mkShape(type, extra) {
  return {
    type,
    color: strokeColor,
    fillColor,
    filled: false,
    pixelSize: curThick,
    lineType: curLineType,
    transform: newT(),
    velocity: { x: 0, y: 0 },
    rotSpeed: 0,
    ...extra,
  };
}

// ════════════════════════════════════════════════════════════════════
//  ALGORITMA RASTERISASI
// ════════════════════════════════════════════════════════════════════

// ── TIPE GARIS ────────────────────────────────────────────────────────
// Pola [on, off, on, off, …] dalam jumlah piksel
const LINE_PAT = {
  solid:   null,
  dashed:  [8, 5],
  dotted:  [1, 4],
  dashdot: [8, 4, 1, 4],
};

// Filter array titik sesuai pola on/off
function applyPat(pts, lt) {
  const pat = LINE_PAT[lt];
  if (!pat) return pts;
  const out = []; let pi = 0, cnt = 0, on = true;
  for (const p of pts) {
    if (on) out.push(p);
    if (++cnt >= pat[pi]) { cnt = 0; pi = (pi + 1) % pat.length; on = !on; }
  }
  return out;
}

// ── DDA LINE ──────────────────────────────────────────────────────────
// step = max(|dx|, |dy|)
// xi = dx/step, yi = dy/step — increment floating point
function ddaLine(x1, y1, x2, y2) {
  const pts = [];
  const dx = x2 - x1, dy = y2 - y1;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  if (steps === 0) return [{ x: x1, y: y1 }];
  const xi = dx / steps, yi = dy / steps;
  let x = x1, y = y1;
  for (let k = 0; k <= steps; k++) {
    pts.push({ x: Math.round(x), y: Math.round(y) });
    x += xi; y += yi;
  }
  return pts;
}

// ── BRESENHAM LINE ────────────────────────────────────────────────────
// Hanya operasi integer. Decision variable p menentukan langkah sumbu minor.
// sx, sy = arah langkah per sumbu. Mendukung semua 8 oktan.
function bresenhamLine(x1, y1, x2, y2) {
  const pts = [];
  let x = x1, y = y1;
  const dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1);
  const sx = x2 > x1 ? 1 : -1, sy = y2 > y1 ? 1 : -1;
  if (dx >= dy) {
    let p = 2 * dy - dx;
    for (let i = 0; i <= dx; i++) {
      pts.push({ x, y });
      if (p >= 0) { y += sy; p += 2 * dy - 2 * dx; } else { p += 2 * dy; }
      x += sx;
    }
  } else {
    let p = 2 * dx - dy;
    for (let i = 0; i <= dy; i++) {
      pts.push({ x, y });
      if (p >= 0) { x += sx; p += 2 * dx - 2 * dy; } else { p += 2 * dx; }
      y += sy;
    }
  }
  return pts;
}

// Pilih fungsi garis sesuai algoritma yang dipilih user
function lineFn() { return curAlgo === "bresenham" ? bresenhamLine : ddaLine; }

// ── MIDPOINT CIRCLE ────────────────────────────────────────────────────
// Mulai (0, r), p = 1 - r.
// Setiap iterasi: jika p < 0 → hanya x++, jika p >= 0 → x++, y--.
// Manfaatkan 8-fold symmetry: 1 titik dihitung → 8 titik simetri.
// Hasil: titik RELATIF ke pusat (0,0).
function midpointCircle(r) {
  const pts = [];
  r = Math.round(Math.max(1, r));
  let x = 0, y = r, p = 1 - r;
  function s8(x, y) {
    [[ x, y],[-x, y],[ x,-y],[-x,-y],
     [ y, x],[-y, x],[ y,-x],[-y,-x]]
      .forEach(([a, b]) => pts.push({ x: a, y: b }));
  }
  while (x <= y) {
    s8(x, y);
    if (p < 0) { p += 2 * x + 3; }
    else       { p += 2 * x - 2 * y + 5; y--; }
    x++;
  }
  return pts;
}

// ── MIDPOINT ELLIPSE ──────────────────────────────────────────────────
// Persamaan: x²/rx² + y²/ry² = 1
// Region 1: titik mulai (0, ry), gerak ke kanan, berhenti saat dx >= dy.
// Region 2: lanjut dari sana, gerak ke bawah, berhenti saat y = 0.
// 4-fold symmetry. Hasil: titik RELATIF ke pusat (0,0).
function midpointEllipse(rx, ry) {
  const pts = [];
  rx = Math.max(1, Math.round(rx));
  ry = Math.max(1, Math.round(ry));
  const rx2 = rx * rx, ry2 = ry * ry;
  function s4(x, y) {
    [[ x, y],[-x, y],[ x,-y],[-x,-y]]
      .forEach(([a, b]) => pts.push({ x: a, y: b }));
  }
  // Region 1
  let x = 0, y = ry;
  let d1 = ry2 - rx2 * ry + 0.25 * rx2;
  let dx = 2 * ry2 * x, dy = 2 * rx2 * y;
  while (dx < dy) {
    s4(x, y); x++; dx += 2 * ry2;
    if (d1 < 0) { d1 += dx + ry2; }
    else        { y--; dy -= 2 * rx2; d1 += dx - dy + ry2; }
  }
  // Region 2
  let d2 = ry2 * (x + .5) * (x + .5) + rx2 * (y - 1) * (y - 1) - rx2 * ry2;
  while (y >= 0) {
    s4(x, y); y--; dy -= 2 * rx2;
    if (d2 > 0) { d2 += rx2 - dy; }
    else        { x++; dx += 2 * ry2; d2 += dx - dy + rx2; }
  }
  return pts;
}

// ── SCAN-LINE FILL (untuk Persegi & Segitiga) ─────────────────────────
// Algoritma geometri — tidak bergantung pada warna piksel di canvas.
// Untuk setiap baris y dalam range bounding box:
//   1. Hitung semua titik potong garis y dengan setiap sisi poligon.
//   2. Urutkan titik potong dari kiri ke kanan.
//   3. Isi piksel antara pasangan titik potong (in-out rule).
function scanLineFill(worldPts, color) {
  if (worldPts.length < 3) return;
  const n = worldPts.length;
  let yMin = Infinity, yMax = -Infinity;
  for (const p of worldPts) { if (p.y < yMin) yMin = p.y; if (p.y > yMax) yMax = p.y; }
  yMin = Math.ceil(yMin); yMax = Math.floor(yMax);

  ctx.fillStyle = color;
  for (let y = yMin; y <= yMax; y++) {
    const xs = [];
    for (let i = 0; i < n; i++) {
      const a = worldPts[i], b = worldPts[(i + 1) % n];
      if (a.y === b.y) continue; // sisi horizontal — lewati
      if (y >= Math.min(a.y, b.y) && y < Math.max(a.y, b.y)) {
        // titik potong x pada baris y
        const x = a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y);
        xs.push(x);
      }
    }
    xs.sort((a, b) => a - b);
    // Isi pasangan titik potong
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x1 = Math.round(xs[k]), x2 = Math.round(xs[k + 1]);
      if (x1 <= x2) ctx.fillRect(x1, y, x2 - x1 + 1, 1);
    }
  }
}

// ════════════════════════════════════════════════════════════════════
//  FILL IRISAN — INTERSECTION FILL
//  Algoritma berdasarkan tipe pasangan objek:
//  - Polygon × Polygon  → Sutherland-Hodgman clipping + Scan-Line Fill
//  - Polygon × Kurva    → Scan-Line dengan uji ganda (inPoly && inCurve)
//  - Kurva × Kurva      → Scan-Line dengan uji ganda (inCurve1 && inCurve2)
//  "Polygon" = rect / triangle
//  "Kurva"   = circle / ellipse
// ════════════════════════════════════════════════════════════════════

// ── WORLD POLYGON dari shape ──────────────────────────────────────────
// Mengembalikan array titik dunia (sudah kena transform) untuk shape polygon.
function getWorldPolygon(shape) {
  const t = shape.transform;
  if (shape.type === "rect") {
    const { hw, hh } = shape;
    return [[-hw,-hh],[hw,-hh],[hw,hh],[-hw,hh]]
      .map(([x,y]) => applyT(x, y, t, shape.cx, shape.cy));
  }
  if (shape.type === "triangle") {
    return shape.pts.map(p => applyT(p.x, p.y, t, shape.cx, shape.cy));
  }
  return null;
}

// ── SUTHERLAND-HODGMAN POLYGON CLIPPING ──────────────────────────────
// Memotong polygon subjectPoly dengan setiap sisi clip polygon (clipPoly).
// Setiap sisi clipPoly mendefinisikan half-plane "inside" (sisi kiri garis).
// Output: polygon hasil potongan (array titik), atau [] jika tidak ada irisan.
function sutherlandHodgman(subjectPoly, clipPoly) {
  if (!subjectPoly.length || !clipPoly.length) return [];

  // Apakah titik P berada di sisi "dalam" garis A→B (sisi kiri)?
  function inside(p, a, b) {
    return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= 0;
  }

  // Titik potong garis P1→P2 dengan garis A→B
  function intersect(p1, p2, a, b) {
    const dx1 = p2.x-p1.x, dy1 = p2.y-p1.y;
    const dx2 = b.x-a.x,   dy2 = b.y-a.y;
    const denom = dx1*dy2 - dy1*dx2;
    if (Math.abs(denom) < 1e-10) return p1; // paralel
    const t = ((a.x-p1.x)*dy2 - (a.y-p1.y)*dx2) / denom;
    return { x: p1.x + t*dx1, y: p1.y + t*dy1 };
  }

  let output = [...subjectPoly];
  const n = clipPoly.length;

  for (let i = 0; i < n; i++) {
    if (!output.length) return [];
    const a = clipPoly[i], b = clipPoly[(i+1) % n];
    const input = output;
    output = [];
    for (let j = 0; j < input.length; j++) {
      const cur  = input[j];
      const prev = input[(j + input.length - 1) % input.length];
      const curIn  = inside(cur, a, b);
      const prevIn = inside(prev, a, b);
      if (curIn) {
        if (!prevIn) output.push(intersect(prev, cur, a, b));
        output.push(cur);
      } else if (prevIn) {
        output.push(intersect(prev, cur, a, b));
      }
    }
  }
  return output;
}

// ── UJI TITIK DALAM SHAPE ─────────────────────────────────────────────
// Mengembalikan true jika titik dunia (wx, wy) berada di dalam shape.
function pointInShape(wx, wy, shape) {
  const t  = shape.transform;
  const cx = shape.cx + t.tx, cy = shape.cy + t.ty;
  const a  = -toRad(t.rot), c = Math.cos(a), sn = Math.sin(a);
  const dx = wx - cx, dy = wy - cy;
  const lx = (dx*c - dy*sn) / t.scale;
  const ly = (dx*sn + dy*c) / t.scale;

  switch (shape.type) {
    case "circle":
      return lx*lx + ly*ly <= shape.r * shape.r;
    case "ellipse":
      return lx*lx/(shape.rx*shape.rx) + ly*ly/(shape.ry*shape.ry) <= 1;
    case "rect":
      return Math.abs(lx) <= shape.hw && Math.abs(ly) <= shape.hh;
    case "triangle": {
      // Balik transform untuk segitiga: titik lokal diuji pointInTri
      const localPts = shape.pts; // sudah lokal
      return pointInTriLocal({x:lx, y:ly}, localPts);
    }
    default: return false;
  }
}

// Uji titik dalam segitiga (koordinat lokal)
function pointInTriLocal(p, pts) {
  const sgn = (p1,p2,p3) => (p1.x-p3.x)*(p2.y-p3.y)-(p2.x-p3.x)*(p1.y-p3.y);
  const [a,b,c] = pts;
  const d1=sgn(p,a,b), d2=sgn(p,b,c), d3=sgn(p,c,a);
  return !((d1<0||d2<0||d3<0)&&(d1>0||d2>0||d3>0));
}

// ── BOUNDING BOX IRISAN ───────────────────────────────────────────────
// Hitung bounding box overlap antara dua shape (perkiraan cepat via getR).
function intersectBBox(s1, s2) {
  const t1 = s1.transform, t2 = s2.transform;
  const cx1 = s1.cx + t1.tx, cy1 = s1.cy + t1.ty;
  const cx2 = s2.cx + t2.tx, cy2 = s2.cy + t2.ty;
  const r1 = getR(s1), r2 = getR(s2);
  return {
    x1: Math.max(0,    Math.ceil(Math.max(cx1-r1, cx2-r2))),
    x2: Math.min(W-1,  Math.floor(Math.min(cx1+r1, cx2+r2))),
    y1: Math.max(0,    Math.ceil(Math.max(cy1-r1, cy2-r2))),
    y2: Math.min(H-1,  Math.floor(Math.min(cy1+r1, cy2+r2))),
  };
}

// ── FILL IRISAN UTAMA ─────────────────────────────────────────────────
// Pilih strategi berdasarkan tipe pasangan objek.
function fillIntersection(s1, s2, color) {
  const isPolygon = t => t === "rect" || t === "triangle";
  const isCurve   = t => t === "circle" || t === "ellipse";

  if (isPolygon(s1.type) && isPolygon(s2.type)) {
    // ── POLYGON × POLYGON: Sutherland-Hodgman ──────────────────────────
    const poly1 = getWorldPolygon(s1);
    const poly2 = getWorldPolygon(s2);
    const clipped = sutherlandHodgman(poly1, poly2);
    if (clipped.length >= 3) {
      scanLineFill(clipped, color);
    }

  } else {
    // ── Semua kasus lain: Scan-Line dengan uji ganda ──────────────────
    // Polygon × Kurva, Kurva × Polygon, Kurva × Kurva
    // Setiap piksel dalam bbox overlap diuji apakah ada di dalam KEDUA shape.
    const bb = intersectBBox(s1, s2);
    if (bb.x1 > bb.x2 || bb.y1 > bb.y2) return; // tidak overlap
    ctx.fillStyle = color;
    for (let y = bb.y1; y <= bb.y2; y++) {
      let inRun = false, runStart = 0;
      for (let x = bb.x1; x <= bb.x2; x++) {
        const inside = pointInShape(x, y, s1) && pointInShape(x, y, s2);
        if (inside && !inRun) { inRun = true; runStart = x; }
        if (!inside && inRun) {
          ctx.fillRect(runStart, y, x - runStart, 1);
          inRun = false;
        }
      }
      if (inRun) ctx.fillRect(runStart, y, bb.x2 - runStart + 1, 1);
    }
  }
}


// Urutan: Skala (S) → Rotasi (R) → Translasi (T)
// Matriks gabungan M = T · R · S:
//
//  [ s·cosθ  -s·sinθ   cx+tx ]   [ lx ]   [ wx ]
//  [ s·sinθ   s·cosθ   cy+ty ] · [ ly ] = [ wy ]
//  [   0        0        1   ]   [  1 ]   [  1 ]
//
// Titik lokal (lx, ly) → titik dunia (wx, wy)
function toRad(d) { return d * Math.PI / 180; }

function applyT(lx, ly, t, cx, cy) {
  const s = t.scale, a = toRad(t.rot), c = Math.cos(a), sn = Math.sin(a);
  return {
    x: Math.round(lx * s * c - ly * s * sn + cx + t.tx),
    y: Math.round(lx * s * sn + ly * s * c + cy + t.ty),
  };
}

// Hasilkan matriks 3×3 untuk ditampilkan di panel kanan
function getMtx(t) {
  const s = t.scale, a = toRad(t.rot), c = Math.cos(a), sn = Math.sin(a);
  return [
    [(s*c).toFixed(2), (-s*sn).toFixed(2), t.tx],
    [(s*sn).toFixed(2), (s*c).toFixed(2), t.ty],
    [0, 0, 1],
  ];
}

// ════════════════════════════════════════════════════════════════════
//  RENDER
// ════════════════════════════════════════════════════════════════════

// Gambar grid tipis sebagai latar canvas
function drawGrid() {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#ebebeb"; ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 20) { ctx.beginPath(); ctx.moveTo(x+.5,0); ctx.lineTo(x+.5,H); ctx.stroke(); }
  for (let y = 0; y <= H; y += 20) { ctx.beginPath(); ctx.moveTo(0,y+.5); ctx.lineTo(W,y+.5); ctx.stroke(); }
  ctx.strokeStyle = "#d8d8d8";
  for (let x = 0; x <= W; x += 100) { ctx.beginPath(); ctx.moveTo(x+.5,0); ctx.lineTo(x+.5,H); ctx.stroke(); }
  for (let y = 0; y <= H; y += 100) { ctx.beginPath(); ctx.moveTo(0,y+.5); ctx.lineTo(W,y+.5); ctx.stroke(); }
}

// Ambil titik-titik LOKAL (relatif ke pusat objek) sesuai primitif
function getLocalPts(shape) {
  let pts;
  switch (shape.type) {
    case "point":    pts = [{ x: 0, y: 0 }]; break;
    case "line":     pts = (shape.algo==="bresenham" ? bresenhamLine : ddaLine)(shape.p1.x, shape.p1.y, shape.p2.x, shape.p2.y); break;
    case "circle":   pts = midpointCircle(shape.r); break;
    case "ellipse":  pts = midpointEllipse(shape.rx, shape.ry); break;
    case "rect": {
      const { hw, hh } = shape;
      const c = [[-hw,-hh],[hw,-hh],[hw,hh],[-hw,hh]];
      pts = [];
      for (let i = 0; i < 4; i++) pts = pts.concat(bresenhamLine(c[i][0],c[i][1],c[(i+1)%4][0],c[(i+1)%4][1]));
      break;
    }
    case "triangle": {
      pts = [];
      for (let i = 0; i < 3; i++) {
        const a = shape.pts[i], b = shape.pts[(i+1)%3];
        pts = pts.concat(bresenhamLine(a.x, a.y, b.x, b.y));
      }
      break;
    }
    default: pts = [];
  }
  return applyPat(pts, shape.lineType || "solid");
}

// ── OUTLINE IRISAN ────────────────────────────────────────────────────
// Untuk polygon×polygon: Bresenham sisi-sisi polygon hasil Sutherland-Hodgman.
// Untuk kasus lain: deteksi tepi — piksel dalam irisan yang punya tetangga di luar.
function drawIntersectOutline(shape) {
  const s1 = shapes[shape.idx1], s2 = shapes[shape.idx2];
  if (!s1 || !s2) return;

  const isPolygon = t => t === "rect" || t === "triangle";
  const color = shape.color;

  if (isPolygon(s1.type) && isPolygon(s2.type)) {
    // Sutherland-Hodgman → Bresenham sisi-sisi polygon hasil
    const poly1 = getWorldPolygon(s1);
    const poly2 = getWorldPolygon(s2);
    const clipped = sutherlandHodgman(poly1, poly2);
    if (clipped.length < 2) return;
    ctx.fillStyle = color;
    const n = clipped.length;
    for (let i = 0; i < n; i++) {
      const a = clipped[i], b = clipped[(i+1) % n];
      const pts = bresenhamLine(Math.round(a.x), Math.round(a.y), Math.round(b.x), Math.round(b.y));
      const sz = shape.pixelSize || 1;
      for (const p of pts) {
        if (p.x >= 0 && p.x < W && p.y >= 0 && p.y < H)
          ctx.fillRect(p.x, p.y, sz, sz);
      }
    }
  } else {
    // Deteksi tepi: cek 4 tetangga — piksel dalam tapi ada tetangga di luar
    const bb = intersectBBox(s1, s2);
    if (bb.x1 > bb.x2 || bb.y1 > bb.y2) return;
    ctx.fillStyle = color;
    const sz = shape.pixelSize || 1;
    const dx4 = [1,-1,0,0], dy4 = [0,0,1,-1];
    for (let y = bb.y1; y <= bb.y2; y++) {
      for (let x = bb.x1; x <= bb.x2; x++) {
        if (!pointInShape(x, y, s1) || !pointInShape(x, y, s2)) continue;
        // Cek apakah ada tetangga yang di luar irisan
        let isEdge = false;
        for (let d = 0; d < 4; d++) {
          const nx = x + dx4[d], ny = y + dy4[d];
          if (nx < bb.x1 || nx > bb.x2 || ny < bb.y1 || ny > bb.y2 ||
              !pointInShape(nx, ny, s1) || !pointInShape(nx, ny, s2)) {
            isEdge = true; break;
          }
        }
        if (isEdge) ctx.fillRect(x, y, sz, sz);
      }
    }
  }
}

// Gambar outline shape piksel per piksel
function drawOutline(shape) {
  if (shape.type === "intersect") {
    // Outline irisan: gambar tepi area perpotongan
    drawIntersectOutline(shape);
    return;
  }
  const pts = getLocalPts(shape);
  ctx.fillStyle = shape.color;
  for (const p of pts) {
    const w = applyT(p.x, p.y, shape.transform, shape.cx, shape.cy);
    const sz = shape.pixelSize || 1;
    if (w.x >= 0 && w.x < W && w.y >= 0 && w.y < H)
      ctx.fillRect(w.x, w.y, sz, sz);
  }
}

// Fill area dalam shape
// Persegi & Segitiga → Scan-Line Fill (geometri)
// Lingkaran & Elips   → scan baris analitik
// Irisan              → fillIntersection (lihat seksi di atas)
function doFill(shape) {
  if (!shape.filled) return;
  const t = shape.transform;

  // Irisan: ambil dua shape referensi lalu fill
  if (shape.type === "intersect") {
    const s1 = shapes[shape.idx1], s2 = shapes[shape.idx2];
    if (s1 && s2) fillIntersection(s1, s2, shape.fillColor);
    return;
  }

  if (shape.type === "rect" || shape.type === "triangle") {
    // Scan-Line: ubah titik lokal ke dunia, lalu fill geometri
    let localCorners;
    if (shape.type === "rect") {
      const { hw, hh } = shape;
      localCorners = [[-hw,-hh],[hw,-hh],[hw,hh],[-hw,hh]].map(([x,y])=>({x,y}));
    } else {
      localCorners = shape.pts;
    }
    const worldPts = localCorners.map(p => applyT(p.x, p.y, t, shape.cx, shape.cy));
    scanLineFill(worldPts, shape.fillColor);

  } else if (shape.type === "circle" || shape.type === "ellipse") {
    // Fill analitik: scan baris dalam bounding box, uji isInside
    const r = getR(shape);
    const a = -toRad(t.rot), c = Math.cos(a), sn = Math.sin(a);
    const cx2 = shape.cx + t.tx, cy2 = shape.cy + t.ty;
    const minX = Math.max(0, Math.floor(cx2 - r));
    const maxX = Math.min(W-1, Math.ceil(cx2 + r));
    const minY = Math.max(0, Math.floor(cy2 - r));
    const maxY = Math.min(H-1, Math.ceil(cy2 + r));
    ctx.fillStyle = shape.fillColor;
    for (let wy = minY; wy <= maxY; wy++) {
      for (let wx = minX; wx <= maxX; wx++) {
        const dx = wx - cx2, dy = wy - cy2;
        const lx = (dx*c - dy*sn) / t.scale;
        const ly = (dx*sn + dy*c) / t.scale;
        let inside = false;
        if (shape.type === "circle")
          inside = lx*lx + ly*ly <= shape.r * shape.r;
        else
          inside = lx*lx/(shape.rx*shape.rx) + ly*ly/(shape.ry*shape.ry) <= 1;
        if (inside) ctx.fillRect(wx, wy, 1, 1);
      }
    }
  }
}

// Bounding radius perkiraan (untuk hit-test & bounding fill)
function getR(shape) {
  const s = shape.transform.scale;
  switch (shape.type) {
    case "point":    return 6;
    case "line":     return Math.max(Math.abs(shape.p1.x), Math.abs(shape.p1.y), Math.abs(shape.p2.x), Math.abs(shape.p2.y)) * s + 4;
    case "circle":   return shape.r * s + 2;
    case "ellipse":  return Math.max(shape.rx, shape.ry) * s + 2;
    case "rect":     return Math.hypot(shape.hw, shape.hh) * s + 2;
    case "triangle": { let m = 0; shape.pts.forEach(p => m = Math.max(m, Math.hypot(p.x, p.y))); return m * s + 2; }
  }
  return 10;
}

// Marker seleksi — kotak putus-putus + handle sudut (Paint-style)
function drawSelMarker(shape) {
  // Irisan: highlight kedua objek referensi
  if (shape.type === "intersect") {
    const s1 = shapes[shape.idx1], s2 = shapes[shape.idx2];
    if (!s1 || !s2) return;
    function highlightRef(s, color) {
      const t = s.transform;
      const cx = s.cx + t.tx, cy = s.cy + t.ty;
      const r  = getR(s) + 5;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = color; ctx.lineWidth = 2;
      ctx.strokeRect(cx - r, cy - r, r*2, r*2);
      ctx.setLineDash([]);
      ctx.restore();
    }
    highlightRef(s1, "#2266dd");  // biru — objek pertama
    highlightRef(s2, "#dd6600");  // oranye — objek kedua
    return;
  }

  const t  = shape.transform;
  const cx = shape.cx + t.tx, cy = shape.cy + t.ty;
  const r  = getR(shape) + 5;
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = "#0060c0"; ctx.lineWidth = 1;
  ctx.strokeRect(cx - r, cy - r, r*2, r*2);
  ctx.setLineDash([]);
  const handles = [
    [cx-r, cy-r],[cx, cy-r],[cx+r, cy-r],
    [cx-r, cy],             [cx+r, cy],
    [cx-r, cy+r],[cx, cy+r],[cx+r, cy+r],
  ];
  ctx.fillStyle = "#fff"; ctx.strokeStyle = "#0060c0"; ctx.lineWidth = 1;
  for (const [hx, hy] of handles) {
    ctx.fillRect(hx-3, hy-3, 7, 7);
    ctx.strokeRect(hx-3, hy-3, 7, 7);
  }
  ctx.restore();
}

// Render utama
function render() {
  drawGrid();
  shapes.forEach(s => { doFill(s); drawOutline(s); });
  if (selectedIdx >= 0 && shapes[selectedIdx]) drawSelMarker(shapes[selectedIdx]);
  // Highlight objek pertama irisan yang sedang dipilih
  if (activeTool === "intersect" && intersectFirst >= 0 && shapes[intersectFirst]) {
    const s = shapes[intersectFirst];
    const t = s.transform;
    const cx = s.cx + t.tx, cy = s.cy + t.ty;
    const r  = getR(s) + 5;
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = "#e07000"; ctx.lineWidth = 2;
    ctx.strokeRect(cx - r, cy - r, r*2, r*2);
    ctx.setLineDash([]);
    ctx.restore();
  }
}

// ── OVERLAY (preview + marker segitiga) ──────────────────────────────
// Overlay canvas terpisah — tidak mempengaruhi canvas utama.
// Dipakai untuk: preview drag, marker titik segitiga, crosshair.
function clearOverlay() {
  octx.clearRect(0, 0, W, H);
}

// Gambar preview drag secara live di overlay
function drawPreview(startP, curP, tool) {
  clearOverlay();
  octx.save();
  octx.globalAlpha = 0.5;
  octx.fillStyle = strokeColor;
  const sz = curThick;
  let pts = [];

  switch (tool) {
    case "line": {
      const fn = curAlgo === "bresenham" ? bresenhamLine : ddaLine;
      pts = applyPat(fn(startP.x, startP.y, curP.x, curP.y), curLineType);
      break;
    }
    case "circle": {
      const r = Math.max(1, Math.round(Math.hypot(curP.x-startP.x, curP.y-startP.y)));
      pts = midpointCircle(r).map(p => ({ x: p.x+startP.x, y: p.y+startP.y }));
      break;
    }
    case "ellipse": {
      const rx = Math.max(1, Math.abs(curP.x - startP.x));
      const ry = Math.max(1, Math.abs(curP.y - startP.y));
      pts = midpointEllipse(rx, ry).map(p => ({ x: p.x+startP.x, y: p.y+startP.y }));
      break;
    }
    case "rect": {
      const hw = Math.abs(curP.x-startP.x)/2, hh = Math.abs(curP.y-startP.y)/2;
      const cx = (startP.x+curP.x)/2, cy = (startP.y+curP.y)/2;
      const c  = [[-hw,-hh],[hw,-hh],[hw,hh],[-hw,hh]];
      for (let i = 0; i < 4; i++) {
        pts = pts.concat(bresenhamLine(c[i][0]+cx, c[i][1]+cy, c[(i+1)%4][0]+cx, c[(i+1)%4][1]+cy));
      }
      break;
    }
  }

  for (const p of pts) octx.fillRect(p.x, p.y, sz, sz);
  octx.restore();
}

// Gambar marker titik-titik segitiga yang sudah diklik + garis ke kursor
function drawTriMarkers(curP) {
  clearOverlay();
  if (!triPts.length) return;
  octx.save();

  // Garis preview antar titik yang sudah diklik
  octx.globalAlpha = 0.5;
  octx.fillStyle = strokeColor;
  for (let i = 0; i < triPts.length - 1; i++) {
    const seg = bresenhamLine(triPts[i].x, triPts[i].y, triPts[i+1].x, triPts[i+1].y);
    for (const p of seg) octx.fillRect(p.x, p.y, curThick, curThick);
  }

  // Garis preview dari titik terakhir ke kursor
  if (curP) {
    octx.globalAlpha = 0.3;
    const last = triPts[triPts.length - 1];
    const seg  = bresenhamLine(last.x, last.y, curP.x, curP.y);
    for (const p of seg) octx.fillRect(p.x, p.y, curThick, curThick);
    // Kalau sudah 2 titik, preview garis penutup (titik 2 → titik 0)
    if (triPts.length === 2) {
      octx.globalAlpha = 0.2;
      const seg2 = bresenhamLine(curP.x, curP.y, triPts[0].x, triPts[0].y);
      for (const p of seg2) octx.fillRect(p.x, p.y, curThick, curThick);
    }
  }

  // Marker titik: lingkaran kecil merah di setiap titik yang sudah diklik
  octx.globalAlpha = 1;
  for (let i = 0; i < triPts.length; i++) {
    const { x, y } = triPts[i];
    octx.beginPath();
    octx.arc(x, y, 5, 0, Math.PI * 2);
    octx.fillStyle   = "#ffffff";
    octx.fill();
    octx.strokeStyle = "#cc2200";
    octx.lineWidth   = 2;
    octx.stroke();
    // Label titik (1, 2, 3)
    octx.fillStyle = "#cc2200";
    octx.font      = "bold 11px sans-serif";
    octx.fillText(i + 1, x + 7, y - 5);
  }

  octx.restore();
}

// ════════════════════════════════════════════════════════════════════
//  HIT TEST (tool select)
// ════════════════════════════════════════════════════════════════════
function distToSeg(p, a, b) {
  const dx = b.x-a.x, dy = b.y-a.y, l2 = dx*dx+dy*dy;
  if (!l2) return Math.hypot(p.x-a.x, p.y-a.y);
  const t = Math.max(0, Math.min(1, ((p.x-a.x)*dx+(p.y-a.y)*dy)/l2));
  return Math.hypot(p.x-(a.x+t*dx), p.y-(a.y+t*dy));
}

function pointInTri(p, pts) {
  const sgn = (p1, p2, p3) => (p1.x-p3.x)*(p2.y-p3.y)-(p2.x-p3.x)*(p1.y-p3.y);
  const [a,b,c] = pts;
  const d1=sgn(p,a,b), d2=sgn(p,b,c), d3=sgn(p,c,a);
  return !((d1<0||d2<0||d3<0)&&(d1>0||d2>0||d3>0));
}

function hitTest(pos) {
  for (let i = shapes.length-1; i >= 0; i--) {
    const s = shapes[i], t = s.transform;
    const dx = pos.x - s.cx - t.tx, dy = pos.y - s.cy - t.ty;
    const a  = -toRad(t.rot), c = Math.cos(a), sn = Math.sin(a);
    const lx = (dx*c - dy*sn) / t.scale, ly = (dx*sn + dy*c) / t.scale;
    const tol = 12 / t.scale;
    let hit = false;
    switch (s.type) {
      case "point":    hit = Math.hypot(lx, ly) < tol; break;
      case "line":     hit = distToSeg({x:lx,y:ly}, s.p1, s.p2) < tol; break;
      case "circle":   hit = Math.hypot(lx,ly) <= s.r + tol; break;
      case "ellipse":  hit = lx*lx/(s.rx*s.rx) + ly*ly/(s.ry*s.ry) <= 1.3; break;
      case "rect":     hit = Math.abs(lx) <= s.hw+tol && Math.abs(ly) <= s.hh+tol; break;
      case "triangle": {
        const wp = shapes[i].pts.map(p => applyT(p.x,p.y,t,s.cx,s.cy));
        hit = pointInTri(pos, wp);
        if (!hit) for (let j=0;j<3;j++) if(distToSeg(pos,wp[j],wp[(j+1)%3])<tol){hit=true;break;}
        break;
      }
      case "intersect": {
        // Hit jika titik berada di dalam KEDUA shape referensi
        const r1 = shapes[s.idx1], r2 = shapes[s.idx2];
        if (r1 && r2) hit = pointInShape(pos.x, pos.y, r1) && pointInShape(pos.x, pos.y, r2);
        break;
      }
    }
    if (hit) return i;
  }
  return -1;
}

// ════════════════════════════════════════════════════════════════════
//  MOUSE EVENTS
// ════════════════════════════════════════════════════════════════════
function getPos(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: Math.round((e.clientX - r.left) * (W / r.width)),
    y: Math.round((e.clientY - r.top)  * (H / r.height)),
  };
}

canvas.addEventListener("mousemove", e => {
  const pos = getPos(e);
  sbXY.textContent = `x:${pos.x}, y:${pos.y}`;

  // Drag pindahkan objek
  if (isDragging && selectedIdx >= 0) {
    shapes[selectedIdx].transform.tx = pos.x - dragOfsX - shapes[selectedIdx].cx;
    shapes[selectedIdx].transform.ty = pos.y - dragOfsY - shapes[selectedIdx].cy;
    syncPanel(); render(); return;
  }

  // Preview drag saat menggambar
  if (isDrawing && startPt) {
    drawPreview(startPt, pos, activeTool);
    return;
  }

  // Marker segitiga
  if (activeTool === "triangle" && triPts.length > 0) {
    drawTriMarkers(pos);
  }

  // Highlight hover saat tool irisan aktif
  if (activeTool === "intersect") {
    clearOverlay();
    const hit = hitTest(pos);
    if (hit >= 0 && hit !== intersectFirst) {
      const s = shapes[hit];
      const t = s.transform;
      const cx = s.cx + t.tx, cy = s.cy + t.ty;
      const r  = getR(s) + 5;
      octx.save();
      octx.setLineDash([3,3]);
      octx.strokeStyle = intersectFirst < 0 ? "#2288ff" : "#e07000";
      octx.lineWidth = 2;
      octx.strokeRect(cx-r, cy-r, r*2, r*2);
      octx.setLineDash([]);
      octx.restore();
    }
  }
});

canvas.addEventListener("mousedown", e => {
  if (e.button !== 0) return;
  const pos = getPos(e);

  if (activeTool === "select") {
    const hit = hitTest(pos);
    if (hit >= 0) {
      // Pilih tanpa memanggil setTool agar tidak reset state
      selectedIdx = hit;
      refreshList(); syncPanel(); render();
      isDragging = true;
      dragOfsX   = pos.x - (shapes[hit].cx + shapes[hit].transform.tx);
      dragOfsY   = pos.y - (shapes[hit].cy + shapes[hit].transform.ty);
    } else {
      selectedIdx = -1; refreshList(); syncPanel(); render();
    }
    return;
  }

  // Mulai drag untuk primitif (bukan segitiga, bukan titik, bukan fill)
  if (!["triangle", "point", "fill"].includes(activeTool)) {
    isDrawing = true;
    startPt   = pos;
    drawPreview(startPt, pos, activeTool);
  }
});

canvas.addEventListener("mouseup", e => {
  if (isDragging) {
    isDragging = false;
    sbStatus.textContent = "Objek dipindahkan.";
    return;
  }
  if (!isDrawing) return;
  isDrawing = false;
  clearOverlay();
  finishShape(getPos(e));
});

canvas.addEventListener("mouseleave", () => {
  isDragging = false;
  if (activeTool !== "triangle") clearOverlay();
});

// Klik untuk titik, fill, segitiga
canvas.addEventListener("click", e => {
  if (isDragging) return;
  const pos = getPos(e);

  if (activeTool === "point") {
    pushShape(mkShape("point", { cx: pos.x, cy: pos.y, pixelSize: Math.max(3, curThick * 2) }));
    return;
  }

  if (activeTool === "fill") {
    // Isi objek di posisi klik (scan-line / analitik) — toggle on/off
    const hit = hitTest(pos);
    if (hit < 0) {
      sbStatus.textContent = "Tidak ada objek di titik klik.";
      return;
    }
    const sh = shapes[hit];
    if (sh.type === "point" || sh.type === "line" || sh.type === "intersect") {
      sbStatus.textContent = `${TYPE_LABEL[sh.type]} tidak memiliki area untuk diisi.`;
      return;
    }
    if (sh.filled) {
      sh.filled = false;
      sbStatus.textContent = `Isi objek #${hit+1} dihapus.`;
    } else {
      sh.filled = true;
      sh.fillColor = fillColor;
      sbStatus.textContent = `Objek #${hit+1} diisi warna.`;
    }
    render(); refreshList();
    return;
  }

  if (activeTool === "triangle") {
    triPts.push(pos);
    sbStatus.textContent = `Segitiga: ${triPts.length}/3 titik dipilih.`;
    if (triPts.length === 3) {
      const cx = (triPts[0].x + triPts[1].x + triPts[2].x) / 3;
      const cy = (triPts[0].y + triPts[1].y + triPts[2].y) / 3;
      const s  = mkShape("triangle", {
        cx, cy,
        pts: triPts.map(p => ({ x: p.x - cx, y: p.y - cy })),
      });
      triPts = [];
      clearOverlay();
      pushShape(s);
    } else {
      drawTriMarkers(pos);
    }
  }

  if (activeTool === "intersect") {
    // Tool dua-klik: pilih objek pertama, lalu objek kedua
    const VALID = ["rect","triangle","circle","ellipse"];
    const hit = hitTest(pos);
    if (hit < 0) {
      sbStatus.textContent = "Klik pada objek (persegi/segitiga/lingkaran/elips).";
      return;
    }
    const sh = shapes[hit];
    if (!VALID.includes(sh.type)) {
      sbStatus.textContent = `${TYPE_LABEL[sh.type]} tidak bisa dijadikan irisan.`;
      return;
    }
    if (intersectFirst < 0) {
      // Pilih objek pertama
      intersectFirst = hit;
      selectedIdx = hit;
      refreshList(); syncPanel(); render();
      sbStatus.textContent = `Irisan: objek #${hit+1} dipilih. Klik objek kedua.`;
    } else {
      if (hit === intersectFirst) {
        sbStatus.textContent = "Pilih objek yang BERBEDA untuk objek kedua.";
        return;
      }
      // Buat shape irisan
      const ix = intersectFirst;
      intersectFirst = -1;
      selectedIdx = -1;
      // Simpan sebagai objek baru bertipe "intersect"
      const s = {
        type: "intersect",
        idx1: ix, idx2: hit,
        color: strokeColor,
        fillColor,
        filled: true,
        pixelSize: 1,
        lineType: "solid",
        transform: newT(),
        velocity: { x: 0, y: 0 },
        rotSpeed: 0,
        // cx/cy dipakai hitTest: tengah antara dua objek
        cx: (shapes[ix].cx + shapes[hit].cx) / 2,
        cy: (shapes[ix].cy + shapes[hit].cy) / 2,
      };
      pushShape(s);
      sbStatus.textContent = `Irisan objek #${ix+1} × #${hit+1} dibuat.`;
    }
  }
});

function finishShape(endPt) {
  if (!startPt) return;
  const s = startPt, en = endPt;
  switch (activeTool) {
    case "line": {
      const cx = (s.x+en.x)/2, cy = (s.y+en.y)/2;
      pushShape(mkShape("line", {
        cx, cy,
        p1: { x: s.x-cx, y: s.y-cy },
        p2: { x: en.x-cx, y: en.y-cy },
        algo: curAlgo,
      }));
      break;
    }
    case "circle": {
      const r = Math.max(2, Math.round(Math.hypot(en.x-s.x, en.y-s.y)));
      pushShape(mkShape("circle", { cx: s.x, cy: s.y, r }));
      break;
    }
    case "ellipse": {
      const rx = Math.max(2, Math.abs(en.x - s.x));
      const ry = Math.max(2, Math.abs(en.y - s.y));
      pushShape(mkShape("ellipse", { cx: s.x, cy: s.y, rx, ry }));
      break;
    }
    case "rect": {
      const cx = (s.x+en.x)/2, cy = (s.y+en.y)/2;
      pushShape(mkShape("rect", {
        cx, cy,
        hw: Math.max(2, Math.abs(en.x-s.x)/2),
        hh: Math.max(2, Math.abs(en.y-s.y)/2),
      }));
      break;
    }
  }
  startPt = null;
}

// ════════════════════════════════════════════════════════════════════
//  MANAJEMEN OBJEK & DAFTAR
// ════════════════════════════════════════════════════════════════════
function pushShape(s) {
  shapes.push(s);
  // TIDAK auto-pindah ke select — tool tetap aktif
  selectedIdx = shapes.length - 1;
  refreshList();
  syncPanel();
  render();
  sbStatus.textContent = `${TYPE_LABEL[s.type]} dibuat.`;
  sbAlgo.textContent   = ALGO_LABEL[s.type] + (s.algo ? ` (${s.algo.toUpperCase()})` : "");
}

// Hapus shape dan bersihkan irisan yang merujuk ke shape tersebut
function removeShape(idx) {
  shapes.splice(idx, 1);
  // Hapus semua irisan yang merujuk ke shape yang dihapus,
  // dan update indeks referensi untuk irisan yang tersisa
  shapes = shapes.filter(s => {
    if (s.type !== "intersect") return true;
    if (s.idx1 === idx || s.idx2 === idx) return false; // hapus irisan yatim
    return true;
  }).map(s => {
    if (s.type !== "intersect") return s;
    // Kurangi indeks kalau shape yang dihapus ada sebelumnya
    return {
      ...s,
      idx1: s.idx1 > idx ? s.idx1 - 1 : s.idx1,
      idx2: s.idx2 > idx ? s.idx2 - 1 : s.idx2,
    };
  });
}

function refreshList() {
  objBadge.textContent  = shapes.length;
  objListEl.innerHTML   = "";
  shapes.forEach((s, i) => {
    const item = document.createElement("div");
    item.className = "oi" + (i === selectedIdx ? " sel" : "");
    item.innerHTML = `
      <span class="oi-dot" style="background:${s.color};border-color:#555"></span>
      <span class="oi-lbl">#${i+1} ${TYPE_LABEL[s.type]}</span>
      <span class="oi-x" data-i="${i}" title="Hapus">×</span>`;
    item.addEventListener("click", ev => {
      if (ev.target.classList.contains("oi-x")) {
        const idx = Number(ev.target.dataset.i);
        removeShape(idx);
        if (selectedIdx === idx) selectedIdx = -1;
        else if (selectedIdx > idx) selectedIdx--;
        refreshList(); syncPanel(); render();
      } else {
        selectedIdx = i;
        refreshList(); syncPanel(); render();
      }
    });
    objListEl.appendChild(item);
  });
}

// ════════════════════════════════════════════════════════════════════
//  PANEL TRANSFORMASI
// ════════════════════════════════════════════════════════════════════
function syncPanel() {
  if (selectedIdx < 0 || !shapes[selectedIdx]) {
    selLabel.textContent = "—";
    txR.value = 0; tyR.value = 0; scaleR.value = 100; rotDegInp.value = 0;
    txV.textContent = tyV.textContent = "0";
    scaleV.textContent = "1.00×";
    renderMtx(newT());
    return;
  }
  const s = shapes[selectedIdx], t = s.transform;
  selLabel.textContent = `#${selectedIdx+1} ${TYPE_LABEL[s.type]}`;
  txR.value    = t.tx; tyR.value = t.ty;
  txV.textContent = t.tx; tyV.textContent = t.ty;
  scaleR.value = Math.round(t.scale * 100);
  scaleV.textContent = t.scale.toFixed(2) + "×";
  rotDegInp.value = t.rot;
  renderMtx(t);
}

function renderMtx(t) {
  const m = getMtx(t);
  const rows = mtxTbl.querySelectorAll("tr");
  for (let r = 0; r < 3; r++) {
    const cells = rows[r].querySelectorAll("td");
    for (let c = 0; c < 3; c++) cells[c].textContent = m[r][c];
  }
}

// ════════════════════════════════════════════════════════════════════
//  ANIMASI — pakai objek yang dibuat user
// ════════════════════════════════════════════════════════════════════
let isAnim = false, animRAF = null;
let savedShapes = null, savedSel = -1;

function startAnim() {
  if (isAnim) return;
  if (!shapes.length) { sbStatus.textContent = "Buat objek dulu sebelum animasi."; return; }
  // Simpan snapshot state saat ini
  savedShapes = JSON.parse(JSON.stringify(shapes));
  savedSel    = selectedIdx;
  const spd  = Number(animSpeedEl.value);
  const rotS = Number(animRotEl.value);
  // Berikan velocity acak ke setiap objek
  shapes.forEach(s => {
    const a = Math.random() * Math.PI * 2;
    s.velocity  = { x: Math.cos(a) * spd, y: Math.sin(a) * spd };
    s.rotSpeed  = (Math.random() > 0.5 ? 1 : -1) * rotS * (0.3 + Math.random() * 0.7);
  });
  selectedIdx = -1;
  isAnim = true;
  animToggleBtn.textContent = "⏹ Stop";
  sbStatus.textContent = `Animasi: ${shapes.length} objek bergerak.`;
  stepAnim();
}

function stopAnim() {
  isAnim = false;
  if (animRAF) cancelAnimationFrame(animRAF);
  animToggleBtn.textContent = "▶ Animasi";
  shapes      = savedShapes || [];
  selectedIdx = savedSel;
  savedShapes = null;
  refreshList(); syncPanel(); render();
  sbStatus.textContent = "Animasi dihentikan.";
}

function stepAnim() {
  const pad = 10;
  shapes.forEach(s => {
    s.transform.tx += s.velocity.x;
    s.transform.ty += s.velocity.y;
    s.transform.rot = ((s.transform.rot + (s.rotSpeed||0)) % 360 + 360) % 360;
    const r  = getR(s);
    const wx = s.cx + s.transform.tx, wy = s.cy + s.transform.ty;
    if (wx-r < pad)   { s.velocity.x =  Math.abs(s.velocity.x); s.transform.tx = pad+r-s.cx; }
    if (wx+r > W-pad) { s.velocity.x = -Math.abs(s.velocity.x); s.transform.tx = W-pad-r-s.cx; }
    if (wy-r < pad)   { s.velocity.y =  Math.abs(s.velocity.y); s.transform.ty = pad+r-s.cy; }
    if (wy+r > H-pad) { s.velocity.y = -Math.abs(s.velocity.y); s.transform.ty = H-pad-r-s.cy; }
  });
  drawGrid();
  shapes.forEach(s => { doFill(s); drawOutline(s); });
  if (isAnim) animRAF = requestAnimationFrame(stepAnim);
}

// ════════════════════════════════════════════════════════════════════
//  UI: REFERENSI ELEMEN & EVENT LISTENERS
// ════════════════════════════════════════════════════════════════════
const sbXY          = document.getElementById("sb-xy");
const sbStatus      = document.getElementById("sb-status");
const sbAlgo        = document.getElementById("sb-algo");
const objBadge      = document.getElementById("obj-badge");
const objListEl     = document.getElementById("obj-list");
const selLabel      = document.getElementById("sel-label");
const txR           = document.getElementById("tx");
const tyR           = document.getElementById("ty");
const txV           = document.getElementById("txV");
const tyV           = document.getElementById("tyV");
const rotDegInp     = document.getElementById("rotDeg");
const scaleR        = document.getElementById("scaleR");
const scaleV        = document.getElementById("scaleV");
const mtxTbl        = document.getElementById("mtxTbl");
const animToggleBtn = document.getElementById("animToggleBtn");
const animSpeedEl   = document.getElementById("animSpeed");
const animRotEl     = document.getElementById("animRot");

// ── TOOL BUTTONS ────────────────────────────────────────────────────
const HINTS = {
  select:    "Klik objek untuk memilih. Drag untuk memindahkan.",
  point:     "Klik kanvas untuk meletakkan titik.",
  line:      "Klik & drag untuk membuat garis.",
  circle:    "Klik pusat & drag untuk menentukan radius.",
  ellipse:   "Klik pusat & drag (kanan=rx, bawah=ry).",
  rect:      "Klik sudut pertama & drag ke sudut seberang.",
  triangle:  "Klik 3 titik berurutan. Titik ditandai dengan lingkaran merah.",
  fill:      "Klik objek untuk mengisi/menghapus warna isi (toggle).",
  intersect: "Klik objek pertama, lalu objek kedua — area irisan akan diisi.",
};

function setTool(tool) {
  activeTool = tool;
  document.querySelectorAll(".tb[data-tool]").forEach(b =>
    b.classList.toggle("active", b.dataset.tool === tool));
  // Sinkronkan dropdown algoritma garis saat tool garis aktif
  if (tool === "line") lineAlgoSel.value = curAlgo;
  // Kursor sesuai tool
  overlay.classList.remove("cursor-cross", "cursor-default", "cursor-fill");
  canvas.classList.remove("cursor-cross", "cursor-default", "cursor-fill");
  if (tool === "select") {
    canvas.classList.add("cursor-default");
    overlay.classList.add("cursor-default");
  } else if (tool === "fill") {
    canvas.classList.add("cursor-fill");
    overlay.classList.add("cursor-fill");
  } else {
    canvas.classList.add("cursor-cross");
    overlay.classList.add("cursor-cross");
  }
  // Reset state menggambar kecuali segitiga
  if (tool !== "triangle") { triPts = []; clearOverlay(); }
  if (tool !== "intersect") { intersectFirst = -1; }
  isDrawing = false; startPt = null;
  sbStatus.textContent = HINTS[tool] || "";
  sbAlgo.textContent   = ALGO_LABEL[tool] || "";
}

document.querySelectorAll(".tb[data-tool]").forEach(btn => {
  btn.addEventListener("click", () => setTool(btn.dataset.tool));
});

// ── ALGORITMA GARIS (dropdown di tombol Garis) ───────────────────────
const lineAlgoSel = document.getElementById("lineAlgoSel");
lineAlgoSel.value = curAlgo;
lineAlgoSel.addEventListener("change", () => {
  curAlgo = lineAlgoSel.value;
  sbAlgo.textContent = curAlgo === "dda" ? "DDA — Garis" : "Bresenham — Garis";
});
// Cegah klik dropdown ikut memicu pemilihan tool "select" dsb.
lineAlgoSel.addEventListener("click", e => e.stopPropagation());
lineAlgoSel.addEventListener("mousedown", e => e.stopPropagation());

// ── KETEBALAN ────────────────────────────────────────────────────────
document.querySelectorAll(".th").forEach(row => {
  row.addEventListener("click", () => {
    document.querySelectorAll(".th").forEach(r => r.classList.remove("active"));
    row.classList.add("active");
    curThick = Number(row.dataset.t);
  });
});

// ── TIPE GARIS (preview mini) ────────────────────────────────────────
function renderLtPreviews() {
  document.querySelectorAll(".lt-prev").forEach(cv => {
    const pctx = cv.getContext("2d");
    pctx.clearRect(0, 0, 44, 3);
    pctx.fillStyle = "#333";
    const pts = applyPat([...Array(44)].map((_,i) => ({x:i, y:1})), cv.dataset.pat);
    for (const p of pts) pctx.fillRect(p.x, p.y, 1, 1);
  });
}
renderLtPreviews();

document.querySelectorAll(".lt").forEach(row => {
  row.addEventListener("click", () => {
    document.querySelectorAll(".lt").forEach(r => r.classList.remove("active"));
    row.classList.add("active");
    curLineType = row.dataset.lt;
  });
});

// ── WARNA ────────────────────────────────────────────────────────────
const PALETTE = [
  "#000000","#404040","#808080","#c0c0c0","#ffffff",
  "#800000","#ff0000","#ff6666","#ffaaaa","#ffe4e4",
  "#804000","#ff8000","#ffaa44","#ffcc88","#ffeecc",
  "#808000","#ffff00","#ffff66","#ffffaa","#ffffdd",
  "#006600","#00cc00","#55ee55","#aaeeaa","#ddffdd",
  "#003388","#0055ff","#44aaff","#88ccff","#cce8ff",
  "#440088","#8800ff","#bb44ff","#dd99ff","#f0ddff",
];

const cpStrokeBox= document.getElementById("cp-stroke-box");
const cpFillBox  = document.getElementById("cp-fill-box");
const cpStrokeHex= document.getElementById("cp-stroke-hex");
const cpFillHex  = document.getElementById("cp-fill-hex");
const nativePicker = document.getElementById("nativeColorPicker");

function updateColorUI() {
  cpStrokeBox.style.background = strokeColor;
  cpFillBox.style.background   = fillColor;
  cpStrokeHex.value            = strokeColor;
  cpFillHex.value              = fillColor;
}
updateColorUI();

// Terapkan warna langsung ke objek terpilih (jika ada)
function applyColorToSelected(kind, c) {
  if (selectedIdx < 0 || !shapes[selectedIdx]) return;
  if (kind === "stroke") shapes[selectedIdx].color = c;
  else shapes[selectedIdx].fillColor = c;
  render(); refreshList();
  sbStatus.textContent = `Warna ${kind === "stroke" ? "garis" : "isi"} objek #${selectedIdx+1} diubah.`;
}

// ── CUSTOM COLOR PICKER ──────────────────────────────────────────────
(function() {
  const popup    = document.getElementById("colorPickerPopup");
  const overlay  = document.getElementById("cpOverlay");
  const spectrum = document.getElementById("cpSpectrum");
  const hueBar   = document.getElementById("cpHueBar");
  const prevBox  = document.getElementById("cpPreviewBox");
  const hexInp   = document.getElementById("cpHexInput");
  const sCtx     = spectrum.getContext("2d");
  const hCtx     = hueBar.getContext("2d");
  const title    = document.getElementById("cpPickerTitle");

  let currentHue = 0, currentS = 1, currentV = 1;
  let pickKind = "stroke";  // "stroke" | "fill"
  let onDoneCb = null;

  // Draw hue bar
  function drawHueBar() {
    const grad = hCtx.createLinearGradient(0, 0, 200, 0);
    for (let i = 0; i <= 360; i += 30) grad.addColorStop(i/360, `hsl(${i},100%,50%)`);
    hCtx.fillStyle = grad;
    hCtx.fillRect(0, 0, 200, 16);
  }

  // Draw spectrum (S/V) for current hue
  function drawSpectrum() {
    const base = `hsl(${currentHue},100%,50%)`;
    // white → hue
    const gH = sCtx.createLinearGradient(0,0,200,0);
    gH.addColorStop(0, "#fff"); gH.addColorStop(1, base);
    sCtx.fillStyle = gH; sCtx.fillRect(0,0,200,150);
    // transparent → black
    const gV = sCtx.createLinearGradient(0,0,0,150);
    gV.addColorStop(0, "rgba(0,0,0,0)"); gV.addColorStop(1, "#000");
    sCtx.fillStyle = gV; sCtx.fillRect(0,0,200,150);
    // cursor
    const cx = currentS * 200, cy = (1 - currentV) * 150;
    sCtx.beginPath(); sCtx.arc(cx, cy, 6, 0, Math.PI*2);
    sCtx.strokeStyle = "#fff"; sCtx.lineWidth = 2; sCtx.stroke();
    sCtx.beginPath(); sCtx.arc(cx, cy, 5, 0, Math.PI*2);
    sCtx.strokeStyle = "#000"; sCtx.lineWidth = 1; sCtx.stroke();
  }

  function drawHueCursor() {
    drawHueBar();
    const x = currentHue / 360 * 200;
    hCtx.beginPath(); hCtx.arc(x, 8, 6, 0, Math.PI*2);
    hCtx.strokeStyle = "#fff"; hCtx.lineWidth = 2; hCtx.stroke();
    hCtx.beginPath(); hCtx.arc(x, 8, 5, 0, Math.PI*2);
    hCtx.strokeStyle = "#000"; hCtx.lineWidth = 1; hCtx.stroke();
  }

  function hsvToHex(h, s, v) {
    let r, g, b;
    const i = Math.floor(h/60) % 6, f = h/60-Math.floor(h/60);
    const p = v*(1-s), q = v*(1-f*s), t2 = v*(1-(1-f)*s);
    if (i===0){r=v;g=t2;b=p;} else if(i===1){r=q;g=v;b=p;}
    else if(i===2){r=p;g=v;b=t2;} else if(i===3){r=p;g=q;b=v;}
    else if(i===4){r=t2;g=p;b=v;} else{r=v;g=p;b=q;}
    const toH = n => Math.round(n*255).toString(16).padStart(2,"0");
    return "#" + toH(r) + toH(g) + toH(b);
  }

  function hexToHsv(hex) {
    const r = parseInt(hex.slice(1,3),16)/255;
    const g = parseInt(hex.slice(3,5),16)/255;
    const b2 = parseInt(hex.slice(5,7),16)/255;
    const mx = Math.max(r,g,b2), mn = Math.min(r,g,b2), d = mx-mn;
    let h = 0;
    if(d) {
      if(mx===r) h=((g-b2)/d%6)*60;
      else if(mx===g) h=((b2-r)/d+2)*60;
      else h=((r-g)/d+4)*60;
    }
    if(h<0) h+=360;
    return { h, s: mx ? d/mx : 0, v: mx };
  }

  function updatePreview() {
    const hex = hsvToHex(currentHue, currentS, currentV);
    prevBox.style.background = hex;
    hexInp.value = hex;
    drawSpectrum();
    drawHueCursor();
  }

  function openPicker(currentHex, kind, onDone) {
    pickKind = kind;
    onDoneCb = onDone;
    title.textContent = kind === "stroke" ? "Warna Garis" : "Warna Isi";
    const hsv = hexToHsv(currentHex || "#ff0000");
    currentHue = hsv.h; currentS = hsv.s; currentV = hsv.v;
    updatePreview();
    // Position near ribbon
    popup.style.top  = "120px";
    popup.style.left = "340px";
    popup.style.display = "block";
    overlay.style.display = "block";
  }

  // Spectrum drag
  let draggingS = false;
  spectrum.addEventListener("mousedown", e => { draggingS = true; moveSpectrum(e); });
  document.addEventListener("mousemove", e => { if (draggingS) moveSpectrum(e); });
  document.addEventListener("mouseup",   () => { draggingS = false; });
  function moveSpectrum(e) {
    const r = spectrum.getBoundingClientRect();
    currentS = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    currentV = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
    updatePreview();
  }

  // Hue bar drag
  let draggingH = false;
  hueBar.addEventListener("mousedown", e => { draggingH = true; moveHue(e); });
  document.addEventListener("mousemove", e => { if (draggingH) moveHue(e); });
  document.addEventListener("mouseup",   () => { draggingH = false; });
  function moveHue(e) {
    const r = hueBar.getBoundingClientRect();
    currentHue = Math.max(0, Math.min(360, (e.clientX - r.left) / r.width * 360));
    updatePreview();
  }

  // Hex input
  hexInp.addEventListener("change", () => {
    if (/^#[0-9a-fA-F]{6}$/.test(hexInp.value)) {
      const hsv = hexToHsv(hexInp.value);
      currentHue = hsv.h; currentS = hsv.s; currentV = hsv.v;
      updatePreview();
    }
  });

  function commitColor() {
    const hex = hsvToHex(currentHue, currentS, currentV);
    if (onDoneCb) onDoneCb(hex);
    updateColorUI();
    applyColorToSelected(pickKind, hex);
    closePopup();
  }

  function closePopup() {
    popup.style.display = "none";
    overlay.style.display = "none";
  }

  document.getElementById("cpOkBtn").addEventListener("click", commitColor);
  document.getElementById("cpCancelBtn").addEventListener("click", closePopup);
  document.getElementById("cpPickerClose").addEventListener("click", closePopup);
  overlay.addEventListener("click", closePopup);

  drawHueBar(); drawSpectrum();

  // Expose globally
  window.openColorPicker = openPicker;
})();

// Buka color picker untuk warna tertentu
function openNative(current, kind, onDone) {
  window.openColorPicker(current, kind, onDone);
}

// Klik kotak warna atau tombol "···"
cpStrokeBox.addEventListener("click",            () => openNative(strokeColor, "stroke", v => strokeColor = v));
document.getElementById("cp-stroke-btn").addEventListener("click", () => openNative(strokeColor, "stroke", v => strokeColor = v));

cpFillBox.addEventListener("click",              () => openNative(fillColor, "fill", v => fillColor = v));
document.getElementById("cp-fill-btn").addEventListener("click",   () => openNative(fillColor, "fill", v => fillColor = v));

// Input hex langsung
cpStrokeHex.addEventListener("change", () => {
  const v = cpStrokeHex.value;
  if (/^#[0-9a-fA-F]{6}$/.test(v)) { strokeColor = v; updateColorUI(); applyColorToSelected("stroke", v); }
});
cpFillHex.addEventListener("change", () => {
  const v = cpFillHex.value;
  if (/^#[0-9a-fA-F]{6}$/.test(v)) { fillColor = v; updateColorUI(); applyColorToSelected("fill", v); }
});

// Palet: klik kiri = warna garis, klik kanan = warna isi
// Jika ada objek terpilih, warna langsung diterapkan ke objek tersebut.
const paletteEl = document.getElementById("palette");
PALETTE.forEach(c => {
  const div = document.createElement("div");
  div.className = "pc"; div.style.background = c; div.title = c;
  div.addEventListener("click", () => {
    strokeColor = c; updateColorUI();
    applyColorToSelected("stroke", c);
  });
  div.addEventListener("contextmenu", e => {
    e.preventDefault(); fillColor = c; updateColorUI();
    applyColorToSelected("fill", c);
  });
  paletteEl.appendChild(div);
});

// ── TRANSFORMASI PANEL ────────────────────────────────────────────────
txR.addEventListener("input", () => {
  if (selectedIdx < 0) return;
  shapes[selectedIdx].transform.tx = Number(txR.value);
  txV.textContent = txR.value;
  renderMtx(shapes[selectedIdx].transform); render();
});
tyR.addEventListener("input", () => {
  if (selectedIdx < 0) return;
  shapes[selectedIdx].transform.ty = Number(tyR.value);
  tyV.textContent = tyR.value;
  renderMtx(shapes[selectedIdx].transform); render();
});
scaleR.addEventListener("input", () => {
  if (selectedIdx < 0) return;
  const sv = Number(scaleR.value) / 100;
  shapes[selectedIdx].transform.scale = sv;
  scaleV.textContent = sv.toFixed(2) + "×";
  renderMtx(shapes[selectedIdx].transform); render();
});
document.getElementById("rotApplyBtn").addEventListener("click", () => {
  if (selectedIdx < 0) { sbStatus.textContent = "Pilih objek terlebih dahulu."; return; }
  shapes[selectedIdx].transform.rot = Number(rotDegInp.value) || 0;
  renderMtx(shapes[selectedIdx].transform);
  sbStatus.textContent = `Rotasi ${rotDegInp.value}° diterapkan.`; render();
});
document.getElementById("resetTrBtn").addEventListener("click", () => {
  if (selectedIdx < 0) return;
  shapes[selectedIdx].transform = newT(); syncPanel(); render();
});
document.getElementById("delSelBtn").addEventListener("click", () => {
  if (selectedIdx < 0) return;
  removeShape(selectedIdx);
  selectedIdx = Math.min(selectedIdx, shapes.length - 1);
  if (!shapes.length) selectedIdx = -1;
  refreshList(); syncPanel(); render();
});

// ── AKSI ──────────────────────────────────────────────────────────────
document.getElementById("undoBtn").addEventListener("click", () => {
  if (!shapes.length) return;
  const idx = shapes.length - 1;
  removeShape(idx);
  if (selectedIdx >= shapes.length) selectedIdx = shapes.length - 1;
  refreshList(); syncPanel(); render();
  sbStatus.textContent = "Objek terakhir dihapus.";
});
document.getElementById("clearBtn").addEventListener("click", () => {
  shapes = []; selectedIdx = -1; triPts = [];
  isDrawing = false; startPt = null;
  clearOverlay(); refreshList(); syncPanel(); render();
  sbStatus.textContent = "Kanvas dikosongkan.";
});

// ── ANIMASI ────────────────────────────────────────────────────────────
animToggleBtn.addEventListener("click", () => isAnim ? stopAnim() : startAnim());
document.getElementById("animResetBtn").addEventListener("click", () => {
  if (!isAnim) { sbStatus.textContent = "Animasi belum berjalan."; return; }
  const spd = Number(animSpeedEl.value);
  shapes.forEach(s => {
    const a = Math.random() * Math.PI * 2;
    s.velocity = { x: Math.cos(a) * spd, y: Math.sin(a) * spd };
    s.transform.tx = 0; s.transform.ty = 0;
  });
});
animSpeedEl.addEventListener("input", () => document.getElementById("animSpeedVal").textContent = animSpeedEl.value);
animRotEl.addEventListener("input",   () => document.getElementById("animRotVal").textContent   = animRotEl.value);

// ── KEYBOARD SHORTCUTS ────────────────────────────────────────────────
document.addEventListener("keydown", e => {
  if (document.activeElement.tagName === "INPUT") return;
  const map = { v:"select", p:"point", l:"line", c:"circle", e:"ellipse", r:"rect", t:"triangle", f:"fill", i:"intersect" };
  if (map[e.key]) setTool(map[e.key]);
  if (e.key === "Escape") { triPts = []; clearOverlay(); isDrawing = false; startPt = null; }
  if (e.key === "Delete" && selectedIdx >= 0) document.getElementById("delSelBtn").click();
});

// ════════════════════════════════════════════════════════════════════
//  INISIALISASI
// ════════════════════════════════════════════════════════════════════
setTool("select");
refreshList();
syncPanel();
render();
